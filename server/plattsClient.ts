/**
 * Secure server-side client for S&P Global Energy: Platts Market Data API v3.0.
 *
 * OpenAPI spec reference:
 * - Server: https://api.ci.spglobal.com/market-data
 * - Endpoints: Current (/v3/value/current/*), History (/v3/value/history/*),
 *   Corrections (/v3/value/correction/*), Metadata (/v3/metadata)
 *
 * All credentials are read exclusively from server-side environment variables.
 * Never hardcode API keys, usernames, passwords, appkeys, or Bearer tokens.
 */

export const DEFAULT_PLATTS_BASE_URL = 'https://api.ci.spglobal.com/market-data';
export const DEFAULT_PLATTS_AUTH_URL = 'https://api.ci.spglobal.com/auth/api';

const ALLOWED_HOST_SUFFIX = '.spglobal.com';
const ALLOWED_EXACT_HOSTS = new Set(['api.ci.spglobal.com', 'spglobal.com']);

const SYMBOL_RE = /^[A-Za-z0-9._-]{1,32}$/;
const BATE_RE = /^[A-Za-z0-9]{1,8}$/;
const SYMBOL_BATE_RE = /^[A-Za-z0-9._-]{1,32}-[A-Za-z0-9]{1,8}$/;
const MDC_RE = /^[A-Za-z0-9_-]{1,16}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const FIELD_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const HISTORY_AGG_RE = /^(?:min|max|sum|avg|count)\(value\)$/i;
const ALLOWED_SORT_FIELDS = new Set(['symbol', 'assessDate', 'modDate']);
const ALLOWED_SORT_DIRS = new Set(['asc', 'desc']);

const MAX_LIST_ITEMS = 100;
const MAX_PAGE_SIZE = 10000;
const DEFAULT_PAGE_SIZE = 1000;
const REQUEST_TIMEOUT_MS = 20_000;
const TOKEN_REFRESH_BUFFER_MS = 60_000;

export type PlattsAuthMode = 'bearer_token' | 'password_grant' | 'unconfigured';

export interface PlattsStatus {
  configured: boolean;
  authMode: PlattsAuthMode;
  hasAppKey: boolean;
  baseUrl: string;
  authUrl: string;
  missing: string[];
  defaultSymbolsCount: number;
  defaultSymbols?: string[];
  supportedEndpoints: {
    current: string[];
    history: string[];
    corrections: string[];
    metadata: string;
  };
}

export interface PlattsWarning {
  invalid_symbol?: string[] | null;
  unsubscribed_symbol?: string[] | null;
  unsubscribed_mdc?: string[] | null;
  invalid_bate?: string[] | null;
}

export interface PlattsResponseMetadata {
  count?: number;
  pageSize?: number;
  page?: number;
  totalPages?: number;
  queryTime?: string | null;
  warning?: PlattsWarning | null;
}

export interface PlattsReferenceData {
  mdc?: string[] | null;
  uom?: string | null;
  description?: string | null;
  currency?: string | null;
}

export interface PlattsCurrentDataPoint {
  bate?: string | null;
  assessDate?: string | null;
  value?: number | null;
  isCorrected?: string | null;
  modDate?: string | null;
  change?: {
    pValue?: number | null;
    pDate?: string | null;
    deltaPrice?: number | null;
    deltaPercent?: number | null;
  } | null;
}

export interface PlattsHistoryDataPoint {
  bate?: string | null;
  value?: number | null;
  assessDate?: string | null;
  isCorrected?: string | null;
  modDate?: string | null;
}

export interface PlattsHistoryAggregation {
  symbol?: string | null;
  bate?: string | null;
  min_value?: number | null;
  max_value?: number | null;
  sum_value?: number | null;
  cnt?: number | null;
  average_value?: number | null;
}

export interface PlattsCorrectionDataPoint {
  bate?: string | null;
  assessDate?: string | null;
  value?: number | null;
  modDate?: string | null;
  pValue?: number | null;
  pModDate?: string | null;
  correctionType?: string | null;
}

