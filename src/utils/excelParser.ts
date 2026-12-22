import {
  ExportSheetSpec,
  WorkbookData,
  WorksheetData,
  downloadXlsxWorkbook,
  parseExcelDateSerial,
  readWorkbook,
  sheetToMatrix,
} from './xlsxLite';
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
    const parsed = parseExcelDateSerial(raw);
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
  if (text === 'u' || text.includes('unreal')) return 'Unrealized';
  return 'Realized';
}

export function parseSpotPriceColumnHeader(rawHeader: string): SpotPriceColumn {
  const trimmed = rawHeader.replace(/\s+/g, ' ').trim();
  const unitMatch = trimmed.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (unitMatch) {
    return {
      key: trimmed,
      label: unitMatch[1].trim(),
      unit: unitMatch[2].trim(),
    };
  }
  if (/^[A-Z]{3}\s*\/\s*[A-Z]{3}$/i.test(trimmed)) {
    return {
      key: trimmed,
      label: trimmed.replace(/\s+/g, ''),
      unit: 'FX Rate',
    };
  }
  return {
    key: trimmed,
    label: trimmed,
    unit: 'USD',
  };
}

function sheetToObjectsFromHeaderRow(
  worksheet: WorksheetData,
  scoreHeaderRow: (nonEmptyHeaders: string[]) => number
): { headers: string[]; rows: Array<Record<string, unknown>> } {
  const matrix = sheetToMatrix(worksheet);

  if (matrix.length === 0) {
    return { headers: [], rows: [] };
  }

  let bestRowIdx = 0;
  let bestScore = -1;
  const maxScan = Math.min(matrix.length, 40);

  for (let r = 0; r < maxScan; r++) {
    const row = matrix[r] ?? [];
    const nonEmpty = row
      .map((cell) => String(cell ?? '').replace(/\s+/g, ' ').trim())
      .filter((t) => t.length > 0);
    if (nonEmpty.length === 0) continue;
    const score = scoreHeaderRow(nonEmpty);
    if (score > bestScore) {
      bestScore = score;
      bestRowIdx = r;
    }
  }

  const headerSourceRow = matrix[bestRowIdx] ?? [];
  const colMapping: Array<{ colIdx: number; key: string }> = [];
  const seenHeaders = new Set<string>();

  for (let c = 0; c < headerSourceRow.length; c++) {
    const rawText = String(headerSourceRow[c] ?? '').replace(/\s+/g, ' ').trim();
    if (!rawText) continue;
    let uniqueKey = rawText;
    let suffix = 2;
    while (seenHeaders.has(uniqueKey)) {
      uniqueKey = `${rawText}_${suffix++}`;
    }
    seenHeaders.add(uniqueKey);
    colMapping.push({ colIdx: c, key: uniqueKey });
  }

  const headers = colMapping.map((m) => m.key);
  const rows: Array<Record<string, unknown>> = [];

  for (let r = bestRowIdx + 1; r < matrix.length; r++) {
    const srcRow = matrix[r] ?? [];
    const obj: Record<string, unknown> = {};
    let hasAnyValue = false;

    for (const { colIdx, key } of colMapping) {
      const val = colIdx < srcRow.length ? srcRow[colIdx] : '';
      obj[key] = val ?? '';
      if (val !== '' && val !== null && val !== undefined) {
        hasAnyValue = true;
      }
    }

    if (hasAnyValue) {
      rows.push(obj);
    }
  }

  return { headers, rows };
}

export function readWorkbookFromBuffer(buffer: ArrayBuffer): WorkbookData {
  return readWorkbook(buffer);
}

