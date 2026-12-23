import { jsPDF } from 'jspdf';
import {
  CurrencyCode,
  DailySeriesPoint,
  EntitySummary,
  FxRates,
  LimitHealthStatus,
  MddUtilizationMetrics,
  SpotPriceSummary,
  StatusFilter,
} from '../types/pnl';
import {
  formatCurrency,
  formatSignedCurrency,
  formatSignedPercent,
  formatSignedSpotPrice,
  formatSpotPrice,
  isFxRateColumn,
} from './pnlCalculations';
import {
  RemarkLine,
  RemarkSpan,
  parseRemarkLines,
} from './remarkFormatting';

export interface DashboardReportInput {
  scopeLabel: string;
  selectedEntity: string | null;
  statusFilter: StatusFilter;
  currency: CurrencyCode;
  fxRates: FxRates;
  fxNoteLabel?: string;
  latestActive: DailySeriesPoint | null;
  prevActive: DailySeriesPoint | null;
  activeMddMetrics: MddUtilizationMetrics;
  activeScopeMddLimit: number;
  movementRemarkCause: string;
  movementRemarkEntity: string;
  movementRemarkDeltaText: string;
  movementRemarkPctText: string;
  movementRemarkIsPositive: boolean;
  customMovementRemark?: string | null;
  gerlLabel?: string;
  gerlUsd: number;
  gerlDisplayLimit?: number;
  gerlUtilizationPct: number;
  gerlHeadroom: number;
  gerlHealthStatus: LimitHealthStatus;
  entityLimitsVsGerlLabel?: string;
  isGerlScope?: boolean;
  entitySummaries: EntitySummary[];
  series: DailySeriesPoint[];
  spotPriceSummaries: SpotPriceSummary[];
  fxRateSummaries?: SpotPriceSummary[];
  chartView?: 'preservation' | 'drawdown';
}

const W = 1440;
const H = 860;
const FONT_STACK = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

