import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig, motion, AnimatePresence } from 'motion/react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  TrendingUp,
  TrendingDown,
  Upload,
  RotateCcw,
  ChevronRight,
  ChevronDown,
  Layers,
  ShieldAlert,
  Menu,
  X,
  SlidersHorizontal,
  MessageSquareText,
  FileDown,
  FileText,
  Globe,
  Pencil,
  LogOut,
  ArrowUpRight,
  BarChart3,
} from 'lucide-react';
import { WorkbookData } from './utils/xlsxLite';
import {
  DEFAULT_SAMPLE_FX_ROWS,
  DEFAULT_SAMPLE_PRICE_COLUMNS,
  DEFAULT_SAMPLE_PRICE_ROWS,
  DEFAULT_SAMPLE_RECORDS,
} from './data/sampleData';
import {
  CurrencyCode,
  FxRates,
  GroupLimitMode,
  HistoricalFxRow,
  PnlRecord,
  PnlStatusType,
  SpotPriceColumn,
  SpotPriceRow,
  StatusFilter,
} from './types/pnl';
import {
  DEFAULT_ENTITY_MDD_LIMITS,
  DEFAULT_FX_RATES,
  DEFAULT_GERL_MYR,
  UNIT_FX_RATES,
  buildFallbackFxSummaries,
  computeDailySeries,
  computeEntitySummaries,
  computeMddUtilization,
  computeSpotPriceSummaries,
  convertAmountWithRates,
  formatCurrency,
  formatSignedCurrency,
  formatSignedPercent,
  gerlMyrToUsd,
  getDefaultEntityLimit,
  getEntityLimitFullName,
  getEntityLimitName,
  getLatestFxRates,
  getLimitHealthStatus,
  isFxRateColumn,
} from './utils/pnlCalculations';
import {
  extractFxRowsFromSpotPrices,
  parseEodDate,
  parseFxDataTab,
  parsePriceDataTab,
  parseRiskLimitsTab,
  parseSpotPriceColumnHeader,
  parseWorkbookTab,
  readWorkbookFromBuffer,
} from './utils/excelParser';
import { downloadDashboardReportPdf } from './utils/reportExporter';
import { downloadInteractiveHtmlReport } from './utils/htmlReportExporter';
import { GreatLogo } from './components/GreatLogo';
import { InfoTip } from './components/InfoTip';
import { HistoricalPnlCharts, MddChartView } from './components/HistoricalPnlCharts';
import { EntityComparisonChart } from './components/EntityComparisonChart';
import { SpotPriceCards } from './components/SpotPriceCards';
import { EntityLedgerTable } from './components/EntityLedgerTable';
import { DataInputView } from './components/DataInputView';
import { MddSpeedometer } from './components/MddSpeedometer';
import {
  FormattedRemarkContent,
  FormattedRemarkEditor,
} from './components/FormattedRemarkEditor';
import { sanitizeRemarkHtml } from './utils/remarkFormatting';
import { useEntraAuth } from './components/AuthGate';
import {
  LakebaseSection,
  LakebaseStatus,
  SharedDatasetResponse,
  fetchLakebaseStatus,
  loadLakebaseDataset,
  saveAllLakebaseSections,
  saveLakebaseSection,
} from './utils/lakebaseApi';
import type { LakebaseSyncState } from './components/LakebaseSyncCard';
import { AiAssistantDrawer } from './components/AiAssistantDrawer';
import { EntityDeepDiveView } from './components/EntityDeepDiveView';
import {
  MissingDataBanner,
  detectMissingDataIssues,
} from './components/MissingDataBanner';

type ActiveTab = 'dashboard' | 'entity-deep-dive' | 'data-input';

const STORAGE_LIMITS_KEY = 'great_entity_mdd_limits_v3';
const STORAGE_LIMIT_UNITS_KEY = 'great_entity_mdd_limit_units_v1';
const STORAGE_GROUP_MODE_KEY = 'great_group_limit_mode_v3';
const STORAGE_GROUP_CUSTOM_KEY = 'great_custom_group_limit_v2';
const STORAGE_CUSTOM_GROUP_UNIT_KEY = 'great_custom_group_limit_unit_v1';
const STORAGE_GERL_MYR_KEY = 'great_gerl_myr_v1';
const STORAGE_CUSTOM_REMARKS_KEY = 'great_custom_remarks_v1';
const STORAGE_CURRENCY_KEY = 'great_currency_v1';
const STORAGE_FX_RATES_KEY = 'great_fx_rates_v1';
const STORAGE_HIST_FX_KEY = 'great_historical_fx_v1';
const STORAGE_PNL_RECORDS_KEY = 'great_pnl_records_v1';
const STORAGE_PNL_SOURCE_KEY = 'great_pnl_source_v1';