export interface PlattsResultItem<TData = PlattsCurrentDataPoint | PlattsHistoryDataPoint | PlattsCorrectionDataPoint> {
  symbol?: string | null;
  referenceData?: PlattsReferenceData | null;
  data?: TData[] | null;
  aggregation?: PlattsHistoryAggregation[] | null;
}

export interface PlattsApiResponse<TData = PlattsCurrentDataPoint | PlattsHistoryDataPoint | PlattsCorrectionDataPoint> {
  metadata?: PlattsResponseMetadata | null;
  results?: Array<PlattsResultItem<TData>> | null;
}

export interface PlattsQueryInput {
  symbols?: unknown;
  symbolBates?: unknown;
  bates?: unknown;
  mdc?: unknown;
  modDate?: unknown;
  modDateSince?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  fields?: unknown;
  sort?: unknown;
  pageSize?: unknown;
  page?: unknown;
}

export interface SpotPriceColumnDTO {
  key: string;
  label: string;
  unit: string;
}

export interface SpotPriceRowDTO {
  id: string;
  dateKey: string;
  dateLabel: string;
  prices: Record<string, number | null>;
}

export class PlattsApiError extends Error {
  statusCode: number;
  correlationId?: string;

  constructor(message: string, statusCode = 500, correlationId?: string) {
    super(message);
    this.name = 'PlattsApiError';
    this.statusCode = statusCode;
    this.correlationId = correlationId;
  }
}

interface TokenCache {
  token: string;
  expiresAt: number;
  cacheKey: string;
}

let cachedToken: TokenCache | null = null;

/**
 * Reset in-memory token cache (exported for tests).
 */
export function resetPlattsTokenCache(): void {
  cachedToken = null;
}

