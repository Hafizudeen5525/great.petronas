import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  X,
  Send,
  ShieldCheck,
  AlertCircle,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { CurrencyCode } from '../types/pnl';
import {
  AiMessage,
  AiStatus,
  fetchAiStatus,
  sendAiChatMessage,
} from '../utils/aiApi';

interface AiAssistantDrawerProps {
  currency: CurrencyCode;
  selectedEntity: string | null;
}

const STARTER_PROMPTS = [
  'Summarize the latest P&L movement and top drivers.',
  'Which authorized entities are closest to their MDD limit?',
  'Explain current drawdown compared with observed MDD.',
];

export const AiAssistantDrawer: React.FC<AiAssistantDrawerProps> = ({
  currency,
  selectedEntity,
}) => {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remainingToday, setRemainingToday] = useState<number | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const s = await fetchAiStatus();
      setStatus(s);
      setRemainingToday(s.userQuota.remainingToday);
    } catch {
      setStatus(null);
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void refreshStatus();
      setTimeout(() => inputRef.current?.focus(), 180);
    }
  }, [open, refreshStatus]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, error]);

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? draft).trim();
    if (!text || sending) return;

    const historyToSend = messages.slice(-6);
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    if (!overrideText) setDraft('');
    setError(null);
    setSending(true);

    try {
      const reply = await sendAiChatMessage({
        message: text,
        history: historyToSend,
        currency,
        selectedEntity,
      });
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: reply.reply },
      ]);
      setRemainingToday(reply.remainingRequestsToday);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the AI Assistant right now.'
      );
    } finally {
      setSending(false);
    }
  };

  const scopeLabel = selectedEntity
    ? selectedEntity
    : status?.authorizedScope === 'ALL'
      ? 'All Authorized Entities'
      : status?.authorizedScope && status.authorizedScope.length > 0
        ? status.authorizedScope.join(', ')
        : 'Restricted Scope';

  return (
    <>
      {/* Non-intrusive floating launcher button (positioned above mobile bottom nav) */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open AI Risk Assistant"
        className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-40 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white shadow-lg border border-slate-700/80 transition-all cursor-pointer min-h-[42px]"
      >
        <Sparkles className="w-4 h-4 text-[#2EC4B6]" />
        <span className="text-xs font-semibold hidden sm:inline">AI Assistant</span>
      </button>

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.button
              type="button"
              aria-label="Close AI Assistant backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] cursor-pointer"
            />

            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
              role="dialog"
              aria-label="GREAT AI Risk Assistant"
            >
              {/* Header */}
              <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-900 text-white">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#00A19C]/20 text-[#2EC4B6] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold truncate">AI Risk Assistant</h2>
                    <p className="text-[11px] text-slate-300 truncate">
                      Read-only · {scopeLabel} · {currency}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setMessages([]);
                        setError(null);
                      }}
                      title="Clear conversation"
                      aria-label="Clear conversation"
                      className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close AI Assistant"
                    className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Governance & Quota Strip */}
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between gap-2 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-medium truncate">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#00A19C] shrink-0" />
                  Approved Databricks AI · Governed
                </span>
                {remainingToday !== null && status && (
                  <span className="tabular-nums whitespace-nowrap shrink-0 text-slate-500">
                    {remainingToday}/{status.dailyRequestLimit} left today
                  </span>
                )}
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
                {!statusLoading && status && !status.configured && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          Waiting for Databricks AI endpoint configuration
                        </p>
                        <p className="mt-1 text-[11px] text-amber-800">
                          Set these server environment variables in Databricks Apps:
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-amber-900 break-words">
                          {status.missing.join(' · ')}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {messages.length === 0 && (
                  <div className="space-y-3 pt-2">
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Ask read-only questions about your authorized P&amp;L trends,
                      drawdowns, and risk limit utilization. No database commands or
                      unauthorized portfolios are accessible.
                    </p>
                    <div className="space-y-2">
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          disabled={sending || (status !== null && !status.configured)}
                          onClick={() => void handleSend(prompt)}
                          className="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-[#00A19C] hover:bg-[#E6F6F5]/40 text-xs font-medium text-slate-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((msg, idx) => (
                  <div
                    key={`${msg.role}-${idx}`}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                        msg.role === 'user'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-800 border border-slate-200/70'
                      }`}
                    >
                      {msg.content}
                    </div>
                  </div>
                ))}

                {sending && (
                  <div className="flex justify-start">
                    <div className="inline-flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs text-slate-600 bg-slate-100 border border-slate-200/70">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00A19C]" />
                      Analyzing authorized metrics...
                    </div>
                  </div>
                )}

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-800">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}
                <div ref={endRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSend();
                }}
                className="p-3 border-t border-slate-200 bg-white pb-safe"
              >
                <div className="flex items-end gap-2">
                  <textarea
                    ref={inputRef}
                    rows={1}
                    maxLength={1500}
                    value={draft}
                    disabled={sending || (status !== null && !status.configured)}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder={
                      status && !status.configured
                        ? 'Configure DATABRICKS_AI_ENDPOINT to enable...'
                        : 'Ask about P&L, drawdown, or limits...'
                    }
                    className="flex-1 resize-none rounded-xl border border-slate-300 focus:border-[#00A19C] focus:ring-2 focus:ring-[#00A19C]/20 outline-none px-3 py-2 text-xs text-slate-800 max-h-28 disabled:bg-slate-50"
                  />
                  <button
                    type="submit"
                    disabled={
                      sending ||
                      !draft.trim() ||
                      (status !== null && !status.configured)
                    }
                    aria-label="Send message"
                    className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#00A19C] hover:bg-[#008C87] text-white disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
