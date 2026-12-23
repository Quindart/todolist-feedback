# Todolist và feedback (giai đoạn 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Todolist chạy trên máy dev, nhận feedback của khách, lưu SQLite và gửi tới Slack (giả) qua outbox có thử lại.

**Architecture:** Một tiến trình Express phục vụ frontend tĩnh, API công khai và API nội bộ. Feedback và tin Slack được ghi cùng transaction; notifier đọc outbox mỗi 2 giây và gửi đi. Các module nhận database, đồng hồ và hàm gửi Slack qua tham số để test được.

**Tech Stack:** Node.js 24 (chạy TypeScript trực tiếp, `node:sqlite`, `node:test`), Express 5, express-rate-limit, TypeScript chỉ để type-check.

**Spec:** `docs/superpowers/specs/2026-12-23-feedback-to-deploy-design.md` (mục 4, 5.1, 5.2, 7, 8, 10.1)

## Phạm vi

Spec có 4 giai đoạn, mỗi giai đoạn một kế hoạch riêng. Kế hoạch này là giai đoạn 1. Các giai đoạn sau:

- **2:** máy ảo, Slack thật.
- **3:** repo GitHub, bảo vệ nhánh, CI, GHCR, deployer. CI tạo `release.json` dạng `{"version": "<sha>", "feedbackIds": [12]}`.
- **4:** Hermes, GitHub App, skill, chạy thử toàn luồng. Bug cài sẵn (nút xoá xoá nhầm mục) được đưa vào ở giai đoạn này. Ở giai đoạn 1, chức năng xoá phải chạy đúng và có test.

## Global Constraints

- Node.js 24 trở lên, ESM, không có bước build. Import nội bộ phải ghi đuôi `.ts`.
- Cú pháp TypeScript phải xoá được (`erasableSyntaxOnly`): không dùng `enum`, `namespace`, parameter property.
- Dependency lúc chạy chỉ gồm `express` và `express-rate-limit`.
- Nội dung hiển thị và thông báo lỗi bằng tiếng Việt.
- Feedback 1–2000 ký tự, 5 lần/phút/IP.
- Outbox thử lại giãn dần, tối đa 15 phút.
- Không trả `email` qua API nội bộ, không đưa `email` vào Slack.
- Lỗi cấu hình chỉ nêu tên biến, không in giá trị.
- Không đọc, in hay commit `env/*.env` và `env/*.pem`. Giai đoạn này không dùng key thật.
- Migration chỉ được thêm.

## Cấu trúc file

| File | Trách nhiệm |
|---|---|
| `src/config.ts` | Đọc và kiểm tra biến môi trường |
| `src/db.ts` | Mở SQLite, migration, transaction |
| `src/outbox.ts` | Hàng đợi tin Slack và lịch thử lại |
| `src/feedback.ts` | Kiểm tra, lưu, đọc và hoàn tất feedback |
| `src/slack.ts` | Gọi `chat.postMessage` |
| `src/notifier.ts` | Vòng lặp gửi outbox |
| `src/release.ts` | Đọc `release.json` |
| `src/todos.ts` | Truy vấn todo |
| `src/app.ts` | Route Express, phân quyền, giới hạn tần suất |
| `src/server.ts` | Ghép các phần và khởi động |
| `public/*` | Giao diện |
| `scripts/fake-slack.ts` | Slack giả cho máy dev |

---

### Task 1: Khung dự án và cấu hình

**Files:**
- Create: `package.json`, `tsconfig.json`, `.env.example`, `.env.development`, `src/config.ts`
- Modify: `.gitignore`
- Test: `test/config.test.ts`

**Interfaces:**
- Produces: `loadConfig(env): Config`; `Config` gồm `port, databasePath, slackApiUrl, slackBotToken, slackChannelId, hermesToken, deployerToken, releaseFile`.

- [ ] **Step 1: Tạo khung dự án**

`package.json`:

