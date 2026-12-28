import React, { useEffect, useRef, useState } from 'react';
import {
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
  PenLine,
  Search,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  ClipboardPaste,
} from 'lucide-react';
import {
  CurrencyCode,
  EntitySummary,
  FxRates,
  GroupLimitMode,
  HistoricalFxRow,
  PnlRecord,
  PnlStatusType,
  SpotPriceColumn,
  SpotPriceRow,
} from '../types/pnl';
import { downloadExcelTemplate, parseEodDate } from '../utils/excelParser';
import {
  DEFAULT_ENTITY_MDD_LIMITS,
  UNIT_FX_RATES,
  convertRecordAmountForDate,
  formatCurrency,
  gerlMyrToUsd,
  getDefaultEntityLimit,
  getEntityLimitFullName,
  getFxRateForDate,
  getLatestFxRates,
  normalizeCurrencyUnit,
} from '../utils/pnlCalculations';
import { InfoTip } from './InfoTip';
import { DatabricksSyncCard } from './DatabricksSyncCard';
import { LakebaseSyncCard, LakebaseSyncState } from './LakebaseSyncCard';
import type { LakebaseStatus } from '../utils/lakebaseApi';

type DataWorkspaceTab = 'import' | 'pnl' | 'market' | 'limits';
type MarketSubTab = 'prices' | 'fx';
type EntryScale = 'EXACT' | 'MIL';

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
  entityLimitUnits: Record<string, CurrencyCode>;
  groupLimitMode: GroupLimitMode;
  customGroupLimit: number;
  customGroupLimitUnit: CurrencyCode;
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
  onUpdateEntityLimitUnit: (entity: string, unit: CurrencyCode) => void;
  onGroupLimitModeChange: (mode: GroupLimitMode) => void;
  onCustomGroupLimitChange: (limit: number) => void;
  onCustomGroupLimitUnitChange: (unit: CurrencyCode) => void;
  onGerlMyrChange: (limitMyr: number) => void;
  onResetLimits: () => void;
  onFileSelected: (file: File) => void;
  onTargetTabChange: (newTab: string) => void;
  onPriceTabChange: (newTab: string) => void;
  onUpdatePriceCell: (rowId: string, colKey: string, value: number | null) => void;
  onAddPriceRow: (dateRaw: string, values: Record<string, number | null>) => void;
  onDeletePriceRow: (rowId: string) => void;
  onAddPriceColumn: (header: string) => void;
  onAddPnlRecord: (entry: {
    dateRaw: string;
    entity: string;
    pnlToday: number;
    unit?: CurrencyCode;
    status: PnlStatusType;
    remarks: string;
  }) => 'added' | 'updated' | 'invalid';
  onAddPnlBatch: (
    dateRaw: string,
    status: PnlStatusType,
    entries: Array<{
      dateRaw?: string;
      status?: PnlStatusType;
      unit?: CurrencyCode;
      entity: string;
      company?: string;
      desk?: string;
      strategy?: string;
      physicalPaper?: string;
      pnlToday: number;
      remarks: string;
    }>
  ) => number;
  onUpdatePnlRecord: (
    recordId: string,
    patch: Partial<
      Pick<
        PnlRecord,
        'dateKey' | 'dateLabel' | 'pnlToday' | 'unit' | 'status' | 'remarks' | 'entity'
      >
    >
  ) => void;
  onBatchPatchPnlRecords: (
    updates: Array<{
      id: string;
      patch: Partial<
        Pick<
          PnlRecord,
          'dateKey' | 'dateLabel' | 'pnlToday' | 'unit' | 'status' | 'remarks' | 'entity'
        >
      >;
    }>,
    inserts: Array<{
      dateRaw: string;
      entity: string;
      status: PnlStatusType;
      pnlToday: number;
      unit?: CurrencyCode;
      remarks: string;
    }>
  ) => { updatedCount: number; insertedCount: number };
  onRestorePnlRecords: (snapshot: PnlRecord[]) => void;
  onDeletePnlRecord: (recordId: string) => void;
  onClearPnlRecords: () => void;
  onResetToSample: () => void;
  onNavigateDashboard: () => void;
  requestedSection?: {
    tab: DataWorkspaceTab;
    subTab?: MarketSubTab;
    ts: number;
  } | null;
  onDatabricksSynced?: (payload: {
    records: PnlRecord[];
    warnings: string[];
    syncedAt: string;
    rowCount: number;
  }) => void;
  lakebase?: {
    status: LakebaseStatus | null;
    syncState: LakebaseSyncState;
    lastSavedAt: string | null;
    lastSavedBy: string | null;
    errorMessage: string | null;
    onPullLatest: () => void;
    onPushCurrent: () => void;
    busy: boolean;
  };
}

/**
 * Controlled-on-blur decimal input so users can freely type decimals like "1011." or "-12.50"
 * without cursor jumps or trailing-dot stripping mid-keystroke.
 */
const ScaledNumberInput: React.FC<{
  value: number;
  scale: number;
  decimals?: number;
  min?: number;
  ariaLabel: string;
  className?: string;
  onPaste?: React.ClipboardEventHandler<HTMLInputElement>;
  onCommit: (unscaledValue: number) => void;
}> = ({ value, scale, decimals = 2, min = 0, ariaLabel, className = '', onPaste, onCommit }) => {
  const formatScaled = (v: number) => {
    const scaled = v / scale;
    return Number.isInteger(scaled) ? String(scaled) : Number(scaled.toFixed(decimals)).toString();
  };

  const [draft, setDraft] = useState<string>(() => formatScaled(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatScaled(value));
    }
  }, [value, scale, focused]);

  const handleChange = (raw: string) => {
    setDraft(raw);
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed) && (min === undefined || parsed >= min)) {
      onCommit(parsed * scale);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    const parsed = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(parsed) || (min !== undefined && parsed < min)) {
      setDraft(formatScaled(value));
    } else {
      const next = parsed * scale;
      onCommit(next);
      setDraft(formatScaled(next));
    }
  };

  return (
    <input
      type="number"
      step="any"
      min={min}
      aria-label={ariaLabel}
      value={draft}
      onFocus={() => setFocused(true)}
      onPaste={onPaste}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={handleBlur}
      className={className}
    />
  );
};

