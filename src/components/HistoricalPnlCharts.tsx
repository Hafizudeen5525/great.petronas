import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { CurrencyCode, DailySeriesPoint, FxRates, StatusFilter } from '../types/pnl';
import {
  DEFAULT_FX_RATES,
  formatCurrency,
  formatSignedCurrency,
  formatSignedPercent,
} from '../utils/pnlCalculations';
import { InfoTip } from './InfoTip';

interface HistoricalPnlChartsProps {
  series: DailySeriesPoint[];
  scopeLabel: string;
  mddLimit: number;
  limitLabelPrefix?: string;
  statusFilter: StatusFilter;
  onStatusFilterChange: (next: StatusFilter) => void;
  currency: CurrencyCode;
  fxRates: FxRates;
}

const CHART_WIDTH = 960;
const PNL_HEIGHT = 236;
const DD_HEIGHT = 148;
const PAD_LEFT = 76;
const PAD_RIGHT = 24;
const PAD_TOP = 24;
const PAD_BOTTOM = 24;
const DD_PAD_TOP = 14;
const DD_PAD_BOTTOM = 30;

export const HistoricalPnlCharts: React.FC<HistoricalPnlChartsProps> = ({
  series,
  scopeLabel,
  mddLimit,
  limitLabelPrefix = 'MDD Limit',
  statusFilter,
  onStatusFilterChange,
  currency,
  fxRates = DEFAULT_FX_RATES,
}) => {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [drawdownUnit, setDrawdownUnit] = useState<'abs' | 'pct'>('abs');
  const containerRef = useRef<HTMLDivElement>(null);

  const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const pnlPlotHeight = PNL_HEIGHT - PAD_TOP - PAD_BOTTOM;
  const ddPlotHeight = DD_HEIGHT - DD_PAD_TOP - DD_PAD_BOTTOM;

  const { maxDdPoint, mddTroughIndex, mddPeakIndex } = useMemo(() => {
    if (series.length === 0) {
      return { maxDdPoint: null, mddTroughIndex: -1, mddPeakIndex: -1 };
    }
    let worstIdx = 0;
    for (let i = 1; i < series.length; i++) {
      if (series[i].drawdownAmount < series[worstIdx].drawdownAmount) {
        worstIdx = i;
      }
    }
    const worstPt = series[worstIdx];
    const peakIdx = series.findIndex(
      (pt) => pt.dateKey === worstPt.runningPeakDateKey
    );
    return {
      maxDdPoint: worstPt,
      mddTroughIndex: worstIdx,
      mddPeakIndex: peakIdx >= 0 ? peakIdx : worstIdx,
    };
  }, [series]);

  const geometry = useMemo(() => {
    if (series.length === 0) {
      return null;
    }

    const values = series.map((d) => d.value);
    const peaks = series.map((d) => d.runningPeak);
    const allPnlVals = [...values, ...peaks];
    let minVal = Math.min(...allPnlVals);
    let maxVal = Math.max(...allPnlVals);

    if (minVal === maxVal) {
      const pad = Math.abs(minVal) * 0.05 || 1000;
      minVal -= pad;
      maxVal += pad;
    } else {
      const rangePad = (maxVal - minVal) * 0.16;
      minVal -= rangePad;
      maxVal += rangePad;
    }

    const ddValues = series.map((d) =>
      drawdownUnit === 'pct' ? d.drawdownPct : d.drawdownAmount
    );
    const minObservedDd = Math.min(0, ...ddValues);
    const ddFloorTarget =
      drawdownUnit === 'abs' && mddLimit > 0
        ? Math.min(minObservedDd, -mddLimit)
        : minObservedDd;

    const ddFloor =
      ddFloorTarget === 0
        ? drawdownUnit === 'pct'
          ? -1
          : -1_000_000
        : ddFloorTarget * 1.15;

    const getX = (index: number) => {
      if (series.length === 1) return PAD_LEFT + plotWidth / 2;
      return PAD_LEFT + (index / (series.length - 1)) * plotWidth;
    };

    const getY = (val: number) => {
      const ratio = (val - minVal) / (maxVal - minVal);
      return PAD_TOP + pnlPlotHeight - ratio * pnlPlotHeight;
    };

    const getDdY = (ddVal: number) => {
      const clamped = Math.min(0, ddVal);
      const ratio = clamped / ddFloor;
      return DD_PAD_TOP + ratio * ddPlotHeight;
    };

    const pnlPoints = series.map((d, i) => ({
      x: getX(i),
      y: getY(d.value),
      peakY: getY(d.runningPeak),
      ddY: getDdY(drawdownUnit === 'pct' ? d.drawdownPct : d.drawdownAmount),
      data: d,
    }));

    const linePath = pnlPoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(' ');

    const peakPath = pnlPoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.peakY.toFixed(2)}`)
      .join(' ');

    const areaPath =
      pnlPoints.length > 0
        ? `${linePath} L ${pnlPoints[pnlPoints.length - 1].x.toFixed(2)} ${(
            PAD_TOP + pnlPlotHeight
          ).toFixed(2)} L ${pnlPoints[0].x.toFixed(2)} ${(
            PAD_TOP + pnlPlotHeight
          ).toFixed(2)} Z`
        : '';

    const ddLinePath = pnlPoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.ddY.toFixed(2)}`)
      .join(' ');

    const ddAreaPath =
      pnlPoints.length > 0
        ? `M ${pnlPoints[0].x.toFixed(2)} ${DD_PAD_TOP.toFixed(2)} ${pnlPoints
            .map((p) => `L ${p.x.toFixed(2)} ${p.ddY.toFixed(2)}`)
            .join(' ')} L ${pnlPoints[pnlPoints.length - 1].x.toFixed(
            2
          )} ${DD_PAD_TOP.toFixed(2)} Z`
        : '';

    const pnlTicks = [0, 0.33, 0.66, 1].map((t) => {
      const val = minVal + t * (maxVal - minVal);
      return {
        val,
        y: getY(val),
        label: formatCurrency(val, true, currency, fxRates),
      };
    });

    const ddTicks = [0, 0.5, 1].map((t) => {
      const val = t * ddFloor;
      return {
        val,
        y: getDdY(val),
        label:
          val === 0
            ? '0'
            : drawdownUnit === 'pct'
              ? `${val.toFixed(2)}%`
              : formatCurrency(val, true, currency, fxRates),
      };
    });

    const limitLineY =
      drawdownUnit === 'abs' && mddLimit > 0 ? getDdY(-mddLimit) : null;

    const maxLabels = Math.min(7, series.length);
    const xLabelIndices: number[] = [];
    if (series.length <= maxLabels) {
      for (let i = 0; i < series.length; i++) xLabelIndices.push(i);
    } else {
      for (let k = 0; k < maxLabels; k++) {
        xLabelIndices.push(Math.round((k / (maxLabels - 1)) * (series.length - 1)));
      }
    }

    return {
      pnlPoints,
      linePath,
      peakPath,
      areaPath,
      ddLinePath,
      ddAreaPath,
      pnlTicks,
      ddTicks,
      limitLineY,
      xLabelIndices,
    };
  }, [series, drawdownUnit, mddLimit, plotWidth, pnlPlotHeight, ddPlotHeight, currency, fxRates]);

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current || !geometry || series.length === 0) return;
    const rect = containerRef.current.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * CHART_WIDTH;
    const clampedX = Math.max(PAD_LEFT, Math.min(CHART_WIDTH - PAD_RIGHT, relX));

    if (series.length === 1) {
      setHoverIndex(0);
      return;
    }

    const ratio = (clampedX - PAD_LEFT) / plotWidth;
    const idx = Math.round(ratio * (series.length - 1));
    setHoverIndex(Math.max(0, Math.min(series.length - 1, idx)));
  };

  const activePoint =
    hoverIndex !== null && geometry ? geometry.pnlPoints[hoverIndex] : null;

  const peakSvgPoint =
    geometry && mddPeakIndex >= 0 ? geometry.pnlPoints[mddPeakIndex] : null;
  const troughSvgPoint =
    geometry && mddTroughIndex >= 0 ? geometry.pnlPoints[mddTroughIndex] : null;

  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 lg:p-6">
      {/* Compact Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base font-bold text-slate-800 tracking-tight">
              Historical P&amp;L &amp; Drawdown
            </h2>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="text-sm font-semibold text-[#007A76]">{scopeLabel}</span>
            <InfoTip text="Tracks daily EOD P&L against its running high-water mark and shows the peak-to-trough drawdown curve below. Hover to inspect daily figures." />
          </div>

          {maxDdPoint && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 tabular-nums">
              <span>
                Peak before MDD:{' '}
                <strong className="font-semibold text-slate-800">
                  {maxDdPoint.runningPeakDateLabel}
                </strong>{' '}
                ({formatCurrency(maxDdPoint.runningPeak, true, currency, fxRates)})
              </span>
              <span aria-hidden="true">·</span>
              <span>
                MDD Reached:{' '}
                <strong className="font-semibold text-red-600">
                  {maxDdPoint.dateLabel}
                </strong>{' '}
                ({formatCurrency(maxDdPoint.drawdownAmount, true, currency, fxRates)} /{' '}
                {maxDdPoint.drawdownPct.toFixed(2)}%)
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70"
            role="group"
            aria-label="P&L Status Filter"
          >
            {(['ALL', 'Realized', 'Unrealized'] as StatusFilter[]).map((opt) => {
              const active = statusFilter === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onStatusFilterChange(opt)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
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

          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70"
            role="group"
            aria-label="Drawdown Unit"
          >
            <button
              type="button"
              onClick={() => setDrawdownUnit('abs')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                drawdownUnit === 'abs'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Value
            </button>
            <button
              type="button"
              onClick={() => setDrawdownUnit('pct')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                drawdownUnit === 'pct'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              %
            </button>
          </div>
        </div>
      </div>

      {/* Synchronized Interactive Charts */}
      {!geometry ? (
        <div className="py-16 text-center text-sm text-slate-500">
          No historical EOD points available.
        </div>
      ) : (
        <div
          ref={containerRef}
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoverIndex(null)}
          className="relative mt-4 select-none cursor-crosshair"
        >
          {/* Floating Hover Tooltip */}
          <AnimatePresence>
            {activePoint && (
              <motion.div
                key="chart-tooltip"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.12 }}
                style={{
                  left:
                    activePoint.x > CHART_WIDTH * 0.62
                      ? undefined
                      : `${(activePoint.x / CHART_WIDTH) * 100}%`,
                  right:
                    activePoint.x > CHART_WIDTH * 0.62
                      ? `${((CHART_WIDTH - activePoint.x) / CHART_WIDTH) * 100}%`
                      : undefined,
                }}
                className={`pointer-events-none absolute top-2 z-20 w-72 bg-slate-900 text-white rounded-xl p-3.5 shadow-xl border border-slate-700 ${
                  activePoint.x > CHART_WIDTH * 0.62 ? 'mr-3' : 'ml-3'
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2">
                  <span className="text-xs font-bold text-[#2EC4B6]">
                    EOD {activePoint.data.dateLabel}
                  </span>
                  <span className="text-[11px] text-slate-300 truncate max-w-[140px]">
                    {scopeLabel}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">
                      {statusFilter === 'ALL' ? 'Total P&L' : `${statusFilter} P&L`}
                    </span>
                    <span className="font-bold text-white">
                      {formatCurrency(activePoint.data.value, false, currency, fxRates)}
                    </span>
                  </div>

                  {statusFilter === 'ALL' && (
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>R: {formatCurrency(activePoint.data.realized, true, currency, fxRates)}</span>
                      <span>U: {formatCurrency(activePoint.data.unrealized, true, currency, fxRates)}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-800">
                    <span className="text-slate-300">DoD Change</span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        activePoint.data.dailyChange >= 0
                          ? 'text-[#2EC4B6]'
                          : 'text-red-400'
                      }`}
                    >
                      {activePoint.data.dailyChange >= 0 ? (
                        <TrendingUp className="w-3 h-3" />
                      ) : (
                        <TrendingDown className="w-3 h-3" />
                      )}
                      {formatSignedCurrency(activePoint.data.dailyChange, true, currency, fxRates)} (
                      {formatSignedPercent(activePoint.data.dailyChangePct)})
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">
                      Drawdown (vs {activePoint.data.runningPeakDateLabel})
                    </span>
                    <span
                      className={`font-semibold ${
                        activePoint.data.drawdownAmount < 0
                          ? 'text-red-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {formatCurrency(activePoint.data.drawdownAmount, true, currency, fxRates)} (
                      {activePoint.data.drawdownPct.toFixed(2)}%)
                    </span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Upper Chart: Historical P&L Line Chart */}
          <div className="flex items-center justify-between mb-1 px-1">
            <span className="text-xs font-semibold text-slate-500">P&amp;L</span>
            <div className="flex items-center gap-4 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#00A19C] inline-block" />
                P&amp;L
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 border-t border-dashed border-slate-400 inline-block" />
                High-Water Mark
              </span>
            </div>
          </div>

          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${PNL_HEIGHT}`}
            className="w-full h-auto overflow-visible"
            role="img"
            aria-label={`Historical P&L chart for ${scopeLabel}`}
          >
            <defs>
              <linearGradient id="petronasAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#00A19C" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#00A19C" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {geometry.pnlTicks.map((tick, idx) => (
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

            <motion.path
              d={geometry.peakPath}
              fill="none"
              stroke="#94A3B8"
              strokeWidth="1.25"
              strokeDasharray="4 4"
              initial={false}
              animate={{ d: geometry.peakPath }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            />

            <motion.path
              d={geometry.areaPath}
              fill="url(#petronasAreaGrad)"
              initial={false}
              animate={{ d: geometry.areaPath }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            />

            <motion.path
              d={geometry.linePath}
              fill="none"
              stroke="#00A19C"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={false}
              animate={{ d: geometry.linePath }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            />

            {/* Peak Before MDD Marker on P&L Chart */}
            {peakSvgPoint && maxDdPoint && maxDdPoint.drawdownAmount < 0 && (
              <g>
                <circle
                  cx={peakSvgPoint.x}
                  cy={peakSvgPoint.y}
                  r="4.5"
                  fill="#0F172A"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <text
                  x={peakSvgPoint.x}
                  y={Math.max(12, peakSvgPoint.y - 10)}
                  textAnchor={
                    peakSvgPoint.x > CHART_WIDTH - 120
                      ? 'end'
                      : peakSvgPoint.x < PAD_LEFT + 70
                        ? 'start'
                        : 'middle'
                  }
                  className="fill-slate-800 text-[11px] font-semibold tabular-nums"
                >
                  Peak: {peakSvgPoint.data.dateLabel}
                </text>
              </g>
            )}

            {activePoint && (
              <g>
                <line
                  x1={activePoint.x}
                  x2={activePoint.x}
                  y1={PAD_TOP}
                  y2={PNL_HEIGHT}
                  stroke="#007A76"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={activePoint.x}
                  cy={activePoint.y}
                  r="5.5"
                  fill="#FFFFFF"
                  stroke="#00A19C"
                  strokeWidth="2.5"
                />
              </g>
            )}
          </svg>

          {/* Lower Chart: Synchronized Drawdown Chart */}
          <div className="flex items-center justify-between mt-1 mb-0.5 px-1">
            <span className="text-xs font-semibold text-slate-500">
              Drawdown ({drawdownUnit === 'pct' ? '%' : 'Value'})
            </span>
            {drawdownUnit === 'abs' && mddLimit > 0 && (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 font-medium tabular-nums">
                <span className="w-3 h-0.5 border-t border-dashed border-amber-600 inline-block" />
                {limitLabelPrefix} (-{formatCurrency(mddLimit, true, currency, fxRates)})
              </span>
            )}
          </div>

          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${DD_HEIGHT}`}
            className="w-full h-auto overflow-visible"
            role="img"
            aria-label={`Drawdown chart for ${scopeLabel}`}
          >
            <defs>
              <linearGradient id="drawdownGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#DC2626" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#DC2626" stopOpacity="0.26" />
              </linearGradient>
            </defs>

            {geometry.ddTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={PAD_LEFT}
                  x2={CHART_WIDTH - PAD_RIGHT}
                  y1={tick.y}
                  y2={tick.y}
                  stroke={tick.val === 0 ? '#CBD5E1' : '#F1F5F9'}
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

            {geometry.limitLineY !== null && (
              <line
                x1={PAD_LEFT}
                x2={CHART_WIDTH - PAD_RIGHT}
                y1={geometry.limitLineY}
                y2={geometry.limitLineY}
                stroke="#D97706"
                strokeWidth="1.5"
                strokeDasharray="5 4"
              />
            )}

            <motion.path
              d={geometry.ddAreaPath}
              fill="url(#drawdownGrad)"
              initial={false}
              animate={{ d: geometry.ddAreaPath }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            />

            <motion.path
              d={geometry.ddLinePath}
              fill="none"
              stroke="#DC2626"
              strokeWidth="1.75"
              strokeLinejoin="round"
              initial={false}
              animate={{ d: geometry.ddLinePath }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            />

            {/* MDD Reached Trough Marker on Drawdown Chart */}
            {troughSvgPoint && maxDdPoint && maxDdPoint.drawdownAmount < 0 && (
              <g>
                <circle
                  cx={troughSvgPoint.x}
                  cy={troughSvgPoint.ddY}
                  r="4.5"
                  fill="#DC2626"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <text
                  x={troughSvgPoint.x}
                  y={Math.min(DD_HEIGHT - 18, troughSvgPoint.ddY + 15)}
                  textAnchor={
                    troughSvgPoint.x > CHART_WIDTH - 120
                      ? 'end'
                      : troughSvgPoint.x < PAD_LEFT + 70
                        ? 'start'
                        : 'middle'
                  }
                  className="fill-red-600 text-[11px] font-semibold tabular-nums"
                >
                  MDD: {troughSvgPoint.data.dateLabel}
                </text>
              </g>
            )}

            {geometry.xLabelIndices.map((idx) => {
              const pt = geometry.pnlPoints[idx];
              if (!pt) return null;
              return (
                <text
                  key={idx}
                  x={pt.x}
                  y={DD_HEIGHT - 4}
                  textAnchor="middle"
                  className="fill-slate-500 text-[11px] tabular-nums"
                >
                  {pt.data.dateLabel}
                </text>
              );
            })}

            {activePoint && (
              <g>
                <line
                  x1={activePoint.x}
                  x2={activePoint.x}
                  y1={0}
                  y2={DD_HEIGHT - 24}
                  stroke="#007A76"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={activePoint.x}
                  cy={activePoint.ddY}
                  r="4.5"
                  fill="#FFFFFF"
                  stroke="#DC2626"
                  strokeWidth="2"
                />
              </g>
            )}
          </svg>
        </div>
      )}
    </section>
  );
};