```json
{
  "name": "todolist-feedback",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=24"
  },
  "scripts": {
    "start": "node src/server.ts",
    "dev": "node --env-file=.env.development --watch src/server.ts",
    "fake-slack": "node scripts/fake-slack.ts",
    "lint": "tsc --noEmit",
    "test": "node --test \"test/**/*.test.ts\""
  },
  "dependencies": {
    "express": "^5.3.0",
    "express-rate-limit": "^8.7.6"
  },
  "devDependencies": {
    "@types/express": "^5.0.6",
    "@types/node": "^24.19.5",
    "typescript": "^7.1.2"
  }
}
```

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "es2024",
    "module": "nodenext",
    "types": ["node"],
    "strict": true,
    "noEmit": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "skipLibCheck": true,
    "allowImportingTsExtensions": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true
  },
  "include": ["src", "test", "scripts"]
}
```

`.env.example`:

```dotenv
NODE_ENV=production
PORT=3000
DATABASE_PATH=/data/todolist.db

# Feedback Bot (Slack app thứ nhất, chỉ có scope chat:write)
SLACK_FEEDBACK_BOT_TOKEN=
SLACK_FEEDBACK_CHANNEL_ID=

# Token API nội bộ, mỗi token tạo riêng bằng: openssl rand -hex 32
INTERNAL_HERMES_TOKEN=
INTERNAL_DEPLOYER_TOKEN=
```

`.env.development`:

```dotenv
# Giá trị giả để chạy trên máy dev với scripts/fake-slack.ts. Không đặt key thật ở đây.
PORT=3000
DATABASE_PATH=./data/dev.db
SLACK_API_URL=http://127.0.0.1:4000/api
SLACK_FEEDBACK_BOT_TOKEN=fake-bot-token
SLACK_FEEDBACK_CHANNEL_ID=C0FAKE
INTERNAL_HERMES_TOKEN=dev-hermes-token
INTERNAL_DEPLOYER_TOKEN=dev-deployer-token
```

Cài dependency và bỏ qua thư mục dữ liệu:

```bash
npm install
echo 'data/' >> .gitignore
```

- [ ] **Step 2: Viết test**

`test/config.test.ts`:

```ts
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
```

- [ ] **Step 3: Chạy test, xác nhận thất bại**

Run: `node --test test/config.test.ts`
Expected: FAIL, `ERR_MODULE_NOT_FOUND` cho `src/config.ts`.

- [ ] **Step 4: Viết code**

`src/config.ts`:

```ts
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
```

- [ ] **Step 5: Chạy test và type-check**

Run: `node --test test/config.test.ts && npm run lint`
Expected: 3 test PASS, `tsc` không báo lỗi.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json tsconfig.json .gitignore .env.example .env.development src/config.ts test/config.test.ts
git commit -m "feat: scaffold app and validate config" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 2: Lưu feedback và outbox

**Files:**
- Create: `src/db.ts`, `src/outbox.ts`, `src/feedback.ts`
- Test: `test/feedback.test.ts`

**Interfaces:**
- Produces:
  - `openDb(path): Db`, `transaction(db, work): T`
  - `enqueue(db, feedbackId | null, text, now): void`, `nextDue(db, now): OutboxItem | undefined`, `markSent(db, item, ts, now): void`, `markFailed(db, item, now, retryAfterMs?): void`, `retryDelay(attempts, retryAfterMs?): number`
  - `parseFeedback(body, appVersion): FeedbackInput | { error: string }`, `createFeedback(db, input, now): number`, `getFeedback(db, id): PublicFeedback | undefined`, `completeFeedback(db, ids, version, now): string[]`, `formatId(id): string`, `escapeSlack(text): string`

Điểm dễ sai: tin "đã deploy" phải chờ tin đầu tiên của feedback gửi xong, nếu không sẽ không có thread để trả lời.

- [ ] **Step 1: Viết test**

`test/feedback.test.ts`:

```ts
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
```

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `node --test test/feedback.test.ts`
Expected: FAIL, `ERR_MODULE_NOT_FOUND` cho `src/db.ts`.

- [ ] **Step 3: Viết code**

`src/db.ts`:

```ts
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

