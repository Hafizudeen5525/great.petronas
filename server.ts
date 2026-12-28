import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyIncomingAuth } from './server/authVerifier.ts';
import {
  LakebaseError,
  getLakebaseStatus,
  loadSharedDataset,
  saveAllSharedSections,
  saveSharedSection,
} from './server/lakebaseClient.ts';
import type { LakebaseSection } from './server/lakebaseClient.ts';
import {
  AiServiceError,
  getAiStatusForCaller,
  invokeGovernedAiChat,
  streamGovernedAiChat,
} from './server/aiClient.ts';
import type { AiChatMessageInput } from './server/aiClient.ts';

const VALID_SECTIONS = new Set<LakebaseSection>([
  'pnl',
  'market',
  'limits',
  'remarks',
]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.DATABRICKS_APP_PORT || process.env.PORT) || 3000;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Lakebase Postgres (Shared Team Dataset)
  app.get('/api/lakebase/status', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await getLakebaseStatus());
  });

  app.get('/api/lakebase/dataset', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await verifyIncomingAuth(req.headers.authorization);
    if (!auth.allowed) {
      res.status(auth.statusCode).json({ error: auth.error || 'Unauthorized' });
      return;
    }

    try {
      const dataset = await loadSharedDataset();
      res.json(dataset);
    } catch (err) {
      if (err instanceof LakebaseError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: 'Unexpected server error while loading from Lakebase.',
      });
    }
  });

  app.put('/api/lakebase/dataset/:section', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await verifyIncomingAuth(req.headers.authorization);
    if (!auth.allowed) {
      res.status(auth.statusCode).json({ error: auth.error || 'Unauthorized' });
      return;
    }

    const sectionParam = req.params.section as LakebaseSection;
    if (!VALID_SECTIONS.has(sectionParam)) {
      res.status(400).json({ error: 'Invalid dataset section.' });
      return;
    }

    const body =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>)
        : null;
    if (!body) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const actor =
      auth.caller?.preferredUsername || auth.caller?.name || 'team';
    try {
      const result = await saveSharedSection(sectionParam, body, actor);
      res.json(result);
    } catch (err) {
      if (err instanceof LakebaseError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: 'Unexpected server error while saving to Lakebase.',
      });
    }
  });

  app.post('/api/lakebase/dataset/save-all', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await verifyIncomingAuth(req.headers.authorization);
    if (!auth.allowed) {
      res.status(auth.statusCode).json({ error: auth.error || 'Unauthorized' });
      return;
    }

    const body =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, Record<string, unknown>>)
        : null;
    if (!body) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const actor =
      auth.caller?.preferredUsername || auth.caller?.name || 'team';
    try {
      const result = await saveAllSharedSections(body, actor);
      res.json(result);
    } catch (err) {
      if (err instanceof LakebaseError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: 'Unexpected server error while saving workspace snapshot.',
      });
    }
  });

  // Approved Databricks Unity AI Gateway / Model Serving Assistant (Governed)
  app.get('/api/ai/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await verifyIncomingAuth(req.headers.authorization);
    res.json(
      await getAiStatusForCaller(
        auth,
        req.headers as Record<string, string | string[] | undefined>
      )
    );
  });

  app.post('/api/ai/chat', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await verifyIncomingAuth(req.headers.authorization);
    if (!auth.allowed) {
      res.status(auth.statusCode).json({ error: auth.error || 'Unauthorized' });
      return;
    }

    const body =
      req.body && typeof req.body === 'object'
        ? (req.body as {
            message?: unknown;
            history?: unknown;
            attachments?: unknown;
            currency?: unknown;
            selectedEntity?: unknown;
          })
        : null;
    if (!body || (typeof body.message !== 'string' && !Array.isArray(body.attachments))) {
      res.status(400).json({ error: 'Request must include a text message or attachment.' });
      return;
    }

    try {
      const result = await invokeGovernedAiChat({
        auth,
        headers: req.headers as Record<string, string | string[] | undefined>,
        message: typeof body.message === 'string' ? body.message : '',
        history: Array.isArray(body.history)
          ? (body.history as AiChatMessageInput[])
          : [],
        attachments: body.attachments,
        currency: typeof body.currency === 'string' ? body.currency : 'USD',
        selectedEntity:
          typeof body.selectedEntity === 'string' ? body.selectedEntity : null,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof AiServiceError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: 'Unexpected server error while processing AI request.',
      });
    }
  });

  app.post('/api/ai/stream', async (req, res) => {
    const auth = await verifyIncomingAuth(req.headers.authorization);
    if (!auth.allowed) {
      res.status(auth.statusCode).json({ error: auth.error || 'Unauthorized' });
      return;
    }

    const body =
      req.body && typeof req.body === 'object'
        ? (req.body as {
            message?: unknown;
            history?: unknown;
            attachments?: unknown;
            currency?: unknown;
            selectedEntity?: unknown;
          })
        : null;
    if (!body || (typeof body.message !== 'string' && !Array.isArray(body.attachments))) {
      res.status(400).json({ error: 'Request must include a text message or attachment.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onClose);

    const writeEvent = (event: string, data: unknown) => {
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await streamGovernedAiChat({
        auth,
        headers: req.headers as Record<string, string | string[] | undefined>,
        message: typeof body.message === 'string' ? body.message : '',
        history: Array.isArray(body.history)
          ? (body.history as AiChatMessageInput[])
          : [],
        attachments: body.attachments,
        currency: typeof body.currency === 'string' ? body.currency : 'USD',
        selectedEntity:
          typeof body.selectedEntity === 'string' ? body.selectedEntity : null,
        signal: abortController.signal,
        emit: (evt) => writeEvent(evt.event, evt.data),
      });
    } catch (err) {
      if (!abortController.signal.aborted) {
        const message =
          err instanceof AiServiceError
            ? err.message
            : 'Unexpected server error while streaming AI response.';
        const statusCode = err instanceof AiServiceError ? err.statusCode : 500;
        writeEvent('error', { error: message, statusCode });
      }
    } finally {
      res.off('close', onClose);
      if (!res.writableEnded) res.end();
    }
  });

  // Unknown API routes return clean JSON 404 rather than SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
