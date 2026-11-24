import 'dotenv/config';
import { createApp } from './app.js';
import { attachSessionWebSocketServer } from './ws/sessionServer.js';

const { app, config, telegramClient, phrasebookStore, coachProvider } = createApp();

const server = app.listen(config.port, () => {
  console.log(
    `parley-server listening on http://localhost:${config.port} (stt=${config.sttProvider}, llm=${config.llmProvider}, telegram=${config.telegramProvider})`,
  );
});

const wsHandle = attachSessionWebSocketServer(server, config, {
  coachProvider,
  telegramClient,
  phrasebookStore,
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
