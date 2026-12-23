import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createApp } from '../src/app.ts';
import { openDb } from '../src/db.ts';
import { nextDue } from '../src/outbox.ts';
import { loadRelease } from '../src/release.ts';
import { assertMatchesSpec, specRoutes } from './spec.ts';

async function start(t: TestContext) {
  const db = openDb(':memory:');
  const app = createApp({
    db, hermesToken: 'hermes', deployerToken: 'deployer',
    release: { version: 'v2', feedbackIds: [1] }, now: () => 0,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Mọi response trong file này đều được đối chiếu với api.spec.yaml.
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        connection: 'close',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    await assertMatchesSpec(method, path, response.clone());
    return response;
  };
  return { app, db, call };
}

test('thêm, đánh dấu và xoá đúng việc được chọn', async (t) => {
  const { call } = await start(t);
  for (const title of ['A', ' B ', 'C']) assert.equal((await call('POST', '/api/todos', { title })).status, 201);
  assert.deepEqual(await (await call('PATCH', '/api/todos/3', { done: true })).json(), { id: 3, title: 'C', done: true });
  assert.equal((await call('DELETE', '/api/todos/2')).status, 204);
  assert.deepEqual(await (await call('GET', '/api/todos')).json(), [
    { id: 1, title: 'A', done: false },
    { id: 3, title: 'C', done: true },
  ]);
});

test('từ chối dữ liệu todo sai', async (t) => {
  const { call } = await start(t);
  assert.equal((await call('POST', '/api/todos', { title: ' ' })).status, 400);
  assert.equal((await call('POST', '/api/todos', '{sai json')).status, 400);
  assert.equal((await call('PATCH', '/api/todos/1', { done: 'yes' })).status, 400);
  assert.equal((await call('DELETE', '/api/todos/1')).status, 404);
  assert.equal((await call('DELETE', '/api/todos/abc')).status, 404);
});

test('nhận feedback, từ chối nội dung trống và chặn từ lần thứ 6', async (t) => {
  const { call } = await start(t);
  const first = await call('POST', '/api/feedback', { message: 'Hỏng', page: '/' });
  assert.equal(first.status, 201);
  assert.deepEqual(await first.json(), { id: 'FB-1' });
  assert.equal((await call('POST', '/api/feedback', { message: '' })).status, 400);
  for (let i = 0; i < 3; i++) assert.equal((await call('POST', '/api/feedback', { message: 'x' })).status, 201);
  assert.equal((await call('POST', '/api/feedback', { message: 'x' })).status, 429);
});

test('mỗi token nội bộ chỉ dùng được endpoint của mình', async (t) => {
  const { call } = await start(t);
  await call('POST', '/api/feedback', { message: 'Hỏng', email: 'khach@example.com' });
  assert.equal((await call('GET', '/internal/feedback/1')).status, 401);
  assert.equal((await call('GET', '/internal/feedback/1', undefined, 'deployer')).status, 401);
  assert.equal((await call('POST', '/internal/releases', { status: 'success' }, 'hermes')).status, 401);
  const response = await call('GET', '/internal/feedback/1', undefined, 'hermes');
  assert.equal(response.status, 200);
  assert.doesNotMatch(await response.text(), /khach@example\.com/);
  assert.equal((await call('GET', '/internal/feedback/9', undefined, 'hermes')).status, 404);
});

test('báo deploy thành công một lần duy nhất', async (t) => {
  const { call } = await start(t);
  await call('POST', '/api/feedback', { message: 'Hỏng' });
  const report = async () => (await call('POST', '/internal/releases', { status: 'success' }, 'deployer')).json();
  assert.deepEqual(await report(), { completed: ['FB-1'] });
  assert.deepEqual(await report(), { completed: [] });
});

test('báo deploy thất bại vào kênh', async (t) => {
  const { db, call } = await start(t);
  assert.equal((await call('POST', '/internal/releases', { status: 'failed' }, 'deployer')).status, 400);
  assert.equal((await call('POST', '/internal/releases', { status: 'failed', version: 'v3' }, 'deployer')).status, 200);
  const item = nextDue(db, 0)!;
  assert.equal(item.feedbackId, null);
  assert.equal(item.text, 'Deploy bản v3 thất bại. Đang chạy lại bản v2.');
});

test('health trả phiên bản, và trả 500 khi database hỏng', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { db, call } = await start(t);
  assert.deepEqual(await (await call('GET', '/health')).json(), { status: 'ok', version: 'v2' });
  db.close();
  assert.equal((await call('GET', '/health')).status, 500);
});

test('đọc release.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-'));
  const path = join(dir, 'release.json');
  assert.deepEqual(loadRelease(path), { version: 'dev', feedbackIds: [] });
  writeFileSync(path, '{"version":"abc","feedbackIds":[1,12]}');
  assert.deepEqual(loadRelease(path), { version: 'abc', feedbackIds: [1, 12] });
  writeFileSync(path, '{"version":"abc","feedbackIds":["1"]}');
  assert.throws(() => loadRelease(path), /sai định dạng/);
  rmSync(dir, { recursive: true });
});

test('sửa tên việc, giữ nguyên trạng thái và việc khác', async (t) => {
  const { call } = await start(t);
  for (const title of ['A', 'B']) await call('POST', '/api/todos', { title });
  await call('PATCH', '/api/todos/2', { done: true });
  const response = await call('PATCH', '/api/todos/2', { title: ' B mới ' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: 2, title: 'B mới', done: true });
  assert.deepEqual(await (await call('GET', '/api/todos')).json(), [
    { id: 1, title: 'A', done: false },
    { id: 2, title: 'B mới', done: true },
  ]);
});

test('từ chối sửa với dữ liệu sai', async (t) => {
  const { call } = await start(t);
  await call('POST', '/api/todos', { title: 'A' });
  for (const body of [{}, { title: ' ' }, { title: 'x'.repeat(201) }, { title: 5 }, { title: 'B', done: 'yes' }]) {
    assert.equal((await call('PATCH', '/api/todos/1', body)).status, 400);
  }
  assert.equal((await call('PATCH', '/api/todos/9', { title: 'B' })).status, 404);
  assert.deepEqual(await (await call('GET', '/api/todos')).json(), [{ id: 1, title: 'A', done: false }]);
});

test('server và api.spec.yaml có cùng danh sách endpoint', async (t) => {
  const { app } = await start(t);
  const layers = app.router.stack as { route?: { path: string; stack: { method: string }[] } }[];
  const routes = layers.flatMap(({ route }) =>
    route ? [...new Set(route.stack.map(({ method }) => `${method.toUpperCase()} ${route.path.replace(/:(\w+)/g, '{$1}')}`))] : [],
  );
  assert.deepEqual(routes.sort(), specRoutes());
});

test('body quá lớn bị từ chối', async (t) => {
  const { call } = await start(t);
  assert.equal((await call('POST', '/api/todos', { title: 'x'.repeat(20_000) })).status, 413);
});
