import * as XLSX from 'xlsx';
import {
  CurrencyCode,
  FxParseResult,
  HistoricalFxRow,
  PnlRecord,
  PnlStatusType,
  RiskLimitParseResult,
  SpotPriceColumn,
  SpotPriceParseResult,
  SpotPriceRow,
  WorkbookParseResult,
} from '../types/pnl';
import { normalizeCurrencyUnit } from './pnlCalculations';

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_LOOKUP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function formatDateOutput(year: number, monthIndex: number, day: number): {
  dateKey: string;
  dateLabel: string;
} {
  const safeMonth = Math.max(0, Math.min(11, monthIndex));
  const safeDay = Math.max(1, Math.min(31, day));
  return {
    dateKey: `${year}-${pad2(safeMonth + 1)}-${pad2(safeDay)}`,
    dateLabel: `${pad2(safeDay)} ${MONTH_NAMES[safeMonth]}`,
  };
}

export function parseEodDate(raw: unknown, fallbackYear = 2026): {
  dateKey: string;
  dateLabel: string;
} | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return formatDateOutput(raw.getFullYear(), raw.getMonth(), raw.getDate());
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return formatDateOutput(parsed.y, parsed.m - 1, parsed.d);
    }
  }

  const text = String(raw).trim();
  if (!text) return null;

  const ddmmyyAlpha = text.match(/^(\d{1,2})[\s\-/]+([A-Za-z]{3,9})(?:[\s\-/,]+(\d{2,4}))?$/);
  if (ddmmyyAlpha) {
    const day = parseInt(ddmmyyAlpha[1], 10);
    const monKey = ddmmyyAlpha[2].toLowerCase();
    const monthIndex = MONTH_LOOKUP[monKey];
    if (monthIndex !== undefined) {
      let year = fallbackYear;
      if (ddmmyyAlpha[3]) {
        const yNum = parseInt(ddmmyyAlpha[3], 10);
        year = yNum < 100 ? 2000 + yNum : yNum;
      }
      return formatDateOutput(year, monthIndex, day);
    }
  }

  const isoMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return formatDateOutput(
      parseInt(isoMatch[1], 10),
      parseInt(isoMatch[2], 10) - 1,
      parseInt(isoMatch[3], 10)
    );
  }

  const dmySlash = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmySlash) {
    const p1 = parseInt(dmySlash[1], 10);
    const p2 = parseInt(dmySlash[2], 10);
    let year = parseInt(dmySlash[3], 10);
    if (year < 100) year += 2000;
    const day = p2 > 12 ? p2 : p1;
    const month = p2 > 12 ? p1 - 1 : p2 - 1;
    return formatDateOutput(year, month, day);
  }

  const nativeDate = new Date(text);
  if (!Number.isNaN(nativeDate.getTime())) {
    return formatDateOutput(
      nativeDate.getFullYear(),
      nativeDate.getMonth(),
      nativeDate.getDate()
    );
  }

  return null;
}

