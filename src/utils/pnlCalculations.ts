import {
  CurrencyCode,
  DailySeriesPoint,
  EntitySummary,
  FxRates,
  HistoricalFxRow,
  LimitHealthStatus,
  MddUtilizationMetrics,
  PnlRecord,
  SpotPriceColumn,
  SpotPriceRow,
  SpotPriceSummary,
  StatusFilter,
} from '../types/pnl';

export const DEFAULT_ENTITY_MDD_LIMITS: Record<string, number> = {
  PETCO: 1_011_020_000,
  PLL: 548_570_000,
  PEGT: 620_350_000,
  PECL: 27_600_000,
  PRefChem: 479_950_000,
  PLI: 26_030_000,
};

export const FALLBACK_ENTITY_MDD_LIMIT = 30_000_000;

// Group Expected Risk Limit (GERL) in MYR (MYR 17.22 Bil)
export const DEFAULT_GERL_MYR = 17_220_000_000;

export const DEFAULT_FX_RATES: FxRates = {
  USD: 1,
  MYR: 4.45,
  CAD: 1.41,
};

export const UNIT_FX_RATES: FxRates = {
  USD: 1,
  MYR: 1,
  CAD: 1,
};

export function getFxRateForDate(
  dateKey: string,
  currency: CurrencyCode,
  fallbackFxRates: FxRates = DEFAULT_FX_RATES,
  historicalFxRows: HistoricalFxRow[] = []
): number {
  if (currency === 'USD') return 1;
  if (historicalFxRows.length === 0) {
    return fallbackFxRates[currency] || DEFAULT_FX_RATES[currency];
  }

  const sorted = historicalFxRows
    .slice()
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  let matched: HistoricalFxRow | null = null;
  for (const row of sorted) {
    if (row.dateKey === dateKey) {
      matched = row;
      break;
    }
    if (row.dateKey < dateKey) {
      matched = row;
    } else {
      break;
    }
  }

  if (!matched) {
    matched = sorted[0];
  }

  const rate = matched?.[currency];
  return typeof rate === 'number' && rate > 0
    ? rate
    : fallbackFxRates[currency] || DEFAULT_FX_RATES[currency];
}

export function getLatestFxRates(
  historicalFxRows: HistoricalFxRow[] = [],
  fallbackFxRates: FxRates = DEFAULT_FX_RATES
): FxRates {
  if (historicalFxRows.length === 0) return fallbackFxRates;
  const latest = historicalFxRows
    .slice()
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey))[0];
  return {
    USD: 1,
    MYR: latest.MYR > 0 ? latest.MYR : fallbackFxRates.MYR,
    CAD: latest.CAD > 0 ? latest.CAD : fallbackFxRates.CAD,
  };
}

export const CURRENCY_META: Record<
  CurrencyCode,
  { code: CurrencyCode; symbol: string; label: string }
> = {
  USD: { code: 'USD', symbol: '$', label: 'US Dollar' },
  MYR: { code: 'MYR', symbol: 'RM ', label: 'Malaysian Ringgit' },
  CAD: { code: 'CAD', symbol: 'C$', label: 'Canadian Dollar' },
};

export function normalizeCurrencyUnit(
  raw: unknown,
  fallback: CurrencyCode = 'USD'
): CurrencyCode {
  const text = String(raw ?? '').trim().toUpperCase();
  if (!text) return fallback;
  if (text === 'MYR' || text === 'RM' || text.includes('MYR') || text.includes('RINGGIT')) {
    return 'MYR';
  }
  if (text === 'CAD' || text.startsWith('C$') || text.includes('CAD')) {
    return 'CAD';
  }
  if (text === 'USD' || text === 'US$' || text === '$' || text.includes('USD')) {
    return 'USD';
  }
  return fallback;
}

