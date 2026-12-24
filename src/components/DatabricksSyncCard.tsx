import React, { useCallback, useEffect, useState } from 'react';
import {
  Database,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import { PnlRecord } from '../types/pnl';
import {
  DatabricksStatus,
  fetchDatabricksStatus,
  syncDatabricksPnl,
} from '../utils/databricksApi';

interface DatabricksSyncCardProps {
  onSynced: (payload: {
    records: PnlRecord[];
    warnings: string[];
    syncedAt: string;
    rowCount: number;
  }) => void;
}

export const DatabricksSyncCard: React.FC<DatabricksSyncCardProps> = ({
  onSynced,
}) => {
  const [status, setStatus] = useState<DatabricksStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<{
    at: string;
    rowCount: number;
    warnings: string[];
  } | null>(null);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const data = await fetchDatabricksStatus();
      setStatus(data);
    } catch {
      setStatus(null);
      setStatusError('Backend API is unavailable in this environment.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSync = async () => {
    setSyncing(true);
    setSyncError(null);
    try {
      const result = await syncDatabricksPnl();
      setLastSync({
        at: result.syncedAt,
        rowCount: result.rowCount,
        warnings: result.warnings,
      });
      onSynced({
        records: result.records,
        warnings: result.warnings,
        syncedAt: result.syncedAt,
        rowCount: result.rowCount,
      });
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'Unable to sync Consolidated P&L from Databricks.'
      );
    } finally {
      setSyncing(false);
    }
  };

  const formattedSyncTime = lastSync
    ? new Date(lastSync.at).toLocaleString(undefined, {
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
          <div className="w-10 h-10 rounded-xl bg-[#E6F6F5] text-[#00A19C] flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-base font-bold text-slate-900">
                Databricks SQL Live Sync
              </h2>
              {statusLoading ? (
                <span className="text-[11px] font-semibold text-slate-400">
                  Checking connection...
                </span>
              ) : status?.configured ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#007A76]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Configured
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Awaiting Server Env Vars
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
              Pulls Consolidated P&amp;L rows securely through the server API using your
              Databricks SQL Warehouse. Spot prices, FX rates, and risk limits remain
              managed in their tabs or via Excel.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSync}
          disabled={syncing || statusLoading || !status?.configured}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[40px] rounded-xl text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#008C87] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Syncing Warehouse...' : 'Sync from Databricks'}
        </button>
      </div>

      {statusError && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-900">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{statusError}</span>
        </div>
      )}

      {!statusLoading && status && !status.configured && status.missing.length > 0 && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
          <p className="font-semibold text-slate-800">
            Server variables needed to enable live sync:
          </p>
          <p className="font-mono text-[11px] text-slate-700 break-words">
            {status.missing.join(' · ')}
          </p>
          <p className="text-[11px] text-slate-500">
            Add these in your hosting environment secrets (never with a{' '}
            <code className="font-mono">VITE_</code> prefix).
          </p>
        </div>
      )}

      {syncError && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{syncError}</span>
        </div>
      )}

      {syncing && (
        <p className="text-[11px] text-slate-500">
          Querying Databricks SQL Statement Execution API. If the warehouse was stopped,
          cold start can take 10–30 seconds.
        </p>
      )}

      {!syncing && !syncError && lastSync && (
        <div className="p-3.5 rounded-xl bg-[#E6F6F5]/60 border border-[#00A19C]/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-800">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#00A19C] shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold tabular-nums">
                Synced {lastSync.rowCount.toLocaleString()} Consolidated rows
              </span>
              {formattedSyncTime && (
                <span className="text-slate-600"> · {formattedSyncTime}</span>
              )}
              {lastSync.warnings.length > 0 && (
                <p className="text-[11px] text-amber-800 mt-0.5">
                  {lastSync.warnings.join(' ')}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