export function parseNumericPnl(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (raw === null || raw === undefined) return null;
  let str = String(raw).trim();
  if (!str) return null;

  let negative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    negative = true;
    str = str.slice(1, -1);
  }
  const cleaned = str.replace(/[^0-9.-]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (Number.isNaN(num)) return null;
  return negative ? -Math.abs(num) : num;
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findColumnKey(
  headers: string[],
  candidates: string[],
  containsAny: string[]
): string | null {
  const normalizedMap = new Map<string, string>();
  for (const h of headers) {
    normalizedMap.set(normalizeHeader(h), h);
  }

  for (const cand of candidates) {
    const found = normalizedMap.get(normalizeHeader(cand));
    if (found) return found;
  }

  for (const h of headers) {
    const nh = normalizeHeader(h);
    if (containsAny.some((sub) => nh.includes(sub))) {
      return h;
    }
  }

  return null;
}

function normalizeStatus(raw: unknown): PnlStatusType {
  const text = String(raw ?? '').trim().toLowerCase();
  if (text.includes('unreal')) return 'Unrealized';
  return 'Realized';
}

export function parseSpotPriceColumnHeader(rawHeader: string): SpotPriceColumn {
  const trimmed = rawHeader.trim();
  const unitMatch = trimmed.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (unitMatch) {
    return {
      key: trimmed,
      label: unitMatch[1].trim(),
      unit: unitMatch[2].trim(),
    };
  }
  return {
    key: trimmed,
    label: trimmed,
    unit: 'USD',
  };
}

export function readWorkbookFromBuffer(buffer: ArrayBuffer): XLSX.WorkBook {
  return XLSX.read(buffer, { type: 'array', cellDates: false });
}

export function parseWorkbookTab(
  workbook: XLSX.WorkBook,
  targetTabName: string
): WorkbookParseResult {
  const sheetNames = workbook.SheetNames ?? [];
  const trimmedTarget = targetTabName.trim();

  const matchedSheet =
    sheetNames.find((name) => name.trim() === trimmedTarget) ??
    sheetNames.find((name) => name.trim().toLowerCase() === trimmedTarget.toLowerCase()) ??
    null;

  if (!matchedSheet) {
    return {
      records: [],
      sheetNames,
      matchedSheet: null,
      warnings: [],
      error: `Tab "${targetTabName}" was not found in this workbook. Select an available tab below or adjust the target tab name.`,
      rowCountRaw: 0,
    };
  }

  const worksheet = workbook.Sheets[matchedSheet];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
    raw: true,
  });

  if (rows.length === 0) {
    return {
      records: [],
      sheetNames,
      matchedSheet,
      warnings: [],
      error: `Tab "${matchedSheet}" is empty. Expected columns: EOD, Trading Entity, P&L Today, Unit (USD/MYR/CAD), Status (Realized/Unrealized), Remarks.`,
      rowCountRaw: 0,
    };
  }

  const headers = Object.keys(rows[0]);
  const eodCol = findColumnKey(headers, ['EOD', 'Date', 'As Of Date'], ['eod', 'date']);
  const entityCol = findColumnKey(
    headers,
    ['Trading Entity', 'Entity', 'Book'],
    ['entity', 'trading']
  );
  const pnlCol = findColumnKey(
    headers,
    ['P&L Today', 'PnL Today', 'P&L', 'PnL', 'Amount'],
    ['pnl', 'pl', 'profit']
  );
  const unitCol = findColumnKey(
    headers,
    ['Unit', 'Currency', 'CCY', 'Curr'],
    ['unit', 'currency', 'ccy']
  );
  const statusCol = findColumnKey(
    headers,
    ['Status (Realized/Unrealized)', 'Status', 'Type'],
    ['status', 'realized']
  );
  const remarksCol = findColumnKey(
    headers,
    ['Remarks', 'Notes', 'Commentary', 'Comment'],
    ['remark', 'note', 'comment']
  );

  if (!eodCol || !entityCol || !pnlCol) {
    return {
      records: [],
      sheetNames,
      matchedSheet,
      warnings: [],
      error: `Missing required columns in "${matchedSheet}". Found: [${headers.join(', ')}]. Expected: EOD, Trading Entity, P&L Today.`,
      rowCountRaw: rows.length,
    };
  }

  const warnings: string[] = [];
  if (!unitCol) {
    warnings.push('No "Unit" column detected; defaulting P&L rows to USD.');
  }
  if (!statusCol) {
    warnings.push('No "Status (Realized/Unrealized)" column detected; defaulting rows to Realized.');
  }

  const records: PnlRecord[] = [];
  let skipped = 0;

  rows.forEach((row, index) => {
    const parsedDate = parseEodDate(row[eodCol]);
    const entityRaw = String(row[entityCol] ?? '').trim();
    const pnlVal = parseNumericPnl(row[pnlCol]);

    if (!parsedDate || !entityRaw || pnlVal === null) {
      skipped++;
      return;
    }

    records.push({
      id: `row-${index}-${parsedDate.dateKey}-${entityRaw}`,
      dateKey: parsedDate.dateKey,
      dateLabel: parsedDate.dateLabel,
      entity: entityRaw,
      pnlToday: pnlVal,
      unit: unitCol ? normalizeCurrencyUnit(row[unitCol], 'USD') : 'USD',
      status: statusCol ? normalizeStatus(row[statusCol]) : 'Realized',
      remarks: remarksCol ? String(row[remarksCol] ?? '').trim() : '',
    });
  });

  if (skipped > 0) {
    warnings.push(`Skipped ${skipped} incomplete or blank row${skipped === 1 ? '' : 's'}.`);
  }

  if (records.length === 0) {
    return {
      records: [],
      sheetNames,
      matchedSheet,
      warnings,
      error: `No valid P&L rows could be parsed from "${matchedSheet}". Verify that EOD dates, Trading Entity, and P&L Today values are populated.`,
      rowCountRaw: rows.length,
    };
  }

  return {
    records,
    sheetNames,
    matchedSheet,
    warnings,
    error: null,
    rowCountRaw: rows.length,
  };
}