// Chỉ thêm phần tử mới vào cuối, không sửa phần tử cũ: bản app cũ phải chạy được
// với database mới sau khi deployer quay lại image trước.
const MIGRATIONS = [
  `CREATE TABLE todos (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     title TEXT NOT NULL,
     done INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE feedback (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     message TEXT NOT NULL,
     email TEXT,
     page TEXT NOT NULL,
     app_version TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'notified', 'done')),
     slack_ts TEXT,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE outbox (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     feedback_id INTEGER REFERENCES feedback(id),
     text TEXT NOT NULL,
     attempts INTEGER NOT NULL DEFAULT 0,
     next_attempt_at INTEGER NOT NULL,
     sent_at INTEGER
   );
   CREATE INDEX outbox_unsent ON outbox (next_attempt_at) WHERE sent_at IS NULL;`,
];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = version; i < MIGRATIONS.length; i++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[i]!);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
  return db;
}

export function transaction<T>(db: Db, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
```

`src/outbox.ts`:

```ts
import { transaction, type Db } from './db.ts';

export interface OutboxItem {
  id: number;
  /** null: tin chung của kênh, không thuộc thread nào. */
  feedbackId: number | null;
  text: string;
  attempts: number;
  threadTs: string | null;
}

const BASE_DELAY_MS = 5_000;
const MAX_DELAY_MS = 15 * 60_000;

export function enqueue(db: Db, feedbackId: number | null, text: string, now: number): void {
  db.prepare('INSERT INTO outbox (feedback_id, text, next_attempt_at) VALUES (?, ?, ?)').run(feedbackId, text, now);
}

/** Tin tới hạn tiếp theo. Tin sau của một feedback phải chờ tin trước gửi xong để có thread. */
export function nextDue(db: Db, now: number): OutboxItem | undefined {
  const row = db
    .prepare(
      `SELECT o.id, o.feedback_id AS feedbackId, o.text, o.attempts, f.slack_ts AS threadTs
       FROM outbox o LEFT JOIN feedback f ON f.id = o.feedback_id
       WHERE o.sent_at IS NULL AND o.next_attempt_at <= ?
         AND NOT EXISTS (
           SELECT 1 FROM outbox p
           WHERE p.feedback_id = o.feedback_id AND p.id < o.id AND p.sent_at IS NULL)
       ORDER BY o.id LIMIT 1`,
    )
    .get(now);
  return row as unknown as OutboxItem | undefined;
}

export function markSent(db: Db, item: OutboxItem, ts: string, now: number): void {
  transaction(db, () => {
    db.prepare('UPDATE outbox SET sent_at = ? WHERE id = ?').run(now, item.id);
    if (item.feedbackId !== null && item.threadTs === null) {
      db.prepare(
        `UPDATE feedback SET slack_ts = ?,
           status = CASE status WHEN 'pending' THEN 'notified' ELSE status END
         WHERE id = ?`,
      ).run(ts, item.feedbackId);
    }
  });
}

export function retryDelay(attempts: number, retryAfterMs = 0): number {
  return Math.max(retryAfterMs, Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempts));
}

export function markFailed(db: Db, item: OutboxItem, now: number, retryAfterMs = 0): void {
  db.prepare('UPDATE outbox SET attempts = attempts + 1, next_attempt_at = ? WHERE id = ?').run(
    now + retryDelay(item.attempts, retryAfterMs),
    item.id,
  );
}
```

`src/feedback.ts`:

```ts
import { transaction, type Db } from './db.ts';
import { enqueue } from './outbox.ts';

export interface FeedbackInput {
  message: string;
  email: string | null;
  page: string;
  appVersion: string;
}

/** Dạng trả cho Hermes: cố ý không có email. */
export interface PublicFeedback {
  id: string;
  message: string;
  page: string;
  appVersion: string;
  status: 'pending' | 'notified' | 'done';
  createdAt: string;
}

export const formatId = (id: number): string => `FB-${id}`;