export function convertAmountWithRates(
  amount: number,
  fromUnit: CurrencyCode = 'USD',
  toCurrency: CurrencyCode = 'USD',
  fxRates: FxRates = DEFAULT_FX_RATES
): number {
  if (fromUnit === toCurrency) return amount;
  const fromRate =
    fromUnit === 'USD' ? 1 : fxRates[fromUnit] > 0 ? fxRates[fromUnit] : DEFAULT_FX_RATES[fromUnit];
  const toRate =
    toCurrency === 'USD'
      ? 1
      : fxRates[toCurrency] > 0
        ? fxRates[toCurrency]
        : DEFAULT_FX_RATES[toCurrency];
  return (amount / fromRate) * toRate;
}

export function convertRecordAmountForDate(
  amount: number,
  fromUnit: CurrencyCode = 'USD',
  toCurrency: CurrencyCode = 'USD',
  dateKey: string,
  fallbackFxRates: FxRates = DEFAULT_FX_RATES,
  historicalFxRows: HistoricalFxRow[] = []
): number {
  if (fromUnit === toCurrency) return amount;
  const fromRate =
    fromUnit === 'USD'
      ? 1
      : getFxRateForDate(dateKey, fromUnit, fallbackFxRates, historicalFxRows);
  const toRate =
    toCurrency === 'USD'
      ? 1
      : getFxRateForDate(dateKey, toCurrency, fallbackFxRates, historicalFxRows);
  return (amount / fromRate) * toRate;
}

export function gerlMyrToUsd(
  gerlMyr: number,
  fxRates: FxRates = DEFAULT_FX_RATES
): number {
  const rate = fxRates.MYR > 0 ? fxRates.MYR : DEFAULT_FX_RATES.MYR;
  return gerlMyr / rate;
}

export function convertCurrency(
  valueUsd: number,
  currency: CurrencyCode = 'USD',
  fxRates: FxRates = DEFAULT_FX_RATES
): number {
  const rate = currency === 'USD' ? 1 : fxRates[currency] || DEFAULT_FX_RATES[currency];
  return valueUsd * rate;
}

export function getDefaultEntityLimit(entity: string): number {
  return DEFAULT_ENTITY_MDD_LIMITS[entity] ?? DEFAULT_ENTITY_MDD_LIMITS[entity.toUpperCase()] ?? FALLBACK_ENTITY_MDD_LIMIT;
}

export function getEntityLimitName(entity: string | null | undefined): string {
  return entity?.toUpperCase() === 'PETCO' ? 'Max Loss' : 'MDD';
}

export function getEntityLimitFullName(entity: string | null | undefined): string {
  return entity?.toUpperCase() === 'PETCO' ? 'Max Loss Limit' : 'MDD Limit';
}

export function getLimitHealthStatus(utilizationPct: number): LimitHealthStatus {
  if (utilizationPct >= 100) return 'breach';
  if (utilizationPct >= 75) return 'warning';
  return 'within';
}

export function formatCurrency(
  value: number,
  compact = false,
  currency?: CurrencyCode,
  fxRates: FxRates = DEFAULT_FX_RATES
): string {
  const converted = currency ? convertCurrency(value, currency, fxRates) : value;
  const absVal = Math.abs(converted);
  const sign = converted < 0 ? '-' : '';
  const prefix = currency ? CURRENCY_META[currency].symbol : '';

  if (compact) {
    if (absVal >= 1_000_000_000) {
      return `${sign}${prefix}${(absVal / 1_000_000_000).toFixed(2)}B`;
    }
    if (absVal >= 1_000_000) {
      return `${sign}${prefix}${(absVal / 1_000_000).toFixed(2)}M`;
    }
    if (absVal >= 1_000) {
      return `${sign}${prefix}${(absVal / 1_000).toFixed(1)}K`;
    }
  }

  return `${sign}${prefix}${absVal.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSignedCurrency(
  value: number,
  compact = false,
  currency?: CurrencyCode,
  fxRates: FxRates = DEFAULT_FX_RATES
): string {
  const converted = currency ? convertCurrency(value, currency, fxRates) : value;
  const prefix = converted > 0 ? '+' : '';
  return `${prefix}${formatCurrency(converted, compact, currency, { USD: 1, MYR: 1, CAD: 1 })}`;
}

export function formatSignedPercent(value: number): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(2)}%`;
}