export function parseWorkbookTab(
  workbook: WorkbookData,
  targetTabName = 'Consolidated'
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
  const { headers, rows } = sheetToObjectsFromHeaderRow(worksheet, (cells) => {
    const hasEod = Boolean(findColumnKey(cells, ['EOD', 'Date', 'As Of Date'], ['eod', 'date']));
    const hasEntity = Boolean(
      findColumnKey(cells, ['Trading Entity', 'Entity', 'Book'], ['tradingentity', 'entity'])
    );
    const hasPnl = Boolean(
      findColumnKey(cells, ['P&L', 'P&L Today', 'PnL Today', 'PnL', 'Amount'], ['pnl', 'pl', 'profit'])
    );
    if (!hasEod) return 0;
    let score = 1;
    if (hasEntity) score += 1;
    if (hasPnl) score += 1;
    return score;
  });

  if (rows.length === 0) {
    return {
      records: [],
      sheetNames,
      matchedSheet,
      warnings: [],
      error: `Tab "${matchedSheet}" is empty. Expected columns: EOD, Trading Entity, Company, Desk, Strategy, Physical / Paper, P&L, Unit (USD/MYR/CAD), Realized/Unrealized, Remarks.`,
      rowCountRaw: 0,
    };
  }

  const eodCol = findColumnKey(headers, ['EOD', 'Date', 'As Of Date'], ['eod', 'date']);
  const entityCol = findColumnKey(
    headers,
    ['Trading Entity', 'Entity', 'Book'],
    ['tradingentity', 'entity', 'trading']
  );
  const companyCol = findColumnKey(headers, ['Company', 'Legal Entity'], ['company']);
  const deskCol = findColumnKey(headers, ['Desk', 'Trading Desk'], ['desk']);
  const strategyCol = findColumnKey(headers, ['Strategy', 'Book Strategy'], ['strategy']);
  const physicalPaperCol = findColumnKey(
    headers,
    ['Physical / Paper', 'Physical/Paper'],
    ['physicalpaper', 'physical']
  );
  const pnlCol = findColumnKey(
    headers,
    ['P&L', 'P&L Today', 'PnL Today', 'PnL', 'Amount'],
    ['pnl', 'pl', 'profit']
  );
  const unitCol = findColumnKey(
    headers,
    ['Unit', 'Currency', 'CCY', 'Curr'],
    ['unit', 'currency', 'ccy']
  );
  const statusCol = findColumnKey(
    headers,
    ['Realized/Unrealized', 'Realized / Unrealized', 'Status (Realized/Unrealized)', 'Status'],
    ['realizedunrealized', 'realized', 'status']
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
      error: `Missing required columns in "${matchedSheet}". Found: [${headers.join(', ')}]. Expected: EOD, Trading Entity, P&L.`,
      rowCountRaw: rows.length,
    };
  }

  const warnings: string[] = [];
  if (!unitCol) {
    warnings.push('No "Unit" column detected; defaulting P&L rows to USD.');
  }
  if (!statusCol) {
    warnings.push('No "Realized/Unrealized" column detected; defaulting rows to Realized.');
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

    const companyVal = companyCol ? String(row[companyCol] ?? '').trim() : '';
    const deskVal = deskCol ? String(row[deskCol] ?? '').trim() : '';
    const strategyVal = strategyCol ? String(row[strategyCol] ?? '').trim() : '';
    const physicalPaperVal = physicalPaperCol
      ? String(row[physicalPaperCol] ?? '').trim()
      : '';

    records.push({
      id: `row-${index}-${parsedDate.dateKey}-${entityRaw}`,
      dateKey: parsedDate.dateKey,
      dateLabel: parsedDate.dateLabel,
      entity: entityRaw,
      ...(companyVal ? { company: companyVal } : {}),
      ...(deskVal ? { desk: deskVal } : {}),
      ...(strategyVal ? { strategy: strategyVal } : {}),
      ...(physicalPaperVal ? { physicalPaper: physicalPaperVal } : {}),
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
      error: `No valid P&L rows could be parsed from "${matchedSheet}". Verify that EOD dates, Trading Entity, and P&L values are populated.`,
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
  workbook: WorkbookData,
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
  const { headers: allHeaders, rows: rawRows } = sheetToObjectsFromHeaderRow(
    worksheet,
    (cells) => {
      const hasDate = Boolean(findColumnKey(cells, ['Date', 'EOD', 'As Of Date'], ['date', 'eod']));
      if (!hasDate) return 0;
      return cells.length >= 2 ? 2 : 1;
    }
  );

  if (rawRows.length === 0) {
    return {
      rows: [],
      columns: [],
      matchedSheet,
      error: `Tab "${matchedSheet}" is empty.`,
    };
  }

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

export function extractFxRowsFromSpotPrices(
  priceRows: SpotPriceRow[],
  priceColumns: SpotPriceColumn[]
): HistoricalFxRow[] {
  const keys = priceColumns.map((c) => c.key);
  const myrKey = findColumnKey(keys, ['USD/MYR', 'USD MYR', 'USDMYR', 'MYR'], ['usdmyr', 'myr']);
  const cadKey = findColumnKey(keys, ['USD/CAD', 'USD CAD', 'USDCAD', 'CAD'], ['usdcad', 'cad']);

  if (!myrKey && !cadKey) return [];

  const sorted = priceRows.slice().sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  let lastMyr = 4.45;
  let lastCad = 1.41;
  const fxRows: HistoricalFxRow[] = [];

  for (const row of sorted) {
    const rawMyr = myrKey ? row.prices[myrKey] : null;
    const rawCad = cadKey ? row.prices[cadKey] : null;
    const validMyr = typeof rawMyr === 'number' && Number.isFinite(rawMyr) && rawMyr > 0 ? rawMyr : null;
    const validCad = typeof rawCad === 'number' && Number.isFinite(rawCad) && rawCad > 0 ? rawCad : null;

    if (validMyr === null && validCad === null) continue;
    if (validMyr !== null) lastMyr = validMyr;
    if (validCad !== null) lastCad = validCad;

    fxRows.push({
      id: `fx-price-${row.dateKey}`,
      dateKey: row.dateKey,
      dateLabel: row.dateLabel,
      MYR: validMyr ?? lastMyr,
      CAD: validCad ?? lastCad,
    });
  }

  return fxRows;
}

export function parseFxDataTab(
  workbook: WorkbookData,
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
  const { headers, rows: rawRows } = sheetToObjectsFromHeaderRow(worksheet, (cells) => {
    const hasDate = Boolean(findColumnKey(cells, ['Date', 'EOD', 'As Of Date'], ['date', 'eod']));
    const hasFx = Boolean(findColumnKey(cells, ['USD/MYR', 'USD/CAD', 'MYR', 'CAD'], ['myr', 'cad']));
    if (!hasDate) return 0;
    return hasFx ? 2 : 1;
  });

  if (rawRows.length === 0) {
    return {
      rows: [],
      matchedSheet,
      error: `Tab "${matchedSheet}" is empty.`,
    };
  }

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
  workbook: WorkbookData,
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
  const { headers, rows: rawRows } = sheetToObjectsFromHeaderRow(worksheet, (cells) => {
    const hasEntity = Boolean(
      findColumnKey(cells, ['Trading Entity', 'Entity', 'Book'], ['entity', 'trading'])
    );
    const hasLimit = Boolean(
      findColumnKey(cells, ['Limit', 'MDD Limit', 'Max Loss Limit', 'EMR'], ['limit', 'emr', 'mdd'])
    );
    return hasEntity && hasLimit ? 2 : hasEntity || hasLimit ? 1 : 0;
  });

  if (rawRows.length === 0) {
    return {
      limits: {},
      limitUnits: {},
      matchedSheet,
      error: `Tab "${matchedSheet}" is empty.`,
    };
  }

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
  tabName = 'Consolidated',
  priceRows: SpotPriceRow[] = [],
  priceColumns: SpotPriceColumn[] = [],
  priceTabName = 'Price Data',
  fxRows: HistoricalFxRow[] = [],
  _fxTabName = 'FX Data',
  entityLimits?: Record<string, number>,
  entityLimitUnits?: Record<string, CurrencyCode>,
  limitsTabName = 'Risk Limits'
): void {
  const sheetRows =
    records.length > 0
      ? records.map((r) => ({
          EOD: r.dateLabel.replace(' ', '-'),
          'Trading Entity': r.entity,
          Company: r.company ?? r.entity,
          Desk: r.desk ?? '',
          Strategy: r.strategy ?? '',
          'Physical / Paper': r.physicalPaper ?? '',
          'P&L': r.pnlToday,
          Unit: r.unit ?? 'USD',
          'Realized/Unrealized': r.status,
          Remarks: r.remarks,
        }))
      : [
          {
            EOD: '04-Dec',
            'Trading Entity': 'PETCO',
            Company: 'PETCO',
            Desk: '',
            Strategy: '',
            'Physical / Paper': 'Physical',
            'P&L': 0,
            Unit: 'USD',
            'Realized/Unrealized': 'Realized',
            Remarks: '',
          },
        ];

  // Consolidated headers at B2:K2 so P&L data starts at B3
  const consolidatedHeaders = [
    'EOD',
    'Trading Entity',
    'Company',
    'Desk',
    'Strategy',
    'Physical / Paper',
    'P&L',
    'Unit',
    'Realized/Unrealized',
    'Remarks',
  ];
  const consolidatedMatrix: unknown[][] = [
    [],
    ['', ...consolidatedHeaders],
    ...sheetRows.map((row) => [
      '',
      row.EOD,
      row['Trading Entity'],
      row.Company,
      row.Desk,
      row.Strategy,
      row['Physical / Paper'],
      row['P&L'],
      row.Unit,
      row['Realized/Unrealized'],
      row.Remarks,
    ]),
  ];

  const sheetsToExport: ExportSheetSpec[] = [
    {
      name: tabName || 'Consolidated',
      matrix: consolidatedMatrix,
      colWidths: [4, 12, 16, 14, 14, 18, 16, 16, 10, 20, 40],
    },
  ];

  // Build unified Price Data tab starting at A1 (data at A2+), including USD/CAD & USD/MYR
  const exportPriceCols = [...priceColumns];
  const hasCadCol = exportPriceCols.some((c) => normalizeHeader(c.key).includes('cad'));
  const hasMyrCol = exportPriceCols.some((c) => normalizeHeader(c.key).includes('myr'));
  if (!hasCadCol) {
    exportPriceCols.push({ key: 'USD/CAD', label: 'USD/CAD', unit: 'FX Rate' });
  }
  if (!hasMyrCol) {
    exportPriceCols.push({ key: 'USD/MYR', label: 'USD/MYR', unit: 'FX Rate' });
  }

  const fxByDate = new Map(fxRows.map((f) => [f.dateKey, f]));
  const priceDateKeys = new Set(priceRows.map((p) => p.dateKey));
  const mergedPriceRows = [...priceRows];

  for (const fx of fxRows) {
    if (!priceDateKeys.has(fx.dateKey)) {
      mergedPriceRows.push({
        id: `sp-fx-${fx.dateKey}`,
        dateKey: fx.dateKey,
        dateLabel: fx.dateLabel,
        prices: {
          'USD/CAD': fx.CAD,
          'USD/MYR': fx.MYR,
        },
      });
    }
  }

  mergedPriceRows.sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  if (mergedPriceRows.length > 0 && exportPriceCols.length > 0) {
    const priceHeaderRow = ['Date', ...exportPriceCols.map((c) => c.key)];
    const priceDataRows = mergedPriceRows.map((row) => {
      const fx = fxByDate.get(row.dateKey);
      return [
        row.dateLabel.replace(' ', '-'),
        ...exportPriceCols.map((col) => {
          const normKey = normalizeHeader(col.key);
          let val = row.prices[col.key] ?? null;
          if (val === null && fx) {
            if (normKey === 'usdcad') val = fx.CAD;
            else if (normKey === 'usdmyr') val = fx.MYR;
          }
          return val ?? '';
        }),
      ];
    });
    sheetsToExport.push({
      name: priceTabName || 'Price Data',
      matrix: [priceHeaderRow, ...priceDataRows],
      colWidths: [12, ...exportPriceCols.map((c) => Math.max(14, c.key.length + 3))],
    });
  }

  if (entityLimits && Object.keys(entityLimits).length > 0) {
    const limitRows = Object.entries(entityLimits).map(([entity, limit]) => [
      entity,
      limit,
      entityLimitUnits?.[entity] ?? 'USD',
    ]);
    sheetsToExport.push({
      name: limitsTabName || 'Risk Limits',
      matrix: [['Entity', 'Limit', 'Unit'], ...limitRows],
      colWidths: [16, 18, 10],
    });
  }

  downloadXlsxWorkbook('GREAT_PETRONAS_Trading_PnL_Template.xlsx', sheetsToExport);
}
