import { CurrencyCode } from '../types/pnl';
import { acquireIdToken } from '../auth/msalConfig';
import type { AiAttachment } from './aiAttachmentParser';

export interface AiStatus {
  configured: boolean;
  mode: 'serving' | 'gateway';
  authEnforced: boolean;
  missing: string[];
  rateLimitPerMin: number;
  dailyRequestLimit: number;
  dailyTokenBudget: number;
  maxOutputTokens: number;
  maxPromptChars?: number;
  maxHistoryMessages?: number;
  userQuota: {
    usedToday: number;
    remainingToday: number;
    tokensUsedToday: number;
    tokenBudgetRemaining: number;
  };
  authorizedScope: string[] | 'ALL';
}

export interface AiMessageMeta {
  dataSource?: 'lakebase' | 'none';
  retrievedSections?: string[];
  recordCount?: number;
  incomplete?: boolean;
  attachments?: Array<{
    name: string;
    kind: 'image' | 'text';
    metaLabel?: string;
    previewUrl?: string;
  }>;
}

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  streaming?: boolean;
  meta?: AiMessageMeta;
}

export interface AiChatReply {
  reply: string;
  mode: 'serving' | 'gateway';
  scopeEntities: string[];
  dataSource: 'lakebase' | 'none';
  retrievedSections?: string[];
  recordCount?: number;
  incomplete?: boolean;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  remainingRequestsToday: number;
  tokenBudgetRemaining: number;
}

export interface AiStreamMetaPayload {
  mode: 'serving' | 'gateway';
  scopeEntities: string[];
  dataSource: 'lakebase' | 'none';
  retrievedSections: string[];
  recordCount: number;
  maxOutputTokens: number;
  attachmentsAccepted: number;
}

export interface AiStreamHandlers {
  onMeta?: (meta: AiStreamMetaPayload) => void;
  onDelta: (text: string) => void;
  onDone: (reply: AiChatReply) => void;
  onError: (message: string) => void;
}

async function buildAuthHeaders(accept: string, jsonBody = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = { Accept: accept };
  if (jsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  const idToken = await acquireIdToken();
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  return headers;
}

function serializeAttachmentsForApi(attachments: AiAttachment[] | undefined) {
  if (!attachments || attachments.length === 0) return [];
  return attachments.map((a) => ({
    name: a.name,
    mimeType: a.mimeType,
    kind: a.kind,
    ...(a.kind === 'image' ? { dataUrl: a.dataUrl } : { textContent: a.textContent }),
  }));
}

export async function fetchAiStatus(): Promise<AiStatus> {
  const resp = await fetch('/api/ai/status', {
    method: 'GET',
    headers: await buildAuthHeaders('application/json', false),
    cache: 'no-store',
  });
  if (!resp.ok) {
    throw new Error('Unable to check AI Assistant configuration.');
  }
  return (await resp.json()) as AiStatus;
}

export async function sendAiChatStream(params: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  attachments?: AiAttachment[];
  currency: CurrencyCode;
  selectedEntity: string | null;
  signal?: AbortSignal;
  handlers: AiStreamHandlers;
}): Promise<void> {
  const resp = await fetch('/api/ai/stream', {
    method: 'POST',
    headers: await buildAuthHeaders('text/event-stream, application/json', true),
    body: JSON.stringify({
      message: params.message,
      history: params.history,
      attachments: serializeAttachmentsForApi(params.attachments),
      currency: params.currency,
      selectedEntity: params.selectedEntity,
    }),
    cache: 'no-store',
    signal: params.signal,
  });

  if (!resp.ok) {
    let errMsg = `AI Assistant request failed (HTTP ${resp.status}).`;
    try {
      const json = (await resp.json()) as { error?: string };
      if (json?.error) errMsg = json.error;
    } catch {
      // Ignore parse errors
    }
    throw new Error(errMsg);
  }

  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/event-stream') || !resp.body) {
    const body = (await resp.json()) as AiChatReply & { error?: string };
    if (!body || typeof body.reply !== 'string') {
      throw new Error(body?.error || 'Unexpected response from AI Assistant.');
    }
    params.handlers.onDelta(body.reply);
    params.handlers.onDone(body);
    return;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let finished = false;

  const dispatchBlock = (block: string) => {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    const raw = dataLines.join('\n').trim();
    if (!raw) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    if (eventName === 'meta') {
      params.handlers.onMeta?.(parsed as AiStreamMetaPayload);
    } else if (eventName === 'delta') {
      const delta = parsed as { text?: string };
      if (typeof delta.text === 'string' && delta.text) {
        params.handlers.onDelta(delta.text);
      }
    } else if (eventName === 'done') {
      finished = true;
      params.handlers.onDone(parsed as AiChatReply);
    } else if (eventName === 'error') {
      finished = true;
      const err = parsed as { error?: string };
      params.handlers.onError(err.error || 'AI Assistant encountered an error.');
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      if (part.trim()) dispatchBlock(part);
    }
  }
  if (buffer.trim()) dispatchBlock(buffer);

  if (!finished && !params.signal?.aborted) {
    params.handlers.onError('Stream ended unexpectedly before completion.');
  }
}
