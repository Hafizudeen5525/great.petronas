import pg from 'pg';
import type { Pool as PgPool, PoolClient } from 'pg';
import type {
  CurrencyCode,
  FxRates,
  GroupLimitMode,
  HistoricalFxRow,
  PllStrategyRecord,
  PnlRecord,
  PnlStatusType,
  SpotPriceColumn,
  SpotPriceRow,
} from '../src/types/pnl.ts';
import { isServerAuthEnforced } from './authVerifier.ts';

const { Pool } = pg;

export type LakebaseSection = 'pnl' | 'market' | 'limits' | 'remarks' | 'pll';

export interface LakebaseStatusResponse {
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

export interface SharedLakebaseDataset {
  hasData: boolean;
  schema: string;
  syncedAt: string;
  lastUpdatedAt: string | null;
  lastUpdatedBy: string | null;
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

export class LakebaseError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'LakebaseError';
    this.statusCode = statusCode;
  }
}

const WORKSPACE_KEY = 'shared';
const DEFAULT_SCHEMA = 'great.petronas';
const MAX_PNL_ROWS = 50_000;
const MAX_PLL_ROWS = 20_000;
const INSERT_BATCH_SIZE = 250;

const ALLOWED_DATABRICKS_SUFFIXES = [
  '.cloud.databricks.com',
  '.azuredatabricks.net',
  '.gcp.databricks.com',
  '.databricks.com',
];

// Allows either a single identifier (e.g. "petronas") or a literal dotted schema (e.g. "great.petronas").
const SAFE_SCHEMA_RE = /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)?$/;
const SAFE_ENDPOINT_RE = /^projects\/[A-Za-z0-9_-]+\/branches\/[A-Za-z0-9_-]+\/endpoints\/[A-Za-z0-9_-]+$/;

function sanitizeDatabricksHost(rawHost: string): string | null {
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
  const isAllowed = ALLOWED_DATABRICKS_SUFFIXES.some((s) => hostname.endsWith(s));
  if (!isAllowed || !/^[a-z0-9.-]+$/.test(hostname)) return null;

  return hostname;
}

function getSchemaName(): string {
  const raw = (process.env.LAKEBASE_SCHEMA || DEFAULT_SCHEMA).trim();
  const unquoted = raw.replace(/^"|"$/g, '').trim();
  if (!unquoted || !SAFE_SCHEMA_RE.test(unquoted)) {
    throw new LakebaseError(
      'Invalid LAKEBASE_SCHEMA configuration. Use alphanumeric characters, underscores, or a single dot.',
      503
    );
  }
  return unquoted;
}

function quoteIdent(ident: string): string {
  // Always double-quote strictly validated identifier so "great.petronas" stays a single schema name.
  return `"${ident.replace(/"/g, '""')}"`;
}

function getLakebaseConfig() {
  const host = (process.env.PGHOST || '').trim();
  const database = (process.env.PGDATABASE || '').trim();
  const user = (process.env.PGUSER || '').trim();
  const port = Number(process.env.PGPORT) || 5432;
  const sslMode = (process.env.PGSSLMODE || 'require').trim().toLowerCase();
  const staticPassword = (process.env.PGPASSWORD || '').trim();
  const endpointRaw = (
    process.env.LAKEBASE_ENDPOINT ||
    process.env.PGENDPOINT ||
    process.env.DATABRICKS_POSTGRES_ENDPOINT ||
    ''
  ).trim();
  const databricksHost = sanitizeDatabricksHost(process.env.DATABRICKS_HOST || '');
  const clientId = (process.env.DATABRICKS_CLIENT_ID || '').trim();
  const clientSecret = (process.env.DATABRICKS_CLIENT_SECRET || '').trim();
  const databricksToken = (process.env.DATABRICKS_TOKEN || '').trim();

  const endpointConfigured =
    Boolean(endpointRaw) && SAFE_ENDPOINT_RE.test(endpointRaw);
  const canMintOAuthToken =
    Boolean(staticPassword) ||
    (endpointConfigured &&
      Boolean(databricksHost) &&
      (Boolean(databricksToken) || (Boolean(clientId) && Boolean(clientSecret))));

  const missing: string[] = [];
  if (!host) missing.push('PGHOST');
  if (!database) missing.push('PGDATABASE');
  if (!user) missing.push('PGUSER');
  if (!canMintOAuthToken) {
    if (!endpointConfigured) missing.push('LAKEBASE_ENDPOINT');
    if (!databricksHost) missing.push('DATABRICKS_HOST');
    if (!databricksToken && (!clientId || !clientSecret)) {
      missing.push('DATABRICKS_CLIENT_ID / DATABRICKS_CLIENT_SECRET');
    }
  }

  return {
    host,
    database,
    user,
    port,
    sslMode,
    staticPassword,
    endpointRaw,
    endpointConfigured,
    databricksHost,
    clientId,
    clientSecret,
    databricksToken,
    configured: missing.length === 0,
    missing,
  };
}

