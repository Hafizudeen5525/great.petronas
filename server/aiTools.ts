import type { CurrencyCode, HistoricalFxRow, PnlRecord, SpotPriceColumn, SpotPriceRow } from '../src/types/pnl.ts';
import type { SharedLakebaseDataset } from './lakebaseClient.ts';
import { isLakebaseConfigured, loadSharedDataset } from './lakebaseClient.ts';

export interface AuthorizedLakebaseContext {
  dataSource: 'lakebase' | 'none';
  scopeEntities: string[];
  retrievedSections: string[];
  recordCount: number;
  summaryJson: string;
}

const DEFAULT_RATES: Record<CurrencyCode, number> = {
  USD: 1,
  MYR: 4.45,
  CAD: 1.4,
};

const KNOWN_ENTITIES = ['PETCO', 'PLL', 'PEGT', 'PECL', 'PLI', 'PREFCHEM'];

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

function convertAmount(
  amount: number,
  fromUnit: CurrencyCode | undefined,
  toCurrency: CurrencyCode,
  fxRates: Record<CurrencyCode, number>
): number {
  const from = fromUnit ?? 'USD';
  if (from === toCurrency) return amount;
  const fromRate = fxRates[from] > 0 ? fxRates[from] : DEFAULT_RATES[from];
  const toRate = fxRates[toCurrency] > 0 ? fxRates[toCurrency] : DEFAULT_RATES[toCurrency];
  return (amount / fromRate) * toRate;
}

function roundMoney(v: number): number {
  return Math.round(v * 100) / 100;
}

function stripHtml(raw: string, maxLen: number): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function isEntityAuthorized(entity: string, allowed: string[] | 'ALL'): boolean {
  if (allowed === 'ALL') return true;
  return allowed.includes(entity.trim().toUpperCase());
}

interface QueryIntent {
  wantsFullHistory: boolean;
  wantsEntitySeries: boolean;
  wantsBreakdown: boolean;
  wantsMarketPrices: boolean;
  wantsFxHistory: boolean;
  wantsRemarks: boolean;
  wantsRawSample: boolean;
  mentionedEntities: string[];
  mentionedDates: string[];
  mentionedMonths: string[];
  daysRequested: number;
}

function detectQueryIntent(
  question: string,
  historyTexts: string[],
  authorizedEntities: string[]
): QueryIntent {
  const combined = `${historyTexts.slice(-3).join(' ')} ${question}`.toLowerCase();
  const qLower = question.toLowerCase();

  const wantsFullHistory =
    /\b(all\s+dates?|full\s+history|entire\s+history|ytd|year\s+to\s+date|since\s+inception|all\s+time|historical\s+trend|month\s+by\s+month|monthly|weekly)\b/i.test(
      qLower
    );

  const wantsBreakdown =
    /\b(desk|strategy|strategies|book|physical|paper|attribution|breakdown|component|driver|detail|granular|contributor|sub-?portfolio)\b/i.test(
      combined
    );

  const wantsMarketPrices =
    /\b(spot|price|prices|brent|gasoil|wti|crude|crack|cracks|spread|commodity|commodities|market|benchmark|mogas|naphtha|fuel\s+oil|lpg|lng|ttf|jkm)\b/i.test(
      combined
    );

  const wantsFxHistory =
    /\b(fx|forex|exchange\s+rate|currency|myr|ringgit|cad|usd|usdmry|usdmyr|usdcad|translation|revaluation)\b/i.test(
      combined
    );

  const wantsRemarks =
    /\b(remark|remarks|comment|comments|commentary|note|notes|explain|why|reason|driver|event|catalyst|summary)\b/i.test(
      combined
    );

  const wantsRawSample =
    /\b(row|rows|record|records|raw|ledger|entries|entry|table\s+of\s+dates|day\s+by\s+day|daily\s+list)\b/i.test(
      qLower
    );

  const mentionedEntities = authorizedEntities.filter((ent) => {
    const escaped = ent.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(combined);
  });

  const wantsEntitySeries =
    mentionedEntities.length > 0 ||
    /\b(compare|comparison|vs\.?|versus|ranking|rank|correlation|trend|series|volatility|swing|drawdown)\b/i.test(
      qLower
    );

  const isoDates = Array.from(
    new Set(combined.match(/\b20\d{2}-\d{2}-\d{2}\b/g) ?? [])
  );

  const mentionedMonths: string[] = [];
  for (const [name, mm] of Object.entries(MONTH_MAP)) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(qLower)) {
      mentionedMonths.push(mm);
    }
  }

  let daysRequested = 30;
  const daysMatch = qLower.match(/\blast\s+(\d{1,3})\s*(?:day|days|d|trading\s+days)\b/i);
  if (daysMatch) {
    daysRequested = Math.max(5, Math.min(180, Number(daysMatch[1]) || 30));
  } else if (/\bquarter|90\s*d|3\s*month/i.test(qLower)) {
    daysRequested = 90;
  } else if (/\b60\s*d|2\s*month/i.test(qLower)) {
    daysRequested = 60;
  } else if (wantsFullHistory) {
    daysRequested = 180;
  }

  return {
    wantsFullHistory,
    wantsEntitySeries,
    wantsBreakdown,
    wantsMarketPrices,
    wantsFxHistory,
    wantsRemarks,
    wantsRawSample,
    mentionedEntities,
    mentionedDates: isoDates,
    mentionedMonths: Array.from(new Set(mentionedMonths)),
    daysRequested,
  };
}

