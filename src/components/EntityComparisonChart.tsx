import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Layers, RotateCcw } from 'lucide-react';
import {
  CurrencyCode,
  DailySeriesPoint,
  FxRates,
  HistoricalFxRow,
  PnlRecord,
  StatusFilter,
} from '../types/pnl';
import {
  UNIT_FX_RATES,
  computeDailySeries,
  formatCurrency,
  formatSignedCurrency,
} from '../utils/pnlCalculations';
import { InfoTip } from './InfoTip';

type ComparisonMode = 'absolute' | 'delta';

interface EntityComparisonChartProps {
  records: PnlRecord[];
  consolidatedSeries: DailySeriesPoint[];
  entityNames: string[];
  selectedEntity: string | null;
  statusFilter: StatusFilter;
  onStatusFilterChange: (next: StatusFilter) => void;
  currency: CurrencyCode;
  fxRates: FxRates;
  historicalFxRows: HistoricalFxRow[];
}

const CHART_WIDTH = 960;
const CHART_HEIGHT = 320;
const PAD_LEFT = 76;
const PAD_RIGHT = 28;
const PAD_TOP = 24;
const PAD_BOTTOM = 30;

const GROUP_COLOR = '#0F172A';

const ENTITY_COLOR_MAP: Record<string, string> = {
  PETCO: '#00A19C',
  PLL: '#2563EB',
  PEGT: '#D97706',
  PECL: '#7C3AED',
  PREFCHEM: '#DC2626',
  PLI: '#059669',
};

const FALLBACK_PALETTE = [
  '#0891B2',
  '#EA580C',
  '#4F46E5',
  '#BE185D',
  '#65A30D',
  '#64748B',
];

function getEntityColor(entity: string, index: number): string {
  const mapped = ENTITY_COLOR_MAP[entity.toUpperCase()];
  if (mapped) return mapped;
  return FALLBACK_PALETTE[index % FALLBACK_PALETTE.length];
}

interface SeriesLine {
  id: string;
  label: string;
  color: string;
  isGroup: boolean;
  values: Array<number | null>; // aligned with masterDates
  rawValues: Array<number | null>; // original P&L values for tooltip display
  dodValues: Array<number | null>;
  latestValue: number;
  latestDelta: number;
}