// Cached short-lived workspace M2M token + Lakebase OAuth DB token
let cachedWorkspaceToken: { token: string; expiresAt: number } | null = null;
let cachedDbToken: { token: string; expiresAt: number } | null = null;
let inFlightDbTokenPromise: Promise<string> | null = null;

async function fetchWorkspaceAccessToken(
  cfg: ReturnType<typeof getLakebaseConfig>
): Promise<string> {
  if (cfg.databricksToken) {
    return cfg.databricksToken;
  }

  if (cachedWorkspaceToken && cachedWorkspaceToken.expiresAt > Date.now() + 60_000) {
    return cachedWorkspaceToken.token;
  }

  if (!cfg.databricksHost || !cfg.clientId || !cfg.clientSecret) {
    throw new LakebaseError(
      'Missing Databricks workspace credentials to mint a Lakebase database token.',
      503
    );
  }

  const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`, 'utf8').toString(
    'base64'
  );
  const resp = await fetch(`https://${cfg.databricksHost}/oidc/v1/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'all-apis',
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!resp.ok) {
    throw new LakebaseError(
      'Failed to obtain a Databricks workspace OAuth token for Lakebase.',
      502
    );
  }

  const data = (await resp.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) {
    throw new LakebaseError('Workspace OAuth response did not contain a token.', 502);
  }

  const ttlMs = (typeof data.expires_in === 'number' ? data.expires_in : 3600) * 1000;
  cachedWorkspaceToken = {
    token: data.access_token,
    expiresAt: Date.now() + ttlMs,
  };
  return data.access_token;
}

async function resolveLakebasePassword(): Promise<string> {
  const cfg = getLakebaseConfig();
  if (cfg.staticPassword) {
    return cfg.staticPassword;
  }

  // Refresh 5 minutes before the 60-minute Lakebase OAuth token expires
  if (cachedDbToken && cachedDbToken.expiresAt > Date.now() + 5 * 60_000) {
    return cachedDbToken.token;
  }

  if (inFlightDbTokenPromise) {
    return inFlightDbTokenPromise;
  }

  inFlightDbTokenPromise = (async () => {
    try {
      if (!cfg.databricksHost || !cfg.endpointConfigured) {
        throw new LakebaseError(
          'LAKEBASE_ENDPOINT or DATABRICKS_HOST is not configured.',
          503
        );
      }

      const workspaceToken = await fetchWorkspaceAccessToken(cfg);
      const resp = await fetch(
        `https://${cfg.databricksHost}/api/2.0/postgres/credentials`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${workspaceToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            endpoint: cfg.endpointRaw,
          }),
          signal: AbortSignal.timeout(15_000),
        }
      );

      if (!resp.ok) {
        throw new LakebaseError(
          `Lakebase credential generation failed (HTTP ${resp.status}). Verify the app has permission on the Lakebase resource.`,
          502
        );
      }

      const data = (await resp.json()) as {
        token?: string;
        expiration_time?: string;
      };
      if (!data.token) {
        throw new LakebaseError('Lakebase credential API returned no token.', 502);
      }

      const parsedExp = data.expiration_time ? Date.parse(data.expiration_time) : NaN;
      const expiresAt = Number.isFinite(parsedExp)
        ? parsedExp
        : Date.now() + 55 * 60_000;

      cachedDbToken = {
        token: data.token,
        expiresAt,
      };
      return data.token;
    } finally {
      inFlightDbTokenPromise = null;
    }
  })();

  return inFlightDbTokenPromise;
}

