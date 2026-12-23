import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.ts';

const valid = {
  DATABASE_PATH: ':memory:',
  SLACK_FEEDBACK_BOT_TOKEN: 'bot-secret',
  SLACK_FEEDBACK_CHANNEL_ID: 'C1',
  INTERNAL_HERMES_TOKEN: 'hermes-secret',
  INTERNAL_DEPLOYER_TOKEN: 'deployer-secret',
};

test('đọc cấu hình và dùng giá trị mặc định', () => {
  const config = loadConfig(valid);
  assert.equal(config.port, 3000);
  assert.equal(config.slackApiUrl, 'https://slack.com/api');
  assert.equal(config.releaseFile, 'release.json');
});

test('nêu tên mọi biến thiếu nhưng không in giá trị', () => {
  assert.throws(
    () => loadConfig({ ...valid, DATABASE_PATH: '', SLACK_FEEDBACK_CHANNEL_ID: undefined }),
    (error: Error) => {
      assert.match(error.message, /DATABASE_PATH, SLACK_FEEDBACK_CHANNEL_ID/);
      assert.doesNotMatch(error.message, /secret/);
      return true;
    },
  );
});

test('từ chối hai token nội bộ giống nhau và PORT sai', () => {
  assert.throws(() => loadConfig({ ...valid, INTERNAL_DEPLOYER_TOKEN: 'hermes-secret' }), /phải khác nhau/);
  assert.throws(() => loadConfig({ ...valid, PORT: 'abc' }), /PORT/);
});
