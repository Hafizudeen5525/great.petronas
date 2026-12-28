import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  X,
  Send,
  ShieldCheck,
  AlertCircle,
  Loader2,
  RotateCcw,
  Paperclip,
  Square,
  Maximize2,
  Minimize2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Copy,
  Check,
  Database,
  Upload,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { CurrencyCode } from '../types/pnl';
import {
  AiMessage,
  AiStatus,
  fetchAiStatus,
  sendAiChatStream,
} from '../utils/aiApi';
import {
  AiAttachment,
  MAX_ATTACHMENTS_PER_MESSAGE,
  parseFileForAiAttachment,
  tryConvertPastedTableToMarkdown,
} from '../utils/aiAttachmentParser';
import { AiMarkdown } from './AiMarkdown';

interface AiAssistantDrawerProps {
  currency: CurrencyCode;
  selectedEntity: string | null;
}

const STARTER_PROMPTS = [
  {
    title: 'Executive P&L & Risk Deep Dive',
    prompt:
      'Give me a detailed analysis of the latest P&L movement, realized vs unrealized split, biggest daily swings, and top risk drivers in a structured table.',
  },
  {
    title: 'MDD Limit & Headroom Review',
    prompt:
      'Compare all authorized entities against their MDD limits—show observed MDD, current drawdown, utilization %, remaining legroom, and which desk deserves attention.',
  },
  {
    title: 'Spot Prices & FX Context',
    prompt:
      'Summarize recent spot commodity prices and FX rate movements alongside our portfolio performance.',
  },
  {
    title: 'Explain Risk Methodology',
    prompt:
      'Explain how Observed MDD differs from VaR and Current Drawdown, and give an example of how commodity trading desks use both together.',
  },
];