let poolInstance: PgPool | null = null;
let poolConfigSignature = '';
let schemaInitializedFor: string | null = null;

function getPool(): PgPool {
  const cfg = getLakebaseConfig();
  if (!cfg.configured) {
    throw new LakebaseError(
      `Lakebase Postgres is not fully configured. Missing: ${cfg.missing.join(', ')}.`,
      503
    );
  }

  const sig = `${cfg.host}:${cfg.port}:${cfg.database}:${cfg.user}:${cfg.sslMode}`;
  if (poolInstance && poolConfigSignature === sig) {
    return poolInstance;
  }

  if (poolInstance) {
    void poolInstance.end().catch(() => {});
  }

  const ssl =
    cfg.sslMode === 'disable'
      ? false
      : { rejectUnauthorized: true };

  poolInstance = new Pool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    // pg calls password() on each new physical connection, enabling seamless token rotation
    password: () => resolveLakebasePassword(),
    ssl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    // Recycle connections before the 60-minute OAuth token expiration
    maxLifetimeSeconds: 45 * 60,
  });

  poolInstance.on('error', () => {
    // Prevent unhandled pool errors from crashing the server process
  });

  poolConfigSignature = sig;
  schemaInitializedFor = null;
  return poolInstance;
}

function tableRef(schemaName: string, tableName: string): string {
  return `${quoteIdent(schemaName)}.${quoteIdent(tableName)}`;
}

