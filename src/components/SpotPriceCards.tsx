import React, { useEffect, useRef, useState } from 'react';
import { TrendingUp, TrendingDown, Plus } from 'lucide-react';
import { SpotPriceSummary } from '../types/pnl';
import {
  formatSignedPercent,
  formatSignedSpotPrice,
  formatSpotPrice,
} from '../utils/pnlCalculations';
import { InfoTip } from './InfoTip';

interface SpotPriceCardsProps {
  summaries: SpotPriceSummary[];
  onQuickAddSpotPrice: () => void;
  title?: string;
  badgeText?: string;
  actionLabel?: string;
  tooltipText?: string;
  emptyText?: string;
}

interface SparklineCardProps {
  item: SpotPriceSummary;
}

const SpotPriceCard: React.FC<SparklineCardProps> = ({ item }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [svgWidth, setSvgWidth] = useState<number>(220);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) {
        setSvgWidth((prev) => (prev === next ? prev : next));
      }
    };

    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const isUp = item.change >= 0;
  const strokeColor = isUp ? '#00A19C' : '#DC2626';

  const activePoint =
    hoverIdx !== null && item.history[hoverIdx]
      ? item.history[hoverIdx]
      : item.history[item.history.length - 1];

  const width = Math.max(80, svgWidth);
  const height = 40;
  const padX = 5;
  const padY = 6;
  const innerWidth = Math.max(1, width - padX * 2);
  const prices = item.history.map((h) => h.price);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const span = maxP - minP || 1;

  const points = item.history.map((h, i) => {
    const x =
      item.history.length === 1
        ? width / 2
        : padX + (i / (item.history.length - 1)) * innerWidth;
    const y = padY + (1 - (h.price - minP) / span) * (height - padY * 2);
    return { x, y, ...h };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${height} L ${points[0].x.toFixed(1)} ${height} Z`
      : '';

  const activeSvgPt =
    hoverIdx !== null && points[hoverIdx]
      ? points[hoverIdx]
      : points[points.length - 1];

  const handlePointerX = (clientX: number, target: SVGSVGElement) => {
    if (item.history.length <= 1) {
      setHoverIdx(0);
      return;
    }
    const rect = target.getBoundingClientRect();
    const usableW = Math.max(1, rect.width - padX * 2);
    const relX = (clientX - rect.left - padX) / usableW;
    const idx = Math.round(relX * (item.history.length - 1));
    setHoverIdx(Math.max(0, Math.min(item.history.length - 1, idx)));
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    handlePointerX(e.clientX, e.currentTarget);
  };

  const handleTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    const touch = e.touches[0];
    if (touch) handlePointerX(touch.clientX, e.currentTarget);
  };

  const gradId = `sp-grad-${item.key.replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-3 sm:p-4 flex flex-col justify-between hover:border-[#00A19C]/70 transition-colors">
      <div>
        <div className="flex items-start justify-between gap-1.5 sm:gap-2">
          <div className="min-w-0">
            <h3 className="text-[11.5px] sm:text-xs font-bold text-slate-800 truncate" title={item.label}>
              {item.label}
            </h3>
            <span className="text-[10.5px] sm:text-[11px] text-slate-400">{item.unit}</span>
          </div>
          <span className="text-[10px] sm:text-[11px] text-slate-400 tabular-nums shrink-0">
            {activePoint?.dateLabel ?? item.latestDateLabel}
          </span>
        </div>

        <div className="mt-1.5 sm:mt-2 tabular-nums">
          <span className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {formatSpotPrice(activePoint?.price ?? item.latestPrice, item.decimals)}
          </span>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] sm:text-xs tabular-nums">
          {item.previousPrice !== null ? (
            <span
              className={`inline-flex items-center gap-1 font-semibold ${
                isUp ? 'text-[#00A19C]' : 'text-red-600'
              }`}
            >
              {isUp ? (
                <TrendingUp className="w-3.5 h-3.5" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" />
              )}
              {formatSignedSpotPrice(item.change, item.decimals)} (
              {formatSignedPercent(item.changePct)})
            </span>
          ) : (
            <span className="text-slate-400">—</span>
          )}
        </div>
      </div>

      <div className="mt-2.5 pt-2 border-t border-slate-100">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-10 block overflow-visible cursor-crosshair touch-pan-y"
          onMouseMove={handleMouseMove}
          onTouchStart={handleTouchMove}
          onTouchMove={handleTouchMove}
          onMouseLeave={() => setHoverIdx(null)}
          onTouchEnd={() => setHoverIdx(null)}
          role="img"
          aria-label={`${item.label} price trend`}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.18" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {hoverIdx !== null && activeSvgPt && (
            <line
              x1={activeSvgPt.x}
              x2={activeSvgPt.x}
              y1={0}
              y2={height}
              stroke="#94A3B8"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
          )}
          {activeSvgPt && (
            <circle
              cx={activeSvgPt.x}
              cy={activeSvgPt.y}
              r="3.5"
              fill="#FFFFFF"
              stroke={strokeColor}
              strokeWidth="2"
            />
          )}
        </svg>
      </div>
    </div>
  );
};

