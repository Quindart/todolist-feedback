import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { openDb } from '../src/db.ts';
import { completeFeedback, createFeedback, getFeedback } from '../src/feedback.ts';
import { createNotifier } from '../src/notifier.ts';
import { createSlack, SlackError } from '../src/slack.ts';

interface Reply { status?: number; headers?: Record<string, string>; body: unknown }
interface Call { url: string; auth: string | undefined; body: Record<string, unknown> }

async function fakeSlack(t: TestContext, replies: Reply[]) {
  const calls: Call[] = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push({ url: req.url!, auth: req.headers.authorization, body: JSON.parse(raw) });
    const reply = replies.shift()!;
    res.writeHead(reply.status ?? 200, { 'content-type': 'application/json', connection: 'close', ...reply.headers });
    res.end(JSON.stringify(reply.body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  return { calls, post: createSlack({ apiUrl, token: 'secret', channel: 'C1' }) };
}

const input = { message: 'Hỏng', email: null, page: '/', appVersion: 'v1' };

test('gửi feedback rồi báo deploy trong cùng thread', async (t) => {
  const { calls, post } = await fakeSlack(t, [{ body: { ok: true, ts: '1.1' } }, { body: { ok: true, ts: '2.2' } }]);
  const db = openDb(':memory:');
  const notifier = createNotifier(db, post, () => 0);
  createFeedback(db, input, 0);
  await notifier.tick();
  completeFeedback(db, [1], 'v2', 0);
  await notifier.tick();
  await notifier.tick();
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.url, '/api/chat.postMessage');
  assert.equal(calls[0]!.auth, 'Bearer secret');
  assert.equal(calls[0]!.body.channel, 'C1');
  assert.equal(calls[0]!.body.thread_ts, undefined);
  assert.equal(calls[1]!.body.thread_ts, '1.1');
});

test('Slack lỗi thì giữ pending và gửi lại khi tới hạn', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { calls, post } = await fakeSlack(t, [
    { body: { ok: false, error: 'channel_not_found' } },
    { body: { ok: true, ts: '1.1' } },
  ]);
  const db = openDb(':memory:');
  let time = 0;
  const notifier = createNotifier(db, post, () => time);
  createFeedback(db, input, 0);
  await notifier.tick();
  assert.equal(getFeedback(db, 1)?.status, 'pending');
  time = 4_999;
  await notifier.tick();
  assert.equal(calls.length, 1);
  time = 5_000;
  await notifier.tick();
  assert.equal(getFeedback(db, 1)?.status, 'notified');
});

test('đọc Retry-After khi bị giới hạn tần suất', async (t) => {
  const { post } = await fakeSlack(t, [{ status: 429, headers: { 'retry-after': '30' }, body: {} }]);
  await assert.rejects(post('x', null), (error: SlackError) => error.retryAfterMs === 30_000);
});

test('hai lần tick chồng nhau không gửi trùng', async (t) => {
  const { calls, post } = await fakeSlack(t, [{ body: { ok: true, ts: '1.1' } }]);
  const db = openDb(':memory:');
  const notifier = createNotifier(db, post, () => 0);
  createFeedback(db, input, 0);
  await Promise.all([notifier.tick(), notifier.tick()]);
  assert.equal(calls.length, 1);
});