async function ensureSchema(pool: PgPool): Promise<string> {
  const schemaName = getSchemaName();
  if (schemaInitializedFor === schemaName) {
    return schemaName;
  }

  const qSchema = quoteIdent(schemaName);
  const client = await pool.connect();
  try {
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${qSchema}`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS ${tableRef(schemaName, 'pnl_records')} (
        workspace_key TEXT NOT NULL DEFAULT 'shared',
        id TEXT NOT NULL,
        date_key TEXT NOT NULL,
        date_label TEXT NOT NULL,
        entity TEXT NOT NULL,
        company TEXT,
        desk TEXT,
        strategy TEXT,
        physical_paper TEXT,
        pnl_today DOUBLE PRECISION NOT NULL,
        unit TEXT NOT NULL DEFAULT 'USD',
        status TEXT NOT NULL,
        remarks TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (workspace_key, id)
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS ${quoteIdent('idx_great_pnl_date')}
      ON ${tableRef(schemaName, 'pnl_records')} (workspace_key, date_key)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS ${tableRef(schemaName, 'app_settings')} (
        workspace_key TEXT NOT NULL,
        setting_key TEXT NOT NULL,
        payload JSONB NOT NULL,
        updated_by TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (workspace_key, setting_key)
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS ${tableRef(schemaName, 'pll_records')} (
        workspace_key TEXT NOT NULL DEFAULT 'shared',
        id TEXT NOT NULL,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (workspace_key, id)
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS ${tableRef(schemaName, 'sync_audit_log')} (
        id BIGSERIAL PRIMARY KEY,
        workspace_key TEXT NOT NULL DEFAULT 'shared',
        section TEXT NOT NULL,
        row_count INTEGER NOT NULL DEFAULT 0,
        updated_by TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    schemaInitializedFor = schemaName;
    return schemaName;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === '42501') {
      throw new LakebaseError(
        `Permission denied on schema "${schemaName}". Grant USAGE and CREATE on this schema to the Databricks App service principal role in Lakebase.`,
        403
      );
    }
    throw new LakebaseError(
      'Unable to initialize Lakebase tables. Check schema name and database permissions.',
      502
    );
  } finally {
    client.release();
  }
}

export async function getLakebaseStatus(): Promise<LakebaseStatusResponse> {
  const cfg = getLakebaseConfig();
  let schemaName = DEFAULT_SCHEMA;
  try {
    schemaName = getSchemaName();
  } catch {
    return {
      configured: false,
      connected: false,
      schema: DEFAULT_SCHEMA,
      hostConfigured: Boolean(cfg.host),
      databaseConfigured: Boolean(cfg.database),
      userConfigured: Boolean(cfg.user),
      endpointConfigured: cfg.endpointConfigured,
      authEnforced: isServerAuthEnforced(),
      hasData: false,
      lastUpdatedAt: null,
      lastUpdatedBy: null,
      missing: ['LAKEBASE_SCHEMA'],
      error: 'Invalid LAKEBASE_SCHEMA value.',
    };
  }

  if (!cfg.configured) {
    return {
      configured: false,
      connected: false,
      schema: schemaName,
      hostConfigured: Boolean(cfg.host),
      databaseConfigured: Boolean(cfg.database),
      userConfigured: Boolean(cfg.user),
      endpointConfigured: cfg.endpointConfigured,
      authEnforced: isServerAuthEnforced(),
      hasData: false,
      lastUpdatedAt: null,
      lastUpdatedBy: null,
      missing: cfg.missing,
    };
  }

  try {
    const pool = getPool();
    await ensureSchema(pool);
    const meta = await pool.query<{ updated_at: string; updated_by: string | null }>(
      `SELECT updated_at, updated_by
       FROM ${tableRef(schemaName, 'sync_audit_log')}
       WHERE workspace_key = $1
       ORDER BY updated_at DESC
       LIMIT 1`,
      [WORKSPACE_KEY]
    );
    const latest = meta.rows[0] ?? null;

    return {
      configured: true,
      connected: true,
      schema: schemaName,
      hostConfigured: true,
      databaseConfigured: true,
      userConfigured: true,
      endpointConfigured: cfg.endpointConfigured || Boolean(cfg.staticPassword),
      authEnforced: isServerAuthEnforced(),
      hasData: Boolean(latest),
      lastUpdatedAt: latest?.updated_at ? new Date(latest.updated_at).toISOString() : null,
      lastUpdatedBy: latest?.updated_by ?? null,
      missing: [],
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      schema: schemaName,
      hostConfigured: true,
      databaseConfigured: true,
      userConfigured: true,
      endpointConfigured: cfg.endpointConfigured || Boolean(cfg.staticPassword),
      authEnforced: isServerAuthEnforced(),
      hasData: false,
      lastUpdatedAt: null,
      lastUpdatedBy: null,
      missing: [],
      error:
        err instanceof LakebaseError
          ? err.message
          : 'Unable to connect to Lakebase Postgres.',
    };
  }
}

export async function loadSharedDataset(): Promise<SharedLakebaseDataset> {
  const pool = getPool();
  const schemaName = await ensureSchema(pool);

  const [pnlRes, settingsRes, pllRes, auditRes] = await Promise.all([
    pool.query<{
      id: string;
      date_key: string;
      date_label: string;
      entity: string;
      company: string | null;
      desk: string | null;
      strategy: string | null;
      physical_paper: string | null;
      pnl_today: number;
      unit: string;
      status: string;
      remarks: string;
    }>(
      `SELECT id, date_key, date_label, entity, company, desk, strategy,
              physical_paper, pnl_today, unit, status, remarks
       FROM ${tableRef(schemaName, 'pnl_records')}
       WHERE workspace_key = $1
       ORDER BY date_key ASC, id ASC`,
      [WORKSPACE_KEY]
    ),
    pool.query<{
      setting_key: string;
      payload: unknown;
      updated_at: string;
      updated_by: string | null;
    }>(
      `SELECT setting_key, payload, updated_at, updated_by
       FROM ${tableRef(schemaName, 'app_settings')}
       WHERE workspace_key = $1`,
      [WORKSPACE_KEY]
    ),
    pool.query<{ id: string; payload: PllStrategyRecord }>(
      `SELECT id, payload
       FROM ${tableRef(schemaName, 'pll_records')}
       WHERE workspace_key = $1
       ORDER BY id ASC`,
      [WORKSPACE_KEY]
    ),
    pool.query<{ updated_at: string; updated_by: string | null }>(
      `SELECT updated_at, updated_by
       FROM ${tableRef(schemaName, 'sync_audit_log')}
       WHERE workspace_key = $1
       ORDER BY updated_at DESC
       LIMIT 1`,
      [WORKSPACE_KEY]
    ),
  ]);

  const settingsMap = new Map<string, unknown>();
  for (const row of settingsRes.rows) {
    settingsMap.set(row.setting_key, row.payload);
  }

  const latestAudit = auditRes.rows[0] ?? null;
  const hasData =
    pnlRes.rows.length > 0 ||
    pllRes.rows.length > 0 ||
    settingsMap.size > 0 ||
    Boolean(latestAudit);

  const response: SharedLakebaseDataset = {
    hasData,
    schema: schemaName,
    syncedAt: new Date().toISOString(),
    lastUpdatedAt: latestAudit?.updated_at
      ? new Date(latestAudit.updated_at).toISOString()
      : null,
    lastUpdatedBy: latestAudit?.updated_by ?? null,
  };

  if (pnlRes.rows.length > 0 || settingsMap.has('pnl_meta')) {
    const meta = (settingsMap.get('pnl_meta') ?? {}) as {
      isSampleData?: boolean;
      fileName?: string | null;
    };
    response.pnl = {
      records: pnlRes.rows.map((r) => ({
        id: r.id,
        dateKey: r.date_key,
        dateLabel: r.date_label,
        entity: r.entity,
        company: r.company || undefined,
        desk: r.desk || undefined,
        strategy: r.strategy || undefined,
        physicalPaper: r.physical_paper || undefined,
        pnlToday: Number(r.pnl_today),
        unit:
          r.unit === 'MYR' || r.unit === 'CAD' || r.unit === 'USD'
            ? r.unit
            : 'USD',
        status: (r.status === 'Unrealized' ? 'Unrealized' : 'Realized') as PnlStatusType,
        remarks: r.remarks || '',
      })),
      isSampleData: Boolean(meta.isSampleData),
      fileName: typeof meta.fileName === 'string' ? meta.fileName : null,
    };
  }

  const spotSetting = settingsMap.get('spot_prices') as
    | { columns?: SpotPriceColumn[]; rows?: SpotPriceRow[] }
    | undefined;
  const histFxSetting = settingsMap.get('historical_fx') as
    | { rows?: HistoricalFxRow[] }
    | undefined;
  const fxRatesSetting = settingsMap.get('fx_rates') as
    | { rates?: FxRates }
    | undefined;

  if (spotSetting || histFxSetting || fxRatesSetting) {
    response.market = {
      priceColumns: Array.isArray(spotSetting?.columns) ? spotSetting.columns : [],
      priceRows: Array.isArray(spotSetting?.rows) ? spotSetting.rows : [],
      historicalFxRows: Array.isArray(histFxSetting?.rows)
        ? histFxSetting.rows
        : [],
      fxRates: fxRatesSetting?.rates ?? { USD: 1, MYR: 4.45, CAD: 1.4 },
    };
  }

  const limitsSetting = settingsMap.get('risk_limits') as
    | SharedLakebaseDataset['limits']
    | undefined;
  if (limitsSetting && typeof limitsSetting === 'object') {
    response.limits = limitsSetting;
  }

  const remarksSetting = settingsMap.get('custom_remarks') as
    | { remarks?: Record<string, string> }
    | undefined;
  if (remarksSetting && typeof remarksSetting.remarks === 'object') {
    response.remarks = { customRemarks: remarksSetting.remarks ?? {} };
  }

  if (pllRes.rows.length > 0 || settingsMap.has('pll_meta')) {
    const pllMeta = (settingsMap.get('pll_meta') ?? {}) as {
      isSamplePll?: boolean;
      fileName?: string | null;
    };
    response.pll = {
      records: pllRes.rows.map((r) => r.payload),
      isSamplePll: Boolean(pllMeta.isSamplePll),
      fileName: typeof pllMeta.fileName === 'string' ? pllMeta.fileName : null,
    };
  }

  return response;
}

async function upsertSetting(
  client: PoolClient,
  schemaName: string,
  settingKey: string,
  payload: unknown,
  updatedBy: string
): Promise<void> {
  await client.query(
    `INSERT INTO ${tableRef(schemaName, 'app_settings')}
       (workspace_key, setting_key, payload, updated_by, updated_at)
     VALUES ($1, $2, $3::jsonb, $4, NOW())
     ON CONFLICT (workspace_key, setting_key)
     DO UPDATE SET
       payload = EXCLUDED.payload,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()`,
    [WORKSPACE_KEY, settingKey, JSON.stringify(payload), updatedBy]
  );
}

async function writeAudit(
  client: PoolClient,
  schemaName: string,
  section: string,
  rowCount: number,
  updatedBy: string
): Promise<string> {
  const res = await client.query<{ updated_at: string }>(
    `INSERT INTO ${tableRef(schemaName, 'sync_audit_log')}
       (workspace_key, section, row_count, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     RETURNING updated_at`,
    [WORKSPACE_KEY, section, rowCount, updatedBy]
  );
  return res.rows[0]?.updated_at
    ? new Date(res.rows[0].updated_at).toISOString()
    : new Date().toISOString();
}

function sanitizeUnit(raw: unknown): CurrencyCode {
  if (raw === 'MYR' || raw === 'CAD') return raw;
  return 'USD';
}

function sanitizeStatus(raw: unknown): PnlStatusType {
  return raw === 'Unrealized' ? 'Unrealized' : 'Realized';
}

async function savePnlInTx(
  client: PoolClient,
  schemaName: string,
  payload: { records?: unknown; isSampleData?: unknown; fileName?: unknown },
  updatedBy: string
): Promise<number> {
  if (!Array.isArray(payload.records)) {
    throw new LakebaseError('Invalid P&L records payload.', 400);
  }
  if (payload.records.length > MAX_PNL_ROWS) {
    throw new LakebaseError(
      `P&L record count exceeds limit (${MAX_PNL_ROWS.toLocaleString()}).`,
      413
    );
  }

  const seenIds = new Set<string>();
  const cleaned: PnlRecord[] = [];
  for (let i = 0; i < payload.records.length; i++) {
    const item = payload.records[i] as Partial<PnlRecord> | null;
    if (!item || typeof item !== 'object') continue;
    const dateKey = String(item.dateKey ?? '').trim();
    const entity = String(item.entity ?? '').trim();
    const pnlNum = Number(item.pnlToday);
    if (!dateKey || !entity || !Number.isFinite(pnlNum)) continue;

    let id = String(item.id ?? `rec-${dateKey}-${i}`).trim() || `rec-${dateKey}-${i}`;
    if (seenIds.has(id)) {
      id = `${id}-${i}`;
    }
    seenIds.add(id);

    cleaned.push({
      id,
      dateKey,
      dateLabel: String(item.dateLabel ?? dateKey).trim(),
      entity,
      company: item.company ? String(item.company).trim() : undefined,
      desk: item.desk ? String(item.desk).trim() : undefined,
      strategy: item.strategy ? String(item.strategy).trim() : undefined,
      physicalPaper: item.physicalPaper ? String(item.physicalPaper).trim() : undefined,
      pnlToday: pnlNum,
      unit: sanitizeUnit(item.unit),
      status: sanitizeStatus(item.status),
      remarks: typeof item.remarks === 'string' ? item.remarks : '',
    });
  }

  await client.query(
    `DELETE FROM ${tableRef(schemaName, 'pnl_records')} WHERE workspace_key = $1`,
    [WORKSPACE_KEY]
  );

  for (let i = 0; i < cleaned.length; i += INSERT_BATCH_SIZE) {
    const batch = cleaned.slice(i, i + INSERT_BATCH_SIZE);
    const values: unknown[] = [];
    const tuples: string[] = [];

    for (const r of batch) {
      const base = values.length;
      tuples.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13}, NOW())`
      );
      values.push(
        WORKSPACE_KEY,
        r.id,
        r.dateKey,
        r.dateLabel,
        r.entity,
        r.company ?? null,
        r.desk ?? null,
        r.strategy ?? null,
        r.physicalPaper ?? null,
        r.pnlToday,
        r.unit ?? 'USD',
        r.status,
        r.remarks
      );
    }

    await client.query(
      `INSERT INTO ${tableRef(schemaName, 'pnl_records')}
         (workspace_key, id, date_key, date_label, entity, company, desk,
          strategy, physical_paper, pnl_today, unit, status, remarks, updated_at)
       VALUES ${tuples.join(', ')}`,
      values
    );
  }

  await upsertSetting(
    client,
    schemaName,
    'pnl_meta',
    {
      isSampleData: Boolean(payload.isSampleData),
      fileName: typeof payload.fileName === 'string' ? payload.fileName : null,
    },
    updatedBy
  );

  return cleaned.length;
}

