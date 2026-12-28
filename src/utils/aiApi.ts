import { CurrencyCode } from '../types/pnl';
import { acquireIdToken } from '../auth/msalConfig';

export interface AiStatus {
  configured: boolean;
  mode: 'serving' | 'gateway';
  authEnforced: boolean;
  missing: string[];
  rateLimitPerMin: number;
  dailyRequestLimit: number;
  dailyTokenBudget: number;
  maxOutputTokens: number;
  userQuota: {
    usedToday: number;
    remainingToday: number;
    tokensUsedToday: number;
    tokenBudgetRemaining: number;
  };
  authorizedScope: string[] | 'ALL';
}

export interface AiMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiChatReply {
  reply: string;
  mode: 'serving' | 'gateway';
  scopeEntities: string[];
  dataSource: 'lakebase' | 'none';
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  remainingRequestsToday: number;
  tokenBudgetRemaining: number;
}

async function buildAuthHeaders(jsonBody = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (jsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  const idToken = await acquireIdToken();
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  return headers;
}

export async function fetchAiStatus(): Promise<AiStatus> {
  const resp = await fetch('/api/ai/status', {
    method: 'GET',
    headers: await buildAuthHeaders(false),
    cache: 'no-store',
  });
  if (!resp.ok) {
    throw new Error('Unable to check AI Assistant configuration.');
  }
  return (await resp.json()) as AiStatus;
}

export async function sendAiChatMessage(params: {
  message: string;
  history: AiMessage[];
  currency: CurrencyCode;
  selectedEntity: string | null;
}): Promise<AiChatReply> {
  const resp = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: await buildAuthHeaders(true),
    body: JSON.stringify(params),
    cache: 'no-store',
  });

  let body: (AiChatReply & { error?: string }) | null = null;
  try {
    body = (await resp.json()) as AiChatReply & { error?: string };
  } catch {
    body = null;
  }

  if (!resp.ok) {
    throw new Error(
      body?.error || `AI Assistant request failed (HTTP ${resp.status}).`
    );
  }
  if (!body || typeof body.reply !== 'string') {
    throw new Error('Unexpected response from AI Assistant.');
  }
  return body;
}