export function parsePriceDataTab(
  workbook: XLSX.WorkBook,
  priceTabName = 'Price Data'
): SpotPriceParseResult {
  const sheetNames = workbook.SheetNames ?? [];
  const trimmedTarget = priceTabName.trim();

  const matchedSheet =
    sheetNames.find((name) => name.trim() === trimmedTarget) ??
    sheetNames.find((name) => name.trim().toLowerCase() === trimmedTarget.toLowerCase()) ??
    null;

  if (!matchedSheet) {
    return {
      rows: [],
      columns: [],
      matchedSheet: null,
      error: `Tab "${priceTabName}" was not found in this workbook.`,
    };
  }

  const worksheet = workbook.Sheets[matchedSheet];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
    raw: true,
  });

  if (rawRows.length === 0) {
    return {
      rows: [],
      columns: [],
      matchedSheet,
      error: `Tab "${matchedSheet}" is empty.`,
    };
  }

  // Collect all headers across rows in case columns vary or have empty cells
  const allHeaders = Array.from(
    new Set(rawRows.flatMap((r) => Object.keys(r)))
  ).filter((h) => !h.startsWith('__EMPTY'));

  const dateCol = findColumnKey(allHeaders, ['Date', 'EOD', 'As Of Date'], ['date', 'eod']);

  if (!dateCol) {
    return {
      rows: [],
      columns: [],
      matchedSheet,
      error: `No Date column found in "${matchedSheet}". Found: [${allHeaders.join(', ')}].`,
    };
  }

  const priceHeaders = allHeaders.filter((h) => h !== dateCol);
  const columns = priceHeaders.map(parseSpotPriceColumnHeader);

  const parsedRows: SpotPriceRow[] = [];

  rawRows.forEach((row, idx) => {
    const parsedDate = parseEodDate(row[dateCol]);
    if (!parsedDate) return;

    const prices: Record<string, number | null> = {};
    let hasAnyPrice = false;

    for (const col of columns) {
      const val = parseNumericPnl(row[col.key]);
      prices[col.key] = val;
      if (val !== null) hasAnyPrice = true;
    }

    if (!hasAnyPrice) return;

    parsedRows.push({
      id: `price-${idx}-${parsedDate.dateKey}`,
      dateKey: parsedDate.dateKey,
      dateLabel: parsedDate.dateLabel,
      prices,
    });
  });

  if (parsedRows.length === 0) {
    return {
      rows: [],
      columns,
      matchedSheet,
      error: `No valid spot price rows could be parsed from "${matchedSheet}".`,
    };
  }

  return {
    rows: parsedRows.sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    columns,
    matchedSheet,
    error: null,
  };
}