async function saveMarketInTx(
  client: PoolClient,
  schemaName: string,
  payload: {
    priceColumns?: unknown;
    priceRows?: unknown;
    historicalFxRows?: unknown;
    fxRates?: unknown;
  },
  updatedBy: string
): Promise<number> {
  const columns = Array.isArray(payload.priceColumns) ? payload.priceColumns : [];
  const rows = Array.isArray(payload.priceRows) ? payload.priceRows : [];
  const fxRows = Array.isArray(payload.historicalFxRows) ? payload.historicalFxRows : [];
  const rates =
    payload.fxRates && typeof payload.fxRates === 'object'
      ? payload.fxRates
      : { USD: 1, MYR: 4.45, CAD: 1.4 };

  await upsertSetting(client, schemaName, 'spot_prices', { columns, rows }, updatedBy);
  await upsertSetting(client, schemaName, 'historical_fx', { rows: fxRows }, updatedBy);
  await upsertSetting(client, schemaName, 'fx_rates', { rates }, updatedBy);
  return rows.length + fxRows.length;
}

async function saveLimitsInTx(
  client: PoolClient,
  schemaName: string,
  payload: Record<string, unknown>,
  updatedBy: string
): Promise<number> {
  const sanitized = {
    entityLimits:
      payload.entityLimits && typeof payload.entityLimits === 'object'
        ? payload.entityLimits
        : {},
    entityLimitUnits:
      payload.entityLimitUnits && typeof payload.entityLimitUnits === 'object'
        ? payload.entityLimitUnits
        : {},
    groupLimitMode:
      payload.groupLimitMode === 'custom' || payload.groupLimitMode === 'gerl'
        ? payload.groupLimitMode
        : 'sum',
    customGroupLimit:
      typeof payload.customGroupLimit === 'number' &&
      Number.isFinite(payload.customGroupLimit) &&
      payload.customGroupLimit > 0
        ? payload.customGroupLimit
        : 2_713_520_000,
    customGroupLimitUnit: sanitizeUnit(payload.customGroupLimitUnit),
    gerlMyr:
      typeof payload.gerlMyr === 'number' &&
      Number.isFinite(payload.gerlMyr) &&
      payload.gerlMyr > 0
        ? payload.gerlMyr
        : 1_000_000_000,
  };
  await upsertSetting(client, schemaName, 'risk_limits', sanitized, updatedBy);
  return Object.keys(sanitized.entityLimits as Record<string, unknown>).length;
}

