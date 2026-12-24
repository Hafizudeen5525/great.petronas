import {
  AccountInfo,
  BrowserCacheLocation,
  Configuration,
  EventType,
  LogLevel,
  PublicClientApplication,
  RedirectRequest,
} from '@azure/msal-browser';

const GUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_SCOPES = ['openid', 'profile', 'email'];

function sanitizeRedirectUri(raw: string | undefined): string {
  const fallback =
    typeof window !== 'undefined' ? `${window.location.origin}/` : '';
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;

  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (isHttps || isLocalHttp) {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function parseScopes(raw: string | undefined): string[] {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_SCOPES;
  const parts = trimmed
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : DEFAULT_SCOPES;
}

const rawEnabled = (import.meta.env.VITE_ENTRA_AUTH_ENABLED ?? 'true')
  .trim()
  .toLowerCase();
const authEnabledFlag = rawEnabled !== 'false' && rawEnabled !== '0';

const clientId = (import.meta.env.VITE_ENTRA_CLIENT_ID ?? '').trim();
const tenantId = (import.meta.env.VITE_ENTRA_TENANT_ID ?? '').trim();

const hasAnyEntraEnv = clientId.length > 0 || tenantId.length > 0;

export const entraConfigError: string | null = (() => {
  if (!authEnabledFlag || !hasAnyEntraEnv) return null;
  if (!GUID_PATTERN.test(clientId)) {
    return 'SSO configuration error: VITE_ENTRA_CLIENT_ID is missing or invalid.';
  }
  if (!GUID_PATTERN.test(tenantId)) {
    return 'SSO configuration error: VITE_ENTRA_TENANT_ID is missing or invalid.';
  }
  return null;
})();

export const isEntraConfigured: boolean =
  authEnabledFlag && hasAnyEntraEnv && entraConfigError === null;

export const loginScopes: string[] = parseScopes(
  import.meta.env.VITE_ENTRA_SCOPES
);

export const loginRequest: RedirectRequest = {
  scopes: loginScopes,
};

function buildMsalConfig(): Configuration {
  const redirectUri = sanitizeRedirectUri(
    import.meta.env.VITE_ENTRA_REDIRECT_URI
  );
  const postLogoutRedirectUri = sanitizeRedirectUri(
    import.meta.env.VITE_ENTRA_POST_LOGOUT_REDIRECT_URI || redirectUri
  );

  return {
    auth: {
      clientId,
      // Single-tenant authority only (My organization only)
      authority: `https://login.microsoftonline.com/${tenantId}`,
      redirectUri,
      postLogoutRedirectUri,
    },
    cache: {
      // SessionStorage clears tokens when the browser tab closes (never localStorage)
      cacheLocation: BrowserCacheLocation.SessionStorage,
    },
    system: {
      loggerOptions: {
        logLevel: LogLevel.Error,
        piiLoggingEnabled: false,
        loggerCallback: () => {
          // Do not emit tokens, claims, or account PII to the browser console
        },
      },
    },
  };
}

let msalInstance: PublicClientApplication | null = null;
let initPromise: Promise<PublicClientApplication | null> | null = null;

export function getMsalInstance(): PublicClientApplication | null {
  return msalInstance;
}

export async function initializeMsal(): Promise<PublicClientApplication | null> {
  if (!isEntraConfigured) return null;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const instance = new PublicClientApplication(buildMsalConfig());
    await instance.initialize();

    const redirectResponse = await instance.handleRedirectPromise();
    if (redirectResponse?.account) {
      instance.setActiveAccount(redirectResponse.account);
    } else if (!instance.getActiveAccount()) {
      const existing = instance.getAllAccounts();
      if (existing.length > 0) {
        instance.setActiveAccount(existing[0]);
      }
    }

    instance.addEventCallback((event) => {
      if (
        event.eventType === EventType.LOGIN_SUCCESS &&
        event.payload &&
        'account' in event.payload &&
        event.payload.account
      ) {
        instance.setActiveAccount(event.payload.account as AccountInfo);
      }
    });

    msalInstance = instance;
    return instance;
  })();

  return initPromise;
}

/**
 * Acquires a short-lived Bearer access token for a future protected backend API.
 * Never persists tokens manually; relies on MSAL's sessionStorage cache and PKCE.
 */
export async function acquireApiAccessToken(
  scopes: string[] = loginScopes
): Promise<string | null> {
  const instance = await initializeMsal();
  if (!instance) return null;

  const account =
    instance.getActiveAccount() ?? instance.getAllAccounts()[0] ?? null;
  if (!account) return null;

  try {
    const result = await instance.acquireTokenSilent({
      scopes,
      account,
    });
    return result.accessToken || null;
  } catch {
    await instance.acquireTokenRedirect({
      scopes,
      account,
    });
    return null;
  }
}

/**
 * Acquires the active user's short-lived Entra ID token (aud === clientId)
 * for verifying sign-in on our server-side /api/* routes.
 */
export async function acquireIdToken(): Promise<string | null> {
  if (!isEntraConfigured) return null;
  const instance = await initializeMsal();
  if (!instance) return null;

  const account =
    instance.getActiveAccount() ?? instance.getAllAccounts()[0] ?? null;
  if (!account) return null;

  try {
    const result = await instance.acquireTokenSilent({
      scopes: loginScopes,
      account,
    });
    return result.idToken || null;
  } catch {
    return null;
  }
}