export function parseFxDataTab(
  workbook: XLSX.WorkBook,
  fxTabName = 'FX Data'
): FxParseResult {
  const sheetNames = workbook.SheetNames ?? [];
  const trimmedTarget = fxTabName.trim();

  const matchedSheet =
    sheetNames.find((name) => name.trim() === trimmedTarget) ??
    sheetNames.find((name) => name.trim().toLowerCase() === trimmedTarget.toLowerCase()) ??
    sheetNames.find((name) => ['fx data', 'fx rates', 'fx'].includes(name.trim().toLowerCase())) ??
    null;

  if (!matchedSheet) {
    return {
      rows: [],
      matchedSheet: null,
      error: `Tab "${fxTabName}" was not found in this workbook.`,
    };
  }

  const worksheet = workbook.Sheets[matchedSheet];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
    raw: true,
  });

  if (rawRows.length === 0) {
    return {
      rows: [],
      matchedSheet,
      error: `Tab "${matchedSheet}" is empty.`,
    };
  }

  const headers = Object.keys(rawRows[0]);
  const dateCol = findColumnKey(headers, ['Date', 'EOD', 'As Of Date'], ['date', 'eod']);
  const myrCol = findColumnKey(headers, ['USD/MYR', 'USD MYR', 'MYR'], ['myr']);
  const cadCol = findColumnKey(headers, ['USD/CAD', 'USD CAD', 'CAD'], ['cad']);

  if (!dateCol || (!myrCol && !cadCol)) {
    return {
      rows: [],
      matchedSheet,
      error: `Missing Date or FX columns in "${matchedSheet}". Expected Date, USD/MYR, USD/CAD.`,
    };
  }

  const parsedRows: HistoricalFxRow[] = [];
  rawRows.forEach((row, idx) => {
    const parsedDate = parseEodDate(row[dateCol]);
    if (!parsedDate) return;
    const myrVal = myrCol ? parseNumericPnl(row[myrCol]) : null;
    const cadVal = cadCol ? parseNumericPnl(row[cadCol]) : null;
    if ((myrVal === null || myrVal <= 0) && (cadVal === null || cadVal <= 0)) return;

    parsedRows.push({
      id: `fx-${idx}-${parsedDate.dateKey}`,
      dateKey: parsedDate.dateKey,
      dateLabel: parsedDate.dateLabel,
      MYR: myrVal !== null && myrVal > 0 ? myrVal : 4.45,
      CAD: cadVal !== null && cadVal > 0 ? cadVal : 1.41,
    });
  });

  if (parsedRows.length === 0) {
    return {
      rows: [],
      matchedSheet,
      error: `No valid FX rows could be parsed from "${matchedSheet}".`,
    };
  }

  return {
    rows: parsedRows.sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    matchedSheet,
    error: null,
  };
}

export function parseRiskLimitsTab(
  workbook: XLSX.WorkBook,
  limitsTabName = 'Risk Limits'
): RiskLimitParseResult {
  const sheetNames = workbook.SheetNames ?? [];
  const trimmedTarget = limitsTabName.trim();

  const matchedSheet =
    sheetNames.find((name) => name.trim() === trimmedTarget) ??
    sheetNames.find((name) => name.trim().toLowerCase() === trimmedTarget.toLowerCase()) ??
    sheetNames.find((name) => ['risk limits', 'limits', 'emr limits'].includes(name.trim().toLowerCase())) ??
    null;

  if (!matchedSheet) {
    return {
      limits: {},
      limitUnits: {},
      matchedSheet: null,
      error: `Tab "${limitsTabName}" was not found.`,
    };
  }

  const worksheet = workbook.Sheets[matchedSheet];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
    raw: true,
  });

  if (rawRows.length === 0) {
    return {
      limits: {},
      limitUnits: {},
      matchedSheet,
      error: `Tab "${matchedSheet}" is empty.`,
    };
  }

  const headers = Object.keys(rawRows[0]);
  const entityCol = findColumnKey(headers, ['Trading Entity', 'Entity', 'Book'], ['entity', 'trading']);
  const limitCol = findColumnKey(headers, ['Limit', 'MDD Limit', 'Max Loss Limit', 'EMR'], ['limit', 'emr', 'mdd']);
  const unitCol = findColumnKey(headers, ['Unit', 'Currency', 'CCY'], ['unit', 'currency', 'ccy']);

  if (!entityCol || !limitCol) {
    return {
      limits: {},
      limitUnits: {},
      matchedSheet,
      error: `Missing Entity or Limit column in "${matchedSheet}".`,
    };
  }

  const limits: Record<string, number> = {};
  const limitUnits: Record<string, CurrencyCode> = {};

  rawRows.forEach((row) => {
    const entity = String(row[entityCol] ?? '').trim();
    const limitVal = parseNumericPnl(row[limitCol]);
    if (!entity || limitVal === null || limitVal < 0) return;
    limits[entity] = limitVal;
    limitUnits[entity] = unitCol ? normalizeCurrencyUnit(row[unitCol], 'USD') : 'USD';
  });

  return {
    limits,
    limitUnits,
    matchedSheet,
    error: null,
  };
}

