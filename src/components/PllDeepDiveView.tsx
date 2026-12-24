import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search,
  Upload,
  Download,
  RotateCcw,
  X,
  AlertTriangle,
  ChevronRight,
} from 'lucide-react';
import {
  PLL_NET_INDICES,
  PLL_PAPER_INDICES,
  PLL_PHYSICAL_INDICES,
  PllColumnGroup,
  PllNetIndex,
  PllPaperIndex,
  PllPhysicalIndex,
  PllStrategyRecord,
  StatusFilter,
} from '../types/pnl';
import { formatCurrency } from '../utils/pnlCalculations';
import { downloadPllMasterTemplate } from '../utils/pllParser';
import { InfoTip } from './InfoTip';

interface PllDeepDiveViewProps {
  records: PllStrategyRecord[];
  isSamplePll: boolean;
  pllFileName: string | null;
  pllSheetName: string;
  pllParseError: string | null;
  onUploadMasterWorkbook: (file: File) => void;
  onPllSheetNameChange: (name: string) => void;
  onResetSamplePll: () => void;
}

type ExposureViewMode = 'net' | 'physical' | 'paper' | 'compare';
type RiskFilterMode = 'ALL' | 'OPEN' | 'ALERT';

function formatVolume(val: number): string {
  if (Math.abs(val) >= 1_000_000) {
    return `${(val / 1_000_000).toFixed(2)}M`;
  }
  if (Math.abs(val) >= 1_000) {
    return `${(val / 1_000).toFixed(1)}K`;
  }
  return val.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function isFlaggedOverhedge(record: PllStrategyRecord): boolean {
  const n = record.overhedgeNormal.toLowerCase();
  const p = record.overhedgeProxy.toLowerCase();
  return (
    n.includes('over') ||
    n.includes('yes') ||
    n.includes('breach') ||
    p.includes('over') ||
    p.includes('yes') ||
    p.includes('breach')
  );
}

export const PllDeepDiveView: React.FC<PllDeepDiveViewProps> = ({
  records,
  isSamplePll,
  pllFileName,
  pllSheetName,
  pllParseError,
  onUploadMasterWorkbook,
  onPllSheetNameChange,
  onResetSamplePll,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [portfolioFilter, setPortfolioFilter] = useState<string>('ALL');
  const [bucketFilter, setBucketFilter] = useState<StatusFilter>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [buyerFilter, setBuyerFilter] = useState<string>('ALL');
  const [indexFilter, setIndexFilter] = useState<string>('ALL');
  const [riskFilter, setRiskFilter] = useState<RiskFilterMode>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [exposureMode, setExposureMode] = useState<ExposureViewMode>('net');
  const [columnGroup, setColumnGroup] = useState<PllColumnGroup>('summary');
  const [selectedStrategy, setSelectedStrategy] =
    useState<PllStrategyRecord | null>(null);
  const [sheetDraft, setSheetDraft] = useState(pllSheetName);

  React.useEffect(() => {
    setSheetDraft(pllSheetName);
  }, [pllSheetName]);

  const filterOptions = useMemo(() => {
    const portfolios = Array.from(new Set(records.map((r) => r.portfolio))).sort();
    const months = Array.from(
      new Set(records.map((r) => r.deliveryMonth).filter(Boolean))
    );
    const buyers = Array.from(
      new Set(records.map((r) => r.buyer).filter(Boolean))
    ).sort();
    return { portfolios, months, buyers };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (portfolioFilter !== 'ALL' && r.portfolio !== portfolioFilter) return false;
      if (bucketFilter !== 'ALL' && r.pnlBucket !== bucketFilter) return false;
      if (monthFilter !== 'ALL' && r.deliveryMonth !== monthFilter) return false;
      if (buyerFilter !== 'ALL' && r.buyer !== buyerFilter) return false;

      if (indexFilter !== 'ALL') {
        const phys =
          r.physicalExposure[indexFilter as PllPhysicalIndex] ?? 0;
        const pap = r.paperExposure[indexFilter as PllPaperIndex] ?? 0;
        const net = r.netExposure[indexFilter as PllNetIndex] ?? 0;
        if (Math.abs(phys) < 0.01 && Math.abs(pap) < 0.01 && Math.abs(net) < 0.01) {
          return false;
        }
      }

      if (riskFilter === 'OPEN' && !r.openPosition) return false;
      if (
        riskFilter === 'ALERT' &&
        !isFlaggedOverhedge(r) &&
        !(r.timeToClose !== null && r.timeToClose <= 40)
      ) {
        return false;
      }

      if (q) {
        const match =
          r.strategyName.toLowerCase().includes(q) ||
          r.portfolio.toLowerCase().includes(q) ||
          r.buyer.toLowerCase().includes(q) ||
          r.source.toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });
  }, [
    records,
    portfolioFilter,
    bucketFilter,
    monthFilter,
    buyerFilter,
    indexFilter,
    riskFilter,
    searchQuery,
  ]);

  // KPI Aggregates
  const kpis = useMemo(() => {
    let totalPnl = 0;
    let physicalPnl = 0;
    let hedgingPnl = 0;
    let realizedPnl = 0;
    let unrealizedPnl = 0;
    let realizedCount = 0;
    let unrealizedCount = 0;
    let totalRevenue = 0;
    let totalPurchase = 0;
    let totalVolume = 0;
    let openCount = 0;
    let overhedgeCount = 0;
    let minClose: number | null = null;

    for (const r of filteredRecords) {
      totalPnl += r.finalTotalPnl;
      physicalPnl += r.finalPhysicalPnl;
      hedgingPnl += r.totalHedgingPnl;
      totalRevenue += r.finalSalesRevenue;
      totalPurchase += r.finalPurchaseCost;
      totalVolume += r.deliveredVolume;

      if (r.pnlBucket === 'Realized') {
        realizedPnl += r.finalTotalPnl;
        realizedCount++;
      } else {
        unrealizedPnl += r.finalTotalPnl;
        unrealizedCount++;
      }

      if (r.openPosition) openCount++;
      if (isFlaggedOverhedge(r)) overhedgeCount++;
      if (r.timeToClose !== null) {
        minClose = minClose === null ? r.timeToClose : Math.min(minClose, r.timeToClose);
      }
    }

    return {
      totalPnl,
      physicalPnl,
      hedgingPnl,
      realizedPnl,
      unrealizedPnl,
      realizedCount,
      unrealizedCount,
      totalRevenue,
      totalPurchase,
      totalVolume,
      openCount,
      overhedgeCount,
      minClose,
    };
  }, [filteredRecords]);

  // Portfolio Breakdown (computed from bucket/month/buyer filters, ignoring portfolioFilter so user can compare & switch)
  const portfolioBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        portfolio: string;
        count: number;
        realized: number;
        unrealized: number;
        physical: number;
        hedging: number;
        total: number;
        volume: number;
        openCount: number;
      }
    >();

    for (const r of records) {
      if (bucketFilter !== 'ALL' && r.pnlBucket !== bucketFilter) continue;
      if (monthFilter !== 'ALL' && r.deliveryMonth !== monthFilter) continue;
      if (buyerFilter !== 'ALL' && r.buyer !== buyerFilter) continue;

      const entry = map.get(r.portfolio) ?? {
        portfolio: r.portfolio,
        count: 0,
        realized: 0,
        unrealized: 0,
        physical: 0,
        hedging: 0,
        total: 0,
        volume: 0,
        openCount: 0,
      };
      entry.count++;
      if (r.pnlBucket === 'Realized') entry.realized += r.finalTotalPnl;
      else entry.unrealized += r.finalTotalPnl;
      entry.physical += r.finalPhysicalPnl;
      entry.hedging += r.totalHedgingPnl;
      entry.total += r.finalTotalPnl;
      entry.volume += r.deliveredVolume;
      if (r.openPosition) entry.openCount++;
      map.set(r.portfolio, entry);
    }

    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [records, bucketFilter, monthFilter, buyerFilter]);

  // Index Exposure Breakdown (Physical vs Paper vs Net across all 10 physical indices)
  const indexBreakdown = useMemo(() => {
    return PLL_PHYSICAL_INDICES.map((idxName) => {
      let physical = 0;
      let paper = 0;
      let net = 0;

      for (const r of filteredRecords) {
        physical += r.physicalExposure[idxName] ?? 0;
        if ((PLL_PAPER_INDICES as readonly string[]).includes(idxName)) {
          paper += r.paperExposure[idxName as PllPaperIndex] ?? 0;
        }
        if ((PLL_NET_INDICES as readonly string[]).includes(idxName)) {
          net += r.netExposure[idxName as PllNetIndex] ?? 0;
        }
      }

      return {
        index: idxName,
        physical,
        paper,
        net,
        hasPaper: (PLL_PAPER_INDICES as readonly string[]).includes(idxName),
      };
    });
  }, [filteredRecords]);

  const maxAbsExposure = useMemo(() => {
    let max = 1;
    for (const row of indexBreakdown) {
      if (exposureMode === 'physical') max = Math.max(max, Math.abs(row.physical));
      else if (exposureMode === 'paper') max = Math.max(max, Math.abs(row.paper));
      else if (exposureMode === 'net') max = Math.max(max, Math.abs(row.net));
      else {
        max = Math.max(
          max,
          Math.abs(row.physical),
          Math.abs(row.paper),
          Math.abs(row.net)
        );
      }
    }
    return max;
  }, [indexBreakdown, exposureMode]);

  // Monthly Realized / Unrealized Timeline
  const monthlyBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { month: string; realized: number; unrealized: number; total: number; count: number }
    >();
    for (const r of filteredRecords) {
      const m = r.deliveryMonth || 'Unscheduled';
      const item = map.get(m) ?? {
        month: m,
        realized: 0,
        unrealized: 0,
        total: 0,
        count: 0,
      };
      if (r.pnlBucket === 'Realized') item.realized += r.finalTotalPnl;
      else item.unrealized += r.finalTotalPnl;
      item.total += r.finalTotalPnl;
      item.count++;
      map.set(m, item);
    }
    return Array.from(map.values());
  }, [filteredRecords]);

  const maxMonthlyAbs = useMemo(() => {
    return Math.max(
      1,
      ...monthlyBreakdown.map((m) => Math.max(Math.abs(m.realized), Math.abs(m.unrealized), Math.abs(m.total)))
    );
  }, [monthlyBreakdown]);

  const activeFiltersCount =
    (portfolioFilter !== 'ALL' ? 1 : 0) +
    (bucketFilter !== 'ALL' ? 1 : 0) +
    (monthFilter !== 'ALL' ? 1 : 0) +
    (buyerFilter !== 'ALL' ? 1 : 0) +
    (indexFilter !== 'ALL' ? 1 : 0) +
    (riskFilter !== 'ALL' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const clearAllFilters = () => {
    setPortfolioFilter('ALL');
    setBucketFilter('ALL');
    setMonthFilter('ALL');
    setBuyerFilter('ALL');
    setIndexFilter('ALL');
    setRiskFilter('ALL');
    setSearchQuery('');
  };

  return (
    <div className="space-y-5">
      {/* Top Filter & Import Bar */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Portfolio Selector */}
            <select
              value={portfolioFilter}
              onChange={(e) => setPortfolioFilter(e.target.value)}
              aria-label="Filter by Portfolio"
              className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:border-[#00A19C] cursor-pointer"
            >
              <option value="ALL">All Portfolios ({filterOptions.portfolios.length})</option>
              {filterOptions.portfolios.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            {/* Realized / Unrealized Segmented Filter */}
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/70">
              {(['ALL', 'Realized', 'Unrealized'] as StatusFilter[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setBucketFilter(opt)}
                  className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    bucketFilter === opt
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {opt === 'ALL' ? 'All Buckets' : opt}
                </button>
              ))}
            </div>

            {/* Delivery Month */}
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              aria-label="Filter by Delivery Month"
              className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:border-[#00A19C] cursor-pointer"
            >
              <option value="ALL">All Months</option>
              {filterOptions.months.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            {/* Buyer */}
            <select
              value={buyerFilter}
              onChange={(e) => setBuyerFilter(e.target.value)}
              aria-label="Filter by Buyer"
              className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:border-[#00A19C] cursor-pointer"
            >
              <option value="ALL">All Buyers</option>
              {filterOptions.buyers.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            {/* Risk Filter */}
            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value as RiskFilterMode)}
              aria-label="Filter by Risk Status"
              className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:border-[#00A19C] cursor-pointer"
            >
              <option value="ALL">All Risk</option>
              <option value="OPEN">Open Positions</option>
              <option value="ALERT">Overhedge / ≤40d</option>
            </select>

            {indexFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setIndexFilter('ALL')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#E6F6F5] text-[#007A76] rounded-xl cursor-pointer"
              >
                Index: {indexFilter}
                <X className="w-3 h-3" />
              </button>
            )}

            {activeFiltersCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset ({activeFiltersCount})
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xlsm,.csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadMasterWorkbook(file);
                e.target.value = '';
              }}
            />

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={sheetDraft}
                onChange={(e) => setSheetDraft(e.target.value)}
                onBlur={() => {
                  if (sheetDraft.trim() && sheetDraft.trim() !== pllSheetName) {
                    onPllSheetNameChange(sheetDraft.trim());
                  }
                }}
                aria-label="PLL Master Sheet Tab Name"
                className="w-44 px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
              />
              <InfoTip
                align="right"
                text="Target worksheet name (Row 2 headers, Row 3+ data across 58 columns A–BF)."
              />
            </div>

            <button
              type="button"
              onClick={() => downloadPllMasterTemplate(records, pllSheetName)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#007A76] bg-[#E6F6F5] hover:bg-[#d2efed] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Template
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Master Sheet
            </button>

            {!isSamplePll && (
              <button
                type="button"
                onClick={onResetSamplePll}
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg cursor-pointer"
                title="Restore sample PLL data"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {pllParseError && (
          <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{pllParseError}</span>
          </div>
        )}

        {!pllParseError && !isSamplePll && pllFileName && (
          <div className="text-xs text-[#007A76] font-medium">
            Loaded {records.length} strategies from {pllFileName} ({pllSheetName})
          </div>
        )}
      </section>

      {/* 4 KPI Summary Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-700">Total PLL P&amp;L</span>
            <span className="tabular-nums">{filteredRecords.length} strategies</span>
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {formatCurrency(kpis.totalPnl)}
          </p>
          <div className="mt-2 flex items-center justify-between text-xs tabular-nums text-slate-500">
            <span>Physical: {formatCurrency(kpis.physicalPnl, true)}</span>
            <span>Hedging: {formatSignedCurrencyOrZero(kpis.hedgingPnl)}</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-700">Realized / Unrealized</span>
            <span className="tabular-nums">
              {kpis.realizedCount}R · {kpis.unrealizedCount}U
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3 tabular-nums">
            <div>
              <span className="text-[11px] text-slate-500 block">Realized</span>
              <span className="text-base font-bold text-[#007A76]">
                {formatCurrency(kpis.realizedPnl, true)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Unrealized</span>
              <span className="text-base font-bold text-slate-800">
                {formatCurrency(kpis.unrealizedPnl, true)}
              </span>
            </div>
          </div>
          <div className="mt-3 h-2 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#00A19C] transition-all duration-300"
              style={{
                width: `${
                  Math.abs(kpis.realizedPnl) + Math.abs(kpis.unrealizedPnl) > 0
                    ? (Math.abs(kpis.realizedPnl) /
                        (Math.abs(kpis.realizedPnl) + Math.abs(kpis.unrealizedPnl))) *
                      100
                    : 0
                }%`,
              }}
            />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-700">Revenue &amp; Volume</span>
            <span className="tabular-nums">{formatVolume(kpis.totalVolume)} MMBtu</span>
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {formatCurrency(kpis.totalRevenue, true)}
          </p>
          <div className="mt-2 flex items-center justify-between text-xs tabular-nums text-slate-500">
            <span>Purchase: {formatCurrency(kpis.totalPurchase, true)}</span>
            <span>
              Margin:{' '}
              {kpis.totalRevenue > 0
                ? `${((kpis.physicalPnl / kpis.totalRevenue) * 100).toFixed(1)}%`
                : '—'}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-700">Risk &amp; Open Legs</span>
              <InfoTip
                align="right"
                text="Tracks open position legs, overhedge flags, and nearest Time to Close (40-day threshold)."
              />
            </div>
            <span
              className={`font-semibold ${
                kpis.overhedgeCount > 0 ? 'text-red-600' : 'text-[#007A76]'
              }`}
            >
              {kpis.overhedgeCount > 0 ? `${kpis.overhedgeCount} Overhedged` : 'Nominal'}
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {kpis.openCount} Open
          </p>
          <div className="mt-2 flex items-center justify-between text-xs tabular-nums text-slate-500">
            <span>
              Nearest Close:{' '}
              <strong
                className={
                  kpis.minClose !== null && kpis.minClose <= 40
                    ? 'text-amber-600'
                    : 'text-slate-700'
                }
              >
                {kpis.minClose !== null ? `${kpis.minClose.toFixed(0)}d` : '—'}
              </strong>
            </span>
            <span>Window: 40d</span>
          </div>
        </div>
      </section>

      {/* Row 2: By Portfolio + By Index Exposure Matrix */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        {/* Left: By Portfolio */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-800">By Portfolio</h2>
              <InfoTip text="Click a portfolio row to filter all charts, index exposures, and strategies." />
            </div>
            {portfolioFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setPortfolioFilter('ALL')}
                className="text-xs font-semibold text-[#007A76] hover:underline cursor-pointer"
              >
                All
              </button>
            )}
          </div>

          <div className="space-y-2.5 flex-1">
            {portfolioBreakdown.map((item) => {
              const isSelected = portfolioFilter === item.portfolio;
              const maxPortPnl = Math.max(
                1,
                ...portfolioBreakdown.map((p) => Math.abs(p.total))
              );
              const barPct = (Math.abs(item.total) / maxPortPnl) * 100;

              return (
                <button
                  key={item.portfolio}
                  type="button"
                  onClick={() =>
                    setPortfolioFilter(isSelected ? 'ALL' : item.portfolio)
                  }
                  className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-slate-900 text-white border-[#00A19C]'
                      : 'bg-slate-50/70 hover:bg-slate-50 text-slate-900 border-slate-200/80 hover:border-[#00A19C]/60'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold flex items-center gap-1.5">
                      {item.portfolio}
                      <span
                        className={`font-normal ${
                          isSelected ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        · {item.count}
                      </span>
                    </span>
                    <span className="font-bold tabular-nums">
                      {formatCurrency(item.total, true)}
                    </span>
                  </div>

                  <div
                    className={`mt-2 h-1.5 w-full rounded-full overflow-hidden ${
                      isSelected ? 'bg-slate-800' : 'bg-slate-200/80'
                    }`}
                  >
                    <div
                      className={`h-full ${
                        isSelected ? 'bg-[#2EC4B6]' : 'bg-[#00A19C]'
                      }`}
                      style={{ width: `${Math.min(100, barPct)}%` }}
                    />
                  </div>

                  <div
                    className={`mt-1.5 flex items-center justify-between text-[11px] tabular-nums ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    <span>R: {formatCurrency(item.realized, true)}</span>
                    <span>U: {formatCurrency(item.unrealized, true)}</span>
                    <span>{item.openCount} open</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: By Index Exposure (Physical vs Paper vs Net) */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-800">
                By Index Exposure
              </h2>
              <InfoTip text="Net Long (+) in Emerald, Net Short (-) in Red. Click any index to filter the strategy table below." />
            </div>

            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/70">
              {(
                [
                  { id: 'net', label: 'Net' },
                  { id: 'physical', label: 'Physical' },
                  { id: 'paper', label: 'Paper' },
                  { id: 'compare', label: 'All 3' },
                ] as Array<{ id: ExposureViewMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setExposureMode(m.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    exposureMode === m.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {indexBreakdown.map((row) => {
              const isSelected = indexFilter === row.index;
              const primaryVal =
                exposureMode === 'physical'
                  ? row.physical
                  : exposureMode === 'paper'
                    ? row.paper
                    : row.net;

              const barPct = (Math.abs(primaryVal) / maxAbsExposure) * 100;
              const isPositive = primaryVal >= 0;

              return (
                <button
                  key={row.index}
                  type="button"
                  onClick={() =>
                    setIndexFilter(isSelected ? 'ALL' : row.index)
                  }
                  className={`w-full text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#E6F6F5]/70 border-[#00A19C]'
                      : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200'
                  }`}
                >
                  {exposureMode === 'compare' ? (
                    <div className="grid grid-cols-12 items-center gap-2 text-xs tabular-nums">
                      <span className="col-span-3 font-semibold text-slate-800 truncate">
                        {row.index}
                      </span>
                      <span
                        className={`col-span-3 text-right ${
                          row.physical < 0
                            ? 'text-red-600'
                            : row.physical > 0
                              ? 'text-[#007A76]'
                              : 'text-slate-400'
                        }`}
                      >
                        {row.physical === 0 ? '—' : formatVolume(row.physical)}
                      </span>
                      <span
                        className={`col-span-3 text-right ${
                          row.paper < 0
                            ? 'text-red-600'
                            : row.paper > 0
                              ? 'text-[#007A76]'
                              : 'text-slate-400'
                        }`}
                      >
                        {!row.hasPaper || row.paper === 0
                          ? '—'
                          : formatVolume(row.paper)}
                      </span>
                      <span
                        className={`col-span-3 text-right font-bold ${
                          row.net < 0
                            ? 'text-red-600'
                            : row.net > 0
                              ? 'text-[#007A76]'
                              : 'text-slate-400'
                        }`}
                      >
                        {!row.hasPaper || row.net === 0
                          ? '—'
                          : formatVolume(row.net)}
                      </span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-12 items-center gap-3 text-xs tabular-nums">
                      <span className="col-span-3 font-semibold text-slate-800 truncate">
                        {row.index}
                      </span>
                      <div className="col-span-6 h-2 bg-slate-100 rounded-full overflow-hidden">
                        {primaryVal !== 0 && (
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isPositive ? 'bg-[#00A19C]' : 'bg-red-500'
                            }`}
                            style={{ width: `${Math.min(100, barPct)}%` }}
                          />
                        )}
                      </div>
                      <span
                        className={`col-span-3 text-right font-semibold ${
                          primaryVal < 0
                            ? 'text-red-600'
                            : primaryVal > 0
                              ? 'text-[#007A76]'
                              : 'text-slate-400'
                        }`}
                      >
                        {primaryVal === 0 ? '0' : formatVolume(primaryVal)}
                      </span>
                    </div>
                  )}
                </button>
              );
            })}

            {exposureMode === 'compare' && (
              <div className="grid grid-cols-12 gap-2 px-3 pt-1 text-[11px] font-semibold text-slate-400">
                <span className="col-span-3">Index</span>
                <span className="col-span-3 text-right">Physical</span>
                <span className="col-span-3 text-right">Paper</span>
                <span className="col-span-3 text-right">Net</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Row 3: Delivery Month Realized vs Unrealized Breakdown */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-800">
              Delivery Month P&amp;L Profile
            </h2>
            <InfoTip text="Total P&L split by Realized and Unrealized buckets across Delivery Months." />
          </div>
          <div className="flex items-center gap-4 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#00A19C] inline-block" />
              Realized
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-800 inline-block" />
              Unrealized
            </span>
          </div>
        </div>

        {monthlyBreakdown.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            No monthly data for current filters.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
            {monthlyBreakdown.map((m) => {
              const rHeight = (Math.abs(m.realized) / maxMonthlyAbs) * 84;
              const uHeight = (Math.abs(m.unrealized) / maxMonthlyAbs) * 84;
              const isActiveMonth = monthFilter === m.month;

              return (
                <button
                  key={m.month}
                  type="button"
                  onClick={() =>
                    setMonthFilter(isActiveMonth ? 'ALL' : m.month)
                  }
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    isActiveMonth
                      ? 'border-[#00A19C] bg-[#E6F6F5]/40'
                      : 'border-slate-200/80 hover:border-[#00A19C]/60 bg-slate-50/50'
                  }`}
                >
                  <div className="h-24 flex items-end justify-center gap-1.5 pb-2 border-b border-slate-200/70">
                    <div
                      className="w-4 rounded-t-sm bg-[#00A19C] transition-all duration-300"
                      style={{ height: `${Math.max(m.realized !== 0 ? 6 : 0, rHeight)}px` }}
                      title={`Realized: ${formatCurrency(m.realized)}`}
                    />
                    <div
                      className="w-4 rounded-t-sm bg-slate-800 transition-all duration-300"
                      style={{ height: `${Math.max(m.unrealized !== 0 ? 6 : 0, uHeight)}px` }}
                      title={`Unrealized: ${formatCurrency(m.unrealized)}`}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800">{m.month}</span>
                    <span className="text-[11px] text-slate-400">{m.count}</span>
                  </div>
                  <p className="mt-0.5 text-xs font-semibold tabular-nums text-slate-700">
                    {formatCurrency(m.total, true)}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Row 4: Master Strategy Table with 6 Column Group Tabs */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              PLL Strategies ({filteredRecords.length})
            </h2>
            <div className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/70">
              {(
                [
                  { id: 'summary', label: 'Summary' },
                  { id: 'strategy', label: 'Strategy (A–M)' },
                  { id: 'financial', label: 'Financial (N–AB)' },
                  { id: 'physical', label: 'Physical (AC–AL)' },
                  { id: 'paper', label: 'Paper (AM–AT)' },
                  { id: 'net', label: 'Net (AU–BB)' },
                  { id: 'risk', label: 'Risk (BC–BF)' },
                ] as Array<{ id: PllColumnGroup; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setColumnGroup(tab.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    columnGroup === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full xl:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search strategy or buyer..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-[420px]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 z-10">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap">Strategy Name</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Portfolio</th>

                {columnGroup === 'summary' && (
                  <>
                    <th className="py-2.5 px-3 whitespace-nowrap">Bucket</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Buyer</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Deliv.</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Volume</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Physical P&amp;L</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Hedging P&amp;L</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Total P&amp;L</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Open Leg</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Close (d)</th>
                  </>
                )}

                {columnGroup === 'strategy' && (
                  <>
                    <th className="py-2.5 px-3 whitespace-nowrap">No.</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Bucket</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Source</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Buyer</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">INCOTERMS</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Load</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Deliv.</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Loaded Vol</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Deliv. Vol</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Opt.</th>
                  </>
                )}

                {columnGroup === 'financial' && (
                  <>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Purchase Cost</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Sales Revenue</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Total Cost</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Physical P&amp;L</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Hedge Realized</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Hedge Unrealized</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Total Hedge</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Final Total P&amp;L</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Phys P&amp;L (Opt)</th>
                  </>
                )}

                {columnGroup === 'physical' &&
                  PLL_PHYSICAL_INDICES.map((idx) => (
                    <th key={idx} className="py-2.5 px-3 text-right whitespace-nowrap">
                      {idx}
                    </th>
                  ))}

                {columnGroup === 'paper' &&
                  PLL_PAPER_INDICES.map((idx) => (
                    <th key={idx} className="py-2.5 px-3 text-right whitespace-nowrap">
                      {idx}
                    </th>
                  ))}

                {columnGroup === 'net' &&
                  PLL_NET_INDICES.map((idx) => (
                    <th key={idx} className="py-2.5 px-3 text-right whitespace-nowrap">
                      {idx}
                    </th>
                  ))}

                {columnGroup === 'risk' && (
                  <>
                    <th className="py-2.5 px-3 whitespace-nowrap">Bucket</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Overhedge (Normal)</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Overhedge (Proxy)</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Open Position</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Time to Close (40d)</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Total P&amp;L</th>
                  </>
                )}

                <th className="py-2.5 px-3 text-right whitespace-nowrap" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs tabular-nums">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={14} className="py-10 text-center text-slate-500">
                    No strategies match the current filters.
                  </td>
                </tr>
              ) : (
                filteredRecords.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedStrategy(r)}
                    className="hover:bg-[#E6F6F5]/30 transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {r.strategyName}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      {r.portfolio}
                    </td>

                    {columnGroup === 'summary' && (
                      <>
                        <td
                          className={`py-2.5 px-3 whitespace-nowrap font-medium ${
                            r.pnlBucket === 'Realized'
                              ? 'text-[#007A76]'
                              : 'text-slate-600'
                          }`}
                        >
                          {r.pnlBucket}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {r.buyer || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {r.deliveryMonth || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 whitespace-nowrap">
                          {formatVolume(r.deliveredVolume)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-800 whitespace-nowrap">
                          {formatCurrency(r.finalPhysicalPnl)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right whitespace-nowrap ${
                            r.totalHedgingPnl < 0
                              ? 'text-red-600'
                              : r.totalHedgingPnl > 0
                                ? 'text-[#007A76]'
                                : 'text-slate-400'
                          }`}
                        >
                          {r.totalHedgingPnl === 0
                            ? '—'
                            : formatCurrency(r.totalHedgingPnl)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900 whitespace-nowrap">
                          {formatCurrency(r.finalTotalPnl)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {r.openPosition || '—'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right whitespace-nowrap font-medium ${
                            r.timeToClose !== null && r.timeToClose <= 40
                              ? 'text-amber-600'
                              : 'text-slate-600'
                          }`}
                        >
                          {r.timeToClose !== null ? r.timeToClose.toFixed(0) : '—'}
                        </td>
                      </>
                    )}

                    {columnGroup === 'strategy' && (
                      <>
                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                          {r.no}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {r.pnlBucket}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {r.source || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {r.buyer || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {r.incoterms || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {r.loadingMonth || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {r.deliveryMonth || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 whitespace-nowrap">
                          {r.loadedVolume.toLocaleString('en-US')}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 whitespace-nowrap">
                          {r.deliveredVolume.toLocaleString('en-US')}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {r.optimized}
                        </td>
                      </>
                    )}

                    {columnGroup === 'financial' && (
                      <>
                        <td className="py-2.5 px-3 text-right text-slate-700 whitespace-nowrap">
                          {formatCurrency(r.finalPurchaseCost)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 whitespace-nowrap">
                          {formatCurrency(r.finalSalesRevenue)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-600 whitespace-nowrap">
                          {r.finalTotalCost === 0 ? '—' : formatCurrency(r.finalTotalCost)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium text-slate-800 whitespace-nowrap">
                          {formatCurrency(r.finalPhysicalPnl)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 whitespace-nowrap">
                          {r.hedgingPnlRealized === 0
                            ? '—'
                            : formatCurrency(r.hedgingPnlRealized)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 whitespace-nowrap">
                          {r.hedgingPnlUnrealized === 0
                            ? '—'
                            : formatCurrency(r.hedgingPnlUnrealized)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 whitespace-nowrap">
                          {r.totalHedgingPnl === 0
                            ? '—'
                            : formatCurrency(r.totalHedgingPnl)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900 whitespace-nowrap">
                          {formatCurrency(r.finalTotalPnl)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-600 whitespace-nowrap">
                          {r.physicalPnlOpt === 0 ? '—' : formatCurrency(r.physicalPnlOpt)}
                        </td>
                      </>
                    )}

                    {columnGroup === 'physical' &&
                      PLL_PHYSICAL_INDICES.map((idx) => {
                        const val = r.physicalExposure[idx] ?? 0;
                        return (
                          <td
                            key={idx}
                            className={`py-2.5 px-3 text-right whitespace-nowrap ${
                              val < 0
                                ? 'text-red-600'
                                : val > 0
                                  ? 'text-[#007A76] font-medium'
                                  : 'text-slate-300'
                            }`}
                          >
                            {val === 0 ? '—' : formatCurrency(val)}
                          </td>
                        );
                      })}

                    {columnGroup === 'paper' &&
                      PLL_PAPER_INDICES.map((idx) => {
                        const val = r.paperExposure[idx] ?? 0;
                        return (
                          <td
                            key={idx}
                            className={`py-2.5 px-3 text-right whitespace-nowrap ${
                              val < 0
                                ? 'text-red-600'
                                : val > 0
                                  ? 'text-[#007A76] font-medium'
                                  : 'text-slate-300'
                            }`}
                          >
                            {val === 0 ? '—' : formatCurrency(val)}
                          </td>
                        );
                      })}

                    {columnGroup === 'net' &&
                      PLL_NET_INDICES.map((idx) => {
                        const val = r.netExposure[idx] ?? 0;
                        return (
                          <td
                            key={idx}
                            className={`py-2.5 px-3 text-right whitespace-nowrap ${
                              val < 0
                                ? 'text-red-600 font-medium'
                                : val > 0
                                  ? 'text-[#007A76] font-medium'
                                  : 'text-slate-300'
                            }`}
                          >
                            {val === 0 ? '—' : formatCurrency(val)}
                          </td>
                        );
                      })}

                    {columnGroup === 'risk' && (
                      <>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {r.pnlBucket}
                        </td>
                        <td
                          className={`py-2.5 px-3 whitespace-nowrap ${
                            r.overhedgeNormal.toLowerCase().includes('over')
                              ? 'text-red-600 font-semibold'
                              : 'text-slate-600'
                          }`}
                        >
                          {r.overhedgeNormal || '—'}
                        </td>
                        <td
                          className={`py-2.5 px-3 whitespace-nowrap ${
                            r.overhedgeProxy.toLowerCase().includes('over')
                              ? 'text-red-600 font-semibold'
                              : 'text-slate-600'
                          }`}
                        >
                          {r.overhedgeProxy || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-800 whitespace-nowrap">
                          {r.openPosition || '—'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right whitespace-nowrap font-medium ${
                            r.timeToClose !== null && r.timeToClose <= 40
                              ? 'text-amber-600'
                              : 'text-slate-600'
                          }`}
                        >
                          {r.timeToClose !== null ? r.timeToClose.toFixed(0) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900 whitespace-nowrap">
                          {formatCurrency(r.finalTotalPnl)}
                        </td>
                      </>
                    )}

                    <td className="py-2.5 px-3 text-right whitespace-nowrap text-slate-400">
                      <ChevronRight className="w-4 h-4 inline" />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Strategy Detail Modal (All 6 Column Groups) */}
      <AnimatePresence>
        {selectedStrategy && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.16 }}
              className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden"
            >
              <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {selectedStrategy.strategyName}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedStrategy.portfolio} · {selectedStrategy.pnlBucket} ·{' '}
                    {selectedStrategy.buyer || '—'} · {selectedStrategy.incoterms} ·{' '}
                    {selectedStrategy.deliveryMonth}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedStrategy(null)}
                  className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer min-w-[40px] min-h-[40px] inline-flex items-center justify-center"
                  aria-label="Close strategy detail"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 sm:p-6 overflow-y-auto space-y-4 sm:space-y-5 text-xs tabular-nums custom-scrollbar">
                {/* Group 1 & 2: Cargo & Financial */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                    <h4 className="font-bold text-slate-800 pb-2 border-b border-slate-100">
                      Strategy &amp; Cargo (A–M)
                    </h4>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Source File</span>
                      <span className="font-medium text-slate-800 truncate max-w-[220px]">
                        {selectedStrategy.sourceFile || '—'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Source / Buyer</span>
                      <span className="font-medium text-slate-800">
                        {selectedStrategy.source} → {selectedStrategy.buyer}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Loading / Delivery</span>
                      <span className="font-medium text-slate-800">
                        {selectedStrategy.loadingMonth} / {selectedStrategy.deliveryMonth}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Loaded / Delivered Vol</span>
                      <span className="font-medium text-slate-800">
                        {selectedStrategy.loadedVolume.toLocaleString()} /{' '}
                        {selectedStrategy.deliveredVolume.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Optimized</span>
                      <span className="font-medium text-slate-800">
                        {selectedStrategy.optimized}
                      </span>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                    <h4 className="font-bold text-slate-800 pb-2 border-b border-slate-100">
                      Financial &amp; P&amp;L (N–AB)
                    </h4>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Purchase Cost</span>
                      <span className="font-medium text-slate-800">
                        {formatCurrency(selectedStrategy.finalPurchaseCost)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Sales Revenue</span>
                      <span className="font-medium text-slate-800">
                        {formatCurrency(selectedStrategy.finalSalesRevenue)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Final Physical P&amp;L</span>
                      <span className="font-semibold text-slate-900">
                        {formatCurrency(selectedStrategy.finalPhysicalPnl)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Total Hedging P&amp;L</span>
                      <span className="font-medium text-slate-800">
                        {formatCurrency(selectedStrategy.totalHedgingPnl)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-100">
                      <span className="font-bold text-slate-800">Final Total P&amp;L</span>
                      <span className="font-bold text-[#007A76]">
                        {formatCurrency(selectedStrategy.finalTotalPnl)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Group 3, 4, 5: Index Exposures */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-800">
                    Index Exposure Breakdown (AC–BB)
                  </div>
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50/50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 px-4">Index</th>
                        <th className="py-2 px-4 text-right">Physical</th>
                        <th className="py-2 px-4 text-right">Paper</th>
                        <th className="py-2 px-4 text-right">Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {PLL_PHYSICAL_INDICES.map((idx) => {
                        const phys = selectedStrategy.physicalExposure[idx] ?? 0;
                        const hasP = (PLL_PAPER_INDICES as readonly string[]).includes(idx);
                        const pap = hasP
                          ? selectedStrategy.paperExposure[idx as PllPaperIndex] ?? 0
                          : 0;
                        const net = hasP
                          ? selectedStrategy.netExposure[idx as PllNetIndex] ?? 0
                          : 0;
                        if (phys === 0 && pap === 0 && net === 0) return null;
                        return (
                          <tr key={idx}>
                            <td className="py-2 px-4 font-semibold text-slate-800">
                              {idx}
                            </td>
                            <td
                              className={`py-2 px-4 text-right ${
                                phys < 0 ? 'text-red-600' : 'text-[#007A76]'
                              }`}
                            >
                              {formatCurrency(phys)}
                            </td>
                            <td
                              className={`py-2 px-4 text-right ${
                                pap < 0
                                  ? 'text-red-600'
                                  : pap > 0
                                    ? 'text-[#007A76]'
                                    : 'text-slate-400'
                              }`}
                            >
                              {hasP && pap !== 0 ? formatCurrency(pap) : '—'}
                            </td>
                            <td
                              className={`py-2 px-4 text-right font-bold ${
                                net < 0
                                  ? 'text-red-600'
                                  : net > 0
                                    ? 'text-[#007A76]'
                                    : 'text-slate-400'
                              }`}
                            >
                              {hasP ? formatCurrency(net) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Group 6: Risk Analysis */}
                <div className="border border-slate-200 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <span className="text-slate-500 block">Overhedge (Normal)</span>
                    <span className="font-semibold text-slate-900">
                      {selectedStrategy.overhedgeNormal || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Overhedge (Proxy)</span>
                    <span className="font-semibold text-slate-900">
                      {selectedStrategy.overhedgeProxy || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Open Position</span>
                    <span className="font-semibold text-slate-900">
                      {selectedStrategy.openPosition || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Time to Close (40d)</span>
                    <span className="font-semibold text-slate-900">
                      {selectedStrategy.timeToClose !== null
                        ? `${selectedStrategy.timeToClose.toFixed(0)} days`
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

function formatSignedCurrencyOrZero(val: number): string {
  if (val === 0) return '0.00';
  const prefix = val > 0 ? '+' : '';
  return `${prefix}${formatCurrency(val, true)}`;
}