export const EntityComparisonChart: React.FC<EntityComparisonChartProps> = ({
  records,
  consolidatedSeries,
  entityNames,
  selectedEntity,
  statusFilter,
  onStatusFilterChange,
  currency,
  fxRates,
  historicalFxRows,
}) => {
  const [mode, setMode] = useState<ComparisonMode>('absolute');
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [hoveredLegendId, setHoveredLegendId] = useState<string | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const { masterDates, allLines } = useMemo(() => {
    const dates = consolidatedSeries.map((pt) => ({
      dateKey: pt.dateKey,
      dateLabel: pt.dateLabel,
    }));

    if (dates.length === 0) {
      return { masterDates: dates, allLines: [] as SeriesLine[] };
    }

    const buildLine = (
      id: string,
      label: string,
      color: string,
      isGroup: boolean,
      series: DailySeriesPoint[]
    ): SeriesLine => {
      const byDate = new Map<string, DailySeriesPoint>();
      for (const pt of series) {
        byDate.set(pt.dateKey, pt);
      }

      const rawValues: Array<number | null> = dates.map((d) => {
        const pt = byDate.get(d.dateKey);
        return pt ? pt.value : null;
      });
      const dodValues: Array<number | null> = dates.map((d) => {
        const pt = byDate.get(d.dateKey);
        return pt ? pt.dailyChange : null;
      });

      const firstValid = rawValues.find((v): v is number => v !== null) ?? 0;
      const values: Array<number | null> =
        mode === 'delta'
          ? rawValues.map((v) => (v !== null ? v - firstValid : null))
          : rawValues;

      let latestRaw = 0;
      let latestDelta = 0;
      for (let i = rawValues.length - 1; i >= 0; i--) {
        const rv = rawValues[i];
        if (rv !== null) {
          latestRaw = rv;
          latestDelta = rv - firstValid;
          break;
        }
      }

      return {
        id,
        label,
        color,
        isGroup,
        values,
        rawValues,
        dodValues,
        latestValue: latestRaw,
        latestDelta,
      };
    };

    const groupLine = buildLine(
      '__GROUP__',
      'PETRONAS Group',
      GROUP_COLOR,
      true,
      consolidatedSeries
    );

    const entityLines = entityNames.map((entity, idx) => {
      const entSeries = computeDailySeries(
        records,
        entity,
        statusFilter,
        currency,
        fxRates,
        historicalFxRows
      );
      return buildLine(
        entity,
        entity,
        getEntityColor(entity, idx),
        false,
        entSeries
      );
    });

    return {
      masterDates: dates,
      allLines: [groupLine, ...entityLines],
    };
  }, [
    records,
    consolidatedSeries,
    entityNames,
    statusFilter,
    currency,
    fxRates,
    historicalFxRows,
    mode,
  ]);

  const visibleLines = useMemo(
    () => allLines.filter((line) => !hiddenIds.has(line.id)),
    [allLines, hiddenIds]
  );

  const geometry = useMemo(() => {
    if (masterDates.length === 0 || visibleLines.length === 0) {
      return null;
    }

    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const line of visibleLines) {
      for (const v of line.values) {
        if (v !== null && Number.isFinite(v)) {
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
        }
      }
    }

    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
      return null;
    }

    // Include 0 baseline so scale comparison is always intuitive
    if (minVal > 0 && mode === 'delta') minVal = 0;
    if (maxVal < 0 && mode === 'delta') maxVal = 0;
    if (minVal > 0 && minVal < maxVal * 0.25) minVal = 0;

    if (minVal === maxVal) {
      const pad = Math.abs(minVal) * 0.08 || 1_000_000;
      minVal -= pad;
      maxVal += pad;
    } else {
      const rangePad = (maxVal - minVal) * 0.1;
      minVal -= rangePad;
      maxVal += rangePad;
    }

    const getX = (index: number) => {
      if (masterDates.length === 1) return PAD_LEFT + plotWidth / 2;
      return PAD_LEFT + (index / (masterDates.length - 1)) * plotWidth;
    };

    const getY = (val: number) => {
      const ratio = (val - minVal) / (maxVal - minVal);
      return PAD_TOP + plotHeight - ratio * plotHeight;
    };

    const zeroY = minVal <= 0 && maxVal >= 0 ? getY(0) : null;

    const paths = visibleLines.map((line) => {
      const segments: string[] = [];
      let penDown = false;
      let lastPoint: { x: number; y: number; value: number } | null = null;

      for (let idx = 0; idx < line.values.length; idx++) {
        const v = line.values[idx];
        if (v === null || !Number.isFinite(v)) {
          penDown = false;
          continue;
        }
        const x = getX(idx);
        const y = getY(v);
        segments.push(`${penDown ? 'L' : 'M'} ${x.toFixed(2)} ${y.toFixed(2)}`);
        penDown = true;
        lastPoint = { x, y, value: v };
      }

      return {
        line,
        d: segments.join(' '),
        lastPoint,
      };
    });

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const val = minVal + t * (maxVal - minVal);
      return {
        val,
        y: getY(val),
        label:
          mode === 'delta'
            ? formatSignedCurrency(val, true, currency, UNIT_FX_RATES)
            : formatCurrency(val, true, currency, UNIT_FX_RATES),
      };
    });

    const maxLabels = Math.min(7, masterDates.length);
    const xLabelIndices: number[] = [];
    if (masterDates.length <= maxLabels) {
      for (let i = 0; i < masterDates.length; i++) xLabelIndices.push(i);
    } else {
      for (let k = 0; k < maxLabels; k++) {
        xLabelIndices.push(
          Math.round((k / (maxLabels - 1)) * (masterDates.length - 1))
        );
      }
    }

    return {
      getX,
      getY,
      zeroY,
      paths,
      yTicks,
      xLabelIndices,
    };
  }, [masterDates, visibleLines, mode, currency, plotWidth, plotHeight]);

  const toggleLine = (id: string) => {
    setHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        // Keep at least one line visible
        if (allLines.length - next.size > 1) {
          next.add(id);
        }
      }
      return next;
    });
  };

  const resetHidden = () => setHiddenIds(new Set());

  const updateHoverFromClientX = (clientX: number) => {
    if (!containerRef.current || masterDates.length === 0) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width === 0) return;
    const relX = ((clientX - rect.left) / rect.width) * CHART_WIDTH;
    const clamped = Math.max(PAD_LEFT, Math.min(CHART_WIDTH - PAD_RIGHT, relX));
    const ratio = (clamped - PAD_LEFT) / plotWidth;
    const idx = Math.round(ratio * (masterDates.length - 1));
    setHoverIndex(Math.max(0, Math.min(masterDates.length - 1, idx)));
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    updateHoverFromClientX(e.clientX);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (touch) updateHoverFromClientX(touch.clientX);
  };

  const activeHoverX =
    geometry && hoverIndex !== null ? geometry.getX(hoverIndex) : null;

  const hoverRows = useMemo(() => {
    if (hoverIndex === null) return [];
    const groupRow = visibleLines.find((l) => l.isGroup);
    const entityRows = visibleLines
      .filter((l) => !l.isGroup)
      .sort((a, b) => {
        const av = a.values[hoverIndex] ?? -Infinity;
        const bv = b.values[hoverIndex] ?? -Infinity;
        return bv - av;
      });
    return groupRow ? [groupRow, ...entityRows] : entityRows;
  }, [hoverIndex, visibleLines]);

  const getLineOpacity = (line: SeriesLine) => {
    if (hoveredLegendId !== null) {
      return hoveredLegendId === line.id ? 1 : 0.16;
    }
    if (selectedEntity) {
      if (line.isGroup || line.id === selectedEntity) return 1;
      return 0.28;
    }
    return 1;
  };

  const getLineWidth = (line: SeriesLine) => {
    if (hoveredLegendId === line.id) return line.isGroup ? 3.5 : 3;
    if (selectedEntity && line.id === selectedEntity) return 2.8;
    return line.isGroup ? 2.75 : 1.9;
  };

  return (
    <section
      aria-label="Entity P&L vs PETRONAS Group Trend"
      className="bg-white border border-slate-200 rounded-2xl shadow-sm p-3.5 sm:p-5"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base font-bold text-slate-800">
              Entity P&amp;L vs PETRONAS Group
            </h2>
            <InfoTip text="Compares each trading entity's daily P&L trajectory directly against the aggregated PETRONAS Group curve without MDD limit lines. Switch to Δ from Start to compare co-movement across different book sizes. Click any legend item to toggle or hover to spotlight." />
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {mode === 'absolute'
              ? `Daily P&L (${currency}) overlaid against aggregated Group trend — MDD limit lines omitted for clarity.`
              : `Cumulative change (${currency}) relative to each curve's first EOD to compare direction across entity sizes.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Scale Switcher */}
          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70"
            role="group"
            aria-label="Comparison Scale Mode"
          >
            <button
              type="button"
              onClick={() => setMode('absolute')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'absolute'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Absolute P&amp;L
            </button>
            <button
              type="button"
              onClick={() => setMode('delta')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'delta'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Δ from Start
            </button>
          </div>

          {/* Synced Status Filter */}
          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70"
            role="group"
            aria-label="Comparison P&L Status Filter"
          >
            {(['ALL', 'Realized', 'Unrealized'] as StatusFilter[]).map((opt) => {
              const active = statusFilter === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onStatusFilterChange(opt)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {opt === 'ALL' ? 'Total P&L' : opt}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive Chart */}
      {!geometry || masterDates.length === 0 ? (
        <div className="py-14 text-center text-sm text-slate-500">
          No historical entity EOD data available.
        </div>
      ) : (
        <div className="mt-4">
          <p className="sm:hidden text-[11px] text-slate-400 mb-1.5">
            Swipe chart horizontally · tap any date to compare
          </p>
          <div className="overflow-x-auto custom-scrollbar -mx-1 px-1 pb-1">
            <div
              ref={containerRef}
              onMouseMove={handlePointerMove}
              onTouchStart={handleTouchMove}
              onTouchMove={handleTouchMove}
              onMouseLeave={() => setHoverIndex(null)}
              className="relative min-w-[600px] sm:min-w-0 select-none cursor-crosshair"
            >
              {/* Floating Hover Tooltip (tablet & desktop only) */}
              <AnimatePresence>
                {hoverIndex !== null && activeHoverX !== null && masterDates[hoverIndex] && (
                  <motion.div
                    key="comp-tooltip"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12 }}
                    style={{
                      left:
                        activeHoverX > CHART_WIDTH * 0.62
                          ? undefined
                          : `${(activeHoverX / CHART_WIDTH) * 100}%`,
                      right:
                        activeHoverX > CHART_WIDTH * 0.62
                          ? `${((CHART_WIDTH - activeHoverX) / CHART_WIDTH) * 100}%`
                          : undefined,
                    }}
                    className={`hidden sm:block pointer-events-none absolute top-2 z-20 w-72 bg-slate-900 text-white rounded-xl p-3.5 shadow-xl border border-slate-700 ${
                      activeHoverX > CHART_WIDTH * 0.62 ? 'mr-3' : 'ml-3'
                    }`}
                  >
                <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2">
                  <span className="text-xs font-bold text-[#2EC4B6]">
                    EOD {masterDates[hoverIndex].dateLabel}
                  </span>
                  <span className="text-[10.5px] text-slate-400">
                    {mode === 'delta' ? 'Δ from Start' : 'Daily P&L'}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs tabular-nums">
                  {hoverRows.map((row) => {
                    const val = row.values[hoverIndex];
                    if (val === null) return null;
                    const dod = row.dodValues[hoverIndex];
                    return (
                      <div
                        key={row.id}
                        className={`flex items-center justify-between gap-2 ${
                          row.isGroup ? 'pb-1.5 mb-1 border-b border-slate-800' : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                            style={{
                              backgroundColor: row.isGroup ? '#FFFFFF' : row.color,
                            }}
                          />
                          <span
                            className={`truncate ${
                              row.isGroup
                                ? 'font-bold text-white'
                                : 'text-slate-300'
                            }`}
                          >
                            {row.label}
                          </span>
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            className={`font-semibold ${
                              row.isGroup ? 'text-white' : 'text-slate-100'
                            }`}
                          >
                            {mode === 'delta'
                              ? formatSignedCurrency(val, true, currency, UNIT_FX_RATES)
                              : formatCurrency(val, true, currency, UNIT_FX_RATES)}
                          </span>
                          {dod !== null && hoverIndex > 0 && (
                            <span
                              className={`ml-1.5 text-[10px] ${
                                dod >= 0 ? 'text-[#2EC4B6]' : 'text-red-400'
                              }`}
                            >
                              {formatSignedCurrency(dod, true, currency, UNIT_FX_RATES)}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            className="w-full h-auto overflow-visible"
            role="img"
            aria-label="Entity P&L comparison overlaid with PETRONAS Group trend"
          >
            {/* Horizontal Gridlines & Y-Axis Ticks */}
            {geometry.yTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={PAD_LEFT}
                  x2={CHART_WIDTH - PAD_RIGHT}
                  y1={tick.y}
                  y2={tick.y}
                  stroke="#E2E8F0"
                  strokeWidth="1"
                />
                <text
                  x={PAD_LEFT - 10}
                  y={tick.y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[11px] tabular-nums"
                >
                  {tick.label}
                </text>
              </g>
            ))}

            {/* Zero Baseline */}
            {geometry.zeroY !== null && (
              <line
                x1={PAD_LEFT}
                x2={CHART_WIDTH - PAD_RIGHT}
                y1={geometry.zeroY}
                y2={geometry.zeroY}
                stroke="#94A3B8"
                strokeWidth="1.25"
                strokeDasharray="4 4"
              />
            )}

            {/* Vertical Crosshair */}
            {activeHoverX !== null && (
              <line
                x1={activeHoverX}
                x2={activeHoverX}
                y1={PAD_TOP}
                y2={PAD_TOP + plotHeight}
                stroke="#007A76"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

            {/* Entity Lines (drawn first so Group line sits crisply on top when highlighted, or hovered line on top) */}
            {geometry.paths
              .slice()
              .sort((a, b) => {
                if (hoveredLegendId === a.line.id) return 1;
                if (hoveredLegendId === b.line.id) return -1;
                if (selectedEntity === a.line.id) return 1;
                if (selectedEntity === b.line.id) return -1;
                if (a.line.isGroup) return 1;
                if (b.line.isGroup) return -1;
                return 0;
              })
              .map(({ line, d, lastPoint }) => {
                if (!d) return null;
                const opacity = getLineOpacity(line);
                const strokeWidth = getLineWidth(line);
                return (
                  <g
                    key={line.id}
                    style={{
                      opacity,
                      transition: 'opacity 0.16s ease',
                    }}
                  >
                    {line.isGroup && (
                      <path
                        d={d}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth={strokeWidth + 2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.7"
                      />
                    )}
                    <path
                      d={d}
                      fill="none"
                      stroke={line.color}
                      strokeWidth={strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {lastPoint && (
                      <circle
                        cx={lastPoint.x}
                        cy={lastPoint.y}
                        r={line.isGroup ? 4 : 3}
                        fill={line.color}
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                    )}
                  </g>
                );
              })}

            {/* Hover Dots */}
            {hoverIndex !== null &&
              activeHoverX !== null &&
              visibleLines.map((line) => {
                const v = line.values[hoverIndex];
                if (v === null || !Number.isFinite(v)) return null;
                const y = geometry.getY(v);
                return (
                  <circle
                    key={`dot-${line.id}`}
                    cx={activeHoverX}
                    cy={y}
                    r={line.isGroup ? 4.5 : 3.5}
                    fill={line.color}
                    stroke="#FFFFFF"
                    strokeWidth="2"
                    style={{
                      opacity: getLineOpacity(line),
                    }}
                  />
                );
              })}

            {/* X-Axis Date Labels */}
            {geometry.xLabelIndices.map((idx) => {
              const d = masterDates[idx];
              if (!d) return null;
              return (
                <text
                  key={idx}
                  x={geometry.getX(idx)}
                  y={CHART_HEIGHT - 8}
                  textAnchor="middle"
                  className="fill-slate-500 text-[11px] tabular-nums"
                >
                  {d.dateLabel}
                </text>
              );
            })}
          </svg>
            </div>
          </div>

          {/* Mobile Docked Comparison Breakdown (replaces floating tooltip on phones) */}
          {hoverIndex !== null && masterDates[hoverIndex] && (
            <div className="sm:hidden mt-3 bg-slate-900 text-white rounded-xl p-3 text-xs tabular-nums space-y-1.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                <span className="font-bold text-[#2EC4B6]">
                  EOD {masterDates[hoverIndex].dateLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setHoverIndex(null)}
                  className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                {hoverRows.map((row) => {
                  const val = row.values[hoverIndex];
                  if (val === null) return null;
                  return (
                    <div
                      key={`m-tt-${row.id}`}
                      className={`flex items-center justify-between gap-1 ${
                        row.isGroup ? 'col-span-2 pb-1 border-b border-slate-800 font-bold' : ''
                      }`}
                    >
                      <span className="inline-flex items-center gap-1 min-w-0 truncate text-slate-300">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: row.isGroup ? '#FFFFFF' : row.color }}
                        />
                        <span className="truncate">{row.label}</span>
                      </span>
                      <span className="shrink-0 font-semibold text-white">
                        {mode === 'delta'
                          ? formatSignedCurrency(val, true, currency, UNIT_FX_RATES)
                          : formatCurrency(val, true, currency, UNIT_FX_RATES)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Interactive Legend Chips */}
      <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {allLines.map((line) => {
            const isHidden = hiddenIds.has(line.id);
            const isSelectedEntity = selectedEntity === line.id;
            const displayVal =
              mode === 'delta'
                ? formatSignedCurrency(line.latestDelta, true, currency, UNIT_FX_RATES)
                : formatCurrency(line.latestValue, true, currency, UNIT_FX_RATES);

            return (
              <button
                key={line.id}
                type="button"
                onClick={() => toggleLine(line.id)}
                onMouseEnter={() => {
                  if (!isHidden) setHoveredLegendId(line.id);
                }}
                onMouseLeave={() => setHoveredLegendId(null)}
                className={`inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-lg border text-xs transition-all cursor-pointer tabular-nums ${
                  isHidden
                    ? 'bg-slate-50 border-slate-200 text-slate-400 line-through opacity-60 hover:opacity-100'
                    : isSelectedEntity
                      ? 'bg-slate-900 border-slate-900 text-white shadow-xs'
                      : line.isGroup
                        ? 'bg-slate-100 border-slate-300 text-slate-900 font-semibold hover:bg-slate-200/70'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
                title={`Click to ${isHidden ? 'show' : 'hide'} ${line.label}`}
              >
                <span
                  className="inline-block w-3 rounded-full shrink-0"
                  style={{
                    height: line.isGroup ? '3.5px' : '2.5px',
                    backgroundColor: isHidden ? '#CBD5E1' : isSelectedEntity ? '#2EC4B6' : line.color,
                  }}
                />
                <span className={line.isGroup ? 'font-bold' : 'font-semibold'}>
                  {line.label}
                </span>
                <span
                  className={`text-[11px] ${
                    isHidden
                      ? 'text-slate-400'
                      : isSelectedEntity
                        ? 'text-slate-300'
                        : 'text-slate-500'
                  }`}
                >
                  {displayVal}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          {selectedEntity && (
            <span className="inline-flex items-center gap-1 text-[#007A76] font-medium">
              <Layers className="w-3 h-3" />
              Spotlighting {selectedEntity}
            </span>
          )}
          {hiddenIds.size > 0 && (
            <button
              type="button"
              onClick={resetHidden}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-[#007A76] bg-[#E6F6F5] hover:bg-[#d2efed] rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Show All
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