async function saveRemarksInTx(
  client: PoolClient,
  schemaName: string,
  payload: { customRemarks?: unknown },
  updatedBy: string
): Promise<number> {
  const remarks =
    payload.customRemarks && typeof payload.customRemarks === 'object'
      ? (payload.customRemarks as Record<string, string>)
      : {};
  await upsertSetting(client, schemaName, 'custom_remarks', { remarks }, updatedBy);
  return Object.keys(remarks).length;
}

async function savePllInTx(
  client: PoolClient,
  schemaName: string,
  payload: { records?: unknown; isSamplePll?: unknown; fileName?: unknown },
  updatedBy: string
): Promise<number> {
  if (!Array.isArray(payload.records)) {
    throw new LakebaseError('Invalid PLL records payload.', 400);
  }
  if (payload.records.length > MAX_PLL_ROWS) {
    throw new LakebaseError(
      `PLL record count exceeds limit (${MAX_PLL_ROWS.toLocaleString()}).`,
      413
    );
  }

  const seenIds = new Set<string>();
  const cleaned: Array<{ id: string; payload: PllStrategyRecord }> = [];
  for (let i = 0; i < payload.records.length; i++) {
    const rec = payload.records[i] as Partial<PllStrategyRecord> | null;
    if (!rec || typeof rec !== 'object') continue;
    let id = String(rec.id ?? `pll-${i}`).trim() || `pll-${i}`;
    if (seenIds.has(id)) {
      id = `${id}-${i}`;
    }
    seenIds.add(id);
    cleaned.push({ id, payload: rec as PllStrategyRecord });
  }

  await client.query(
    `DELETE FROM ${tableRef(schemaName, 'pll_records')} WHERE workspace_key = $1`,
    [WORKSPACE_KEY]
  );

  for (let i = 0; i < cleaned.length; i += INSERT_BATCH_SIZE) {
    const batch = cleaned.slice(i, i + INSERT_BATCH_SIZE);
    const values: unknown[] = [];
    const tuples: string[] = [];

    for (const r of batch) {
      const base = values.length;
      tuples.push(`($${base + 1}, $${base + 2}, $${base + 3}::jsonb, NOW())`);
      values.push(WORKSPACE_KEY, r.id, JSON.stringify(r.payload));
    }

    await client.query(
      `INSERT INTO ${tableRef(schemaName, 'pll_records')}
         (workspace_key, id, payload, updated_at)
       VALUES ${tuples.join(', ')}`,
      values
    );
  }

  await upsertSetting(
    client,
    schemaName,
    'pll_meta',
    {
      isSamplePll: Boolean(payload.isSamplePll),
      fileName: typeof payload.fileName === 'string' ? payload.fileName : null,
    },
    updatedBy
  );

  return cleaned.length;
}