function validateAllowedSpGlobalUrl(rawUrl: string, envName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new PlattsApiError(
      `${envName} must be a valid HTTPS URL on spglobal.com.`,
      500
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new PlattsApiError(`${envName} must use HTTPS.`, 500);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new PlattsApiError(
      `${envName} must not contain credentials, query parameters, or fragments.`,
      500
    );
  }

  const host = parsed.hostname.toLowerCase();
  const isAllowed =
    ALLOWED_EXACT_HOSTS.has(host) || host.endsWith(ALLOWED_HOST_SUFFIX);
  if (!isAllowed) {
    throw new PlattsApiError(
      `${envName} host is not in the allowlisted spglobal.com domain.`,
      500
    );
  }

  const cleanedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanedPath}`;
}

interface PlattsConfig {
  baseUrl: string;
  authUrl: string;
  authMode: PlattsAuthMode;
  staticToken: string;
  username: string;
  password: string;
  appKey: string;
  defaultSymbols: string[];
  missing: string[];
}

function parseDefaultSymbols(raw: string): string[] {
  if (!raw.trim()) return [];
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (SYMBOL_RE.test(trimmed) || SYMBOL_BATE_RE.test(trimmed)) {
      out.push(trimmed);
    }
    if (out.length >= MAX_LIST_ITEMS) break;
  }
  return out;
}

function getPlattsConfig(): PlattsConfig {
  const rawBase = (process.env.PLATTS_BASE_URL || '').trim();
  const rawAuth = (process.env.PLATTS_AUTH_URL || '').trim();
  const baseUrl = rawBase
    ? validateAllowedSpGlobalUrl(rawBase, 'PLATTS_BASE_URL')
    : DEFAULT_PLATTS_BASE_URL;
  const authUrl = rawAuth
    ? validateAllowedSpGlobalUrl(rawAuth, 'PLATTS_AUTH_URL')
    : DEFAULT_PLATTS_AUTH_URL;

  const staticToken = (process.env.PLATTS_API_TOKEN || '').trim();
  const username = (process.env.PLATTS_API_USERNAME || '').trim();
  const password = (process.env.PLATTS_API_PASSWORD || '').trim();
  const appKey = (process.env.PLATTS_API_APPKEY || '').trim();
  const defaultSymbols = parseDefaultSymbols(
    process.env.PLATTS_DEFAULT_SYMBOLS || ''
  );

  let authMode: PlattsAuthMode = 'unconfigured';
  const missing: string[] = [];

  if (staticToken) {
    authMode = 'bearer_token';
  } else if (username && password) {
    authMode = 'password_grant';
  } else {
    if (!username) missing.push('PLATTS_API_USERNAME');
    if (!password) missing.push('PLATTS_API_PASSWORD');
    missing.push('PLATTS_API_TOKEN (alternative to username/password)');
  }

  return {
    baseUrl,
    authUrl,
    authMode,
    staticToken,
    username,
    password,
    appKey,
    defaultSymbols,
    missing,
  };
}

function redactSecrets(text: string, cfg?: PlattsConfig): string {
  let out = text;
  const secrets = [
    cfg?.staticToken,
    cfg?.password,
    cfg?.appKey,
    cachedToken?.token,
  ].filter((s): s is string => Boolean(s && s.length >= 4));
  for (const secret of secrets) {
    out = out.split(secret).join('[REDACTED]');
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]');
  return out.length > 400 ? `${out.slice(0, 400)}...` : out;
}

export function getPlattsStatus(includeSymbols = false): PlattsStatus {
  try {
    const cfg = getPlattsConfig();
    return {
      configured: cfg.authMode !== 'unconfigured',
      authMode: cfg.authMode,
      hasAppKey: Boolean(cfg.appKey),
      baseUrl: cfg.baseUrl,
      authUrl: cfg.authUrl,
      missing: cfg.missing,
      defaultSymbolsCount: cfg.defaultSymbols.length,
      ...(includeSymbols ? { defaultSymbols: cfg.defaultSymbols } : {}),
      supportedEndpoints: {
        current: [
          '/v3/value/current/symbol',
          '/v3/value/current/symbol-bate',
          '/v3/value/current/mdc',
          '/v3/value/current/modified-date',
        ],
        history: [
          '/v3/value/history/symbol',
          '/v3/value/history/symbol-bate',
          '/v3/value/history/mdc',
          '/v3/value/history/modified-date',
        ],
        corrections: [
          '/v3/value/correction/symbol',
          '/v3/value/correction/symbol-bate',
          '/v3/value/correction/mdc',
          '/v3/value/correction/modified-date',
        ],
        metadata: '/v3/metadata',
      },
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Invalid Platts API configuration.';
    return {
      configured: false,
      authMode: 'unconfigured',
      hasAppKey: false,
      baseUrl: DEFAULT_PLATTS_BASE_URL,
      authUrl: DEFAULT_PLATTS_AUTH_URL,
      missing: [msg],
      defaultSymbolsCount: 0,
      supportedEndpoints: {
        current: ['/v3/value/current/symbol'],
        history: ['/v3/value/history/symbol'],
        corrections: ['/v3/value/correction/symbol'],
        metadata: '/v3/metadata',
      },
    };
  }
}

async function getAccessToken(cfg: PlattsConfig): Promise<string> {
  if (cfg.authMode === 'unconfigured') {
    throw new PlattsApiError(
      'S&P Global Platts API credentials are not configured. Set PLATTS_API_USERNAME and PLATTS_API_PASSWORD (or PLATTS_API_TOKEN) in server environment variables.',
      503
    );
  }

  if (cfg.authMode === 'bearer_token') {
    return cfg.staticToken;
  }

  const cacheKey = `${cfg.authUrl}|${cfg.username}`;
  if (
    cachedToken &&
    cachedToken.cacheKey === cacheKey &&
    cachedToken.expiresAt - TOKEN_REFRESH_BUFFER_MS > Date.now()
  ) {
    return cachedToken.token;
  }

  const body = new URLSearchParams({
    username: cfg.username,
    password: cfg.password,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };
  if (cfg.appKey) {
    headers.appkey = cfg.appKey;
  }

  let resp: Response;
  try {
    resp = await fetch(cfg.authUrl, {
      method: 'POST',
      headers,
      body: body.toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const detail =
      err instanceof Error ? redactSecrets(err.message, cfg) : 'Network error';
    throw new PlattsApiError(
      `Unable to reach S&P Global Platts authentication endpoint (${detail}).`,
      502
    );
  }

  const rawText = await resp.text();
  if (!resp.ok) {
    throw new PlattsApiError(
      `Platts authentication failed (HTTP ${resp.status}). Verify PLATTS_API_USERNAME, PLATTS_API_PASSWORD, and PLATTS_API_APPKEY.`,
      resp.status === 401 || resp.status === 403 ? resp.status : 502
    );
  }

  let parsed: { access_token?: string; expires_in?: number | string };
  try {
    parsed = JSON.parse(rawText) as {
      access_token?: string;
      expires_in?: number | string;
    };
  } catch {
    throw new PlattsApiError(
      'Platts authentication endpoint returned invalid JSON.',
      502
    );
  }

  if (!parsed.access_token || typeof parsed.access_token !== 'string') {
    throw new PlattsApiError(
      'Platts authentication response did not include an access_token.',
      502
    );
  }

  const expiresInSec = Number(parsed.expires_in);
  const ttlMs =
    Number.isFinite(expiresInSec) && expiresInSec > 0
      ? Math.min(expiresInSec * 1000, 24 * 60 * 60 * 1000)
      : 55 * 60 * 1000;

  cachedToken = {
    token: parsed.access_token,
    expiresAt: Date.now() + ttlMs,
    cacheKey,
  };

  return cachedToken.token;
}

function validateStringList(
  value: unknown,
  pattern: RegExp,
  label: string
): string[] {
  if (value === undefined || value === null) return [];
  const rawList = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : null;

  if (!rawList) {
    throw new PlattsApiError(`${label} must be an array of strings.`, 400);
  }

  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const entry of rawList) {
    if (typeof entry !== 'string') {
      throw new PlattsApiError(`Each item in ${label} must be a string.`, 400);
    }
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (!pattern.test(trimmed)) {
      throw new PlattsApiError(
        `Invalid ${label} value "${trimmed.slice(0, 40)}".`,
        400
      );
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      cleaned.push(trimmed);
    }
    if (cleaned.length > MAX_LIST_ITEMS) {
      throw new PlattsApiError(
        `A maximum of ${MAX_LIST_ITEMS} ${label} values is allowed per request.`,
        400
      );
    }
  }
  return cleaned;
}

function validateDateParam(
  value: unknown,
  label: string,
  allowDateTime = false
): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new PlattsApiError(`${label} must be an ISO date string.`, 400);
  }
  const trimmed = value.trim();
  const ok = allowDateTime
    ? ISO_DATE_RE.test(trimmed) || ISO_DATETIME_RE.test(trimmed)
    : ISO_DATE_RE.test(trimmed);
  if (!ok) {
    throw new PlattsApiError(
      allowDateTime
        ? `${label} must be formatted as YYYY-MM-DD or ISO date-time.`
        : `${label} must be formatted as YYYY-MM-DD.`,
      400
    );
  }
  return trimmed;
}

function sanitizeFields(value: unknown, allowAggregations: boolean): string | null {
  if (value === undefined || value === null || value === '') return null;
  const rawList = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : null;
  if (!rawList) {
    throw new PlattsApiError('fields must be an array or comma-separated string.', 400);
  }
  const out: string[] = [];
  for (const item of rawList) {
    if (typeof item !== 'string') {
      throw new PlattsApiError('Each field name must be a string.', 400);
    }
    const trimmed = item.trim();
    if (!trimmed) continue;
    const validField =
      FIELD_RE.test(trimmed) ||
      (allowAggregations && HISTORY_AGG_RE.test(trimmed));
    if (!validField) {
      throw new PlattsApiError(
        `Invalid field selector "${trimmed.slice(0, 40)}".`,
        400
      );
    }
    out.push(trimmed);
    if (out.length > 50) {
      throw new PlattsApiError('Too many field selectors specified.', 400);
    }
  }
  return out.length > 0 ? out.join(',') : null;
}

function sanitizeSort(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new PlattsApiError('sort must be a string such as "symbol:asc,assessDate:desc".', 400);
  }
  const clauses: string[] = [];
  for (const part of value.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [field, dir = 'asc'] = trimmed.split(':').map((s) => s.trim());
    if (!ALLOWED_SORT_FIELDS.has(field) || !ALLOWED_SORT_DIRS.has(dir.toLowerCase())) {
      throw new PlattsApiError(
        'sort only supports symbol, assessDate, and modDate with asc or desc.',
        400
      );
    }
    clauses.push(`${field}:${dir.toLowerCase()}`);
  }
  return clauses.length > 0 ? clauses.join(',') : null;
}

function clampPagination(pageSizeRaw: unknown, pageRaw: unknown): {
  pageSize: number;
  page: number;
} {
  const pageSizeNum =
    pageSizeRaw === undefined || pageSizeRaw === null || pageSizeRaw === ''
      ? DEFAULT_PAGE_SIZE
      : Number(pageSizeRaw);
  const pageNum =
    pageRaw === undefined || pageRaw === null || pageRaw === ''
      ? 1
      : Number(pageRaw);

  if (!Number.isInteger(pageSizeNum) || pageSizeNum < 1 || pageSizeNum > MAX_PAGE_SIZE) {
    throw new PlattsApiError(
      `pageSize must be an integer between 1 and ${MAX_PAGE_SIZE}.`,
      400
    );
  }
  if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 100000) {
    throw new PlattsApiError('page must be a positive integer.', 400);
  }
  return { pageSize: pageSizeNum, page: pageNum };
}

function buildFilterAndPath(
  kind: 'current' | 'history' | 'correction',
  input: PlattsQueryInput,
  defaultSymbols: string[]
): { path: string; filter: string | null } {
  const symbolBates = validateStringList(input.symbolBates, SYMBOL_BATE_RE, 'symbolBates');
  const rawSymbols = validateStringList(input.symbols, SYMBOL_RE, 'symbols');
  const bates = validateStringList(input.bates, BATE_RE, 'bates');
  const mdcList = validateStringList(input.mdc, MDC_RE, 'mdc');
  const modDate = validateDateParam(input.modDate, 'modDate', true);
  const modDateSince = validateDateParam(input.modDateSince, 'modDateSince', true);
  const startDate = validateDateParam(input.startDate, 'startDate', false);
  const endDate = validateDateParam(input.endDate, 'endDate', false);

  if (startDate && endDate && startDate > endDate) {
    throw new PlattsApiError('startDate cannot be later than endDate.', 400);
  }

  let symbols = rawSymbols;
  let effectiveSymbolBates = symbolBates;
  if (
    symbols.length === 0 &&
    effectiveSymbolBates.length === 0 &&
    mdcList.length === 0 &&
    !modDate &&
    !modDateSince &&
    defaultSymbols.length > 0
  ) {
    const defSB = defaultSymbols.filter((s) => SYMBOL_BATE_RE.test(s));
    const defS = defaultSymbols.filter((s) => !SYMBOL_BATE_RE.test(s) && SYMBOL_RE.test(s));
    if (defSB.length > 0 && defS.length === 0) {
      effectiveSymbolBates = defSB;
    } else if (defS.length > 0) {
      symbols = defS;
    }
  }

  const clauses: string[] = [];
  let endpointSuffix: string;

  if (effectiveSymbolBates.length > 0) {
    endpointSuffix = 'symbol-bate';
    if (effectiveSymbolBates.length === 1) {
      clauses.push(`symbolbate:"${effectiveSymbolBates[0]}"`);
    } else {
      clauses.push(
        `symbolbate IN (${effectiveSymbolBates.map((s) => `"${s}"`).join(',')})`
      );
    }
  } else if (symbols.length > 0) {
    endpointSuffix = 'symbol';
    if (symbols.length === 1) {
      clauses.push(`symbol:"${symbols[0]}"`);
    } else {
      clauses.push(`symbol IN (${symbols.map((s) => `"${s}"`).join(',')})`);
    }
  } else if (mdcList.length > 0) {
    endpointSuffix = 'mdc';
    if (mdcList.length === 1) {
      clauses.push(`mdc:"${mdcList[0]}"`);
    } else {
      clauses.push(`mdc IN (${mdcList.map((m) => `"${m}"`).join(',')})`);
    }
  } else if (modDate || modDateSince) {
    endpointSuffix = 'modified-date';
  } else {
    throw new PlattsApiError(
      'Provide at least one of symbols, symbolBates, mdc, modDate, or modDateSince (or configure PLATTS_DEFAULT_SYMBOLS).',
      400
    );
  }

  if (bates.length > 0 && endpointSuffix !== 'symbol-bate') {
    if (bates.length === 1) {
      clauses.push(`bate:"${bates[0]}"`);
    } else {
      clauses.push(`(${bates.map((b) => `bate:"${b}"`).join(' OR ')})`);
    }
  }

  if (startDate && kind !== 'current') {
    clauses.push(`assessDate>="${startDate}"`);
  }
  if (endDate && kind !== 'current') {
    clauses.push(`assessDate<="${endDate}"`);
  }

  if (modDate) {
    clauses.push(`modDate:"${modDate}"`);
  } else if (modDateSince) {
    clauses.push(`modDate>="${modDateSince}"`);
  }

  return {
    path: `/v3/value/${kind}/${endpointSuffix}`,
    filter: clauses.length > 0 ? clauses.join(' AND ') : null,
  };
}

async function callPlattsGet<T>(
  cfg: PlattsConfig,
  endpointPath: string,
  params: URLSearchParams,
  retried = false
): Promise<T> {
  const token = await getAccessToken(cfg);
  const queryString = params.toString();
  const url = `${cfg.baseUrl}${endpointPath}${queryString ? `?${queryString}` : ''}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };
  if (cfg.appKey) {
    headers.appkey = cfg.appKey;
  }

  let resp: Response;
  try {
    resp = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const detail =
      err instanceof Error ? redactSecrets(err.message, cfg) : 'Network error';
    throw new PlattsApiError(
      `Unable to reach S&P Global Platts API (${detail}).`,
      502
    );
  }

  // If a cached password-grant token expired early, refresh once and retry.
  if (resp.status === 401 && !retried && cfg.authMode === 'password_grant') {
    cachedToken = null;
    return callPlattsGet<T>(cfg, endpointPath, params, true);
  }

  const rawText = await resp.text();
  if (!resp.ok) {
    let cause = '';
    let correlationId: string | undefined;
    try {
      const errJson = JSON.parse(rawText) as {
        error?: string;
        cause?: string;
        correlationid?: string;
      };
      cause = errJson.cause || errJson.error || '';
      correlationId = errJson.correlationid;
    } catch {
      cause = rawText.slice(0, 200);
    }
    const safeCause = cause ? `: ${redactSecrets(cause, cfg)}` : '';
    throw new PlattsApiError(
      `Platts API returned HTTP ${resp.status}${safeCause}`,
      resp.status >= 400 && resp.status < 500 ? resp.status : 502,
      correlationId
    );
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new PlattsApiError('Platts API returned invalid JSON.', 502);
  }
}