function esc(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1).trimEnd()}…`;
}

function polar(cx: number, cy: number, r: number, pct: number, maxPct = 120) {
  const clamped = Math.max(0, Math.min(maxPct, pct));
  const rad = Math.PI * (1 - clamped / maxPct);
  return {
    x: cx + r * Math.cos(rad),
    y: cy - r * Math.sin(rad),
  };
}

function arcPath(cx: number, cy: number, r: number, startPct: number, endPct: number): string {
  const p1 = polar(cx, cy, r, startPct);
  const p2 = polar(cx, cy, r, endPct);
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
}

function wrapRemarkLinesForSvg(
  lines: RemarkLine[],
  maxChars = 142,
  maxLines = 2
): Array<{ bullet: boolean; spans: RemarkSpan[] }> {
  const wrapped: Array<{ bullet: boolean; spans: RemarkSpan[] }> = [];

  for (const line of lines) {
    let curSpans: RemarkSpan[] = [];
    let curLen = line.bullet ? 2 : 0;
    let isFirst = true;

    const flush = () => {
      if (curSpans.length > 0 || (isFirst && line.bullet)) {
        wrapped.push({ bullet: isFirst && Boolean(line.bullet), spans: curSpans });
        isFirst = false;
      }
      curSpans = [];
      curLen = 0;
    };

    for (const span of line.spans) {
      const tokens = span.text.split(/(\s+)/);
      for (const tok of tokens) {
        if (!tok) continue;
        if (curLen > 0 && curLen + tok.length > maxChars && !/^\s+$/.test(tok)) {
          flush();
          if (wrapped.length >= maxLines) break;
        }
        if (/^\s+$/.test(tok) && curLen === 0) continue;
        const last = curSpans[curSpans.length - 1];
        if (
          last &&
          Boolean(last.bold) === Boolean(span.bold) &&
          Boolean(last.italic) === Boolean(span.italic) &&
          Boolean(last.underline) === Boolean(span.underline) &&
          last.tone === span.tone
        ) {
          last.text += tok;
        } else {
          curSpans.push({ ...span, text: tok });
        }
        curLen += tok.length;
      }
      if (wrapped.length >= maxLines) break;
    }

    if (wrapped.length < maxLines) flush();
    if (wrapped.length >= maxLines) break;
  }

  return wrapped.slice(0, maxLines);
}

function renderSvgRemarkLine(
  line: { bullet: boolean; spans: RemarkSpan[] },
  x: number,
  y: number
): string {
  const prefix = line.bullet ? '• ' : '';
  const tspans = line.spans
    .map((sp) => {
      const fw = sp.bold ? ' font-weight="700"' : '';
      const fs = sp.italic ? ' font-style="italic"' : '';
      const td = sp.underline ? ' text-decoration="underline"' : '';
      const fill =
        sp.tone === 'pos'
          ? ' fill="#007A76"'
          : sp.tone === 'neg'
            ? ' fill="#DC2626"'
            : '';
      return `<tspan${fw}${fs}${td}${fill}>${esc(sp.text)}</tspan>`;
    })
    .join('');

  return `<text x="${x}" y="${y}" font-size="11.5" font-weight="500" fill="#1E293B">${esc(prefix)}${tspans}</text>`;
}

function buildReportSvg(input: DashboardReportInput): string {
  const {
    scopeLabel,
    selectedEntity,
    statusFilter,
    currency,
    fxRates,
    fxNoteLabel,
    latestActive,
    prevActive,
    activeMddMetrics,
    activeScopeMddLimit,
    movementRemarkCause,
    movementRemarkEntity,
    movementRemarkDeltaText,
    movementRemarkPctText,
    movementRemarkIsPositive,
    customMovementRemark,
    gerlLabel,
    gerlUsd,
    gerlDisplayLimit,
    gerlUtilizationPct,
    gerlHeadroom,
    gerlHealthStatus,
    entityLimitsVsGerlLabel,
    entitySummaries,
    series,
    spotPriceSummaries,
    fxRateSummaries,
    chartView = 'preservation',
  } = input;

  const limitNameFor = (ent: string | null | undefined) =>
    ent?.toUpperCase() === 'PETCO' ? 'Max Loss' : 'MDD';
  const limitFullNameFor = (ent: string | null | undefined) =>
    ent?.toUpperCase() === 'PETCO' ? 'Max Loss Limit' : 'MDD Limit';

  const activeLimitName = selectedEntity ? limitNameFor(selectedEntity) : 'MDD';
  const activeLimitFullName = selectedEntity ? limitFullNameFor(selectedEntity) : 'Aggregated EMR';
  const gerlTargetDisplay = gerlDisplayLimit ?? gerlUsd;

  const fmt = (val: number, compact = false) =>
    formatCurrency(val, compact, currency, fxRates);
  const fmtSigned = (val: number, compact = false) =>
    formatSignedCurrency(val, compact, currency, fxRates);

  const eodLabel = latestActive?.dateLabel ?? '-';
  const fxNote =
    fxNoteLabel ??
    (currency === 'USD'
      ? 'USD Base'
      : `${currency} (1 USD = ${fxRates[currency].toFixed(2)})`);
  const statusTitle = statusFilter === 'ALL' ? 'Total P&L' : statusFilter;

  // --- Card 2: Realized / Unrealized Bar ---
  const rVal = latestActive?.realized ?? 0;
  const uVal = latestActive?.unrealized ?? 0;
  const totalSplitAbs = Math.abs(rVal) + Math.abs(uVal);
  const rBarW = totalSplitAbs > 0 ? (Math.abs(rVal) / totalSplitAbs) * 174 : 0;

  const buildNeedle = (cx: number, cy: number, r: number, pct: number) => {
    const clamped = Math.max(0, Math.min(120, pct));
    const rad = Math.PI * (1 - clamped / 120);
    return {
      tip: { x: cx + (r - 7) * Math.cos(rad), y: cy - (r - 7) * Math.sin(rad) },
      left: { x: cx + 2.8 * Math.cos(rad + Math.PI / 2), y: cy - 2.8 * Math.sin(rad + Math.PI / 2) },
      right: { x: cx + 2.8 * Math.cos(rad - Math.PI / 2), y: cy - 2.8 * Math.sin(rad - Math.PI / 2) },
    };
  };

  const statusMeta = (st: LimitHealthStatus) => ({
    label: st === 'breach' ? 'Breached' : st === 'warning' ? 'Watch' : 'Within Limit',
    hex: st === 'breach' ? '#DC2626' : st === 'warning' ? '#D97706' : '#007A76',
  });

  // --- Card 4 (Leftmost Speedometer): Current Drawdown vs GERL ---
  const absCurrDd = Math.abs(activeMddMetrics.currentDrawdownAmount);
  const currDdGerlPct = gerlTargetDisplay > 0 ? (absCurrDd / gerlTargetDisplay) * 100 : 0;
  const currDdGerlHeadroom = gerlTargetDisplay - absCurrDd;
  const currDdGerlStatus: LimitHealthStatus =
    currDdGerlPct >= 100 ? 'breach' : currDdGerlPct >= 75 ? 'warning' : 'within';
  const g0Cx = 803;
  const g0Cy = 158;
  const g0R = 38;
  const n0 = buildNeedle(g0Cx, g0Cy, g0R, currDdGerlPct);
  const h0 = statusMeta(currDdGerlStatus);

  // --- Card 5 (Middle Speedometer): MDD Utilization vs Aggregated EMR ---
  const g1Cx = 1050;
  const g1Cy = 158;
  const g1R = 38;
  const n1 = buildNeedle(g1Cx, g1Cy, g1R, activeMddMetrics.utilizationPct);
  const h1 = statusMeta(activeMddMetrics.healthStatus);

  // --- Card 6 (Rightmost Speedometer): Aggregated EMR vs GERL ---
  const g2Cx = 1298;
  const g2Cy = 158;
  const g2R = 38;
  const n2 = buildNeedle(g2Cx, g2Cy, g2R, gerlUtilizationPct);
  const h2 = statusMeta(gerlHealthStatus);

  // --- Entities Row (y = 298..396) ---
  const visibleEntities = entitySummaries.slice(0, 6);
  const entCount = Math.max(1, visibleEntities.length);
  const entGap = 12;
  const entTotalW = W - 48;
  const entCardW = (entTotalW - entGap * (entCount - 1)) / entCount;

  const entitiesSvg = visibleEntities
    .map((item, i) => {
      const x = 24 + i * (entCardW + entGap);
      const y = 300;
      const isSel = selectedEntity === item.entity;
      const bg = isSel ? '#0F172A' : '#FFFFFF';
      const border = isSel ? '#00A19C' : '#E2E8F0';
      const titleFill = isSel ? '#2EC4B6' : '#0F172A';
      const valFill = isSel ? '#FFFFFF' : '#0F172A';
      const subFill = isSel ? '#94A3B8' : '#64748B';
      const deltaColor =
        item.dailyChange >= 0
          ? isSel
            ? '#2EC4B6'
            : '#00A19C'
          : isSel
            ? '#F87171'
            : '#DC2626';
      const barBg = isSel ? '#1E293B' : '#F1F5F9';
      const barFill =
        item.limitHealthStatus === 'breach'
          ? '#EF4444'
          : item.limitHealthStatus === 'warning'
            ? '#F59E0B'
            : isSel
              ? '#2EC4B6'
              : '#00A19C';
      const barFillW = Math.min(
        100,
        Math.max(0, item.mddUtilizationPct)
      ) * ((entCardW - 24) / 100);

      const utilizedVal = Math.abs(item.maxDrawdownAmount);
      const amtFill = isSel ? '#E2E8F0' : '#334155';

      return `
        <g>
          <rect x="${x}" y="${y}" width="${entCardW}" height="100" rx="12" fill="${bg}" stroke="${border}" stroke-width="${isSel ? 1.5 : 1}" />
          <text x="${x + 12}" y="${y + 19}" font-size="12" font-weight="700" fill="${titleFill}">${esc(item.entity)}</text>
          <text x="${x + entCardW - 12}" y="${y + 19}" text-anchor="end" font-size="10.5" fill="${subFill}">${item.sharePct.toFixed(1)}%</text>
          <text x="${x + 12}" y="${y + 39}" font-size="14.5" font-weight="700" fill="${valFill}">${esc(fmt(item.latestPnl, true))}</text>
          <text x="${x + 12}" y="${y + 54}" font-size="10" font-weight="600" fill="${deltaColor}">${esc(fmtSigned(item.dailyChange, true))} (${esc(formatSignedPercent(item.dailyChangePct))})</text>
          <line x1="${x + 12}" y1="${y + 62}" x2="${x + entCardW - 12}" y2="${y + 62}" stroke="${isSel ? '#1E293B' : '#F1F5F9'}" stroke-width="1" />
          <text x="${x + 12}" y="${y + 74}" font-size="9" font-weight="500" fill="${subFill}">Limits Utilization</text>
          <text x="${x + entCardW - 12}" y="${y + 74}" text-anchor="end" font-size="9.5" font-weight="700" fill="${barFill}">${item.mddUtilizationPct.toFixed(1)}%</text>
          <rect x="${x + 12}" y="${y + 78}" width="${entCardW - 24}" height="4" rx="2" fill="${barBg}" />
          <rect x="${x + 12}" y="${y + 78}" width="${barFillW.toFixed(1)}" height="4" rx="2" fill="${barFill}" />
          <text x="${x + 12}" y="${y + 92}" font-size="8.5" font-weight="700" fill="${amtFill}">${esc(fmt(utilizedVal, true))}</text>
          <text x="${x + entCardW - 12}" y="${y + 92}" text-anchor="end" font-size="8.5" fill="${subFill}">/ ${esc(fmt(item.mddLimit, true))}</text>
        </g>
      `;
    })
    .join('');

  // --- Charts Section (y = 408..698) ---
  let chartsSvg = '';
  const chartBoxX = 24;
  const chartBoxY = 408;
  const chartBoxW = W - 48;
  const chartBoxH = 290;

  if (series.length > 0 && chartView === 'preservation') {
    const plotLeft = chartBoxX + 78;
    const plotRight = chartBoxX + chartBoxW - 26;
    const plotW = plotRight - plotLeft;
    const plotTop = chartBoxY + 56;
    const plotBottom = chartBoxY + 250;
    const plotH = plotBottom - plotTop;

    const safeLimit = Math.max(0, activeScopeMddLimit);
    const vals = series.map((d) => d.value);
    const peaks = series.map((d) => d.runningPeak);
    const breaches = series.map((d) => d.runningPeak - safeLimit);

    let minV = Math.min(...vals, ...breaches);
    let maxV = Math.max(...vals, ...peaks);
    const span0 = maxV - minV || Math.abs(maxV) * 0.1 || 1_000_000;
    const maxLossVal = -safeLimit;
    const includeMaxLoss = safeLimit > 0 && minV - maxLossVal <= span0 * 0.85;
    if (includeMaxLoss) minV = Math.min(minV, maxLossVal);

    if (minV === maxV) {
      minV -= Math.abs(minV) * 0.08 || 1000;
      maxV += Math.abs(maxV) * 0.08 || 1000;
    } else {
      const padT = (maxV - minV) * 0.14;
      const padB = (maxV - minV) * (includeMaxLoss ? 0.1 : 0.14);
      minV -= padB;
      maxV += padT;
    }

    const getX = (idx: number) =>
      series.length === 1
        ? plotLeft + plotW / 2
        : plotLeft + (idx / (series.length - 1)) * plotW;
    const getY = (v: number) => plotTop + plotH - ((v - minV) / (maxV - minV)) * plotH;

    const pts = series.map((d, i) => ({
      x: getX(i),
      y: getY(d.value),
      peakY: getY(d.runningPeak),
      breachY: getY(d.runningPeak - safeLimit),
      d,
    }));

    const mtmPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const breachPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.breachY.toFixed(1)}`)
      .join(' ');
    const peakPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.peakY.toFixed(1)}`)
      .join(' ');

    const upper = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.peakY.toFixed(1)}`)
      .join(' ');
    const lower = pts
      .slice()
      .reverse()
      .map((p) => `L ${p.x.toFixed(1)} ${p.breachY.toFixed(1)}`)
      .join(' ');
    const presAreaPath = pts.length > 1 ? `${upper} ${lower} Z` : '';

    let worstIdx = 0;
    let bestIdx = 0;
    for (let i = 1; i < series.length; i++) {
      if (series[i].drawdownAmount < series[worstIdx].drawdownAmount) worstIdx = i;
      if (series[i].value >= series[bestIdx].value) bestIdx = i;
    }
    const worstPt = pts[worstIdx];
    const bestPt = pts[bestIdx];

    const yGrid = [0, 0.25, 0.5, 0.75, 1]
      .map((t) => {
        const v = minV + t * (maxV - minV);
        const y = getY(v);
        return `
          <line x1="${plotLeft}" y1="${y}" x2="${plotRight}" y2="${y}" stroke="#E2E8F0" stroke-width="1" />
          <text x="${plotLeft - 8}" y="${y + 3}" text-anchor="end" font-size="9.5" fill="#64748B">${esc(fmt(v, true))}</text>
        `;
      })
      .join('');

    const maxLossY = includeMaxLoss ? getY(maxLossVal) : null;
    const xLabelCount = Math.min(7, series.length);
    const xIndices: number[] = [];
    for (let k = 0; k < xLabelCount; k++) {
      xIndices.push(
        series.length === 1
          ? 0
          : Math.round((k / (xLabelCount - 1)) * (series.length - 1))
      );
    }
    const xLabelsSvg = Array.from(new Set(xIndices))
      .map((idx) => {
        const p = pts[idx];
        return `<text x="${p.x}" y="${plotBottom + 15}" text-anchor="middle" font-size="9.5" fill="#64748B">${esc(p.d.dateLabel)}</text>`;
      })
      .join('');

    chartsSvg = `
      <g>
        <rect x="${chartBoxX}" y="${chartBoxY}" width="${chartBoxW}" height="${chartBoxH}" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
        <text x="${chartBoxX + 18}" y="${chartBoxY + 24}" font-size="13" font-weight="700" fill="#0F172A">MDD Hard Limit &amp; Profit Preservation · <tspan fill="#007A76">${esc(scopeLabel)}</tspan></text>
        <text x="${chartBoxX + 18}" y="${chartBoxY + 40}" font-size="10.5" fill="#64748B">Peak before MDD: <tspan font-weight="700" fill="#0F172A">${esc(worstPt.d.runningPeakDateLabel)}</tspan> (${esc(fmt(worstPt.d.runningPeak, true))})  ·  MDD Reached: <tspan font-weight="700" fill="#DC2626">${esc(worstPt.d.dateLabel)}</tspan> (${esc(fmt(worstPt.d.drawdownAmount, true))} / ${worstPt.d.drawdownPct.toFixed(2)}%)</text>

        ${yGrid}
        ${presAreaPath ? `<path d="${presAreaPath}" fill="#10B981" fill-opacity="0.16" />` : ''}
        <path d="${peakPath}" fill="none" stroke="#10B981" stroke-opacity="0.45" stroke-width="1.1" />
        ${
          safeLimit > 0
            ? maxLossY !== null
              ? `<line x1="${plotLeft}" y1="${maxLossY}" x2="${plotRight}" y2="${maxLossY}" stroke="#F59E0B" stroke-width="1.5" />`
              : `<line x1="${plotLeft}" y1="${plotBottom}" x2="${plotRight}" y2="${plotBottom}" stroke="#F59E0B" stroke-width="1.2" stroke-dasharray="5 3" />
                 <text x="${plotRight}" y="${plotBottom - 5}" text-anchor="end" font-size="9" font-weight="600" fill="#B45309">Max loss breach point: ${esc(fmt(maxLossVal, true))}</text>`
            : ''
        }
        <path d="${breachPath}" fill="none" stroke="#DC2626" stroke-width="1.8" stroke-linejoin="round" />
        <path d="${mtmPath}" fill="none" stroke="#1D5B9B" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />

        ${
          safeLimit > 0 && bestPt.breachY - bestPt.peakY > 14
            ? `<line x1="${bestPt.x}" y1="${bestPt.peakY + 4}" x2="${bestPt.x}" y2="${bestPt.breachY - 3}" stroke="#991B1B" stroke-width="1.4" />
               <text x="${bestPt.x > plotRight - 140 ? bestPt.x - 6 : bestPt.x + 6}" y="${(bestPt.peakY + bestPt.breachY) / 2 + 3}" text-anchor="${bestPt.x > plotRight - 140 ? 'end' : 'start'}" font-size="9.5" font-weight="700" fill="#991B1B">${esc(activeLimitFullName)}: ${esc(fmt(safeLimit, true))}</text>`
            : ''
        }
        <circle cx="${bestPt.x}" cy="${bestPt.y}" r="4.2" fill="#16A34A" stroke="#FFFFFF" stroke-width="1.5" />
        <text x="${bestPt.x}" y="${Math.max(plotTop + 10, bestPt.y - 8)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#0F172A">${esc(fmt(bestPt.d.value, true))} (${esc(bestPt.d.dateLabel)})</text>

        ${xLabelsSvg}

        <g transform="translate(${chartBoxX + 360}, ${chartBoxY + 279})">
          <line x1="0" y1="-3" x2="16" y2="-3" stroke="#1D5B9B" stroke-width="2" />
          <text x="22" y="0" font-size="9.5" font-weight="600" fill="#334155">MTM</text>

          <line x1="72" y1="-3" x2="88" y2="-3" stroke="#DC2626" stroke-width="2" />
          <text x="94" y="0" font-size="9.5" font-weight="600" fill="#334155">MDD breach point</text>

          <rect x="206" y="-8" width="14" height="9" fill="#10B981" fill-opacity="0.22" stroke="#10B981" stroke-opacity="0.6" />
          <text x="226" y="0" font-size="9.5" font-weight="600" fill="#334155">Profit Preservation Area</text>

          <line x1="364" y1="-3" x2="380" y2="-3" stroke="#F59E0B" stroke-width="2" />
          <text x="386" y="0" font-size="9.5" font-weight="600" fill="#334155">Max loss breach point</text>
        </g>
      </g>
    `;
  } else if (series.length > 0) {
    const plotLeft = chartBoxX + 78;
    const plotRight = chartBoxX + chartBoxW - 26;
    const plotW = plotRight - plotLeft;
    const pnlTop = chartBoxY + 58;
    const pnlBottom = chartBoxY + 178;
    const pnlH = pnlBottom - pnlTop;

    const ddTop = chartBoxY + 196;
    const ddBottom = chartBoxY + 266;
    const ddH = ddBottom - ddTop;

    const vals = series.map((d) => d.value);
    const peaks = series.map((d) => d.runningPeak);
    let minV = Math.min(...vals, ...peaks);
    let maxV = Math.max(...vals, ...peaks);
    if (minV === maxV) {
      minV -= Math.abs(minV) * 0.05 || 1000;
      maxV += Math.abs(maxV) * 0.05 || 1000;
    } else {
      const pad = (maxV - minV) * 0.16;
      minV -= pad;
      maxV += pad;
    }

    const minObsDd = Math.min(0, ...series.map((d) => d.drawdownAmount));
    const ddFloorTarget =
      activeScopeMddLimit > 0 ? Math.min(minObsDd, -activeScopeMddLimit) : minObsDd;
    const ddFloor = ddFloorTarget === 0 ? -1_000_000 : ddFloorTarget * 1.15;

    const getX = (idx: number) =>
      series.length === 1
        ? plotLeft + plotW / 2
        : plotLeft + (idx / (series.length - 1)) * plotW;
    const getY = (v: number) => pnlTop + pnlH - ((v - minV) / (maxV - minV)) * pnlH;
    const getDdY = (dd: number) => ddTop + (Math.min(0, dd) / ddFloor) * ddH;

    const pts = series.map((d, i) => ({
      x: getX(i),
      y: getY(d.value),
      peakY: getY(d.runningPeak),
      ddY: getDdY(d.drawdownAmount),
      d,
    }));

    const linePath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const peakPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.peakY.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${pnlBottom} L ${pts[0].x.toFixed(1)} ${pnlBottom} Z`;
    const ddLinePath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.ddY.toFixed(1)}`)
      .join(' ');
    const ddAreaPath = `M ${pts[0].x.toFixed(1)} ${ddTop} ${pts
      .map((p) => `L ${p.x.toFixed(1)} ${p.ddY.toFixed(1)}`)
      .join(' ')} L ${pts[pts.length - 1].x.toFixed(1)} ${ddTop} Z`;

    let worstIdx = 0;
    for (let i = 1; i < series.length; i++) {
      if (series[i].drawdownAmount < series[worstIdx].drawdownAmount) worstIdx = i;
    }
    const worstPt = pts[worstIdx];
    const peakIdx = series.findIndex((s) => s.dateKey === worstPt.d.runningPeakDateKey);
    const peakPt = peakIdx >= 0 ? pts[peakIdx] : worstPt;

    const pnlGrid = [0, 0.5, 1]
      .map((t) => {
        const v = minV + t * (maxV - minV);
        const y = getY(v);
        return `
          <line x1="${plotLeft}" y1="${y}" x2="${plotRight}" y2="${y}" stroke="#E2E8F0" stroke-width="1" />
          <text x="${plotLeft - 8}" y="${y + 3}" text-anchor="end" font-size="9.5" fill="#64748B">${esc(fmt(v, true))}</text>
        `;
      })
      .join('');

    const ddGrid = [0, 0.5, 1]
      .map((t) => {
        const v = t * ddFloor;
        const y = getDdY(v);
        return `
          <line x1="${plotLeft}" y1="${y}" x2="${plotRight}" y2="${y}" stroke="${v === 0 ? '#CBD5E1' : '#F1F5F9'}" stroke-width="1" />
          <text x="${plotLeft - 8}" y="${y + 3}" text-anchor="end" font-size="9.5" fill="#64748B">${v === 0 ? '0' : esc(fmt(v, true))}</text>
        `;
      })
      .join('');

    const limitY = activeScopeMddLimit > 0 ? getDdY(-activeScopeMddLimit) : null;
    const xLabelCount = Math.min(7, series.length);
    const xIndices: number[] = [];
    for (let k = 0; k < xLabelCount; k++) {
      xIndices.push(
        series.length === 1
          ? 0
          : Math.round((k / (xLabelCount - 1)) * (series.length - 1))
      );
    }
    const xLabelsSvg = Array.from(new Set(xIndices))
      .map((idx) => {
        const p = pts[idx];
        return `<text x="${p.x}" y="${chartBoxY + 281}" text-anchor="middle" font-size="9.5" fill="#64748B">${esc(p.d.dateLabel)}</text>`;
      })
      .join('');

    chartsSvg = `
      <g>
        <rect x="${chartBoxX}" y="${chartBoxY}" width="${chartBoxW}" height="${chartBoxH}" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
        <text x="${chartBoxX + 18}" y="${chartBoxY + 24}" font-size="13" font-weight="700" fill="#0F172A">Historical P&amp;L &amp; Drawdown · <tspan fill="#007A76">${esc(scopeLabel)}</tspan></text>
        <text x="${chartBoxX + 18}" y="${chartBoxY + 40}" font-size="10.5" fill="#64748B">Peak before MDD: <tspan font-weight="700" fill="#0F172A">${esc(worstPt.d.runningPeakDateLabel)}</tspan> (${esc(fmt(worstPt.d.runningPeak, true))})  ·  MDD Reached: <tspan font-weight="700" fill="#DC2626">${esc(worstPt.d.dateLabel)}</tspan> (${esc(fmt(worstPt.d.drawdownAmount, true))} / ${worstPt.d.drawdownPct.toFixed(2)}%)</text>

        <g>
          <line x1="${plotRight - 220}" y1="${chartBoxY + 20}" x2="${plotRight - 202}" y2="${chartBoxY + 20}" stroke="#00A19C" stroke-width="2" />
          <text x="${plotRight - 196}" y="${chartBoxY + 23}" font-size="10" fill="#475569">P&amp;L</text>
          <line x1="${plotRight - 155}" y1="${chartBoxY + 20}" x2="${plotRight - 137}" y2="${chartBoxY + 20}" stroke="#94A3B8" stroke-width="1.5" stroke-dasharray="3 3" />
          <text x="${plotRight - 131}" y="${chartBoxY + 23}" font-size="10" fill="#475569">High-Water Mark</text>
        </g>

        ${pnlGrid}
        <path d="${peakPath}" fill="none" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="4 4" />
        <path d="${areaPath}" fill="url(#repPnlArea)" />
        <path d="${linePath}" fill="none" stroke="#00A19C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />

        ${
          worstPt.d.drawdownAmount < 0
            ? `<circle cx="${peakPt.x}" cy="${peakPt.y}" r="4" fill="#0F172A" stroke="#FFFFFF" stroke-width="1.5" />
               <text x="${peakPt.x}" y="${Math.max(pnlTop + 10, peakPt.y - 8)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#0F172A">Peak: ${esc(peakPt.d.dateLabel)}</text>`
            : ''
        }

        <text x="${plotLeft}" y="${ddTop - 6}" font-size="9.5" font-weight="600" fill="#64748B">Drawdown</text>
        ${
          limitY !== null
            ? `<text x="${plotRight}" y="${ddTop - 6}" text-anchor="end" font-size="9.5" font-weight="600" fill="#B45309">${esc(activeLimitFullName)} (-${esc(fmt(activeScopeMddLimit, true))})</text>`
            : ''
        }
        ${ddGrid}
        ${
          limitY !== null
            ? `<line x1="${plotLeft}" y1="${limitY}" x2="${plotRight}" y2="${limitY}" stroke="#D97706" stroke-width="1.4" stroke-dasharray="4 3" />`
            : ''
        }
        <path d="${ddAreaPath}" fill="url(#repDdArea)" />
        <path d="${ddLinePath}" fill="none" stroke="#DC2626" stroke-width="1.6" stroke-linejoin="round" />
        ${
          worstPt.d.drawdownAmount < 0
            ? `<circle cx="${worstPt.x}" cy="${worstPt.ddY}" r="4" fill="#DC2626" stroke="#FFFFFF" stroke-width="1.5" />
               <text x="${worstPt.x}" y="${Math.min(ddBottom + 10, worstPt.ddY + 13)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#DC2626">MDD: ${esc(worstPt.d.dateLabel)}</text>`
            : ''
        }
        ${xLabelsSvg}
      </g>
    `;
  }

  // --- Spot Prices & Exchange Rates Row (y = 716..840) ---
  const commoditySpots = (
    fxRateSummaries
      ? spotPriceSummaries.filter((s) => !isFxRateColumn(s))
      : spotPriceSummaries.filter((s) => !isFxRateColumn(s))
  ).slice(0, 5);
  const fxSpots = (
    fxRateSummaries ?? spotPriceSummaries.filter((s) => isFxRateColumn(s))
  ).slice(0, 4);

  const renderMarketCard = (
    sp: SpotPriceSummary,
    x: number,
    y: number,
    cardW: number,
    isFx: boolean
  ) => {
    const isUp = sp.change >= 0;
    const strokeHex = isUp ? '#00A19C' : '#DC2626';
    const prices = sp.history.map((h) => h.price);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const span = maxP - minP || 1;
    const sparkW = cardW - 24;
    const sparkH = 26;
    const sparkBaseX = x + 12;
    const sparkBaseY = y + 66;
    const sparkPath = sp.history
      .map((h, idx) => {
        const sx =
          sp.history.length === 1
            ? sparkBaseX + sparkW / 2
            : sparkBaseX + (idx / (sp.history.length - 1)) * sparkW;
        const sy = sparkBaseY + (1 - (h.price - minP) / span) * sparkH;
        return `${idx === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`;
      })
      .join(' ');

    const maxTitleLen = cardW < 200 ? 18 : 24;
    const borderStroke = isFx ? '#99D5D2' : '#E2E8F0';
    const cardFill = isFx ? '#FAFEFE' : '#FFFFFF';

    return `
      <g>
        <rect x="${x.toFixed(1)}" y="${y}" width="${cardW.toFixed(1)}" height="102" rx="12" fill="${cardFill}" stroke="${borderStroke}" />
        <text x="${(x + 12).toFixed(1)}" y="${y + 20}" font-size="11" font-weight="700" fill="#0F172A">${esc(truncateText(sp.label, maxTitleLen))}</text>
        <text x="${(x + cardW - 12).toFixed(1)}" y="${y + 20}" text-anchor="end" font-size="9.5" fill="#94A3B8">${esc(sp.latestDateLabel)}</text>
        <text x="${(x + 12).toFixed(1)}" y="${y + 33}" font-size="9.5" fill="${isFx ? '#007A76' : '#94A3B8'}" font-weight="${isFx ? '600' : '400'}">${esc(sp.unit)}</text>
        <text x="${(x + 12).toFixed(1)}" y="${y + 53}" font-size="16" font-weight="700" fill="#0F172A">${esc(formatSpotPrice(sp.latestPrice, sp.decimals))}</text>
        <text x="${(x + cardW - 12).toFixed(1)}" y="${y + 53}" text-anchor="end" font-size="10" font-weight="600" fill="${strokeHex}">${
          sp.previousPrice !== null
            ? `${esc(formatSignedSpotPrice(sp.change, sp.decimals))} (${esc(formatSignedPercent(sp.changePct))})`
            : '—'
        }</text>
        <path d="${sparkPath}" fill="none" stroke="${strokeHex}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      </g>
    `;
  };

  let marketRowSvg = '';
  const totalCards = commoditySpots.length + fxSpots.length;
  const hasBothMarketGroups = commoditySpots.length > 0 && fxSpots.length > 0;
  const cardGap = 12;
  const groupSplitGap = hasBothMarketGroups ? 26 : 0;
  const usableW = W - 48 - groupSplitGap - Math.max(0, totalCards - (hasBothMarketGroups ? 2 : 1)) * cardGap;
  const unitCardW = totalCards > 0 ? usableW / totalCards : W - 48;

  if (commoditySpots.length > 0) {
    marketRowSvg += `<text x="24" y="727" font-size="11" font-weight="700" fill="#334155">MARKET SPOT PRICES</text>`;
    commoditySpots.forEach((sp, i) => {
      const cx = 24 + i * (unitCardW + cardGap);
      marketRowSvg += renderMarketCard(sp, cx, 738, unitCardW, false);
    });
  }

  if (fxSpots.length > 0) {
    const fxStartX =
      commoditySpots.length > 0
        ? 24 + commoditySpots.length * unitCardW + Math.max(0, commoditySpots.length - 1) * cardGap + groupSplitGap
        : 24;

    if (hasBothMarketGroups) {
      const divX = fxStartX - groupSplitGap / 2;
      marketRowSvg += `<line x1="${divX.toFixed(1)}" y1="718" x2="${divX.toFixed(1)}" y2="840" stroke="#CBD5E1" stroke-width="1.2" stroke-dasharray="3 3" />`;
    }

    marketRowSvg += `<rect x="${fxStartX.toFixed(1)}" y="716" width="22" height="14" rx="4" fill="#0F172A" />`;
    marketRowSvg += `<text x="${(fxStartX + 11).toFixed(1)}" y="726" text-anchor="middle" font-size="8.5" font-weight="700" fill="#2EC4B6">FX</text>`;
    marketRowSvg += `<text x="${(fxStartX + 28).toFixed(1)}" y="727" font-size="11" font-weight="700" fill="#007A76">EXCHANGE RATES</text>`;

    fxSpots.forEach((sp, i) => {
      const fx = fxStartX + i * (unitCardW + cardGap);
      marketRowSvg += renderMarketCard(sp, fx, 738, unitCardW, true);
    });
  }

  // Narrative remark lines (supports formatted rich text)
  const toneVal = movementRemarkIsPositive ? 'pos' : 'neg';
  const defaultRemarkLines: RemarkLine[] = selectedEntity
    ? [
        {
          spans: [
            { text: 'The main driver for ' },
            { text: movementRemarkEntity, bold: true },
            { text: ' is caused by ' },
            { text: movementRemarkCause, bold: true },
            { text: ', moving the portfolio by ' },
            { text: movementRemarkDeltaText, bold: true, tone: toneVal },
            { text: ` (${movementRemarkPctText}).` },
          ],
        },
      ]
    : [
        {
          spans: [
            { text: 'The main driver is caused by ' },
            { text: movementRemarkCause, bold: true },
            { text: ', mainly affecting ' },
            { text: movementRemarkEntity, bold: true },
            { text: ' portfolio by ' },
            { text: movementRemarkDeltaText, bold: true, tone: toneVal },
            { text: ` (${movementRemarkPctText}).` },
          ],
        },
      ];

  const parsedCustomLines =
    customMovementRemark && customMovementRemark.trim().length > 0
      ? parseRemarkLines(customMovementRemark)
      : [];
  const remarkLinesToRender = wrapRemarkLinesForSvg(
    parsedCustomLines.length > 0 ? parsedCustomLines : defaultRemarkLines,
    148,
    2
  );
  const remarkSvgText =
    remarkLinesToRender.length <= 1
      ? renderSvgRemarkLine(
          remarkLinesToRender[0] ?? { bullet: false, spans: [{ text: '—' }] },
          44,
          260
        )
      : [
          renderSvgRemarkLine(remarkLinesToRender[0], 44, 253),
          renderSvgRemarkLine(remarkLinesToRender[1], 44, 269),
        ].join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="font-family: ${FONT_STACK};">
  <defs>
    <linearGradient id="repPnlArea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#00A19C" stop-opacity="0.22" />
      <stop offset="100%" stop-color="#00A19C" stop-opacity="0.01" />
    </linearGradient>
    <linearGradient id="repDdArea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#DC2626" stop-opacity="0.06" />
      <stop offset="100%" stop-color="#DC2626" stop-opacity="0.24" />
    </linearGradient>
  </defs>

  <!-- Canvas Background -->
  <rect x="0" y="0" width="${W}" height="${H}" fill="#F1F5F9" />

  <!-- Top Executive Header -->
  <rect x="0" y="0" width="${W}" height="62" fill="#0F172A" />
  <rect x="24" y="15" width="32" height="32" rx="8" fill="#00A19C" />
  <path d="M32 37 L38 29 L43 33 L49 23" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
  <text x="68" y="30" font-size="16" font-weight="700" fill="#FFFFFF">GREAT — PETRONAS Trading P&amp;L &amp; Risk Summary</text>
  <text x="68" y="46" font-size="11" fill="#94A3B8">Group Risk Exposure Analysis for Trading · ${esc(scopeLabel)} · ${esc(statusTitle)} View${gerlLabel ? ` · GERL ${esc(gerlLabel)}` : ''}</text>

  <text x="${W - 24}" y="29" text-anchor="end" font-size="12" font-weight="700" fill="#2EC4B6">EOD ${esc(eodLabel)} · ${esc(fxNote)}</text>
  <text x="${W - 24}" y="46" text-anchor="end" font-size="10.5" fill="#94A3B8">Generated ${esc(new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }))}</text>

  <!-- Row 1: 3 KPI Cards + 3 Speedometer Cards (y = 76..208) -->
  <!-- Card 1: Consolidated / Selected P&L (x=24, w=210) -->
  <g>
    <rect x="24" y="76" width="210" height="132" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="38" y="100" font-size="11" font-weight="600" fill="#475569">${esc(selectedEntity ? `${selectedEntity} P&L` : 'Consolidated P&L')}</text>
    <text x="220" y="100" text-anchor="end" font-size="10.5" fill="#64748B">${esc(eodLabel)}</text>
    <text x="38" y="138" font-size="20" font-weight="700" fill="#0F172A">${esc(latestActive ? fmt(latestActive.value, true) : '0.00')}</text>
    <text x="38" y="168" font-size="11" font-weight="600" fill="${(latestActive?.dailyChange ?? 0) >= 0 ? '#00A19C' : '#DC2626'}">${latestActive ? `${esc(fmtSigned(latestActive.dailyChange, true))} (${esc(formatSignedPercent(latestActive.dailyChangePct))})` : '—'}</text>
    <text x="38" y="186" font-size="10" fill="#94A3B8">${esc(prevActive ? `vs ${prevActive.dateLabel}` : 'DoD Change')}</text>
  </g>

  <!-- Card 2: Realized / Unrealized (x=246, w=206) -->
  <g>
    <rect x="246" y="76" width="206" height="132" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="260" y="100" font-size="11" font-weight="600" fill="#475569">Realized / Unrealized</text>
    <text x="438" y="100" text-anchor="end" font-size="10.5" fill="#64748B">${entitySummaries.length} books</text>
    <text x="260" y="124" font-size="10" fill="#64748B">Realized</text>
    <text x="260" y="145" font-size="14" font-weight="700" fill="#007A76">${esc(latestActive ? fmt(latestActive.realized, true) : '—')}</text>
    <text x="352" y="124" font-size="10" fill="#64748B">Unrealized</text>
    <text x="352" y="145" font-size="14" font-weight="700" fill="#1E293B">${esc(latestActive ? fmt(latestActive.unrealized, true) : '—')}</text>
    <rect x="260" y="168" width="174" height="8" rx="4" fill="#F1F5F9" />
    <rect x="260" y="168" width="${rBarW.toFixed(1)}" height="8" rx="4" fill="#00A19C" />
  </g>

  <!-- Card 3: Max Drawdown (x=464, w=210) -->
  <g>
    <rect x="464" y="76" width="210" height="132" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="478" y="100" font-size="11" font-weight="600" fill="#475569">Max Drawdown</text>
    <text x="660" y="100" text-anchor="end" font-size="10.5" font-weight="600" fill="#475569">${activeMddMetrics.maxDrawdownPct.toFixed(2)}%</text>
    <text x="478" y="138" font-size="20" font-weight="700" fill="#DC2626">${esc(fmt(activeMddMetrics.maxDrawdownAmount, true))}</text>
    <text x="478" y="168" font-size="10.5" fill="#64748B">Peak <tspan font-weight="700" fill="#0F172A">${esc(activeMddMetrics.mddPeakDateLabel)}</tspan> → MDD <tspan font-weight="700" fill="#DC2626">${esc(activeMddMetrics.maxDrawdownDateLabel)}</tspan></text>
    <text x="478" y="186" font-size="10" fill="#94A3B8">Peak Value: ${esc(fmt(activeMddMetrics.mddPeakValue, true))}</text>
  </g>

  <!-- Card 4 (Leftmost Speedometer): Current Drawdown vs GERL (x=686, w=234) -->
  <g>
    <rect x="686" y="76" width="234" height="132" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="699" y="99" font-size="10" font-weight="600" fill="#475569">Current DD vs GERL</text>
    <text x="907" y="99" text-anchor="end" font-size="9.5" font-weight="700" fill="${h0.hex}">${esc(h0.label)}</text>

    <path d="${arcPath(g0Cx, g0Cy, g0R, 0, 75)}" fill="none" stroke="#00A19C" stroke-width="7" />
    <path d="${arcPath(g0Cx, g0Cy, g0R, 75, 100)}" fill="none" stroke="#F59E0B" stroke-width="7" />
    <path d="${arcPath(g0Cx, g0Cy, g0R, 100, 120)}" fill="none" stroke="#DC2626" stroke-width="7" />
    <text x="${g0Cx - g0R - 8}" y="${g0Cy + 2}" text-anchor="end" font-size="7.5" font-weight="600" fill="#94A3B8">0%</text>
    <text x="${g0Cx + 20}" y="${g0Cy - g0R - 4}" font-size="7.5" font-weight="700" fill="#D97706">75%</text>
    <text x="${g0Cx + g0R + 3}" y="${g0Cy - 15}" font-size="7.5" font-weight="700" fill="#DC2626">100%</text>

    <polygon points="${n0.left.x.toFixed(1)},${n0.left.y.toFixed(1)} ${n0.right.x.toFixed(1)},${n0.right.y.toFixed(1)} ${n0.tip.x.toFixed(1)},${n0.tip.y.toFixed(1)}" fill="${h0.hex}" />
    <circle cx="${g0Cx}" cy="${g0Cy}" r="3.5" fill="#FFFFFF" stroke="${h0.hex}" stroke-width="2" />

    <text x="${g0Cx}" y="179" text-anchor="middle" font-size="13" font-weight="700" fill="${h0.hex}">${currDdGerlPct.toFixed(1)}% <tspan font-size="9.5" font-weight="500" fill="#64748B">/ ${esc(fmt(gerlTargetDisplay, true))}</tspan></text>
    <text x="${g0Cx}" y="195" text-anchor="middle" font-size="9" fill="#64748B">Curr DD ${esc(fmt(activeMddMetrics.currentDrawdownAmount, true))} · Headroom <tspan font-weight="700" fill="${currDdGerlHeadroom < 0 ? '#DC2626' : '#007A76'}">${esc(fmt(currDdGerlHeadroom, true))}</tspan></text>
  </g>

  <!-- Card 5 (Middle Speedometer): MDD Utilization vs Aggregated EMR (x=932, w=236) -->
  <g>
    <rect x="932" y="76" width="236" height="132" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="945" y="99" font-size="10" font-weight="600" fill="#475569">${esc(selectedEntity ? `${activeLimitName} Utilization` : 'MDD Util vs Agg. EMR')}</text>
    <text x="1155" y="99" text-anchor="end" font-size="9.5" font-weight="700" fill="${h1.hex}">${esc(h1.label)}</text>

    <path d="${arcPath(g1Cx, g1Cy, g1R, 0, 75)}" fill="none" stroke="#00A19C" stroke-width="7" />
    <path d="${arcPath(g1Cx, g1Cy, g1R, 75, 100)}" fill="none" stroke="#F59E0B" stroke-width="7" />
    <path d="${arcPath(g1Cx, g1Cy, g1R, 100, 120)}" fill="none" stroke="#DC2626" stroke-width="7" />
    <text x="${g1Cx - g1R - 8}" y="${g1Cy + 2}" text-anchor="end" font-size="7.5" font-weight="600" fill="#94A3B8">0%</text>
    <text x="${g1Cx + 20}" y="${g1Cy - g1R - 4}" font-size="7.5" font-weight="700" fill="#D97706">75%</text>
    <text x="${g1Cx + g1R + 3}" y="${g1Cy - 15}" font-size="7.5" font-weight="700" fill="#DC2626">100%</text>

    <polygon points="${n1.left.x.toFixed(1)},${n1.left.y.toFixed(1)} ${n1.right.x.toFixed(1)},${n1.right.y.toFixed(1)} ${n1.tip.x.toFixed(1)},${n1.tip.y.toFixed(1)}" fill="${h1.hex}" />
    <circle cx="${g1Cx}" cy="${g1Cy}" r="3.5" fill="#FFFFFF" stroke="${h1.hex}" stroke-width="2" />

    <text x="${g1Cx}" y="179" text-anchor="middle" font-size="13" font-weight="700" fill="${h1.hex}">${activeMddMetrics.utilizationPct.toFixed(1)}% <tspan font-size="9.5" font-weight="500" fill="#64748B">/ ${esc(fmt(activeMddMetrics.mddLimit, true))}</tspan></text>
    <text x="${g1Cx}" y="195" text-anchor="middle" font-size="9" fill="#64748B">Legroom: <tspan font-weight="700" fill="${activeMddMetrics.remainingLegroom < 0 ? '#DC2626' : '#334155'}">${esc(fmt(activeMddMetrics.remainingLegroom, true))}</tspan></text>
  </g>

  <!-- Card 6 (Rightmost Speedometer): Aggregated EMR vs GERL (x=1180, w=236) -->
  <g>
    <rect x="1180" y="76" width="236" height="132" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="1193" y="99" font-size="10" font-weight="600" fill="#475569">${esc(selectedEntity ? `${activeLimitFullName} vs GERL` : 'Aggregated EMR vs GERL')}</text>
    <text x="1403" y="99" text-anchor="end" font-size="9.5" font-weight="700" fill="${h2.hex}">${esc(h2.label)}</text>

    <path d="${arcPath(g2Cx, g2Cy, g2R, 0, 75)}" fill="none" stroke="#00A19C" stroke-width="7" />
    <path d="${arcPath(g2Cx, g2Cy, g2R, 75, 100)}" fill="none" stroke="#F59E0B" stroke-width="7" />
    <path d="${arcPath(g2Cx, g2Cy, g2R, 100, 120)}" fill="none" stroke="#DC2626" stroke-width="7" />
    <text x="${g2Cx - g2R - 8}" y="${g2Cy + 2}" text-anchor="end" font-size="7.5" font-weight="600" fill="#94A3B8">0%</text>
    <text x="${g2Cx + 20}" y="${g2Cy - g2R - 4}" font-size="7.5" font-weight="700" fill="#D97706">75%</text>
    <text x="${g2Cx + g2R + 3}" y="${g2Cy - 15}" font-size="7.5" font-weight="700" fill="#DC2626">100%</text>

    <polygon points="${n2.left.x.toFixed(1)},${n2.left.y.toFixed(1)} ${n2.right.x.toFixed(1)},${n2.right.y.toFixed(1)} ${n2.tip.x.toFixed(1)},${n2.tip.y.toFixed(1)}" fill="${h2.hex}" />
    <circle cx="${g2Cx}" cy="${g2Cy}" r="3.5" fill="#FFFFFF" stroke="${h2.hex}" stroke-width="2" />

    <text x="${g2Cx}" y="179" text-anchor="middle" font-size="13" font-weight="700" fill="${h2.hex}">${gerlUtilizationPct.toFixed(1)}% <tspan font-size="9.5" font-weight="500" fill="#64748B">/ ${esc(fmt(gerlTargetDisplay, true))}</tspan></text>
    <text x="${g2Cx}" y="195" text-anchor="middle" font-size="9" fill="#64748B">${esc(selectedEntity ? 'Limit' : 'EMR')} ${esc(fmt(activeScopeMddLimit, true))} · Headroom <tspan font-weight="700" fill="${gerlHeadroom < 0 ? '#DC2626' : '#334155'}">${esc(fmt(gerlHeadroom, true))}</tspan></text>
  </g>

  <!-- Row 2: Movement Remarks Banner (y = 222..276) -->
  <g>
    <rect x="24" y="222" width="${W - 48}" height="54" rx="12" fill="#FFFFFF" stroke="#E2E8F0" />
    <rect x="24" y="222" width="5" height="54" rx="2" fill="#00A19C" />
    <text x="44" y="239" font-size="10" font-weight="700" fill="#64748B">MOVEMENT REMARKS</text>
    ${remarkSvgText}
  </g>

  <!-- Row 3: Entities Header & Strip -->
  <text x="24" y="293" font-size="11.5" font-weight="700" fill="#334155">ENTITIES</text>
  ${
    entityLimitsVsGerlLabel
      ? `<text x="${W - 24}" y="293" text-anchor="end" font-size="10.5" font-weight="600" fill="#475569">${esc(entityLimitsVsGerlLabel)}</text>`
      : ''
  }
  ${entitiesSvg}

  <!-- Row 4: Historical P&L & Drawdown -->
  ${chartsSvg}

  <!-- Row 5: Spot Prices & Exchange Rates (FX) -->
  ${marketRowSvg}
</svg>`;
}

export async function downloadDashboardReportPdf(
  input: DashboardReportInput
): Promise<void> {
  const svgMarkup = buildReportSvg(input);
  const svgBlob = new Blob([svgMarkup], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const blobUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to render report SVG.'));
      image.src = blobUrl;
    });

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = H * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngDataUrl = canvas.toDataURL('image/png', 1.0);

    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'px',
      format: [W, H],
      hotfixes: ['px_scaling'],
    });
    pdf.addImage(pngDataUrl, 'PNG', 0, 0, W, H);

    const safeScope = input.scopeLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const safeDate = (input.latestActive?.dateKey ?? 'EOD').replace(/[^0-9-]+/g, '');
    pdf.save(`GREAT_Report_${safeScope}_${safeDate}_${input.currency}.pdf`);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