export async function saveSharedSection(
  section: LakebaseSection,
  data: Record<string, unknown>,
  updatedBy: string
): Promise<{ ok: true; section: LakebaseSection; rowCount: number; updatedAt: string; updatedBy: string }> {
  const pool = getPool();
  const schemaName = await ensureSchema(pool);
  const actor = (updatedBy || 'team').slice(0, 120);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let rowCount = 0;
    if (section === 'pnl') {
      rowCount = await savePnlInTx(client, schemaName, data, actor);
    } else if (section === 'market') {
      rowCount = await saveMarketInTx(client, schemaName, data, actor);
    } else if (section === 'limits') {
      rowCount = await saveLimitsInTx(client, schemaName, data, actor);
    } else if (section === 'remarks') {
      rowCount = await saveRemarksInTx(client, schemaName, data, actor);
    } else if (section === 'pll') {
      rowCount = await savePllInTx(client, schemaName, data, actor);
    } else {
      throw new LakebaseError('Unknown dataset section.', 400);
    }

    const updatedAt = await writeAudit(client, schemaName, section, rowCount, actor);
    await client.query('COMMIT');
    return { ok: true, section, rowCount, updatedAt, updatedBy: actor };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err instanceof LakebaseError) throw err;
    throw new LakebaseError(
      'Failed to save changes to Lakebase Postgres.',
      502
    );
  } finally {
    client.release();
  }
}

