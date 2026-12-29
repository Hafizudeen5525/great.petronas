import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  X,
  ArrowRight,
  EyeOff,
} from 'lucide-react';
import {
  HistoricalFxRow,
  PnlRecord,
  SpotPriceColumn,
  SpotPriceRow,
} from '../types/pnl';

export interface MissingDataIssue {
  id: string;
  category: string;
  message: string;
  detail?: string;
  target?: { tab: 'import' | 'pnl' | 'market' | 'limits'; subTab?: 'prices' | 'fx' };
}

interface BuildIssuesParams {
  records: PnlRecord[];
  priceColumns: SpotPriceColumn[];
  priceRows: SpotPriceRow[];
  historicalFxRows: HistoricalFxRow[];
  entityLimits: Record<string, number>;
  parseWarnings?: string[];
  scopeEntity?: string | null;
}

export function detectMissingDataIssues({
  records,
  priceColumns,
  priceRows,
  historicalFxRows,
  entityLimits,
  parseWarnings = [],
  scopeEntity = null,
}: BuildIssuesParams): MissingDataIssue[] {
  const issues: MissingDataIssue[] = [];

  const scopedRecords = scopeEntity
    ? records.filter((r) => r.entity === scopeEntity)
    : records;

  // 1. No P&L records
  if (scopedRecords.length === 0) {
    issues.push({
      id: `no-pnl-${scopeEntity ?? 'all'}`,
      category: 'P&L Data',
      message: scopeEntity
        ? `No P&L records found for ${scopeEntity}.`
        : 'No P&L records are currently loaded.',
      detail: 'Import an Excel workbook or add rows in Data Input.',
      target: { tab: 'import' },
    });
    return issues;
  }

  // Latest EOD across full dataset (or scoped entity)
  let latestDateKey = '';
  let latestDateLabel = '';
  for (const r of records) {
    if (r.dateKey > latestDateKey) {
      latestDateKey = r.dateKey;
      latestDateLabel = r.dateLabel;
    }
  }

  const allEntities = Array.from(new Set(records.map((r) => r.entity))).sort();
  const scopedEntities = scopeEntity ? [scopeEntity] : allEntities;

  // 2. Entities missing records on the latest EOD date
  const entitiesOnLatest = new Set(
    records.filter((r) => r.dateKey === latestDateKey).map((r) => r.entity)
  );
  const missingOnLatest = scopedEntities.filter((e) => !entitiesOnLatest.has(e));
  if (missingOnLatest.length > 0) {
    issues.push({
      id: `missing-latest-${latestDateKey}-${missingOnLatest.join(',')}`,
      category: 'Stale Entity EOD',
      message: `${missingOnLatest.join(', ')} missing data for latest EOD (${latestDateLabel}).`,
      detail: 'These entities appear on earlier dates but have no rows on the latest closing date.',
      target: { tab: 'pnl' },
    });
  }

  // 3. Missing entity MDD/EMR limits
  const missingLimits = scopedEntities.filter((e) => {
    const val = entityLimits[e] ?? entityLimits[e.toUpperCase()] ?? 0;
    return !Number.isFinite(val) || val <= 0;
  });
  if (missingLimits.length > 0) {
    issues.push({
      id: `missing-limits-${missingLimits.join(',')}`,
      category: 'Risk Limits',
      message: `No risk limit configured for ${missingLimits.join(', ')}.`,
      detail: 'Speedometer utilization and legroom cannot be accurately measured until a limit is set.',
      target: { tab: 'limits' },
    });
  }

  // 4. Missing movement remarks on the latest EOD date
  const entitiesWithLatestRemark = new Set(
    scopedRecords
      .filter((r) => r.dateKey === latestDateKey && (r.remarks ?? '').trim().length > 0)
      .map((r) => r.entity)
  );
  const missingRemarks = scopedEntities.filter(
    (e) => entitiesOnLatest.has(e) && !entitiesWithLatestRemark.has(e)
  );
  if (missingRemarks.length > 0) {
    issues.push({
      id: `missing-remarks-${latestDateKey}-${missingRemarks.join(',')}`,
      category: 'Remarks',
      message: `Missing remarks on EOD ${latestDateLabel} for ${missingRemarks.join(', ')}.`,
      target: { tab: 'pnl' },
    });
  }

  // 5. Sub-book attribute completeness (Company, Desk, Strategy, Physical / Paper)
  const missingSubFields: string[] = [];
  const totalScoped = scopedRecords.length;
  const checks: Array<{ label: string; count: number }> = [
    {
      label: 'Company',
      count: scopedRecords.filter((r) => !(r.company ?? '').trim()).length,
    },
    {
      label: 'Desk',
      count: scopedRecords.filter((r) => !(r.desk ?? '').trim()).length,
    },
    {
      label: 'Strategy',
      count: scopedRecords.filter((r) => !(r.strategy ?? '').trim()).length,
    },
    {
      label: 'Physical / Paper',
      count: scopedRecords.filter((r) => !(r.physicalPaper ?? '').trim()).length,
    },
  ];

  for (const c of checks) {
    if (c.count === totalScoped) {
      missingSubFields.push(`${c.label} (all ${totalScoped} rows)`);
    } else if (c.count > 0 && scopeEntity) {
      missingSubFields.push(`${c.label} (${c.count}/${totalScoped} rows)`);
    } else if (c.count > 0 && c.count / totalScoped >= 0.25) {
      missingSubFields.push(`${c.label} (${Math.round((c.count / totalScoped) * 100)}% blank)`);
    }
  }

  if (missingSubFields.length > 0) {
    issues.push({
      id: `missing-subbook-${scopeEntity ?? 'all'}-${missingSubFields.length}`,
      category: 'Deep Dive Columns',
      message: `Incomplete columns: ${missingSubFields.join(', ')}.`,
      detail: 'Populate these columns in your Excel workbook to enrich Entity Deep Dive breakdowns.',
      target: { tab: 'pnl' },
    });
  }

  // Global market/FX checks only on main dashboard (not repeated inside each entity deep dive)
  if (!scopeEntity) {
    // 6. Missing Spot Price Data or blank cells on latest price date
    if (priceColumns.length === 0 || priceRows.length === 0) {
      issues.push({
        id: 'missing-spot-prices',
        category: 'Spot Prices',
        message: 'No commodity spot price data is loaded.',
        target: { tab: 'market', subTab: 'prices' },
      });
    } else {
      const sortedPrices = [...priceRows].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
      const latestPriceRow = sortedPrices[sortedPrices.length - 1];
      const blankCols = priceColumns.filter((col) => {
        const v = latestPriceRow.prices?.[col.key];
        return typeof v !== 'number' || !Number.isFinite(v);
      });
      if (blankCols.length > 0) {
        issues.push({
          id: `blank-spot-${latestPriceRow.dateKey}-${blankCols.length}`,
          category: 'Spot Prices',
          message: `${blankCols.length} spot price${blankCols.length === 1 ? '' : 's'} missing on latest date (${latestPriceRow.dateLabel}).`,
          detail: blankCols.map((c) => c.label).slice(0, 6).join(', ') + (blankCols.length > 6 ? '…' : ''),
          target: { tab: 'market', subTab: 'prices' },
        });
      }
      if (latestDateKey && latestPriceRow.dateKey < latestDateKey) {
        issues.push({
          id: `stale-spot-${latestPriceRow.dateKey}`,
          category: 'Spot Prices',
          message: `Spot prices (${latestPriceRow.dateLabel}) are behind latest P&L EOD (${latestDateLabel}).`,
          target: { tab: 'market', subTab: 'prices' },
        });
      }
    }

    // 7. Missing or stale FX history
    if (historicalFxRows.length === 0) {
      issues.push({
        id: 'missing-fx',
        category: 'FX Rates',
        message: 'No historical FX rate table is loaded (using latest fallback rates).',
        target: { tab: 'market', subTab: 'fx' },
      });
    } else {
      const sortedFx = [...historicalFxRows].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
      const latestFx = sortedFx[sortedFx.length - 1];
      if (latestDateKey && latestFx.dateKey < latestDateKey) {
        issues.push({
          id: `stale-fx-${latestFx.dateKey}`,
          category: 'FX Rates',
          message: `FX rates (${latestFx.dateLabel}) are behind latest P&L EOD (${latestDateLabel}).`,
          target: { tab: 'market', subTab: 'fx' },
        });
      }
    }

    // 8. Excel parse warnings
    if (parseWarnings.length > 0) {
      issues.push({
        id: `parse-warn-${parseWarnings.length}`,
        category: 'Excel Import',
        message: `${parseWarnings.length} warning${parseWarnings.length === 1 ? '' : 's'} reported during Excel parsing.`,
        detail: parseWarnings.slice(0, 2).join(' · '),
        target: { tab: 'import' },
      });
    }
  }

  return issues;
}

