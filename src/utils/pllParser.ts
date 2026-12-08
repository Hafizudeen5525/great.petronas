import * as XLSX from 'xlsx';
import {
  PLL_NET_INDICES,
  PLL_PAPER_INDICES,
  PLL_PHYSICAL_INDICES,
  PllMasterParseResult,
  PllNetIndex,
  PllPaperIndex,
  PllPhysicalIndex,
  PllStrategyRecord,
  PnlStatusType,
} from '../types/pnl';
import { parseNumericPnl } from './excelParser';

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

function formatMonthCell(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m) {
      const yr = String(parsed.y).slice(-2);
      return `${MONTH_NAMES[parsed.m - 1] ?? 'Jan'}-${yr}`;
    }
  }
  return String(raw).trim();
}

function parseCellNumber(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  const s = String(raw).trim();
  if (s === '' || s === '-' || s === '—') return 0;
  const n = parseNumericPnl(raw);
  return n ?? 0;
}

function parseOptionalCellNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (s === '' || s === '-' || s === '—') return null;
  return parseNumericPnl(raw);
}

function normalizeText(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (s === '-' || s === '—') return '';
  return s;
}

function normalizeBucket(raw: unknown): PnlStatusType {
  const text = String(raw ?? '').trim().toLowerCase();
  return text.includes('real') && !text.includes('unreal') ? 'Realized' : 'Unrealized';
}

export function parsePllMasterSheet(
  workbook: XLSX.WorkBook,
  targetSheetName = 'Combined Master Sheet'
): PllMasterParseResult {
  const sheetNames = workbook.SheetNames ?? [];
  const trimmedTarget = targetSheetName.trim();

  const matchedSheet =
    sheetNames.find((s) => s.trim() === trimmedTarget) ??
    sheetNames.find((s) => s.trim().toLowerCase() === trimmedTarget.toLowerCase()) ??
    null;

  if (!matchedSheet) {
    return {
      records: [],
      matchedSheet: null,
      warnings: [],
      error: `Worksheet "${targetSheetName}" was not found in this workbook.`,
    };
  }

  const ws = workbook.Sheets[matchedSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    raw: true,
  });

  if (matrix.length < 2) {
    return {
      records: [],
      matchedSheet,
      warnings: [],
      error: `Worksheet "${matchedSheet}" does not contain enough rows.`,
    };
  }

  // Schema specifies Header row: Row 2 (index 1), Data begins: Row 3 (index 2).
  // Also auto-detect Row 1 (index 0) or Row 3 (index 2) if shifted.
  let headerRowIdx = 1;
  for (let r = 0; r < Math.min(5, matrix.length); r++) {
    const rowStrings = (matrix[r] ?? []).map((c) => String(c).trim().toLowerCase());
    if (
      rowStrings.includes('strategy name') ||
      (rowStrings.includes('portfolio') && rowStrings.includes('p&l bucket'))
    ) {
      headerRowIdx = r;
      break;
    }
  }

  const dataRows = matrix.slice(headerRowIdx + 1);
  const records: PllStrategyRecord[] = [];
  let skipped = 0;

  dataRows.forEach((row, idx) => {
    if (!row || row.length === 0) return;
    const portfolio = normalizeText(row[0]);
    const strategyName = normalizeText(row[3]);

    // Skip empty or total summary rows without a strategy name
    if (!strategyName || strategyName.toLowerCase() === 'total') {
      if (portfolio || normalizeText(row[1])) skipped++;
      return;
    }

    const physicalExposure = {} as Record<PllPhysicalIndex, number>;
    PLL_PHYSICAL_INDICES.forEach((idxName, offset) => {
      physicalExposure[idxName] = parseCellNumber(row[28 + offset]);
    });

    const paperExposure = {} as Record<PllPaperIndex, number>;
    PLL_PAPER_INDICES.forEach((idxName, offset) => {
      paperExposure[idxName] = parseCellNumber(row[38 + offset]);
    });

    const netExposure = {} as Record<PllNetIndex, number>;
    PLL_NET_INDICES.forEach((idxName, offset) => {
      netExposure[idxName] = parseCellNumber(row[46 + offset]);
    });

    records.push({
      id: `pll-${idx}-${strategyName}`,
      portfolio: portfolio || 'Unassigned',
      sourceFile: normalizeText(row[1]),
      no: row[2] !== undefined && row[2] !== '' ? String(row[2]).trim() : idx + 1,
      strategyName,
      pnlBucket: normalizeBucket(row[4]),
      source: normalizeText(row[5]),
      buyer: normalizeText(row[6]),
      incoterms: normalizeText(row[7]),
      loadingMonth: formatMonthCell(row[8]),
      deliveryMonth: formatMonthCell(row[9]),
      loadedVolume: parseCellNumber(row[10]),
      deliveredVolume: parseCellNumber(row[11]),
      optimized: normalizeText(row[12]) || 'No',

      finalPurchaseCost: parseCellNumber(row[13]),
      reconciledPurchaseCost: parseOptionalCellNumber(row[14]),
      finalSalesRevenue: parseCellNumber(row[15]),
      reconciledSalesRevenue: parseOptionalCellNumber(row[16]),
      finalTotalCost: parseCellNumber(row[17]),
      finalPhysicalPnl: parseCellNumber(row[18]),
      hedgingPnlRealized: parseCellNumber(row[19]),
      hedgingPnlUnrealized: parseCellNumber(row[20]),
      totalHedgingPnl: parseCellNumber(row[21]),
      finalTotalPnl: parseCellNumber(row[22]),
      purchaseCostBase: parseCellNumber(row[23]),
      salesRevenueBase: parseCellNumber(row[24]),
      totalCostBase: parseCellNumber(row[25]),
      physicalPnlBase: parseCellNumber(row[26]),
      physicalPnlOpt: parseCellNumber(row[27]),

      physicalExposure,
      paperExposure,
      netExposure,

      overhedgeNormal: normalizeText(row[54]),
      overhedgeProxy: normalizeText(row[55]),
      openPosition: normalizeText(row[56]),
      timeToClose: parseOptionalCellNumber(row[57]),
    });
  });

  if (records.length === 0) {
    return {
      records: [],
      matchedSheet,
      warnings: [],
      error: `No strategy rows were found in "${matchedSheet}". Expected headers on Row 2 and data starting on Row 3.`,
    };
  }

  const warnings: string[] = [];
  if (skipped > 0) {
    warnings.push(`Skipped ${skipped} summary or blank row(s).`);
  }

  return {
    records,
    matchedSheet,
    warnings,
    error: null,
  };
}

