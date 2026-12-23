export interface Config {
  port: number;
  databasePath: string;
  slackApiUrl: string;
  slackBotToken: string;
  slackChannelId: string;
  hermesToken: string;
  deployerToken: string;
  releaseFile: string;
}

const REQUIRED = [
  'DATABASE_PATH',
  'SLACK_FEEDBACK_BOT_TOKEN',
  'SLACK_FEEDBACK_CHANNEL_ID',
  'INTERNAL_HERMES_TOKEN',
  'INTERNAL_DEPLOYER_TOKEN',
] as const;

/** Đọc cấu hình. Lỗi chỉ nêu tên biến, không bao giờ in giá trị. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const missing = REQUIRED.filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Thiếu biến môi trường: ${missing.join(', ')}`);
  }
  if (env.INTERNAL_HERMES_TOKEN === env.INTERNAL_DEPLOYER_TOKEN) {
    throw new Error('INTERNAL_HERMES_TOKEN và INTERNAL_DEPLOYER_TOKEN phải khác nhau');
  }
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT không hợp lệ');
  }
  return {
    port,
    databasePath: env.DATABASE_PATH!,
    slackApiUrl: env.SLACK_API_URL || 'https://slack.com/api',
    slackBotToken: env.SLACK_FEEDBACK_BOT_TOKEN!,
    slackChannelId: env.SLACK_FEEDBACK_CHANNEL_ID!,
    hermesToken: env.INTERNAL_HERMES_TOKEN!,
    deployerToken: env.INTERNAL_DEPLOYER_TOKEN!,
    releaseFile: env.RELEASE_FILE || 'release.json',
  };
}
