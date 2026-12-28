import crypto from 'node:crypto';

interface JwkKey {
  kid?: string;
  kty?: string;
  use?: string;
  n?: string;
  e?: string;
  x5c?: string[];
}

interface JwksCacheEntry {
  keys: JwkKey[];
  expiresAt: number;
}

export interface VerifiedCaller {
  oid?: string;
  sub?: string;
  preferredUsername?: string;
  name?: string;
}

export interface AuthCheckResult {
  allowed: boolean;
  authEnforced: boolean;
  statusCode: number;
  error?: string;
  caller?: VerifiedCaller;
}

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JWKS_TTL_MS = 60 * 60 * 1000;
const jwksCache = new Map<string, JwksCacheEntry>();

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function getAuthConfig(): {
  tenantId: string;
  clientId: string;
  requireAuth: boolean;
  configured: boolean;
} {
  const tenantId = (
    process.env.ENTRA_TENANT_ID ||
    process.env.VITE_ENTRA_TENANT_ID ||
    ''
  ).trim();
  const clientId = (
    process.env.ENTRA_CLIENT_ID ||
    process.env.VITE_ENTRA_CLIENT_ID ||
    ''
  ).trim();
  const rawRequire = (process.env.ENTRA_REQUIRE_AUTH || '').trim().toLowerCase();
  const explicitRequire = rawRequire === 'true' || rawRequire === '1';
  const configured = GUID_RE.test(tenantId) && GUID_RE.test(clientId);

  return {
    tenantId,
    clientId,
    requireAuth: explicitRequire || configured,
    configured,
  };
}

export function isServerAuthEnforced(): boolean {
  return getAuthConfig().requireAuth;
}

async function fetchTenantJwks(tenantId: string, forceRefresh = false): Promise<JwkKey[]> {
  const cached = jwksCache.get(tenantId);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.keys;
  }

  const jwksUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/discovery/v2.0/keys`;
  const resp = await fetch(jwksUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) {
    throw new Error('Unable to fetch identity signing keys.');
  }

  const data = (await resp.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(tenantId, { keys, expiresAt: Date.now() + JWKS_TTL_MS });
  return keys;
}

function jwkToPublicKey(jwk: JwkKey): crypto.KeyObject | null {
  try {
    if (jwk.kty === 'RSA' && jwk.n && jwk.e) {
      return crypto.createPublicKey({
        key: { kty: 'RSA', n: jwk.n, e: jwk.e },
        format: 'jwk',
      });
    }
    if (Array.isArray(jwk.x5c) && jwk.x5c[0]) {
      const certPem = `-----BEGIN CERTIFICATE-----\n${jwk.x5c[0]}\n-----END CERTIFICATE-----`;
      return crypto.createPublicKey(certPem);
    }
    return null;
  } catch {
    return null;
  }
}

export async function verifyIncomingAuth(
  authorizationHeader: string | string[] | undefined
): Promise<AuthCheckResult> {
  const cfg = getAuthConfig();

  if (!cfg.requireAuth) {
    return { allowed: true, authEnforced: false, statusCode: 200 };
  }

  if (!cfg.configured) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 503,
      error:
        'Server authentication is required, but ENTRA_TENANT_ID and ENTRA_CLIENT_ID are not configured.',
    };
  }

  const headerVal = Array.isArray(authorizationHeader)
    ? authorizationHeader[0]
    : authorizationHeader;
  if (!headerVal || !headerVal.startsWith('Bearer ')) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 401,
      error: 'Please sign in with Microsoft Entra ID to access the shared team database.',
    };
  }

  const token = headerVal.slice('Bearer '.length).trim();
  const segments = token.split('.');
  if (segments.length !== 3) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 401,
      error: 'Invalid authentication token format.',
    };
  }

  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string | string[];
    tid?: string;
    exp?: number;
    nbf?: number;
    oid?: string;
    sub?: string;
    preferred_username?: string;
    name?: string;
  };

  try {
    header = JSON.parse(base64UrlToBuffer(segments[0]).toString('utf8'));
    payload = JSON.parse(base64UrlToBuffer(segments[1]).toString('utf8'));
  } catch {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 401,
      error: 'Invalid authentication token payload.',
    };
  }

  if (header.alg !== 'RS256' || !header.kid) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 401,
      error: 'Unsupported authentication token algorithm.',
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const skewSec = 60;
  if (typeof payload.exp !== 'number' || payload.exp + skewSec < nowSec) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 401,
      error: 'Your session has expired. Please sign in again.',
    };
  }
  if (typeof payload.nbf === 'number' && payload.nbf - skewSec > nowSec) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 401,
      error: 'Authentication token is not active yet.',
    };
  }

  const allowedIssuers = new Set([
    `https://login.microsoftonline.com/${cfg.tenantId}/v2.0`,
    `https://sts.windows.net/${cfg.tenantId}/`,
  ]);
  if (!payload.iss || !allowedIssuers.has(payload.iss)) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 403,
      error: 'Authentication token does not belong to the authorized tenant.',
    };
  }

  if (payload.tid && payload.tid.toLowerCase() !== cfg.tenantId.toLowerCase()) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 403,
      error: 'Tenant mismatch.',
    };
  }

  const allowedAudiences = new Set([cfg.clientId, `api://${cfg.clientId}`]);
  const audList = Array.isArray(payload.aud)
    ? payload.aud
    : payload.aud
      ? [payload.aud]
      : [];
  const audienceMatch = audList.some((a) => allowedAudiences.has(a));
  if (!audienceMatch) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 403,
      error: 'Authentication token audience does not match this application.',
    };
  }

  let keys: JwkKey[];
  try {
    keys = await fetchTenantJwks(cfg.tenantId);
  } catch {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 503,
      error: 'Unable to validate sign-in right now. Please try again.',
    };
  }

  let matchedKey = keys.find((k) => k.kid === header.kid);
  if (!matchedKey) {
    try {
      keys = await fetchTenantJwks(cfg.tenantId, true);
      matchedKey = keys.find((k) => k.kid === header.kid);
    } catch {
      matchedKey = undefined;
    }
  }

  const publicKey = matchedKey ? jwkToPublicKey(matchedKey) : null;
  if (!publicKey) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 401,
      error: 'Unable to match authentication token signing key.',
    };
  }

  const signingInput = Buffer.from(`${segments[0]}.${segments[1]}`, 'utf8');
  const signature = base64UrlToBuffer(segments[2]);
  const validSig = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);

  if (!validSig) {
    return {
      allowed: false,
      authEnforced: true,
      statusCode: 401,
      error: 'Authentication token signature verification failed.',
    };
  }

  return {
    allowed: true,
    authEnforced: true,
    statusCode: 200,
    caller: {
      oid: payload.oid,
      sub: payload.sub,
      preferredUsername: payload.preferred_username,
      name: payload.name,
    },
  };
}
