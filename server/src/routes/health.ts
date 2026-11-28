import { Router, type Request, type Response } from 'express';

export interface ProviderSummary {
  readonly stt: string;
  readonly llm: string;
  readonly telegram: string;
}

export function createHealthRouter(providers: ProviderSummary, auth: 'required' | 'open' = 'open'): Router {
  const router = Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'parley-server',
      status: 'ready',
      providers,
      auth,
    });
  });

  return router;
}
