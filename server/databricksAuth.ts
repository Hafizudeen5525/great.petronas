const ALLOWED_DATABRICKS_SUFFIXES = [
  '.cloud.databricks.com',
  '.azuredatabricks.net',
  '.gcp.databricks.com',
  '.databricks.com',
];

export class DatabricksAuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'DatabricksAuthError';
    this.statusCode = statusCode;
  }
}

export function sanitizeDatabricksHost(rawHost: string | undefined): string | null {
  const trimmed = (rawHost || '').trim();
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

export function getServicePrincipalConfig(): {
  host: string | null;
  clientId: string;
  clientSecret: string;
  configured: boolean;
  missing: string[];
} {
  const host = sanitizeDatabricksHost(process.env.DATABRICKS_HOST);
  const clientId = (process.env.DATABRICKS_CLIENT_ID || '').trim();
  const clientSecret = (process.env.DATABRICKS_CLIENT_SECRET || '').trim();

  const missing: string[] = [];
  if (!host) missing.push('DATABRICKS_HOST');
  if (!clientId || !clientSecret) {
    missing.push('DATABRICKS_CLIENT_ID / DATABRICKS_CLIENT_SECRET');
  }

  return {
    host,
    clientId,
    clientSecret,
    configured: missing.length === 0,
    missing,
  };
}

let cachedWorkspaceToken: { token: string; expiresAt: number } | null = null;
let inFlightTokenPromise: Promise<string> | null = null;

/**
 * Obtains and caches a short-lived M2M OAuth token using the Databricks App's
 * auto-injected service principal credentials. Never logs or returns secrets.
 */
export async function getDatabricksServicePrincipalToken(): Promise<{
  host: string;
  accessToken: string;
}> {
  const cfg = getServicePrincipalConfig();
  if (!cfg.configured || !cfg.host) {
    throw new DatabricksAuthError(
      `Databricks App service principal credentials are missing: ${cfg.missing.join(', ')}.`,
      503
    );
  }

  if (cachedWorkspaceToken && cachedWorkspaceToken.expiresAt > Date.now() + 60_000) {
    return { host: cfg.host, accessToken: cachedWorkspaceToken.token };
  }

  if (inFlightTokenPromise) {
    const accessToken = await inFlightTokenPromise;
    return { host: cfg.host, accessToken };
  }

  inFlightTokenPromise = (async () => {
    try {
      const basic = Buffer.from(
        `${cfg.clientId}:${cfg.clientSecret}`,
        'utf8'
      ).toString('base64');

      const resp = await fetch(`https://${cfg.host}/oidc/v1/token`, {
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
        throw new DatabricksAuthError(
          'Failed to obtain a Databricks App service principal OAuth token.',
          502
        );
      }

      const data = (await resp.json()) as {
        access_token?: string;
        expires_in?: number;
      };
      if (!data.access_token) {
        throw new DatabricksAuthError(
          'Databricks OAuth response did not include an access token.',
          502
        );
      }

      const ttlMs =
        (typeof data.expires_in === 'number' ? data.expires_in : 3600) * 1000;
      cachedWorkspaceToken = {
        token: data.access_token,
        expiresAt: Date.now() + ttlMs,
      };
      return data.access_token;
    } finally {
      inFlightTokenPromise = null;
    }
  })();

  const accessToken = await inFlightTokenPromise;
  return { host: cfg.host, accessToken };
}
