import 'dotenv/config';
import { createApp } from './app.js';
import { attachSessionWebSocketServer } from './ws/sessionServer.js';

const { app, config, telegramClient, phrasebookStore, coachProvider, accessAuth } = createApp();

if (accessAuth.required && !accessAuth.configured) {
  console.error('PARLEY_ACCESS_CODE (>=8) and PARLEY_SESSION_SECRET (>=32) are required; all API and WS calls will be refused.');
}

const server = app.listen(config.port, () => {
  console.log(
    `parley-server listening on http://localhost:${config.port} (stt=${config.sttProvider}, llm=${config.llmProvider}, telegram=${config.telegramProvider})`,
  );
});

const wsHandle = attachSessionWebSocketServer(server, config, {
  coachProvider,
  telegramClient,
  phrasebookStore,
  accessAuth,
});

server.requestTimeout = 15_000;
server.headersTimeout = 10_000;

async function shutdown(signal: string): Promise<void> {
  console.info(JSON.stringify({ ts: new Date().toISOString(), event: 'shutdown', signal }));
  await wsHandle.closeAll();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
