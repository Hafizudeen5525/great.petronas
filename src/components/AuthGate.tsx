import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  MsalProvider,
  useIsAuthenticated,
  useMsal,
} from '@azure/msal-react';
import { InteractionStatus, PublicClientApplication } from '@azure/msal-browser';
import { LogIn, ShieldCheck, AlertCircle, Loader2 } from 'lucide-react';
import { GreatLogo } from './GreatLogo';
import {
  entraConfigError,
  initializeMsal,
  isEntraConfigured,
  loginRequest,
} from '../auth/msalConfig';

export interface EntraAuthContextValue {
  ssoEnabled: boolean;
  isAuthenticated: boolean;
  userName: string | null;
  userEmail: string | null;
  signOut: () => Promise<void>;
}

const DEFAULT_AUTH_CONTEXT: EntraAuthContextValue = {
  ssoEnabled: false,
  isAuthenticated: false,
  userName: null,
  userEmail: null,
  signOut: async () => {},
};

const EntraAuthContext = createContext<EntraAuthContextValue>(DEFAULT_AUTH_CONTEXT);

export function useEntraAuth(): EntraAuthContextValue {
  return useContext(EntraAuthContext);
}

const SignInScreen: React.FC<{
  onSignIn: () => Promise<void>;
  isBusy: boolean;
  errorMessage: string | null;
}> = ({ onSignIn, isBusy, errorMessage }) => (
  <div className="min-h-screen bg-slate-900 flex items-center justify-center p-6">
    <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
      <div className="bg-slate-950 px-8 py-7 border-b border-slate-800 flex items-center gap-3">
        <GreatLogo className="w-10 h-10 shrink-0" />
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight leading-tight">
            GREAT
          </h1>
          <p className="text-xs text-[#2EC4B6] font-medium">
            PETRONAS Trading P&amp;L &amp; Risk
          </p>
        </div>
      </div>

      <div className="p-8 space-y-5">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Sign in with your organization account
          </h2>
          <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
            Access requires single sign-on via Microsoft Entra ID using your
            authorized PETRONAS account.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{errorMessage}</span>
          </div>
        )}

        <button
          type="button"
          onClick={onSignIn}
          disabled={isBusy}
          className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl bg-[#00A19C] hover:bg-[#007A76] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors shadow-sm cursor-pointer"
        >
          {isBusy ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Redirecting to Microsoft...
            </>
          ) : (
            <>
              <LogIn className="w-4 h-4" />
              Sign in with Microsoft
            </>
          )}
        </button>

        <div className="pt-3 border-t border-slate-100 flex items-center gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="w-3.5 h-3.5 text-[#007A76] shrink-0" />
          <span>Protected by OIDC Authorization Code Flow with PKCE</span>
        </div>
      </div>
    </div>
  </div>
);

const MsalSessionGuard: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { instance, accounts, inProgress } = useMsal();
  const isAuthenticated = useIsAuthenticated();
  const [authError, setAuthError] = useState<string | null>(null);
  const [isRedirecting, setIsRedirecting] = useState(false);

  const activeAccount = instance.getActiveAccount() ?? accounts[0] ?? null;

  useEffect(() => {
    if (!instance.getActiveAccount() && accounts.length > 0) {
      instance.setActiveAccount(accounts[0]);
    }
  }, [instance, accounts]);

  const contextValue = useMemo<EntraAuthContextValue>(
    () => ({
      ssoEnabled: true,
      isAuthenticated,
      userName: activeAccount?.name ?? null,
      userEmail: activeAccount?.username ?? null,
      signOut: async () => {
        try {
          await instance.logoutRedirect({
            account: activeAccount ?? undefined,
          });
        } catch {
          setAuthError('Unable to complete sign-out. Please close this tab.');
        }
      },
    }),
    [instance, isAuthenticated, activeAccount]
  );

  const handleSignIn = async () => {
    setAuthError(null);
    setIsRedirecting(true);
    try {
      await instance.loginRedirect(loginRequest);
    } catch {
      setIsRedirecting(false);
      setAuthError(
        'Microsoft sign-in could not be started. Verify your account access and try again.'
      );
    }
  };

  if (inProgress !== InteractionStatus.None && !isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center gap-3 text-slate-200">
        <Loader2 className="w-6 h-6 animate-spin text-[#2EC4B6]" />
        <p className="text-xs font-medium">Completing Microsoft sign-in...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <SignInScreen
        onSignIn={handleSignIn}
        isBusy={isRedirecting || inProgress !== InteractionStatus.None}
        errorMessage={authError}
      />
    );
  }

  return (
    <EntraAuthContext.Provider value={contextValue}>
      {children}
    </EntraAuthContext.Provider>
  );
};

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [pca, setPca] = useState<PublicClientApplication | null>(null);
  const [ready, setReady] = useState<boolean>(!isEntraConfigured);
  const [initError, setInitError] = useState<string | null>(entraConfigError);

  useEffect(() => {
    if (!isEntraConfigured) return;

    let cancelled = false;
    initializeMsal()
      .then((instance) => {
        if (cancelled) return;
        setPca(instance);
        setReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setInitError(
          'Unable to initialize Microsoft Entra ID authentication. Check your environment configuration.'
        );
        setReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Unconfigured preview mode (e.g., before Vercel / .env.local values are supplied)
  if (!isEntraConfigured && !entraConfigError) {
    return (
      <EntraAuthContext.Provider value={DEFAULT_AUTH_CONTEXT}>
        {children}
      </EntraAuthContext.Provider>
    );
  }

  if (initError) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-red-200 p-6 shadow-xl space-y-3">
          <div className="flex items-center gap-2 text-red-700 font-bold text-sm">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>Authentication Configuration Error</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">{initError}</p>
        </div>
      </div>
    );
  }

  if (!ready || !pca) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center gap-3 text-slate-200">
        <Loader2 className="w-6 h-6 animate-spin text-[#2EC4B6]" />
        <p className="text-xs font-medium">Initializing secure sign-in...</p>
      </div>
    );
  }

  return (
    <MsalProvider instance={pca}>
      <MsalSessionGuard>{children}</MsalSessionGuard>
    </MsalProvider>
  );
};
