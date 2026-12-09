import { jsPDF } from 'jspdf';
import {
  CurrencyCode,
  DailySeriesPoint,
  EntitySummary,
  FxRates,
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
} from './pnlCalculations';

export interface DashboardReportInput {
  scopeLabel: string;
  selectedEntity: string | null;
  statusFilter: StatusFilter;
  currency: CurrencyCode;
  fxRates: FxRates;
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
  entityLimitsVsGerlLabel?: string;
  isGerlScope?: boolean;
  entitySummaries: EntitySummary[];
  series: DailySeriesPoint[];
  spotPriceSummaries: SpotPriceSummary[];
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

function buildReportSvg(input: DashboardReportInput): string {
  const {
    scopeLabel,
    selectedEntity,
    statusFilter,
    currency,
    fxRates,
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
    entityLimitsVsGerlLabel,
    isGerlScope,
    entitySummaries,
    series,
    spotPriceSummaries,
  } = input;

  const fmt = (val: number, compact = false) =>
    formatCurrency(val, compact, currency, fxRates);
  const fmtSigned = (val: number, compact = false) =>
    formatSignedCurrency(val, compact, currency, fxRates);

  const eodLabel = latestActive?.dateLabel ?? '-';
  const fxNote =
    currency === 'USD'
      ? 'USD Base'
      : `${currency} (1 USD = ${fxRates[currency].toFixed(2)})`;
  const statusTitle = statusFilter === 'ALL' ? 'Total P&L' : statusFilter;

  // --- Card 2: Realized / Unrealized Bar ---
  const rVal = latestActive?.realized ?? 0;
  const uVal = latestActive?.unrealized ?? 0;
  const totalSplitAbs = Math.abs(rVal) + Math.abs(uVal);
  const rBarW = totalSplitAbs > 0 ? (Math.abs(rVal) / totalSplitAbs) * 293 : 0;

  // --- Card 4: Speedometer Geometry ---
  const gCx = 1249;
  const gCy = 166;
  const gR = 44;
  const clampedNeedlePct = Math.max(0, Math.min(120, activeMddMetrics.utilizationPct));
  const needleRad = Math.PI * (1 - clampedNeedlePct / 120);
  const needleTip = {
    x: gCx + (gR - 7) * Math.cos(needleRad),
    y: gCy - (gR - 7) * Math.sin(needleRad),
  };
  const needleLeft = {
    x: gCx + 3 * Math.cos(needleRad + Math.PI / 2),
    y: gCy - 3 * Math.sin(needleRad + Math.PI / 2),
  };
  const needleRight = {
    x: gCx + 3 * Math.cos(needleRad - Math.PI / 2),
    y: gCy - 3 * Math.sin(needleRad - Math.PI / 2),
  };
  const healthLabel =
    activeMddMetrics.healthStatus === 'breach'
      ? 'Breached'
      : activeMddMetrics.healthStatus === 'warning'
        ? 'Watch'
        : 'Within Limit';
  const healthHex =
    activeMddMetrics.healthStatus === 'breach'
      ? '#DC2626'
      : activeMddMetrics.healthStatus === 'warning'
        ? '#D97706'
        : '#007A76';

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

      return `
        <g>
          <rect x="${x}" y="${y}" width="${entCardW}" height="96" rx="12" fill="${bg}" stroke="${border}" stroke-width="${isSel ? 1.5 : 1}" />
          <text x="${x + 12}" y="${y + 20}" font-size="12" font-weight="700" fill="${titleFill}">${esc(item.entity)}</text>
          <text x="${x + entCardW - 12}" y="${y + 20}" text-anchor="end" font-size="10.5" fill="${subFill}">${item.sharePct.toFixed(1)}%</text>
          <text x="${x + 12}" y="${y + 42}" font-size="14.5" font-weight="700" fill="${valFill}">${esc(fmt(item.latestPnl, true))}</text>
          <text x="${x + 12}" y="${y + 58}" font-size="10.5" font-weight="600" fill="${deltaColor}">${esc(fmtSigned(item.dailyChange, true))} (${esc(formatSignedPercent(item.dailyChangePct))})</text>
          <line x1="${x + 12}" y1="${y + 68}" x2="${x + entCardW - 12}" y2="${y + 68}" stroke="${isSel ? '#1E293B' : '#F1F5F9'}" stroke-width="1" />
          <text x="${x + 12}" y="${y + 81}" font-size="9.5" fill="${subFill}">MDD ${esc(fmt(item.mddLimit, true))}</text>
          <text x="${x + entCardW - 12}" y="${y + 81}" text-anchor="end" font-size="10" font-weight="700" fill="${barFill}">${item.mddUtilizationPct.toFixed(1)}%</text>
          <rect x="${x + 12}" y="${y + 86}" width="${entCardW - 24}" height="4" rx="2" fill="${barBg}" />
          <rect x="${x + 12}" y="${y + 86}" width="${barFillW.toFixed(1)}" height="4" rx="2" fill="${barFill}" />
        </g>
      `;
    })
    .join('');

  // --- Charts Section (y = 410..700) ---
  let chartsSvg = '';
  const chartBoxX = 24;
  const chartBoxY = 410;
  const chartBoxW = W - 48;
  const chartBoxH = 290;

  if (series.length > 0) {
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
            ? `<text x="${plotRight}" y="${ddTop - 6}" text-anchor="end" font-size="9.5" font-weight="600" fill="#B45309">MDD Limit (-${esc(fmt(activeScopeMddLimit, true))})</text>`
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

  // --- Spot Prices Row (y = 716..840) ---
  const visibleSpots = spotPriceSummaries.slice(0, 6);
  const spotCount = Math.max(1, visibleSpots.length);
  const spotGap = 14;
  const spotTotalW = W - 48;
  const spotCardW = (spotTotalW - spotGap * (spotCount - 1)) / spotCount;

  const spotsSvg = visibleSpots
    .map((sp, i) => {
      const x = 24 + i * (spotCardW + spotGap);
      const y = 738;
      const isUp = sp.change >= 0;
      const strokeHex = isUp ? '#00A19C' : '#DC2626';

      const prices = sp.history.map((h) => h.price);
      const minP = Math.min(...prices);
      const maxP = Math.max(...prices);
      const span = maxP - minP || 1;
      const sparkW = spotCardW - 28;
      const sparkH = 26;
      const sparkBaseX = x + 14;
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

      return `
        <g>
          <rect x="${x}" y="${y}" width="${spotCardW}" height="102" rx="12" fill="#FFFFFF" stroke="#E2E8F0" />
          <text x="${x + 14}" y="${y + 20}" font-size="11" font-weight="700" fill="#0F172A">${esc(truncateText(sp.label, 24))}</text>
          <text x="${x + spotCardW - 14}" y="${y + 20}" text-anchor="end" font-size="10" fill="#94A3B8">${esc(sp.latestDateLabel)}</text>
          <text x="${x + 14}" y="${y + 33}" font-size="9.5" fill="#94A3B8">${esc(sp.unit)}</text>
          <text x="${x + 14}" y="${y + 53}" font-size="17" font-weight="700" fill="#0F172A">${esc(formatSpotPrice(sp.latestPrice, sp.decimals))}</text>
          <text x="${x + spotCardW - 14}" y="${y + 53}" text-anchor="end" font-size="10.5" font-weight="600" fill="${strokeHex}">${
            sp.previousPrice !== null
              ? `${esc(formatSignedSpotPrice(sp.change, sp.decimals))} (${esc(formatSignedPercent(sp.changePct))})`
              : '—'
          }</text>
          <path d="${sparkPath}" fill="none" stroke="${strokeHex}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </g>
      `;
    })
    .join('');

  // Narrative remark line
  const autoRemark = selectedEntity
    ? `The main driver for ${movementRemarkEntity} is caused by ${movementRemarkCause}, moving the portfolio by ${movementRemarkDeltaText} (${movementRemarkPctText}).`
    : `The main driver is caused by ${movementRemarkCause}, mainly affecting ${movementRemarkEntity} portfolio by ${movementRemarkDeltaText} (${movementRemarkPctText}).`;
  const remarkFull = customMovementRemark && customMovementRemark.trim().length > 0
    ? customMovementRemark.trim()
    : autoRemark;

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

  <!-- Row 1: 4 KPI Cards (y = 76..208) -->
  <!-- Card 1: Consolidated / Selected P&L -->
  <g>
    <rect x="24" y="76" width="333" height="132" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="42" y="100" font-size="11.5" font-weight="600" fill="#475569">${esc(selectedEntity ? `${selectedEntity} P&L` : 'Consolidated P&L')}</text>
    <text x="339" y="100" text-anchor="end" font-size="11" fill="#64748B">${esc(eodLabel)}</text>
    <text x="42" y="138" font-size="22" font-weight="700" fill="#0F172A">${esc(latestActive ? fmt(latestActive.value) : '0.00')}</text>
    <text x="42" y="168" font-size="12" font-weight="600" fill="${(latestActive?.dailyChange ?? 0) >= 0 ? '#00A19C' : '#DC2626'}">${latestActive ? `${esc(fmtSigned(latestActive.dailyChange, true))} (${esc(formatSignedPercent(latestActive.dailyChangePct))})` : '—'}</text>
    <text x="42" y="186" font-size="10.5" fill="#94A3B8">${esc(prevActive ? `vs ${prevActive.dateLabel}` : 'DoD Change')}</text>
  </g>

  <!-- Card 2: Realized / Unrealized -->
  <g>
    <rect x="377" y="76" width="333" height="132" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="395" y="100" font-size="11.5" font-weight="600" fill="#475569">Realized / Unrealized</text>
    <text x="692" y="100" text-anchor="end" font-size="11" fill="#64748B">${entitySummaries.length} books</text>
    <text x="395" y="124" font-size="10.5" fill="#64748B">Realized</text>
    <text x="395" y="145" font-size="16" font-weight="700" fill="#007A76">${esc(latestActive ? fmt(latestActive.realized, true) : '—')}</text>
    <text x="548" y="124" font-size="10.5" fill="#64748B">Unrealized</text>
    <text x="548" y="145" font-size="16" font-weight="700" fill="#1E293B">${esc(latestActive ? fmt(latestActive.unrealized, true) : '—')}</text>
    <rect x="395" y="168" width="293" height="8" rx="4" fill="#F1F5F9" />
    <rect x="395" y="168" width="${rBarW.toFixed(1)}" height="8" rx="4" fill="#00A19C" />
  </g>

  <!-- Card 3: Max Drawdown -->
  <g>
    <rect x="730" y="76" width="333" height="132" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="748" y="100" font-size="11.5" font-weight="600" fill="#475569">Max Drawdown</text>
    <text x="1045" y="100" text-anchor="end" font-size="11" font-weight="600" fill="#475569">${activeMddMetrics.maxDrawdownPct.toFixed(2)}%</text>
    <text x="748" y="138" font-size="22" font-weight="700" fill="#DC2626">${esc(fmt(activeMddMetrics.maxDrawdownAmount))}</text>
    <text x="748" y="168" font-size="11.5" fill="#64748B">Peak <tspan font-weight="700" fill="#0F172A">${esc(activeMddMetrics.mddPeakDateLabel)}</tspan> → MDD <tspan font-weight="700" fill="#DC2626">${esc(activeMddMetrics.maxDrawdownDateLabel)}</tspan></text>
    <text x="748" y="186" font-size="10.5" fill="#94A3B8">Peak Value: ${esc(fmt(activeMddMetrics.mddPeakValue, true))}</text>
  </g>

  <!-- Card 4: MDD / GERL Utilization Speedometer -->
  <g>
    <rect x="1083" y="76" width="333" height="132" rx="14" fill="#FFFFFF" stroke="#E2E8F0" />
    <text x="1101" y="100" font-size="11.5" font-weight="600" fill="#475569">${isGerlScope && !selectedEntity ? 'GERL Utilization' : 'MDD Utilization'}</text>
    <text x="1398" y="100" text-anchor="end" font-size="11" font-weight="700" fill="${healthHex}">${esc(healthLabel)}</text>

    <!-- Speedometer Arc (0-75-100-120%) -->
    <path d="${arcPath(gCx, gCy, gR, 0, 75)}" fill="none" stroke="#00A19C" stroke-width="8" />
    <path d="${arcPath(gCx, gCy, gR, 75, 100)}" fill="none" stroke="#F59E0B" stroke-width="8" />
    <path d="${arcPath(gCx, gCy, gR, 100, 120)}" fill="none" stroke="#DC2626" stroke-width="8" />
    <text x="${gCx - gR - 14}" y="${gCy + 2}" font-size="8.5" font-weight="600" fill="#94A3B8">0%</text>
    <text x="${gCx + 24}" y="${gCy - gR - 6}" font-size="8.5" font-weight="700" fill="#D97706">75%</text>
    <text x="${gCx + gR + 4}" y="${gCy - 18}" font-size="8.5" font-weight="700" fill="#DC2626">100%</text>

    <polygon points="${needleLeft.x.toFixed(1)},${needleLeft.y.toFixed(1)} ${needleRight.x.toFixed(1)},${needleRight.y.toFixed(1)} ${needleTip.x.toFixed(1)},${needleTip.y.toFixed(1)}" fill="${healthHex}" />
    <circle cx="${gCx}" cy="${gCy}" r="4" fill="#FFFFFF" stroke="${healthHex}" stroke-width="2" />

    <text x="${gCx}" y="183" text-anchor="middle" font-size="15" font-weight="700" fill="${healthHex}">${activeMddMetrics.utilizationPct.toFixed(1)}% <tspan font-size="10.5" font-weight="500" fill="#64748B">/ ${esc(fmt(activeMddMetrics.mddLimit, true))}</tspan></text>
    <text x="${gCx}" y="198" text-anchor="middle" font-size="10" fill="#64748B">Legroom: <tspan font-weight="700" fill="${activeMddMetrics.remainingLegroom < 0 ? '#DC2626' : '#334155'}">${esc(fmt(activeMddMetrics.remainingLegroom, true))}</tspan></text>
  </g>

  <!-- Row 2: Movement Remarks Banner (y = 222..270) -->
  <g>
    <rect x="24" y="222" width="${W - 48}" height="48" rx="12" fill="#FFFFFF" stroke="#E2E8F0" />
    <rect x="24" y="222" width="5" height="48" rx="2" fill="#00A19C" />
    <text x="44" y="241" font-size="10" font-weight="700" fill="#64748B">MOVEMENT REMARKS</text>
    <text x="44" y="259" font-size="12.5" font-weight="600" fill="${customMovementRemark ? '#0F172A' : movementRemarkIsPositive ? '#0F172A' : '#991B1B'}">${esc(truncateText(remarkFull, 155))}</text>
  </g>

  <!-- Row 3: Entities Header & Strip -->
  <text x="24" y="292" font-size="11.5" font-weight="700" fill="#334155">ENTITIES</text>
  ${
    entityLimitsVsGerlLabel
      ? `<text x="${W - 24}" y="292" text-anchor="end" font-size="10.5" font-weight="600" fill="#475569">${esc(entityLimitsVsGerlLabel)}</text>`
      : ''
  }
  ${entitiesSvg}

  <!-- Row 4: Historical P&L & Drawdown -->
  ${chartsSvg}

  <!-- Row 5: Spot Prices -->
  <text x="24" y="728" font-size="11.5" font-weight="700" fill="#334155">MARKET SPOT PRICES</text>
  ${spotsSvg}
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