export function downloadExcelTemplate(
  records: PnlRecord[],
  tabName = 'Test Template',
  priceRows: SpotPriceRow[] = [],
  priceColumns: SpotPriceColumn[] = [],
  priceTabName = 'Price Data',
  fxRows: HistoricalFxRow[] = [],
  fxTabName = 'FX Data',
  entityLimits?: Record<string, number>,
  entityLimitUnits?: Record<string, CurrencyCode>,
  limitsTabName = 'Risk Limits'
): void {
  const sheetRows = records.map((r) => ({
    EOD: r.dateLabel.replace(' ', '-'),
    'Trading Entity': r.entity,
    'P&L Today': r.pnlToday,
    Unit: r.unit ?? 'USD',
    'Status (Realized/Unrealized)': r.status,
    Remarks: r.remarks,
  }));

  const worksheet = XLSX.utils.json_to_sheet(sheetRows);
  worksheet['!cols'] = [
    { wch: 12 },
    { wch: 16 },
    { wch: 18 },
    { wch: 10 },
    { wch: 28 },
    { wch: 42 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, tabName || 'Test Template');

  if (priceRows.length > 0 && priceColumns.length > 0) {
    const priceSheetRows = priceRows.map((row) => {
      const obj: Record<string, string | number | null> = {
        Date: row.dateLabel.replace(' ', '-'),
      };
      for (const col of priceColumns) {
        obj[col.key] = row.prices[col.key] ?? null;
      }
      return obj;
    });
    const priceWs = XLSX.utils.json_to_sheet(priceSheetRows);
    priceWs['!cols'] = [
      { wch: 12 },
      ...priceColumns.map((c) => ({ wch: Math.max(16, c.key.length + 3) })),
    ];
    XLSX.utils.book_append_sheet(workbook, priceWs, priceTabName || 'Price Data');
  }

  if (fxRows.length > 0) {
    const fxSheetRows = fxRows.map((row) => ({
      Date: row.dateLabel.replace(' ', '-'),
      'USD/MYR': row.MYR,
      'USD/CAD': row.CAD,
    }));
    const fxWs = XLSX.utils.json_to_sheet(fxSheetRows);
    fxWs['!cols'] = [{ wch: 12 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(workbook, fxWs, fxTabName || 'FX Data');
  }

  if (entityLimits && Object.keys(entityLimits).length > 0) {
    const limitSheetRows = Object.entries(entityLimits).map(([entity, limit]) => ({
      Entity: entity,
      Limit: limit,
      Unit: entityLimitUnits?.[entity] ?? 'USD',
    }));
    const limitsWs = XLSX.utils.json_to_sheet(limitSheetRows);
    limitsWs['!cols'] = [{ wch: 16 }, { wch: 18 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(workbook, limitsWs, limitsTabName || 'Risk Limits');
  }

  XLSX.writeFile(workbook, 'GREAT_PETRONAS_Trading_PnL_Template.xlsx');
}