async function fetchPlattsValueEndpoint<TData>(
  kind: 'current' | 'history' | 'correction',
  input: PlattsQueryInput
): Promise<PlattsApiResponse<TData> & { endpoint: string; filter: string | null }> {
  const cfg = getPlattsConfig();
  const { path, filter } = buildFilterAndPath(kind, input, cfg.defaultSymbols);
  const { pageSize, page } = clampPagination(input.pageSize, input.page);
  const field = sanitizeFields(input.fields, kind === 'history');
  const sort = sanitizeSort(input.sort);

  const params = new URLSearchParams();
  if (field) params.set('Field', field);
  if (filter) params.set('Filter', filter);
  if (sort) params.set('Sort', sort);
  params.set('PageSize', String(pageSize));
  params.set('Page', String(page));

  const data = await callPlattsGet<PlattsApiResponse<TData>>(cfg, path, params);
  return {
    ...data,
    endpoint: path,
    filter,
  };
}

export async function fetchPlattsCurrent(input: PlattsQueryInput) {
  return fetchPlattsValueEndpoint<PlattsCurrentDataPoint>('current', input);
}

export async function fetchPlattsHistory(input: PlattsQueryInput) {
  return fetchPlattsValueEndpoint<PlattsHistoryDataPoint>('history', input);
}

