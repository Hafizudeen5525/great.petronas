import { acquireIdToken } from '../auth/msalConfig';
import type { SpotPriceColumn, SpotPriceRow } from '../types/pnl';

export interface PlattsStatus {
  configured: boolean;
  authMode: 'bearer_token' | 'password_grant' | 'unconfigured';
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

export interface PlattsCurrentPoint {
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

export interface PlattsHistoryPoint {
  bate?: string | null;
  value?: number | null;
  assessDate?: string | null;
  isCorrected?: string | null;
  modDate?: string | null;
}

export interface PlattsCorrectionPoint {
  bate?: string | null;
  assessDate?: string | null;
  value?: number | null;
  modDate?: string | null;
  pValue?: number | null;
  pModDate?: string | null;
  correctionType?: string | null;
}

export interface PlattsQueryRequest {
  symbols?: string[];
  symbolBates?: string[];
  bates?: string[];
  mdc?: string[];
  modDate?: string;
  modDateSince?: string;
  startDate?: string;
  endDate?: string;
  fields?: string[];
  sort?: string;
  pageSize?: number;
  page?: number;
  includeSpotPrices?: boolean;
}

export interface PlattsValueResponse<TPoint> {
  endpoint: string;
  filter: string | null;
  metadata?: PlattsResponseMetadata | null;
  results?: Array<{
    symbol?: string | null;
    referenceData?: PlattsReferenceData | null;
    data?: TPoint[] | null;
  }> | null;
  spotPrices?: {
    columns: SpotPriceColumn[];
    rows: SpotPriceRow[];
  };
}

async function buildAuthHeaders(jsonBody = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (jsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  const idToken = await acquireIdToken();
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  return headers;
}

async function handleJsonResponse<T>(resp: Response, fallbackMsg: string): Promise<T> {
  if (!resp.ok) {
    let message = `${fallbackMsg} (HTTP ${resp.status}).`;
    try {
      const body = (await resp.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // Keep fallback message
    }
    throw new Error(message);
  }
  return (await resp.json()) as T;
}

export async function fetchPlattsStatus(): Promise<PlattsStatus> {
  const resp = await fetch('/api/platts/status', {
    method: 'GET',
    headers: await buildAuthHeaders(false),
    cache: 'no-store',
  });
  return handleJsonResponse<PlattsStatus>(
    resp,
    'Unable to check Platts API status'
  );
}

export async function fetchPlattsCurrent(
  query: PlattsQueryRequest
): Promise<PlattsValueResponse<PlattsCurrentPoint>> {
  const resp = await fetch('/api/platts/current', {
    method: 'POST',
    headers: await buildAuthHeaders(true),
    body: JSON.stringify(query),
    cache: 'no-store',
  });
  return handleJsonResponse<PlattsValueResponse<PlattsCurrentPoint>>(
    resp,
    'Unable to fetch current Platts assessments'
  );
}

export async function fetchPlattsHistory(
  query: PlattsQueryRequest
): Promise<PlattsValueResponse<PlattsHistoryPoint>> {
  const resp = await fetch('/api/platts/history', {
    method: 'POST',
    headers: await buildAuthHeaders(true),
    body: JSON.stringify(query),
    cache: 'no-store',
  });
  return handleJsonResponse<PlattsValueResponse<PlattsHistoryPoint>>(
    resp,
    'Unable to fetch historical Platts assessments'
  );
}

export async function fetchPlattsCorrections(
  query: PlattsQueryRequest
): Promise<PlattsValueResponse<PlattsCorrectionPoint>> {
  const resp = await fetch('/api/platts/corrections', {
    method: 'POST',
    headers: await buildAuthHeaders(true),
    body: JSON.stringify(query),
    cache: 'no-store',
  });
  return handleJsonResponse<PlattsValueResponse<PlattsCorrectionPoint>>(
    resp,
    'Unable to fetch Platts corrections'
  );
}

export async function fetchPlattsMetadata(
  fields?: string[]
): Promise<Record<string, unknown>> {
  const qs =
    fields && fields.length > 0
      ? `?field=${encodeURIComponent(fields.join(','))}`
      : '';
  const resp = await fetch(`/api/platts/metadata${qs}`, {
    method: 'GET',
    headers: await buildAuthHeaders(false),
    cache: 'no-store',
  });
  return handleJsonResponse<Record<string, unknown>>(
    resp,
    'Unable to fetch Platts metadata'
  );
}