export const SpotPriceCards: React.FC<SpotPriceCardsProps> = ({
  summaries,
  onQuickAddSpotPrice,
  title = 'Spot Prices',
  badgeText = 'SPOT',
  actionLabel = 'Edit Prices',
  tooltipText = 'Commodity market prices read dynamically from the Price Data tab. Hover any sparkline to inspect prior dates.',
  emptyText = 'No spot price data loaded.',
}) => {
  const gridColsClass =
    summaries.length <= 2
      ? 'lg:grid-cols-2'
      : summaries.length === 3 || summaries.length === 5 || summaries.length === 6
        ? 'lg:grid-cols-3'
        : 'lg:grid-cols-4';

  return (
    <section aria-label={title}>
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold text-slate-800">{title}</h2>
          <InfoTip text={tooltipText} />
        </div>

        <button
          type="button"
          onClick={onQuickAddSpotPrice}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#007A76] bg-[#E6F6F5] hover:bg-[#d2efed] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          {actionLabel}
        </button>
      </div>

      {summaries.length > 0 && (
        <div className="bg-slate-900 text-slate-100 rounded-xl px-3.5 sm:px-4 py-2.5 mb-3 sm:mb-4 flex items-center gap-4 sm:gap-5 overflow-x-auto no-scrollbar">
          <span className="text-[11px] font-semibold text-[#2EC4B6] whitespace-nowrap shrink-0">
            {badgeText}
          </span>
          <div className="flex items-center gap-4 sm:gap-6 divide-x divide-slate-700/80">
            {summaries.map((item, idx) => {
              const isUp = item.change >= 0;
              return (
                <div
                  key={item.key}
                  className={`flex items-center gap-2 text-xs whitespace-nowrap shrink-0 tabular-nums ${
                    idx > 0 ? 'pl-4 sm:pl-6' : ''
                  }`}
                >
                  <span className="font-medium text-slate-300">{item.label}</span>
                  <span className="font-bold text-white">
                    {formatSpotPrice(item.latestPrice, item.decimals)}
                  </span>
                  {item.previousPrice !== null && (
                    <span
                      className={`inline-flex items-center gap-0.5 font-semibold ${
                        isUp ? 'text-[#2EC4B6]' : 'text-red-400'
                      }`}
                    >
                      {isUp ? (
                        <TrendingUp className="w-3 h-3" />
                      ) : (
                        <TrendingDown className="w-3 h-3" />
                      )}
                      {formatSignedSpotPrice(item.change, item.decimals)} (
                      {formatSignedPercent(item.changePct)})
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {summaries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 text-center text-xs text-slate-500">
          {emptyText}
        </div>
      ) : (
        <div className={`grid grid-cols-2 gap-2.5 sm:gap-4 ${gridColsClass}`}>
          {summaries.map((item) => (
            <SpotPriceCard key={item.key} item={item} />
          ))}
        </div>
      )}
    </section>
  );
};