export async function fetchPlattsCorrections(input: PlattsQueryInput) {
  return fetchPlattsValueEndpoint<PlattsCorrectionDataPoint>('correction', input);
}

export async function fetchPlattsMetadata(fields?: unknown): Promise<Record<string, unknown>> {
  const cfg = getPlattsConfig();
  const field = sanitizeFields(fields, false);
  const params = new URLSearchParams();
  if (field) params.set('Field', field);
  return callPlattsGet<Record<string, unknown>>(cfg, '/v3/metadata', params);
}

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatDateLabel(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  const monthIdx = Number(parts[1]) - 1;
  const day = parts[2];
  return `${day} ${MONTH_SHORT[monthIdx] || parts[1]}`;
}

/**
 * Converts Platts Current/History results into the app's SpotPriceColumn/SpotPriceRow
 * structure so retrieved assessments can plug directly into Spot Prices & Lakebase.
 */
export function mapPlattsResultsToSpotPrices(
  results: Array<PlattsResultItem<PlattsCurrentDataPoint | PlattsHistoryDataPoint>> | null | undefined
): { columns: SpotPriceColumnDTO[]; rows: SpotPriceRowDTO[] } {
  const colMap = new Map<string, SpotPriceColumnDTO>();
  const rowMap = new Map<string, Record<string, number | null>>();

  for (const item of results || []) {
    const symbol = (item.symbol || '').trim();
    if (!symbol) continue;

    const ref = item.referenceData || {};
    const currency = (ref.currency || '').trim();
    const uom = (ref.uom || '').trim();
    const unit = currency && uom ? `${currency}/${uom}` : currency || uom || 'USD/bbl';
    const baseLabel = (ref.description || symbol).trim();

    for (const point of item.data || []) {
      const assessRaw = (point.assessDate || '').trim();
      const dateMatch = assessRaw.match(/^(\d{4}-\d{2}-\d{2})/);
      if (!dateMatch) continue;
      const dateKey = dateMatch[1];

      const bate = (point.bate || 'c').trim();
      const colKey = `${symbol}__${bate}`;
      if (!colMap.has(colKey)) {
        colMap.set(colKey, {
          key: colKey,
          label: `${baseLabel} (${symbol}-${bate})`,
          unit,
        });
      }

      if (!rowMap.has(dateKey)) {
        rowMap.set(dateKey, {});
      }
      const priceVal =
        typeof point.value === 'number' && Number.isFinite(point.value)
          ? point.value
          : null;
      rowMap.get(dateKey)![colKey] = priceVal;
    }
  }

  const columns = Array.from(colMap.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );
  const rows: SpotPriceRowDTO[] = Array.from(rowMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, prices]) => {
      const normalized: Record<string, number | null> = {};
      for (const col of columns) {
        normalized[col.key] = Object.prototype.hasOwnProperty.call(prices, col.key)
          ? prices[col.key]
          : null;
      }
      return {
        id: `platts-${dateKey}`,
        dateKey,
        dateLabel: formatDateLabel(dateKey),
        prices: normalized,
      };
    });

  return { columns, rows };
}
