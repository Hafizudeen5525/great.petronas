import React, { useEffect, useMemo, useState } from 'react';
import { MotionConfig, motion, AnimatePresence } from 'motion/react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  TrendingUp,
  TrendingDown,
  Upload,
  RotateCcw,
  ChevronRight,
  Layers,
  ShieldAlert,
  Menu,
  X,
  SlidersHorizontal,
  Ship,
  MessageSquareText,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  DEFAULT_SAMPLE_PRICE_COLUMNS,
  DEFAULT_SAMPLE_PRICE_ROWS,
  DEFAULT_SAMPLE_RECORDS,
} from './data/sampleData';
import { DEFAULT_SAMPLE_PLL_RECORDS } from './data/samplePllData';
import {
  GroupLimitMode,
  PllStrategyRecord,
  PnlRecord,
  SpotPriceColumn,
  SpotPriceRow,
  StatusFilter,
} from './types/pnl';
import {
  DEFAULT_ENTITY_MDD_LIMITS,
  computeDailySeries,
  computeEntitySummaries,
  computeMddUtilization,
  computeSpotPriceSummaries,
  formatCurrency,
  formatSignedCurrency,
  formatSignedPercent,
  getDefaultEntityLimit,
} from './utils/pnlCalculations';
import {
  parseEodDate,
  parsePriceDataTab,
  parseSpotPriceColumnHeader,
  parseWorkbookTab,
  readWorkbookFromBuffer,
} from './utils/excelParser';
import { parsePllMasterSheet } from './utils/pllParser';
import { GreatLogo } from './components/GreatLogo';
import { InfoTip } from './components/InfoTip';
import { HistoricalPnlCharts } from './components/HistoricalPnlCharts';
import { SpotPriceCards } from './components/SpotPriceCards';
import { EntityLedgerTable } from './components/EntityLedgerTable';
import { DataInputView } from './components/DataInputView';
import { PllDeepDiveView } from './components/PllDeepDiveView';

type ActiveTab = 'dashboard' | 'pll-deep-dive' | 'data-input';