function makeMessageId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const AiAssistantDrawer: React.FC<AiAssistantDrawerProps> = ({
  currency,
  selectedEntity,
}) => {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<AiAttachment[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tableNotice, setTableNotice] = useState<string | null>(null);
  const [remainingToday, setRemainingToday] = useState<number | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stickToBottomRef = useRef(true);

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
    if (stickToBottomRef.current) {
      endRef.current?.scrollIntoView({ behavior: sending ? 'auto' : 'smooth' });
    }
  }, [messages, sending, error]);

  // Auto-resize textarea up to comfortable height
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 120;
  };

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      if (attachments.length + list.length > MAX_ATTACHMENTS_PER_MESSAGE) {
        setError(`You can attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.`);
        return;
      }

      setAttaching(true);
      setError(null);
      try {
        const parsed: AiAttachment[] = [];
        for (const f of list) {
          parsed.push(await parseFileForAiAttachment(f));
        }
        setAttachments((prev) => [...prev, ...parsed].slice(0, MAX_ATTACHMENTS_PER_MESSAGE));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to attach file.');
      } finally {
        setAttaching(false);
      }
    },
    [attachments.length]
  );

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          const ext = file.type.split('/')[1] || 'png';
          imageFiles.push(
            new File([file], `pasted-image-${Date.now()}.${ext}`, { type: file.type })
          );
        }
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      await addFiles(imageFiles);
      return;
    }

    // Detect pasted spreadsheet / Excel TSV table and auto-format as clean Markdown table
    const plain = e.clipboardData?.getData('text/plain') ?? '';
    const mdTable = tryConvertPastedTableToMarkdown(plain);
    if (mdTable) {
      e.preventDefault();
      const el = inputRef.current;
      if (el) {
        const start = el.selectionStart ?? draft.length;
        const end = el.selectionEnd ?? draft.length;
        const prefix = start > 0 && draft[start - 1] !== '\n' ? '\n\n' : '';
        const suffix = end < draft.length && draft[end] !== '\n' ? '\n\n' : '\n';
        const next = `${draft.slice(0, start)}${prefix}${mdTable}${suffix}${draft.slice(end)}`;
        setDraft(next);
      } else {
        setDraft((prev) => (prev ? `${prev}\n\n${mdTable}` : mdTable));
      }
      setTableNotice('Pasted table formatted as Markdown.');
      setTimeout(() => setTableNotice(null), 2600);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setMessages((prev) =>
      prev.map((m) => (m.streaming ? { ...m, streaming: false } : m))
    );
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? draft).trim();
    const currentAttachments = overrideText ? [] : attachments;
    if ((!text && currentAttachments.length === 0) || sending) return;

    const maxHistory = status?.maxHistoryMessages ?? 20;
    const historyToSend = messages
      .filter((m) => m.content.trim().length > 0 && !m.streaming)
      .slice(-maxHistory)
      .map((m) => ({ role: m.role, content: m.content }));

    const userMsgId = makeMessageId('usr');
    const assistantMsgId = makeMessageId('ast');

    const attachmentMeta = currentAttachments.map((a) => ({
      name: a.name,
      kind: a.kind,
      metaLabel: a.metaLabel,
      previewUrl: a.kind === 'image' ? a.dataUrl : undefined,
    }));

    stickToBottomRef.current = true;
    setMessages((prev) => [
      ...prev,
      {
        id: userMsgId,
        role: 'user',
        content: text || 'Please analyze the attached file(s).',
        meta: attachmentMeta.length > 0 ? { attachments: attachmentMeta } : undefined,
      },
      {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        streaming: true,
      },
    ]);
    if (!overrideText) {
      setDraft('');
      setAttachments([]);
    }
    setError(null);
    setTableNotice(null);
    setSending(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await sendAiChatStream({
        message: text,
        history: historyToSend,
        attachments: currentAttachments,
        currency,
        selectedEntity,
        signal: controller.signal,
        handlers: {
          onMeta: (meta) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      meta: {
                        dataSource: meta.dataSource,
                        retrievedSections: meta.retrievedSections,
                        recordCount: meta.recordCount,
                      },
                    }
                  : m
              )
            );
          },
          onDelta: (chunk) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, content: m.content + chunk }
                  : m
              )
            );
          },
          onDone: (reply) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: reply.reply,
                      streaming: false,
                      meta: {
                        dataSource: reply.dataSource,
                        retrievedSections: reply.retrievedSections,
                        recordCount: reply.recordCount,
                        incomplete: reply.incomplete,
                      },
                    }
                  : m
              )
            );
            setRemainingToday(reply.remainingRequestsToday);
          },
          onError: (errMsg) => {
            setError(errMsg);
            setMessages((prev) =>
              prev.filter((m) => !(m.id === assistantMsgId && !m.content.trim()))
            );
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, streaming: false } : m
              )
            );
          },
        },
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to reach the AI Assistant right now.';
        setError(msg);
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantMsgId && !m.content.trim()))
        );
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setSending(false);
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const scopeLabel = selectedEntity
    ? selectedEntity
    : status?.authorizedScope === 'ALL'
      ? 'All Authorized Entities'
      : status?.authorizedScope && status.authorizedScope.length > 0
        ? status.authorizedScope.join(', ')
        : 'Restricted Scope';

  const maxPromptChars = status?.maxPromptChars ?? 8000;
  const isUnconfigured = status !== null && !status.configured;

  return (
    <>
      {/* Unobtrusive floating launcher (positioned above mobile bottom nav) */}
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
              onDragOver={(e) => {
                e.preventDefault();
                if (!dragging) setDragging(true);
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                setDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (e.dataTransfer?.files?.length) {
                  void addFiles(e.dataTransfer.files);
                }
              }}
              className={`relative z-10 w-full ${
                expanded ? 'max-w-3xl' : 'max-w-xl'
              } bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col transition-[max-width] duration-200`}
              role="dialog"
              aria-label="GREAT AI Risk Assistant"
            >
              {/* Drag-and-drop overlay */}
              {dragging && (
                <div className="absolute inset-0 z-30 bg-[#E6F6F5]/90 border-2 border-dashed border-[#00A19C] flex flex-col items-center justify-center gap-2 pointer-events-none">
                  <div className="w-12 h-12 rounded-2xl bg-[#00A19C] text-white flex items-center justify-center shadow-md">
                    <Upload className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-bold text-slate-900">
                    Drop images, Excel, CSV, or documents
                  </p>
                  <p className="text-xs text-slate-600">
                    PNG, JPEG, WebP, GIF, XLSX, CSV, TSV, TXT, MD, JSON
                  </p>
                </div>
              )}

              {/* Header */}
              <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-900 text-white">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#00A19C]/20 text-[#2EC4B6] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold truncate">AI Risk Assistant</h2>
                    <p className="text-[11px] text-slate-300 truncate">
                      Read-only Lakebase · {scopeLabel} · {currency}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setExpanded((v) => !v)}
                    title={expanded ? 'Narrow panel' : 'Expand panel'}
                    aria-label={expanded ? 'Narrow panel' : 'Expand panel'}
                    className="hidden md:inline-flex p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {expanded ? (
                      <Minimize2 className="w-4 h-4" />
                    ) : (
                      <Maximize2 className="w-4 h-4" />
                    )}
                  </button>
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        handleStop();
                        setMessages([]);
                        setError(null);
                      }}
                      title="New conversation"
                      aria-label="New conversation"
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
                  Approved Databricks AI · Read-Only · Streaming
                </span>
                {remainingToday !== null && status && (
                  <span className="tabular-nums whitespace-nowrap shrink-0 text-slate-500">
                    {remainingToday}/{status.dailyRequestLimit} left today
                  </span>
                )}
              </div>

              {/* Messages Body */}
              <div
                ref={scrollRef}
                onScroll={handleScroll}
                className="flex-1 overflow-y-auto px-4 py-4 space-y-4 custom-scrollbar"
              >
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
                  <div className="space-y-4 pt-3 max-w-lg mx-auto">
                    <div className="space-y-1.5">
                      <h3 className="text-base font-bold text-slate-900">
                        How can I help with your risk analysis?
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Ask detailed questions about authorized P&amp;L, drawdowns, MDD
                        limits, spot prices, FX, or general trading finance. You can also
                        paste Excel tables, screenshots, or attach documents directly.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {STARTER_PROMPTS.map((item) => (
                        <button
                          key={item.title}
                          type="button"
                          disabled={sending || isUnconfigured}
                          onClick={() => void handleSend(item.prompt)}
                          className="text-left p-3 rounded-xl border border-slate-200 hover:border-[#00A19C] hover:bg-[#E6F6F5]/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer space-y-1"
                        >
                          <p className="text-xs font-semibold text-slate-800">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-slate-500 line-clamp-2 leading-snug">
                            {item.prompt}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((msg) => {
                  if (msg.role === 'user') {
                    return (
                      <div key={msg.id} className="flex flex-col items-end gap-1.5">
                        {msg.meta?.attachments && msg.meta.attachments.length > 0 && (
                          <div className="flex flex-wrap justify-end gap-1.5 max-w-[90%]">
                            {msg.meta.attachments.map((att, i) => (
                              <div
                                key={`${att.name}-${i}`}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] text-slate-700"
                              >
                                {att.kind === 'image' && att.previewUrl ? (
                                  <img
                                    src={att.previewUrl}
                                    alt={att.name}
                                    className="w-8 h-8 object-cover rounded border border-slate-200"
                                  />
                                ) : att.name.toLowerCase().endsWith('.xlsx') ||
                                  att.name.toLowerCase().endsWith('.csv') ||
                                  att.name.toLowerCase().endsWith('.tsv') ? (
                                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#00A19C] shrink-0" />
                                ) : (
                                  <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                )}
                                <span className="max-w-[160px] truncate font-medium">
                                  {att.name}
                                </span>
                                {att.metaLabel && (
                                  <span className="text-slate-400 shrink-0">
                                    {att.metaLabel}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="max-w-[88%] rounded-2xl rounded-br-sm px-4 py-2.5 text-[13px] leading-relaxed bg-slate-900 text-white whitespace-pre-wrap break-words shadow-sm">
                          {msg.content}
                        </div>
                      </div>
                    );
                  }

                  const hasContent = msg.content.trim().length > 0;
                  return (
                    <div key={msg.id} className="flex flex-col items-start gap-1.5">
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                          <Sparkles className="w-3 h-3 text-[#00A19C]" />
                          GREAT Assistant
                        </span>
                        {msg.meta?.dataSource === 'lakebase' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#E6F6F5] text-[#007B77] text-[10px] font-medium">
                            <Database className="w-2.5 h-2.5" />
                            Lakebase
                            {msg.meta.retrievedSections && msg.meta.retrievedSections.length > 1
                              ? ` · ${msg.meta.retrievedSections.slice(1, 3).join(', ')}`
                              : ''}
                          </span>
                        )}
                      </div>

                      <div className="w-full rounded-2xl rounded-tl-sm px-4 py-3 bg-slate-50/90 border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                        {hasContent ? (
                          <AiMarkdown content={msg.content} streaming={msg.streaming} />
                        ) : (
                          <div className="inline-flex items-center gap-2 text-xs text-slate-500 py-0.5">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00A19C]" />
                            Retrieving authorized data and reasoning...
                          </div>
                        )}
                      </div>

                      {!msg.streaming && hasContent && (
                        <div className="flex items-center gap-2 px-1">
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 text-[10.5px] text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-[#00A19C]" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                Copy
                              </>
                            )}
                          </button>
                          {msg.meta?.incomplete && (
                            <span className="text-[10.5px] text-amber-700 font-medium">
                              Response reached token limit — ask &ldquo;continue&rdquo; or raise AI_MAX_OUTPUT_TOKENS.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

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
                className="p-3 border-t border-slate-200 bg-white pb-safe space-y-2"
              >
                {tableNotice && (
                  <p className="text-[11px] font-medium text-[#007B77] px-1">
                    {tableNotice}
                  </p>
                )}

                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {attachments.map((att) => (
                      <div
                        key={att.id}
                        className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] text-slate-700"
                      >
                        {att.kind === 'image' && att.dataUrl ? (
                          <img
                            src={att.dataUrl}
                            alt={att.name}
                            className="w-7 h-7 object-cover rounded border border-slate-200"
                          />
                        ) : att.kind === 'image' ? (
                          <ImageIcon className="w-3.5 h-3.5 text-[#00A19C]" />
                        ) : att.name.toLowerCase().endsWith('.xlsx') ||
                          att.name.toLowerCase().endsWith('.csv') ||
                          att.name.toLowerCase().endsWith('.tsv') ? (
                          <FileSpreadsheet className="w-3.5 h-3.5 text-[#00A19C]" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        <span className="max-w-[140px] truncate font-medium">
                          {att.name}
                        </span>
                        {att.metaLabel && (
                          <span className="text-slate-400 shrink-0">{att.metaLabel}</span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                          }
                          aria-label={`Remove ${att.name}`}
                          className="p-0.5 rounded hover:bg-slate-200 text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp,image/gif,.xlsx,.csv,.tsv,.txt,.md,.json,.log,.yaml,.yml,.xml"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void addFiles(e.target.files);
                    }
                    e.target.value = '';
                  }}
                />

                <div className="flex items-end gap-2 rounded-2xl border border-slate-300 focus-within:border-[#00A19C] focus-within:ring-2 focus-within:ring-[#00A19C]/20 bg-white px-2 py-1.5 transition-shadow">
                  <button
                    type="button"
                    disabled={sending || attaching || isUnconfigured}
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach image, Excel (.xlsx), CSV, or document"
                    aria-label="Attach file"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
                  >
                    {attaching ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#00A19C]" />
                    ) : (
                      <Paperclip className="w-4 h-4" />
                    )}
                  </button>

                  <textarea
                    ref={inputRef}
                    rows={1}
                    maxLength={maxPromptChars}
                    value={draft}
                    disabled={isUnconfigured}
                    onChange={(e) => setDraft(e.target.value)}
                    onPaste={(e) => void handlePaste(e)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (!sending) void handleSend();
                      }
                    }}
                    placeholder={
                      isUnconfigured
                        ? 'Configure DATABRICKS_AI_ENDPOINT to enable...'
                        : 'Ask anything, paste a table or screenshot, or attach a file...'
                    }
                    className="flex-1 resize-none outline-none bg-transparent py-1.5 text-[13px] text-slate-800 max-h-44 leading-snug disabled:text-slate-400"
                  />

                  {sending ? (
                    <button
                      type="button"
                      onClick={handleStop}
                      aria-label="Stop generating"
                      title="Stop generating"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-slate-900 hover:bg-slate-700 text-white transition-colors shrink-0 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={
                        (!draft.trim() && attachments.length === 0) ||
                        attaching ||
                        isUnconfigured
                      }
                      aria-label="Send message"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-[#00A19C] hover:bg-[#008C87] text-white disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <p className="text-[10px] text-slate-400 text-center">
                  Shift+Enter for new line · Paste screenshots or Excel tables · Double-check critical trading decisions
                </p>
              </form>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
