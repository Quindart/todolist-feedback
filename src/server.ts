import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { createNotifier } from './notifier.ts';
import { loadRelease } from './release.ts';
import { createSlack } from './slack.ts';

const config = loadConfig(process.env);
const release = loadRelease(config.releaseFile);
const db = openDb(config.databasePath);
const notifier = createNotifier(
  db,
  createSlack({ apiUrl: config.slackApiUrl, token: config.slackBotToken, channel: config.slackChannelId }),
);

const app = createApp({ db, hermesToken: config.hermesToken, deployerToken: config.deployerToken, release });
const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Todolist bản ${release.version} chạy ở cổng ${config.port}`);
  notifier.start();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    notifier.stop();
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 5_000).unref();
  });
}
