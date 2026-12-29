import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  TrendingUp,
  TrendingDown,
  Layers,
  Building2,
  Briefcase,
  Target,
  Scale,
  RotateCcw,
} from 'lucide-react';
import {
  CurrencyCode,
  EntitySummary,
  FxRates,
  HistoricalFxRow,
  PnlRecord,
  StatusFilter,
} from '../types/pnl';
import {
  UNIT_FX_RATES,
  computeDailySeries,
  computeMddUtilization,
  convertRecordAmountForDate,
  formatCurrency,
  formatSignedCurrency,
  formatSignedPercent,
  getEntityLimitFullName,
  getEntityLimitName,
  getLimitHealthStatus,
} from '../utils/pnlCalculations';
import { MddSpeedometer } from './MddSpeedometer';
import { EntityLedgerTable } from './EntityLedgerTable';
import { InfoTip } from './InfoTip';
import {
  MissingDataBanner,
  detectMissingDataIssues,
} from './MissingDataBanner';

interface EntityDeepDiveViewProps {
  entity: string;
  entitySummaries: EntitySummary[];
  records: PnlRecord[];
  currency: CurrencyCode;
  fxRates: FxRates;
  historicalFxRows: HistoricalFxRow[];
  entityLimits?: Record<string, number>;
  onNavigateDataInput?: (target: {
    tab: 'import' | 'pnl' | 'market' | 'limits';
    subTab?: 'prices' | 'fx';
  }) => void;
  onSelectEntity: (entity: string) => void;
  onBack: () => void;
}

interface DimensionBucket {
  label: string;
  total: number;
  realized: number;
  unrealized: number;
  count: number;
  shareAbsPct: number;
}

function buildDimensionBuckets(
  rows: Array<{ record: PnlRecord; value: number }>,
  getter: (r: PnlRecord) => string | undefined
): DimensionBucket[] {
  const map = new Map<
    string,
    { total: number; realized: number; unrealized: number; count: number }
  >();

  let anyPopulated = false;
  for (const item of rows) {
    const raw = (getter(item.record) ?? '').trim();
    if (!raw) continue;
    anyPopulated = true;
    const key = raw;
    const curr = map.get(key) ?? { total: 0, realized: 0, unrealized: 0, count: 0 };
    curr.total += item.value;
    if (item.record.status === 'Unrealized') curr.unrealized += item.value;
    else curr.realized += item.value;
    curr.count += 1;
    map.set(key, curr);
  }

  if (!anyPopulated) return [];

  const entries = Array.from(map.entries()).map(([label, stats]) => ({
    label,
    ...stats,
  }));
  const sumAbs = entries.reduce((acc, e) => acc + Math.abs(e.total), 0);

  return entries
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total))
    .map((e) => ({
      ...e,
      shareAbsPct: sumAbs > 0 ? (Math.abs(e.total) / sumAbs) * 100 : 0,
    }));
}

interface DimensionChartCardProps {
  title: string;
  icon: React.ReactNode;
  tooltip: string;
  buckets: DimensionBucket[];
  activeValue: string;
  onToggleFilter: (value: string) => void;
  currency: CurrencyCode;
  emptyHint: string;
  headerExtra?: React.ReactNode;
}