interface MissingDataBannerProps {
  issues: MissingDataIssue[];
  storageKey?: string;
  onNavigate?: (target: {
    tab: 'import' | 'pnl' | 'market' | 'limits';
    subTab?: 'prices' | 'fx';
  }) => void;
  compact?: boolean;
}

export const MissingDataBanner: React.FC<MissingDataBannerProps> = ({
  issues,
  storageKey = 'great_dismissed_missing_warnings_v1',
  onNavigate,
  compact = false,
}) => {
  const signature = useMemo(
    () => issues.map((i) => i.id).sort().join('|'),
    [issues]
  );

  const [dismissedSig, setDismissedSig] = useState<string>(() => {
    try {
      return window.localStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  });
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    try {
      setDismissedSig(window.localStorage.getItem(storageKey) || '');
    } catch {
      setDismissedSig('');
    }
    setExpanded(false);
  }, [storageKey]);

  if (issues.length === 0) return null;

  const isDismissed = dismissedSig === signature;

  const handleDismiss = () => {
    setDismissedSig(signature);
    setExpanded(false);
    try {
      window.localStorage.setItem(storageKey, signature);
    } catch {
      // Ignore storage errors
    }
  };

  const handleRestore = () => {
    setDismissedSig('');
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
  };

  if (isDismissed) {
    return (
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={handleRestore}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-amber-800 bg-amber-50/80 hover:bg-amber-100 border border-amber-200/80 transition-colors cursor-pointer"
        >
          <AlertTriangle className="w-3 h-3 text-amber-600" />
          Show Missing Data Warnings ({issues.length})
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-amber-50/90 border border-amber-200 rounded-2xl shadow-xs overflow-hidden"
    >
      <div className={`${compact ? 'px-3.5 py-2.5' : 'px-4 sm:px-5 py-3'} flex items-start sm:items-center justify-between gap-3`}>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
        >
          <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-xs font-bold text-amber-950">
                Missing Data Warning
              </span>
              <span className="text-[11px] font-semibold text-amber-800 tabular-nums">
                {issues.length} item{issues.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-[11.5px] text-amber-900/90 truncate mt-0.5">
              {issues[0].message}
              {issues.length > 1 ? ` (+${issues.length - 1} more)` : ''}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer"
          >
            {expanded ? (
              <>
                Hide Details
                <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                View ({issues.length})
                <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            title="Hide warning"
            aria-label="Hide missing data warning"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-amber-800 hover:bg-amber-200/60 transition-colors cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5 sm:hidden" />
            <span className="hidden sm:inline">Dismiss</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-amber-200/80 bg-white/70 divide-y divide-amber-100">
          {issues.map((issue) => (
            <div
              key={issue.id}
              className="px-4 sm:px-5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-amber-700">
                    {issue.category}
                  </span>
                  <span className="font-medium text-slate-900">{issue.message}</span>
                </div>
                {issue.detail && (
                  <p className="text-[11px] text-slate-600">{issue.detail}</p>
                )}
              </div>

              {onNavigate && issue.target && (
                <button
                  type="button"
                  onClick={() => onNavigate(issue.target!)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#007A76] bg-[#E6F6F5] hover:bg-[#d2efed] transition-colors shrink-0 self-start sm:self-auto cursor-pointer"
                >
                  Open Data Input
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