const STORAGE_LIMITS_KEY = 'great_entity_mdd_limits_v1';
const STORAGE_GROUP_MODE_KEY = 'great_group_limit_mode_v1';
const STORAGE_GROUP_CUSTOM_KEY = 'great_custom_group_limit_v1';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const [records, setRecords] = useState<PnlRecord[]>(DEFAULT_SAMPLE_RECORDS);
  const [priceColumns, setPriceColumns] = useState<SpotPriceColumn[]>(
    DEFAULT_SAMPLE_PRICE_COLUMNS
  );
  const [priceRows, setPriceRows] = useState<SpotPriceRow[]>(
    DEFAULT_SAMPLE_PRICE_ROWS
  );

  const [isSampleData, setIsSampleData] = useState<boolean>(true);
  const [fileName, setFileName] = useState<string | null>(null);
  const [workbookRef, setWorkbookRef] = useState<XLSX.WorkBook | null>(null);
  const [targetTabName, setTargetTabName] = useState<string>('Test Template');
  const [priceTabName, setPriceTabName] = useState<string>('Price Data');
  const [availableSheets, setAvailableSheets] = useState<string[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [priceParseMessage, setPriceParseMessage] = useState<string | null>(null);

  const [pllRecords, setPllRecords] = useState<PllStrategyRecord[]>(
    DEFAULT_SAMPLE_PLL_RECORDS
  );
  const [isSamplePll, setIsSamplePll] = useState<boolean>(true);
  const [pllFileName, setPllFileName] = useState<string | null>(null);
  const [pllWorkbookRef, setPllWorkbookRef] = useState<XLSX.WorkBook | null>(null);
  const [pllSheetName, setPllSheetName] = useState<string>('Combined Master Sheet');
  const [pllParseError, setPllParseError] = useState<string | null>(null);

  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  const [entityLimits, setEntityLimits] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_LIMITS_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore storage failure
    }
    return { ...DEFAULT_ENTITY_MDD_LIMITS };
  });

  const [groupLimitMode, setGroupLimitMode] = useState<GroupLimitMode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_GROUP_MODE_KEY);
      if (saved === 'custom' || saved === 'sum') return saved;
    } catch {
      // ignore
    }
    return 'sum';
  });

  const [customGroupLimit, setCustomGroupLimit] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_GROUP_CUSTOM_KEY);
      if (saved) {
        const num = Number(saved);
        if (!Number.isNaN(num) && num > 0) return num;
      }
    } catch {
      // ignore
    }
    return 160_000_000;
  });

  const [isEditingLimitsInline, setIsEditingLimitsInline] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LIMITS_KEY, JSON.stringify(entityLimits));
    } catch {
      // ignore
    }
  }, [entityLimits]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_GROUP_MODE_KEY, groupLimitMode);
      localStorage.setItem(STORAGE_GROUP_CUSTOM_KEY, String(customGroupLimit));
    } catch {
      // ignore
    }
  }, [groupLimitMode, customGroupLimit]);

  const entitySummaries = useMemo(
    () => computeEntitySummaries(records, statusFilter, entityLimits),
    [records, statusFilter, entityLimits]
  );

  const spotPriceSummaries = useMemo(
    () => computeSpotPriceSummaries(priceRows, priceColumns),
    [priceRows, priceColumns]
  );

  const sumOfEntityLimits = useMemo(() => {
    return entitySummaries.reduce((acc, item) => acc + item.mddLimit, 0);
  }, [entitySummaries]);

  const groupEffectiveLimit =
    groupLimitMode === 'sum' ? sumOfEntityLimits : customGroupLimit;

  const activeSeries = useMemo(
    () => computeDailySeries(records, selectedEntity, statusFilter),
    [records, selectedEntity, statusFilter]
  );

  const consolidatedSeries = useMemo(
    () => computeDailySeries(records, null, statusFilter),
    [records, statusFilter]
  );

  const activeScopeMddLimit = useMemo(() => {
    if (selectedEntity) {
      return entityLimits[selectedEntity] ?? getDefaultEntityLimit(selectedEntity);
    }
    return groupEffectiveLimit;
  }, [selectedEntity, entityLimits, groupEffectiveLimit]);

  const activeMddMetrics = useMemo(
    () => computeMddUtilization(activeSeries, activeScopeMddLimit),
    [activeSeries, activeScopeMddLimit]
  );

  const latestActive =
    activeSeries.length > 0 ? activeSeries[activeSeries.length - 1] : null;
  const prevActive =
    activeSeries.length > 1 ? activeSeries[activeSeries.length - 2] : null;

  const latestConsolidated =
    consolidatedSeries.length > 0
      ? consolidatedSeries[consolidatedSeries.length - 1]
      : null;

  const activeEntitySummary = useMemo(
    () => entitySummaries.find((e) => e.entity === selectedEntity) ?? null,
    [entitySummaries, selectedEntity]
  );

  const movementSummary = useMemo(() => {
    const rankedMovers = [...entitySummaries].sort(
      (a, b) => Math.abs(b.dailyChange) - Math.abs(a.dailyChange)
    );
    const biggestMover = rankedMovers[0] ?? null;
    const totalGrossMove = rankedMovers.reduce(
      (acc, item) => acc + Math.abs(item.dailyChange),
      0
    );
    const driverSharePct =
      biggestMover && totalGrossMove > 0
        ? (Math.abs(biggestMover.dailyChange) / totalGrossMove) * 100
        : 0;
    return {
      rankedMovers,
      biggestMover,
      driverSharePct,
    };
  }, [entitySummaries]);

  const displayMover = selectedEntity
    ? activeEntitySummary
    : movementSummary.biggestMover;

  const handleUpdateEntityLimit = (entity: string, limit: number) => {
    setEntityLimits((prev) => ({
      ...prev,
      [entity]: limit,
    }));
  };

  const handleResetLimits = () => {
    setEntityLimits({ ...DEFAULT_ENTITY_MDD_LIMITS });
    setGroupLimitMode('sum');
    setCustomGroupLimit(160_000_000);
  };

  const handleFileSelected = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const wb = readWorkbookFromBuffer(buffer);
      setWorkbookRef(wb);
      setFileName(file.name);
      setAvailableSheets(wb.SheetNames ?? []);

      const pnlResult = parseWorkbookTab(wb, targetTabName);
      setParseWarnings(pnlResult.warnings);
      setParseError(pnlResult.error);

      if (!pnlResult.error && pnlResult.records.length > 0) {
        setRecords(pnlResult.records);
        setIsSampleData(false);
        setSelectedEntity(null);
      }

      const priceResult = parsePriceDataTab(wb, priceTabName);
      if (!priceResult.error && priceResult.rows.length > 0) {
        setPriceColumns(priceResult.columns);
        setPriceRows(priceResult.rows);
        setPriceParseMessage(null);
      } else {
        setPriceParseMessage(
          priceResult.error ?? `Tab "${priceTabName}" not found.`
        );
      }

      // Also auto-parse Combined Master Sheet if included in the uploaded workbook
      const hasPllSheet = (wb.SheetNames ?? []).some(
        (s) => s.trim().toLowerCase() === pllSheetName.trim().toLowerCase()
      );
      if (hasPllSheet) {
        const pllResult = parsePllMasterSheet(wb, pllSheetName);
        if (!pllResult.error && pllResult.records.length > 0) {
          setPllWorkbookRef(wb);
          setPllFileName(file.name);
          setPllRecords(pllResult.records);
          setIsSamplePll(false);
          setPllParseError(null);
        }
      }
    } catch (err) {
      setParseError(
        err instanceof Error
          ? `Unable to read workbook: ${err.message}`
          : 'Unable to read Excel file.'
      );
    }
  };

  const handleUploadPllMasterWorkbook = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const wb = readWorkbookFromBuffer(buffer);
      setPllWorkbookRef(wb);
      setPllFileName(file.name);

      const result = parsePllMasterSheet(wb, pllSheetName);
      setPllParseError(result.error);
      if (!result.error && result.records.length > 0) {
        setPllRecords(result.records);
        setIsSamplePll(false);
      }
    } catch (err) {
      setPllParseError(
        err instanceof Error
          ? `Unable to read PLL workbook: ${err.message}`
          : 'Unable to read PLL Excel file.'
      );
    }
  };

  const handlePllSheetNameChange = (newSheetName: string) => {
    setPllSheetName(newSheetName);
    const activeWb = pllWorkbookRef ?? workbookRef;
    if (!activeWb) return;

    const result = parsePllMasterSheet(activeWb, newSheetName);
    setPllParseError(result.error);
    if (!result.error && result.records.length > 0) {
      setPllRecords(result.records);
      setIsSamplePll(false);
    }
  };

  const handleResetSamplePll = () => {
    setPllRecords(DEFAULT_SAMPLE_PLL_RECORDS);
    setIsSamplePll(true);
    setPllFileName(null);
    setPllWorkbookRef(null);
    setPllSheetName('Combined Master Sheet');
    setPllParseError(null);
  };

  const handleTargetTabChange = (newTab: string) => {
    setTargetTabName(newTab);
    if (!workbookRef) return;

    const result = parseWorkbookTab(workbookRef, newTab);
    setParseWarnings(result.warnings);
    setParseError(result.error);

    if (!result.error && result.records.length > 0) {
      setRecords(result.records);
      setIsSampleData(false);
      setSelectedEntity(null);
    }
  };

  const handlePriceTabChange = (newTab: string) => {
    setPriceTabName(newTab);
    if (!workbookRef) return;

    const priceResult = parsePriceDataTab(workbookRef, newTab);
    if (!priceResult.error && priceResult.rows.length > 0) {
      setPriceColumns(priceResult.columns);
      setPriceRows(priceResult.rows);
      setPriceParseMessage(null);
    } else {
      setPriceParseMessage(priceResult.error);
    }
  };

  const handleUpdatePriceCell = (
    rowId: string,
    colKey: string,
    value: number | null
  ) => {
    setPriceRows((prev) =>
      prev.map((row) =>
        row.id === rowId
          ? { ...row, prices: { ...row.prices, [colKey]: value } }
          : row
      )
    );
  };

  const handleAddPriceRow = (
    dateRaw: string,
    values: Record<string, number | null>
  ) => {
    const parsed = parseEodDate(dateRaw);
    if (!parsed) return;

    setPriceRows((prev) => {
      const existingIdx = prev.findIndex((r) => r.dateKey === parsed.dateKey);
      if (existingIdx !== -1) {
        const updated = [...prev];
        updated[existingIdx] = {
          ...updated[existingIdx],
          prices: { ...updated[existingIdx].prices, ...values },
        };
        return updated;
      }
      return [
        ...prev,
        {
          id: `sp-manual-${parsed.dateKey}-${Date.now()}`,
          dateKey: parsed.dateKey,
          dateLabel: parsed.dateLabel,
          prices: values,
        },
      ].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    });
  };

  const handleDeletePriceRow = (rowId: string) => {
    setPriceRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleAddPriceColumn = (header: string) => {
    const col = parseSpotPriceColumnHeader(header);
    if (
      priceColumns.some(
        (c) => c.key.toLowerCase() === col.key.toLowerCase()
      )
    ) {
      return;
    }
    setPriceColumns((prev) => [...prev, col]);
  };

  const handleResetToSample = () => {
    setRecords(DEFAULT_SAMPLE_RECORDS);
    setPriceColumns(DEFAULT_SAMPLE_PRICE_COLUMNS);
    setPriceRows(DEFAULT_SAMPLE_PRICE_ROWS);
    setIsSampleData(true);
    setFileName(null);
    setWorkbookRef(null);
    setTargetTabName('Test Template');
    setPriceTabName('Price Data');
    setAvailableSheets([]);
    setParseWarnings([]);
    setParseError(null);
    setPriceParseMessage(null);
    setSelectedEntity(null);
  };

  const handleEntityToggle = (entity: string) => {
    setSelectedEntity((prev) => (prev === entity ? null : entity));
  };

  const handleQuickAddSpotPrice = () => {
    setActiveTab('data-input');
    setTimeout(() => {
      document
        .getElementById('spot-price-input-section')
        ?.scrollIntoView({ behavior: 'smooth' });
    }, 80);
  };

  const scopeTitle = selectedEntity
    ? selectedEntity
    : 'PETRONAS Group';

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'pll-deep-dive', label: 'PLL Deep Dive', icon: Ship },
    { id: 'data-input', label: 'Data Input', icon: FileSpreadsheet },
  ];

  const SidebarContent = () => (
    <>
      <div className="p-5 flex items-center justify-between border-b border-slate-800/80">
        <button
          type="button"
          onClick={() => {
            setActiveTab('dashboard');
            setSelectedEntity(null);
            setIsMobileMenuOpen(false);
          }}
          className="flex items-center gap-3 text-left cursor-pointer"
        >
          <GreatLogo className="w-9 h-9 shrink-0" />
          <div>
            <span className="block text-lg font-bold tracking-tight text-white leading-none">
              GREAT
            </span>
            <span className="block text-[11px] text-slate-400 mt-1 leading-none">
              PETRONAS Trading
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-lg"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3.5 py-5 space-y-1.5" aria-label="Main Navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setIsMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#00A19C] text-white shadow-md shadow-[#00A19C]/20'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-800 space-y-3">
        <div className="bg-slate-800/60 rounded-xl p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span>Source</span>
            <span className="text-slate-200 truncate max-w-[130px] font-medium">
              {isSampleData ? 'Sample' : fileName}
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-400">
            <span>Tabs</span>
            <span className="text-[#2EC4B6] truncate max-w-[130px] font-medium">
              {targetTabName}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab('data-input');
            setIsMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5 text-[#2EC4B6]" />
          Import Excel
        </button>
      </div>
    </>
  );

  const healthLabel =
    activeMddMetrics.healthStatus === 'breach'
      ? 'Breached'
      : activeMddMetrics.healthStatus === 'warning'
        ? 'Watch'
        : 'Within Limit';

  const healthColorText =
    activeMddMetrics.healthStatus === 'breach'
      ? 'text-red-600'
      : activeMddMetrics.healthStatus === 'warning'
        ? 'text-amber-600'
        : 'text-[#007A76]';

  const healthBarBg =
    activeMddMetrics.healthStatus === 'breach'
      ? 'bg-red-600'
      : activeMddMetrics.healthStatus === 'warning'
        ? 'bg-amber-500'
        : 'bg-[#00A19C]';

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-screen bg-slate-100 text-slate-900 overflow-hidden relative">
        <aside className="hidden lg:flex w-64 bg-slate-900 text-slate-300 flex-col flex-shrink-0">
          <SidebarContent />
        </aside>

        <AnimatePresence>
          {isMobileMenuOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsMobileMenuOpen(false)}
                className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-40 lg:hidden"
              />
              <motion.aside
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ type: 'spring', damping: 26, stiffness: 240 }}
                className="fixed top-0 left-0 bottom-0 w-68 bg-slate-900 text-slate-300 flex flex-col z-50 lg:hidden shadow-2xl"
              >
                <SidebarContent />
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <header className="h-16 bg-white border-b border-slate-200 flex justify-between items-center px-4 lg:px-6 flex-shrink-0 z-10">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-2 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-base lg:text-lg font-bold text-slate-900 truncate">
                  {activeTab === 'dashboard'
                    ? 'P&L & Risk Dashboard'
                    : activeTab === 'pll-deep-dive'
                      ? 'PLL Deep Dive'
                      : 'Data Input'}
                </h1>
                <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="hidden sm:inline text-xs font-medium text-slate-500 truncate">
                  {activeTab === 'pll-deep-dive'
                    ? `${pllRecords.length} strategies · ${pllSheetName}`
                    : `${scopeTitle}${latestConsolidated ? ` · EOD ${latestConsolidated.dateLabel}` : ''}`}
                </span>
                <InfoTip
                  text={
                    activeTab === 'pll-deep-dive'
                      ? 'Strategy, portfolio, index exposure, and risk drill-down from Combined Master Sheet (58 columns A–BF).'
                      : 'Group Risk Exposure Analysis for Trading (GREAT) for PETRONAS Trading.'
                  }
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {activeTab === 'dashboard' && selectedEntity && (
                <button
                  type="button"
                  onClick={() => setSelectedEntity(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#007A76] bg-[#E6F6F5] hover:bg-[#d2efed] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Group View
                </button>
              )}

              {activeTab === 'dashboard' && (
                <button
                  type="button"
                  onClick={() => setIsEditingLimitsInline((prev) => !prev)}
                  className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isEditingLimitsInline
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  MDD Limits
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  setActiveTab(activeTab === 'data-input' ? 'dashboard' : 'data-input')
                }
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {activeTab === 'data-input' ? (
                  <>
                    <LayoutDashboard className="w-3.5 h-3.5" />
                    Dashboard
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    Import Excel
                  </>
                )}
              </button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto p-4 lg:p-6 custom-scrollbar">
            <AnimatePresence mode="wait">
              {activeTab === 'data-input' ? (
                <motion.div
                  key="tab-data-input"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                >
                  <DataInputView
                    records={records}
                    entitySummaries={entitySummaries}
                    priceRows={priceRows}
                    priceColumns={priceColumns}
                    priceTabName={priceTabName}
                    priceParseMessage={priceParseMessage}
                    isSampleData={isSampleData}
                    fileName={fileName}
                    targetTabName={targetTabName}
                    availableSheets={availableSheets}
                    parseWarnings={parseWarnings}
                    parseError={parseError}
                    entityLimits={entityLimits}
                    groupLimitMode={groupLimitMode}
                    customGroupLimit={customGroupLimit}
                    groupEffectiveLimit={groupEffectiveLimit}
                    onUpdateEntityLimit={handleUpdateEntityLimit}
                    onGroupLimitModeChange={setGroupLimitMode}
                    onCustomGroupLimitChange={setCustomGroupLimit}
                    onResetLimits={handleResetLimits}
                    onFileSelected={handleFileSelected}
                    onTargetTabChange={handleTargetTabChange}
                    onPriceTabChange={handlePriceTabChange}
                    onUpdatePriceCell={handleUpdatePriceCell}
                    onAddPriceRow={handleAddPriceRow}
                    onDeletePriceRow={handleDeletePriceRow}
                    onAddPriceColumn={handleAddPriceColumn}
                    onResetToSample={handleResetToSample}
                    onNavigateDashboard={() => setActiveTab('dashboard')}
                  />
                </motion.div>
              ) : activeTab === 'pll-deep-dive' ? (
                <motion.div
                  key="tab-pll-deep-dive"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                >
                  <PllDeepDiveView
                    records={pllRecords}
                    isSamplePll={isSamplePll}
                    pllFileName={pllFileName}
                    pllSheetName={pllSheetName}
                    pllParseError={pllParseError}
                    onUploadMasterWorkbook={handleUploadPllMasterWorkbook}
                    onPllSheetNameChange={handlePllSheetNameChange}
                    onResetSamplePll={handleResetSamplePll}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="tab-dashboard"
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-5"
                >
                  <AnimatePresence>
                    {isEditingLimitsInline && (
                      <motion.section
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.16 }}
                        className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
                          <div className="flex items-center gap-2">
                            <ShieldAlert className="w-4 h-4 text-[#00A19C]" />
                            <h2 className="text-sm font-bold text-slate-800">
                              MDD Limits
                            </h2>
                            <InfoTip text="Set each entity limit or switch Group ceiling between sum of entities and a custom limit." />
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setGroupLimitMode(
                                  groupLimitMode === 'sum' ? 'custom' : 'sum'
                                )
                              }
                              className="px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors cursor-pointer"
                            >
                              Group: {groupLimitMode === 'sum' ? 'Sum' : 'Custom'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsEditingLimitsInline(false)}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                            >
                              Done
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                          {entitySummaries.map((item) => {
                            const val =
                              entityLimits[item.entity] ??
                              getDefaultEntityLimit(item.entity);
                            return (
                              <div
                                key={item.entity}
                                className="bg-slate-50 border border-slate-200 rounded-xl p-3"
                              >
                                <label
                                  htmlFor={`inline-limit-${item.entity}`}
                                  className="flex items-center justify-between text-xs font-bold text-slate-800 mb-1.5"
                                >
                                  <span>{item.entity}</span>
                                  <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                                    {item.mddUtilizationPct.toFixed(0)}%
                                  </span>
                                </label>
                                <input
                                  id={`inline-limit-${item.entity}`}
                                  type="number"
                                  min={0}
                                  step={1000000}
                                  value={val}
                                  onChange={(e) =>
                                    handleUpdateEntityLimit(
                                      item.entity,
                                      Math.max(0, Number(e.target.value) || 0)
                                    )
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs font-semibold text-right tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
                                />
                              </div>
                            );
                          })}

                          <div className="bg-[#E6F6F5]/60 border border-[#00A19C]/30 rounded-xl p-3">
                            <label
                              htmlFor="inline-limit-group"
                              className="flex items-center justify-between text-xs font-bold text-[#004E4B] mb-1.5"
                            >
                              <span>GROUP</span>
                              <span className="text-[11px] font-medium">
                                {groupLimitMode === 'sum' ? 'Sum' : 'Custom'}
                              </span>
                            </label>
                            {groupLimitMode === 'custom' ? (
                              <input
                                id="inline-limit-group"
                                type="number"
                                min={0}
                                step={1000000}
                                value={customGroupLimit}
                                onChange={(e) =>
                                  setCustomGroupLimit(
                                    Math.max(0, Number(e.target.value) || 0)
                                  )
                                }
                                className="w-full px-2.5 py-1.5 text-xs font-semibold text-right tabular-nums bg-white border border-[#00A19C]/50 rounded-lg focus:outline-none focus:border-[#00A19C]"
                              />
                            ) : (
                              <div className="px-2.5 py-1.5 text-xs font-bold text-right text-[#004E4B] bg-white/80 border border-[#00A19C]/20 rounded-lg tabular-nums">
                                {formatCurrency(groupEffectiveLimit, true)}
                              </div>
                            )}
                          </div>
                        </div>
                      </motion.section>
                    )}
                  </AnimatePresence>

                  {/* 1. Top 4-Card KPI Strip */}
                  <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                    {/* Card 1: Consolidated / Selected Entity P&L */}
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 flex flex-col justify-between">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`kpi-pnl-${selectedEntity ?? 'GROUP'}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                        >
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <span className="font-semibold text-slate-700">
                              {selectedEntity
                                ? `${selectedEntity} P&L`
                                : 'Consolidated P&L'}
                            </span>
                            <span className="tabular-nums">
                              {latestActive ? latestActive.dateLabel : '-'}
                            </span>
                          </div>

                          <p className="mt-2.5 text-2xl font-bold tabular-nums text-slate-900 tracking-tight">
                            {latestActive ? formatCurrency(latestActive.value) : '0.00'}
                          </p>

                          {latestActive && (
                            <div className="mt-2.5 flex items-center gap-1.5 text-xs tabular-nums">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  latestActive.dailyChange >= 0
                                    ? 'text-[#00A19C]'
                                    : 'text-red-600'
                                }`}
                              >
                                {latestActive.dailyChange >= 0 ? (
                                  <TrendingUp className="w-3.5 h-3.5" />
                                ) : (
                                  <TrendingDown className="w-3.5 h-3.5" />
                                )}
                                {formatSignedCurrency(latestActive.dailyChange, true)} (
                                {formatSignedPercent(latestActive.dailyChangePct)})
                              </span>
                              <span className="text-slate-400">
                                {prevActive ? `vs ${prevActive.dateLabel}` : 'DoD'}
                              </span>
                            </div>
                          )}
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    {/* Card 2: Realized vs Unrealized Split */}
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 flex flex-col justify-between">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`kpi-split-${selectedEntity ?? 'GROUP'}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                        >
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-slate-700">
                                Realized / Unrealized
                              </span>
                              <InfoTip text="Latest EOD split between Realized and Unrealized P&L." />
                            </div>
                            <span className="tabular-nums">
                              {selectedEntity && activeEntitySummary
                                ? `${activeEntitySummary.sharePct.toFixed(1)}%`
                                : `${entitySummaries.length} books`}
                            </span>
                          </div>

                          <div className="mt-2.5 grid grid-cols-2 gap-3 tabular-nums">
                            <div>
                              <span className="text-[11px] text-slate-500 block">
                                Realized
                              </span>
                              <span className="text-base font-bold text-[#007A76]">
                                {latestActive
                                  ? formatCurrency(latestActive.realized, true)
                                  : '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] text-slate-500 block">
                                Unrealized
                              </span>
                              <span className="text-base font-bold text-slate-800">
                                {latestActive
                                  ? formatCurrency(latestActive.unrealized, true)
                                  : '—'}
                              </span>
                            </div>
                          </div>

                          {latestActive && latestActive.realized + latestActive.unrealized !== 0 && (
                            <div className="mt-3">
                              <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden flex">
                                <div
                                  className="h-full bg-[#00A19C] transition-all duration-300"
                                  style={{
                                    width: `${Math.max(
                                      0,
                                      Math.min(
                                        100,
                                        (Math.abs(latestActive.realized) /
                                          (Math.abs(latestActive.realized) +
                                            Math.abs(latestActive.unrealized))) *
                                          100
                                      )
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    {/* Card 3: Observed MDD Exposure */}
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 flex flex-col justify-between">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`kpi-mdd-${selectedEntity ?? 'GROUP'}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                        >
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-slate-700">
                                Max Drawdown
                              </span>
                              <InfoTip
                                text={`Peak ${formatCurrency(activeMddMetrics.mddPeakValue)} on ${activeMddMetrics.mddPeakDateLabel} before trough on ${activeMddMetrics.maxDrawdownDateLabel}.`}
                              />
                            </div>
                            <span className="tabular-nums font-medium text-slate-600">
                              {activeMddMetrics.maxDrawdownPct.toFixed(2)}%
                            </span>
                          </div>

                          <p className="mt-2.5 text-2xl font-bold tabular-nums text-red-600 tracking-tight">
                            {formatCurrency(activeMddMetrics.maxDrawdownAmount)}
                          </p>

                          <div className="mt-2.5 flex items-center justify-between text-xs tabular-nums text-slate-500">
                            <span>
                              Peak <strong className="text-slate-700">{activeMddMetrics.mddPeakDateLabel}</strong> → MDD <strong className="text-red-600">{activeMddMetrics.maxDrawdownDateLabel}</strong>
                            </span>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    {/* Card 4: Group / Entity MDD Limit Utilization */}
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 flex flex-col justify-between">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`kpi-limit-${selectedEntity ?? 'GROUP'}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-slate-700">
                                MDD Utilization
                              </span>
                              <InfoTip
                                align="right"
                                text={`Observed Max Drawdown divided by the configured MDD limit (${formatCurrency(activeMddMetrics.mddLimit)}).`}
                              />
                            </div>
                            <span className={`font-semibold ${healthColorText}`}>{healthLabel}</span>
                          </div>

                          <div className="mt-2.5 flex items-baseline justify-between gap-2 tabular-nums">
                            <span className="text-2xl font-bold text-slate-900">
                              {activeMddMetrics.utilizationPct.toFixed(1)}%
                            </span>
                            <span className="text-xs text-slate-500">
                              / {formatCurrency(activeMddMetrics.mddLimit, true)}
                            </span>
                          </div>

                          <div className="mt-2.5">
                            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 ${healthBarBg}`}
                                style={{
                                  width: `${Math.min(100, Math.max(0, activeMddMetrics.utilizationPct))}%`,
                                }}
                              />
                            </div>
                            <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-slate-500">
                              <span>
                                Legroom:{' '}
                                <strong
                                  className={
                                    activeMddMetrics.remainingLegroom < 0
                                      ? 'text-red-600'
                                      : 'text-slate-700'
                                  }
                                >
                                  {formatCurrency(activeMddMetrics.remainingLegroom, true)}
                                </strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => setIsEditingLimitsInline(true)}
                                className="font-semibold text-[#007A76] hover:underline cursor-pointer"
                              >
                                Edit
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </div>
                  </section>

                  {/* 1b. Overall Movement Remarks (Biggest Driver & EOD Desk Commentary) */}
                  {displayMover && (
                    <section
                      aria-label="Overall Movement Remarks"
                      className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 lg:p-5"
                    >
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`remarks-${selectedEntity ?? 'GROUP'}-${statusFilter}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                          className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="flex items-start gap-3.5 min-w-0 flex-1">
                            <div className="w-9 h-9 rounded-xl bg-[#E6F6F5] text-[#007A76] flex items-center justify-center shrink-0 mt-0.5">
                              <MessageSquareText className="w-4 h-4" />
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                  {selectedEntity
                                    ? `${selectedEntity} Movement Remark`
                                    : 'Overall Movement'}
                                </span>
                                <InfoTip text="Highlights the entity driving the largest day-over-day P&L change and its latest EOD desk remark." />
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-xs font-semibold text-slate-800">
                                  {selectedEntity ? 'Driver:' : 'Biggest Driver:'}{' '}
                                  <button
                                    type="button"
                                    onClick={() => handleEntityToggle(displayMover.entity)}
                                    className="text-[#007A76] hover:underline font-bold cursor-pointer"
                                  >
                                    {displayMover.entity}
                                  </button>
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 text-xs font-bold tabular-nums ${
                                    displayMover.dailyChange >= 0
                                      ? 'text-[#00A19C]'
                                      : 'text-red-600'
                                  }`}
                                >
                                  {formatSignedCurrency(displayMover.dailyChange, true)} (
                                  {formatSignedPercent(displayMover.dailyChangePct)})
                                </span>
                                {!selectedEntity && movementSummary.driverSharePct > 0 && (
                                  <span className="text-[11px] text-slate-500 tabular-nums">
                                    {movementSummary.driverSharePct.toFixed(0)}% of gross move
                                  </span>
                                )}
                              </div>

                              <p className="mt-1.5 text-sm font-medium text-slate-800 leading-snug">
                                {displayMover.latestRemarks}
                              </p>
                            </div>
                          </div>

                          {!selectedEntity && movementSummary.rankedMovers.length > 1 && (
                            <div className="flex flex-wrap items-center gap-2 lg:border-l lg:border-slate-100 lg:pl-4 shrink-0">
                              {movementSummary.rankedMovers.map((m, idx) => {
                                const isPos = m.dailyChange >= 0;
                                return (
                                  <button
                                    key={m.entity}
                                    type="button"
                                    onClick={() => handleEntityToggle(m.entity)}
                                    title={`${m.entity}: ${m.latestRemarks}`}
                                    className={`px-2.5 py-1.5 rounded-xl border text-left transition-colors cursor-pointer ${
                                      idx === 0
                                        ? 'bg-[#E6F6F5]/60 border-[#00A19C]/40 hover:border-[#00A19C]'
                                        : 'bg-slate-50 border-slate-200/80 hover:border-slate-300'
                                    }`}
                                  >
                                    <span className="block text-[10px] font-bold text-slate-600 leading-none">
                                      {m.entity}
                                    </span>
                                    <span
                                      className={`block mt-1 text-xs font-bold tabular-nums leading-none ${
                                        isPos ? 'text-[#007A76]' : 'text-red-600'
                                      }`}
                                    >
                                      {formatSignedCurrency(m.dailyChange, true)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </motion.div>
                      </AnimatePresence>
                    </section>
                  )}

                  {/* 2. Trading Entity P&L + Individual MDD Limit Utilization Grid */}
                  <section aria-label="Entities">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-bold text-slate-800">Entities</h2>
                        <InfoTip text="Click any entity card to isolate its P&L, drawdown, and ledger." />
                      </div>

                      <div className="flex items-center gap-2">
                        {selectedEntity?.toUpperCase() === 'PLL' && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('pll-deep-dive')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Ship className="w-3.5 h-3.5" />
                            PLL Strategy Deep Dive
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {selectedEntity && (
                          <button
                            type="button"
                            onClick={() => setSelectedEntity(null)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#007A76] bg-[#E6F6F5] hover:bg-[#d2efed] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            All Entities
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                      {entitySummaries.map((item) => {
                        const isSelected = selectedEntity === item.entity;
                        const isDimmed = selectedEntity !== null && !isSelected;
                        const isPositive = item.dailyChange >= 0;

                        const barColor =
                          item.limitHealthStatus === 'breach'
                            ? 'bg-red-500'
                            : item.limitHealthStatus === 'warning'
                              ? 'bg-amber-500'
                              : isSelected
                                ? 'bg-[#2EC4B6]'
                                : 'bg-[#00A19C]';

                        const utilTextClass =
                          item.limitHealthStatus === 'breach'
                            ? isSelected
                              ? 'text-red-300'
                              : 'text-red-600'
                            : item.limitHealthStatus === 'warning'
                              ? isSelected
                                ? 'text-amber-300'
                                : 'text-amber-600'
                              : isSelected
                                ? 'text-[#2EC4B6]'
                                : 'text-[#007A76]';

                        return (
                          <motion.button
                            key={item.entity}
                            type="button"
                            layout
                            onClick={() => handleEntityToggle(item.entity)}
                            whileHover={{ y: -2 }}
                            whileTap={{ scale: 0.99 }}
                            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                            className={`text-left rounded-2xl p-4 border transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-slate-900 text-white border-[#00A19C] shadow-md ring-2 ring-[#00A19C]/35'
                                : isDimmed
                                  ? 'bg-white/75 text-slate-700 border-slate-200 opacity-60 hover:opacity-100 hover:border-[#00A19C]/60 shadow-xs'
                                  : 'bg-white text-slate-900 border-slate-200 hover:border-[#00A19C] shadow-sm'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-sm font-bold tracking-tight ${
                                  isSelected ? 'text-[#2EC4B6]' : 'text-slate-900'
                                }`}
                              >
                                {item.entity}
                              </span>
                              <span
                                className={`text-[11px] tabular-nums flex items-center gap-0.5 ${
                                  isSelected ? 'text-slate-300' : 'text-slate-500'
                                }`}
                              >
                                {item.sharePct.toFixed(1)}%
                                <ChevronRight className="w-3 h-3 opacity-70" />
                              </span>
                            </div>

                            <p className="mt-2 text-lg font-bold tabular-nums tracking-tight">
                              {formatCurrency(item.latestPnl)}
                            </p>

                            <div className="mt-1 flex items-center gap-1.5 text-xs tabular-nums">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  isPositive
                                    ? isSelected
                                      ? 'text-[#2EC4B6]'
                                      : 'text-[#00A19C]'
                                    : isSelected
                                      ? 'text-red-400'
                                      : 'text-red-600'
                                }`}
                              >
                                {isPositive ? (
                                  <TrendingUp className="w-3 h-3" />
                                ) : (
                                  <TrendingDown className="w-3 h-3" />
                                )}
                                {formatSignedCurrency(item.dailyChange, true)}
                              </span>
                              <span className="text-slate-400">
                                ({formatSignedPercent(item.dailyChangePct)})
                              </span>
                            </div>

                            <div
                              className={`mt-3 pt-2.5 border-t ${
                                isSelected ? 'border-slate-800' : 'border-slate-100'
                              }`}
                            >
                              <div className="flex items-center justify-between text-[11px] tabular-nums mb-1.5">
                                <span
                                  className={
                                    isSelected ? 'text-slate-400' : 'text-slate-500'
                                  }
                                >
                                  MDD ({formatCurrency(item.mddLimit, true)})
                                </span>
                                <span className={`font-bold ${utilTextClass}`}>
                                  {item.mddUtilizationPct.toFixed(1)}%
                                </span>
                              </div>
                              <div
                                className={`h-1.5 w-full rounded-full overflow-hidden ${
                                  isSelected ? 'bg-slate-800' : 'bg-slate-100'
                                }`}
                              >
                                <div
                                  className={`h-full transition-all duration-300 ${barColor}`}
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.max(0, item.mddUtilizationPct)
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  </section>

                  {/* 3. Synchronized Historical P&L & Drawdown Charts */}
                  <HistoricalPnlCharts
                    series={activeSeries}
                    scopeLabel={scopeTitle}
                    mddLimit={activeScopeMddLimit}
                    statusFilter={statusFilter}
                    onStatusFilterChange={setStatusFilter}
                  />

                  {/* 4. Market Spot Price Ticker & Dynamic Price Cards under Historical P&L */}
                  <SpotPriceCards
                    summaries={spotPriceSummaries}
                    onQuickAddSpotPrice={handleQuickAddSpotPrice}
                  />

                  {/* 5. Filtered EOD P&L & Remarks Ledger */}
                  <EntityLedgerTable
                    records={records}
                    selectedEntity={selectedEntity}
                    statusFilter={statusFilter}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>
      </div>
    </MotionConfig>
  );
}