/** Chặn khách chèn <!channel>, mention hay link giả vào tin Slack. */
export const escapeSlack = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function parseFeedback(body: unknown, appVersion: string): FeedbackInput | { error: string } {
  const { message, email, page } = (body ?? {}) as Record<string, unknown>;
  const text = typeof message === 'string' ? message.trim() : '';
  if (text.length < 1 || text.length > 2000) return { error: 'Nội dung phải có từ 1 đến 2000 ký tự' };
  let mail: string | null = null;
  if (email !== undefined && email !== null && email !== '') {
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { error: 'Email không hợp lệ' };
    }
    mail = email;
  }
  return { message: text, email: mail, page: typeof page === 'string' ? page.slice(0, 200) : '/', appVersion };
}

/** Feedback và tin Slack được ghi cùng transaction nên không thể có cái này mà thiếu cái kia. */
export function createFeedback(db: Db, input: FeedbackInput, now: number): number {
  return transaction(db, () => {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO feedback (message, email, page, app_version, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(input.message, input.email, input.page, input.appVersion, now);
    const id = Number(lastInsertRowid);
    const quote = escapeSlack(input.message).replace(/^/gm, '> ');
    enqueue(
      db,
      id,
      `*${formatId(id)}* · feedback mới\n${quote}\nTrang: ${escapeSlack(input.page)} · Bản: ${escapeSlack(input.appVersion)}`,
      now,
    );
    return id;
  });
}

export function getFeedback(db: Db, id: number): PublicFeedback | undefined {
  const row = db
    .prepare('SELECT id, message, page, app_version AS appVersion, status, created_at AS createdAt FROM feedback WHERE id = ?')
    .get(id) as (Omit<PublicFeedback, 'id' | 'createdAt'> & { id: number; createdAt: number }) | undefined;
  return row && { ...row, id: formatId(row.id), createdAt: new Date(row.createdAt).toISOString() };
}

/** Đánh dấu đã deploy và xếp tin báo. Gọi lại nhiều lần không báo trùng. */
export function completeFeedback(db: Db, ids: number[], version: string, now: number): string[] {
  return transaction(db, () => {
    const update = db.prepare("UPDATE feedback SET status = 'done' WHERE id = ? AND status <> 'done'");
    const completed = ids.filter((id) => update.run(id).changes > 0);
    for (const id of completed) enqueue(db, id, `*${formatId(id)}* đã deploy · bản ${escapeSlack(version)}`, now);
    return completed.map(formatId);
  });
}
```

- [ ] **Step 4: Chạy test và type-check**

Run: `node --test test/feedback.test.ts && npm run lint`
Expected: 8 test PASS, `tsc` không báo lỗi.

- [ ] **Step 5: Commit**

```bash
git add src/db.ts src/outbox.ts src/feedback.ts test/feedback.test.ts
git commit -m "feat: store feedback with a transactional Slack outbox" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 3: Gửi Slack

**Files:**
- Create: `src/slack.ts`, `src/notifier.ts`
- Test: `test/notifier.test.ts`

**Interfaces:**
- Consumes: `nextDue`, `markSent`, `markFailed`, `createFeedback`, `completeFeedback`, `getFeedback`, `openDb` từ Task 2.
- Produces: `createSlack({ apiUrl, token, channel }): PostMessage`, `SlackError.retryAfterMs`, `createNotifier(db, post, now?): Notifier` với `tick()`, `start(intervalMs?)`, `stop()`.

- [ ] **Step 1: Viết test**

`test/notifier.test.ts`:

```ts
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
```

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `node --test test/notifier.test.ts`
Expected: FAIL, `ERR_MODULE_NOT_FOUND` cho `src/notifier.ts`.

- [ ] **Step 3: Viết code**

`src/slack.ts`:

```ts
export class SlackError extends Error {
  readonly retryAfterMs: number;
  constructor(message: string, retryAfterMs = 0) {
    super(message);
    this.retryAfterMs = retryAfterMs;
  }
}

/** Gửi tin và trả về ts của tin đó. */
export type PostMessage = (text: string, threadTs: string | null) => Promise<string>;

export function createSlack(options: { apiUrl: string; token: string; channel: string }): PostMessage {
  return async (text, threadTs) => {
    const response = await fetch(`${options.apiUrl}/chat.postMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', authorization: `Bearer ${options.token}` },
      body: JSON.stringify({
        channel: options.channel,
        text,
        unfurl_links: false,
        unfurl_media: false,
        ...(threadTs ? { thread_ts: threadTs } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new SlackError(`HTTP ${response.status}`, (Number(response.headers.get('retry-after')) || 0) * 1000);
    }
    const body = (await response.json()) as { ok: boolean; ts?: string; error?: string };
    if (!body.ok || !body.ts) throw new SlackError(body.error ?? 'unknown_error');
    return body.ts;
  };
}
```

`src/notifier.ts`:

```ts
import type { Db } from './db.ts';
import { markFailed, markSent, nextDue } from './outbox.ts';
import { SlackError, type PostMessage } from './slack.ts';

export interface Notifier {
  /** Gửi mọi tin tới hạn. */
  tick(): Promise<void>;
  start(intervalMs?: number): void;
  stop(): void;
}

export function createNotifier(db: Db, post: PostMessage, now: () => number = Date.now): Notifier {
  let running = false;
  let timer: NodeJS.Timeout | undefined;

  async function tick(): Promise<void> {
    if (running) return;
    running = true;
    try {
      for (let item = nextDue(db, now()); item; item = nextDue(db, now())) {
        let ts: string;
        try {
          ts = await post(item.text, item.threadTs);
        } catch (error) {
          markFailed(db, item, now(), error instanceof SlackError ? error.retryAfterMs : 0);
          console.error(`Gửi Slack lỗi, tin ${item.id}, lần ${item.attempts + 1}: ${(error as Error).message}`);
          continue;
        }
        markSent(db, item, ts, now());
      }
    } finally {
      running = false;
    }
  }

  return {
    tick,
    start(intervalMs = 2_000) {
      timer ??= setInterval(() => {
        tick().catch((error) => console.error('Notifier lỗi:', error));
      }, intervalMs);
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}
```

- [ ] **Step 4: Chạy test và type-check**

Run: `node --test test/notifier.test.ts && npm run lint`
Expected: 4 test PASS, `tsc` không báo lỗi.

- [ ] **Step 5: Commit**

```bash
git add src/slack.ts src/notifier.ts test/notifier.test.ts
git commit -m "feat: deliver outbox messages to Slack with retries" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 4: API HTTP

**Files:**
- Create: `src/release.ts`, `src/todos.ts`, `src/app.ts`
- Test: `test/app.test.ts`

**Interfaces:**
- Consumes: các hàm của Task 2.
- Produces: `loadRelease(path): Release` với `Release = { version: string; feedbackIds: number[] }`; `createApp({ db, hermesToken, deployerToken, release, now? }): Express`.
- `POST /internal/releases` nhận `{ "status": "success" }` hoặc `{ "status": "failed", "version": "<bản hỏng>" }`.

- [ ] **Step 1: Viết test**

`test/app.test.ts`:

```ts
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
  const call = (method: string, path: string, body?: unknown, token?: string) =>
    fetch(base + path, {
      method,
      headers: {
        connection: 'close',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { db, call };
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
```

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `node --test test/app.test.ts`
Expected: FAIL, `ERR_MODULE_NOT_FOUND` cho `src/app.ts`.

- [ ] **Step 3: Viết code**

`src/release.ts`:

```ts
import { readFileSync } from 'node:fs';

export interface Release {
  version: string;
  feedbackIds: number[];
}

/** release.json do CI tạo trong image. Không có file nghĩa là đang chạy ở máy dev. */
export function loadRelease(path: string): Release {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 'dev', feedbackIds: [] };
    throw error;
  }
  const data = JSON.parse(raw) as Partial<Release>;
  const ids = data.feedbackIds;
  if (typeof data.version !== 'string' || !Array.isArray(ids) || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) {
    throw new Error(`${path} sai định dạng`);
  }
  return { version: data.version, feedbackIds: ids };
}
```

`src/todos.ts`:

```ts
import type { Db } from './db.ts';

export interface Todo {
  id: number;
  title: string;
  done: boolean;
}

const toTodo = (row: unknown): Todo => {
  const { id, title, done } = row as { id: number; title: string; done: number };
  return { id, title, done: done === 1 };
};

export function listTodos(db: Db): Todo[] {
  return db.prepare('SELECT id, title, done FROM todos ORDER BY id').all().map(toTodo);
}

export function addTodo(db: Db, title: string, now: number): Todo {
  return toTodo(db.prepare('INSERT INTO todos (title, created_at) VALUES (?, ?) RETURNING id, title, done').get(title, now));
}

export function setDone(db: Db, id: number, done: boolean): Todo | undefined {
  const row = db.prepare('UPDATE todos SET done = ? WHERE id = ? RETURNING id, title, done').get(done ? 1 : 0, id);
  return row && toTodo(row);
}

export function deleteTodo(db: Db, id: number): boolean {
  return db.prepare('DELETE FROM todos WHERE id = ?').run(id).changes > 0;
}
```

`src/app.ts`:

```ts
import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Db } from './db.ts';
import { completeFeedback, createFeedback, escapeSlack, formatId, getFeedback, parseFeedback } from './feedback.ts';
import { enqueue } from './outbox.ts';
import type { Release } from './release.ts';
import { addTodo, deleteTodo, listTodos, setDone } from './todos.ts';

export interface AppOptions {
  db: Db;
  hermesToken: string;
  deployerToken: string;
  release: Release;
  now?: () => number;
}

const digest = (value: string) => createHash('sha256').update(value).digest();

function requireToken(token: string): RequestHandler {
  const expected = digest(`Bearer ${token}`);
  return (req, res, next) => {
    if (timingSafeEqual(digest(req.headers.authorization ?? ''), expected)) next();
    else res.status(401).json({ error: 'Không có quyền' });
  };
}

function parseId(value: unknown): number | undefined {
  const id = typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(id) ? id : undefined;
}

const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  const status = Number(error?.status);
  if (status >= 400 && status < 500) {
    res.status(status).json({ error: 'Request không hợp lệ' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Lỗi máy chủ' });
};

export function createApp({ db, hermesToken, deployerToken, release, now = Date.now }: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  app.use(express.json({ limit: '16kb' }));

  app.get('/health', (_req, res) => {
    db.prepare('SELECT count(*) FROM feedback').get();
    res.json({ status: 'ok', version: release.version });
  });

  app.get('/api/todos', (_req, res) => {
    res.json(listTodos(db));
  });

  app.post('/api/todos', (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (title.length < 1 || title.length > 200) {
      res.status(400).json({ error: 'Tên việc phải có từ 1 đến 200 ký tự' });
      return;
    }
    res.status(201).json(addTodo(db, title, now()));
  });

  app.patch('/api/todos/:id', (req, res) => {
    if (typeof req.body?.done !== 'boolean') {
      res.status(400).json({ error: 'done phải là true hoặc false' });
      return;
    }
    const id = parseId(req.params.id);
    const todo = id && setDone(db, id, req.body.done);
    if (todo) res.json(todo);
    else res.status(404).json({ error: 'Không tìm thấy' });
  });

  app.delete('/api/todos/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (id && deleteTodo(db, id)) res.status(204).end();
    else res.status(404).json({ error: 'Không tìm thấy' });
  });

  const feedbackLimit = rateLimit({
    windowMs: 60_000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Bạn gửi quá nhanh, hãy thử lại sau một phút' },
  });

  app.post('/api/feedback', feedbackLimit, (req, res) => {
    const input = parseFeedback(req.body, release.version);
    if ('error' in input) {
      res.status(400).json(input);
      return;
    }
    res.status(201).json({ id: formatId(createFeedback(db, input, now())) });
  });

  app.get('/internal/feedback/:id', requireToken(hermesToken), (req, res) => {
    const id = parseId(req.params.id);
    const feedback = id && getFeedback(db, id);
    if (feedback) res.json(feedback);
    else res.status(404).json({ error: 'Không tìm thấy' });
  });

  app.post('/internal/releases', requireToken(deployerToken), (req, res) => {
    const { status, version } = (req.body ?? {}) as Record<string, unknown>;
    if (status === 'success') {
      res.json({ completed: completeFeedback(db, release.feedbackIds, release.version, now()) });
    } else if (status === 'failed' && typeof version === 'string' && version.length > 0 && version.length <= 200) {
      // Lúc này deployer đã quay lại image cũ, nên app đang trả lời là bản cũ.
      enqueue(db, null, `Deploy bản ${escapeSlack(version)} thất bại. Đang chạy lại bản ${escapeSlack(release.version)}.`, now());
      res.json({ completed: [] });
    } else {
      res.status(400).json({ error: 'status phải là success, hoặc failed kèm version' });
    }
  });

  app.use(handleError);
  return app;
}
```

- [ ] **Step 4: Chạy test và type-check**

Run: `node --test test/app.test.ts && npm run lint`
Expected: 8 test PASS, `tsc` không báo lỗi.

- [ ] **Step 5: Commit**

```bash
git add src/release.ts src/todos.ts src/app.ts test/app.test.ts
git commit -m "feat: add todo, feedback and internal APIs" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 5: Giao diện và khởi động

**Files:**
- Create: `src/server.ts`, `scripts/fake-slack.ts`, `public/index.html`, `public/style.css`, `public/main.js`

**Interfaces:**
- Consumes: `loadConfig`, `loadRelease`, `openDb`, `createSlack`, `createNotifier`, `createApp`.
- Produces: `npm start`, `npm run dev`, `npm run fake-slack`.

- [ ] **Step 1: Viết server và Slack giả**

`src/server.ts`:

```ts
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
```

`scripts/fake-slack.ts`:

```ts
// Slack giả cho máy dev: in tin nhận được ra terminal.
import { createServer } from 'node:http';

let count = 0;
createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const { text, thread_ts } = JSON.parse(raw || '{}') as { text?: string; thread_ts?: string };
  const ts = `${++count}.000`;
  console.log(`\n[ts ${ts}${thread_ts ? `, trả lời thread ${thread_ts}` : ''}]\n${text}`);
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, ts }));
}).listen(4000, '127.0.0.1', () => console.log('Slack giả ở http://127.0.0.1:4000/api'));
```

- [ ] **Step 2: Viết giao diện**

Tên việc do người dùng nhập, nên chỉ dùng `textContent`, không dùng `innerHTML`.

`public/index.html`:

```html
<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Việc cần làm</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  <main>
    <h1>Việc cần làm</h1>
    <form id="add">
      <label for="title">Việc mới</label>
      <div class="line"><input id="title" maxlength="200" required autocomplete="off"><button>Thêm</button></div>
    </form>
    <ul id="todos"></ul>
    <p id="empty" hidden>Chưa có việc nào.</p>
    <p id="error" role="alert"></p>

    <section>
      <h2>Góp ý cho chúng tôi</h2>
      <form id="feedback">
        <label for="message">Bạn gặp lỗi gì hoặc muốn cải thiện điều gì?</label>
        <textarea id="message" rows="4" maxlength="2000" required></textarea>
        <label for="email">Email (không bắt buộc)</label>
        <input id="email" type="email" maxlength="254" autocomplete="email">
        <button>Gửi góp ý</button>
        <p id="result" role="status"></p>
      </form>
    </section>
  </main>
  <script type="module" src="/main.js"></script>
