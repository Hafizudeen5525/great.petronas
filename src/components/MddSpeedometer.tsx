import React, { useEffect } from 'react';
import { motion, useSpring, useTransform } from 'motion/react';
import { LimitHealthStatus } from '../types/pnl';

interface MddSpeedometerProps {
  utilizationPct: number;
  healthStatus: LimitHealthStatus;
  limitLabel: string;
  ariaLabel?: string;
  compact?: boolean;
}

const CX = 110;
const CY = 98;
const R = 74;
const MAX_PCT = 120;

function pctToRad(pct: number): number {
  const clamped = Math.max(0, Math.min(MAX_PCT, pct));
  // 0% -> PI (left), MAX_PCT -> 0 (right)
  return Math.PI * (1 - clamped / MAX_PCT);
}

function polarPoint(cx: number, cy: number, radius: number, rad: number) {
  return {
    x: cx + radius * Math.cos(rad),
    y: cy - radius * Math.sin(rad),
  };
}

function buildNeedlePoints(pct: number): string {
  const rad = pctToRad(pct);
  const tip = polarPoint(CX, CY, R - 11, rad);
  const left = polarPoint(CX, CY, 3.2, rad + Math.PI / 2);
  const right = polarPoint(CX, CY, 3.2, rad - Math.PI / 2);
  return `${left.x.toFixed(2)},${left.y.toFixed(2)} ${right.x.toFixed(2)},${right.y.toFixed(2)} ${tip.x.toFixed(2)},${tip.y.toFixed(2)}`;
}

function describeArc(
  cx: number,
  cy: number,
  radius: number,
  startPct: number,
  endPct: number
): string {
  const startRad = pctToRad(startPct);
  const endRad = pctToRad(endPct);
  const p1 = polarPoint(cx, cy, radius, startRad);
  const p2 = polarPoint(cx, cy, radius, endRad);
  // Angles go clockwise in screen coordinates from left (PI) to right (0)
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${radius} ${radius} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
}

export const MddSpeedometer: React.FC<MddSpeedometerProps> = ({
  utilizationPct,
  healthStatus,
  limitLabel,
  ariaLabel,
  compact = false,
}) => {
  const clampedForNeedle = Math.max(0, Math.min(MAX_PCT, utilizationPct));
  const animatedPct = useSpring(clampedForNeedle, { stiffness: 150, damping: 20 });

  useEffect(() => {
    animatedPct.set(clampedForNeedle);
  }, [animatedPct, clampedForNeedle]);

  const needlePoints = useTransform(animatedPct, (pct) => buildNeedlePoints(pct));

  const greenArc = describeArc(CX, CY, R, 0, 75);
  const amberArc = describeArc(CX, CY, R, 75, 100);
  const redArc = describeArc(CX, CY, R, 100, 120);

  const tick75Inner = polarPoint(CX, CY, R - 8, pctToRad(75));
  const tick75Outer = polarPoint(CX, CY, R + 8, pctToRad(75));
  const label75 = polarPoint(CX, CY, R + 17, pctToRad(75));

  const tick100Inner = polarPoint(CX, CY, R - 8, pctToRad(100));
  const tick100Outer = polarPoint(CX, CY, R + 8, pctToRad(100));
  const label100 = polarPoint(CX, CY, R + 17, pctToRad(100));

  const valueColorClass =
    healthStatus === 'breach'
      ? 'text-red-600'
      : healthStatus === 'warning'
        ? 'text-amber-600'
        : 'text-slate-900';

  const needleColor =
    healthStatus === 'breach'
      ? '#DC2626'
      : healthStatus === 'warning'
        ? '#D97706'
        : '#0F172A';

  return (
    <div className="mt-1 flex flex-col items-center">
      <svg
        viewBox="0 0 220 112"
        className={`w-full ${compact ? 'max-w-[172px]' : 'max-w-[205px]'} h-auto overflow-visible`}
        role="img"
        aria-label={ariaLabel ?? `Utilization gauge at ${utilizationPct.toFixed(1)}%`}
      >
        {/* Track background */}
        <path
          d={describeArc(CX, CY, R, 0, 120)}
          fill="none"
          stroke="#F1F5F9"
          strokeWidth="12"
          strokeLinecap="butt"
        />

        {/* Zone 1: 0% - 75% Nominal */}
        <path
          d={greenArc}
          fill="none"
          stroke="#00A19C"
          strokeWidth="12"
          strokeLinecap="butt"
          opacity={healthStatus === 'within' ? 1 : 0.35}
        />

        {/* Zone 2: 75% - 100% Warning */}
        <path
          d={amberArc}
          fill="none"
          stroke="#F59E0B"
          strokeWidth="12"
          strokeLinecap="butt"
          opacity={healthStatus === 'warning' ? 1 : 0.45}
        />

        {/* Zone 3: 100%+ Breach */}
        <path
          d={redArc}
          fill="none"
          stroke="#DC2626"
          strokeWidth="12"
          strokeLinecap="butt"
          opacity={healthStatus === 'breach' ? 1 : 0.45}
        />

        {/* 75% Threshold Marker */}
        <line
          x1={tick75Inner.x}
          y1={tick75Inner.y}
          x2={tick75Outer.x}
          y2={tick75Outer.y}
          stroke="#FFFFFF"
          strokeWidth="2.5"
        />
        <text
          x={label75.x}
          y={label75.y}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-amber-600 text-[9px] font-bold tabular-nums"
        >
          75%
        </text>

        {/* 100% Threshold Marker */}
        <line
          x1={tick100Inner.x}
          y1={tick100Inner.y}
          x2={tick100Outer.x}
          y2={tick100Outer.y}
          stroke="#FFFFFF"
          strokeWidth="2.5"
        />
        <text
          x={label100.x + 2}
          y={label100.y}
          textAnchor="start"
          dominantBaseline="central"
          className="fill-red-600 text-[9px] font-bold tabular-nums"
        >
          100%
        </text>

        {/* 0% Base Label */}
        <text
          x={CX - R - 12}
          y={CY + 2}
          textAnchor="end"
          className="fill-slate-400 text-[9px] font-semibold tabular-nums"
        >
          0%
        </text>

        {/* Animated Needle (exact SVG coordinate space around CX, CY) */}
        <motion.polygon points={needlePoints} fill={needleColor} />
        <circle
          cx={CX}
          cy={CY}
          r="5.5"
          fill="#FFFFFF"
          stroke={needleColor}
          strokeWidth="2.5"
        />
      </svg>

      <div className="-mt-1 flex items-baseline gap-1.5 tabular-nums">
        <span className={`${compact ? 'text-lg' : 'text-xl'} font-bold tracking-tight ${valueColorClass}`}>
          {utilizationPct.toFixed(1)}%
        </span>
        <span className={`${compact ? 'text-[11px]' : 'text-xs'} text-slate-500`}>/ {limitLabel}</span>
      </div>
    </div>
  );
};
