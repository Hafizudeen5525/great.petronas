import React, { useMemo, useState } from 'react';
import { Search, ArrowUpDown } from 'lucide-react';
import {
  CurrencyCode,
  FxRates,
  HistoricalFxRow,
  PnlRecord,
  StatusFilter,
} from '../types/pnl';
import {
  DEFAULT_FX_RATES,
  UNIT_FX_RATES,
  formatCurrency,
  getFxRateForDate,
} from '../utils/pnlCalculations';
import { InfoTip } from './InfoTip';

interface EntityLedgerTableProps {
  records: PnlRecord[];
  selectedEntity: string | null;
  statusFilter: StatusFilter;
  currency: CurrencyCode;
  fxRates: FxRates;
  historicalFxRows?: HistoricalFxRow[];
}

type SortField = 'date' | 'entity' | 'pnl';

export const EntityLedgerTable: React.FC<EntityLedgerTableProps> = ({
  records,
  selectedEntity,
  statusFilter,
  currency,
  fxRates = DEFAULT_FX_RATES,
  historicalFxRows = [],
}) => {
  const [query, setQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortAsc, setSortAsc] = useState(false);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records
      .filter((r) => {
        if (selectedEntity && r.entity !== selectedEntity) return false;
        if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
        if (q) {
          const matches =
            r.entity.toLowerCase().includes(q) ||
            r.dateLabel.toLowerCase().includes(q) ||
            r.remarks.toLowerCase().includes(q) ||
            r.status.toLowerCase().includes(q);
          if (!matches) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'date') {
          cmp = a.dateKey.localeCompare(b.dateKey);
          if (cmp === 0) cmp = a.entity.localeCompare(b.entity);
        } else if (sortField === 'entity') {
          cmp = a.entity.localeCompare(b.entity);
          if (cmp === 0) cmp = b.dateKey.localeCompare(a.dateKey);
        } else {
          const rateA = getFxRateForDate(a.dateKey, currency, fxRates, historicalFxRows);
          const rateB = getFxRateForDate(b.dateKey, currency, fxRates, historicalFxRows);
          cmp = a.pnlToday * rateA - b.pnlToday * rateB;
        }
        return sortAsc ? cmp : -cmp;
      });
  }, [records, selectedEntity, statusFilter, query, sortField, sortAsc, currency, fxRates, historicalFxRows]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(field === 'entity');
    }
  };

  return (
    <section
      id="ledger-section"
      className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden"
    >
      <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold text-slate-900">EOD Ledger</h2>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="text-xs font-semibold text-[#007A76]">
            {selectedEntity ?? 'All Entities'}
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="text-xs text-slate-500 tabular-nums">
            {filteredRows.length} rows
          </span>
          <InfoTip text="Daily P&L records and movement remarks from the active P&L worksheet." />
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by date, entity, or remarks..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C] focus:ring-2 focus:ring-[#00A19C]/20"
          />
        </div>
      </div>

      <div className="overflow-x-auto max-h-[380px]">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 z-10">
            <tr>
              <th className="py-2.5 px-4 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => toggleSort('date')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                >
                  EOD
                  <ArrowUpDown className="w-3 h-3" />
                </button>
              </th>
              <th className="py-2.5 px-4 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => toggleSort('entity')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                >
                  Trading Entity
                  <ArrowUpDown className="w-3 h-3" />
                </button>
              </th>
              <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
              <th className="py-2.5 px-4 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => toggleSort('pnl')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 ml-auto cursor-pointer"
                >
                  P&amp;L Today ({currency})
                  <ArrowUpDown className="w-3 h-3" />
                </button>
              </th>
              <th className="py-2.5 px-4">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-500">
                  No ledger rows match your active filter.
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                const rowRate = getFxRateForDate(
                  row.dateKey,
                  currency,
                  fxRates,
                  historicalFxRows
                );
                const convertedPnl = row.pnlToday * rowRate;
                return (
                  <tr key={row.id} className="hover:bg-[#E6F6F5]/30 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap tabular-nums">
                      {row.dateLabel}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {row.entity}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={
                          row.status === 'Realized'
                            ? 'text-[#007A76] font-medium'
                            : 'text-slate-600'
                        }
                      >
                        {row.status}
                      </span>
                    </td>
                    <td
                      title={
                        currency !== 'USD'
                          ? `1 USD = ${rowRate.toFixed(4)} ${currency}`
                          : undefined
                      }
                      className={`py-2.5 px-4 font-mono text-right whitespace-nowrap tabular-nums font-medium ${
                        convertedPnl < 0 ? 'text-red-600' : 'text-slate-900'
                      }`}
                    >
                      {formatCurrency(convertedPnl, false, currency, UNIT_FX_RATES)}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {row.remarks || '—'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