function summarizeSpotPrices(
  columns: SpotPriceColumn[] | undefined,
  rows: SpotPriceRow[] | undefined,
  includeHistory: boolean
) {
  if (!columns?.length || !rows?.length) return null;
  const sorted = [...rows].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  const latest = sorted[sorted.length - 1];
  const prev = sorted.length > 1 ? sorted[sorted.length - 2] : null;

  const summaries = columns.slice(0, 20).map((col) => {
    let latestVal: number | null = null;
    let latestDate = latest.dateKey;
    let prevVal: number | null = null;
    let prevDate: string | null = prev?.dateKey ?? null;

    for (let i = sorted.length - 1; i >= 0; i--) {
      const v = sorted[i].prices?.[col.key];
      if (typeof v === 'number' && Number.isFinite(v)) {
        if (latestVal === null) {
          latestVal = v;
          latestDate = sorted[i].dateKey;
        } else {
          prevVal = v;
          prevDate = sorted[i].dateKey;
          break;
        }
      }
    }

    const change =
      latestVal !== null && prevVal !== null ? roundMoney(latestVal - prevVal) : null;
    const changePct =
      change !== null && prevVal !== null && prevVal !== 0
        ? Math.round((change / Math.abs(prevVal)) * 10000) / 100
        : null;

    const entry: Record<string, unknown> = {
      name: col.label,
      unit: col.unit || null,
      latestDate,
      latestPrice: latestVal !== null ? roundMoney(latestVal) : null,
      prevDate,
      prevPrice: prevVal !== null ? roundMoney(prevVal) : null,
      change,
      changePct,
    };

    if (includeHistory) {
      entry.recentHistory = sorted.slice(-15).map((r) => ({
        date: r.dateKey,
        value:
          typeof r.prices?.[col.key] === 'number' && Number.isFinite(r.prices[col.key])
            ? roundMoney(r.prices[col.key] as number)
            : null,
      }));
    }

    return entry;
  });

  return summaries;
}

function summarizeFxHistory(rows: HistoricalFxRow[] | undefined, count: number) {
  if (!rows?.length) return null;
  const sorted = [...rows].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  return sorted.slice(-count).map((r) => ({
    date: r.dateKey,
    MYR: roundMoney(r.MYR),
    CAD: roundMoney(r.CAD),
  }));
}