export function formatSpotPrice(value: number, decimals = 2): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSignedSpotPrice(value: number, decimals = 2): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${formatSpotPrice(value, decimals)}`;
}

function detectDecimals(values: number[]): number {
  let maxDec = 2;
  for (const val of values) {
    const str = String(val);
    const dotIdx = str.indexOf('.');
    if (dotIdx !== -1) {
      const frac = str.slice(dotIdx + 1).replace(/0+$/, '');
      if (frac.length >= 4) return 4;
      if (frac.length === 3) maxDec = 3;
    }
  }
  return maxDec;
}

export function computeSpotPriceSummaries(
  rows: SpotPriceRow[],
  columns: SpotPriceColumn[]
): SpotPriceSummary[] {
  const sortedRows = rows.slice().sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  return columns
    .map((col) => {
      const history: Array<{ dateKey: string; dateLabel: string; price: number }> = [];
      for (const r of sortedRows) {
        const val = r.prices[col.key];
        if (val !== null && val !== undefined && Number.isFinite(val)) {
          history.push({
            dateKey: r.dateKey,
            dateLabel: r.dateLabel,
            price: val,
          });
        }
      }

      if (history.length === 0) return null;

      const latest = history[history.length - 1];
      const prev = history.length >= 2 ? history[history.length - 2] : null;
      const change = prev ? latest.price - prev.price : 0;
      const changePct =
        prev && prev.price !== 0 ? (change / Math.abs(prev.price)) * 100 : 0;
      const decimals = detectDecimals(history.map((h) => h.price));

      return {
        key: col.key,
        label: col.label,
        unit: col.unit,
        latestDateLabel: latest.dateLabel,
        latestPrice: latest.price,
        previousPrice: prev ? prev.price : null,
        previousDateLabel: prev ? prev.dateLabel : null,
        change,
        changePct,
        decimals,
        history,
      };
    })
    .filter((item): item is SpotPriceSummary => item !== null);
}

export function isFxRateColumn(col: {
  key: string;
  label?: string;
  unit?: string;
}): boolean {
  const unitLower = (col.unit ?? '').trim().toLowerCase();
  if (unitLower === 'fx rate' || unitLower === 'fx') return true;

  const keyTrim = col.key.trim();
  const labelTrim = (col.label ?? '').trim();
  if (/^[A-Z]{3}\s*\/\s*[A-Z]{3}$/i.test(keyTrim)) return true;
  if (/^[A-Z]{3}\s*\/\s*[A-Z]{3}$/i.test(labelTrim)) return true;

  const normKey = keyTrim.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (
    normKey === 'usdmyr' ||
    normKey === 'usdcad' ||
    normKey === 'myrusd' ||
    normKey === 'cadusd'
  ) {
    return true;
  }

  return false;
}

export function buildFallbackFxSummaries(
  historicalFxRows: HistoricalFxRow[],
  fallbackFxRates: FxRates = DEFAULT_FX_RATES
): SpotPriceSummary[] {
  const fxCols: SpotPriceColumn[] = [
    { key: 'USD/CAD', label: 'USD/CAD', unit: 'FX Rate' },
    { key: 'USD/MYR', label: 'USD/MYR', unit: 'FX Rate' },
  ];

  if (historicalFxRows.length > 0) {
    const rows: SpotPriceRow[] = historicalFxRows.map((r) => ({
      id: r.id,
      dateKey: r.dateKey,
      dateLabel: r.dateLabel,
      prices: {
        'USD/CAD': r.CAD,
        'USD/MYR': r.MYR,
      },
    }));
    return computeSpotPriceSummaries(rows, fxCols);
  }

  const singleRow: SpotPriceRow[] = [
    {
      id: 'fx-fallback-single',
      dateKey: 'latest',
      dateLabel: 'Latest',
      prices: {
        'USD/CAD': fallbackFxRates.CAD,
        'USD/MYR': fallbackFxRates.MYR,
      },
    },
  ];
  return computeSpotPriceSummaries(singleRow, fxCols);
}

export function computeDailySeries(
  records: PnlRecord[],
  selectedEntity: string | null,
  statusFilter: StatusFilter = 'ALL',
  currency: CurrencyCode = 'USD',
  fallbackFxRates: FxRates = DEFAULT_FX_RATES,
  historicalFxRows: HistoricalFxRow[] = []
): DailySeriesPoint[] {
  const filtered = selectedEntity
    ? records.filter((r) => r.entity === selectedEntity)
    : records;

  const byDate = new Map<
    string,
    { dateLabel: string; realized: number; unrealized: number }
  >();

  for (const row of filtered) {
    const existing = byDate.get(row.dateKey) ?? {
      dateLabel: row.dateLabel,
      realized: 0,
      unrealized: 0,
    };

    const rowUnit: CurrencyCode = row.unit ?? 'USD';
    const convertedVal = convertRecordAmountForDate(
      row.pnlToday,
      rowUnit,
      currency,
      row.dateKey,
      fallbackFxRates,
      historicalFxRows
    );

    if (row.status === 'Realized') {
      existing.realized += convertedVal;
    } else {
      existing.unrealized += convertedVal;
    }
    byDate.set(row.dateKey, existing);
  }

  const sortedKeys = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
  const points: DailySeriesPoint[] = [];

  let runningPeak = -Infinity;
  let runningPeakDateKey = '';
  let runningPeakDateLabel = '';

  for (let i = 0; i < sortedKeys.length; i++) {
    const dateKey = sortedKeys[i];
    const bucket = byDate.get(dateKey)!;
    const realized = bucket.realized;
    const unrealized = bucket.unrealized;
    const value =
      statusFilter === 'Realized'
        ? realized
        : statusFilter === 'Unrealized'
          ? unrealized
          : realized + unrealized;

    const prevValue = i > 0 ? points[i - 1].value : null;
    const dailyChange = prevValue !== null ? value - prevValue : 0;
    const dailyChangePct =
      prevValue !== null && prevValue !== 0
        ? (dailyChange / Math.abs(prevValue)) * 100
        : 0;

    if (value >= runningPeak) {
      runningPeak = value;
      runningPeakDateKey = dateKey;
      runningPeakDateLabel = bucket.dateLabel;
    }

    const drawdownAmount = value - runningPeak;
    const drawdownPct =
      runningPeak !== 0 ? (drawdownAmount / Math.abs(runningPeak)) * 100 : 0;

    points.push({
      dateKey,
      dateLabel: bucket.dateLabel,
      realized,
      unrealized,
      value,
      dailyChange,
      dailyChangePct,
      runningPeak,
      runningPeakDateKey,
      runningPeakDateLabel,
      drawdownAmount,
      drawdownPct,
    });
  }

  return points;
}

export function computeMddUtilization(
  series: DailySeriesPoint[],
  mddLimit: number
): MddUtilizationMetrics {
  if (series.length === 0) {
    return {
      mddLimit,
      maxDrawdownAmount: 0,
      maxDrawdownPct: 0,
      maxDrawdownDateLabel: '-',
      mddPeakDateLabel: '-',
      mddPeakValue: 0,
      currentDrawdownAmount: 0,
      currentDrawdownPct: 0,
      utilizationPct: 0,
      currentUtilizationPct: 0,
      remainingLegroom: mddLimit,
      healthStatus: 'within',
    };
  }

  const worst = series.reduce((minPt, pt) =>
    pt.drawdownAmount < minPt.drawdownAmount ? pt : minPt
  );
  const latest = series[series.length - 1];

  const absMaxDd = Math.abs(worst.drawdownAmount);
  const absCurrDd = Math.abs(latest.drawdownAmount);
  const safeLimit = mddLimit > 0 ? mddLimit : 0;

  const utilizationPct = safeLimit > 0 ? (absMaxDd / safeLimit) * 100 : 0;
  const currentUtilizationPct = safeLimit > 0 ? (absCurrDd / safeLimit) * 100 : 0;
  const remainingLegroom = safeLimit - absMaxDd;

  return {
    mddLimit: safeLimit,
    maxDrawdownAmount: worst.drawdownAmount,
    maxDrawdownPct: worst.drawdownPct,
    maxDrawdownDateLabel: worst.dateLabel,
    mddPeakDateLabel: worst.runningPeakDateLabel,
    mddPeakValue: worst.runningPeak,
    currentDrawdownAmount: latest.drawdownAmount,
    currentDrawdownPct: latest.drawdownPct,
    utilizationPct,
    currentUtilizationPct,
    remainingLegroom,
    healthStatus: getLimitHealthStatus(utilizationPct),
  };
}

export function computeEntitySummaries(
  records: PnlRecord[],
  statusFilter: StatusFilter = 'ALL',
  entityLimits: Record<string, number> = {},
  currency: CurrencyCode = 'USD',
  fallbackFxRates: FxRates = DEFAULT_FX_RATES,
  historicalFxRows: HistoricalFxRow[] = [],
  entityLimitUnits: Record<string, CurrencyCode> = {}
): EntitySummary[] {
  const entities = Array.from(new Set(records.map((r) => r.entity)));
  const globalDates = Array.from(new Set(records.map((r) => r.dateKey))).sort((a, b) =>
    a.localeCompare(b)
  );
  const latestGlobalDate = globalDates[globalDates.length - 1] ?? '';
  const latestFx = getLatestFxRates(historicalFxRows, fallbackFxRates);

  const consolidatedLatest = records
    .filter((r) => r.dateKey === latestGlobalDate)
    .reduce((acc, r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return acc;
      const converted = convertRecordAmountForDate(
        r.pnlToday,
        r.unit ?? 'USD',
        currency,
        r.dateKey,
        fallbackFxRates,
        historicalFxRows
      );
      return acc + converted;
    }, 0);

  const summaries: EntitySummary[] = entities.map((entity) => {
    const series = computeDailySeries(
      records,
      entity,
      statusFilter,
      currency,
      fallbackFxRates,
      historicalFxRows
    );
    const latest = series[series.length - 1];
    const prev = series.length >= 2 ? series[series.length - 2] : null;

    const rawLimit = entityLimits[entity] ?? getDefaultEntityLimit(entity);
    const limitUnit = entityLimitUnits[entity] ?? 'USD';
    const mddLimit = convertAmountWithRates(rawLimit, limitUnit, currency, latestFx);
    const mddMetrics = computeMddUtilization(series, mddLimit);

    const entityLatestRows = records.filter(
      (r) => r.entity === entity && r.dateKey === (latest?.dateKey ?? '')
    );
    const latestRemarks =
      entityLatestRows.find((r) => r.remarks.trim().length > 0)?.remarks ??
      'No remarks recorded for this EOD.';

    const latestPnl = latest?.value ?? 0;
    const dailyChange = latest?.dailyChange ?? 0;
    const dailyChangePct = latest?.dailyChangePct ?? 0;
    const sharePct =
      consolidatedLatest !== 0 ? (latestPnl / consolidatedLatest) * 100 : 0;

    return {
      entity,
      latestDateLabel: latest?.dateLabel ?? '-',
      latestPnl,
      previousPnl: prev ? prev.value : null,
      dailyChange,
      dailyChangePct,
      realized: latest?.realized ?? 0,
      unrealized: latest?.unrealized ?? 0,
      sharePct,
      maxDrawdownPct: mddMetrics.maxDrawdownPct,
      maxDrawdownAmount: mddMetrics.maxDrawdownAmount,
      currentDrawdownAmount: mddMetrics.currentDrawdownAmount,
      mddLimit,
      mddUtilizationPct: mddMetrics.utilizationPct,
      currentUtilizationPct: mddMetrics.currentUtilizationPct,
      remainingLegroom: mddMetrics.remainingLegroom,
      limitHealthStatus: mddMetrics.healthStatus,
      latestRemarks,
    };
  });

  return summaries.sort((a, b) => b.latestPnl - a.latestPnl);
}
