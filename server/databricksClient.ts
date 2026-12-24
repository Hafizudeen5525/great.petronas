import type { CurrencyCode, PnlRecord, PnlStatusType } from '../src/types/pnl.ts';
import { isServerAuthEnforced } from './authVerifier.ts';

export interface DatabricksStatusResponse {
  configured: boolean;
  hostConfigured: boolean;
  warehouseConfigured: boolean;
  tableConfigured: boolean;
  tokenConfigured: boolean;
  missing: string[];
  authEnforced: boolean;
}

export interface DatabricksSyncResponse {
  source: 'databricks';
  records: PnlRecord[];
  rowCount: number;
  rawRowCount: number;
  warnings: string[];
  truncated: boolean;
  syncedAt: string;
}

interface ParsedConfig {
  host: string;
  warehouseId: string;
  safeTableSql: string;
  token: string;
}

interface DatabricksStatementResponse {
  statement_id?: string;
  status?: {
    state?: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELED' | 'CLOSED';
    error?: { error_code?: string; message?: string };
  };
  manifest?: {
    schema?: {
      columns?: Array<{ name?: string; type_name?: string; position?: number }>;
    };
    total_row_count?: number;
    truncated?: boolean;
  };
  result?: {
    data_array?: Array<Array<string | number | boolean | null>>;
    next_chunk_index?: number;
    row_count?: number;
  };
}

const MAX_ROWS = 50_000;
const MAX_POLL_ATTEMPTS = 30;
const POLL_INTERVAL_MS = 2_000;

const ALLOWED_HOST_SUFFIXES = [
  '.cloud.databricks.com',
  '.azuredatabricks.net',
  '.gcp.databricks.com',
  '.databricks.com',
];

const IDENT_SEGMENT_RE = /^[A-Za-z0-9_]+$/;
const WAREHOUSE_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;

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

function sanitizeHost(rawHost: string): string | null {
  const trimmed = rawHost.trim();
  if (!trimmed) return null;

  const candidateUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password || parsed.port) return null;

  const hostname = parsed.hostname.toLowerCase();
  const isAllowedSuffix = ALLOWED_HOST_SUFFIXES.some((suffix) =>
    hostname.endsWith(suffix)
  );
  if (!isAllowedSuffix) return null;
  if (!/^[a-z0-9.-]+$/.test(hostname)) return null;

  return hostname;
}

function extractWarehouseId(httpPath: string, explicitId: string): string | null {
  const rawExplicit = explicitId.trim();
  if (rawExplicit && WAREHOUSE_ID_RE.test(rawExplicit)) {
    return rawExplicit;
  }

  const trimmedPath = httpPath.trim();
  if (!trimmedPath) return null;

  const match = trimmedPath.match(/\/sql\/1\.0\/warehouses\/([A-Za-z0-9_-]{4,64})\/?$/i);
  if (match && match[1]) {
    return match[1];
  }

  if (WAREHOUSE_ID_RE.test(trimmedPath)) {
    return trimmedPath;
  }

  return null;
}

function buildSafeTableIdentifier(rawTable: string): string | null {
  const trimmed = rawTable.trim();
  if (!trimmed) return null;

  const segments = trimmed.split('.').map((s) => s.trim().replace(/^`|`$/g, ''));
  if (segments.length < 1 || segments.length > 3) return null;
  if (!segments.every((seg) => IDENT_SEGMENT_RE.test(seg))) return null;

  return segments.map((seg) => `\`${seg}\``).join('.');
}

export function getDatabricksStatus(): DatabricksStatusResponse {
  const rawHost = process.env.DATABRICKS_HOST || '';
  const rawHttpPath = process.env.DATABRICKS_HTTP_PATH || '';
  const rawWarehouseId = process.env.DATABRICKS_WAREHOUSE_ID || '';
  const rawTable = process.env.DATABRICKS_TABLE || '';
  const rawToken = (process.env.DATABRICKS_TOKEN || '').trim();

  const hostConfigured = sanitizeHost(rawHost) !== null;
  const warehouseConfigured = extractWarehouseId(rawHttpPath, rawWarehouseId) !== null;
  const tableConfigured = buildSafeTableIdentifier(rawTable) !== null;
  const tokenConfigured = rawToken.length > 0;

  const missing: string[] = [];
  if (!hostConfigured) missing.push('DATABRICKS_HOST');
  if (!warehouseConfigured) missing.push('DATABRICKS_HTTP_PATH');
  if (!tableConfigured) missing.push('DATABRICKS_TABLE');
  if (!tokenConfigured) missing.push('DATABRICKS_TOKEN');

  return {
    configured: missing.length === 0,
    hostConfigured,
    warehouseConfigured,
    tableConfigured,
    tokenConfigured,
    missing,
    authEnforced: isServerAuthEnforced(),
  };
}