function aggregateByField(
  records: PnlRecord[],
  latestDateKey: string | null,
  field: 'desk' | 'strategy' | 'physicalPaper',
  currency: CurrencyCode,
  fxRates: Record<CurrencyCode, number>
) {
  if (!latestDateKey) return null;
  const map = new Map<string, { total: number; realized: number; unrealized: number; rows: number }>();
  let anyNamed = false;

  for (const r of records) {
    if (r.dateKey !== latestDateKey) continue;
    const raw = (r[field] || '').trim();
    if (!raw) continue;
    anyNamed = true;
    const key = raw.slice(0, 60);
    const val = convertAmount(r.pnlToday, r.unit, currency, fxRates);
    const curr = map.get(key) ?? { total: 0, realized: 0, unrealized: 0, rows: 0 };
    curr.total += val;
    if (r.status === 'Unrealized') curr.unrealized += val;
    else curr.realized += val;
    curr.rows += 1;
    map.set(key, curr);
  }

  if (!anyNamed) return null;
  return Array.from(map.entries())
    .sort((a, b) => Math.abs(b[1].total) - Math.abs(a[1].total))
    .slice(0, 20)
    .map(([label, stats]) => ({
      name: label,
      total: roundMoney(stats.total),
      realized: roundMoney(stats.realized),
      unrealized: roundMoney(stats.unrealized),
      entries: stats.rows,
    }));
}

export function findUnauthorizedEntityMention(
  text: string,
  allowedEntities: string[] | 'ALL'
): string | null {
  if (allowedEntities === 'ALL') return null;
  const upper = text.toUpperCase();
  for (const ent of KNOWN_ENTITIES) {
    if (new RegExp(`\\b${ent}\\b`, 'i').test(upper) && !allowedEntities.includes(ent)) {
      return ent;
    }
  }
  return null;
}

