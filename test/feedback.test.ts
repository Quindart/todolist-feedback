import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDb } from '../src/db.ts';
import { completeFeedback, createFeedback, getFeedback, parseFeedback } from '../src/feedback.ts';
import { markFailed, markSent, nextDue, retryDelay } from '../src/outbox.ts';

const input = { message: 'Nút xoá hỏng', email: 'khach@example.com', page: '/todos', appVersion: 'abc' };

test('mở lại database giữ nguyên dữ liệu', () => {
  const dir = mkdtempSync(join(tmpdir(), 'todolist-'));
  const path = join(dir, 'sub', 'app.db');
  const first = openDb(path);
  createFeedback(first, input, 1);
  first.close();
  const second = openDb(path);
  assert.equal(getFeedback(second, 1)?.message, 'Nút xoá hỏng');
  second.close();
  rmSync(dir, { recursive: true });
});

test('kiểm tra dữ liệu khách gửi', () => {
  assert.ok('error' in parseFeedback(undefined, 'v'));
  assert.ok('error' in parseFeedback({ message: '   ' }, 'v'));
  assert.ok('error' in parseFeedback({ message: 'x'.repeat(2001) }, 'v'));
  assert.ok('error' in parseFeedback({ message: 'ok', email: 'sai' }, 'v'));
  assert.deepEqual(parseFeedback({ message: ' ok ', email: '' }, 'v'), {
    message: 'ok', email: null, page: '/', appVersion: 'v',
  });
});

test('tạo feedback kèm tin Slack đã vô hiệu mention', () => {
  const db = openDb(':memory:');
  const id = createFeedback(db, { ...input, message: '<!channel> a\nb' }, 100);
  assert.equal(getFeedback(db, id)?.status, 'pending');
  const item = nextDue(db, 100);
  assert.match(item!.text, /^\*FB-1\* · feedback mới\n> &lt;!channel&gt; a\n> b\n/);
  assert.doesNotMatch(item!.text, /khach@example\.com/);
});

test('không trả email cho Hermes', () => {
  const db = openDb(':memory:');
  createFeedback(db, input, 0);
  assert.deepEqual(getFeedback(db, 1), {
    id: 'FB-1', message: 'Nút xoá hỏng', page: '/todos', appVersion: 'abc',
    status: 'pending', createdAt: '1970-01-01T00:00:00.000Z',
  });
  assert.equal(getFeedback(db, 99), undefined);
});

test('gửi xong thì chuyển sang notified và lưu thread', () => {
  const db = openDb(':memory:');
  createFeedback(db, input, 0);
  markSent(db, nextDue(db, 0)!, '111.1', 5);
  assert.equal(getFeedback(db, 1)?.status, 'notified');
  assert.equal(nextDue(db, 10), undefined);
  assert.deepEqual(completeFeedback(db, [1, 99], 'v2', 10), ['FB-1']);
  assert.equal(nextDue(db, 10)?.threadTs, '111.1');
});

test('tin báo deploy chờ tin đầu tiên gửi xong', () => {
  const db = openDb(':memory:');
  createFeedback(db, input, 0);
  markFailed(db, nextDue(db, 0)!, 0);
  completeFeedback(db, [1], 'v2', 0);
  assert.equal(nextDue(db, 0), undefined);
  const first = nextDue(db, 5_000)!;
  assert.match(first.text, /feedback mới/);
  markSent(db, first, '111.1', 5_000);
  assert.equal(getFeedback(db, 1)?.status, 'done');
  assert.match(nextDue(db, 5_000)!.text, /đã deploy/);
});

test('báo deploy lặp lại không tạo tin trùng', () => {
  const db = openDb(':memory:');
  createFeedback(db, input, 0);
  assert.deepEqual(completeFeedback(db, [1], 'v2', 0), ['FB-1']);
  assert.deepEqual(completeFeedback(db, [1], 'v2', 0), []);
});

test('thời gian chờ giãn dần tới 15 phút và tôn trọng Retry-After', () => {
  assert.equal(retryDelay(0), 5_000);
  assert.equal(retryDelay(1), 10_000);
  assert.equal(retryDelay(50), 900_000);
  assert.equal(retryDelay(0, 30_000), 30_000);
});