</body>
</html>
```

`public/style.css`:

```css
:root { color-scheme: light dark; --line: light-dark(#c9ced8, #444b5a); --accent: light-dark(#1240e0, #93a9ff); --on-accent: light-dark(#fff, #0a0d18); }
* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 640px; margin: auto; padding: 32px 16px; }
h1 { margin: 0 0 16px; }
section { margin-top: 40px; padding-top: 16px; border-top: 1px solid var(--line); }
label { display: block; margin: 12px 0 4px; }
input:not([type=checkbox]), textarea { width: 100%; padding: 10px; font: inherit; border: 1px solid var(--line); border-radius: 6px; }
button { min-height: 44px; padding: 0 16px; font: inherit; border: 0; border-radius: 6px; background: var(--accent); color: var(--on-accent); cursor: pointer; }
button:disabled { opacity: .5; }
.line { display: flex; gap: 8px; }
ul { list-style: none; margin: 16px 0; padding: 0; }
li { display: flex; align-items: center; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--line); }
li label { flex: 1; min-width: 0; margin: 0; overflow-wrap: anywhere; }
li input { width: 20px; height: 20px; margin-right: 8px; vertical-align: middle; }
li input:checked + span { text-decoration: line-through; opacity: .6; }
li button { background: none; color: inherit; border: 1px solid var(--line); }
#feedback button { margin-top: 12px; }
#error { color: light-dark(#b3261e, #ff9c92); }
```

`public/main.js`:

```js
const $ = (id) => document.getElementById(id);

