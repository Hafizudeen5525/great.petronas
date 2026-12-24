import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { CurrencyCode, DailySeriesPoint, StatusFilter } from '../types/pnl';
import {
  UNIT_FX_RATES,
  formatCurrency,
  formatSignedCurrency,
  formatSignedPercent,
} from '../utils/pnlCalculations';
import { InfoTip } from './InfoTip';

export type MddChartView = 'preservation' | 'drawdown';

interface HistoricalPnlChartsProps {
  series: DailySeriesPoint[];
  scopeLabel: string;
  mddLimit: number;
  limitLabelPrefix?: string;
  statusFilter: StatusFilter;
  onStatusFilterChange: (next: StatusFilter) => void;
  currency: CurrencyCode;
  chartView?: MddChartView;
  onChartViewChange?: (next: MddChartView) => void;
}

const CHART_WIDTH = 960;
const PRES_HEIGHT = 344;
const PNL_HEIGHT = 236;
const DD_HEIGHT = 148;
const PAD_LEFT = 76;
const PAD_RIGHT = 24;
const PAD_TOP = 28;
const PAD_BOTTOM = 30;
const SPLIT_PAD_TOP = 24;
const SPLIT_PAD_BOTTOM = 24;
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
  chartView: controlledView,
  onChartViewChange,
}) => {
  const [internalView, setInternalView] = useState<MddChartView>('preservation');
  const chartView = controlledView ?? internalView;
  const setChartView = (next: MddChartView) => {
    setInternalView(next);
    onChartViewChange?.(next);
  };

  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [drawdownUnit, setDrawdownUnit] = useState<'abs' | 'pct'>('abs');
  const containerRef = useRef<HTMLDivElement>(null);

  const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const presPlotHeight = PRES_HEIGHT - PAD_TOP - PAD_BOTTOM;
  const pnlPlotHeight = PNL_HEIGHT - SPLIT_PAD_TOP - SPLIT_PAD_BOTTOM;
  const ddPlotHeight = DD_HEIGHT - DD_PAD_TOP - DD_PAD_BOTTOM;

  const { maxDdPoint, mddTroughIndex, mddPeakIndex, globalPeakIndex } = useMemo(() => {
    if (series.length === 0) {
      return {
        maxDdPoint: null,
        mddTroughIndex: -1,
        mddPeakIndex: -1,
        globalPeakIndex: -1,
      };
    }
    let worstIdx = 0;
    let bestIdx = 0;
    for (let i = 1; i < series.length; i++) {
      if (series[i].drawdownAmount < series[worstIdx].drawdownAmount) {
        worstIdx = i;
      }
      if (series[i].value >= series[bestIdx].value) {
        bestIdx = i;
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
      globalPeakIndex: bestIdx,
    };
  }, [series]);

  const splitGeometry = useMemo(() => {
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
      return SPLIT_PAD_TOP + pnlPlotHeight - ratio * pnlPlotHeight;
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
            SPLIT_PAD_TOP + pnlPlotHeight
          ).toFixed(2)} L ${pnlPoints[0].x.toFixed(2)} ${(
            SPLIT_PAD_TOP + pnlPlotHeight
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
        label: formatCurrency(val, true, currency, UNIT_FX_RATES),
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
              : formatCurrency(val, true, currency, UNIT_FX_RATES),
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
  }, [series, drawdownUnit, mddLimit, plotWidth, pnlPlotHeight, ddPlotHeight, currency]);

  const preservationGeometry = useMemo(() => {
    if (series.length === 0) return null;

    const safeLimit = Math.max(0, mddLimit);
    const mtmVals = series.map((d) => d.value);
    const peakVals = series.map((d) => d.runningPeak);
    const breachVals = series.map((d) => d.runningPeak - safeLimit);

    let minVal = Math.min(...mtmVals, ...breachVals);
    let maxVal = Math.max(...mtmVals, ...peakVals);
    const baseSpan = maxVal - minVal || Math.abs(maxVal) * 0.1 || 1_000_000;

    const maxLossLevel = -safeLimit;
    const includeMaxLossOnAxis =
      safeLimit > 0 && minVal - maxLossLevel <= baseSpan * 0.85;

    if (includeMaxLossOnAxis) {
      minVal = Math.min(minVal, maxLossLevel);
    }

    if (minVal === maxVal) {
      const pad = Math.abs(minVal) * 0.08 || 1_000_000;
      minVal -= pad;
      maxVal += pad;
    } else {
      const padTop = (maxVal - minVal) * 0.14;
      const padBottom = (maxVal - minVal) * (includeMaxLossOnAxis ? 0.1 : 0.15);
      minVal -= padBottom;
      maxVal += padTop;
    }

    const getX = (index: number) => {
      if (series.length === 1) return PAD_LEFT + plotWidth / 2;
      return PAD_LEFT + (index / (series.length - 1)) * plotWidth;
    };

    const getY = (val: number) => {
      const ratio = (val - minVal) / (maxVal - minVal);
      return PAD_TOP + presPlotHeight - ratio * presPlotHeight;
    };

    const points = series.map((d, i) => {
      const breachLevel = d.runningPeak - safeLimit;
      return {
        x: getX(i),
        y: getY(d.value),
        peakY: getY(d.runningPeak),
        breachY: getY(breachLevel),
        breachLevel,
        buffer: d.value - breachLevel,
        isBreached: safeLimit > 0 && d.value < breachLevel,
        data: d,
      };
    });

    const mtmPath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(' ');

    const breachPath = points
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.breachY.toFixed(2)}`
      )
      .join(' ');

    const peakPath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.peakY.toFixed(2)}`)
      .join(' ');

    let preservationAreaPath = '';
    if (points.length === 1) {
      const p = points[0];
      const hw = 26;
      preservationAreaPath = `M ${(p.x - hw).toFixed(2)} ${p.peakY.toFixed(
        2
      )} L ${(p.x + hw).toFixed(2)} ${p.peakY.toFixed(2)} L ${(p.x + hw).toFixed(
        2
      )} ${p.breachY.toFixed(2)} L ${(p.x - hw).toFixed(2)} ${p.breachY.toFixed(
        2
      )} Z`;
    } else if (points.length > 1) {
      const upper = points
        .map(
          (p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.peakY.toFixed(2)}`
        )
        .join(' ');
      const lower = points
        .slice()
        .reverse()
        .map((p) => `L ${p.x.toFixed(2)} ${p.breachY.toFixed(2)}`)
        .join(' ');
      preservationAreaPath = `${upper} ${lower} Z`;
    }

    const maxLossY = includeMaxLossOnAxis ? getY(maxLossLevel) : null;

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const val = minVal + t * (maxVal - minVal);
      return {
        val,
        y: getY(val),
        label: formatCurrency(val, true, currency, UNIT_FX_RATES),
      };
    });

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
      points,
      mtmPath,
      breachPath,
      peakPath,
      preservationAreaPath,
      maxLossLevel,
      maxLossY,
      includeMaxLossOnAxis,
      yTicks,
      xLabelIndices,
    };
  }, [series, mddLimit, plotWidth, presPlotHeight, currency]);

  const updateHoverFromClientX = (clientX: number) => {
    if (!containerRef.current || series.length === 0) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width === 0) return;
    const relX = ((clientX - rect.left) / rect.width) * CHART_WIDTH;
    const clampedX = Math.max(PAD_LEFT, Math.min(CHART_WIDTH - PAD_RIGHT, relX));

    if (series.length === 1) {
      setHoverIndex(0);
      return;
    }

    const ratio = (clampedX - PAD_LEFT) / plotWidth;
    const idx = Math.round(ratio * (series.length - 1));
    setHoverIndex(Math.max(0, Math.min(series.length - 1, idx)));
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    updateHoverFromClientX(e.clientX);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (touch) updateHoverFromClientX(touch.clientX);
  };

  const activePresPoint =
    hoverIndex !== null && preservationGeometry
      ? preservationGeometry.points[hoverIndex]
      : null;

  const activeSplitPoint =
    hoverIndex !== null && splitGeometry ? splitGeometry.pnlPoints[hoverIndex] : null;

  const peakSvgPoint =
    splitGeometry && mddPeakIndex >= 0 ? splitGeometry.pnlPoints[mddPeakIndex] : null;
  const troughSvgPoint =
    splitGeometry && mddTroughIndex >= 0 ? splitGeometry.pnlPoints[mddTroughIndex] : null;

  const presPeakPoint =
    preservationGeometry && globalPeakIndex >= 0
      ? preservationGeometry.points[globalPeakIndex]
      : null;

  const activeHoverData =
    chartView === 'preservation' ? activePresPoint : activeSplitPoint;

  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-3.5 sm:p-5 lg:p-6">
      {/* Compact Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base font-bold text-slate-800 tracking-tight">
              {chartView === 'preservation'
                ? 'MDD Hard Limit & Profit Preservation'
                : 'Historical P&L & Drawdown'}
            </h2>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="text-sm font-semibold text-[#007A76]">{scopeLabel}</span>
            <InfoTip
              text={
                chartView === 'preservation'
                  ? 'Tracks daily MTM against the trailing Profit Preservation Area (High-Water Mark down to MDD Breach Point = Peak minus Limit). Switch to Drawdown Split to inspect standalone drawdown curves.'
                  : 'Tracks daily EOD P&L against its running high-water mark and shows the peak-to-trough drawdown curve below. Hover to inspect daily figures.'
              }
            />
          </div>

          {maxDdPoint && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 tabular-nums">
              <span>
                Peak before MDD:{' '}
                <strong className="font-semibold text-slate-800">
                  {maxDdPoint.runningPeakDateLabel}
                </strong>{' '}
                ({formatCurrency(maxDdPoint.runningPeak, true, currency, UNIT_FX_RATES)})
              </span>
              <span aria-hidden="true">·</span>
              <span>
                MDD Reached:{' '}
                <strong className="font-semibold text-red-600">
                  {maxDdPoint.dateLabel}
                </strong>{' '}
                ({formatCurrency(maxDdPoint.drawdownAmount, true, currency, UNIT_FX_RATES)} /{' '}
                {maxDdPoint.drawdownPct.toFixed(2)}%)
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full">
          {/* Chart View Mode Toggle */}
          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70 max-w-full overflow-x-auto no-scrollbar"
            role="group"
            aria-label="Chart View Mode"
          >
            <button
              type="button"
              onClick={() => setChartView('preservation')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                chartView === 'preservation'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Profit Preservation
            </button>
            <button
              type="button"
              onClick={() => setChartView('drawdown')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                chartView === 'drawdown'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Drawdown Split
            </button>
          </div>

          {/* Status Filter */}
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

          {chartView === 'drawdown' && (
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
          )}
        </div>
      </div>

      {/* Interactive Chart Area */}
      {series.length === 0 || !splitGeometry || !preservationGeometry ? (
        <div className="py-16 text-center text-sm text-slate-500">
          No historical EOD points available.
        </div>
      ) : (
        <div className="mt-4">
          <p className="sm:hidden text-[11px] text-slate-400 mb-1.5">
            Swipe chart horizontally · tap any point to inspect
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
                {activeHoverData && (
                  <motion.div
                    key="chart-tooltip"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12 }}
                    style={{
                      left:
                        activeHoverData.x > CHART_WIDTH * 0.62
                          ? undefined
                          : `${(activeHoverData.x / CHART_WIDTH) * 100}%`,
                      right:
                        activeHoverData.x > CHART_WIDTH * 0.62
                          ? `${((CHART_WIDTH - activeHoverData.x) / CHART_WIDTH) * 100}%`
                          : undefined,
                    }}
                    className={`hidden sm:block pointer-events-none absolute top-2 z-20 w-72 bg-slate-900 text-white rounded-xl p-3.5 shadow-xl border border-slate-700 ${
                      activeHoverData.x > CHART_WIDTH * 0.62 ? 'mr-3' : 'ml-3'
                    }`}
                  >
                <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2">
                  <span className="text-xs font-bold text-[#2EC4B6]">
                    EOD {activeHoverData.data.dateLabel}
                  </span>
                  <span className="text-[11px] text-slate-300 truncate max-w-[140px]">
                    {scopeLabel}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">
                      {chartView === 'preservation'
                        ? `MTM (${statusFilter === 'ALL' ? 'Total P&L' : statusFilter})`
                        : statusFilter === 'ALL'
                          ? 'Total P&L'
                          : `${statusFilter} P&L`}
                    </span>
                    <span className="font-bold text-white">
                      {formatCurrency(activeHoverData.data.value, false, currency, UNIT_FX_RATES)}
                    </span>
                  </div>

                  {statusFilter === 'ALL' && (
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>R: {formatCurrency(activeHoverData.data.realized, true, currency, UNIT_FX_RATES)}</span>
                      <span>U: {formatCurrency(activeHoverData.data.unrealized, true, currency, UNIT_FX_RATES)}</span>
                    </div>
                  )}

                  {chartView === 'preservation' && activePresPoint && (
                    <>
                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-800">
                        <span className="text-slate-300">High-Water Mark</span>
                        <span className="font-semibold text-emerald-300">
                          {formatCurrency(activePresPoint.data.runningPeak, true, currency, UNIT_FX_RATES)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-300">MDD breach point</span>
                        <span className="font-semibold text-red-400">
                          {formatCurrency(activePresPoint.breachLevel, true, currency, UNIT_FX_RATES)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-300">Buffer to Breach</span>
                        <span
                          className={`font-bold ${
                            activePresPoint.isBreached ? 'text-red-400' : 'text-[#2EC4B6]'
                          }`}
                        >
                          {formatCurrency(activePresPoint.buffer, true, currency, UNIT_FX_RATES)}
                          {activePresPoint.isBreached ? ' (BREACH)' : ''}
                        </span>
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-800">
                    <span className="text-slate-300">DoD Change</span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        activeHoverData.data.dailyChange >= 0
                          ? 'text-[#2EC4B6]'
                          : 'text-red-400'
                      }`}
                    >
                      {activeHoverData.data.dailyChange >= 0 ? (
                        <TrendingUp className="w-3 h-3" />
                      ) : (
                        <TrendingDown className="w-3 h-3" />
                      )}
                      {formatSignedCurrency(activeHoverData.data.dailyChange, true, currency, UNIT_FX_RATES)} (
                      {formatSignedPercent(activeHoverData.data.dailyChangePct)})
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">
                      Drawdown (vs {activeHoverData.data.runningPeakDateLabel})
                    </span>
                    <span
                      className={`font-semibold ${
                        activeHoverData.data.drawdownAmount < 0
                          ? 'text-red-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {formatCurrency(activeHoverData.data.drawdownAmount, true, currency, UNIT_FX_RATES)} (
                      {activeHoverData.data.drawdownPct.toFixed(2)}%)
                    </span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {chartView === 'preservation' ? (
            <>
              <svg
                viewBox={`0 0 ${CHART_WIDTH} ${PRES_HEIGHT}`}
                className="w-full h-auto overflow-visible"
                role="img"
                aria-label={`MDD hard limit and profit preservation chart for ${scopeLabel}`}
              >
                <defs>
                  <linearGradient id="profitPresGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#00A19C" stopOpacity="0.11" />
                  </linearGradient>
                  <marker
                    id="mddLimitArrowHead"
                    markerWidth="7"
                    markerHeight="7"
                    refX="3.5"
                    refY="3.5"
                    orient="auto"
                  >
                    <path d="M 0 0 L 7 3.5 L 0 7 z" fill="#991B1B" />
                  </marker>
                </defs>

                {/* Horizontal Gridlines & Y-Axis Ticks */}
                {preservationGeometry.yTicks.map((tick, idx) => (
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

                {/* Shaded Profit Preservation Area (High-Water Mark down to MDD Breach Point) */}
                {preservationGeometry.preservationAreaPath && (
                  <motion.path
                    d={preservationGeometry.preservationAreaPath}
                    fill="url(#profitPresGrad)"
                    initial={false}
                    animate={{ d: preservationGeometry.preservationAreaPath }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                  />
                )}

                {/* Subtle upper boundary of Profit Preservation Area (Running Peak) */}
                <motion.path
                  d={preservationGeometry.peakPath}
                  fill="none"
                  stroke="#10B981"
                  strokeOpacity="0.45"
                  strokeWidth="1.25"
                  initial={false}
                  animate={{ d: preservationGeometry.peakPath }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                />

                {/* Max Loss Breach Point Line (Amber) */}
                {mddLimit > 0 && (
                  preservationGeometry.maxLossY !== null ? (
                    <line
                      x1={PAD_LEFT}
                      x2={CHART_WIDTH - PAD_RIGHT}
                      y1={preservationGeometry.maxLossY}
                      y2={preservationGeometry.maxLossY}
                      stroke="#F59E0B"
                      strokeWidth="1.75"
                    />
                  ) : (
                    <g>
                      <line
                        x1={PAD_LEFT}
                        x2={CHART_WIDTH - PAD_RIGHT}
                        y1={PAD_TOP + presPlotHeight}
                        y2={PAD_TOP + presPlotHeight}
                        stroke="#F59E0B"
                        strokeWidth="1.5"
                        strokeDasharray="6 4"
                      />
                      <text
                        x={CHART_WIDTH - PAD_RIGHT}
                        y={PAD_TOP + presPlotHeight - 6}
                        textAnchor="end"
                        className="fill-amber-700 text-[10.5px] font-semibold tabular-nums"
                        style={{
                          paintOrder: 'stroke',
                          stroke: '#FFFFFF',
                          strokeWidth: 3,
                        }}
                      >
                        Max loss breach point: {formatCurrency(preservationGeometry.maxLossLevel, true, currency, UNIT_FX_RATES)}
                      </text>
                    </g>
                  )
                )}

                {/* MDD Breach Point Line (Red: Running Peak - MDD Limit) */}
                <motion.path
                  d={preservationGeometry.breachPath}
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  initial={false}
                  animate={{ d: preservationGeometry.breachPath }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                />

                {/* MTM Line (Blue) */}
                <motion.path
                  d={preservationGeometry.mtmPath}
                  fill="none"
                  stroke="#1D5B9B"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={false}
                  animate={{ d: preservationGeometry.mtmPath }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                />

                {/* Peak Dot + Downward MDD Limit Buffer Arrow */}
                {presPeakPoint && (
                  <g>
                    {mddLimit > 0 && presPeakPoint.breachY - presPeakPoint.peakY > 18 && (
                      <>
                        <line
                          x1={presPeakPoint.x}
                          x2={presPeakPoint.x}
                          y1={presPeakPoint.peakY + 6}
                          y2={presPeakPoint.breachY - 5}
                          stroke="#991B1B"
                          strokeWidth="1.6"
                          markerEnd="url(#mddLimitArrowHead)"
                        />
                        <text
                          x={
                            presPeakPoint.x > CHART_WIDTH - 170
                              ? presPeakPoint.x - 8
                              : presPeakPoint.x + 8
                          }
                          y={(presPeakPoint.peakY + presPeakPoint.breachY) / 2 + 4}
                          textAnchor={
                            presPeakPoint.x > CHART_WIDTH - 170 ? 'end' : 'start'
                          }
                          className="fill-red-900 text-[11px] font-semibold tabular-nums"
                          style={{
                            paintOrder: 'stroke',
                            stroke: '#FFFFFF',
                            strokeWidth: 4,
                          }}
                        >
                          {limitLabelPrefix}: {formatCurrency(mddLimit, true, currency, UNIT_FX_RATES)}
                        </text>
                      </>
                    )}

                    <circle
                      cx={presPeakPoint.x}
                      cy={presPeakPoint.y}
                      r="5"
                      fill="#16A34A"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                    <text
                      x={presPeakPoint.x}
                      y={Math.max(14, presPeakPoint.y - 10)}
                      textAnchor={
                        presPeakPoint.x > CHART_WIDTH - 130
                          ? 'end'
                          : presPeakPoint.x < PAD_LEFT + 80
                            ? 'start'
                            : 'middle'
                      }
                      className="fill-slate-900 text-[11px] font-bold tabular-nums"
                      style={{
                        paintOrder: 'stroke',
                        stroke: '#FFFFFF',
                        strokeWidth: 4,
                      }}
                    >
                      {formatCurrency(presPeakPoint.data.value, true, currency, UNIT_FX_RATES)} ({presPeakPoint.data.dateLabel})
                    </text>
                  </g>
                )}

                {/* X-Axis Date Labels */}
                {preservationGeometry.xLabelIndices.map((idx) => {
                  const pt = preservationGeometry.points[idx];
                  if (!pt) return null;
                  return (
                    <text
                      key={idx}
                      x={pt.x}
                      y={PRES_HEIGHT - 8}
                      textAnchor="middle"
                      className="fill-slate-500 text-[11px] tabular-nums"
                    >
                      {pt.data.dateLabel}
                    </text>
                  );
                })}

                {/* Interactive Crosshair & Dots */}
                {activePresPoint && (
                  <g>
                    <line
                      x1={activePresPoint.x}
                      x2={activePresPoint.x}
                      y1={PAD_TOP}
                      y2={PAD_TOP + presPlotHeight}
                      stroke="#007A76"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={activePresPoint.x}
                      cy={activePresPoint.breachY}
                      r="4"
                      fill="#FFFFFF"
                      stroke="#DC2626"
                      strokeWidth="2"
                    />
                    <circle
                      cx={activePresPoint.x}
                      cy={activePresPoint.y}
                      r="5.5"
                      fill="#FFFFFF"
                      stroke="#1D5B9B"
                      strokeWidth="2.5"
                    />
                  </g>
                )}
              </svg>

              {/* Bottom Legend matching Reference Slide */}
              <div className="mt-2 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-700">
                <span className="inline-flex items-center gap-2 font-medium">
                  <span className="w-5 h-0.5 bg-[#1D5B9B] inline-block rounded-full" />
                  MTM
                </span>
                <span className="inline-flex items-center gap-2 font-medium">
                  <span className="w-5 h-0.5 bg-red-600 inline-block rounded-full" />
                  MDD breach point
                </span>
                <span className="inline-flex items-center gap-2 font-medium">
                  <span className="w-4 h-3 bg-emerald-500/20 border border-emerald-500/50 inline-block rounded-xs" />
                  Profit Preservation Area
                </span>
                <span className="inline-flex items-center gap-2 font-medium">
                  <span className="w-5 h-0.5 bg-amber-500 inline-block rounded-full" />
                  Max loss breach point
                </span>
              </div>
            </>
          ) : (
            <>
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

                {splitGeometry.pnlTicks.map((tick, idx) => (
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
                  d={splitGeometry.peakPath}
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth="1.25"
                  strokeDasharray="4 4"
                  initial={false}
                  animate={{ d: splitGeometry.peakPath }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                />

                <motion.path
                  d={splitGeometry.areaPath}
                  fill="url(#petronasAreaGrad)"
                  initial={false}
                  animate={{ d: splitGeometry.areaPath }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                />

                <motion.path
                  d={splitGeometry.linePath}
                  fill="none"
                  stroke="#00A19C"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={false}
                  animate={{ d: splitGeometry.linePath }}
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

                {activeSplitPoint && (
                  <g>
                    <line
                      x1={activeSplitPoint.x}
                      x2={activeSplitPoint.x}
                      y1={SPLIT_PAD_TOP}
                      y2={PNL_HEIGHT}
                      stroke="#007A76"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={activeSplitPoint.x}
                      cy={activeSplitPoint.y}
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
                    {limitLabelPrefix} (-{formatCurrency(mddLimit, true, currency, UNIT_FX_RATES)})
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

                {splitGeometry.ddTicks.map((tick, idx) => (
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

                {splitGeometry.limitLineY !== null && (
                  <line
                    x1={PAD_LEFT}
                    x2={CHART_WIDTH - PAD_RIGHT}
                    y1={splitGeometry.limitLineY}
                    y2={splitGeometry.limitLineY}
                    stroke="#D97706"
                    strokeWidth="1.5"
                    strokeDasharray="5 4"
                  />
                )}

                <motion.path
                  d={splitGeometry.ddAreaPath}
                  fill="url(#drawdownGrad)"
                  initial={false}
                  animate={{ d: splitGeometry.ddAreaPath }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                />

                <motion.path
                  d={splitGeometry.ddLinePath}
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                  initial={false}
                  animate={{ d: splitGeometry.ddLinePath }}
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

                {splitGeometry.xLabelIndices.map((idx) => {
                  const pt = splitGeometry.pnlPoints[idx];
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

                {activeSplitPoint && (
                  <g>
                    <line
                      x1={activeSplitPoint.x}
                      x2={activeSplitPoint.x}
                      y1={0}
                      y2={DD_HEIGHT - 24}
                      stroke="#007A76"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={activeSplitPoint.x}
                      cy={activeSplitPoint.ddY}
                      r="4.5"
                      fill="#FFFFFF"
                      stroke="#DC2626"
                      strokeWidth="2"
                    />
                  </g>
                )}
              </svg>
            </>
          )}
            </div>
          </div>

          {/* Mobile Docked Inspection Bar (replaces floating tooltip on phones) */}
          {activeHoverData && (
            <div className="sm:hidden mt-3 bg-slate-900 text-white rounded-xl p-3 text-xs tabular-nums space-y-1.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                <span className="font-bold text-[#2EC4B6]">
                  EOD {activeHoverData.data.dateLabel}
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
                <div className="flex justify-between gap-1">
                  <span className="text-slate-400">P&amp;L</span>
                  <span className="font-semibold">
                    {formatCurrency(activeHoverData.data.value, true, currency, UNIT_FX_RATES)}
                  </span>
                </div>
                <div className="flex justify-between gap-1">
                  <span className="text-slate-400">DoD</span>
                  <span
                    className={`font-semibold ${
                      activeHoverData.data.dailyChange >= 0
                        ? 'text-[#2EC4B6]'
                        : 'text-red-400'
                    }`}
                  >
                    {formatSignedCurrency(activeHoverData.data.dailyChange, true, currency, UNIT_FX_RATES)}
                  </span>
                </div>
                <div className="flex justify-between gap-1">
                  <span className="text-slate-400">Drawdown</span>
                  <span className="font-semibold text-red-300">
                    {formatCurrency(Math.abs(activeHoverData.data.drawdownAmount), true, currency, UNIT_FX_RATES)}
                  </span>
                </div>
                {chartView === 'preservation' && activePresPoint && (
                  <div className="flex justify-between gap-1">
                    <span className="text-slate-400">Buffer</span>
                    <span
                      className={`font-semibold ${
                        activePresPoint.isBreached ? 'text-red-400' : 'text-[#2EC4B6]'
                      }`}
                    >
                      {formatCurrency(activePresPoint.buffer, true, currency, UNIT_FX_RATES)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
