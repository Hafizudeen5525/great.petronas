import React, { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  UploadCloud,
  Download,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ShieldAlert,
  LineChart,
  Plus,
  Trash2,
  Coins,
} from 'lucide-react';
import {
  CurrencyCode,
  EntitySummary,
  FxRates,
  GroupLimitMode,
  HistoricalFxRow,
  PnlRecord,
  SpotPriceColumn,
  SpotPriceRow,
} from '../types/pnl';
import { downloadExcelTemplate, parseEodDate } from '../utils/excelParser';
import {
  UNIT_FX_RATES,
  formatCurrency,
  gerlMyrToUsd,
  getDefaultEntityLimit,
  getEntityLimitFullName,
  getFxRateForDate,
  getLatestFxRates,
} from '../utils/pnlCalculations';
import { InfoTip } from './InfoTip';

interface DataInputViewProps {
  records: PnlRecord[];
  entitySummaries: EntitySummary[];
  priceRows: SpotPriceRow[];
  priceColumns: SpotPriceColumn[];
  priceTabName: string;
  priceParseMessage: string | null;
  fxTabName: string;
  fxParseMessage: string | null;
  historicalFxRows: HistoricalFxRow[];
  isSampleData: boolean;
  fileName: string | null;
  targetTabName: string;
  availableSheets: string[];
  parseWarnings: string[];
  parseError: string | null;
  entityLimits: Record<string, number>;
  groupLimitMode: GroupLimitMode;
  customGroupLimit: number;
  gerlMyr: number;
  groupEffectiveLimit: number;
  currency: CurrencyCode;
  fxRates: FxRates;
  onUpdateFxRate: (code: 'MYR' | 'CAD', rate: number) => void;
  onResetFxRates: () => void;
  onFxTabChange: (newTab: string) => void;
  onUpdateFxRow: (rowId: string, field: 'MYR' | 'CAD', value: number) => void;
  onAddFxRow: (dateRaw: string, myr: number, cad: number) => void;
  onDeleteFxRow: (rowId: string) => void;
  onUpdateEntityLimit: (entity: string, limit: number) => void;
  onGroupLimitModeChange: (mode: GroupLimitMode) => void;
  onCustomGroupLimitChange: (limit: number) => void;
  onGerlMyrChange: (limitMyr: number) => void;
  onResetLimits: () => void;
  onFileSelected: (file: File) => void;
  onTargetTabChange: (newTab: string) => void;
  onPriceTabChange: (newTab: string) => void;
  onUpdatePriceCell: (rowId: string, colKey: string, value: number | null) => void;
  onAddPriceRow: (dateRaw: string, values: Record<string, number | null>) => void;
  onDeletePriceRow: (rowId: string) => void;
  onAddPriceColumn: (header: string) => void;
  onResetToSample: () => void;
  onNavigateDashboard: () => void;
}