async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? 'Có lỗi xảy ra, hãy thử lại');
  return data;
}

function row(todo) {
  const li = document.createElement('li');
  const label = document.createElement('label');
  const check = Object.assign(document.createElement('input'), { type: 'checkbox', checked: todo.done });
  const title = Object.assign(document.createElement('span'), { textContent: todo.title });
  const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Xoá' });
  remove.setAttribute('aria-label', `Xoá ${todo.title}`);
  check.addEventListener('change', () => run(() => api('PATCH', `/api/todos/${todo.id}`, { done: check.checked })));
  remove.addEventListener('click', () => run(() => api('DELETE', `/api/todos/${todo.id}`)));
  label.append(check, title);
  li.append(label, remove);
  return li;
}

async function run(action) {
  $('error').textContent = '';
  try {
    await action();
  } catch (error) {
    $('error').textContent = error.message;
  }
  try {
    const todos = await api('GET', '/api/todos');
    $('todos').replaceChildren(...todos.map(row));
    $('empty').hidden = todos.length > 0;
  } catch (error) {
    $('error').textContent = error.message;
  }
}

$('add').addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    await api('POST', '/api/todos', { title: $('title').value });
    $('title').value = '';
  });
});

$('feedback').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.target.querySelector('button');
  button.disabled = true;
  try {
    const { id } = await api('POST', '/api/feedback', {
      message: $('message').value,
      email: $('email').value,
      page: location.pathname,
    });
    event.target.reset();
    $('result').textContent = `Cảm ơn bạn. Mã góp ý: ${id}`;
  } catch (error) {
    $('result').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

run(() => {});
```

- [ ] **Step 3: Chạy toàn bộ kiểm tra**

Run: `npm run lint && npm test`
Expected: `tsc` không báo lỗi, 23 test PASS.

- [ ] **Step 4: Chạy thử với Slack giả**

Chạy `npm run fake-slack` và `npm run dev` ở hai terminal, rồi:

```bash
curl -s http://127.0.0.1:3000/health
curl -s -X POST http://127.0.0.1:3000/api/feedback -H 'content-type: application/json' -d '{"message":"Nút xoá hỏng <!channel>","page":"/"}'
sleep 3
curl -s http://127.0.0.1:3000/internal/feedback/1 -H 'authorization: Bearer dev-hermes-token'
```

Expected: `{"status":"ok","version":"dev"}`; `{"id":"FB-1"}`; bản ghi có `"status":"notified"` và không có `email`. Terminal Slack giả in tin FB-1 với `&lt;!channel&gt;`.

- [ ] **Step 5: Kiểm tra giao diện**

Mở http://127.0.0.1:3000. Thêm ba việc, đánh dấu một việc, xoá việc ở giữa: đúng việc đó biến mất. Gửi góp ý: hiện mã góp ý và tin xuất hiện ở terminal Slack giả.

- [ ] **Step 6: Kiểm tra lỗi cấu hình**

Run: `env -i PATH="$PATH" node src/server.ts`
Expected: dừng với `Thiếu biến môi trường: DATABASE_PATH, SLACK_FEEDBACK_BOT_TOKEN, SLACK_FEEDBACK_CHANNEL_ID, INTERNAL_HERMES_TOKEN, INTERNAL_DEPLOYER_TOKEN`.

- [ ] **Step 7: Commit**

```bash
git add src/server.ts scripts/fake-slack.ts public
git commit -m "feat: add web UI and local fake Slack" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```