function readConfigOrThrow(): ParsedConfig {
  const host = sanitizeHost(process.env.DATABRICKS_HOST || '');
  const warehouseId = extractWarehouseId(
    process.env.DATABRICKS_HTTP_PATH || '',
    process.env.DATABRICKS_WAREHOUSE_ID || ''
  );
  const safeTableSql = buildSafeTableIdentifier(process.env.DATABRICKS_TABLE || '');
  const token = (process.env.DATABRICKS_TOKEN || '').trim();

  const missing: string[] = [];
  if (!host) missing.push('DATABRICKS_HOST');
  if (!warehouseId) missing.push('DATABRICKS_HTTP_PATH');
  if (!safeTableSql) missing.push('DATABRICKS_TABLE');
  if (!token) missing.push('DATABRICKS_TOKEN');

  if (missing.length > 0 || !host || !warehouseId || !safeTableSql || !token) {
    throw new DatabricksClientError(
      `Databricks is not fully configured on the server. Missing or invalid: ${missing.join(', ')}.`,
      503
    );
  }

  return { host, warehouseId, safeTableSql, token };
}

export class DatabricksClientError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'DatabricksClientError';
    this.statusCode = statusCode;
  }
}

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

function parseEodValue(raw: unknown): { dateKey: string; dateLabel: string } | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const text = String(raw).trim();
  if (!text) return null;

  // ISO date or timestamp: 2026-12-03 or 2026-12-03T00:00:00.000Z
  const isoMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return formatDateOutput(
      parseInt(isoMatch[1], 10),
      parseInt(isoMatch[2], 10) - 1,
      parseInt(isoMatch[3], 10)
    );
  }

  // DD MMM YYYY or DD-MMM
  const alphaMatch = text.match(
    /^(\d{1,2})[\s\-/]+([A-Za-z]{3,9})(?:[\s\-/,]+(\d{2,4}))?$/
  );
  if (alphaMatch) {
    const mon = MONTH_LOOKUP[alphaMatch[2].toLowerCase()];
    if (mon !== undefined) {
      const yearRaw = alphaMatch[3] ? parseInt(alphaMatch[3], 10) : new Date().getUTCFullYear();
      const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
      return formatDateOutput(year, mon, parseInt(alphaMatch[1], 10));
    }
  }

  // DD/MM/YYYY
  const dmyMatch = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (dmyMatch) {
    const first = parseInt(dmyMatch[1], 10);
    const second = parseInt(dmyMatch[2], 10);
    const yRaw = parseInt(dmyMatch[3], 10);
    const year = yRaw < 100 ? 2000 + yRaw : yRaw;
    if (first > 12) return formatDateOutput(year, second - 1, first);
    if (second > 12) return formatDateOutput(year, first - 1, second);
    return formatDateOutput(year, second - 1, first);
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDateOutput(
      parsed.getUTCFullYear(),
      parsed.getUTCMonth(),
      parsed.getUTCDate()
    );
  }

  return null;
}

function parseNumberValue(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;

  let text = String(raw).trim();
  if (!text || text === '-' || text === '—') return null;

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1).trim();
  }

  // Strip currency codes/symbols and commas
  text = text.replace(/^(USD|MYR|CAD|RM|\$)\s*/i, '').replace(/,/g, '').trim();
  const num = Number(text);
  if (!Number.isFinite(num)) return null;
  return negative ? -Math.abs(num) : num;
}

function normalizeUnit(raw: unknown): CurrencyCode {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'MYR' || s === 'RM') return 'MYR';
  if (s === 'CAD' || s === 'C$' || s === 'CA$') return 'CAD';
  return 'USD';
}

function normalizeStatus(raw: unknown): PnlStatusType | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('unreal')) return 'Unrealized';
  if (s.includes('real')) return 'Realized';
  return null;
}

function normalizeColKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findColIndex(normalizedNames: string[], candidates: string[]): number {
  for (const cand of candidates) {
    const idx = normalizedNames.indexOf(cand);
    if (idx !== -1) return idx;
  }
  return -1;
}

function sanitizeDatabricksErrorMessage(status: number, bodyMessage?: string): string {
  const msg = (bodyMessage || '').trim();
  if (status === 401 || status === 403) {
    return 'Databricks rejected the credentials or permissions (check DATABRICKS_TOKEN, CAN USE on the SQL Warehouse, and SELECT on the table).';
  }
  if (status === 404) {
    return 'Databricks warehouse or table was not found. Verify DATABRICKS_HTTP_PATH and DATABRICKS_TABLE.';
  }
  if (msg) {
    // Strip overly verbose stack lines and avoid echoing unexpected secrets
    const firstLine = msg.split('\n')[0].slice(0, 220);
    return `Databricks query error: ${firstLine}`;
  }
  return `Databricks API request failed with HTTP ${status}.`;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callDatabricksApi(
  cfg: ParsedConfig,
  path: string,
  init: RequestInit
): Promise<DatabricksStatementResponse> {
  const url = `https://${cfg.host}${path}`;
  let resp: Response;
  try {
    resp = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(45_000),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error';
    if (message.toLowerCase().includes('abort') || message.toLowerCase().includes('timeout')) {
      throw new DatabricksClientError(
        'Timed out connecting to Databricks. The SQL Warehouse may be starting up or blocked by a corporate firewall.',
        504
      );
    }
    throw new DatabricksClientError(
      'Unable to reach the Databricks host from this server. Check DATABRICKS_HOST and network/IP allowlist rules.',
      502
    );
  }

  let json: DatabricksStatementResponse | null = null;
  try {
    json = (await resp.json()) as DatabricksStatementResponse;
  } catch {
    json = null;
  }

  if (!resp.ok) {
    throw new DatabricksClientError(
      sanitizeDatabricksErrorMessage(resp.status, json?.status?.error?.message),
      resp.status >= 400 && resp.status < 600 ? resp.status : 502
    );
  }

  return json ?? {};
}

export async function fetchDatabricksConsolidatedPnl(): Promise<DatabricksSyncResponse> {
  const cfg = readConfigOrThrow();

  // safeTableSql is strictly validated against [A-Za-z0-9_]+ segments wrapped in backticks.
  const statement = `SELECT * FROM ${cfg.safeTableSql} LIMIT ${MAX_ROWS}`;

  let result = await callDatabricksApi(cfg, '/api/2.0/sql/statements', {
    method: 'POST',
    body: JSON.stringify({
      warehouse_id: cfg.warehouseId,
      statement,
      wait_timeout: '30s',
      on_wait_timeout: 'CONTINUE',
      disposition: 'INLINE',
      format: 'JSON_ARRAY',
    }),
  });

  // Poll while the SQL warehouse wakes up or executes the query
  let attempts = 0;
  while (
    result.statement_id &&
    (result.status?.state === 'PENDING' || result.status?.state === 'RUNNING') &&
    attempts < MAX_POLL_ATTEMPTS
  ) {
    attempts += 1;
    await sleep(POLL_INTERVAL_MS);
    result = await callDatabricksApi(
      cfg,
      `/api/2.0/sql/statements/${encodeURIComponent(result.statement_id)}`,
      { method: 'GET' }
    );
  }

  const finalState = result.status?.state;
  if (finalState === 'PENDING' || finalState === 'RUNNING') {
    throw new DatabricksClientError(
      'Databricks SQL Warehouse is still starting or running the query. Please retry in a few seconds.',
      504
    );
  }

  if (finalState !== 'SUCCEEDED') {
    throw new DatabricksClientError(
      sanitizeDatabricksErrorMessage(502, result.status?.error?.message),
      502
    );
  }

  const columns = (result.manifest?.schema?.columns ?? []).map((c) => c.name || '');
  const normalizedCols = columns.map(normalizeColKey);

  const rows: Array<Array<string | number | boolean | null>> = [
    ...(result.result?.data_array ?? []),
  ];
  let nextChunkIndex = result.result?.next_chunk_index;
  const statementId = result.statement_id;

  while (
    statementId &&
    typeof nextChunkIndex === 'number' &&
    rows.length < MAX_ROWS
  ) {
    const chunk = await callDatabricksApi(
      cfg,
      `/api/2.0/sql/statements/${encodeURIComponent(statementId)}/result/chunks/${nextChunkIndex}`,
      { method: 'GET' }
    );
    if (Array.isArray(chunk.result?.data_array)) {
      rows.push(...chunk.result.data_array);
    }
    nextChunkIndex = chunk.result?.next_chunk_index;
  }

  const idxEod = findColIndex(normalizedCols, ['eod', 'date', 'reportdate', 'asofdate', 'tradedate']);
  const idxEntity = findColIndex(normalizedCols, ['tradingentity', 'entity', 'businessunit']);
  const idxCompany = findColIndex(normalizedCols, ['company']);
  const idxDesk = findColIndex(normalizedCols, ['desk']);
  const idxStrategy = findColIndex(normalizedCols, ['strategy', 'strategyname']);
  const idxPhysPaper = findColIndex(normalizedCols, ['physicalpaper', 'physicalorpaper', 'type']);
  const idxPnl = findColIndex(normalizedCols, ['pl', 'pnl', 'pnltoday', 'dailypl', 'dailypnl', 'value']);
  const idxUnit = findColIndex(normalizedCols, ['unit', 'currency', 'ccy']);
  const idxStatus = findColIndex(normalizedCols, ['realizedunrealized', 'status', 'pnlbucket', 'pnlstatus']);
  const idxRemarks = findColIndex(normalizedCols, ['remarks', 'remark', 'comment', 'comments', 'notes']);

  const warnings: string[] = [];
  if (rows.length === 0) {
    warnings.push('Query succeeded, but the table returned 0 rows.');
  }

  if (idxEod === -1 || idxEntity === -1 || idxPnl === -1) {
    const foundList = columns.filter(Boolean).slice(0, 12).join(', ');
    throw new DatabricksClientError(
      `Required columns (EOD, Trading Entity, P&L) were not found. Columns detected: ${foundList || 'none'}.`,
      422
    );
  }

  const records: PnlRecord[] = [];
  let skippedRows = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) {
      skippedRows += 1;
      continue;
    }

    const eod = parseEodValue(row[idxEod]);
    const entity = String(row[idxEntity] ?? '').trim();
    const pnl = parseNumberValue(row[idxPnl]);

    if (!eod || !entity || pnl === null) {
      skippedRows += 1;
      continue;
    }

    const status: PnlStatusType =
      (idxStatus !== -1 ? normalizeStatus(row[idxStatus]) : null) ?? 'Realized';
    const unit: CurrencyCode = idxUnit !== -1 ? normalizeUnit(row[idxUnit]) : 'USD';
    const company = idxCompany !== -1 ? String(row[idxCompany] ?? '').trim() : '';
    const desk = idxDesk !== -1 ? String(row[idxDesk] ?? '').trim() : '';
    const strategy = idxStrategy !== -1 ? String(row[idxStrategy] ?? '').trim() : '';
    const physicalPaper =
      idxPhysPaper !== -1 ? String(row[idxPhysPaper] ?? '').trim() : '';
    const remarks = idxRemarks !== -1 ? String(row[idxRemarks] ?? '').trim() : '';

    records.push({
      id: `dbx-${eod.dateKey}-${i}-${entity.replace(/\s+/g, '_')}`,
      dateKey: eod.dateKey,
      dateLabel: eod.dateLabel,
      entity,
      company: company || undefined,
      desk: desk || undefined,
      strategy: strategy || undefined,
      physicalPaper: physicalPaper || undefined,
      pnlToday: pnl,
      unit,
      status,
      remarks,
    });
  }

  records.sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  if (skippedRows > 0) {
    warnings.push(`Skipped ${skippedRows} row(s) missing valid EOD date, entity, or numeric P&L.`);
  }

  const truncated = Boolean(result.manifest?.truncated) || rows.length >= MAX_ROWS;
  if (truncated) {
    warnings.push(`Table exceeded ${MAX_ROWS.toLocaleString()} rows; showing the first ${MAX_ROWS.toLocaleString()} rows.`);
  }

  return {
    source: 'databricks',
    records,
    rowCount: records.length,
    rawRowCount: rows.length,
    warnings,
    truncated,
    syncedAt: new Date().toISOString(),
  };
}