export const DataInputView: React.FC<DataInputViewProps> = ({
  records,
  entitySummaries,
  priceRows,
  priceColumns,
  priceTabName,
  priceParseMessage,
  fxTabName,
  fxParseMessage,
  historicalFxRows,
  isSampleData,
  fileName,
  targetTabName,
  availableSheets,
  parseWarnings,
  parseError,
  entityLimits,
  groupLimitMode,
  customGroupLimit,
  gerlMyr,
  groupEffectiveLimit,
  currency,
  fxRates,
  onUpdateFxRate,
  onResetFxRates,
  onFxTabChange,
  onUpdateFxRow,
  onAddFxRow,
  onDeleteFxRow,
  onUpdateEntityLimit,
  onGroupLimitModeChange,
  onCustomGroupLimitChange,
  onGerlMyrChange,
  onResetLimits,
  onFileSelected,
  onTargetTabChange,
  onPriceTabChange,
  onUpdatePriceCell,
  onAddPriceRow,
  onDeletePriceRow,
  onAddPriceColumn,
  onResetToSample,
  onNavigateDashboard,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [tabDraft, setTabDraft] = useState(targetTabName);
  const [priceTabDraft, setPriceTabDraft] = useState(priceTabName);
  const [fxTabDraft, setFxTabDraft] = useState(fxTabName);

  const [newColHeader, setNewColHeader] = useState('');
  const [newPriceDate, setNewPriceDate] = useState('06-Dec');
  const [newRowPrices, setNewRowPrices] = useState<Record<string, string>>({});
  const [priceFormError, setPriceFormError] = useState<string | null>(null);

  const [newFxDate, setNewFxDate] = useState('05-Dec');
  const [newFxMyr, setNewFxMyr] = useState('4.45');
  const [newFxCad, setNewFxCad] = useState('1.41');
  const [fxFormError, setFxFormError] = useState<string | null>(null);

  React.useEffect(() => {
    setTabDraft(targetTabName);
  }, [targetTabName]);

  React.useEffect(() => {
    setPriceTabDraft(priceTabName);
  }, [priceTabName]);

  React.useEffect(() => {
    setFxTabDraft(fxTabName);
  }, [fxTabName]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      onFileSelected(droppedFile);
    }
  };

  const handleBrowseChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onFileSelected(file);
    }
    e.target.value = '';
  };

  const handleApplyTabs = (e: React.FormEvent) => {
    e.preventDefault();
    if (tabDraft.trim() && tabDraft.trim() !== targetTabName) {
      onTargetTabChange(tabDraft.trim());
    }
    if (priceTabDraft.trim() && priceTabDraft.trim() !== priceTabName) {
      onPriceTabChange(priceTabDraft.trim());
    }
    if (fxTabDraft.trim() && fxTabDraft.trim() !== fxTabName) {
      onFxTabChange(fxTabDraft.trim());
    }
  };

  const handleAddFxSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseEodDate(newFxDate);
    if (!parsed) {
      setFxFormError('Enter a valid date (e.g. 05-Dec).');
      return;
    }
    const myrVal = Number(newFxMyr);
    const cadVal = Number(newFxCad);
    if (!Number.isFinite(myrVal) || myrVal <= 0 || !Number.isFinite(cadVal) || cadVal <= 0) {
      setFxFormError('Enter valid positive USD/MYR and USD/CAD rates.');
      return;
    }
    setFxFormError(null);
    onAddFxRow(newFxDate, myrVal, cadVal);
  };

  const handleAddColSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColHeader.trim()) return;
    onAddPriceColumn(newColHeader.trim());
    setNewColHeader('');
  };

  const handleAddRowSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseEodDate(newPriceDate);
    if (!parsed) {
      setPriceFormError('Enter a valid date (e.g. 06-Dec).');
      return;
    }

    const numericValues: Record<string, number | null> = {};
    let hasValue = false;
    for (const col of priceColumns) {
      const rawStr = (newRowPrices[col.key] ?? '').trim();
      if (rawStr === '') {
        numericValues[col.key] = null;
      } else {
        const num = Number(rawStr);
        if (Number.isNaN(num)) {
          setPriceFormError(`Invalid number for ${col.label}.`);
          return;
        }
        numericValues[col.key] = num;
        hasValue = true;
      }
    }

    if (!hasValue) {
      setPriceFormError('Enter at least one price.');
      return;
    }

    setPriceFormError(null);
    onAddPriceRow(newPriceDate, numericValues);
    setNewRowPrices({});
  };

  const uniqueEntities = Array.from(new Set(records.map((r) => r.entity)));
  const sortedDates = Array.from(new Set(records.map((r) => r.dateKey))).sort();
  const firstLabel =
    records.find((r) => r.dateKey === sortedDates[0])?.dateLabel ?? '-';
  const lastLabel =
    records.find((r) => r.dateKey === sortedDates[sortedDates.length - 1])?.dateLabel ??
    '-';

  return (
    <div className="space-y-6">
      {/* Row 1: Excel Dropzone + Worksheet Configuration */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl shadow-sm p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-800">
                  Import Workbook
                </h2>
                <InfoTip text={`Reads P&L from "${targetTabName}", Spot Prices from "${priceTabName}", and Historical FX from "${fxTabName}".`} />
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadExcelTemplate(
                    records,
                    targetTabName,
                    priceRows,
                    priceColumns,
                    priceTabName,
                    historicalFxRows,
                    fxTabName
                  )
                }
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#007A76] bg-[#E6F6F5] hover:bg-[#d2efed] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Template
              </button>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`border-2 border-dashed rounded-2xl p-8 text-center transition-colors cursor-pointer ${
                isDragging
                  ? 'border-[#00A19C] bg-[#E6F6F5]/70'
                  : 'border-slate-300 hover:border-[#00A19C] bg-slate-50/70 hover:bg-[#E6F6F5]/30'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.xlsm,.csv"
                onChange={handleBrowseChange}
                className="hidden"
              />
              <div className="mx-auto w-11 h-11 rounded-xl bg-white border border-slate-200 shadow-xs flex items-center justify-center text-[#00A19C] mb-3">
                <UploadCloud className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-800">
                Drop Excel file or browse
              </p>
              <p className="text-xs text-slate-500 mt-1">
                .xlsx · .xls · .xlsm · .csv
              </p>
            </div>
          </div>

          {parseError && (
            <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {!parseError && parseWarnings.length > 0 && (
            <div className="mt-4 p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-900">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                {parseWarnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {priceParseMessage && (
            <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-700">
              <AlertCircle className="w-4 h-4 text-slate-500 shrink-0" />
              <span>{priceParseMessage}</span>
            </div>
          )}

          {!parseError && !isSampleData && fileName && (
            <div className="mt-4 p-3 rounded-xl bg-[#E6F6F5] border border-[#00A19C]/30 flex items-center justify-between gap-4 text-xs text-[#004E4B]">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#00A19C] shrink-0" />
                <span>
                  <strong>{fileName}</strong> · {records.length} P&amp;L · {priceRows.length} Price
                </span>
              </div>
              <button
                type="button"
                onClick={onNavigateDashboard}
                className="inline-flex items-center gap-1 font-semibold text-[#007A76] hover:text-[#004E4B] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Dashboard
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Worksheet Tabs & Summary */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl shadow-sm p-6 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <p className="text-xs font-bold text-slate-800">Worksheet Tabs</p>
              <InfoTip text="Set the Excel worksheet names GREAT should read for P&L, Spot Prices, and Historical FX." />
            </div>

            <form onSubmit={handleApplyTabs} className="space-y-3">
              <div>
                <label
                  htmlFor="target-tab-input"
                  className="block text-xs font-semibold text-slate-600 mb-1"
                >
                  P&amp;L Tab
                </label>
                <input
                  id="target-tab-input"
                  type="text"
                  value={tabDraft}
                  onChange={(e) => setTabDraft(e.target.value)}
                  placeholder="Test Template"
                  className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00A19C]/30 focus:border-[#00A19C]"
                />
              </div>

              <div>
                <label
                  htmlFor="price-tab-input"
                  className="block text-xs font-semibold text-slate-600 mb-1"
                >
                  Spot Price Tab
                </label>
                <input
                  id="price-tab-input"
                  type="text"
                  value={priceTabDraft}
                  onChange={(e) => setPriceTabDraft(e.target.value)}
                  placeholder="Price Data"
                  className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00A19C]/30 focus:border-[#00A19C]"
                />
              </div>

              <div>
                <label
                  htmlFor="fx-tab-input"
                  className="block text-xs font-semibold text-slate-600 mb-1"
                >
                  Historical FX Tab
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="fx-tab-input"
                    type="text"
                    value={fxTabDraft}
                    onChange={(e) => setFxTabDraft(e.target.value)}
                    placeholder="FX Data"
                    className="flex-1 min-w-0 px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00A19C]/30 focus:border-[#00A19C]"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
              </div>
            </form>

            {availableSheets.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-600 mb-1.5">
                  Workbook Sheets
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {availableSheets.map((sheet) => {
                    const isPnlTab =
                      sheet.toLowerCase() === targetTabName.toLowerCase();
                    const isPriceTab =
                      sheet.toLowerCase() === priceTabName.toLowerCase();
                    return (
                      <button
                        key={sheet}
                        type="button"
                        onClick={() => onTargetTabChange(sheet)}
                        className={`px-2.5 py-1 text-xs rounded-lg border transition-colors cursor-pointer ${
                          isPnlTab
                            ? 'bg-[#00A19C] text-white border-[#00A19C] font-semibold'
                            : isPriceTab
                              ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#00A19C]'
                        }`}
                      >
                        {sheet}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3">
              <div>
                <span className="text-[11px] text-slate-500">Source</span>
                <p className="text-xs font-semibold text-slate-900 mt-0.5 truncate">
                  {isSampleData ? 'Sample Dataset' : fileName}
                </p>
              </div>
              <div>
                <span className="text-[11px] text-slate-500">Entities</span>
                <p className="text-xs font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {uniqueEntities.length} ({uniqueEntities.join(', ')})
                </p>
              </div>
              <div>
                <span className="text-[11px] text-slate-500">EOD Range</span>
                <p className="text-xs font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {firstLabel} – {lastLabel}
                </p>
              </div>
              <div>
                <span className="text-[11px] text-slate-500">Price Series</span>
                <p className="text-xs font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {priceColumns.length} · {priceRows.length}d
                </p>
              </div>
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onResetToSample}
              disabled={isSampleData}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Sample
            </button>
            <button
              type="button"
              onClick={onNavigateDashboard}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Dashboard
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Spot Price Data Input & Dynamic Column Editor */}
      <section
        id="spot-price-input-section"
        className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#E6F6F5] text-[#00A19C] flex items-center justify-center shrink-0">
              <LineChart className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-800">
              Spot Prices ({priceTabName})
            </h2>
            <InfoTip text="Edit prices inline, log new EOD dates, or add new benchmark columns like TTF (USD/MMBtu)." />
          </div>

          <form onSubmit={handleAddColSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={newColHeader}
              onChange={(e) => setNewColHeader(e.target.value)}
              placeholder="Add column e.g. TTF (USD/MMBtu)"
              className="w-56 px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Column
            </button>
          </form>
        </div>

        <form
          onSubmit={handleAddRowSubmit}
          className="mt-4 p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2.5"
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-28">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Date
              </label>
              <input
                type="text"
                value={newPriceDate}
                onChange={(e) => setNewPriceDate(e.target.value)}
                placeholder="06-Dec"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
              />
            </div>

            {priceColumns.map((col) => (
              <div key={col.key} className="w-36">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1 truncate" title={col.key}>
                  {col.label}
                </label>
                <input
                  type="number"
                  step="any"
                  value={newRowPrices[col.key] ?? ''}
                  onChange={(e) =>
                    setNewRowPrices((prev) => ({
                      ...prev,
                      [col.key]: e.target.value,
                    }))
                  }
                  placeholder={col.unit}
                  className="w-full px-2.5 py-1.5 text-xs text-right tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
                />
              </div>
            ))}

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Date
            </button>
          </div>
          {priceFormError && (
            <p className="text-xs text-red-600 font-medium">{priceFormError}</p>
          )}
        </form>

        <div className="mt-4 overflow-x-auto max-h-[300px]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 z-10">
              <tr>
                <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                {priceColumns.map((col) => (
                  <th key={col.key} className="py-2.5 px-3 text-right whitespace-nowrap">
                    {col.key}
                  </th>
                ))}
                <th className="py-2.5 px-3 text-right whitespace-nowrap" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {priceRows
                .slice()
                .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
                .map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap tabular-nums">
                      {row.dateLabel}
                    </td>
                    {priceColumns.map((col) => (
                      <td key={col.key} className="py-2 px-3 text-right whitespace-nowrap">
                        <input
                          type="number"
                          step="any"
                          aria-label={`${col.label} on ${row.dateLabel}`}
                          value={row.prices[col.key] ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value;
                            onUpdatePriceCell(
                              row.id,
                              col.key,
                              raw === '' ? null : Number(raw)
                            );
                          }}
                          className="w-28 px-2 py-1 text-xs text-right tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C]"
                        />
                      </td>
                    ))}
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onDeletePriceRow(row.id)}
                        className="p-1 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                        title={`Remove ${row.dateLabel}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Row 2b: Historical & Fallback FX Rates (Base USD to MYR / CAD) */}
      {(() => {
        const latestFx = getLatestFxRates(historicalFxRows, fxRates);
        const latestFxRow =
          historicalFxRows.length > 0
            ? historicalFxRows
                .slice()
                .sort((a, b) => b.dateKey.localeCompare(a.dateKey))[0]
            : null;

        return (
          <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="w-8 h-8 rounded-xl bg-[#E6F6F5] text-[#00A19C] flex items-center justify-center shrink-0">
                  <Coins className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-slate-800">
                  Historical FX Rates ({fxTabName})
                </h2>
                <InfoTip text="Historical daily FX rates (1 USD = MYR / CAD) are matched by EOD date across P&L history, drawdowns, and ledger. Fallback rates apply when a date falls outside the table." />
                {latestFxRow && (
                  <span className="text-xs font-medium text-[#007A76] tabular-nums">
                    · Latest ({latestFxRow.dateLabel}): 1 USD = {latestFx.MYR.toFixed(4)} MYR / {latestFx.CAD.toFixed(4)} CAD
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={onResetFxRates}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset FX
              </button>
            </div>

            {fxParseMessage && (
              <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-700">
                <AlertCircle className="w-4 h-4 text-slate-500 shrink-0" />
                <span>{fxParseMessage}</span>
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <span className="block text-xs font-bold text-slate-800">USD (Base)</span>
                <div className="mt-2 px-3 py-1.5 text-xs font-semibold text-right tabular-nums text-slate-500 bg-white border border-slate-200 rounded-lg">
                  1.0000
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <label
                  htmlFor="fx-rate-myr"
                  className="flex items-center justify-between text-xs font-bold text-slate-800"
                >
                  <span>Fallback USD / MYR</span>
                  <span className="text-[11px] font-normal text-slate-500">1 USD =</span>
                </label>
                <input
                  id="fx-rate-myr"
                  type="number"
                  min={0.01}
                  step="0.0001"
                  value={fxRates.MYR}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) onUpdateFxRate('MYR', v);
                  }}
                  className="mt-2 w-full px-3 py-1.5 text-xs font-semibold text-right tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <label
                  htmlFor="fx-rate-cad"
                  className="flex items-center justify-between text-xs font-bold text-slate-800"
                >
                  <span>Fallback USD / CAD</span>
                  <span className="text-[11px] font-normal text-slate-500">1 USD =</span>
                </label>
                <input
                  id="fx-rate-cad"
                  type="number"
                  min={0.01}
                  step="0.0001"
                  value={fxRates.CAD}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) onUpdateFxRate('CAD', v);
                  }}
                  className="mt-2 w-full px-3 py-1.5 text-xs font-semibold text-right tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
                />
              </div>
            </div>

            {/* Add / Update Historical EOD FX Row */}
            <form
              onSubmit={handleAddFxSubmit}
              className="mt-4 p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2.5"
            >
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-28">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    EOD Date
                  </label>
                  <input
                    type="text"
                    value={newFxDate}
                    onChange={(e) => setNewFxDate(e.target.value)}
                    placeholder="05-Dec"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
                  />
                </div>

                <div className="w-32">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    USD / MYR
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min={0.01}
                    value={newFxMyr}
                    onChange={(e) => setNewFxMyr(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs text-right tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
                  />
                </div>

                <div className="w-32">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    USD / CAD
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min={0.01}
                    value={newFxCad}
                    onChange={(e) => setNewFxCad(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs text-right tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Save Date
                </button>
              </div>
              {fxFormError && (
                <p className="text-xs text-red-600 font-medium">{fxFormError}</p>
              )}
            </form>

            {/* Historical FX Table */}
            <div className="mt-4 overflow-x-auto max-h-[260px]">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 z-10">
                  <tr>
                    <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">USD / MYR</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">USD / CAD</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {historicalFxRows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        No historical FX rows configured. Fallback FX rates apply.
                      </td>
                    </tr>
                  ) : (
                    historicalFxRows
                      .slice()
                      .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
                      .map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap tabular-nums">
                            {row.dateLabel}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <input
                              type="number"
                              step="0.0001"
                              min={0.01}
                              aria-label={`USD/MYR on ${row.dateLabel}`}
                              value={row.MYR}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v) && v > 0) {
                                  onUpdateFxRow(row.id, 'MYR', v);
                                }
                              }}
                              className="w-28 px-2 py-1 text-xs text-right tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C]"
                            />
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <input
                              type="number"
                              step="0.0001"
                              min={0.01}
                              aria-label={`USD/CAD on ${row.dateLabel}`}
                              value={row.CAD}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v) && v > 0) {
                                  onUpdateFxRow(row.id, 'CAD', v);
                                }
                              }}
                              className="w-28 px-2 py-1 text-xs text-right tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C]"
                            />
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onDeleteFxRow(row.id)}
                              className="p-1 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                              title={`Remove FX for ${row.dateLabel}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        );
      })()}

      {/* Row 3: Aggregated EMR & GERL */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#E6F6F5] text-[#00A19C] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-800">
              Aggregated EMR &amp; GERL
            </h2>
            <InfoTip text="Set each Entity Expected Risk Limit (base USD) and the Group Expected Risk Limit (GERL in MYR). GERL acts as the ceiling for Aggregated EMR." />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70">
              <button
                type="button"
                onClick={() => onGroupLimitModeChange('sum')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  groupLimitMode !== 'custom'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Sum of Entities
              </button>
              <button
                type="button"
                onClick={() => onGroupLimitModeChange('custom')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  groupLimitMode === 'custom'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Custom
              </button>
            </div>

            {groupLimitMode === 'custom' ? (
              <input
                id="custom-group-limit"
                type="number"
                min={0}
                step={1000000}
                aria-label="Custom Aggregated EMR (USD)"
                value={customGroupLimit}
                onChange={(e) =>
                  onCustomGroupLimitChange(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-36 px-3 py-1.5 text-xs font-semibold text-right bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C] tabular-nums"
              />
            ) : (
              <span className="text-xs text-slate-600 tabular-nums px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl">
                Aggregated EMR:{' '}
                <strong className="text-slate-900">
                  {formatCurrency(groupEffectiveLimit, true, currency, UNIT_FX_RATES)}
                </strong>
              </span>
            )}

            <button
              type="button"
              onClick={onResetLimits}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* GERL Ceiling vs Aggregated EMR */}
        {(() => {
          const latestFx = getLatestFxRates(historicalFxRows, fxRates);
          const gerlUsd = gerlMyrToUsd(gerlMyr, latestFx);
          const gerlDisplay =
            currency === 'MYR'
              ? gerlMyr
              : currency === 'CAD'
                ? gerlUsd * latestFx.CAD
                : gerlUsd;
          const sumEntityLimitsDisplay = entitySummaries.reduce(
            (acc, item) => acc + item.mddLimit,
            0
          );
          const allocPct =
            gerlDisplay > 0 ? (sumEntityLimitsDisplay / gerlDisplay) * 100 : 0;
          const allocBarClass =
            allocPct >= 100
              ? 'bg-red-500'
              : allocPct >= 75
                ? 'bg-amber-500'
                : 'bg-[#00A19C]';

          return (
            <div className="mt-4 p-4 bg-[#E6F6F5]/55 border border-[#00A19C]/25 rounded-xl grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              <div className="lg:col-span-5">
                <label
                  htmlFor="gerl-myr-input"
                  className="flex items-center justify-between text-xs font-bold text-[#004E4B]"
                >
                  <span>GERL (MYR)</span>
                  <span className="text-[11px] font-medium text-slate-600 tabular-nums">
                    RM {(gerlMyr / 1_000_000_000).toFixed(2)}B ({formatCurrency(gerlUsd, true, 'USD', UNIT_FX_RATES)})
                  </span>
                </label>
                <input
                  id="gerl-myr-input"
                  type="number"
                  min={0}
                  step={10000000}
                  value={gerlMyr}
                  onChange={(e) =>
                    onGerlMyrChange(Math.max(0, Number(e.target.value) || 0))
                  }
                  className="mt-1.5 w-full px-3 py-1.5 text-xs font-semibold text-right tabular-nums bg-white border border-[#00A19C]/40 rounded-lg focus:outline-none focus:border-[#00A19C]"
                />
              </div>

              <div className="lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums mb-1.5">
                  <span className="font-semibold text-slate-700">
                    Aggregated EMR vs GERL
                  </span>
                  <span className="text-slate-600">
                    <strong className="text-slate-900">
                      {formatCurrency(sumEntityLimitsDisplay, true, currency, UNIT_FX_RATES)}
                    </strong>{' '}
                    / {formatCurrency(gerlDisplay, true, currency, UNIT_FX_RATES)} (
                    <strong
                      className={
                        allocPct >= 100
                          ? 'text-red-600'
                          : allocPct >= 75
                            ? 'text-amber-600'
                            : 'text-[#007A76]'
                      }
                    >
                      {allocPct.toFixed(1)}%
                    </strong>
                    )
                  </span>
                </div>
                <div className="h-2.5 w-full bg-white border border-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${allocBarClass}`}
                    style={{ width: `${Math.min(100, Math.max(0, allocPct))}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })()}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap">Entity</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Latest P&amp;L</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Max Drawdown</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">MDD / Max Loss Limit (USD)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Utilized</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Legroom</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {entitySummaries.map((item) => {
                const currentLimit =
                  entityLimits[item.entity] ?? getDefaultEntityLimit(item.entity);
                const statusLabel =
                  item.limitHealthStatus === 'breach'
                    ? 'Breached'
                    : item.limitHealthStatus === 'warning'
                      ? 'Watch'
                      : 'Within Limit';
                const statusClass =
                  item.limitHealthStatus === 'breach'
                    ? 'text-red-600 font-semibold'
                    : item.limitHealthStatus === 'warning'
                      ? 'text-amber-600 font-semibold'
                      : 'text-[#007A76] font-semibold';

                return (
                  <tr key={item.entity} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                      <span>{item.entity}</span>
                      {item.entity.toUpperCase() === 'PETCO' && (
                        <span className="ml-1.5 text-[10px] font-semibold text-slate-500">
                          (Max Loss)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-700 whitespace-nowrap">
                      {formatCurrency(item.latestPnl, true, currency, UNIT_FX_RATES)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-red-600 font-medium whitespace-nowrap">
                      {formatCurrency(item.maxDrawdownAmount, true, currency, UNIT_FX_RATES)} (
                      {item.maxDrawdownPct.toFixed(2)}%)
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          ${(currentLimit / 1_000_000).toFixed(2)}M
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={10000}
                          aria-label={`${getEntityLimitFullName(item.entity)} for ${item.entity}`}
                          value={currentLimit}
                          onChange={(e) =>
                            onUpdateEntityLimit(
                              item.entity,
                              Math.max(0, Number(e.target.value) || 0)
                            )
                          }
                          className="w-36 px-3 py-1.5 text-xs font-semibold text-right bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C] tabular-nums"
                        />
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {item.mddUtilizationPct.toFixed(1)}%
                    </td>
                    <td
                      className={`py-3 px-4 text-right tabular-nums font-medium whitespace-nowrap ${
                        item.remainingLegroom < 0 ? 'text-red-600' : 'text-slate-700'
                      }`}
                    >
                      {formatCurrency(item.remainingLegroom, true, currency, UNIT_FX_RATES)}
                    </td>
                    <td className={`py-3 px-4 whitespace-nowrap ${statusClass}`}>
                      {statusLabel}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Row 4: Ingested Template Preview Table */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2.5">
          <FileSpreadsheet className="w-4 h-4 text-[#00A19C]" />
          <h3 className="text-sm font-bold text-slate-800">P&amp;L Preview</h3>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="text-xs text-slate-500 tabular-nums">
            {Math.min(50, records.length)} / {records.length} rows
          </span>
        </div>

        <div className="overflow-x-auto max-h-[320px]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap">EOD</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Entity</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">P&amp;L Today ({currency})</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {records
                .slice()
                .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
                .slice(0, 50)
                .map((row) => {
                  const rowRate = getFxRateForDate(
                    row.dateKey,
                    currency,
                    fxRates,
                    historicalFxRows
                  );
                  const convertedPnl = row.pnlToday * rowRate;
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap tabular-nums">
                        {row.dateLabel}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {row.entity}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right whitespace-nowrap tabular-nums font-medium ${
                          convertedPnl < 0 ? 'text-red-600' : 'text-slate-900'
                        }`}
                      >
                        {formatCurrency(convertedPnl, false, currency, UNIT_FX_RATES)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-slate-600">
                        {row.status}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 max-w-md truncate">
                        {row.remarks || '—'}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
