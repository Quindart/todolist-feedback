// Đăng thẻ pull request có nút Merge, Cancel, Comment vào Slack. Chỉ dùng thư viện có sẵn của Node.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createBot, type Cards } from './bot.ts';
import { createGitHub } from './github.ts';
import { createSlackCall, listen } from './slack.ts';

const NAMES = [
  'SLACK_BOT_TOKEN', 'SLACK_APP_TOKEN', 'SLACK_CHANNEL_ID', 'SLACK_ALLOWED_USERS',
  'GITHUB_REPO', 'GITHUB_APP_ID', 'GITHUB_APP_INSTALLATION_ID', 'GITHUB_APP_PRIVATE_KEY_PATH', 'STATE_FILE',
] as const;
const missing = NAMES.filter((name) => !process.env[name]?.trim());
if (missing.length > 0) throw new Error(`Thiếu biến môi trường: ${missing.join(', ')}`);
const env = process.env as Record<(typeof NAMES)[number], string>;

const cards: Cards = existsSync(env.STATE_FILE) ? JSON.parse(readFileSync(env.STATE_FILE, 'utf8')) : {};
const bot = createBot({
  github: createGitHub({
    repo: env.GITHUB_REPO,
    appId: env.GITHUB_APP_ID,
    installationId: env.GITHUB_APP_INSTALLATION_ID,
    privateKey: readFileSync(env.GITHUB_APP_PRIVATE_KEY_PATH, 'utf8'),
  }),
  slack: createSlackCall(env.SLACK_BOT_TOKEN),
  channel: env.SLACK_CHANNEL_ID,
  allowedUsers: env.SLACK_ALLOWED_USERS.split(',').map((id) => id.trim()),
  cards,
  save(cards) {
    // Ghi file tạm rồi đổi tên để không bao giờ còn file dở dang.
    writeFileSync(`${env.STATE_FILE}.new`, JSON.stringify(cards));
    renameSync(`${env.STATE_FILE}.new`, env.STATE_FILE);
  },
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(0));

void (async () => {
  while (true) {
    await bot.poll().catch((error) => console.error(`Hỏi GitHub lỗi: ${error.message}`));
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
})();

await listen(createSlackCall(env.SLACK_APP_TOKEN), (payload) => {
  bot.onInteraction(payload).catch((error) => console.error(`Xử lý nút lỗi: ${error.message}`));
});
