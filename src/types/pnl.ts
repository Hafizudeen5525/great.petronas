export type PnlStatusType = 'Realized' | 'Unrealized';

export type StatusFilter = 'ALL' | PnlStatusType;

export type LimitHealthStatus = 'within' | 'warning' | 'breach';

export type GroupLimitMode = 'gerl' | 'sum' | 'custom';

export type CurrencyCode = 'USD' | 'MYR' | 'CAD';

export type FxRates = Record<CurrencyCode, number>;

export interface HistoricalFxRow {
  id: string;
  dateKey: string; // YYYY-MM-DD
  dateLabel: string; // e.g., "04 Dec"
  MYR: number; // 1 USD = X MYR
  CAD: number; // 1 USD = X CAD
}

export interface FxParseResult {
  rows: HistoricalFxRow[];
  matchedSheet: string | null;
  error: string | null;
}

export interface PnlRecord {
  id: string;
  dateKey: string; // YYYY-MM-DD for accurate chronological sorting
  dateLabel: string; // e.g., "03 Dec"
  entity: string; // e.g., "PLL", "PETCO", "PEGT", "PLI", "PECL", "PRefChem"
  company?: string;
  desk?: string;
  strategy?: string;
  physicalPaper?: string;
  pnlToday: number;
  unit?: CurrencyCode; // Reporting currency of pnlToday: USD, MYR, or CAD (defaults to USD)
  status: PnlStatusType;
  remarks: string;
}

export interface SpotPriceColumn {
  key: string; // Original column header e.g. "Gasoil Brent Cracks (USD/bbl)"
  label: string; // Display name e.g. "Gasoil Brent Cracks"
  unit: string; // Extracted unit e.g. "USD/bbl"
}

export interface SpotPriceRow {
  id: string;
  dateKey: string; // YYYY-MM-DD
  dateLabel: string; // e.g. "03 Dec"
  prices: Record<string, number | null>;
}

export interface SpotPriceSummary {
  key: string;
  label: string;
  unit: string;
  latestDateLabel: string;
  latestPrice: number;
  previousPrice: number | null;
  previousDateLabel: string | null;
  change: number;
  changePct: number;
  decimals: number;
  history: Array<{ dateKey: string; dateLabel: string; price: number }>;
}

export interface SpotPriceParseResult {
  rows: SpotPriceRow[];
  columns: SpotPriceColumn[];
  matchedSheet: string | null;
  error: string | null;
}

export interface DailySeriesPoint {
  dateKey: string;
  dateLabel: string;
  realized: number;
  unrealized: number;
  value: number; // Selected status filter total
  dailyChange: number;
  dailyChangePct: number;
  runningPeak: number;
  runningPeakDateKey: string;
  runningPeakDateLabel: string;
  drawdownAmount: number; // <= 0
  drawdownPct: number; // <= 0
}

export interface MddUtilizationMetrics {
  mddLimit: number;
  maxDrawdownAmount: number; // <= 0
  maxDrawdownPct: number; // <= 0
  maxDrawdownDateLabel: string;
  mddPeakDateLabel: string;
  mddPeakValue: number;
  currentDrawdownAmount: number; // <= 0
  currentDrawdownPct: number; // <= 0
  utilizationPct: number; // |maxDrawdownAmount| / mddLimit * 100
  currentUtilizationPct: number; // |currentDrawdownAmount| / mddLimit * 100
  remainingLegroom: number; // mddLimit - |maxDrawdownAmount|
  healthStatus: LimitHealthStatus;
}

export interface EntitySummary {
  entity: string;
  latestDateLabel: string;
  latestPnl: number;
  previousPnl: number | null;
  dailyChange: number;
  dailyChangePct: number;
  realized: number;
  unrealized: number;
  sharePct: number;
  maxDrawdownPct: number;
  maxDrawdownAmount: number;
  currentDrawdownAmount: number;
  mddLimit: number;
  mddUtilizationPct: number;
  currentUtilizationPct: number;
  remainingLegroom: number;
  limitHealthStatus: LimitHealthStatus;
  latestRemarks: string;
}

export interface WorkbookParseResult {
  records: PnlRecord[];
  sheetNames: string[];
  matchedSheet: string | null;
  warnings: string[];
  error: string | null;
  rowCountRaw: number;
}

export interface RiskLimitParseResult {
  limits: Record<string, number>;
  limitUnits: Record<string, CurrencyCode>;
  matchedSheet: string | null;
  error: string | null;
}

export type PllColumnGroup =
  | 'summary'
  | 'strategy'
  | 'financial'
  | 'physical'
  | 'paper'
  | 'net'
  | 'risk';

export const PLL_PHYSICAL_INDICES = [
  'JCC',
  'BRIPE',
  'Dated Brent',
  'JKM',
  'HH',
  'HH Last Day',
  'TTF',
  'NBP',
  'AECO',
  'Station 2',
] as const;

export const PLL_PAPER_INDICES = [
  'JCC',
  'BRIPE',
  'Dated Brent',
  'JKM',
  'HH',
  'TTF',
  'NBP',
  'AECO',
] as const;

export const PLL_NET_INDICES = [
  'JCC',
  'BRIPE',
  'Dated Brent',
  'JKM',
  'HH',
  'TTF',
  'NBP',
  'AECO',
] as const;

export type PllPhysicalIndex = (typeof PLL_PHYSICAL_INDICES)[number];
export type PllPaperIndex = (typeof PLL_PAPER_INDICES)[number];
export type PllNetIndex = (typeof PLL_NET_INDICES)[number];

export interface PllStrategyRecord {
  id: string;
  // A–M: Strategy and cargo information (0..12)
  portfolio: string;
  sourceFile: string;
  no: number | string;
  strategyName: string;
  pnlBucket: PnlStatusType;
  source: string;
  buyer: string;
  incoterms: string;
  loadingMonth: string;
  deliveryMonth: string;
  loadedVolume: number;
  deliveredVolume: number;
  optimized: string;

  // N–AB: Financial and P&L information (13..27)
  finalPurchaseCost: number;
  reconciledPurchaseCost: number | null;
  finalSalesRevenue: number;
  reconciledSalesRevenue: number | null;
  finalTotalCost: number;
  finalPhysicalPnl: number;
  hedgingPnlRealized: number;
  hedgingPnlUnrealized: number;
  totalHedgingPnl: number;
  finalTotalPnl: number;
  purchaseCostBase: number;
  salesRevenueBase: number;
  totalCostBase: number;
  physicalPnlBase: number;
  physicalPnlOpt: number;

  // AC–AL: Physical Exposure (28..37)
  physicalExposure: Record<PllPhysicalIndex, number>;

  // AM–AT: Paper Exposure (38..45)
  paperExposure: Record<PllPaperIndex, number>;

  // AU–BB: Net Exposure (46..53)
  netExposure: Record<PllNetIndex, number>;

  // BC–BF: Risk Analysis (54..57)
  overhedgeNormal: string;
  overhedgeProxy: string;
  openPosition: string;
  timeToClose: number | null;
}

export interface PllMasterParseResult {
  records: PllStrategyRecord[];
  matchedSheet: string | null;
  warnings: string[];
  error: string | null;
}