const GridCommitInput: React.FC<{
  value: string;
  ariaLabel: string;
  placeholder?: string;
  list?: string;
  className?: string;
  onPaste?: React.ClipboardEventHandler<HTMLInputElement>;
  onCommit: (nextValue: string) => boolean | void;
}> = ({ value, ariaLabel, placeholder, list, className = '', onPaste, onCommit }) => {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  const commit = () => {
    setFocused(false);
    if (draft !== value) {
      const ok = onCommit(draft);
      if (ok === false) {
        setDraft(value);
      }
    }
  };

  return (
    <input
      type="text"
      list={list}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={draft}
      onFocus={() => setFocused(true)}
      onPaste={onPaste}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          (e.currentTarget as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setDraft(value);
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className={className}
    />
  );
};

function parseExcelNumericValue(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  s = s
    .replace(/^(?:USD|MYR|CAD|RM|C\$|\$)/i, '')
    .replace(/(?:USD|MYR|CAD)$/i, '')
    .replace(/[$€£,\s]/g, '');
  if (!s || s === '-' || s === '—') return null;
  const num = Number(s);
  if (!Number.isFinite(num)) return null;
  return negative ? -Math.abs(num) : num;
}

function normalizeBatchStatus(raw: string, fallback: PnlStatusType): PnlStatusType {
  const s = raw.trim().toLowerCase();
  if (s === 'r' || s.startsWith('real')) return 'Realized';
  if (s === 'u' || s.startsWith('unreal')) return 'Unrealized';
  return fallback;
}

function parseClipboardTsv(rawText: string): string[][] {
  const text = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === '\t') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim() !== ''));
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
  entityLimitUnits,
  groupLimitMode,
  customGroupLimit,
  customGroupLimitUnit,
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
  onUpdateEntityLimitUnit,
  onGroupLimitModeChange,
  onCustomGroupLimitChange,
  onCustomGroupLimitUnitChange,
  onGerlMyrChange,
  onResetLimits,
  onFileSelected,
  onTargetTabChange,
  onPriceTabChange,
  onUpdatePriceCell,
  onAddPriceRow,
  onDeletePriceRow,
  onAddPriceColumn,
  onAddPnlRecord,
  onAddPnlBatch,
  onUpdatePnlRecord,
  onBatchPatchPnlRecords,
  onRestorePnlRecords,
  onDeletePnlRecord,
  onClearPnlRecords,
  onResetToSample,
  onNavigateDashboard,
  requestedSection,
  onDatabricksSynced,
  lakebase,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const manualPnlDateRef = useRef<HTMLInputElement>(null);

  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<DataWorkspaceTab>('import');
  const [marketSubTab, setMarketSubTab] = useState<MarketSubTab>('prices');
  const [showSheetMapping, setShowSheetMapping] = useState(false);
  const [showAddColumn, setShowAddColumn] = useState(false);
  const [pnlVisibleLimit, setPnlVisibleLimit] = useState(50);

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

  // Unified P&L Grid & Quick Entry state
  const [entryScale, setEntryScale] = useState<EntryScale>('EXACT');
  const [newPnlDate, setNewPnlDate] = useState('05-Dec');
  const [newPnlEntity, setNewPnlEntity] = useState('PLL');
  const [customPnlEntity, setCustomPnlEntity] = useState('');
  const [newPnlStatus, setNewPnlStatus] = useState<PnlStatusType>('Realized');
  const [newPnlAmount, setNewPnlAmount] = useState('');
  const [newPnlUnit, setNewPnlUnit] = useState<CurrencyCode>('USD');
  const [newPnlRemarks, setNewPnlRemarks] = useState('');
  const [pnlFormError, setPnlFormError] = useState<string | null>(null);
  const [pnlFormFeedback, setPnlFormFeedback] = useState<string | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<PnlRecord[] | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteBoxText, setPasteBoxText] = useState('');

  // P&L Table filter & clear confirm state
  const [pnlFilterEntity, setPnlFilterEntity] = useState<string>('ALL');
  const [pnlFilterStatus, setPnlFilterStatus] = useState<string>('ALL');
  const [pnlSearchQuery, setPnlSearchQuery] = useState('');
  const [confirmClearPnl, setConfirmClearPnl] = useState(false);

  useEffect(() => {
    setTabDraft(targetTabName);
  }, [targetTabName]);

  useEffect(() => {
    setPriceTabDraft(priceTabName);
  }, [priceTabName]);

  useEffect(() => {
    setFxTabDraft(fxTabName);
  }, [fxTabName]);

  useEffect(() => {
    if (requestedSection) {
      setActiveWorkspaceTab(requestedSection.tab);
      if (requestedSection.subTab) {
        setMarketSubTab(requestedSection.subTab);
      }
    }
  }, [requestedSection]);

  useEffect(() => {
    if (availableSheets.length > 0) {
      setShowSheetMapping(true);
    }
  }, [availableSheets.length]);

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
    setShowAddColumn(false);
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

  const knownEntities = Array.from(
    new Set([
      ...Object.keys(DEFAULT_ENTITY_MDD_LIMITS),
      ...records.map((r) => r.entity),
    ])
  );

  const unitMultiplier = entryScale === 'MIL' ? 1_000_000 : 1;
  const scaleLabel = entryScale === 'MIL' ? 'Mil' : 'Exact';

  const handleAddPnlSingleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPnlFormFeedback(null);
    const parsed = parseEodDate(newPnlDate);
    if (!parsed) {
      setPnlFormError('Enter a valid EOD date (e.g. 05-Dec or 2026-12-05).');
      return;
    }
    const targetEntity =
      newPnlEntity === '__CUSTOM__' ? customPnlEntity.trim() : newPnlEntity.trim();
    if (!targetEntity) {
      setPnlFormError('Select or enter a Trading Entity.');
      return;
    }
    if (newPnlAmount.trim() === '') {
      setPnlFormError(`Enter P&L Today (${newPnlUnit} ${scaleLabel}).`);
      return;
    }
    const rawNum = Number(newPnlAmount.replace(/,/g, ''));
    if (!Number.isFinite(rawNum)) {
      setPnlFormError('Enter a valid numeric P&L amount.');
      return;
    }

    const result = onAddPnlRecord({
      dateRaw: newPnlDate,
      entity: targetEntity,
      pnlToday: rawNum * unitMultiplier,
      unit: newPnlUnit,
      status: newPnlStatus,
      remarks: newPnlRemarks,
    });

    if (result === 'invalid') {
      setPnlFormError('Unable to save entry. Check date, entity, and P&L value.');
      return;
    }

    setPnlFormError(null);
    setPnlFormFeedback(
      `${result === 'updated' ? 'Updated' : 'Added'} ${targetEntity} (${parsed.dateLabel} · ${newPnlUnit} · ${newPnlStatus}).`
    );
    setNewPnlAmount('');
    setNewPnlRemarks('');
    if (newPnlEntity === '__CUSTOM__') {
      setNewPnlEntity(targetEntity);
      setCustomPnlEntity('');
    }
  };

  const applyExcelPasteToLedger = (
    rawText: string,
    startVisibleRowIdx: number,
    startColIdx: number,
    visibleRows: PnlRecord[]
  ): { message: string } | null => {
    const matrix = parseClipboardTsv(rawText);
    if (matrix.length === 0) return null;

    const priorSnapshot = records;
    const headerRow = matrix[0].map((c) => c.trim());
    const dateColsCount = headerRow.slice(1).filter((c) => parseEodDate(c) !== null).length;

    // 1. Multi-Date Pivot / Matrix Paste (e.g. "Date/Trading Entity | 2-Dec | 3-Dec | 4-Dec")
    if (matrix.length >= 2 && headerRow.length >= 2 && dateColsCount >= Math.max(1, headerRow.length - 1)) {
      const dateHeaders = headerRow.slice(1);
      const unpivoted: Array<{
        dateRaw: string;
        status: PnlStatusType;
        unit: CurrencyCode;
        entity: string;
        pnlToday: number;
        remarks: string;
      }> = [];
      for (let r = 1; r < matrix.length; r++) {
        const entityCell = (matrix[r][0] ?? '').trim();
        if (!entityCell || entityCell.toLowerCase() === 'total') continue;
        for (let c = 1; c < headerRow.length; c++) {
          const dateCell = dateHeaders[c - 1];
          if (!parseEodDate(dateCell)) continue;
          const num = parseExcelNumericValue(matrix[r][c] ?? '');
          if (num === null) continue;
          unpivoted.push({
            dateRaw: dateCell,
            entity: entityCell,
            status: newPnlStatus,
            unit: newPnlUnit,
            pnlToday: num * unitMultiplier,
            remarks: '',
          });
        }
      }
      if (unpivoted.length > 0) {
        setUndoSnapshot(priorSnapshot);
        const count = onAddPnlBatch(newPnlDate, newPnlStatus, unpivoted);
        return {
          message: `Updated/added ${count} entries across ${dateColsCount} EOD dates (${newPnlUnit}) from matrix.`,
        };
      }
    }

    // 2. Structured Table with Header Row (e.g. Consolidated 10-col or 6-col table)
    const headerLower = headerRow.map((h) => h.toLowerCase());
    const idxDate = headerLower.findIndex((h) => h === 'eod' || h.includes('date'));
    const idxEntity = headerLower.findIndex((h) => h.includes('entity') || h.includes('book') || h.includes('portfolio'));
    const idxCompany = headerLower.findIndex((h) => h === 'company' || h.includes('legal entity'));
    const idxDesk = headerLower.findIndex((h) => h === 'desk' || h.includes('trading desk'));
    const idxStrategy = headerLower.findIndex((h) => h === 'strategy' || h.includes('strategy'));
    const idxPhysicalPaper = headerLower.findIndex((h) => h.includes('physical'));
    const idxUnit = headerLower.findIndex((h) => h === 'unit' || h.includes('currency') || h === 'ccy' || h === 'curr');
    const idxStatus = headerLower.findIndex(
      (h) => h.includes('realized') || h.includes('status') || (h === 'type' && !h.includes('physical'))
    );
    const idxAmount = headerLower.findIndex(
      (h) => h.includes('p&l') || h.includes('pnl') || h.includes('amount') || h.includes('mtm') || h === 'value'
    );
    const idxRemarks = headerLower.findIndex((h) => h.includes('remark') || h.includes('note') || h.includes('driver'));

    if (matrix.length >= 2 && (idxEntity !== -1 || idxAmount !== -1)) {
      const mapped: Array<{
        dateRaw: string;
        status: PnlStatusType;
        unit: CurrencyCode;
        entity: string;
        company?: string;
        desk?: string;
        strategy?: string;
        physicalPaper?: string;
        pnlToday: number;
        remarks: string;
      }> = [];
      for (let r = 1; r < matrix.length; r++) {
        const row = matrix[r];
        const entVal = idxEntity !== -1 ? (row[idxEntity] ?? '').trim() : '';
        const amtNum = idxAmount !== -1 ? parseExcelNumericValue(row[idxAmount] ?? '') : null;
        if (!entVal || amtNum === null) continue;
        const companyVal = idxCompany !== -1 ? (row[idxCompany] ?? '').trim() : '';
        const deskVal = idxDesk !== -1 ? (row[idxDesk] ?? '').trim() : '';
        const strategyVal = idxStrategy !== -1 ? (row[idxStrategy] ?? '').trim() : '';
        const physPaperVal = idxPhysicalPaper !== -1 ? (row[idxPhysicalPaper] ?? '').trim() : '';
        mapped.push({
          dateRaw: idxDate !== -1 && (row[idxDate] ?? '').trim() ? row[idxDate].trim() : newPnlDate,
          entity: entVal,
          ...(companyVal ? { company: companyVal } : {}),
          ...(deskVal ? { desk: deskVal } : {}),
          ...(strategyVal ? { strategy: strategyVal } : {}),
          ...(physPaperVal ? { physicalPaper: physPaperVal } : {}),
          unit:
            idxUnit !== -1
              ? normalizeCurrencyUnit(row[idxUnit] ?? '', newPnlUnit)
              : newPnlUnit,
          status:
            idxStatus !== -1
              ? normalizeBatchStatus(row[idxStatus] ?? '', newPnlStatus)
              : newPnlStatus,
          pnlToday: amtNum * unitMultiplier,
          remarks: idxRemarks !== -1 ? (row[idxRemarks] ?? '').trim() : '',
        });
      }
      if (mapped.length > 0) {
        setUndoSnapshot(priorSnapshot);
        const count = onAddPnlBatch(newPnlDate, newPnlStatus, mapped);
        return {
          message: `Replaced/added ${count} entries from table headers.`,
        };
      }
    }

    // 3. Entry-by-entry positional / key-matched paste starting at (startVisibleRowIdx, startColIdx)
    // Grid columns: [0: dateLabel, 1: entity, 2: pnlToday, 3: unit, 4: status, 5: remarks]
    const colKeys: Array<'date' | 'entity' | 'pnlToday' | 'unit' | 'status' | 'remarks'> = [
      'date',
      'entity',
      'pnlToday',
      'unit',
      'status',
      'remarks',
    ];
    const maxCols = Math.max(...matrix.map((r) => r.length));
    const first = matrix[0];
    const col0IsDate = parseEodDate(first[0] ?? '') !== null;
    const col1IsNum = parseExcelNumericValue(first[1] ?? '') !== null;
    const isCurrencyCell = (s: string) => /^(usd|myr|cad|rm|c\$|us\$|\$)$/i.test(s.trim());
    const isStatusCell = (s: string) => /^(r|u|realized|unrealized)$/i.test(s.trim());

    // Smart detection for 10-column Consolidated layout pasted directly from B3+:
    // [0: EOD, 1: Trading Entity, 2: Company, 3: Desk, 4: Strategy, 5: Physical / Paper, 6: P&L, 7: Unit, 8: Realized/Unrealized, 9: Remarks]
    if (
      startColIdx === 0 &&
      col0IsDate &&
      maxCols >= 9 &&
      parseExcelNumericValue(first[6] ?? '') !== null &&
      (isCurrencyCell(first[7] ?? '') || isStatusCell(first[8] ?? ''))
    ) {
      const mapped = matrix
        .map((r) => {
          const num = parseExcelNumericValue(r[6] ?? '');
          const ent = (r[1] ?? '').trim();
          if (!ent || num === null) return null;
          const companyVal = (r[2] ?? '').trim();
          const deskVal = (r[3] ?? '').trim();
          const strategyVal = (r[4] ?? '').trim();
          const physPaperVal = (r[5] ?? '').trim();
          return {
            dateRaw: (r[0] ?? '').trim() || newPnlDate,
            entity: ent,
            ...(companyVal ? { company: companyVal } : {}),
            ...(deskVal ? { desk: deskVal } : {}),
            ...(strategyVal ? { strategy: strategyVal } : {}),
            ...(physPaperVal ? { physicalPaper: physPaperVal } : {}),
            pnlToday: num * unitMultiplier,
            unit: normalizeCurrencyUnit(r[7] ?? '', newPnlUnit),
            status: normalizeBatchStatus(r[8] ?? '', newPnlStatus),
            remarks: (r[9] ?? '').trim(),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (mapped.length > 0) {
        setUndoSnapshot(priorSnapshot);
        const count = onAddPnlBatch(newPnlDate, newPnlStatus, mapped);
        return {
          message: `Updated/added ${count} Consolidated rows.`,
        };
      }
    }

    // Smart shift when user pastes "Entity | P&L | (Unit) | (Status) | (Remarks)" starting on column 0 (EOD)
    if (startColIdx === 0 && maxCols >= 2 && !col0IsDate && col1IsNum) {
      const mapped = matrix
        .map((r) => {
          const num = parseExcelNumericValue(r[1] ?? '');
          const ent = (r[0] ?? '').trim();
          if (!ent || num === null) return null;
          const c2 = (r[2] ?? '').trim();
          const c3 = (r[3] ?? '').trim();
          if (isCurrencyCell(c2)) {
            const stAt3 = isStatusCell(c3);
            return {
              dateRaw: newPnlDate,
              entity: ent,
              unit: normalizeCurrencyUnit(c2, newPnlUnit),
              status: stAt3 ? normalizeBatchStatus(c3, newPnlStatus) : newPnlStatus,
              pnlToday: num * unitMultiplier,
              remarks: stAt3 ? (r[4] ?? '').trim() : c3,
            };
          }
          const stAt2 = isStatusCell(c2);
          return {
            dateRaw: newPnlDate,
            entity: ent,
            unit: newPnlUnit,
            status: stAt2 ? normalizeBatchStatus(c2, newPnlStatus) : newPnlStatus,
            pnlToday: num * unitMultiplier,
            remarks: stAt2 ? c3 : c2,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (mapped.length > 0) {
        setUndoSnapshot(priorSnapshot);
        const count = onAddPnlBatch(newPnlDate, newPnlStatus, mapped);
        return {
          message: `Updated/added ${count} entries for ${newPnlDate}.`,
        };
      }
    }

    // Smart detection for legacy "Date | Entity | Status | P&L | Remarks" pasted at col 0
    if (startColIdx === 0 && col0IsDate && maxCols >= 4 && isStatusCell(first[2] ?? '')) {
      const mapped = matrix
        .map((r) => {
          const num = parseExcelNumericValue(r[3] ?? '');
          const ent = (r[1] ?? '').trim();
          if (!ent || num === null) return null;
          return {
            dateRaw: (r[0] ?? '').trim() || newPnlDate,
            entity: ent,
            unit: newPnlUnit,
            status: normalizeBatchStatus(r[2] ?? '', newPnlStatus),
            pnlToday: num * unitMultiplier,
            remarks: (r[4] ?? '').trim(),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (mapped.length > 0) {
        setUndoSnapshot(priorSnapshot);
        const count = onAddPnlBatch(newPnlDate, newPnlStatus, mapped);
        return {
          message: `Updated/added ${count} entries matching Date, Entity & Status.`,
        };
      }
    }

    // Detect legacy 5-column positional paste without Unit: "Date | Entity | P&L | Status | Remarks"
    const legacyNoUnitAtCol3 =
      startColIdx <= 3 &&
      matrix.some((r) => {
        const offsetForCol3 = 3 - startColIdx;
        const c3 = r[offsetForCol3] ?? '';
        return c3.trim() !== '' && isStatusCell(c3) && !isCurrencyCell(c3);
      });

    const activeColKeys = legacyNoUnitAtCol3
      ? (['date', 'entity', 'pnlToday', 'status', 'remarks'] as const)
      : colKeys;

    const updates: Array<{
      id: string;
      patch: Partial<
        Pick<
          PnlRecord,
          'dateKey' | 'dateLabel' | 'pnlToday' | 'unit' | 'status' | 'remarks' | 'entity'
        >
      >;
    }> = [];
    const inserts: Array<{
      dateRaw: string;
      entity: string;
      status: PnlStatusType;
      pnlToday: number;
      unit: CurrencyCode;
      remarks: string;
    }> = [];

    for (let rOffset = 0; rOffset < matrix.length; rOffset++) {
      const targetIdx = startVisibleRowIdx + rOffset;
      const srcRow = matrix[rOffset];

      if (targetIdx < visibleRows.length) {
        const existing = visibleRows[targetIdx];
        const patch: Partial<
          Pick<
            PnlRecord,
            'dateKey' | 'dateLabel' | 'pnlToday' | 'unit' | 'status' | 'remarks' | 'entity'
          >
        > = {};

        for (let cOffset = 0; cOffset < srcRow.length; cOffset++) {
          const targetColIdx = startColIdx + cOffset;
          if (targetColIdx >= activeColKeys.length) break;
          const key = activeColKeys[targetColIdx];
          const val = (srcRow[cOffset] ?? '').trim();
          if (key === 'date') {
            const parsed = parseEodDate(val);
            if (parsed) {
              patch.dateKey = parsed.dateKey;
              patch.dateLabel = parsed.dateLabel;
            }
          } else if (key === 'entity') {
            if (val) patch.entity = val;
          } else if (key === 'pnlToday') {
            const num = parseExcelNumericValue(val);
            if (num !== null) patch.pnlToday = num * unitMultiplier;
          } else if (key === 'unit') {
            if (val) patch.unit = normalizeCurrencyUnit(val, existing.unit ?? 'USD');
          } else if (key === 'status') {
            patch.status = normalizeBatchStatus(val, existing.status);
          } else if (key === 'remarks') {
            patch.remarks = val;
          }
        }

        if (Object.keys(patch).length > 0) {
          updates.push({ id: existing.id, patch });
        }
      } else {
        // Append rows below the bottom of the current table
        let dateRaw = newPnlDate;
        let entity = newPnlEntity === '__CUSTOM__' ? customPnlEntity.trim() : newPnlEntity;
        let pnlToday: number | null = null;
        let unit: CurrencyCode = newPnlUnit;
        let status: PnlStatusType = newPnlStatus;
        let remarks = '';

        for (let cOffset = 0; cOffset < srcRow.length; cOffset++) {
          const targetColIdx = startColIdx + cOffset;
          if (targetColIdx >= activeColKeys.length) break;
          const key = activeColKeys[targetColIdx];
          const val = (srcRow[cOffset] ?? '').trim();
          if (key === 'date' && val) dateRaw = val;
          else if (key === 'entity' && val) entity = val;
          else if (key === 'pnlToday') {
            const num = parseExcelNumericValue(val);
            if (num !== null) pnlToday = num * unitMultiplier;
          } else if (key === 'unit' && val) unit = normalizeCurrencyUnit(val, unit);
          else if (key === 'status') status = normalizeBatchStatus(val, status);
          else if (key === 'remarks') remarks = val;
        }

        if (pnlToday !== null && entity && parseEodDate(dateRaw)) {
          inserts.push({ dateRaw, entity, status, pnlToday, unit, remarks });
        }
      }
    }

    if (updates.length === 0 && inserts.length === 0) return null;

    setUndoSnapshot(priorSnapshot);
    const { updatedCount, insertedCount } = onBatchPatchPnlRecords(updates, inserts);
    const parts: string[] = [];
    if (updatedCount > 0) parts.push(`replaced ${updatedCount} row${updatedCount === 1 ? '' : 's'}`);
    if (insertedCount > 0) parts.push(`added ${insertedCount} row${insertedCount === 1 ? '' : 's'}`);
    return { message: `Grid updated: ${parts.join(', ')}.` };
  };

  const handleGridCellPaste = (
    e: React.ClipboardEvent<HTMLInputElement | HTMLSelectElement>,
    visibleRowIdx: number,
    colIdx: number,
    visibleRows: PnlRecord[]
  ) => {
    const clip = e.clipboardData.getData('text/plain');
    if (!clip) return;
    const isMultiCell = clip.includes('\t') || clip.includes('\n') || clip.includes('\r');

    if (!isMultiCell) {
      // Handle single Excel-formatted numeric paste like "5,139,949,598.04" or "(12.50)"
      if (colIdx === 2) {
        const num = parseExcelNumericValue(clip);
        if (num !== null && visibleRows[visibleRowIdx]) {
          e.preventDefault();
          onUpdatePnlRecord(visibleRows[visibleRowIdx].id, {
            pnlToday: num * unitMultiplier,
          });
        }
      } else if (colIdx === 3 && visibleRows[visibleRowIdx]) {
        e.preventDefault();
        onUpdatePnlRecord(visibleRows[visibleRowIdx].id, {
          unit: normalizeCurrencyUnit(clip, visibleRows[visibleRowIdx].unit ?? 'USD'),
        });
      }
      return;
    }

    e.preventDefault();
    const res = applyExcelPasteToLedger(clip, visibleRowIdx, colIdx, visibleRows);
    if (res) {
      setPnlFormError(null);
      setPnlFormFeedback(res.message);
    } else {
      setPnlFormError('Could not detect valid P&L cells from clipboard.');
    }
  };

  const handlePasteFromClipboardBtn = async (visibleRows: PnlRecord[]) => {
    setPnlFormError(null);
    setPnlFormFeedback(null);
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      try {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          const res = applyExcelPasteToLedger(text, 0, 0, visibleRows);
          if (res) {
            setPnlFormFeedback(res.message);
            return;
          }
        }
      } catch {
        // Fallback to inline paste box when clipboard read permission is blocked
      }
    }
    setShowPasteBox(true);
  };

  const openManualPnlTab = () => {
    setActiveWorkspaceTab('pnl');
    setTimeout(() => {
      manualPnlDateRef.current?.focus();
    }, 100);
  };

  const sortedDates = Array.from(new Set(records.map((r) => r.dateKey))).sort();
  const firstLabel =
    records.find((r) => r.dateKey === sortedDates[0])?.dateLabel ?? '-';
  const lastLabel =
    records.find((r) => r.dateKey === sortedDates[sortedDates.length - 1])?.dateLabel ??
    '-';

  const filteredPnlRows = records
    .filter((row) => {
      if (pnlFilterEntity !== 'ALL' && row.entity !== pnlFilterEntity) return false;
      if (pnlFilterStatus !== 'ALL' && row.status !== pnlFilterStatus) return false;
      if (pnlSearchQuery.trim()) {
        const q = pnlSearchQuery.trim().toLowerCase();
        const matches =
          row.dateLabel.toLowerCase().includes(q) ||
          row.dateKey.toLowerCase().includes(q) ||
          row.entity.toLowerCase().includes(q) ||
          row.remarks.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  const parsedSinglePreview =
    newPnlAmount.trim() !== '' && Number.isFinite(Number(newPnlAmount.replace(/,/g, '')))
      ? Number(newPnlAmount.replace(/,/g, '')) * unitMultiplier
      : null;

  const workspaceTabs: Array<{
    id: DataWorkspaceTab;
    label: string;
    meta?: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'import', label: 'Import Excel', icon: UploadCloud },
    { id: 'pnl', label: 'P&L Entries', meta: `${records.length}`, icon: PenLine },
    {
      id: 'market',
      label: 'Spot Prices & FX',
      meta: `${priceRows.length}d`,
      icon: LineChart,
    },
    {
      id: 'limits',
      label: 'Risk Limits',
      meta: `${entitySummaries.length}`,
      icon: ShieldAlert,
    },
  ];

  const sourceLabel = isSampleData
    ? 'Sample Dataset'
    : fileName || 'Manual Entry';

  return (
    <div className="space-y-5">
      {/* Compact Workspace Navigation & Dataset Context Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm px-4 py-3 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div
          role="tablist"
          aria-label="Data Input Sections"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/70"
        >
          {workspaceTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeWorkspaceTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setActiveWorkspaceTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#00A19C]' : 'text-slate-400'}`} />
                <span>{tab.label}</span>
                {tab.meta && (
                  <span
                    className={`text-[11px] font-medium tabular-nums ${
                      active ? 'text-slate-500' : 'text-slate-400'
                    }`}
                  >
                    · {tab.meta}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between xl:justify-end gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span className="font-semibold text-slate-800 truncate max-w-[180px]" title={sourceLabel}>
              {sourceLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {firstLabel} – {lastLabel}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onResetToSample}
              disabled={isSampleData}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Sample
            </button>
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
                  fxTabName,
                  entityLimits,
                  entityLimitUnits
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#007A76] bg-[#E6F6F5] hover:bg-[#d2efed] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Template
            </button>
            <button
              type="button"
              onClick={onNavigateDashboard}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Dashboard
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: IMPORT EXCEL & DATABRICKS */}
      {activeWorkspaceTab === 'import' && (
        <div className="space-y-4 sm:space-y-5">
          {lakebase && (
            <LakebaseSyncCard
              status={lakebase.status}
              syncState={lakebase.syncState}
              lastSavedAt={lakebase.lastSavedAt}
              lastSavedBy={lakebase.lastSavedBy}
              errorMessage={lakebase.errorMessage}
              onPullLatest={lakebase.onPullLatest}
              onPushCurrent={lakebase.onPushCurrent}
              busy={lakebase.busy}
            />
          )}
          {onDatabricksSynced && (
            <DatabricksSyncCard onSynced={onDatabricksSynced} />
          )}
          <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-6 space-y-4 sm:space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Import Excel Workbook
                </h2>
                <InfoTip
                  text={`Reads P&L from "${targetTabName}" (B3+) and Spot Prices + FX (USD/CAD, USD/MYR) from "${priceTabName}" (A2+).`}
                />
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Upload your multi-tab EOD workbook to update P&amp;L, market prices, and FX rates together.
              </p>
            </div>

            <button
              type="button"
              onClick={openManualPnlTab}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PenLine className="w-3.5 h-3.5 text-[#00A19C]" />
              Enter P&amp;L Manually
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
            className={`border-2 border-dashed rounded-2xl py-12 px-6 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-[#00A19C] bg-[#E6F6F5]/70'
                : 'border-slate-300 hover:border-[#00A19C] bg-slate-50/60 hover:bg-[#E6F6F5]/25'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xlsm,.csv"
              onChange={handleBrowseChange}
              className="hidden"
            />
            <div className="mx-auto w-12 h-12 rounded-xl bg-white border border-slate-200 shadow-xs flex items-center justify-center text-[#00A19C] mb-3">
              <UploadCloud className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-slate-800">
              Drop Excel file here, or click to browse
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Supports .xlsx, .xlsm, and .csv · Download the template above if starting fresh
            </p>
          </div>

          {parseError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {!parseError && parseWarnings.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                {parseWarnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {priceParseMessage && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-700">
              <AlertCircle className="w-4 h-4 text-slate-500 shrink-0" />
              <span>{priceParseMessage}</span>
            </div>
          )}

          {!parseError && !isSampleData && fileName && (
            <div className="p-3.5 rounded-xl bg-[#E6F6F5] border border-[#00A19C]/30 flex flex-wrap items-center justify-between gap-4 text-xs text-[#004E4B]">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#00A19C] shrink-0" />
                <span>
                  Loaded <strong>{fileName}</strong> · {records.length} P&amp;L rows · {priceRows.length} Price days · {historicalFxRows.length} FX days
                </span>
              </div>
              <button
                type="button"
                onClick={onNavigateDashboard}
                className="inline-flex items-center gap-1 font-semibold text-[#007A76] hover:text-[#004E4B] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Dashboard
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Optional Sheet Name Mapping (Collapsed by default unless workbook uploaded) */}
          <div className="pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowSheetMapping((v) => !v)}
              className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <span>Worksheet Tab Names</span>
              <span className="font-normal text-slate-400">
                ({targetTabName} · {priceTabName} · {fxTabName})
              </span>
              {showSheetMapping ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>

            {showSheetMapping && (
              <div className="mt-4 space-y-4">
                <form
                  onSubmit={handleApplyTabs}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
                >
                  <div>
                    <label
                      htmlFor="target-tab-input"
                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                    >
                      P&amp;L Sheet
                    </label>
                    <input
                      id="target-tab-input"
                      type="text"
                      value={tabDraft}
                      onChange={(e) => setTabDraft(e.target.value)}
                      placeholder="Consolidated"
                      className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="price-tab-input"
                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                    >
                      Spot Price Sheet
                    </label>
                    <input
                      id="price-tab-input"
                      type="text"
                      value={priceTabDraft}
                      onChange={(e) => setPriceTabDraft(e.target.value)}
                      placeholder="Price Data"
                      className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="fx-tab-input"
                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                    >
                      Historical FX Sheet
                    </label>
                    <input
                      id="fx-tab-input"
                      type="text"
                      value={fxTabDraft}
                      onChange={(e) => setFxTabDraft(e.target.value)}
                      placeholder="FX Data"
                      className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                    />
                  </div>
                  <div>
                    <button
                      type="submit"
                      className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Apply Tabs
                    </button>
                  </div>
                </form>

                {availableSheets.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500 mb-1.5">
                      Detected Sheets (click to load as P&amp;L tab):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {availableSheets.map((sheet) => {
                        const isPnlTab =
                          sheet.toLowerCase() === targetTabName.toLowerCase();
                        const isPriceTab =
                          sheet.toLowerCase() === priceTabName.toLowerCase();
                        const isFxTab =
                          sheet.toLowerCase() === fxTabName.toLowerCase();
                        return (
                          <button
                            key={sheet}
                            type="button"
                            onClick={() => onTargetTabChange(sheet)}
                            className={`px-2.5 py-1 text-xs rounded-lg border transition-colors cursor-pointer ${
                              isPnlTab
                                ? 'bg-[#00A19C] text-white border-[#00A19C] font-semibold'
                                : isPriceTab || isFxTab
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
              </div>
            )}
          </div>
        </section>
        </div>
      )}

      {/* TAB 2: P&L ENTRIES (UNIFIED EXCEL-PASTEABLE GRID) */}
      {activeWorkspaceTab === 'pnl' && (() => {
        const visibleRows = filteredPnlRows.slice(0, pnlVisibleLimit);
        const showEqCol =
          currency !== 'USD' ||
          records.some((r) => (r.unit ?? 'USD') !== currency);
        return (
          <section
            id="manual-pnl-entry-section"
            className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-6 space-y-4 sm:space-y-5"
          >
            {/* Section Header */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900">
                    P&amp;L Data Grid
                  </h2>
                  <InfoTip text="Click any cell in the table below to edit directly (each row reports in USD, MYR, or CAD), or press Ctrl+V / Cmd+V to paste an Excel range." />
                </div>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {records.length} stored records · {knownEntities.length} entities · {firstLabel} – {lastLabel}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Input Scale Switch (Exact vs Millions) */}
                <div
                  className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70"
                  title="Choose whether numbers entered or pasted are Exact values or in Millions (Mil)"
                >
                  <button
                    type="button"
                    onClick={() => setEntryScale('EXACT')}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      entryScale === 'EXACT'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Exact
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryScale('MIL')}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      entryScale === 'MIL'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Mil
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handlePasteFromClipboardBtn(visibleRows)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-[#00A19C]" />
                  Paste Excel Range
                </button>

                {undoSnapshot && (
                  <button
                    type="button"
                    onClick={() => {
                      onRestorePnlRecords(undoSnapshot);
                      setUndoSnapshot(null);
                      setPnlFormFeedback('Reverted last paste.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Undo Paste
                  </button>
                )}

                {confirmClearPnl ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setUndoSnapshot(records);
                        onClearPnlRecords();
                        setConfirmClearPnl(false);
                        setPnlFormFeedback('Cleared all P&L rows.');
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Confirm Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearPnl(false)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={records.length === 0}
                    onClick={() => setConfirmClearPnl(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-600 border border-slate-200 rounded-xl hover:bg-red-50/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear All
                  </button>
                )}
              </div>
            </div>

            {/* Compact 1-Row Quick Add */}
            <form onSubmit={handleAddPnlSingleSubmit} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                <div className="lg:col-span-2">
                  <label
                    htmlFor="manual-pnl-date"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    EOD Date
                  </label>
                  <input
                    ref={manualPnlDateRef}
                    id="manual-pnl-date"
                    type="text"
                    value={newPnlDate}
                    onChange={(e) => setNewPnlDate(e.target.value)}
                    placeholder="05-Dec"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                  />
                </div>

                <div className="lg:col-span-2">
                  <label
                    htmlFor="manual-pnl-entity"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Entity
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      id="manual-pnl-entity"
                      value={newPnlEntity}
                      onChange={(e) => setNewPnlEntity(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                    >
                      {knownEntities.map((ent) => (
                        <option key={ent} value={ent}>
                          {ent}
                        </option>
                      ))}
                      <option value="__CUSTOM__">+ Custom...</option>
                    </select>
                    {newPnlEntity === '__CUSTOM__' && (
                      <input
                        type="text"
                        value={customPnlEntity}
                        onChange={(e) => setCustomPnlEntity(e.target.value)}
                        placeholder="Code"
                        aria-label="Custom Trading Entity"
                        className="w-20 px-2 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                      />
                    )}
                  </div>
                </div>

                <div className="lg:col-span-2">
                  <label
                    htmlFor="manual-pnl-amount"
                    className="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    <span>P&amp;L ({scaleLabel})</span>
                    {parsedSinglePreview !== null && (
                      <span className="text-[#007A76] tabular-nums font-semibold">
                        {formatCurrency(parsedSinglePreview, true, newPnlUnit, UNIT_FX_RATES)}
                      </span>
                    )}
                  </label>
                  <input
                    id="manual-pnl-amount"
                    type="number"
                    step="any"
                    value={newPnlAmount}
                    onChange={(e) => setNewPnlAmount(e.target.value)}
                    placeholder={entryScale === 'MIL' ? 'e.g. 195.20' : 'e.g. 195200000'}
                    className="w-full px-3 py-2 text-xs text-right tabular-nums bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                  />
                </div>

                <div className="lg:col-span-1">
                  <label
                    htmlFor="manual-pnl-unit"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Unit
                  </label>
                  <select
                    id="manual-pnl-unit"
                    value={newPnlUnit}
                    onChange={(e) => setNewPnlUnit(e.target.value as CurrencyCode)}
                    className="w-full px-2 py-2 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                  >
                    <option value="USD">USD</option>
                    <option value="MYR">MYR</option>
                    <option value="CAD">CAD</option>
                  </select>
                </div>

                <div className="lg:col-span-2">
                  <label
                    htmlFor="manual-pnl-status"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Status
                  </label>
                  <select
                    id="manual-pnl-status"
                    value={newPnlStatus}
                    onChange={(e) => setNewPnlStatus(e.target.value as PnlStatusType)}
                    className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                  >
                    <option value="Realized">Realized</option>
                    <option value="Unrealized">Unrealized</option>
                  </select>
                </div>

                <div className="lg:col-span-3 flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <label
                      htmlFor="manual-pnl-remarks"
                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                    >
                      Remarks
                    </label>
                    <input
                      id="manual-pnl-remarks"
                      type="text"
                      value={newPnlRemarks}
                      onChange={(e) => setNewPnlRemarks(e.target.value)}
                      placeholder="Optional note"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Row
                  </button>
                </div>
              </div>

              {pnlFormError && (
                <p className="text-xs text-red-600 font-medium">{pnlFormError}</p>
              )}
              {pnlFormFeedback && (
                <p className="text-xs text-[#007A76] font-medium flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {pnlFormFeedback}
                </p>
              )}
            </form>

            {showPasteBox && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    Paste Excel Range (replaces matching entries in grid below)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPasteBox(false);
                      setPasteBoxText('');
                    }}
                    className="text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={pasteBoxText}
                  onChange={(e) => setPasteBoxText(e.target.value)}
                  onPaste={(e) => {
                    const clip = e.clipboardData.getData('text/plain');
                    if (clip) {
                      e.preventDefault();
                      const res = applyExcelPasteToLedger(clip, 0, 0, visibleRows);
                      if (res) {
                        setPnlFormError(null);
                        setPnlFormFeedback(res.message);
                        setShowPasteBox(false);
                        setPasteBoxText('');
                      }
                    }
                  }}
                  placeholder="Paste copied Excel cells here (Ctrl+V / Cmd+V)..."
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const res = applyExcelPasteToLedger(pasteBoxText, 0, 0, visibleRows);
                      if (res) {
                        setPnlFormError(null);
                        setPnlFormFeedback(res.message);
                        setShowPasteBox(false);
                        setPasteBoxText('');
                      }
                    }}
                    disabled={!pasteBoxText.trim()}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg cursor-pointer"
                  >
                    Apply to Grid
                  </button>
                </div>
              </div>
            )}

            {/* Filter Strip + Unified Editable Excel-Pasteable Grid */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter P&L table by entity"
                    value={pnlFilterEntity}
                    onChange={(e) => {
                      setPnlFilterEntity(e.target.value);
                      setPnlVisibleLimit(50);
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#00A19C]"
                  >
                    <option value="ALL">All Entities</option>
                    {knownEntities.map((ent) => (
                      <option key={ent} value={ent}>
                        {ent}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter P&L table by status"
                    value={pnlFilterStatus}
                    onChange={(e) => {
                      setPnlFilterStatus(e.target.value);
                      setPnlVisibleLimit(50);
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#00A19C]"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="Realized">Realized</option>
                    <option value="Unrealized">Unrealized</option>
                  </select>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={pnlSearchQuery}
                      onChange={(e) => {
                        setPnlSearchQuery(e.target.value);
                        setPnlVisibleLimit(50);
                      }}
                      placeholder="Search date or remarks..."
                      className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg w-52 focus:outline-none focus:bg-white focus:border-[#00A19C]"
                    />
                  </div>
                </div>

                <span className="text-[11px] text-slate-500 tabular-nums">
                  Click any cell to edit or press <strong className="text-slate-700">Ctrl+V</strong> to paste Excel range · Showing {visibleRows.length} of {filteredPnlRows.length}
                </span>
              </div>

              <datalist id="pnl-grid-entity-options">
                {knownEntities.map((ent) => (
                  <option key={ent} value={ent} />
                ))}
              </datalist>

              <div className="overflow-x-auto max-h-[460px] border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 z-10">
                    <tr>
                      <th className="py-2.5 px-2.5 text-center w-9 text-slate-400">#</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap">EOD</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap">Entity</th>
                      <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                        P&amp;L Today ({scaleLabel})
                      </th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap">Unit</th>
                      {showEqCol && (
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          {currency} Eq.
                        </th>
                      )}
                      <th className="py-2.5 px-2.5 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-2.5">Remarks</th>
                      <th className="py-2.5 px-2.5 text-right w-9" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {visibleRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={showEqCol ? 9 : 8}
                          className="py-10 text-center text-slate-500"
                        >
                          No P&amp;L rows found. Add a row above, click <strong>Paste Excel Range</strong>, or upload an Excel file.
                        </td>
                      </tr>
                    ) : (
                      visibleRows.map((row, rowIdx) => {
                        const rowUnit: CurrencyCode = row.unit ?? 'USD';
                        const convertedPnl = convertRecordAmountForDate(
                          row.pnlToday,
                          rowUnit,
                          currency,
                          row.dateKey,
                          fxRates,
                          historicalFxRows
                        );
                        const fromRate =
                          rowUnit === 'USD'
                            ? 1
                            : getFxRateForDate(row.dateKey, rowUnit, fxRates, historicalFxRows);
                        const toRate =
                          currency === 'USD'
                            ? 1
                            : getFxRateForDate(row.dateKey, currency, fxRates, historicalFxRows);

                        return (
                          <tr key={row.id} className="hover:bg-slate-50/80">
                            <td className="py-1.5 px-2.5 text-center text-[11px] text-slate-400 tabular-nums select-none">
                              {rowIdx + 1}
                            </td>
                            <td className="py-1.5 px-2 w-24 whitespace-nowrap">
                              <GridCommitInput
                                value={row.dateLabel}
                                ariaLabel={`EOD date row ${rowIdx + 1}`}
                                onPaste={(e) => handleGridCellPaste(e, rowIdx, 0, visibleRows)}
                                onCommit={(val) => {
                                  const parsed = parseEodDate(val);
                                  if (!parsed) return false;
                                  onUpdatePnlRecord(row.id, {
                                    dateKey: parsed.dateKey,
                                    dateLabel: parsed.dateLabel,
                                  });
                                  return true;
                                }}
                                className="w-24 px-2 py-1 text-xs text-slate-700 font-medium tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C]"
                              />
                            </td>
                            <td className="py-1.5 px-2 w-28 whitespace-nowrap">
                              <GridCommitInput
                                value={row.entity}
                                list="pnl-grid-entity-options"
                                ariaLabel={`Entity row ${rowIdx + 1}`}
                                onPaste={(e) => handleGridCellPaste(e, rowIdx, 1, visibleRows)}
                                onCommit={(val) => {
                                  const trimmed = val.trim();
                                  if (!trimmed) return false;
                                  onUpdatePnlRecord(row.id, { entity: trimmed });
                                  return true;
                                }}
                                className="w-28 px-2 py-1 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C]"
                              />
                              {(row.desk || row.strategy || row.physicalPaper) && (
                                <span
                                  className="block mt-0.5 text-[10px] text-slate-400 truncate max-w-[112px]"
                                  title={[row.company, row.desk, row.strategy, row.physicalPaper]
                                    .filter(Boolean)
                                    .join(' · ')}
                                >
                                  {[row.desk, row.strategy, row.physicalPaper]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-2 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                  {formatCurrency(row.pnlToday, true, rowUnit, UNIT_FX_RATES)}
                                </span>
                                <ScaledNumberInput
                                  value={row.pnlToday}
                                  scale={unitMultiplier}
                                  decimals={2}
                                  min={-1e15}
                                  ariaLabel={`${row.entity} P&L ${rowUnit} (${scaleLabel}) on ${row.dateLabel}`}
                                  onPaste={(e) => handleGridCellPaste(e, rowIdx, 2, visibleRows)}
                                  onCommit={(val) => onUpdatePnlRecord(row.id, { pnlToday: val })}
                                  className={`w-36 px-2 py-1 text-xs text-right tabular-nums font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C] ${
                                    row.pnlToday < 0 ? 'text-red-600' : 'text-slate-900'
                                  }`}
                                />
                              </div>
                            </td>
                            <td className="py-1.5 px-2 whitespace-nowrap">
                              <select
                                aria-label={`Unit for ${row.entity} on ${row.dateLabel}`}
                                value={rowUnit}
                                onPaste={(e) => handleGridCellPaste(e, rowIdx, 3, visibleRows)}
                                onChange={(e) =>
                                  onUpdatePnlRecord(row.id, {
                                    unit: e.target.value as CurrencyCode,
                                  })
                                }
                                className="px-2 py-1 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C]"
                              >
                                <option value="USD">USD</option>
                                <option value="MYR">MYR</option>
                                <option value="CAD">CAD</option>
                              </select>
                            </td>
                            {showEqCol && (
                              <td
                                title={`${formatCurrency(convertedPnl, false, currency, UNIT_FX_RATES)} (${rowUnit} ${fromRate.toFixed(4)} → ${currency} ${toRate.toFixed(4)})`}
                                className={`py-1.5 px-2.5 text-right whitespace-nowrap tabular-nums font-medium ${
                                  convertedPnl < 0 ? 'text-red-600' : 'text-slate-700'
                                }`}
                              >
                                {formatCurrency(convertedPnl, true, currency, UNIT_FX_RATES)}
                              </td>
                            )}
                            <td className="py-1.5 px-2 whitespace-nowrap">
                              <select
                                aria-label={`Status for ${row.entity} on ${row.dateLabel}`}
                                value={row.status}
                                onPaste={(e) => handleGridCellPaste(e, rowIdx, 4, visibleRows)}
                                onChange={(e) =>
                                  onUpdatePnlRecord(row.id, {
                                    status: e.target.value as PnlStatusType,
                                  })
                                }
                                className="px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C]"
                              >
                                <option value="Realized">Realized</option>
                                <option value="Unrealized">Unrealized</option>
                              </select>
                            </td>
                            <td className="py-1.5 px-2 min-w-[180px]">
                              <input
                                type="text"
                                aria-label={`Remarks for ${row.entity} on ${row.dateLabel}`}
                                value={row.remarks}
                                onPaste={(e) => handleGridCellPaste(e, rowIdx, 5, visibleRows)}
                                onChange={(e) =>
                                  onUpdatePnlRecord(row.id, { remarks: e.target.value })
                                }
                                placeholder="Add remark..."
                                className="w-full px-2 py-1 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C]"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onDeletePnlRecord(row.id)}
                                className="p-1 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                                title={`Delete ${row.entity} (${row.dateLabel})`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {filteredPnlRows.length > pnlVisibleLimit && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setPnlVisibleLimit((n) => n + 50)}
                    className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    Show 50 more ({filteredPnlRows.length - pnlVisibleLimit} remaining)
                  </button>
                </div>
              )}
            </div>
          </section>
        );
      })()}

      {/* TAB 3: SPOT PRICES & FX */}
      {activeWorkspaceTab === 'market' && (
        <section
          id="spot-price-input-section"
          className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-6 space-y-4 sm:space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70 self-start">
              <button
                type="button"
                onClick={() => setMarketSubTab('prices')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  marketSubTab === 'prices'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LineChart className="w-3.5 h-3.5 text-[#00A19C]" />
                Spot Prices ({priceColumns.length})
              </button>
              <button
                type="button"
                onClick={() => setMarketSubTab('fx')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  marketSubTab === 'fx'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Coins className="w-3.5 h-3.5 text-[#00A19C]" />
                Historical FX ({historicalFxRows.length})
              </button>
            </div>

            {marketSubTab === 'prices' ? (
              <div className="flex items-center gap-2">
                {showAddColumn ? (
                  <form onSubmit={handleAddColSubmit} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newColHeader}
                      onChange={(e) => setNewColHeader(e.target.value)}
                      placeholder="e.g. TTF (USD/MMBtu)"
                      autoFocus
                      className="w-52 px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddColumn(false)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowAddColumn(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Benchmark Column
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onResetFxRates}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset FX
              </button>
            )}
          </div>

          {marketSubTab === 'prices' ? (
            <div className="space-y-4">
              <form onSubmit={handleAddRowSubmit} className="space-y-2">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-28">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      EOD Date
                    </label>
                    <input
                      type="text"
                      value={newPriceDate}
                      onChange={(e) => setNewPriceDate(e.target.value)}
                      placeholder="06-Dec"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                    />
                  </div>

                  {priceColumns.map((col) => (
                    <div key={col.key} className="w-36">
                      <label
                        className="block text-[11px] font-semibold text-slate-600 mb-1 truncate"
                        title={col.key}
                      >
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
                        className="w-full px-3 py-2 text-xs text-right tabular-nums bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                      />
                    </div>
                  ))}

                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Save Date
                  </button>
                </div>
                {priceFormError && (
                  <p className="text-xs text-red-600 font-medium">{priceFormError}</p>
                )}
              </form>

              <div className="overflow-x-auto max-h-[380px] border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 z-10">
                    <tr>
                      <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                      {priceColumns.map((col) => (
                        <th
                          key={col.key}
                          className="py-2.5 px-3 text-right whitespace-nowrap"
                        >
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
                            <td
                              key={col.key}
                              className="py-2 px-3 text-right whitespace-nowrap"
                            >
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
            </div>
          ) : (
            (() => {
              const latestFx = getLatestFxRates(historicalFxRows, fxRates);
              const latestFxRow =
                historicalFxRows.length > 0
                  ? historicalFxRows
                      .slice()
                      .sort((a, b) => b.dateKey.localeCompare(a.dateKey))[0]
                  : null;

              return (
                <div className="space-y-5">
                  {fxParseMessage && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-700">
                      <AlertCircle className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>{fxParseMessage}</span>
                    </div>
                  )}

                  {/* Fallback FX + Latest summary */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                    <div>
                      <label
                        htmlFor="fx-rate-myr"
                        className="block text-[11px] font-semibold text-slate-600 mb-1"
                      >
                        Fallback USD / MYR (1 USD =)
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
                        className="w-full px-3 py-2 text-xs font-semibold text-right tabular-nums bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="fx-rate-cad"
                        className="block text-[11px] font-semibold text-slate-600 mb-1"
                      >
                        Fallback USD / CAD (1 USD =)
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
                        className="w-full px-3 py-2 text-xs font-semibold text-right tabular-nums bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                      />
                    </div>

                    <div className="text-xs text-slate-500 pb-2 tabular-nums">
                      {latestFxRow ? (
                        <span>
                          Latest ({latestFxRow.dateLabel}):{' '}
                          <strong className="text-slate-900">
                            {latestFx.MYR.toFixed(4)} MYR
                          </strong>{' '}
                          / <strong className="text-slate-900">{latestFx.CAD.toFixed(4)} CAD</strong>
                        </span>
                      ) : (
                        <span>Fallback rates apply to all dates.</span>
                      )}
                    </div>
                  </div>

                  {/* Add Historical FX Date */}
                  <div className="pt-4 border-t border-slate-100">
                    <form onSubmit={handleAddFxSubmit} className="space-y-2">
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
                            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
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
                            className="w-full px-3 py-2 text-xs text-right tabular-nums bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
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
                            className="w-full px-3 py-2 text-xs text-right tabular-nums bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                          />
                        </div>
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Save Date
                        </button>
                      </div>
                      {fxFormError && (
                        <p className="text-xs text-red-600 font-medium">{fxFormError}</p>
                      )}
                    </form>
                  </div>

                  {/* Historical FX Table */}
                  <div className="overflow-x-auto max-h-[340px] border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 z-10">
                        <tr>
                          <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            USD / MYR
                          </th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            USD / CAD
                          </th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {historicalFxRows.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-slate-500">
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
                </div>
              );
            })()
          )}
        </section>
      )}

      {/* TAB 4: RISK LIMITS (EMR & GERL) */}
      {activeWorkspaceTab === 'limits' && (
        <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-6 space-y-4 sm:space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Aggregated EMR &amp; GERL
                </h2>
                <InfoTip text="Edit Entity Expected Risk Limits in Millions using each entity's approved currency Unit (USD, MYR, or CAD) and the Group Expected Risk Limit (GERL) ceiling in MYR Billions." />
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Set each entity limit in Millions with its approved currency Unit (USD, MYR, or CAD), and GERL in MYR Billions.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70">
                <button
                  type="button"
                  onClick={() => onGroupLimitModeChange('sum')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    groupLimitMode !== 'custom'
                      ? 'bg-white text-slate-900 shadow-xs'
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
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Custom Group
                </button>
              </div>

              {groupLimitMode === 'custom' ? (
                <div className="inline-flex items-center gap-1.5">
                  <span className="text-xs text-slate-500">Mil:</span>
                  <ScaledNumberInput
                    value={customGroupLimit}
                    scale={1_000_000}
                    decimals={2}
                    ariaLabel="Custom Aggregated EMR (Millions)"
                    onCommit={onCustomGroupLimitChange}
                    className="w-28 px-3 py-1.5 text-xs font-semibold text-right bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C] tabular-nums"
                  />
                  <select
                    aria-label="Custom Group Limit Unit"
                    value={customGroupLimitUnit}
                    onChange={(e) =>
                      onCustomGroupLimitUnitChange(e.target.value as CurrencyCode)
                    }
                    className="px-2.5 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                  >
                    <option value="USD">USD</option>
                    <option value="MYR">MYR</option>
                    <option value="CAD">CAD</option>
                  </select>
                </div>
              ) : (
                <span className="text-xs text-slate-600 tabular-nums">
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
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center pb-5 border-b border-slate-100">
                <div className="lg:col-span-4">
                  <label className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1.5">
                    <span>GERL Ceiling (MYR Bil)</span>
                    <span className="text-[11px] font-normal text-slate-500 tabular-nums">
                      ≈ {formatCurrency(gerlUsd, true, 'USD', UNIT_FX_RATES)}
                    </span>
                  </label>
                  <ScaledNumberInput
                    value={gerlMyr}
                    scale={1_000_000_000}
                    decimals={2}
                    ariaLabel="GERL Ceiling in MYR Billions"
                    onCommit={onGerlMyrChange}
                    className="w-full px-3 py-2 text-xs font-semibold text-right tabular-nums bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#00A19C]"
                  />
                </div>

                <div className="lg:col-span-8">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums mb-2">
                    <span className="font-semibold text-slate-700">
                      Aggregated EMR vs GERL Allocation
                    </span>
                    <span className="text-slate-600">
                      <strong className="text-slate-900">
                        {formatCurrency(sumEntityLimitsDisplay, true, currency, UNIT_FX_RATES)}
                      </strong>{' '}
                      / {formatCurrency(gerlDisplay, true, currency, UNIT_FX_RATES)}{' '}
                      <span aria-hidden="true">·</span>{' '}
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
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${allocBarClass}`}
                      style={{ width: `${Math.min(100, Math.max(0, allocPct))}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">Entity</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Latest P&amp;L</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Max Drawdown</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">
                    Limit (Mil)
                  </th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Unit</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Utilized</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Legroom</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {entitySummaries.map((item) => {
                  const currentLimit =
                    entityLimits[item.entity] ?? getDefaultEntityLimit(item.entity);
                  const limitUnit: CurrencyCode = entityLimitUnits[item.entity] ?? 'USD';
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
                          <span className="ml-1.5 text-[11px] font-medium text-slate-400">
                            · Max Loss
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
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        title={
                          limitUnit !== currency
                            ? `Equivalent in ${currency}: ${formatCurrency(item.mddLimit, true, currency, UNIT_FX_RATES)}`
                            : undefined
                        }
                      >
                        <div className="inline-flex items-center gap-2">
                          {limitUnit !== currency && (
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              ≈ {formatCurrency(item.mddLimit, true, currency, UNIT_FX_RATES)}
                            </span>
                          )}
                          <ScaledNumberInput
                            value={currentLimit}
                            scale={1_000_000}
                            decimals={2}
                            ariaLabel={`${getEntityLimitFullName(item.entity)} for ${item.entity} in ${limitUnit} Millions`}
                            onCommit={(val) => onUpdateEntityLimit(item.entity, val)}
                            className="w-28 px-3 py-1.5 text-xs font-semibold text-right bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C] tabular-nums"
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <select
                          aria-label={`Limit unit for ${item.entity}`}
                          value={limitUnit}
                          onChange={(e) =>
                            onUpdateEntityLimitUnit(
                              item.entity,
                              e.target.value as CurrencyCode
                            )
                          }
                          className="px-2.5 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#00A19C]"
                        >
                          <option value="USD">USD</option>
                          <option value="MYR">MYR</option>
                          <option value="CAD">CAD</option>
                        </select>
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
      )}
    </div>
  );
};
