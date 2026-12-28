import React from 'react';
import {
  Database,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  CloudUpload,
  ShieldCheck,
} from 'lucide-react';
import type { LakebaseStatus } from '../utils/lakebaseApi';

export type LakebaseSyncState =
  | 'checking'
  | 'unconfigured'
  | 'connected'
  | 'saving'
  | 'error';

interface LakebaseSyncCardProps {
  status: LakebaseStatus | null;
  syncState: LakebaseSyncState;
  lastSavedAt: string | null;
  lastSavedBy: string | null;
  errorMessage: string | null;
  onPullLatest: () => void;
  onPushCurrent: () => void;
  busy: boolean;
}

export const LakebaseSyncCard: React.FC<LakebaseSyncCardProps> = ({
  status,
  syncState,
  lastSavedAt,
  lastSavedBy,
  errorMessage,
  onPullLatest,
  onPushCurrent,
  busy,
}) => {
  const formattedTime = lastSavedAt
    ? new Date(lastSavedAt).toLocaleString(undefined, {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-[#2EC4B6] flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-base font-bold text-slate-900">
                Lakebase Team Database
              </h2>
              {syncState === 'checking' ? (
                <span className="text-[11px] font-semibold text-slate-400">
                  Connecting...
                </span>
              ) : syncState === 'saving' ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#007A76]">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  Saving changes...
                </span>
              ) : syncState === 'connected' ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#007A76]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Connected · Auto-Save On
                </span>
              ) : syncState === 'error' ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Sync Issue
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Local Browser Mode
                </span>
              )}
              {status?.authEnforced && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#00A19C]" />
                  SSO Verified
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Shared team dataset stored in Lakebase Autoscaling Postgres
              {status?.schema ? (
                <>
                  {' '}
                  (schema <code className="font-mono text-slate-700">{status.schema}</code>)
                </>
              ) : null}
              . Saves P&amp;L, Remarks, Spot Prices, FX rates, Risk Limits, and PLL records.
            </p>
            {formattedTime && (
              <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                Last saved {formattedTime}
                {lastSavedBy ? ` by ${lastSavedBy}` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onPullLatest}
            disabled={busy || syncState === 'checking' || !status?.connected}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            Pull Latest
          </button>
          <button
            type="button"
            onClick={onPushCurrent}
            disabled={busy || syncState === 'checking' || !status?.connected}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            Save All to Lakebase
          </button>
        </div>
      </div>

      {!status?.configured && status && status.missing.length > 0 && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
          <p className="font-semibold text-slate-800">
            Waiting for Databricks Apps Lakebase environment variables:
          </p>
          <p className="font-mono text-[11px] text-slate-700 break-words">
            {status.missing.join(' · ')}
          </p>
          <p className="text-[11px] text-slate-500">
            Attach your Lakebase Autoscaling resource to this Databricks App so these are injected automatically.
          </p>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {status?.connected && !status.hasData && !formattedTime && !errorMessage && (
        <div className="p-3 rounded-xl bg-[#E6F6F5]/60 border border-[#00A19C]/30 text-xs text-slate-700">
          Lakebase tables are ready in <code className="font-mono">{status.schema}</code> and currently empty. Click{' '}
          <strong className="font-semibold">Save All to Lakebase</strong> or import an Excel file to seed the shared team dataset.
        </div>
      )}
    </div>
  );
};