export default function App() {
  const auth = useEntraAuth();
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [deepDiveEntity, setDeepDiveEntity] = useState<string | null>(null);
  const [dataInputTarget, setDataInputTarget] = useState<{
    tab: 'import' | 'pnl' | 'market' | 'limits';
    subTab?: 'prices' | 'fx';
    ts: number;
  } | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const [initialPnlMeta] = useState<{
    records: PnlRecord[];
    isSample: boolean;
    fileName: string | null;
  }>(() => {
    try {
      const sourceRaw = localStorage.getItem(STORAGE_PNL_SOURCE_KEY);
      const savedRecords = localStorage.getItem(STORAGE_PNL_RECORDS_KEY);
      if (sourceRaw && savedRecords) {
        const meta = JSON.parse(sourceRaw) as { isSample?: boolean; fileName?: string | null };
        const parsed = JSON.parse(savedRecords) as PnlRecord[];
        if (meta && meta.isSample === false && Array.isArray(parsed)) {
          return {
            records: parsed,
            isSample: false,
            fileName: meta.fileName ?? 'Manual Entry',
          };
        }
      }
    } catch {
      // ignore storage failure
    }
    return {
      records: DEFAULT_SAMPLE_RECORDS,
      isSample: true,
      fileName: null,
    };
  });

  const [records, setRecords] = useState<PnlRecord[]>(initialPnlMeta.records);
  const [priceColumns, setPriceColumns] = useState<SpotPriceColumn[]>(
    DEFAULT_SAMPLE_PRICE_COLUMNS
  );
  const [priceRows, setPriceRows] = useState<SpotPriceRow[]>(
    DEFAULT_SAMPLE_PRICE_ROWS
  );
  const [historicalFxRows, setHistoricalFxRows] = useState<HistoricalFxRow[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_HIST_FX_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as HistoricalFxRow[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_SAMPLE_FX_ROWS;
  });

  const [isSampleData, setIsSampleData] = useState<boolean>(initialPnlMeta.isSample);
  const [fileName, setFileName] = useState<string | null>(initialPnlMeta.fileName);
  const [workbookRef, setWorkbookRef] = useState<WorkbookData | null>(null);
  const [targetTabName, setTargetTabName] = useState<string>('Consolidated');
  const [priceTabName, setPriceTabName] = useState<string>('Price Data');
  const [fxTabName, setFxTabName] = useState<string>('FX Data');
  const [availableSheets, setAvailableSheets] = useState<string[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [priceParseMessage, setPriceParseMessage] = useState<string | null>(null);
  const [fxParseMessage, setFxParseMessage] = useState<string | null>(null);

  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [chartView, setChartView] = useState<MddChartView>('preservation');

  const [entityLimits, setEntityLimits] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_LIMITS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, number>;
        const { ORIM: _removed, ...rest } = parsed;
        return { ...DEFAULT_ENTITY_MDD_LIMITS, ...rest };
      }
    } catch {
      // ignore storage failure
    }
    return { ...DEFAULT_ENTITY_MDD_LIMITS };
  });

  const [entityLimitUnits, setEntityLimitUnits] = useState<Record<string, CurrencyCode>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_LIMIT_UNITS_KEY);
      if (saved) {
        return JSON.parse(saved) as Record<string, CurrencyCode>;
      }
    } catch {
      // ignore
    }
    return {};
  });

  const [currency, setCurrency] = useState<CurrencyCode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_CURRENCY_KEY);
      if (saved === 'USD' || saved === 'MYR' || saved === 'CAD') return saved;
    } catch {
      // ignore
    }
    return 'USD';
  });

  const [fxRates, setFxRates] = useState<FxRates>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_FX_RATES_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<FxRates>;
        return {
          USD: 1,
          MYR:
            typeof parsed.MYR === 'number' && parsed.MYR > 0
              ? parsed.MYR
              : DEFAULT_FX_RATES.MYR,
          CAD:
            typeof parsed.CAD === 'number' && parsed.CAD > 0
              ? parsed.CAD
              : DEFAULT_FX_RATES.CAD,
        };
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_FX_RATES };
  });

  const [isExportingReport, setIsExportingReport] = useState(false);
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState(false);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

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
    return 2_713_520_000;
  });

  const [customGroupLimitUnit, setCustomGroupLimitUnit] = useState<CurrencyCode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_CUSTOM_GROUP_UNIT_KEY);
      if (saved === 'USD' || saved === 'MYR' || saved === 'CAD') return saved;
    } catch {
      // ignore
    }
    return 'USD';
  });

  const [gerlMyr, setGerlMyr] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_GERL_MYR_KEY);
      if (saved) {
        const num = Number(saved);
        if (!Number.isNaN(num) && num > 0) return num;
      }
    } catch {
      // ignore
    }
    return DEFAULT_GERL_MYR;
  });

  const [customRemarks, setCustomRemarks] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_CUSTOM_REMARKS_KEY);
      if (saved) {
        return JSON.parse(saved) as Record<string, string>;
      }
    } catch {
      // ignore
    }
    return {};
  });

  const [isEditingRemark, setIsEditingRemark] = useState(false);
  const [remarkDraft, setRemarkDraft] = useState('');

  const [isEditingLimitsInline, setIsEditingLimitsInline] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LIMITS_KEY, JSON.stringify(entityLimits));
      localStorage.setItem(STORAGE_LIMIT_UNITS_KEY, JSON.stringify(entityLimitUnits));
    } catch {
      // ignore
    }
  }, [entityLimits, entityLimitUnits]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CURRENCY_KEY, currency);
      localStorage.setItem(STORAGE_FX_RATES_KEY, JSON.stringify(fxRates));
      localStorage.setItem(STORAGE_HIST_FX_KEY, JSON.stringify(historicalFxRows));
    } catch {
      // ignore
    }
  }, [currency, fxRates, historicalFxRows]);

  useEffect(() => {
    try {
      if (isSampleData) {
        localStorage.removeItem(STORAGE_PNL_RECORDS_KEY);
        localStorage.removeItem(STORAGE_PNL_SOURCE_KEY);
      } else {
        localStorage.setItem(STORAGE_PNL_RECORDS_KEY, JSON.stringify(records));
        localStorage.setItem(
          STORAGE_PNL_SOURCE_KEY,
          JSON.stringify({ isSample: false, fileName: fileName ?? 'Manual Entry' })
        );
      }
    } catch {
      // ignore storage quota errors
    }
  }, [records, isSampleData, fileName]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_GROUP_MODE_KEY, groupLimitMode);
      localStorage.setItem(STORAGE_GROUP_CUSTOM_KEY, String(customGroupLimit));
      localStorage.setItem(STORAGE_CUSTOM_GROUP_UNIT_KEY, customGroupLimitUnit);
      localStorage.setItem(STORAGE_GERL_MYR_KEY, String(gerlMyr));
    } catch {
      // ignore
    }
  }, [groupLimitMode, customGroupLimit, customGroupLimitUnit, gerlMyr]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_REMARKS_KEY, JSON.stringify(customRemarks));
    } catch {
      // ignore
    }
  }, [customRemarks]);

  // --- Lakebase Autoscaling Postgres (Shared Team Dataset) ---
  const [lakebaseStatus, setLakebaseStatus] = useState<LakebaseStatus | null>(null);
  const [lakebaseSyncState, setLakebaseSyncState] =
    useState<LakebaseSyncState>('checking');
  const [lakebaseLastSavedAt, setLakebaseLastSavedAt] = useState<string | null>(null);
  const [lakebaseLastSavedBy, setLakebaseLastSavedBy] = useState<string | null>(null);
  const [lakebaseError, setLakebaseError] = useState<string | null>(null);
  const [lakebaseBusy, setLakebaseBusy] = useState(false);

  const lakebaseReadyRef = useRef(false);
  const lastSavedSigRef = useRef<Partial<Record<LakebaseSection, string>>>({});
  const saveTimersRef = useRef<Partial<Record<LakebaseSection, number>>>({});

  const applyLakebaseDataset = useCallback((dataset: SharedDatasetResponse) => {
    if (dataset.pnl) {
      lastSavedSigRef.current.pnl = JSON.stringify({
        records: dataset.pnl.records,
        isSampleData: dataset.pnl.isSampleData,
        fileName: dataset.pnl.fileName,
      });
      setRecords(dataset.pnl.records);
      setIsSampleData(dataset.pnl.isSampleData);
      setFileName(dataset.pnl.fileName);
    }
    if (dataset.market) {
      lastSavedSigRef.current.market = JSON.stringify(dataset.market);
      if (dataset.market.priceColumns.length > 0) {
        setPriceColumns(dataset.market.priceColumns);
      }
      if (dataset.market.priceRows.length > 0) {
        setPriceRows(dataset.market.priceRows);
      }
      if (dataset.market.historicalFxRows.length > 0) {
        setHistoricalFxRows(dataset.market.historicalFxRows);
      }
      if (dataset.market.fxRates) {
        setFxRates({
          USD: 1,
          MYR:
            typeof dataset.market.fxRates.MYR === 'number' && dataset.market.fxRates.MYR > 0
              ? dataset.market.fxRates.MYR
              : DEFAULT_FX_RATES.MYR,
          CAD:
            typeof dataset.market.fxRates.CAD === 'number' && dataset.market.fxRates.CAD > 0
              ? dataset.market.fxRates.CAD
              : DEFAULT_FX_RATES.CAD,
        });
      }
    }
    if (dataset.limits) {
      lastSavedSigRef.current.limits = JSON.stringify(dataset.limits);
      setEntityLimits({ ...DEFAULT_ENTITY_MDD_LIMITS, ...dataset.limits.entityLimits });
      setEntityLimitUnits(dataset.limits.entityLimitUnits ?? {});
      setGroupLimitMode(dataset.limits.groupLimitMode ?? 'sum');
      if (dataset.limits.customGroupLimit > 0) {
        setCustomGroupLimit(dataset.limits.customGroupLimit);
      }
      setCustomGroupLimitUnit(dataset.limits.customGroupLimitUnit ?? 'USD');
      if (dataset.limits.gerlMyr > 0) {
        setGerlMyr(dataset.limits.gerlMyr);
      }
    }
    if (dataset.remarks) {
      lastSavedSigRef.current.remarks = JSON.stringify(dataset.remarks);
      setCustomRemarks(dataset.remarks.customRemarks ?? {});
    }
    setLakebaseLastSavedAt(dataset.lastUpdatedAt);
    setLakebaseLastSavedBy(dataset.lastUpdatedBy);
  }, []);

  const hydrateFromLakebase = useCallback(async () => {
    setLakebaseBusy(true);
    setLakebaseError(null);
    try {
      const status = await fetchLakebaseStatus();
      setLakebaseStatus(status);
      if (!status.connected) {
        lakebaseReadyRef.current = false;
        setLakebaseSyncState(status.configured ? 'error' : 'unconfigured');
        setLakebaseError(status.error ?? null);
        return;
      }

      const dataset = await loadLakebaseDataset();
      if (dataset.hasData) {
        applyLakebaseDataset(dataset);
      } else {
        setLakebaseLastSavedAt(null);
        setLakebaseLastSavedBy(null);
      }
      // Snapshot current local values as baseline when DB is empty so initial mount doesn't spam writes
      if (!dataset.hasData) {
        lastSavedSigRef.current = {
          pnl: JSON.stringify({ records, isSampleData, fileName }),
          market: JSON.stringify({ priceColumns, priceRows, historicalFxRows, fxRates }),
          limits: JSON.stringify({
            entityLimits,
            entityLimitUnits,
            groupLimitMode,
            customGroupLimit,
            customGroupLimitUnit,
            gerlMyr,
          }),
          remarks: JSON.stringify({ customRemarks }),
        };
      }
      lakebaseReadyRef.current = true;
      setLakebaseSyncState('connected');
    } catch (err) {
      lakebaseReadyRef.current = false;
      setLakebaseSyncState('error');
      setLakebaseError(
        err instanceof Error
          ? err.message
          : 'Unable to load shared team dataset from Lakebase.'
      );
    } finally {
      setLakebaseBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyLakebaseDataset]);

  useEffect(() => {
    void hydrateFromLakebase();
    const timers = saveTimersRef.current;
    return () => {
      Object.values(timers).forEach((t) => {
        if (t !== undefined) window.clearTimeout(t);
      });
    };
  }, [hydrateFromLakebase, auth.isAuthenticated]);

  const scheduleLakebaseSave = useCallback(
    <K extends LakebaseSection>(
      section: K,
      payload: Parameters<typeof saveLakebaseSection<K>>[1]
    ) => {
      if (!lakebaseReadyRef.current) return;
      const sig = JSON.stringify(payload);
      if (lastSavedSigRef.current[section] === sig) return;

      const prevTimer = saveTimersRef.current[section];
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }

      saveTimersRef.current[section] = window.setTimeout(() => {
        setLakebaseSyncState('saving');
        setLakebaseError(null);
        void saveLakebaseSection(section, payload)
          .then((res) => {
            lastSavedSigRef.current[section] = sig;
            setLakebaseLastSavedAt(res.updatedAt);
            setLakebaseLastSavedBy(res.updatedBy);
            setLakebaseSyncState('connected');
            setLakebaseStatus((prev) =>
              prev ? { ...prev, hasData: true, connected: true } : prev
            );
          })
          .catch((err) => {
            setLakebaseSyncState('error');
            setLakebaseError(
              err instanceof Error
                ? err.message
                : `Failed to save ${section} to Lakebase.`
            );
          });
      }, 1200);
    },
    []
  );

  useEffect(() => {
    scheduleLakebaseSave('pnl', { records, isSampleData, fileName });
  }, [records, isSampleData, fileName, scheduleLakebaseSave]);

  useEffect(() => {
    scheduleLakebaseSave('market', {
      priceColumns,
      priceRows,
      historicalFxRows,
      fxRates,
    });
  }, [priceColumns, priceRows, historicalFxRows, fxRates, scheduleLakebaseSave]);

  useEffect(() => {
    scheduleLakebaseSave('limits', {
      entityLimits,
      entityLimitUnits,
      groupLimitMode,
      customGroupLimit,
      customGroupLimitUnit,
      gerlMyr,
    });
  }, [
    entityLimits,
    entityLimitUnits,
    groupLimitMode,
    customGroupLimit,
    customGroupLimitUnit,
    gerlMyr,
    scheduleLakebaseSave,
  ]);

  useEffect(() => {
    scheduleLakebaseSave('remarks', { customRemarks });
  }, [customRemarks, scheduleLakebaseSave]);

  const handlePushAllToLakebase = useCallback(async () => {
    setLakebaseBusy(true);
    setLakebaseSyncState('saving');
    setLakebaseError(null);
    const snapshot = {
      pnl: { records, isSampleData, fileName },
      market: { priceColumns, priceRows, historicalFxRows, fxRates },
      limits: {
        entityLimits,
        entityLimitUnits,
        groupLimitMode,
        customGroupLimit,
        customGroupLimitUnit,
        gerlMyr,
      },
      remarks: { customRemarks },
    };
    try {
      const res = await saveAllLakebaseSections(snapshot);
      lastSavedSigRef.current = {
        pnl: JSON.stringify(snapshot.pnl),
        market: JSON.stringify(snapshot.market),
        limits: JSON.stringify(snapshot.limits),
        remarks: JSON.stringify(snapshot.remarks),
      };
      setLakebaseLastSavedAt(res.updatedAt);
      setLakebaseLastSavedBy(res.updatedBy);
      setLakebaseSyncState('connected');
      setLakebaseStatus((prev) =>
        prev ? { ...prev, hasData: true, connected: true } : prev
      );
    } catch (err) {
      setLakebaseSyncState('error');
      setLakebaseError(
        err instanceof Error
          ? err.message
          : 'Failed to save workspace snapshot to Lakebase.'
      );
    } finally {
      setLakebaseBusy(false);
    }
  }, [
    records,
    isSampleData,
    fileName,
    priceColumns,
    priceRows,
    historicalFxRows,
    fxRates,
    entityLimits,
    entityLimitUnits,
    groupLimitMode,
    customGroupLimit,
    customGroupLimitUnit,
    gerlMyr,
    customRemarks,
  ]);

  useEffect(() => {
    setIsEditingRemark(false);
  }, [selectedEntity]);

  useEffect(() => {
    if (!isDownloadMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-download-menu="true"]')) return;
      if (
        downloadMenuRef.current &&
        !downloadMenuRef.current.contains(event.target as Node)
      ) {
        setIsDownloadMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isDownloadMenuOpen]);

  const latestFxRates = useMemo(
    () => getLatestFxRates(historicalFxRows, fxRates),
    [historicalFxRows, fxRates]
  );

  const entitySummaries = useMemo(
    () =>
      computeEntitySummaries(
        records,
        statusFilter,
        entityLimits,
        currency,
        fxRates,
        historicalFxRows,
        entityLimitUnits
      ),
    [records, statusFilter, entityLimits, currency, fxRates, historicalFxRows, entityLimitUnits]
  );

  const commoditySpotColumns = useMemo(
    () => priceColumns.filter((col) => !isFxRateColumn(col)),
    [priceColumns]
  );

  const fxPriceColumns = useMemo(
    () => priceColumns.filter((col) => isFxRateColumn(col)),
    [priceColumns]
  );

  const commoditySpotSummaries = useMemo(
    () => computeSpotPriceSummaries(priceRows, commoditySpotColumns),
    [priceRows, commoditySpotColumns]
  );

  const exchangeRateSummaries = useMemo(() => {
    const fromPriceData = computeSpotPriceSummaries(priceRows, fxPriceColumns);
    if (fromPriceData.length > 0) return fromPriceData;
    return buildFallbackFxSummaries(historicalFxRows, fxRates);
  }, [priceRows, fxPriceColumns, historicalFxRows, fxRates]);

  const sumOfEntityLimitsDisplay = useMemo(() => {
    return entitySummaries.reduce((acc, item) => acc + item.mddLimit, 0);
  }, [entitySummaries]);

  const gerlUsd = useMemo(
    () => gerlMyrToUsd(gerlMyr, latestFxRates),
    [gerlMyr, latestFxRates]
  );

  const gerlDisplayLimit = useMemo(() => {
    if (currency === 'MYR') return gerlMyr;
    if (currency === 'CAD') return gerlUsd * latestFxRates.CAD;
    return gerlUsd;
  }, [currency, gerlMyr, gerlUsd, latestFxRates]);

  const entityLimitsVsGerlPct = useMemo(
    () =>
      gerlDisplayLimit > 0
        ? (sumOfEntityLimitsDisplay / gerlDisplayLimit) * 100
        : 0,
    [sumOfEntityLimitsDisplay, gerlDisplayLimit]
  );

  const groupEffectiveLimitDisplay =
    groupLimitMode === 'custom'
      ? convertAmountWithRates(customGroupLimit, customGroupLimitUnit, currency, latestFxRates)
      : sumOfEntityLimitsDisplay;

  const activeSeries = useMemo(
    () =>
      computeDailySeries(
        records,
        selectedEntity,
        statusFilter,
        currency,
        fxRates,
        historicalFxRows
      ),
    [records, selectedEntity, statusFilter, currency, fxRates, historicalFxRows]
  );

  const consolidatedSeries = useMemo(
    () =>
      computeDailySeries(
        records,
        null,
        statusFilter,
        currency,
        fxRates,
        historicalFxRows
      ),
    [records, statusFilter, currency, fxRates, historicalFxRows]
  );

  const activeScopeMddLimitDisplay = useMemo(() => {
    if (selectedEntity) {
      const rawLimit =
        entityLimits[selectedEntity] ?? getDefaultEntityLimit(selectedEntity);
      const limitUnit = entityLimitUnits[selectedEntity] ?? 'USD';
      return convertAmountWithRates(rawLimit, limitUnit, currency, latestFxRates);
    }
    return groupEffectiveLimitDisplay;
  }, [
    selectedEntity,
    entityLimits,
    entityLimitUnits,
    currency,
    latestFxRates,
    groupEffectiveLimitDisplay,
  ]);

  const activeMddMetrics = useMemo(
    () => computeMddUtilization(activeSeries, activeScopeMddLimitDisplay),
    [activeSeries, activeScopeMddLimitDisplay]
  );

  const absCurrentDrawdownDisplay = Math.abs(activeMddMetrics.currentDrawdownAmount);
  const currentDdGerlUtilizationPct = useMemo(
    () =>
      gerlDisplayLimit > 0
        ? (absCurrentDrawdownDisplay / gerlDisplayLimit) * 100
        : 0,
    [absCurrentDrawdownDisplay, gerlDisplayLimit]
  );
  const currentDdGerlHeadroomDisplay = gerlDisplayLimit - absCurrentDrawdownDisplay;
  const currentDdGerlHealthStatus = getLimitHealthStatus(currentDdGerlUtilizationPct);

  const gerlUtilizationPct = useMemo(
    () =>
      gerlDisplayLimit > 0
        ? (activeScopeMddLimitDisplay / gerlDisplayLimit) * 100
        : 0,
    [activeScopeMddLimitDisplay, gerlDisplayLimit]
  );
  const gerlHeadroomDisplay = gerlDisplayLimit - activeScopeMddLimitDisplay;
  const gerlHealthStatus = getLimitHealthStatus(gerlUtilizationPct);
  const activeLimitName = selectedEntity ? getEntityLimitName(selectedEntity) : 'MDD';
  const activeLimitFullName = selectedEntity
    ? getEntityLimitFullName(selectedEntity)
    : 'Aggregated EMR';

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

  const biggestMover = useMemo(() => {
    if (entitySummaries.length === 0) return null;
    return [...entitySummaries].sort(
      (a, b) => Math.abs(b.dailyChange) - Math.abs(a.dailyChange)
    )[0];
  }, [entitySummaries]);

  const displayMover = selectedEntity ? activeEntitySummary : biggestMover;

  const formatRemarkCause = (raw: string): string => {
    let cleaned = raw
      .trim()
      .replace(/^(?:p&l\s+movement\s+is\s+due\s+to|movement\s+is\s+due\s+to|due\s+to)\s+/i, '')
      .replace(/[.]+$/, '')
      .trim();
    if (!cleaned || cleaned.toLowerCase().startsWith('no remarks recorded')) {
      return 'EOD mark-to-market revaluation';
    }
    if (
      cleaned.length > 1 &&
      cleaned[0] === cleaned[0].toUpperCase() &&
      cleaned[1] === cleaned[1].toLowerCase() &&
      cleaned[1] !== cleaned[1].toUpperCase()
    ) {
      cleaned = cleaned[0].toLowerCase() + cleaned.slice(1);
    }
    return cleaned;
  };

  const formatSignedMil = (val: number): string => {
    const sign = val > 0 ? '+' : val < 0 ? '-' : '';
    const abs = Math.abs(val);
    const symbol = currency === 'MYR' ? 'RM ' : currency === 'CAD' ? 'C$' : '$';
    if (abs >= 1_000_000) {
      return `${sign}${symbol}${(abs / 1_000_000).toFixed(2)} mil`;
    }
    return formatSignedCurrency(val, true, currency, UNIT_FX_RATES);
  };

  const handleUpdateFxRate = (code: 'MYR' | 'CAD', rate: number) => {
    setFxRates((prev) => ({ ...prev, [code]: rate }));
  };

  const syncFxValuesToPriceRows = (
    dateKey: string,
    patch: Partial<{ MYR: number; CAD: number }>
  ) => {
    if (fxPriceColumns.length === 0) return;
    setPriceRows((prev) =>
      prev.map((row) => {
        if (row.dateKey !== dateKey) return row;
        const nextPrices = { ...row.prices };
        fxPriceColumns.forEach((col) => {
          const nk = col.key.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (nk.includes('myr') && patch.MYR !== undefined) {
            nextPrices[col.key] = patch.MYR;
          } else if (nk.includes('cad') && patch.CAD !== undefined) {
            nextPrices[col.key] = patch.CAD;
          }
        });
        return { ...row, prices: nextPrices };
      })
    );
  };

  const handleUpdateFxRow = (rowId: string, field: 'MYR' | 'CAD', value: number) => {
    const targetRow = historicalFxRows.find((r) => r.id === rowId);
    setHistoricalFxRows((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, [field]: value } : row))
    );
    if (targetRow && Number.isFinite(value) && value > 0) {
      syncFxValuesToPriceRows(targetRow.dateKey, { [field]: value });
    }
  };

  const handleAddFxRow = (dateRaw: string, myr: number, cad: number) => {
    const parsed = parseEodDate(dateRaw);
    if (!parsed) return;
    setHistoricalFxRows((prev) => {
      const idx = prev.findIndex((r) => r.dateKey === parsed.dateKey);
      if (idx !== -1) {
        const updated = [...prev];
        updated[idx] = { ...updated[idx], MYR: myr, CAD: cad };
        return updated;
      }
      return [
        ...prev,
        {
          id: `fx-manual-${parsed.dateKey}-${Date.now()}`,
          dateKey: parsed.dateKey,
          dateLabel: parsed.dateLabel,
          MYR: myr,
          CAD: cad,
        },
      ].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    });
    syncFxValuesToPriceRows(parsed.dateKey, { MYR: myr, CAD: cad });
  };

  const handleDeleteFxRow = (rowId: string) => {
    setHistoricalFxRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleResetFxRates = () => {
    setFxRates({ ...DEFAULT_FX_RATES });
    setHistoricalFxRows(DEFAULT_SAMPLE_FX_ROWS);
    setFxParseMessage(null);
  };

  const markManualPnlSource = () => {
    if (isSampleData) {
      setIsSampleData(false);
      setFileName((prev) => prev ?? 'Manual Entry');
    }
  };

  const handleAddPnlRecord = (entry: {
    dateRaw: string;
    entity: string;
    pnlToday: number;
    unit?: CurrencyCode;
    status: PnlStatusType;
    remarks: string;
  }): 'added' | 'updated' | 'invalid' => {
    const parsed = parseEodDate(entry.dateRaw);
    const cleanEntity = entry.entity.trim();
    if (!parsed || !cleanEntity || !Number.isFinite(entry.pnlToday)) {
      return 'invalid';
    }
    const rowUnit: CurrencyCode = entry.unit ?? 'USD';

    const exists = records.some(
      (r) =>
        r.dateKey === parsed.dateKey &&
        r.entity.trim().toLowerCase() === cleanEntity.toLowerCase() &&
        r.status === entry.status
    );

    setRecords((prev) => {
      const idx = prev.findIndex(
        (r) =>
          r.dateKey === parsed.dateKey &&
          r.entity.trim().toLowerCase() === cleanEntity.toLowerCase() &&
          r.status === entry.status
      );
      if (idx !== -1) {
        const updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          entity: cleanEntity,
          pnlToday: entry.pnlToday,
          unit: rowUnit,
          remarks: entry.remarks.trim(),
        };
        return updated;
      }
      return [
        ...prev,
        {
          id: `pnl-manual-${parsed.dateKey}-${cleanEntity}-${entry.status}-${Date.now()}`,
          dateKey: parsed.dateKey,
          dateLabel: parsed.dateLabel,
          entity: cleanEntity,
          pnlToday: entry.pnlToday,
          unit: rowUnit,
          status: entry.status,
          remarks: entry.remarks.trim(),
        },
      ].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    });

    markManualPnlSource();
    return exists ? 'updated' : 'added';
  };

  const handleAddPnlBatch = (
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
  ): number => {
    if (entries.length === 0) return 0;

    const fallbackParsed = parseEodDate(dateRaw);
    const resolvedEntries = entries
      .map((item) => {
        const parsed = parseEodDate(item.dateRaw ?? dateRaw) ?? fallbackParsed;
        const rowStatus = item.status ?? status;
        const cleanEntity = item.entity.trim();
        if (!parsed || !cleanEntity || !Number.isFinite(item.pnlToday)) {
          return null;
        }
        return {
          dateKey: parsed.dateKey,
          dateLabel: parsed.dateLabel,
          status: rowStatus,
          entity: cleanEntity,
          company: item.company?.trim(),
          desk: item.desk?.trim(),
          strategy: item.strategy?.trim(),
          physicalPaper: item.physicalPaper?.trim(),
          pnlToday: item.pnlToday,
          unit: item.unit,
          remarks: item.remarks.trim(),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (resolvedEntries.length === 0) return 0;

    setRecords((prev) => {
      const next = [...prev];
      resolvedEntries.forEach((item, offset) => {
        const hasSubBook = Boolean(
          item.company || item.desk || item.strategy || item.physicalPaper
        );
        const idx = next.findIndex((r) => {
          if (
            r.dateKey !== item.dateKey ||
            r.entity.trim().toLowerCase() !== item.entity.toLowerCase() ||
            r.status !== item.status
          ) {
            return false;
          }
          if (!hasSubBook) {
            return !r.company && !r.desk && !r.strategy && !r.physicalPaper;
          }
          return (
            (r.company ?? '').toLowerCase() === (item.company ?? '').toLowerCase() &&
            (r.desk ?? '').toLowerCase() === (item.desk ?? '').toLowerCase() &&
            (r.strategy ?? '').toLowerCase() === (item.strategy ?? '').toLowerCase() &&
            (r.physicalPaper ?? '').toLowerCase() === (item.physicalPaper ?? '').toLowerCase()
          );
        });
        if (idx !== -1) {
          next[idx] = {
            ...next[idx],
            entity: item.entity,
            ...(item.company ? { company: item.company } : {}),
            ...(item.desk ? { desk: item.desk } : {}),
            ...(item.strategy ? { strategy: item.strategy } : {}),
            ...(item.physicalPaper ? { physicalPaper: item.physicalPaper } : {}),
            pnlToday: item.pnlToday,
            unit: item.unit ?? next[idx].unit ?? 'USD',
            remarks: item.remarks || next[idx].remarks,
          };
        } else {
          next.push({
            id: `pnl-batch-${item.dateKey}-${item.entity}-${item.status}-${Date.now()}-${offset}`,
            dateKey: item.dateKey,
            dateLabel: item.dateLabel,
            entity: item.entity,
            ...(item.company ? { company: item.company } : {}),
            ...(item.desk ? { desk: item.desk } : {}),
            ...(item.strategy ? { strategy: item.strategy } : {}),
            ...(item.physicalPaper ? { physicalPaper: item.physicalPaper } : {}),
            pnlToday: item.pnlToday,
            unit: item.unit ?? 'USD',
            status: item.status,
            remarks: item.remarks,
          });
        }
      });
      return next.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    });

    markManualPnlSource();
    return resolvedEntries.length;
  };

  const handleUpdatePnlRecord = (
    recordId: string,
    patch: Partial<
      Pick<
        PnlRecord,
        'dateKey' | 'dateLabel' | 'pnlToday' | 'unit' | 'status' | 'remarks' | 'entity'
      >
    >
  ) => {
    setRecords((prev) =>
      prev.map((row) => (row.id === recordId ? { ...row, ...patch } : row))
    );
    markManualPnlSource();
  };

  const handleBatchPatchPnlRecords = (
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
  ): { updatedCount: number; insertedCount: number } => {
    const updateMap = new Map(updates.map((u) => [u.id, u.patch]));

    const resolvedInserts = inserts
      .map((item, offset): PnlRecord | null => {
        const parsed = parseEodDate(item.dateRaw);
        const cleanEntity = item.entity.trim();
        if (!parsed || !cleanEntity || !Number.isFinite(item.pnlToday)) return null;
        return {
          id: `pnl-paste-${parsed.dateKey}-${cleanEntity}-${item.status}-${Date.now()}-${offset}`,
          dateKey: parsed.dateKey,
          dateLabel: parsed.dateLabel,
          entity: cleanEntity,
          pnlToday: item.pnlToday,
          unit: item.unit ?? 'USD',
          status: item.status,
          remarks: item.remarks.trim(),
        };
      })
      .filter((x): x is PnlRecord => x !== null);

    setRecords((prev) => {
      const next = prev.map((row) => {
        const p = updateMap.get(row.id);
        if (!p) return row;
        return { ...row, ...p };
      });

      resolvedInserts.forEach((ins) => {
        const idx = next.findIndex(
          (r) =>
            r.dateKey === ins.dateKey &&
            r.entity.trim().toLowerCase() === ins.entity.toLowerCase() &&
            r.status === ins.status
        );
        if (idx !== -1) {
          next[idx] = {
            ...next[idx],
            entity: ins.entity,
            pnlToday: ins.pnlToday,
            unit: ins.unit ?? next[idx].unit ?? 'USD',
            remarks: ins.remarks || next[idx].remarks,
          };
        } else {
          next.push(ins);
        }
      });

      return next.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    });

    if (updates.length > 0 || resolvedInserts.length > 0) {
      markManualPnlSource();
    }
    return { updatedCount: updates.length, insertedCount: resolvedInserts.length };
  };

  const handleRestorePnlRecords = (snapshot: PnlRecord[]) => {
    setRecords(snapshot);
  };

  const handleDeletePnlRecord = (recordId: string) => {
    setRecords((prev) => prev.filter((r) => r.id !== recordId));
    markManualPnlSource();
  };

  const handleClearPnlRecords = () => {
    setRecords([]);
    setSelectedEntity(null);
    setIsSampleData(false);
    setFileName('Manual Entry');
  };

  const handleUpdateEntityLimit = (entity: string, limit: number) => {
    setEntityLimits((prev) => ({
      ...prev,
      [entity]: limit,
    }));
  };

  const handleUpdateEntityLimitUnit = (entity: string, unit: CurrencyCode) => {
    setEntityLimitUnits((prev) => ({
      ...prev,
      [entity]: unit,
    }));
  };

  const handleResetLimits = () => {
    setEntityLimits({ ...DEFAULT_ENTITY_MDD_LIMITS });
    setEntityLimitUnits({});
    setGroupLimitMode('sum');
    setGerlMyr(DEFAULT_GERL_MYR);
    setCustomGroupLimit(2_713_520_000);
    setCustomGroupLimitUnit('USD');
  };

  const remarkScopeKey = selectedEntity ?? 'GROUP';
  const activeCustomRemark = customRemarks[remarkScopeKey] ?? null;

  const escapeRemarkText = (text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const autoRemarkInitialHtml = displayMover
    ? (() => {
        const entity = escapeRemarkText(displayMover.entity);
        const cause = escapeRemarkText(formatRemarkCause(displayMover.latestRemarks));
        const delta = escapeRemarkText(formatSignedMil(displayMover.dailyChange));
        const pct = escapeRemarkText(formatSignedPercent(displayMover.dailyChangePct));
        const tone = displayMover.dailyChange >= 0 ? 'pos' : 'neg';
        return selectedEntity
          ? `The main driver for <strong>${entity}</strong> is caused by <strong>${cause}</strong>, moving the portfolio by <span data-tone="${tone}"><strong>${delta}</strong></span> (${pct}).`
          : `The main driver is caused by <strong>${cause}</strong>, mainly affecting <strong>${entity}</strong> portfolio by <span data-tone="${tone}"><strong>${delta}</strong></span> (${pct}).`;
      })()
    : '';

  const handleStartEditRemark = () => {
    setRemarkDraft(activeCustomRemark ?? autoRemarkInitialHtml);
    setIsEditingRemark(true);
  };

  const handleSaveRemark = (sanitizedHtml: string) => {
    const cleaned = sanitizedHtml.trim();
    const defaultSanitized = sanitizeRemarkHtml(autoRemarkInitialHtml);
    setCustomRemarks((prev) => {
      if (!cleaned || cleaned === defaultSanitized) {
        const next = { ...prev };
        delete next[remarkScopeKey];
        return next;
      }
      return { ...prev, [remarkScopeKey]: cleaned };
    });
    setIsEditingRemark(false);
  };

  const handleResetRemarkToAuto = () => {
    setCustomRemarks((prev) => {
      const next = { ...prev };
      delete next[remarkScopeKey];
      return next;
    });
    setIsEditingRemark(false);
  };

  const handleDownloadReport = async () => {
    if (isExportingReport) return;
    setIsDownloadMenuOpen(false);
    setIsExportingReport(true);
    try {
      const mover = displayMover;
      const fxNoteLabel =
        currency === 'USD'
          ? 'USD Base'
          : `${currency} (Latest 1 USD = ${latestFxRates[currency].toFixed(2)} · Historical FX)`;
      await downloadDashboardReportPdf({
        scopeLabel: scopeTitle,
        selectedEntity,
        statusFilter,
        currency,
        fxRates: UNIT_FX_RATES,
        fxNoteLabel,
        latestActive,
        prevActive,
        activeMddMetrics,
        activeScopeMddLimit: activeScopeMddLimitDisplay,
        movementRemarkCause: mover ? formatRemarkCause(mover.latestRemarks) : 'EOD valuation',
        movementRemarkEntity: mover?.entity ?? scopeTitle,
        movementRemarkDeltaText: mover ? formatSignedMil(mover.dailyChange) : '0.00',
        movementRemarkPctText: mover ? formatSignedPercent(mover.dailyChangePct) : '0.00%',
        movementRemarkIsPositive: (mover?.dailyChange ?? 0) >= 0,
        customMovementRemark: activeCustomRemark,
        gerlLabel: `RM ${(gerlMyr / 1_000_000_000).toFixed(2)}B`,
        gerlUsd: gerlDisplayLimit,
        gerlDisplayLimit,
        gerlUtilizationPct,
        gerlHeadroom: gerlHeadroomDisplay,
        gerlHealthStatus,
        entityLimitsVsGerlLabel: `Aggregated EMR: ${formatCurrency(sumOfEntityLimitsDisplay, true, currency, UNIT_FX_RATES)} / GERL ${formatCurrency(gerlDisplayLimit, true, currency, UNIT_FX_RATES)} (${entityLimitsVsGerlPct.toFixed(1)}%)`,
        entitySummaries,
        series: activeSeries,
        spotPriceSummaries: commoditySpotSummaries,
        fxRateSummaries: exchangeRateSummaries,
        chartView,
      });
    } finally {
      setIsExportingReport(false);
    }
  };

  const handleDownloadInteractiveHtml = () => {
    setIsDownloadMenuOpen(false);
    downloadInteractiveHtmlReport({
      records,
      priceColumns,
      priceRows,
      historicalFxRows,
      entityLimits,
      entityLimitUnits,
      groupLimitMode,
      customGroupLimit,
      customGroupLimitUnit,
      gerlMyr,
      customRemarks,
      fxRates,
      currency,
      statusFilter,
      selectedEntity,
      chartView,
      latestDateKey: latestActive?.dateKey,
    });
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
      let fxFromPriceRows: HistoricalFxRow[] = [];
      if (!priceResult.error && priceResult.rows.length > 0) {
        setPriceColumns(priceResult.columns);
        setPriceRows(priceResult.rows);
        setPriceParseMessage(null);
        fxFromPriceRows = extractFxRowsFromSpotPrices(
          priceResult.rows,
          priceResult.columns
        );
      } else {
        setPriceParseMessage(
          priceResult.error ?? `Tab "${priceTabName}" not found.`
        );
      }

      if (fxFromPriceRows.length > 0) {
        setHistoricalFxRows(fxFromPriceRows);
        setFxParseMessage(null);
      } else {
        const fxResult = parseFxDataTab(wb, fxTabName);
        if (!fxResult.error && fxResult.rows.length > 0) {
          setHistoricalFxRows(fxResult.rows);
          setFxParseMessage(null);
        } else {
          setFxParseMessage(
            fxResult.error ?? `Tab "${fxTabName}" not found. Using existing FX rates.`
          );
        }
      }

      const limitsResult = parseRiskLimitsTab(wb, 'Risk Limits');
      if (!limitsResult.error && Object.keys(limitsResult.limits).length > 0) {
        setEntityLimits((prev) => ({ ...prev, ...limitsResult.limits }));
        setEntityLimitUnits((prev) => ({ ...prev, ...limitsResult.limitUnits }));
      }

    } catch (err) {
      setParseError(
        err instanceof Error
          ? `Unable to read workbook: ${err.message}`
          : 'Unable to read Excel file.'
      );
    }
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
      const fxFromPrices = extractFxRowsFromSpotPrices(
        priceResult.rows,
        priceResult.columns
      );
      if (fxFromPrices.length > 0) {
        setHistoricalFxRows(fxFromPrices);
        setFxParseMessage(null);
      }
    } else {
      setPriceParseMessage(priceResult.error);
    }
  };

  const handleFxTabChange = (newTab: string) => {
    setFxTabName(newTab);
    if (!workbookRef) return;

    const fxResult = parseFxDataTab(workbookRef, newTab);
    if (!fxResult.error && fxResult.rows.length > 0) {
      setHistoricalFxRows(fxResult.rows);
      setFxParseMessage(null);
    } else {
      setFxParseMessage(fxResult.error);
    }
  };

  const handleUpdatePriceCell = (
    rowId: string,
    colKey: string,
    value: number | null
  ) => {
    const targetRow = priceRows.find((r) => r.id === rowId);
    setPriceRows((prev) =>
      prev.map((row) =>
        row.id === rowId
          ? { ...row, prices: { ...row.prices, [colKey]: value } }
          : row
      )
    );
    const normCol = colKey.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (
      targetRow &&
      value !== null &&
      Number.isFinite(value) &&
      value > 0 &&
      (normCol.includes('myr') || normCol.includes('cad'))
    ) {
      const fxField: 'MYR' | 'CAD' = normCol.includes('myr') ? 'MYR' : 'CAD';
      const existingFx = historicalFxRows.find((r) => r.dateKey === targetRow.dateKey);
      const fallback = getLatestFxRates(historicalFxRows, fxRates);
      handleAddFxRow(
        targetRow.dateKey,
        fxField === 'MYR' ? value : existingFx?.MYR ?? fallback.MYR,
        fxField === 'CAD' ? value : existingFx?.CAD ?? fallback.CAD
      );
    }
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

    let syncedMyr: number | null = null;
    let syncedCad: number | null = null;
    for (const [k, v] of Object.entries(values)) {
      if (v === null || !Number.isFinite(v) || v <= 0) continue;
      const nk = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (nk.includes('myr')) syncedMyr = v;
      else if (nk.includes('cad')) syncedCad = v;
    }
    if (syncedMyr !== null || syncedCad !== null) {
      const existingFx = historicalFxRows.find((r) => r.dateKey === parsed.dateKey);
      const fallback = getLatestFxRates(historicalFxRows, fxRates);
      handleAddFxRow(
        parsed.dateKey,
        syncedMyr ?? existingFx?.MYR ?? fallback.MYR,
        syncedCad ?? existingFx?.CAD ?? fallback.CAD
      );
    }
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
    setHistoricalFxRows(DEFAULT_SAMPLE_FX_ROWS);
    setIsSampleData(true);
    setFileName(null);
    setWorkbookRef(null);
    setTargetTabName('Consolidated');
    setPriceTabName('Price Data');
    setFxTabName('FX Data');
    setAvailableSheets([]);
    setParseWarnings([]);
    setParseError(null);
    setPriceParseMessage(null);
    setFxParseMessage(null);
    setSelectedEntity(null);
  };

  const handleEntityToggle = (entity: string) => {
    setSelectedEntity((prev) => (prev === entity ? null : entity));
  };

  const handleQuickAddSpotPrice = () => {
    setDataInputTarget({ tab: 'market', subTab: 'prices', ts: Date.now() });
    setActiveTab('data-input');
  };

  const handleQuickAddFxRate = () => {
    setDataInputTarget({ tab: 'market', subTab: 'fx', ts: Date.now() });
    setActiveTab('data-input');
  };

  const scopeTitle = selectedEntity
    ? selectedEntity
    : 'PETRONAS Group';

  const openEntityDeepDive = useCallback((entityName: string) => {
    setDeepDiveEntity(entityName);
    setActiveTab('entity-deep-dive');
    setIsMobileMenuOpen(false);
  }, []);

  const openDataInputTarget = useCallback(
    (target: { tab: 'import' | 'pnl' | 'market' | 'limits'; subTab?: 'prices' | 'fx' }) => {
      setDataInputTarget({ ...target, ts: Date.now() });
      setActiveTab('data-input');
      setIsMobileMenuOpen(false);
    },
    []
  );

  const dashboardMissingDataIssues = useMemo(
    () =>
      detectMissingDataIssues({
        records,
        priceColumns,
        priceRows,
        historicalFxRows,
        entityLimits,
        parseWarnings,
        scopeEntity: null,
      }),
    [records, priceColumns, priceRows, historicalFxRows, entityLimits, parseWarnings]
  );

  const resolvedDeepDiveEntity = useMemo(() => {
    if (deepDiveEntity && entitySummaries.some((s) => s.entity === deepDiveEntity)) {
      return deepDiveEntity;
    }
    return selectedEntity ?? entitySummaries[0]?.entity ?? null;
  }, [deepDiveEntity, selectedEntity, entitySummaries]);

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'entity-deep-dive', label: 'Entity Deep Dive', icon: BarChart3 },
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

        {auth.isAuthenticated && (
          <div className="pt-3 mt-1 border-t border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-100 truncate">
                {auth.userName || 'Organization User'}
              </p>
              {auth.userEmail && (
                <p className="text-[11px] text-slate-400 truncate">
                  {auth.userEmail}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                void auth.signOut();
              }}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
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

  const gerlHealthLabel =
    gerlHealthStatus === 'breach'
      ? 'Breached'
      : gerlHealthStatus === 'warning'
        ? 'Watch'
        : 'Within Limit';

  const gerlHealthColorText =
    gerlHealthStatus === 'breach'
      ? 'text-red-600'
      : gerlHealthStatus === 'warning'
        ? 'text-amber-600'
        : 'text-[#007A76]';

  const currentDdGerlHealthLabel =
    currentDdGerlHealthStatus === 'breach'
      ? 'Breached'
      : currentDdGerlHealthStatus === 'warning'
        ? 'Watch'
        : 'Within Limit';

  const currentDdGerlHealthColorText =
    currentDdGerlHealthStatus === 'breach'
      ? 'text-red-600'
      : currentDdGerlHealthStatus === 'warning'
        ? 'text-amber-600'
        : 'text-[#007A76]';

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
          <header className="h-14 lg:h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 flex justify-between items-center gap-2 px-3 sm:px-4 lg:px-6 flex-shrink-0 z-20">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(true)}
                className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center -ml-1.5 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-sm sm:text-base lg:text-lg font-bold text-slate-900 truncate">
                  {activeTab === 'dashboard'
                    ? 'P&L & Risk Dashboard'
                    : activeTab === 'entity-deep-dive'
                      ? `${resolvedDeepDiveEntity ?? 'Entity'} Deep Dive`
                      : 'Data Input'}
                </h1>
                <span className="hidden md:inline text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="hidden md:inline text-xs font-medium text-slate-500 truncate">
                  {`${scopeTitle}${latestConsolidated ? ` · EOD ${latestConsolidated.dateLabel}` : ''}`}
                </span>
                <span className="hidden sm:inline-flex">
                  <InfoTip text="Group Risk Exposure Analysis for Trading (GREAT) for PETRONAS Trading." />
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {activeTab === 'dashboard' && selectedEntity && (
                <button
                  type="button"
                  onClick={() => setSelectedEntity(null)}
                  className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#007A76] bg-[#E6F6F5] hover:bg-[#d2efed] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Group View
                </button>
              )}

              <div
                  className="hidden sm:inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80"
                  role="group"
                  aria-label="Display Currency"
                >
                  {(['USD', 'MYR', 'CAD'] as CurrencyCode[]).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCurrency(code)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                        currency === code
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>

              {activeTab === 'dashboard' && (
                <div className="relative hidden lg:block" ref={downloadMenuRef} data-download-menu="true">
                  <button
                    type="button"
                    onClick={() => setIsDownloadMenuOpen((prev) => !prev)}
                    disabled={isExportingReport}
                    aria-expanded={isDownloadMenuOpen}
                    aria-haspopup="menu"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5 text-[#00A19C]" />
                    {isExportingReport ? 'Exporting...' : 'Download Report'}
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                        isDownloadMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {isDownloadMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 mt-1.5 w-60 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-30"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleDownloadReport}
                        className="w-full px-3.5 py-2 text-left flex items-start gap-2.5 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <FileText className="w-4 h-4 text-[#00A19C] mt-0.5 shrink-0" />
                        <div>
                          <div className="text-xs font-semibold text-slate-800">
                            Single-Page PDF
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Executive laptop summary
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleDownloadInteractiveHtml}
                        className="w-full px-3.5 py-2 text-left flex items-start gap-2.5 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <Globe className="w-4 h-4 text-[#00A19C] mt-0.5 shrink-0" />
                        <div>
                          <div className="text-xs font-semibold text-slate-800">
                            Interactive HTML (Offline)
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Works offline with full filters &amp; hover
                          </div>
                        </div>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'dashboard' && (
                <button
                  type="button"
                  onClick={() => setIsEditingLimitsInline((prev) => !prev)}
                  className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isEditingLimitsInline
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  EMR &amp; GERL
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  setActiveTab(activeTab === 'data-input' ? 'dashboard' : 'data-input')
                }
                className="inline-flex items-center justify-center gap-1.5 sm:gap-2 min-h-[38px] px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {activeTab === 'data-input' ? (
                  <>
                    <LayoutDashboard className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Dashboard</span>
                    <span className="sm:hidden">Home</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Import Excel</span>
                    <span className="sm:hidden">Import</span>
                  </>
                )}
              </button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6 pb-24 md:pb-6 custom-scrollbar">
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
                    fxTabName={fxTabName}
                    fxParseMessage={fxParseMessage}
                    historicalFxRows={historicalFxRows}
                    isSampleData={isSampleData}
                    fileName={fileName}
                    targetTabName={targetTabName}
                    availableSheets={availableSheets}
                    parseWarnings={parseWarnings}
                    parseError={parseError}
                    entityLimits={entityLimits}
                    entityLimitUnits={entityLimitUnits}
                    groupLimitMode={groupLimitMode}
                    customGroupLimit={customGroupLimit}
                    customGroupLimitUnit={customGroupLimitUnit}
                    gerlMyr={gerlMyr}
                    groupEffectiveLimit={groupEffectiveLimitDisplay}
                    currency={currency}
                    fxRates={fxRates}
                    onUpdateFxRate={handleUpdateFxRate}
                    onResetFxRates={handleResetFxRates}
                    onFxTabChange={handleFxTabChange}
                    onUpdateFxRow={handleUpdateFxRow}
                    onAddFxRow={handleAddFxRow}
                    onDeleteFxRow={handleDeleteFxRow}
                    onUpdateEntityLimit={handleUpdateEntityLimit}
                    onUpdateEntityLimitUnit={handleUpdateEntityLimitUnit}
                    onGroupLimitModeChange={setGroupLimitMode}
                    onCustomGroupLimitChange={setCustomGroupLimit}
                    onCustomGroupLimitUnitChange={setCustomGroupLimitUnit}
                    onGerlMyrChange={setGerlMyr}
                    onResetLimits={handleResetLimits}
                    onFileSelected={handleFileSelected}
                    onTargetTabChange={handleTargetTabChange}
                    onPriceTabChange={handlePriceTabChange}
                    onUpdatePriceCell={handleUpdatePriceCell}
                    onAddPriceRow={handleAddPriceRow}
                    onDeletePriceRow={handleDeletePriceRow}
                    onAddPriceColumn={handleAddPriceColumn}
                    onAddPnlRecord={handleAddPnlRecord}
                    onAddPnlBatch={handleAddPnlBatch}
                    onUpdatePnlRecord={handleUpdatePnlRecord}
                    onBatchPatchPnlRecords={handleBatchPatchPnlRecords}
                    onRestorePnlRecords={handleRestorePnlRecords}
                    onDeletePnlRecord={handleDeletePnlRecord}
                    onClearPnlRecords={handleClearPnlRecords}
                    onResetToSample={handleResetToSample}
                    onNavigateDashboard={() => setActiveTab('dashboard')}
                    requestedSection={dataInputTarget}
                    lakebase={{
                      status: lakebaseStatus,
                      syncState: lakebaseSyncState,
                      lastSavedAt: lakebaseLastSavedAt,
                      lastSavedBy: lakebaseLastSavedBy,
                      errorMessage: lakebaseError,
                      onPullLatest: () => {
                        void hydrateFromLakebase();
                      },
                      onPushCurrent: () => {
                        void handlePushAllToLakebase();
                      },
                      busy: lakebaseBusy,
                    }}
                  />
                </motion.div>
              ) : activeTab === 'entity-deep-dive' && resolvedDeepDiveEntity ? (
                <motion.div
                  key={`tab-entity-deep-dive-${resolvedDeepDiveEntity}`}
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                >
                  <EntityDeepDiveView
                    entity={resolvedDeepDiveEntity}
                    entitySummaries={entitySummaries}
                    records={records}
                    currency={currency}
                    fxRates={fxRates}
                    historicalFxRows={historicalFxRows}
                    entityLimits={entityLimits}
                    onNavigateDataInput={openDataInputTarget}
                    onSelectEntity={(next) => setDeepDiveEntity(next)}
                    onBack={() => setActiveTab('dashboard')}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="tab-dashboard"
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-4 sm:space-y-5"
                >
                  {/* Mobile / Tablet Quick Action Strip (hidden on lg+ desktop where header has full controls) */}
                  <div className="lg:hidden space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="truncate font-medium">
                        {scopeTitle}
                        {latestConsolidated ? ` · EOD ${latestConsolidated.dateLabel}` : ''}
                      </span>
                      {selectedEntity && (
                        <button
                          type="button"
                          onClick={() => setSelectedEntity(null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#007A76] bg-[#E6F6F5] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Group View
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {/* Mobile currency switcher (sm+ shows in header) */}
                      <div
                        className="sm:hidden inline-flex items-center p-0.5 bg-white rounded-lg border border-slate-200 shadow-2xs"
                        role="group"
                        aria-label="Mobile Display Currency"
                      >
                        {(['USD', 'MYR', 'CAD'] as CurrencyCode[]).map((code) => (
                          <button
                            key={code}
                            type="button"
                            onClick={() => setCurrency(code)}
                            className={`min-h-[36px] px-3 text-xs font-semibold rounded-md transition-all whitespace-nowrap cursor-pointer ${
                              currency === code
                                ? 'bg-slate-900 text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {code}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2 ml-auto sm:ml-0 w-auto">
                        <button
                          type="button"
                          onClick={() => setIsEditingLimitsInline((prev) => !prev)}
                          className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isEditingLimitsInline
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>EMR &amp; GERL</span>
                        </button>

                        <div className="relative" data-download-menu="true">
                          <button
                            type="button"
                            onClick={() => setIsDownloadMenuOpen((prev) => !prev)}
                            disabled={isExportingReport}
                            aria-expanded={isDownloadMenuOpen}
                            aria-haspopup="menu"
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5 text-[#00A19C]" />
                            <span>{isExportingReport ? 'Exporting...' : 'Export'}</span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                                isDownloadMenuOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {isDownloadMenuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 mt-1.5 w-60 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-30"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={handleDownloadReport}
                                className="w-full px-3.5 py-2.5 text-left flex items-start gap-2.5 hover:bg-slate-50 transition-colors cursor-pointer"
                              >
                                <FileText className="w-4 h-4 text-[#00A19C] mt-0.5 shrink-0" />
                                <div>
                                  <div className="text-xs font-semibold text-slate-800">
                                    Single-Page PDF
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    Executive summary report
                                  </div>
                                </div>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={handleDownloadInteractiveHtml}
                                className="w-full px-3.5 py-2.5 text-left flex items-start gap-2.5 hover:bg-slate-50 transition-colors cursor-pointer"
                              >
                                <Globe className="w-4 h-4 text-[#00A19C] mt-0.5 shrink-0" />
                                <div>
                                  <div className="text-xs font-semibold text-slate-800">
                                    Interactive HTML (Offline)
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    Works offline with full filters &amp; hover
                                  </div>
                                </div>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Dismissible Missing Data Warning Banner */}
                  <MissingDataBanner
                    issues={dashboardMissingDataIssues}
                    storageKey="great_dismissed_missing_warnings_dashboard_v1"
                    onNavigate={openDataInputTarget}
                  />

                  <AnimatePresence>
                    {isEditingLimitsInline && (
                      <motion.section
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.16 }}
                        className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
                          <div className="flex items-center gap-2">
                            <ShieldAlert className="w-4 h-4 text-[#00A19C]" />
                            <h2 className="text-sm font-bold text-slate-800">
                              Aggregated EMR &amp; GERL
                            </h2>
                            <InfoTip text="Set each Entity Expected Risk Limit with its approved currency Unit (USD, MYR, or CAD) and GERL (Group Expected Risk Limit in MYR)." />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
                              {(['sum', 'custom'] as GroupLimitMode[]).map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => setGroupLimitMode(m)}
                                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                                    (m === 'sum' ? groupLimitMode !== 'custom' : groupLimitMode === 'custom')
                                      ? 'bg-white text-slate-900 shadow-xs'
                                      : 'text-slate-500 hover:text-slate-800'
                                  }`}
                                >
                                  {m === 'sum' ? 'Sum of Entities' : 'Custom Group'}
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={handleResetLimits}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                            >
                              Reset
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

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
                          {entitySummaries.map((item) => {
                            const val =
                              entityLimits[item.entity] ??
                              getDefaultEntityLimit(item.entity);
                            const unit: CurrencyCode = entityLimitUnits[item.entity] ?? 'USD';
                            const isPetco = item.entity.toUpperCase() === 'PETCO';
                            return (
                              <div
                                key={item.entity}
                                className="bg-slate-50 border border-slate-200 rounded-xl p-3"
                              >
                                <label
                                  htmlFor={`inline-limit-${item.entity}`}
                                  className="flex items-center justify-between text-xs font-bold text-slate-800 mb-1.5"
                                >
                                  <span>
                                    {item.entity}
                                    {isPetco && (
                                      <span className="ml-1 text-[10px] font-semibold text-slate-500">
                                        (Max Loss)
                                      </span>
                                    )}
                                  </span>
                                  <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                                    {formatCurrency(val, true, unit, UNIT_FX_RATES)}
                                  </span>
                                </label>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    id={`inline-limit-${item.entity}`}
                                    type="number"
                                    min={0}
                                    step={10000}
                                    value={val}
                                    onChange={(e) =>
                                      handleUpdateEntityLimit(
                                        item.entity,
                                        Math.max(0, Number(e.target.value) || 0)
                                      )
                                    }
                                    className="w-full min-w-0 px-2 py-1.5 text-xs font-semibold text-right tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
                                  />
                                  <select
                                    aria-label={`${item.entity} limit unit`}
                                    value={unit}
                                    onChange={(e) =>
                                      handleUpdateEntityLimitUnit(
                                        item.entity,
                                        e.target.value as CurrencyCode
                                      )
                                    }
                                    className="px-1.5 py-1.5 text-[11px] font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C] shrink-0"
                                  >
                                    <option value="USD">USD</option>
                                    <option value="MYR">MYR</option>
                                    <option value="CAD">CAD</option>
                                  </select>
                                </div>
                              </div>
                            );
                          })}

                          <div className="bg-[#E6F6F5]/60 border border-[#00A19C]/30 rounded-xl p-3">
                            <label
                              htmlFor="inline-limit-gerl"
                              className="flex items-center justify-between text-xs font-bold text-[#004E4B] mb-1.5"
                            >
                              <span>GERL (MYR)</span>
                              <span className="text-[11px] font-medium tabular-nums">
                                RM {(gerlMyr / 1_000_000_000).toFixed(2)}B
                              </span>
                            </label>
                            <input
                              id="inline-limit-gerl"
                              type="number"
                              min={0}
                              step={10000000}
                              value={gerlMyr}
                              onChange={(e) =>
                                setGerlMyr(
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-xs font-semibold text-right tabular-nums bg-white border border-[#00A19C]/50 rounded-lg focus:outline-none focus:border-[#00A19C]"
                            />
                            {groupLimitMode === 'custom' && (
                              <div className="mt-1.5 flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  step={1000000}
                                  aria-label="Custom Group MDD Limit"
                                  value={customGroupLimit}
                                  onChange={(e) =>
                                    setCustomGroupLimit(
                                      Math.max(0, Number(e.target.value) || 0)
                                    )
                                  }
                                  className="w-full min-w-0 px-2 py-1 text-[11px] font-semibold text-right tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C]"
                                />
                                <select
                                  aria-label="Custom Group Limit Unit"
                                  value={customGroupLimitUnit}
                                  onChange={(e) =>
                                    setCustomGroupLimitUnit(e.target.value as CurrencyCode)
                                  }
                                  className="px-1 py-1 text-[10px] font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#00A19C] shrink-0"
                                >
                                  <option value="USD">USD</option>
                                  <option value="MYR">MYR</option>
                                  <option value="CAD">CAD</option>
                                </select>
                              </div>
                            )}
                          </div>
                        </div>
                      </motion.section>
                    )}
                  </AnimatePresence>

                  {/* 1. Top 3-Card KPI Strip */}
                  <section className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
                    {/* Card 1: Consolidated / Selected Entity P&L */}
                    <div className="sm:col-span-2 md:col-span-1 bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5 flex flex-col justify-between">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`kpi-pnl-${selectedEntity ?? 'GROUP'}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                        >
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-slate-700">
                                {selectedEntity
                                  ? `${selectedEntity} P&L`
                                  : 'Consolidated P&L'}
                              </span>
                              {latestActive && (
                                <InfoTip
                                  text={`Exact ${selectedEntity ? `${selectedEntity} P&L` : 'Consolidated P&L'}: ${formatCurrency(
                                    latestActive.value,
                                    false,
                                    currency,
                                    UNIT_FX_RATES
                                  )}`}
                                />
                              )}
                            </div>
                            <span className="tabular-nums">
                              {latestActive ? latestActive.dateLabel : '-'}
                            </span>
                          </div>

                          <p
                            title={
                              latestActive
                                ? formatCurrency(
                                    latestActive.value,
                                    false,
                                    currency,
                                    UNIT_FX_RATES
                                  )
                                : undefined
                            }
                            className="mt-2.5 text-2xl font-bold tabular-nums text-slate-900 tracking-tight"
                          >
                            {latestActive
                              ? formatCurrency(latestActive.value, true, currency, UNIT_FX_RATES)
                              : '0.00'}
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
                                {formatSignedCurrency(
                                  latestActive.dailyChange,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}{' '}
                                ({formatSignedPercent(latestActive.dailyChangePct)})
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
                                  ? formatCurrency(latestActive.realized, true, currency, UNIT_FX_RATES)
                                  : '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] text-slate-500 block">
                                Unrealized
                              </span>
                              <span className="text-base font-bold text-slate-800">
                                {latestActive
                                  ? formatCurrency(
                                      latestActive.unrealized,
                                      true,
                                      currency,
                                      UNIT_FX_RATES
                                    )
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
                                text={`Exact MDD: ${formatCurrency(
                                  activeMddMetrics.maxDrawdownAmount,
                                  false,
                                  currency,
                                  UNIT_FX_RATES
                                )}. Peak ${formatCurrency(
                                  activeMddMetrics.mddPeakValue,
                                  false,
                                  currency,
                                  UNIT_FX_RATES
                                )} on ${activeMddMetrics.mddPeakDateLabel} before trough on ${activeMddMetrics.maxDrawdownDateLabel}.`}
                              />
                            </div>
                            <span className="tabular-nums font-medium text-slate-600">
                              {activeMddMetrics.maxDrawdownPct.toFixed(2)}%
                            </span>
                          </div>

                          <p
                            title={formatCurrency(
                              activeMddMetrics.maxDrawdownAmount,
                              false,
                              currency,
                              UNIT_FX_RATES
                            )}
                            className="mt-2.5 text-2xl font-bold tabular-nums text-slate-950 tracking-tight"
                          >
                            {formatCurrency(
                              activeMddMetrics.maxDrawdownAmount,
                              true,
                              currency,
                              UNIT_FX_RATES
                            )}
                          </p>

                          <div className="mt-2.5 flex items-center justify-between text-xs tabular-nums text-slate-500">
                            <span>
                              Peak <strong className="text-slate-700">{activeMddMetrics.mddPeakDateLabel}</strong> → MDD <strong className="text-slate-950">{activeMddMetrics.maxDrawdownDateLabel}</strong>
                            </span>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </div>
                  </section>

                  {/* 1a-ii. Triple Risk Speedometers: Current Drawdown vs GERL, MDD Utilization vs Aggregated EMR, & Aggregated EMR vs GERL */}
                  <section
                    aria-label="Risk Limit Speedometers"
                    className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 items-stretch"
                  >
                    {/* Speedometer 1 (Leftmost): Current Drawdown vs GERL */}
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm px-4 sm:px-5 py-4 flex flex-col">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`gauge-currdd-gerl-${selectedEntity ?? 'GROUP'}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                          className="flex-1 flex flex-col justify-between"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs pb-2 border-b border-slate-100">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-slate-800 truncate">
                                Current Drawdown vs GERL
                              </span>
                              <InfoTip
                                text={`${
                                  selectedEntity
                                    ? `${selectedEntity}'s latest drawdown from running peak`
                                    : 'Latest group drawdown from running peak'
                                }${
                                  latestActive
                                    ? ` (EOD ${latestActive.dateLabel} vs peak ${latestActive.runningPeakDateLabel})`
                                    : ''
                                } (${formatCurrency(
                                  Math.abs(activeMddMetrics.currentDrawdownAmount),
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}, ${Math.abs(activeMddMetrics.currentDrawdownPct).toFixed(2)}%) divided by GERL (MYR ${(
                                  gerlMyr / 1_000_000_000
                                ).toFixed(2)} Bil = ${formatCurrency(
                                  gerlDisplayLimit,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}). Warning at 75%, breach at 100%.`}
                              />
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className={`font-semibold whitespace-nowrap ${currentDdGerlHealthColorText}`}>
                                {currentDdGerlHealthLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => setIsEditingLimitsInline(true)}
                                className="font-semibold text-[#007A76] hover:underline whitespace-nowrap cursor-pointer"
                              >
                                Edit
                              </button>
                            </div>
                          </div>

                          <div className="mt-2.5 flex flex-col items-center">
                            <MddSpeedometer
                              utilizationPct={currentDdGerlUtilizationPct}
                              healthStatus={currentDdGerlHealthStatus}
                              limitLabel={formatCurrency(
                                gerlDisplayLimit,
                                true,
                                currency,
                                UNIT_FX_RATES
                              )}
                              ariaLabel={`Current Drawdown vs GERL gauge at ${currentDdGerlUtilizationPct.toFixed(1)}%`}
                            />
                          </div>

                          <div className="mt-3 pt-3 border-t border-slate-100 space-y-2 text-xs tabular-nums">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-500">Current Drawdown</span>
                              <span
                                className={`font-bold ${
                                  currentDdGerlHealthStatus === 'breach'
                                    ? 'text-red-600'
                                    : 'text-slate-900'
                                }`}
                              >
                                {formatCurrency(
                                  Math.abs(activeMddMetrics.currentDrawdownAmount),
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-500">
                                GERL (RM {(gerlMyr / 1_000_000_000).toFixed(2)}B)
                              </span>
                              <span className="font-bold text-[#007A76]">
                                {formatCurrency(gerlDisplayLimit, true, currency, UNIT_FX_RATES)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                              <span className="text-slate-500">GERL Headroom</span>
                              <span
                                className={`font-bold ${
                                  currentDdGerlHeadroomDisplay < 0
                                    ? 'text-red-600'
                                    : 'text-[#007A76]'
                                }`}
                              >
                                {formatCurrency(
                                  currentDdGerlHeadroomDisplay,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}
                              </span>
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    {/* Speedometer 2 (Middle): Observed MDD vs Aggregated EMR / Entity Limit */}
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm px-5 py-4 flex flex-col">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`gauge-mdd-${selectedEntity ?? 'GROUP'}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                          className="flex-1 flex flex-col justify-between"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs pb-2 border-b border-slate-100">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-slate-800 truncate">
                                {selectedEntity
                                  ? `${activeLimitName} Utilization`
                                  : 'MDD Utilization vs Aggregated EMR'}
                              </span>
                              <InfoTip
                                text={`Observed Max Drawdown divided by ${
                                  selectedEntity
                                    ? `${selectedEntity}'s ${activeLimitFullName}`
                                    : 'Aggregated EMR (sum of entity limits)'
                                } (${formatCurrency(
                                  activeMddMetrics.mddLimit,
                                  false,
                                  currency,
                                  UNIT_FX_RATES
                                )}). Warning at 75%, breach at 100%.`}
                              />
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className={`font-semibold whitespace-nowrap ${healthColorText}`}>
                                {healthLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => setIsEditingLimitsInline(true)}
                                className="font-semibold text-[#007A76] hover:underline whitespace-nowrap cursor-pointer"
                              >
                                Edit
                              </button>
                            </div>
                          </div>

                          <div className="mt-2.5 flex flex-col items-center">
                            <MddSpeedometer
                              utilizationPct={activeMddMetrics.utilizationPct}
                              healthStatus={activeMddMetrics.healthStatus}
                              limitLabel={formatCurrency(
                                activeMddMetrics.mddLimit,
                                true,
                                currency,
                                UNIT_FX_RATES
                              )}
                              ariaLabel={`MDD utilization gauge at ${activeMddMetrics.utilizationPct.toFixed(1)}%`}
                            />
                          </div>

                          <div className="mt-3 pt-3 border-t border-slate-100 space-y-2 text-xs tabular-nums">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-500">Observed MDD</span>
                              <span
                                className={`font-bold ${
                                  activeMddMetrics.healthStatus === 'breach'
                                    ? 'text-red-600'
                                    : 'text-slate-900'
                                }`}
                              >
                                {formatCurrency(
                                  Math.abs(activeMddMetrics.maxDrawdownAmount),
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-500">
                                {selectedEntity ? activeLimitFullName : 'Aggregated EMR'}
                              </span>
                              <span className="font-bold text-slate-900">
                                {formatCurrency(
                                  activeMddMetrics.mddLimit,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                              <span className="text-slate-500">Legroom</span>
                              <span
                                className={`font-bold ${
                                  activeMddMetrics.remainingLegroom < 0
                                    ? 'text-red-600'
                                    : 'text-[#007A76]'
                                }`}
                              >
                                {formatCurrency(
                                  activeMddMetrics.remainingLegroom,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}
                              </span>
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    {/* Speedometer 3 (Rightmost): Aggregated EMR / Entity Limit vs GERL */}
                    <div className="md:col-span-2 lg:col-span-1 bg-white border border-slate-200 rounded-2xl shadow-sm px-4 sm:px-5 py-4 flex flex-col">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`gauge-gerl-${selectedEntity ?? 'GROUP'}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                          className="flex-1 flex flex-col justify-between"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs pb-2 border-b border-slate-100">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-slate-800 truncate">
                                {selectedEntity
                                  ? `${activeLimitFullName} vs GERL`
                                  : 'Aggregated EMR vs GERL'}
                              </span>
                              <InfoTip
                                align="right"
                                text={`${
                                  selectedEntity
                                    ? `${selectedEntity} ${activeLimitFullName}`
                                    : 'Aggregated EMR (sum of entity limits)'
                                } (${formatCurrency(
                                  activeScopeMddLimitDisplay,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}) divided by GERL (MYR ${(gerlMyr / 1_000_000_000).toFixed(2)} Bil = ${formatCurrency(
                                  gerlDisplayLimit,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}). Warning at 75%, breach at 100%.`}
                              />
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className={`font-semibold whitespace-nowrap ${gerlHealthColorText}`}>
                                {gerlHealthLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => setIsEditingLimitsInline(true)}
                                className="font-semibold text-[#007A76] hover:underline whitespace-nowrap cursor-pointer"
                              >
                                Edit
                              </button>
                            </div>
                          </div>

                          <div className="mt-2.5 flex flex-col items-center">
                            <MddSpeedometer
                              utilizationPct={gerlUtilizationPct}
                              healthStatus={gerlHealthStatus}
                              limitLabel={formatCurrency(
                                gerlDisplayLimit,
                                true,
                                currency,
                                UNIT_FX_RATES
                              )}
                              ariaLabel={`Aggregated EMR vs GERL gauge at ${gerlUtilizationPct.toFixed(1)}%`}
                            />
                          </div>

                          <div className="mt-3 pt-3 border-t border-slate-100 space-y-2 text-xs tabular-nums">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-500">
                                {selectedEntity ? activeLimitFullName : 'Aggregated EMR'}
                              </span>
                              <span className="font-bold text-slate-900">
                                {formatCurrency(
                                  activeScopeMddLimitDisplay,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-500">
                                GERL (RM {(gerlMyr / 1_000_000_000).toFixed(2)}B)
                              </span>
                              <span className="font-bold text-[#007A76]">
                                {formatCurrency(gerlDisplayLimit, true, currency, UNIT_FX_RATES)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                              <span className="text-slate-500">GERL Headroom</span>
                              <span
                                className={`font-bold ${
                                  gerlHeadroomDisplay < 0
                                    ? 'text-red-600'
                                    : 'text-slate-700'
                                }`}
                              >
                                {formatCurrency(
                                  gerlHeadroomDisplay,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}
                              </span>
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </div>
                  </section>

                  {/* 1b. Overall Movement Remarks */}
                  {displayMover && (
                    <section
                      aria-label="Overall Movement Remarks"
                      className="bg-white border border-slate-200 rounded-2xl shadow-sm px-5 py-4"
                    >
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`remarks-${selectedEntity ?? 'GROUP'}-${statusFilter}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18 }}
                          className="flex items-start gap-2.5 sm:gap-3.5"
                        >
                          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#E6F6F5] text-[#007A76] flex items-center justify-center shrink-0">
                            <MessageSquareText className="w-4 h-4" />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                <span>Movement Remarks</span>
                                <InfoTip text="Summarizes the main driver of today's P&L movement. Click Edit to customize remarks for the current view." />
                              </div>

                              {!isEditingRemark && (
                                <div className="flex items-center gap-2 shrink-0">
                                  {activeCustomRemark && (
                                    <button
                                      type="button"
                                      onClick={handleResetRemarkToAuto}
                                      className="text-[11px] font-semibold text-slate-500 hover:text-red-600 transition-colors cursor-pointer"
                                    >
                                      Reset Auto
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={handleStartEditRemark}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#007A76] bg-[#E6F6F5] hover:bg-[#d2efed] rounded-lg transition-colors cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    Edit
                                  </button>
                                </div>
                              )}
                            </div>

                            {isEditingRemark ? (
                              <FormattedRemarkEditor
                                initialHtml={remarkDraft}
                                onSave={handleSaveRemark}
                                onCancel={() => setIsEditingRemark(false)}
                                onResetAuto={handleResetRemarkToAuto}
                                hasCustom={Boolean(activeCustomRemark)}
                              />
                            ) : activeCustomRemark ? (
                              <FormattedRemarkContent value={activeCustomRemark} />
                            ) : (
                              <p className="mt-1 text-sm text-slate-700 leading-relaxed">
                                {selectedEntity ? (
                                  <>
                                    The main driver for{' '}
                                    <span className="font-bold text-slate-900">
                                      {displayMover.entity}
                                    </span>{' '}
                                    is caused by{' '}
                                    <span className="font-semibold text-slate-900">
                                      {formatRemarkCause(displayMover.latestRemarks)}
                                    </span>
                                    , moving the portfolio by{' '}
                                    <span
                                      className={`font-bold tabular-nums ${
                                        displayMover.dailyChange >= 0
                                          ? 'text-[#007A76]'
                                          : 'text-red-600'
                                      }`}
                                    >
                                      {formatSignedMil(displayMover.dailyChange)}
                                    </span>{' '}
                                    <span className="text-xs text-slate-500 tabular-nums">
                                      ({formatSignedPercent(displayMover.dailyChangePct)})
                                    </span>
                                    .
                                  </>
                                ) : (
                                  <>
                                    The main driver is caused by{' '}
                                    <span className="font-semibold text-slate-900">
                                      {formatRemarkCause(displayMover.latestRemarks)}
                                    </span>
                                    , mainly affecting{' '}
                                    <span className="font-bold text-slate-900">
                                      {displayMover.entity}
                                    </span>{' '}
                                    portfolio by{' '}
                                    <span
                                      className={`font-bold tabular-nums ${
                                        displayMover.dailyChange >= 0
                                          ? 'text-[#007A76]'
                                          : 'text-red-600'
                                      }`}
                                    >
                                      {formatSignedMil(displayMover.dailyChange)}
                                    </span>{' '}
                                    <span className="text-xs text-slate-500 tabular-nums">
                                      ({formatSignedPercent(displayMover.dailyChangePct)})
                                    </span>
                                    .
                                  </>
                                )}
                              </p>
                            )}
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </section>
                  )}

                  {/* 2. Trading Entity P&L + Individual MDD Limit Utilization Grid */}
                  <section aria-label="Entities">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-sm font-bold text-slate-800">Entities</h2>
                        <InfoTip text="Click any entity card to isolate its P&L, drawdown, and ledger." />
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <div className="flex items-center gap-1.5 text-xs text-slate-600 tabular-nums">
                          <span>
                            Aggregated EMR:{' '}
                            <strong className="text-slate-900">
                              {formatCurrency(sumOfEntityLimitsDisplay, true, currency, UNIT_FX_RATES)}
                            </strong>{' '}
                            / GERL{' '}
                            <strong className="text-[#007A76]">
                              {formatCurrency(gerlDisplayLimit, true, currency, UNIT_FX_RATES)}
                            </strong>{' '}
                            ({entityLimitsVsGerlPct.toFixed(1)}%)
                          </span>
                          <InfoTip
                            text={`Aggregated EMR (${formatCurrency(
                              sumOfEntityLimitsDisplay,
                              true,
                              currency,
                              UNIT_FX_RATES
                            )}) vs GERL (MYR ${(gerlMyr / 1_000_000_000).toFixed(2)} Bil).`}
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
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

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-4">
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
                          <motion.div
                            key={item.entity}
                            role="button"
                            tabIndex={0}
                            layout
                            onClick={() => handleEntityToggle(item.entity)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleEntityToggle(item.entity);
                              }
                            }}
                            whileHover={{ y: -2 }}
                            whileTap={{ scale: 0.99 }}
                            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                            className={`text-left rounded-2xl p-3 sm:p-4 border transition-all cursor-pointer flex flex-col ${
                              isSelected
                                ? 'bg-slate-900 text-white border-[#00A19C] shadow-md ring-2 ring-[#00A19C]/35'
                                : isDimmed
                                  ? 'bg-white/75 text-slate-700 border-slate-200 opacity-60 hover:opacity-100 hover:border-[#00A19C]/60 shadow-xs'
                                  : 'bg-white text-slate-900 border-slate-200 hover:border-[#00A19C] shadow-sm'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                              <span
                                className={`text-xs sm:text-sm font-bold tracking-tight truncate ${
                                  isSelected ? 'text-[#2EC4B6]' : 'text-slate-900'
                                }`}
                              >
                                {item.entity}
                              </span>
                              <span
                                className={`text-[10.5px] sm:text-[11px] tabular-nums flex items-center gap-0.5 shrink-0 ${
                                  isSelected ? 'text-slate-300' : 'text-slate-500'
                                }`}
                              >
                                {item.sharePct.toFixed(1)}%
                                <ChevronRight className="w-3 h-3 opacity-70" />
                              </span>
                            </div>

                            <p className="mt-1.5 sm:mt-2 text-base sm:text-lg font-bold tabular-nums tracking-tight">
                              {formatCurrency(item.latestPnl, true, currency, UNIT_FX_RATES)}
                            </p>

                            <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] sm:text-xs tabular-nums">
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
                                {formatSignedCurrency(
                                  item.dailyChange,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}
                              </span>
                              <span className="text-slate-400 text-[11px]">
                                ({formatSignedPercent(item.dailyChangePct)})
                              </span>
                            </div>

                            <div
                              className={`mt-3 pt-2.5 border-t ${
                                isSelected ? 'border-slate-800' : 'border-slate-100'
                              }`}
                              title={`Utilized: ${formatCurrency(
                                Math.abs(item.maxDrawdownAmount),
                                false,
                                currency,
                                UNIT_FX_RATES
                              )} of ${formatCurrency(
                                item.mddLimit,
                                false,
                                currency,
                                UNIT_FX_RATES
                              )} (${getEntityLimitName(item.entity)})`}
                            >
                              <div className="flex items-center justify-between text-[11px] tabular-nums mb-1 gap-1.5">
                                <span
                                  className={`truncate font-medium ${
                                    isSelected ? 'text-slate-400' : 'text-slate-500'
                                  }`}
                                >
                                  Limits Utilization
                                </span>
                                <span className={`font-bold shrink-0 ${utilTextClass}`}>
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
                              <div
                                className={`mt-1.5 flex items-center justify-between gap-1 text-[10px] tabular-nums ${
                                  isSelected ? 'text-slate-400' : 'text-slate-500'
                                }`}
                              >
                                <span
                                  className={`font-semibold truncate ${
                                    isSelected ? 'text-slate-200' : 'text-slate-700'
                                  }`}
                                >
                                  {formatCurrency(
                                    Math.abs(item.maxDrawdownAmount),
                                    true,
                                    currency,
                                    UNIT_FX_RATES
                                  )}
                                </span>
                                <span className="shrink-0 opacity-85">
                                  / {formatCurrency(item.mddLimit, true, currency, UNIT_FX_RATES)}
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEntityDeepDive(item.entity);
                              }}
                              className={`mt-2.5 pt-2 border-t inline-flex items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                isSelected
                                  ? 'border-slate-800 text-[#2EC4B6] hover:text-white'
                                  : 'border-slate-100 text-[#007A76] hover:text-[#004E4B]'
                              }`}
                            >
                              Deep Dive
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          </motion.div>
                        );
                      })}
                    </div>
                  </section>

                  {/* 2b. All Entity Risk Speedometers */}
                  <section aria-label="Entity Risk Speedometers" className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-bold text-slate-800">
                          All Entity Risk Speedometers
                        </h2>
                        <InfoTip text="Observed MDD utilization against each entity's assigned risk limit. Click Deep Dive to inspect Realized/Unrealized, Strategy, Physical/Paper, Desk, and Company." />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 items-stretch">
                      {entitySummaries.map((item) => {
                        const isSelected = selectedEntity === item.entity;
                        const statusText =
                          item.limitHealthStatus === 'breach'
                            ? 'Breach'
                            : item.limitHealthStatus === 'warning'
                              ? 'Warning'
                              : 'Within Limit';
                        const statusColor =
                          item.limitHealthStatus === 'breach'
                            ? 'text-red-600'
                            : item.limitHealthStatus === 'warning'
                              ? 'text-amber-600'
                              : 'text-[#007A76]';

                        return (
                          <div
                            key={`speedo-${item.entity}`}
                            className={`bg-white rounded-2xl shadow-sm px-4 py-3.5 border flex flex-col justify-between transition-all ${
                              isSelected
                                ? 'border-[#00A19C] ring-1 ring-[#00A19C]/30'
                                : 'border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 text-xs">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-bold text-slate-900 truncate">
                                  {item.entity}
                                </span>
                                <span className="text-[11px] text-slate-400 truncate">
                                  {getEntityLimitName(item.entity)}
                                </span>
                              </div>
                              <span className={`font-semibold whitespace-nowrap shrink-0 ${statusColor}`}>
                                {statusText}
                              </span>
                            </div>

                            <div className="my-2 flex justify-center">
                              <MddSpeedometer
                                compact
                                utilizationPct={item.mddUtilizationPct}
                                healthStatus={item.limitHealthStatus}
                                limitLabel={formatCurrency(
                                  item.mddLimit,
                                  true,
                                  currency,
                                  UNIT_FX_RATES
                                )}
                                ariaLabel={`${item.entity} MDD utilization at ${item.mddUtilizationPct.toFixed(1)}%`}
                              />
                            </div>

                            <div className="pt-2.5 border-t border-slate-100 space-y-1.5 text-[11.5px] tabular-nums">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">Observed MDD</span>
                                <span className="font-bold text-slate-950">
                                  {formatCurrency(
                                    Math.abs(item.maxDrawdownAmount),
                                    true,
                                    currency,
                                    UNIT_FX_RATES
                                  )}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">Legroom</span>
                                <span
                                  className={`font-bold ${
                                    item.remainingLegroom < 0 ? 'text-red-600' : 'text-[#007A76]'
                                  }`}
                                >
                                  {formatCurrency(
                                    item.remainingLegroom,
                                    true,
                                    currency,
                                    UNIT_FX_RATES
                                  )}
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => openEntityDeepDive(item.entity)}
                              className="mt-3 w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-slate-50 hover:bg-[#E6F6F5] border border-slate-200 hover:border-[#00A19C]/50 text-xs font-semibold text-slate-700 hover:text-[#007A76] transition-colors cursor-pointer"
                            >
                              Deep Dive {item.entity}
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* 3. Synchronized Historical P&L & Drawdown Charts */}
                  <HistoricalPnlCharts
                    series={activeSeries}
                    scopeLabel={scopeTitle}
                    mddLimit={activeScopeMddLimitDisplay}
                    limitLabelPrefix={activeLimitFullName}
                    statusFilter={statusFilter}
                    onStatusFilterChange={setStatusFilter}
                    currency={currency}
                    chartView={chartView}
                    onChartViewChange={setChartView}
                  />

                  {/* 3b. Entity P&L Overlaid vs PETRONAS Group Trend */}
                  <EntityComparisonChart
                    records={records}
                    consolidatedSeries={consolidatedSeries}
                    entityNames={entitySummaries.map((e) => e.entity)}
                    selectedEntity={selectedEntity}
                    statusFilter={statusFilter}
                    onStatusFilterChange={setStatusFilter}
                    currency={currency}
                    fxRates={fxRates}
                    historicalFxRows={historicalFxRows}
                  />

                  {/* 4a. Commodity Spot Prices Ticker & Dynamic Price Cards */}
                  <SpotPriceCards
                    summaries={commoditySpotSummaries}
                    onQuickAddSpotPrice={handleQuickAddSpotPrice}
                    title="Spot Prices"
                    badgeText="SPOT"
                    actionLabel="Edit Prices"
                    tooltipText="Commodity market prices (crude, gas, LNG, products) read dynamically from the Price Data tab. Hover any sparkline to inspect prior dates."
                    emptyText="No commodity spot price data loaded."
                  />

                  {/* 4b. Dedicated Exchange Rates Section */}
                  <SpotPriceCards
                    summaries={exchangeRateSummaries}
                    onQuickAddSpotPrice={handleQuickAddFxRate}
                    title="Exchange Rates"
                    badgeText="FX"
                    actionLabel="Edit FX Rates"
                    tooltipText="Foreign exchange benchmark rates (USD/CAD, USD/MYR) separated from commodity spot prices. Hover any sparkline to inspect prior dates."
                    emptyText="No exchange rate data loaded."
                  />

                  {/* 5. Filtered EOD P&L & Remarks Ledger */}
                  <EntityLedgerTable
                    records={records}
                    selectedEntity={selectedEntity}
                    statusFilter={statusFilter}
                    currency={currency}
                    fxRates={fxRates}
                    historicalFxRows={historicalFxRows}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Mobile Thumb-Friendly Bottom Navigation Bar */}
          <nav
            aria-label="Mobile Navigation"
            className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
          >
            <div className="grid grid-cols-3 h-15">
              {(
                [
                  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
                  { id: 'entity-deep-dive', label: 'Deep Dive', icon: BarChart3 },
                  { id: 'data-input', label: 'Data Input', icon: FileSpreadsheet },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const isActive = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveTab(id);
                      setIsMobileMenuOpen(false);
                    }}
                    className={`flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                      isActive
                        ? 'text-[#007A76]'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    <span
                      className={`text-[10.5px] tracking-tight ${
                        isActive ? 'font-bold' : 'font-medium'
                      }`}
                    >
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        </main>
      </div>
      <AiAssistantDrawer currency={currency} selectedEntity={selectedEntity} />
    </MotionConfig>
  );
}