const DimensionChartCard: React.FC<DimensionChartCardProps> = ({
  title,
  icon,
  tooltip,
  buckets,
  activeValue,
  onToggleFilter,
  currency,
  emptyHint,
  headerExtra,
}) => {
  const maxAbs = Math.max(
    1,
    ...buckets.map((b) => Math.abs(b.total))
  );

  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5 flex flex-col">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            {icon}
          </div>
          <h3 className="text-sm font-bold text-slate-900 truncate">{title}</h3>
          <InfoTip text={tooltip} />
        </div>
        {activeValue !== 'ALL' && (
          <button
            type="button"
            onClick={() => onToggleFilter(activeValue)}
            className="text-[11px] font-semibold text-[#007A76] hover:underline shrink-0 cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      {headerExtra}

      {buckets.length === 0 ? (
        <div className="flex-1 flex items-center justify-center py-8 px-4 text-center">
          <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
            {emptyHint}
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-2.5 max-h-[320px] overflow-y-auto pr-1 custom-scrollbar">
          {buckets.map((bucket) => {
            const isActive = activeValue === bucket.label;
            const isGain = bucket.total >= 0;
            const widthPct = Math.max(4, (Math.abs(bucket.total) / maxAbs) * 100);

            return (
              <button
                key={bucket.label}
                type="button"
                onClick={() => onToggleFilter(bucket.label)}
                className={`w-full text-left rounded-xl p-2.5 border transition-all cursor-pointer ${
                  isActive
                    ? 'border-[#00A19C] bg-[#E6F6F5]/45 ring-1 ring-[#00A19C]/30'
                    : 'border-slate-100 hover:border-slate-200 hover:bg-slate-50/70'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2 mb-1.5">
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {bucket.label}
                    </span>
                    <span className="text-[10.5px] text-slate-400 shrink-0 tabular-nums">
                      ({bucket.count})
                    </span>
                  </div>
                  <div className="shrink-0 tabular-nums text-right flex items-baseline gap-1.5">
                    <span
                      className={`text-xs font-bold ${
                        isGain ? 'text-[#007A76]' : 'text-red-600'
                      }`}
                    >
                      {formatSignedCurrency(bucket.total, true, currency, UNIT_FX_RATES)}
                    </span>
                    <span className="text-[10.5px] text-slate-400">
                      {bucket.shareAbsPct.toFixed(1)}%
                    </span>
                  </div>
                </div>

                {/* Diverging Bar */}
                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isGain ? 'bg-[#00A19C]' : 'bg-red-500'
                    }`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>

                <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-slate-500 tabular-nums">
                  <span>
                    Realized:{' '}
                    <strong className="font-semibold text-slate-700">
                      {formatSignedCurrency(bucket.realized, true, currency, UNIT_FX_RATES)}
                    </strong>
                  </span>
                  <span>
                    Unrealized:{' '}
                    <strong className="font-semibold text-slate-700">
                      {formatSignedCurrency(bucket.unrealized, true, currency, UNIT_FX_RATES)}
                    </strong>
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};

export const EntityDeepDiveView: React.FC<EntityDeepDiveViewProps> = ({
  entity,
  entitySummaries,
  records,
  currency,
  fxRates,
  historicalFxRows,
  entityLimits = {},
  onNavigateDataInput,
  onSelectEntity,
  onBack,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [periodMode, setPeriodMode] = useState<'latest' | 'cumulative'>('latest');
  const [companyFilter, setCompanyFilter] = useState<string>('ALL');
  const [deskFilter, setDeskFilter] = useState<string>('ALL');
  const [strategyFilter, setStrategyFilter] = useState<string>('ALL');
  const [physPaperFilter, setPhysPaperFilter] = useState<string>('ALL');
  const [hoverDayIdx, setHoverDayIdx] = useState<number | null>(null);

  const entitySummary = useMemo(
    () => entitySummaries.find((s) => s.entity === entity) ?? null,
    [entitySummaries, entity]
  );

  // Reset sub-filters whenever user switches entity
  const handleSwitchEntity = (nextEntity: string) => {
    setCompanyFilter('ALL');
    setDeskFilter('ALL');
    setStrategyFilter('ALL');
    setPhysPaperFilter('ALL');
    setStatusFilter('ALL');
    setHoverDayIdx(null);
    onSelectEntity(nextEntity);
  };

  const entityRecords = useMemo(
    () => records.filter((r) => r.entity === entity),
    [records, entity]
  );

  const latestDateKey = useMemo(() => {
    let max = '';
    for (const r of entityRecords) {
      if (r.dateKey > max) max = r.dateKey;
    }
    return max;
  }, [entityRecords]);

  const latestDateLabel = useMemo(() => {
    const match = entityRecords.find((r) => r.dateKey === latestDateKey);
    return match?.dateLabel ?? latestDateKey;
  }, [entityRecords, latestDateKey]);

  const filterOptions = useMemo(() => {
    const companies = new Set<string>();
    const desks = new Set<string>();
    const strategies = new Set<string>();
    const physPaper = new Set<string>();
    for (const r of entityRecords) {
      if (r.company?.trim()) companies.add(r.company.trim());
      if (r.desk?.trim()) desks.add(r.desk.trim());
      if (r.strategy?.trim()) strategies.add(r.strategy.trim());
      if (r.physicalPaper?.trim()) physPaper.add(r.physicalPaper.trim());
    }
    return {
      companies: Array.from(companies).sort(),
      desks: Array.from(desks).sort(),
      strategies: Array.from(strategies).sort(),
      physPaper: Array.from(physPaper).sort(),
    };
  }, [entityRecords]);

  const filteredRecords = useMemo(
    () =>
      entityRecords.filter((r) => {
        if (companyFilter !== 'ALL' && (r.company?.trim() ?? '') !== companyFilter) return false;
        if (deskFilter !== 'ALL' && (r.desk?.trim() ?? '') !== deskFilter) return false;
        if (strategyFilter !== 'ALL' && (r.strategy?.trim() ?? '') !== strategyFilter) return false;
        if (physPaperFilter !== 'ALL' && (r.physicalPaper?.trim() ?? '') !== physPaperFilter)
          return false;
        return true;
      }),
    [entityRecords, companyFilter, deskFilter, strategyFilter, physPaperFilter]
  );

  const statusFilteredRecords = useMemo(
    () =>
      statusFilter === 'ALL'
        ? filteredRecords
        : filteredRecords.filter((r) => r.status === statusFilter),
    [filteredRecords, statusFilter]
  );

  // Rows used for breakdown cards (Latest EOD snapshot vs Cumulative full history)
  const convertedBreakdownRows = useMemo(() => {
    const base =
      periodMode === 'latest' && latestDateKey
        ? statusFilteredRecords.filter((r) => r.dateKey === latestDateKey)
        : statusFilteredRecords;
    return base.map((record) => ({
      record,
      value: convertRecordAmountForDate(
        record.pnlToday,
        record.unit ?? 'USD',
        currency,
        record.dateKey,
        fxRates,
        historicalFxRows
      ),
    }));
  }, [statusFilteredRecords, periodMode, latestDateKey, currency, fxRates, historicalFxRows]);

  // Realized vs Unrealized totals (ignoring statusFilter so the split stays intuitive)
  const ruSplit = useMemo(() => {
    const base =
      periodMode === 'latest' && latestDateKey
        ? filteredRecords.filter((r) => r.dateKey === latestDateKey)
        : filteredRecords;
    let realized = 0;
    let unrealized = 0;
    for (const r of base) {
      const val = convertRecordAmountForDate(
        r.pnlToday,
        r.unit ?? 'USD',
        currency,
        r.dateKey,
        fxRates,
        historicalFxRows
      );
      if (r.status === 'Unrealized') unrealized += val;
      else realized += val;
    }
    const absSum = Math.abs(realized) + Math.abs(unrealized);
    const realizedShare = absSum > 0 ? (Math.abs(realized) / absSum) * 100 : 50;
    const unrealizedShare = absSum > 0 ? (Math.abs(unrealized) / absSum) * 100 : 50;
    return {
      realized,
      unrealized,
      total: realized + unrealized,
      realizedShare,
      unrealizedShare,
      absSum,
    };
  }, [filteredRecords, periodMode, latestDateKey, currency, fxRates, historicalFxRows]);

  const dailySeries = useMemo(
    () =>
      computeDailySeries(
        filteredRecords,
        entity,
        statusFilter,
        currency,
        fxRates,
        historicalFxRows
      ),
    [filteredRecords, entity, statusFilter, currency, fxRates, historicalFxRows]
  );

  const mddMetrics = useMemo(
    () =>
      computeMddUtilization(
        dailySeries,
        entitySummary?.mddLimit ?? 0
      ),
    [dailySeries, entitySummary?.mddLimit]
  );

  const strategyBuckets = useMemo(
    () => buildDimensionBuckets(convertedBreakdownRows, (r) => r.strategy),
    [convertedBreakdownRows]
  );
  const physPaperBuckets = useMemo(
    () => buildDimensionBuckets(convertedBreakdownRows, (r) => r.physicalPaper),
    [convertedBreakdownRows]
  );
  const deskBuckets = useMemo(
    () => buildDimensionBuckets(convertedBreakdownRows, (r) => r.desk),
    [convertedBreakdownRows]
  );
  const companyBuckets = useMemo(
    () => buildDimensionBuckets(convertedBreakdownRows, (r) => r.company),
    [convertedBreakdownRows]
  );

  // Realized vs Unrealized daily stacked bar chart geometry
  const trendChart = useMemo(() => {
    const pts = dailySeries.slice(-30);
    if (pts.length === 0) return null;
    const maxAbs = Math.max(
      1,
      ...pts.map((p) =>
        Math.max(
          Math.abs(p.realized) + Math.abs(p.unrealized),
          Math.abs(p.realized),
          Math.abs(p.unrealized),
          Math.abs(p.value)
        )
      )
    );
    return { pts, maxAbs };
  }, [dailySeries]);

  const latestPoint = dailySeries[dailySeries.length - 1] ?? null;
  const hasActiveFilters =
    companyFilter !== 'ALL' ||
    deskFilter !== 'ALL' ||
    strategyFilter !== 'ALL' ||
    physPaperFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  const clearAllFilters = () => {
    setCompanyFilter('ALL');
    setDeskFilter('ALL');
    setStrategyFilter('ALL');
    setPhysPaperFilter('ALL');
    setStatusFilter('ALL');
  };

  const healthStatus = getLimitHealthStatus(mddMetrics.utilizationPct);
  const healthLabel =
    healthStatus === 'breach'
      ? 'Breach'
      : healthStatus === 'warning'
        ? 'Warning'
        : 'Within Limit';
  const healthTextColor =
    healthStatus === 'breach'
      ? 'text-red-600'
      : healthStatus === 'warning'
        ? 'text-amber-600'
        : 'text-[#007A76]';

  // Donut SVG geometry (Realized vs Unrealized)
  const donutR = 52;
  const donutC = 2 * Math.PI * donutR;
  const realizedDash = (ruSplit.realizedShare / 100) * donutC;
  const unrealizedDash = donutC - realizedDash;

  const entityMissingIssues = useMemo(
    () =>
      detectMissingDataIssues({
        records,
        priceColumns: [],
        priceRows: [],
        historicalFxRows,
        entityLimits,
        scopeEntity: entity,
      }),
    [records, historicalFxRows, entityLimits, entity]
  );

  const activeHoverPt =
    hoverDayIdx !== null && trendChart ? trendChart.pts[hoverDayIdx] : null;

  return (
    <div className="space-y-5">
      <MissingDataBanner
        compact
        issues={entityMissingIssues}
        storageKey={`great_dismissed_missing_warnings_${entity}_v1`}
        onNavigate={onNavigateDataInput}
      />
      {/* Top Navigation & Entity Switcher */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Dashboard
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
                  {entity} Deep Dive
                </h1>
                <span className="text-xs font-semibold text-[#007A76] bg-[#E6F6F5] px-2 py-0.5 rounded-lg">
                  {currency}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Realized vs Unrealized, Strategy, Physical / Paper, Desk, and Company breakdown
                {latestDateLabel ? ` · Latest EOD: ${latestDateLabel}` : ''}
              </p>
            </div>
          </div>

          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70 self-start md:self-auto"
            role="group"
            aria-label="Breakdown Period"
          >
            <button
              type="button"
              onClick={() => setPeriodMode('latest')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                periodMode === 'latest'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Latest EOD
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('cumulative')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                periodMode === 'cumulative'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Full Period
            </button>
          </div>
        </div>

        {/* Entity Quick-Switch Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2 border-t border-slate-100">
          <span className="text-[11px] font-semibold text-slate-400 mr-1 shrink-0">
            Entity:
          </span>
          {entitySummaries.map((s) => {
            const active = s.entity === entity;
            return (
              <button
                key={s.entity}
                type="button"
                onClick={() => handleSwitchEntity(s.entity)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer border ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-[#00A19C] hover:text-slate-900'
                }`}
              >
                {s.entity}
              </button>
            );
          })}
        </div>

        {/* Cross-Filter Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <div
            className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/70"
            role="group"
            aria-label="Realized or Unrealized filter"
          >
            {(['ALL', 'Realized', 'Unrealized'] as StatusFilter[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setStatusFilter(opt)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-all cursor-pointer ${
                  statusFilter === opt
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {opt === 'ALL' ? 'All Status' : opt}
              </button>
            ))}
          </div>

          {filterOptions.companies.length > 0 && (
            <select
              aria-label="Filter by Company"
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
              className="px-2.5 py-1.5 text-[11px] font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#00A19C]"
            >
              <option value="ALL">All Companies ({filterOptions.companies.length})</option>
              {filterOptions.companies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}

          {filterOptions.desks.length > 0 && (
            <select
              aria-label="Filter by Desk"
              value={deskFilter}
              onChange={(e) => setDeskFilter(e.target.value)}
              className="px-2.5 py-1.5 text-[11px] font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#00A19C]"
            >
              <option value="ALL">All Desks ({filterOptions.desks.length})</option>
              {filterOptions.desks.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}

          {filterOptions.strategies.length > 0 && (
            <select
              aria-label="Filter by Strategy"
              value={strategyFilter}
              onChange={(e) => setStrategyFilter(e.target.value)}
              className="px-2.5 py-1.5 text-[11px] font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#00A19C]"
            >
              <option value="ALL">All Strategies ({filterOptions.strategies.length})</option>
              {filterOptions.strategies.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}

          {filterOptions.physPaper.length > 0 && (
            <select
              aria-label="Filter by Physical or Paper"
              value={physPaperFilter}
              onChange={(e) => setPhysPaperFilter(e.target.value)}
              className="px-2.5 py-1.5 text-[11px] font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#00A19C]"
            >
              <option value="ALL">Physical &amp; Paper</option>
              {filterOptions.physPaper.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Top KPI + Speedometer Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 items-stretch">
        {/* Net P&L */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-700">
              {periodMode === 'latest' ? 'Latest Total P&L' : 'Period Cumulative P&L'}
            </span>
            {entitySummary && (
              <span className="tabular-nums font-medium text-slate-500">
                {entitySummary.sharePct.toFixed(1)}% share
              </span>
            )}
          </div>
          <p
            className={`mt-2.5 text-2xl font-bold tabular-nums tracking-tight ${
              ruSplit.total < 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {formatCurrency(ruSplit.total, true, currency, UNIT_FX_RATES)}
          </p>
          {latestPoint && (
            <div className="mt-2.5 flex items-center gap-1.5 text-xs tabular-nums">
              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  latestPoint.dailyChange >= 0 ? 'text-[#007A76]' : 'text-red-600'
                }`}
              >
                {latestPoint.dailyChange >= 0 ? (
                  <TrendingUp className="w-3.5 h-3.5" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5" />
                )}
                {formatSignedCurrency(latestPoint.dailyChange, true, currency, UNIT_FX_RATES)}
              </span>
              <span className="text-slate-500">
                ({formatSignedPercent(latestPoint.dailyChangePct)}) DoD
              </span>
            </div>
          )}
        </div>

        {/* Realized vs Unrealized Summary */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-700">Realized / Unrealized</span>
            <span className="tabular-nums text-[11px] font-medium">
              {periodMode === 'latest' ? latestDateLabel : 'All Dates'}
            </span>
          </div>
          <div className="mt-2.5 space-y-2 tabular-nums">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#00A19C]" />
                Realized ({ruSplit.realizedShare.toFixed(1)}%)
              </span>
              <span className={`font-bold ${ruSplit.realized < 0 ? 'text-red-600' : 'text-slate-900'}`}>
                {formatCurrency(ruSplit.realized, true, currency, UNIT_FX_RATES)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-800" />
                Unrealized ({ruSplit.unrealizedShare.toFixed(1)}%)
              </span>
              <span className={`font-bold ${ruSplit.unrealized < 0 ? 'text-red-600' : 'text-slate-900'}`}>
                {formatCurrency(ruSplit.unrealized, true, currency, UNIT_FX_RATES)}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full overflow-hidden bg-slate-100 flex">
              <div
                className="h-full bg-[#00A19C] transition-all duration-300"
                style={{ width: `${ruSplit.realizedShare}%` }}
              />
              <div
                className="h-full bg-slate-800 transition-all duration-300"
                style={{ width: `${ruSplit.unrealizedShare}%` }}
              />
            </div>
          </div>
        </div>

        {/* Max Drawdown (Black per user preference) */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-700">Max Drawdown</span>
            <span className="tabular-nums font-medium text-slate-600">
              {mddMetrics.maxDrawdownPct.toFixed(2)}%
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold tabular-nums text-slate-950 tracking-tight">
            {formatCurrency(mddMetrics.maxDrawdownAmount, true, currency, UNIT_FX_RATES)}
          </p>
          <p className="mt-2.5 text-xs tabular-nums text-slate-500">
            Peak <strong className="text-slate-700">{mddMetrics.mddPeakDateLabel}</strong> → MDD{' '}
            <strong className="text-slate-950">{mddMetrics.maxDrawdownDateLabel}</strong>
          </p>
        </div>

        {/* Entity Speedometer */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs pb-1.5 border-b border-slate-100">
            <span className="font-semibold text-slate-800 truncate">
              {getEntityLimitName(entity)} Utilization
            </span>
            <span className={`font-semibold shrink-0 ${healthTextColor}`}>{healthLabel}</span>
          </div>
          <MddSpeedometer
            compact
            utilizationPct={mddMetrics.utilizationPct}
            healthStatus={healthStatus}
            limitLabel={formatCurrency(mddMetrics.mddLimit, true, currency, UNIT_FX_RATES)}
            ariaLabel={`${entity} ${getEntityLimitFullName(entity)} utilization at ${mddMetrics.utilizationPct.toFixed(1)}%`}
          />
        </div>
      </div>

      {/* Realized vs Unrealized Visuals: Donut Mix + Daily Trend Bars */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5 flex flex-col">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Scale className="w-4 h-4 text-[#007A76]" />
            <h2 className="text-sm font-bold text-slate-900">Realized vs Unrealized Mix</h2>
            <InfoTip text="Proportion is computed from absolute magnitudes so positive and negative legs both remain visible." />
          </div>

          <div className="flex-1 flex flex-col sm:flex-row lg:flex-col items-center justify-center gap-4 pt-4">
            <svg viewBox="0 0 140 140" className="w-36 h-36 shrink-0" role="img" aria-label="Realized vs Unrealized donut chart">
              <circle cx="70" cy="70" r={donutR} fill="none" stroke="#F1F5F9" strokeWidth="18" />
              {ruSplit.absSum > 0 && (
                <>
                  <circle
                    cx="70"
                    cy="70"
                    r={donutR}
                    fill="none"
                    stroke="#00A19C"
                    strokeWidth="18"
                    strokeDasharray={`${realizedDash} ${donutC}`}
                    transform="rotate(-90 70 70)"
                  />
                  <circle
                    cx="70"
                    cy="70"
                    r={donutR}
                    fill="none"
                    stroke="#1E293B"
                    strokeWidth="18"
                    strokeDasharray={`${unrealizedDash} ${donutC}`}
                    strokeDashoffset={-realizedDash}
                    transform="rotate(-90 70 70)"
                  />
                </>
              )}
              <text
                x="70"
                y="65"
                textAnchor="middle"
                className="fill-slate-500 text-[9px] font-semibold uppercase tracking-wider"
              >
                Net P&amp;L
              </text>
              <text
                x="70"
                y="82"
                textAnchor="middle"
                className="fill-slate-900 text-[13px] font-bold tabular-nums"
              >
                {formatCurrency(ruSplit.total, true, currency, UNIT_FX_RATES)}
              </text>
            </svg>

            <div className="w-full space-y-2 text-xs tabular-nums">
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#E6F6F5]/60 border border-[#00A19C]/20">
                <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#00A19C]" />
                  Realized
                </span>
                <span className="font-bold text-slate-900">
                  {formatCurrency(ruSplit.realized, true, currency, UNIT_FX_RATES)}{' '}
                  <span className="text-slate-500 font-medium">
                    ({ruSplit.realizedShare.toFixed(1)}%)
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80">
                <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                  <span className="w-2.5 h-2.5 rounded-sm bg-slate-800" />
                  Unrealized
                </span>
                <span className="font-bold text-slate-900">
                  {formatCurrency(ruSplit.unrealized, true, currency, UNIT_FX_RATES)}{' '}
                  <span className="text-slate-500 font-medium">
                    ({ruSplit.unrealizedShare.toFixed(1)}%)
                  </span>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Daily Realized vs Unrealized Trend */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#007A76]" />
              <h2 className="text-sm font-bold text-slate-900">
                Daily Realized &amp; Unrealized Profile
              </h2>
              <span className="text-[11px] text-slate-400">(Last 30 EODs)</span>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#00A19C]" />
                Realized
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-800" />
                Unrealized
              </span>
            </div>
          </div>

          {!trendChart ? (
            <div className="flex-1 flex items-center justify-center py-12 text-xs text-slate-500">
              No daily history available for the selected filters.
            </div>
          ) : (
            <div className="mt-3 flex-1 flex flex-col justify-between">
              <div className="h-[190px] w-full flex items-end gap-1 sm:gap-1.5 px-1 pt-2 border-b border-slate-200 relative overflow-x-auto custom-scrollbar">
                {trendChart.pts.map((pt, idx) => {
                  const rHeight = (Math.abs(pt.realized) / trendChart.maxAbs) * 86;
                  const uHeight = (Math.abs(pt.unrealized) / trendChart.maxAbs) * 86;
                  const isHovered = hoverDayIdx === idx;
                  return (
                    <button
                      key={pt.dateKey}
                      type="button"
                      onMouseEnter={() => setHoverDayIdx(idx)}
                      onMouseLeave={() => setHoverDayIdx(null)}
                      onFocus={() => setHoverDayIdx(idx)}
                      onClick={() => setHoverDayIdx(idx === hoverDayIdx ? null : idx)}
                      aria-label={`${pt.dateLabel}: Realized ${formatCurrency(pt.realized, true, currency, UNIT_FX_RATES)}, Unrealized ${formatCurrency(pt.unrealized, true, currency, UNIT_FX_RATES)}`}
                      className={`flex-1 min-w-[14px] h-full flex flex-col items-center justify-end gap-0.5 rounded-t transition-colors cursor-pointer ${
                        isHovered ? 'bg-slate-100/80' : ''
                      }`}
                    >
                      <div className="w-full max-w-[20px] flex flex-col justify-end gap-[1px]">
                        <div
                          className="w-full rounded-t-[2px] bg-slate-800 transition-all duration-200"
                          style={{ height: `${Math.max(pt.unrealized !== 0 ? 2 : 0, uHeight)}px` }}
                        />
                        <div
                          className="w-full rounded-b-[1px] bg-[#00A19C] transition-all duration-200"
                          style={{ height: `${Math.max(pt.realized !== 0 ? 2 : 0, rHeight)}px` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                <span>{trendChart.pts[0]?.dateLabel}</span>
                {activeHoverPt ? (
                  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-slate-800 font-medium">
                    <span className="font-bold text-[#007A76]">{activeHoverPt.dateLabel}</span>
                    <span>
                      R: <strong>{formatSignedCurrency(activeHoverPt.realized, true, currency, UNIT_FX_RATES)}</strong>
                    </span>
                    <span>
                      U: <strong>{formatSignedCurrency(activeHoverPt.unrealized, true, currency, UNIT_FX_RATES)}</strong>
                    </span>
                    <span>
                      Net: <strong>{formatSignedCurrency(activeHoverPt.value, true, currency, UNIT_FX_RATES)}</strong>
                    </span>
                  </div>
                ) : (
                  <span className="text-slate-400">Hover or tap any bar to inspect exact split</span>
                )}
                <span>{trendChart.pts[trendChart.pts.length - 1]?.dateLabel}</span>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 4 Core Dimension Breakdowns: Strategy, Physical/Paper, Desk, Company */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <DimensionChartCard
          title="Strategy Breakdown"
          icon={<Target className="w-4 h-4 text-[#007A76]" />}
          tooltip="P&L contribution grouped by Strategy column. Click any bar to cross-filter the entire deep dive page."
          buckets={strategyBuckets}
          activeValue={strategyFilter}
          onToggleFilter={(v) => setStrategyFilter((prev) => (prev === v ? 'ALL' : v))}
          currency={currency}
          emptyHint={`No Strategy values recorded for ${entity} in the active dataset. Upload an Excel workbook with a "Strategy" column to populate this breakdown.`}
        />

        <DimensionChartCard
          title="Physical / Paper Breakdown"
          icon={<Scale className="w-4 h-4 text-[#007A76]" />}
          tooltip="Compares Physical vs Paper exposure and P&L. Click any bar to cross-filter."
          buckets={physPaperBuckets}
          activeValue={physPaperFilter}
          onToggleFilter={(v) => setPhysPaperFilter((prev) => (prev === v ? 'ALL' : v))}
          currency={currency}
          emptyHint={`No Physical / Paper values recorded for ${entity} in the active dataset. Upload an Excel workbook with a "Physical / Paper" column to populate this breakdown.`}
          headerExtra={
            physPaperBuckets.length > 0 ? (
              <div className="mt-3 space-y-1">
                <div className="h-2.5 w-full rounded-full overflow-hidden bg-slate-100 flex">
                  {physPaperBuckets.slice(0, 4).map((b, i) => {
                    const colors = ['bg-[#00A19C]', 'bg-slate-800', 'bg-sky-600', 'bg-amber-500'];
                    return (
                      <div
                        key={b.label}
                        className={`h-full ${colors[i % colors.length]} transition-all duration-300`}
                        style={{ width: `${b.shareAbsPct}%` }}
                        title={`${b.label}: ${b.shareAbsPct.toFixed(1)}%`}
                      />
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-slate-500 tabular-nums">
                  {physPaperBuckets.slice(0, 4).map((b, i) => {
                    const dots = ['bg-[#00A19C]', 'bg-slate-800', 'bg-sky-600', 'bg-amber-500'];
                    return (
                      <span key={b.label} className="inline-flex items-center gap-1">
                        <span className={`w-2 h-2 rounded-xs ${dots[i % dots.length]}`} />
                        {b.label} ({b.shareAbsPct.toFixed(1)}%)
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : null
          }
        />

        <DimensionChartCard
          title="Desk Breakdown"
          icon={<Briefcase className="w-4 h-4 text-[#007A76]" />}
          tooltip="P&L contribution grouped by trading Desk. Click any bar to cross-filter."
          buckets={deskBuckets}
          activeValue={deskFilter}
          onToggleFilter={(v) => setDeskFilter((prev) => (prev === v ? 'ALL' : v))}
          currency={currency}
          emptyHint={`No Desk values recorded for ${entity} in the active dataset. Upload an Excel workbook with a "Desk" column to populate this breakdown.`}
        />

        <DimensionChartCard
          title="Company Breakdown"
          icon={<Building2 className="w-4 h-4 text-[#007A76]" />}
          tooltip="P&L contribution grouped by legal/operating Company. Click any bar to cross-filter."
          buckets={companyBuckets}
          activeValue={companyFilter}
          onToggleFilter={(v) => setCompanyFilter((prev) => (prev === v ? 'ALL' : v))}
          currency={currency}
          emptyHint={`No Company values recorded for ${entity} in the active dataset. Upload an Excel workbook with a "Company" column to populate this breakdown.`}
        />
      </div>

      {/* Detailed Ledger for Selected Entity + Active Filters */}
      <EntityLedgerTable
        records={filteredRecords}
        selectedEntity={entity}
        statusFilter={statusFilter}
        currency={currency}
        fxRates={fxRates}
        historicalFxRows={historicalFxRows}
      />
    </div>
  );
};