export async function saveAllSharedSections(
  data: {
    pnl?: Record<string, unknown>;
    market?: Record<string, unknown>;
    limits?: Record<string, unknown>;
    remarks?: Record<string, unknown>;
    pll?: Record<string, unknown>;
  },
  updatedBy: string
): Promise<{ ok: true; updatedAt: string; updatedBy: string; rowCount: number }> {
  const pool = getPool();
  const schemaName = await ensureSchema(pool);
  const actor = (updatedBy || 'team').slice(0, 120);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let totalRows = 0;
    if (data.pnl) totalRows += await savePnlInTx(client, schemaName, data.pnl, actor);
    if (data.market) totalRows += await saveMarketInTx(client, schemaName, data.market, actor);
    if (data.limits) totalRows += await saveLimitsInTx(client, schemaName, data.limits, actor);
    if (data.remarks) totalRows += await saveRemarksInTx(client, schemaName, data.remarks, actor);
    if (data.pll) totalRows += await savePllInTx(client, schemaName, data.pll, actor);

    const updatedAt = await writeAudit(client, schemaName, 'all', totalRows, actor);
    await client.query('COMMIT');
    return { ok: true, updatedAt, updatedBy: actor, rowCount: totalRows };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err instanceof LakebaseError) throw err;
    throw new LakebaseError(
      'Failed to save workspace snapshot to Lakebase Postgres.',
      502
    );
  } finally {
    client.release();
  }
}