export function downloadPllMasterTemplate(
  records: PllStrategyRecord[],
  sheetName = 'Combined Master Sheet'
): void {
  const groupBannerRow = new Array(58).fill('');
  groupBannerRow[0] = 'Strategy and Cargo Information';
  groupBannerRow[13] = 'Financial and P&L Information';
  groupBannerRow[28] = 'Physical Exposure';
  groupBannerRow[38] = 'Paper Exposure';
  groupBannerRow[46] = 'Net Exposure';
  groupBannerRow[54] = 'Risk Analysis';

  const headerRow = [
    'Portfolio',
    'Source File',
    'No.',
    'Strategy Name',
    'P&L Bucket',
    'Source',
    'Buyer',
    'INCOTERMS',
    'Loading Month',
    'Delivery Month',
    'Loaded Volume',
    'Delivered Volume',
    'Optimized',
    'Final Purchase Cost',
    'Reconciled Purchase Cost',
    'Final Sales Revenue',
    'Reconciled Sales Revenue',
    'Final Total Cost',
    'Final Physical P&L',
    'Hedging P&L (Realized)',
    'Hedging P&L (Unrealized)',
    'Total Hedging P&L',
    'Final Total P&L',
    'Purchase Cost (Base)',
    'Sales Revenue (Base)',
    'Total Cost (Base)',
    'Physical P&L (Base)',
    'Physical P&L (Opt)',
    ...PLL_PHYSICAL_INDICES,
    'JCC2',
    'BRI',
    'DTB',
    'JKM3',
    'HH4',
    'TTF5',
    'NBP6',
    'AECO7',
    'JCC8',
    'BRIPE9',
    'Dated Brent10',
    'JKM11',
    'HH12',
    'TTF13',
    'NBP14',
    'AECO15',
    'Overhedge Check (Normal)',
    'Overhedge Check (Proxy)',
    'Open Position',
    'Time to Close (40 Days)',
  ];

  const dataMatrix = records.map((r) => [
    r.portfolio,
    r.sourceFile,
    r.no,
    r.strategyName,
    r.pnlBucket,
    r.source,
    r.buyer,
    r.incoterms,
    r.loadingMonth,
    r.deliveryMonth,
    r.loadedVolume,
    r.deliveredVolume,
    r.optimized,
    r.finalPurchaseCost,
    r.reconciledPurchaseCost ?? '',
    r.finalSalesRevenue,
    r.reconciledSalesRevenue ?? '',
    r.finalTotalCost,
    r.finalPhysicalPnl,
    r.hedgingPnlRealized,
    r.hedgingPnlUnrealized,
    r.totalHedgingPnl,
    r.finalTotalPnl,
    r.purchaseCostBase,
    r.salesRevenueBase,
    r.totalCostBase,
    r.physicalPnlBase,
    r.physicalPnlOpt,
    ...PLL_PHYSICAL_INDICES.map((k) => r.physicalExposure[k] ?? 0),
    ...PLL_PAPER_INDICES.map((k) => r.paperExposure[k] ?? 0),
    ...PLL_NET_INDICES.map((k) => r.netExposure[k] ?? 0),
    r.overhedgeNormal,
    r.overhedgeProxy,
    r.openPosition,
    r.timeToClose ?? '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([groupBannerRow, headerRow, ...dataMatrix]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName || 'Combined Master Sheet');
  XLSX.writeFile(wb, 'GREAT_PLL_Combined_Master_Sheet.xlsx');
}
