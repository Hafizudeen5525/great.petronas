import {
  CurrencyCode,
  FxRates,
  GroupLimitMode,
  HistoricalFxRow,
  PllStrategyRecord,
  PnlRecord,
  SpotPriceColumn,
  SpotPriceRow,
} from '../types/pnl';
import { acquireIdToken } from '../auth/msalConfig';

export type LakebaseSection = 'pnl' | 'market' | 'limits' | 'remarks' | 'pll';

export interface LakebaseStatus {
  configured: boolean;
  connected: boolean;
  schema: string;
  hostConfigured: boolean;
  databaseConfigured: boolean;
  userConfigured: boolean;
  endpointConfigured: boolean;
  authEnforced: boolean;
  hasData: boolean;
  lastUpdatedAt: string | null;
  lastUpdatedBy: string | null;
  missing: string[];
  error?: string;
}

export interface SharedDatasetPayload {
  pnl?: {
    records: PnlRecord[];
    isSampleData: boolean;
    fileName: string | null;
  };
  market?: {
    priceColumns: SpotPriceColumn[];
    priceRows: SpotPriceRow[];
    historicalFxRows: HistoricalFxRow[];
    fxRates: FxRates;
  };
  limits?: {
    entityLimits: Record<string, number>;
    entityLimitUnits: Record<string, CurrencyCode>;
    groupLimitMode: GroupLimitMode;
    customGroupLimit: number;
    customGroupLimitUnit: CurrencyCode;
    gerlMyr: number;
  };
  remarks?: {
    customRemarks: Record<string, string>;
  };
  pll?: {
    records: PllStrategyRecord[];
    isSamplePll: boolean;
    fileName: string | null;
  };
}

export interface SharedDatasetResponse extends SharedDatasetPayload {
  hasData: boolean;
  schema: string;
  syncedAt: string;
  lastUpdatedAt: string | null;
  lastUpdatedBy: string | null;
}

export interface LakebaseSaveResponse {
  ok: true;
  section?: LakebaseSection;
  rowCount: number;
  updatedAt: string;
  updatedBy: string;
}

async function buildHeaders(jsonBody = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (jsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  const idToken = await acquireIdToken();
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  return headers;
}

export async function fetchLakebaseStatus(): Promise<LakebaseStatus> {
  const resp = await fetch('/api/lakebase/status', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!resp.ok) {
    throw new Error('Lakebase status endpoint is unreachable.');
  }
  return (await resp.json()) as LakebaseStatus;
}

export async function loadLakebaseDataset(): Promise<SharedDatasetResponse> {
  const resp = await fetch('/api/lakebase/dataset', {
    method: 'GET',
    headers: await buildHeaders(false),
    cache: 'no-store',
  });
  let body: (SharedDatasetResponse & { error?: string }) | null = null;
  try {
    body = (await resp.json()) as SharedDatasetResponse & { error?: string };
  } catch {
    body = null;
  }
  if (!resp.ok) {
    throw new Error(body?.error || `Failed to load team dataset (HTTP ${resp.status}).`);
  }
  if (!body) {
    throw new Error('Empty response from Lakebase dataset endpoint.');
  }
  return body;
}

export async function saveLakebaseSection<K extends LakebaseSection>(
  section: K,
  payload: NonNullable<SharedDatasetPayload[K]>
): Promise<LakebaseSaveResponse> {
  const resp = await fetch(`/api/lakebase/dataset/${section}`, {
    method: 'PUT',
    headers: await buildHeaders(true),
    body: JSON.stringify(payload),
    cache: 'no-store',
  });
  let body: (LakebaseSaveResponse & { error?: string }) | null = null;
  try {
    body = (await resp.json()) as LakebaseSaveResponse & { error?: string };
  } catch {
    body = null;
  }
  if (!resp.ok) {
    throw new Error(body?.error || `Failed to save ${section} to Lakebase.`);
  }
  if (!body) {
    throw new Error('Empty response from Lakebase save endpoint.');
  }
  return body;
}

export async function saveAllLakebaseSections(
  payload: SharedDatasetPayload
): Promise<LakebaseSaveResponse> {
  const resp = await fetch('/api/lakebase/dataset/save-all', {
    method: 'POST',
    headers: await buildHeaders(true),
    body: JSON.stringify(payload),
    cache: 'no-store',
  });
  let body: (LakebaseSaveResponse & { error?: string }) | null = null;
  try {
    body = (await resp.json()) as LakebaseSaveResponse & { error?: string };
  } catch {
    body = null;
  }
  if (!resp.ok) {
    throw new Error(body?.error || 'Failed to save workspace snapshot to Lakebase.');
  }
  if (!body) {
    throw new Error('Empty response from Lakebase save endpoint.');
  }
  return body;
}
