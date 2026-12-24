import { verifyIncomingAuth } from '../../server/authVerifier.ts';
import {
  DatabricksClientError,
  fetchDatabricksConsolidatedPnl,
} from '../../server/databricksClient.ts';

interface ServerlessReq {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
}

interface ServerlessRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => ServerlessRes;
  json: (body: unknown) => void;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const auth = await verifyIncomingAuth(req.headers?.authorization);
  if (!auth.allowed) {
    res.status(auth.statusCode).json({ error: auth.error || 'Unauthorized' });
    return;
  }

  try {
    const payload = await fetchDatabricksConsolidatedPnl();
    res.status(200).json(payload);
  } catch (err) {
    if (err instanceof DatabricksClientError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(500).json({
      error: 'Unexpected server error while querying Databricks.',
    });
  }
}