export async function retrieveAuthorizedLakebaseContext(params: {
  allowedEntities: string[] | 'ALL';
  currency: CurrencyCode;
  selectedEntity: string | null;
  question: string;
  historyTexts: string[];
}): Promise<AuthorizedLakebaseContext> {
  const { allowedEntities, currency, selectedEntity, question, historyTexts } = params;

  if (!isLakebaseConfigured()) {
    return {
      dataSource: 'none',
      scopeEntities: allowedEntities === 'ALL' ? [] : allowedEntities,
      retrievedSections: [],
      recordCount: 0,
      summaryJson: JSON.stringify({
        note: 'Lakebase database is not currently connected in this environment. You may answer general financial/risk questions or analyze user-provided attachments, clearly noting no live Lakebase figures are available.',
      }),
    };
  }

  let dataset: SharedLakebaseDataset;
  try {
    dataset = await loadSharedDataset();
  } catch {
    return {
      dataSource: 'none',
      scopeEntities: allowedEntities === 'ALL' ? [] : allowedEntities,
      retrievedSections: [],
      recordCount: 0,
      summaryJson: JSON.stringify({
        note: 'Live Lakebase data could not be loaded for this request. Do not invent any PETRONAS GREAT figures.',
      }),
    };
  }

  const allRecords: PnlRecord[] = dataset.pnl?.records ?? [];
  const fxRates: Record<CurrencyCode, number> = {
    USD: 1,
    MYR:
      dataset.market?.fxRates?.MYR && dataset.market.fxRates.MYR > 0
        ? dataset.market.fxRates.MYR
        : DEFAULT_RATES.MYR,
    CAD:
      dataset.market?.fxRates?.CAD && dataset.market.fxRates.CAD > 0
        ? dataset.market.fxRates.CAD
        : DEFAULT_RATES.CAD,
  };

  // STRICT AUTHORIZATION FILTER FIRST — unauthorized entities never leave this function.
  const authorizedRecords = allRecords.filter((r) =>
    isEntityAuthorized(r.entity, allowedEntities)
  );
  const authorizedEntitySet = Array.from(
    new Set(authorizedRecords.map((r) => r.entity))
  ).sort();

  const intent = detectQueryIntent(question, historyTexts, authorizedEntitySet);
  const retrievedSections: string[] = ['P&L & MDD Summary'];

  let scopedRecords = authorizedRecords;
  let activeEntities = authorizedEntitySet;

  if (selectedEntity) {
    const reqUpper = selectedEntity.trim().toUpperCase();
    scopedRecords = authorizedRecords.filter(
      (r) => r.entity.trim().toUpperCase() === reqUpper
    );
    activeEntities = authorizedEntitySet.filter(
      (e) => e.trim().toUpperCase() === reqUpper
    );
  }

  // Group daily totals across scopedRecords
  const byDate = new Map<
    string,
    { label: string; realized: number; unrealized: number; total: number }
  >();
  const byEntityDate = new Map<
    string,
    Map<string, { label: string; total: number; realized: number; unrealized: number }>
  >();
  const remarksByEntity = new Map<
    string,
    Array<{ date: string; text: string }>
  >();

  for (const r of scopedRecords) {
    const val = convertAmount(r.pnlToday, r.unit, currency, fxRates);

    const day = byDate.get(r.dateKey) ?? {
      label: r.dateLabel,
      realized: 0,
      unrealized: 0,
      total: 0,
    };
    if (r.status === 'Unrealized') day.unrealized += val;
    else day.realized += val;
    day.total += val;
    byDate.set(r.dateKey, day);

    let entMap = byEntityDate.get(r.entity);
    if (!entMap) {
      entMap = new Map();
      byEntityDate.set(r.entity, entMap);
    }
    const entDay = entMap.get(r.dateKey) ?? {
      label: r.dateLabel,
      total: 0,
      realized: 0,
      unrealized: 0,
    };
    if (r.status === 'Unrealized') entDay.unrealized += val;
    else entDay.realized += val;
    entDay.total += val;
    entMap.set(r.dateKey, entDay);

    if (r.remarks) {
      const cleaned = stripHtml(r.remarks, 420);
      if (cleaned) {
        const list = remarksByEntity.get(r.entity) ?? [];
        if (!list.some((x) => x.date === r.dateKey && x.text === cleaned)) {
          list.push({ date: r.dateKey, text: cleaned });
        }
        remarksByEntity.set(r.entity, list);
      }
    }
  }

  const sortedDates = Array.from(byDate.keys()).sort();
  let runningPeak = -Infinity;
  let peakDate = '';
  let observedMdd = 0;
  let mddDate = '';
  let mddFromPeakDate = '';
  let mddPeakValue = 0;
  let currentDrawdown = 0;

  const dailySeriesAll = sortedDates.map((dk) => {
    const d = byDate.get(dk)!;
    if (d.total > runningPeak) {
      runningPeak = d.total;
      peakDate = dk;
    }
    const dd = Math.min(0, d.total - runningPeak);
    if (dd < observedMdd) {
      observedMdd = dd;
      mddDate = dk;
      mddFromPeakDate = peakDate;
      mddPeakValue = runningPeak;
    }
    currentDrawdown = dd;
    return {
      date: dk,
      total: roundMoney(d.total),
      realized: roundMoney(d.realized),
      unrealized: roundMoney(d.unrealized),
      runningPeak: roundMoney(runningPeak),
      drawdownPositive: roundMoney(Math.abs(dd)),
    };
  });

  // Daily change movers
  const dailyDeltas: Array<{ date: string; prevDate: string; change: number; total: number }> = [];
  for (let i = 1; i < dailySeriesAll.length; i++) {
    dailyDeltas.push({
      date: dailySeriesAll[i].date,
      prevDate: dailySeriesAll[i - 1].date,
      change: roundMoney(dailySeriesAll[i].total - dailySeriesAll[i - 1].total),
      total: dailySeriesAll[i].total,
    });
  }
  const topPositiveDays = [...dailyDeltas]
    .filter((d) => d.change > 0)
    .sort((a, b) => b.change - a.change)
    .slice(0, 5);
  const topNegativeDays = [...dailyDeltas]
    .filter((d) => d.change < 0)
    .sort((a, b) => a.change - b.change)
    .slice(0, 5);

  const limits = dataset.limits?.entityLimits ?? {};
  const limitUnits = dataset.limits?.entityLimitUnits ?? {};

  const entitySummaries = Array.from(byEntityDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([entity, datesMap]) => {
      const entDates = Array.from(datesMap.keys()).sort();
      const latestKey = entDates[entDates.length - 1];
      const prevKey = entDates.length > 1 ? entDates[entDates.length - 2] : null;
      const weekKey = entDates.length > 5 ? entDates[entDates.length - 6] : entDates[0];
      const latest = datesMap.get(latestKey)!;
      const prev = prevKey ? datesMap.get(prevKey)! : null;
      const weekBase = datesMap.get(weekKey)!;

      let peak = -Infinity;
      let maxDd = 0;
      let entMddDate = '';
      let minVal = Infinity;
      let minDate = '';
      let maxVal = -Infinity;
      let maxDate = '';

      for (const dk of entDates) {
        const v = datesMap.get(dk)!.total;
        if (v > maxVal) {
          maxVal = v;
          maxDate = dk;
        }
        if (v < minVal) {
          minVal = v;
          minDate = dk;
        }
        if (v > peak) peak = v;
        const dd = Math.min(0, v - peak);
        if (dd < maxDd) {
          maxDd = dd;
          entMddDate = dk;
        }
      }

      const rawLimit = limits[entity] ?? limits[entity.toUpperCase()] ?? 0;
      const rawLimitUnit = (limitUnits[entity] ?? limitUnits[entity.toUpperCase()] ?? 'USD') as CurrencyCode;
      const convertedLimit =
        rawLimit > 0 ? convertAmount(rawLimit, rawLimitUnit, currency, fxRates) : 0;
      const mddAbs = Math.abs(maxDd);
      const currDdAbs = Math.abs(Math.min(0, latest.total - peak));
      const utilizationPct =
        convertedLimit > 0 ? Math.round((mddAbs / convertedLimit) * 1000) / 10 : null;
      const remainingLegroom =
        convertedLimit > 0 ? roundMoney(convertedLimit - mddAbs) : null;

      const sortedEntityRemarks = (remarksByEntity.get(entity) ?? []).sort((a, b) =>
        b.date.localeCompare(a.date)
      );

      return {
        entity,
        dateCount: entDates.length,
        firstDate: entDates[0],
        latestDate: latestKey,
        latestPnl: roundMoney(latest.total),
        dailyChange: prev ? roundMoney(latest.total - prev.total) : 0,
        approx5DayChange: roundMoney(latest.total - weekBase.total),
        realized: roundMoney(latest.realized),
        unrealized: roundMoney(latest.unrealized),
        periodHigh: { date: maxDate, value: roundMoney(maxVal) },
        periodLow: { date: minDate, value: roundMoney(minVal) },
        observedMddPositive: roundMoney(mddAbs),
        observedMddDate: entMddDate || null,
        currentDrawdownPositive: roundMoney(currDdAbs),
        mddLimit: convertedLimit > 0 ? roundMoney(convertedLimit) : null,
        utilizationPct,
        remainingLegroom,
        latestRemarks: sortedEntityRemarks.slice(0, intent.wantsRemarks ? 5 : 2),
      };
    });

  // Dynamically selected daily trend window (up to 180 points for full-history questions)
  let selectedDailyTrend = dailySeriesAll.slice(-Math.min(intent.daysRequested, 45));
  if (intent.wantsFullHistory || intent.daysRequested > 45) {
    selectedDailyTrend = dailySeriesAll.slice(-Math.min(intent.daysRequested, 120));
    retrievedSections.push(`Historical Trend (${selectedDailyTrend.length} days)`);
  }

  // Monthly rollups when history spans multiple months
  const monthlyMap = new Map<
    string,
    { month: string; firstDate: string; lastDate: string; endPnl: number; minPnl: number; maxPnl: number; realized: number; unrealized: number }
  >();
  for (const pt of dailySeriesAll) {
    const ym = pt.date.slice(0, 7);
    const curr = monthlyMap.get(ym);
    if (!curr) {
      monthlyMap.set(ym, {
        month: ym,
        firstDate: pt.date,
        lastDate: pt.date,
        endPnl: pt.total,
        minPnl: pt.total,
        maxPnl: pt.total,
        realized: pt.realized,
        unrealized: pt.unrealized,
      });
    } else {
      curr.lastDate = pt.date;
      curr.endPnl = pt.total;
      curr.realized = pt.realized;
      curr.unrealized = pt.unrealized;
      curr.minPnl = Math.min(curr.minPnl, pt.total);
      curr.maxPnl = Math.max(curr.maxPnl, pt.total);
    }
  }

  // Date/month filtered drill-down records when user references specific dates or months
  const drilldownDates = dailySeriesAll.filter(
    (d) =>
      intent.mentionedDates.includes(d.date) ||
      intent.mentionedMonths.includes(d.date.slice(5, 7))
  );

  // Per-entity time series when comparing entities or asking about specific authorized entities
  let entityTimeSeries: Record<string, Array<{ date: string; total: number; realized: number; unrealized: number }>> | null = null;
  if (intent.wantsEntitySeries) {
    const targetEntities =
      intent.mentionedEntities.length > 0
        ? intent.mentionedEntities.filter((e) => activeEntities.includes(e))
        : activeEntities.slice(0, 6);
    if (targetEntities.length > 0) {
      const seriesDays = targetEntities.length <= 2 ? Math.min(intent.daysRequested, 45) : 15;
      entityTimeSeries = {};
      for (const ent of targetEntities) {
        const entMap = byEntityDate.get(ent);
        if (!entMap) continue;
        const keys = Array.from(entMap.keys()).sort().slice(-seriesDays);
        entityTimeSeries[ent] = keys.map((dk) => {
          const d = entMap.get(dk)!;
          return {
            date: dk,
            total: roundMoney(d.total),
            realized: roundMoney(d.realized),
            unrealized: roundMoney(d.unrealized),
          };
        });
      }
      retrievedSections.push(`Entity Series (${targetEntities.join(', ')})`);
    }
  }

  const latestDateKey = sortedDates[sortedDates.length - 1] ?? null;
  const latestAgg = latestDateKey ? byDate.get(latestDateKey)! : null;

  // Sub-breakdowns (Desk / Strategy / Physical vs Paper)
  const deskBreakdown = aggregateByField(scopedRecords, latestDateKey, 'desk', currency, fxRates);
  const strategyBreakdown = aggregateByField(scopedRecords, latestDateKey, 'strategy', currency, fxRates);
  const physicalPaperBreakdown = aggregateByField(scopedRecords, latestDateKey, 'physicalPaper', currency, fxRates);
  if (deskBreakdown || strategyBreakdown || physicalPaperBreakdown) {
    retrievedSections.push('Desk/Strategy Breakdown');
  }

  // Raw granular entries for specific requested dates/remarks/tables
  let granularEntries: Array<Record<string, unknown>> | null = null;
  if (intent.wantsRawSample || intent.mentionedDates.length > 0 || (intent.wantsBreakdown && selectedEntity)) {
    const targetDateSet =
      intent.mentionedDates.length > 0
        ? new Set(intent.mentionedDates)
        : latestDateKey
          ? new Set([latestDateKey])
          : new Set<string>();
    const matching = scopedRecords
      .filter((r) => (targetDateSet.size > 0 ? targetDateSet.has(r.dateKey) : true))
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey) || Math.abs(b.pnlToday) - Math.abs(a.pnlToday))
      .slice(0, 60);
    if (matching.length > 0) {
      granularEntries = matching.map((r) => ({
        date: r.dateKey,
        entity: r.entity,
        desk: r.desk || null,
        strategy: r.strategy || null,
        physicalPaper: r.physicalPaper || null,
        status: r.status,
        pnlConverted: roundMoney(convertAmount(r.pnlToday, r.unit, currency, fxRates)),
        remark: r.remarks ? stripHtml(r.remarks, 200) : null,
      }));
      retrievedSections.push(`Granular Records (${granularEntries.length})`);
    }
  }

  // Spot Prices & FX
  const spotPrices = summarizeSpotPrices(
    dataset.market?.priceColumns,
    dataset.market?.priceRows,
    intent.wantsMarketPrices
  );
  if (spotPrices && spotPrices.length > 0) {
    retrievedSections.push(intent.wantsMarketPrices ? 'Spot Prices & History' : 'Spot Prices');
  }

  const fxHistory = summarizeFxHistory(
    dataset.market?.historicalFxRows,
    intent.wantsFxHistory ? 25 : 5
  );
  if (fxHistory && fxHistory.length > 0 && intent.wantsFxHistory) {
    retrievedSections.push('FX History');
  }

  // Group-level limits & custom remarks ONLY when caller has ALL entity access
  const groupLimits =
    allowedEntities === 'ALL' && dataset.limits
      ? {
          gerlLimitConverted: dataset.limits.gerlMyr
            ? roundMoney(convertAmount(dataset.limits.gerlMyr, 'MYR', currency, fxRates))
            : null,
          gerlMyr: dataset.limits.gerlMyr || null,
          groupLimitMode: dataset.limits.groupLimitMode || null,
          customGroupLimit: dataset.limits.customGroupLimit
            ? roundMoney(
                convertAmount(
                  dataset.limits.customGroupLimit,
                  dataset.limits.customGroupLimitUnit || 'USD',
                  currency,
                  fxRates
                )
              )
            : null,
        }
      : null;

  const customRemarks: Record<string, string> = {};
  if (dataset.remarks?.customRemarks) {
    for (const [key, val] of Object.entries(dataset.remarks.customRemarks)) {
      if (!val || typeof val !== 'string') continue;
      if (allowedEntities !== 'ALL') {
        const keyUpper = key.toUpperCase();
        const belongsToAllowed = allowedEntities.some((e) => keyUpper.includes(e));
        if (!belongsToAllowed) continue;
      }
      const clean = stripHtml(val, 600);
      if (clean) customRemarks[key] = clean;
    }
    if (Object.keys(customRemarks).length > 0) {
      retrievedSections.push('Dashboard Commentary');
    }
  }

  const summary: Record<string, unknown> = {
    source: 'Databricks Lakebase (shared team dataset, read-only)',
    sourceFileName: dataset.pnl?.fileName ?? null,
    isSampleData: dataset.pnl?.isSampleData ?? false,
    lastUpdatedAt: dataset.lastUpdatedAt ?? null,
    reportingCurrency: currency,
    fxRates,
    authorizedScope: activeEntities.length > 0 ? activeEntities : ['No records in authorized scope'],
    totalAuthorizedRecords: scopedRecords.length,
    dateRangeAvailable:
      sortedDates.length > 0
        ? { from: sortedDates[0], to: sortedDates[sortedDates.length - 1], tradingDays: sortedDates.length }
        : null,
    latestSnapshot: latestAgg
      ? {
          date: latestDateKey,
          totalPnl: roundMoney(latestAgg.total),
          realized: roundMoney(latestAgg.realized),
          unrealized: roundMoney(latestAgg.unrealized),
          dailyChange:
            dailyDeltas.length > 0 ? dailyDeltas[dailyDeltas.length - 1].change : 0,
        }
      : null,
    drawdownAndRisk: {
      observedMddPositive: roundMoney(Math.abs(observedMdd)),
      observedMddDate: mddDate || null,
      mddPeakDate: mddFromPeakDate || null,
      mddPeakValue: roundMoney(mddPeakValue),
      currentDrawdownPositive: roundMoney(Math.abs(currentDrawdown)),
      groupLimits,
    },
    biggestDailyMoves: {
      topGains: topPositiveDays,
      topLosses: topNegativeDays,
    },
    entities: entitySummaries,
    monthlySummary: monthlyMap.size > 1 ? Array.from(monthlyMap.values()).slice(-18) : null,
    dailyTrend: selectedDailyTrend,
  };

  if (drilldownDates.length > 0) {
    summary.matchedRequestedDates = drilldownDates.slice(-60);
    retrievedSections.push(`Date Filter (${drilldownDates.length} days)`);
  }
  if (entityTimeSeries) {
    summary.entityTimeSeries = entityTimeSeries;
  }
  if (deskBreakdown) summary.latestDeskBreakdown = deskBreakdown;
  if (strategyBreakdown) summary.latestStrategyBreakdown = strategyBreakdown;
  if (physicalPaperBreakdown) summary.latestPhysicalPaperBreakdown = physicalPaperBreakdown;
  if (granularEntries) summary.granularEntries = granularEntries;
  if (spotPrices) summary.spotPrices = spotPrices;
  if (fxHistory) summary.fxHistory = fxHistory;
  if (Object.keys(customRemarks).length > 0) summary.customDashboardRemarks = customRemarks;

  return {
    dataSource: 'lakebase',
    scopeEntities: activeEntities,
    retrievedSections,
    recordCount: scopedRecords.length,
    summaryJson: JSON.stringify(summary),
  };
}
