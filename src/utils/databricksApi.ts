import { PnlRecord } from '../types/pnl';
import { acquireIdToken } from '../auth/msalConfig';

export interface DatabricksStatus {
  configured: boolean;
  hostConfigured: boolean;
  warehouseConfigured: boolean;
  tableConfigured: boolean;
  tokenConfigured: boolean;
  missing: string[];
  authEnforced: boolean;
}

export interface DatabricksSyncResult {
  source: 'databricks';
  records: PnlRecord[];
  rowCount: number;
  rawRowCount: number;
  warnings: string[];
  truncated: boolean;
  syncedAt: string;
}

export async function fetchDatabricksStatus(): Promise<DatabricksStatus> {
  const resp = await fetch('/api/databricks/status', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });

  if (!resp.ok) {
    throw new Error('Backend API is not reachable.');
  }

  return (await resp.json()) as DatabricksStatus;
}

export async function syncDatabricksPnl(): Promise<DatabricksSyncResult> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  const idToken = await acquireIdToken();
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const resp = await fetch('/api/databricks/pnl', {
    method: 'GET',
    headers,
    cache: 'no-store',
  });

  let body: (DatabricksSyncResult & { error?: string }) | null = null;
  try {
    body = (await resp.json()) as DatabricksSyncResult & { error?: string };
  } catch {
    body = null;
  }

  if (!resp.ok) {
    throw new Error(
      body?.error || `Databricks sync failed (HTTP ${resp.status}).`
    );
  }

  if (!body || !Array.isArray(body.records)) {
    throw new Error('Unexpected response format from Databricks API.');
  }

  return body;
}
