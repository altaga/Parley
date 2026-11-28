import express, { type Express, type Request, type Response } from 'express';
import { loadConfig, type ServerConfig } from './config.js';
import {
  createCorsMiddleware,
  createRateLimiter,
  createSecFetchSiteGuard,
  failClosedErrorHandler,
  requestTelemetry,
  securityHeaders,
} from './middleware/security.js';
import { createCoachProvider, type CoachProvider } from './providers/coach.js';
import { createTelegramClient, type TelegramClient } from './providers/telegram.js';
import { createAccessAuth, createRequireAuth, type AccessAuth } from './lib/accessAuth.js';
import { createAuthRouter } from './routes/auth.js';
import { createHealthRouter } from './routes/health.js';
import { createPhrasebookRouter, createPhrasebookStore, type PhrasebookStore } from './routes/phrasebook.js';
import { createSttRouter } from './routes/stt.js';
import { createTelegramRouter } from './routes/telegram.js';

export function createApp(
  configOverride?: Partial<ServerConfig>,
  deps?: {
    telegramClient?: TelegramClient;
    phrasebookStore?: PhrasebookStore;
    coachProvider?: CoachProvider;
    accessAuth?: AccessAuth;
  },
): {
  app: Express;
  config: ServerConfig;
  telegramClient: TelegramClient;
  phrasebookStore: PhrasebookStore;
  coachProvider: CoachProvider;
  accessAuth: AccessAuth;
} {
  const baseConfig = loadConfig();
  const config: ServerConfig = {
    ...baseConfig,
    ...configOverride,
  };

  const telegramClient = deps?.telegramClient ?? createTelegramClient(config);
  const phrasebookStore = deps?.phrasebookStore ?? createPhrasebookStore();
  const coachProvider = deps?.coachProvider ?? createCoachProvider(config);
  const accessAuth = deps?.accessAuth ?? createAccessAuth();

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxyHops > 0) app.set('trust proxy', config.trustProxyHops);

  app.use(requestTelemetry);
  app.use(securityHeaders);
  app.use(createCorsMiddleware(config.corsAllowedOrigins, config.corsAllowAnyOrigin));
  app.use(createSecFetchSiteGuard(config.corsAllowedOrigins, config.corsAllowAnyOrigin));
  app.use(
    createRateLimiter({
      max: config.rateLimitMax,
      windowMs: config.rateLimitWindowMs,
      reportOnly: config.rateLimitReportOnly,
    }),
  );

  app.use(
    '/',
    createHealthRouter({
      stt: config.sttProvider,
      llm: config.llmProvider,
      telegram: config.telegramProvider,
    }, accessAuth.required ? 'required' : 'open'),
  );
  // Public: code exchange. Everything else under /api is Authenticate -> Authorize -> Validate.
  app.use('/api', createAuthRouter(accessAuth));
  app.use('/api', createRequireAuth(accessAuth));
  app.use('/api', createSttRouter(config));
  app.use('/api', createPhrasebookRouter(phrasebookStore, telegramClient));
  app.use('/api', createTelegramRouter(telegramClient, phrasebookStore, coachProvider));

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      ok: false,
      error: 'Not found.',
      requestId: res.locals.requestId,
    });
  });

  app.use(failClosedErrorHandler);

  return { app, config, telegramClient, phrasebookStore, coachProvider, accessAuth };
}
