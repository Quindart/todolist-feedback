import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Reply } from './api.ts';
import type { Db } from './db.ts';
import { completeFeedback, createFeedback, escapeSlack, formatId, getFeedback, parseFeedback } from './feedback.ts';
import { enqueue } from './outbox.ts';
import type { Release } from './release.ts';
import { addTodo, deleteTodo, listTodos, updateTodo } from './todos.ts';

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

function parseTitle(value: unknown): string | undefined {
  const title = typeof value === 'string' ? value.trim() : '';
  return title.length >= 1 && title.length <= 200 ? title : undefined;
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
  app.use(express.static(fileURLToPath(new URL('../dist', import.meta.url))));
  app.use(express.json({ limit: '16kb' }));

  app.get('/health', (_req, res: Reply<'getHealth'>) => {
    db.prepare('SELECT count(*) FROM feedback').get();
    res.json({ status: 'ok', version: release.version });
  });

  app.get('/api/todos', (_req, res: Reply<'listTodos'>) => {
    res.json(listTodos(db));
  });

  app.post('/api/todos', (req, res: Reply<'addTodo'>) => {
    const title = parseTitle(req.body?.title);
    if (title === undefined) {
      res.status(400).json({ error: 'Tên việc phải có từ 1 đến 200 ký tự' });
      return;
    }
    res.status(201).json(addTodo(db, title, now()));
  });

  app.patch('/api/todos/:id', (req, res: Reply<'updateTodo'>) => {
    const { title: rawTitle, done } = (req.body ?? {}) as Record<string, unknown>;
    if (rawTitle === undefined && done === undefined) {
      res.status(400).json({ error: 'Cần có title hoặc done' });
      return;
    }
    if (done !== undefined && typeof done !== 'boolean') {
      res.status(400).json({ error: 'done phải là true hoặc false' });
      return;
    }
    const title = parseTitle(rawTitle);
    if (rawTitle !== undefined && title === undefined) {
      res.status(400).json({ error: 'Tên việc phải có từ 1 đến 200 ký tự' });
      return;
    }
    const id = parseId(req.params.id);
    const todo = id && updateTodo(db, id, { title, done });
    if (todo) res.json(todo);
    else res.status(404).json({ error: 'Không tìm thấy' });
  });

  app.delete('/api/todos/:id', (req, res: Reply<'deleteTodo'>) => {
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

  app.post('/api/feedback', feedbackLimit, (req, res: Reply<'sendFeedback'>) => {
    const input = parseFeedback(req.body, release.version);
    if ('error' in input) {
      res.status(400).json(input);
      return;
    }
    res.status(201).json({ id: formatId(createFeedback(db, input, now())) });
  });

  app.get('/internal/feedback/:id', requireToken(hermesToken), (req, res: Reply<'getFeedback'>) => {
    const id = parseId(req.params.id);
    const feedback = id && getFeedback(db, id);
    if (feedback) res.json(feedback);
    else res.status(404).json({ error: 'Không tìm thấy' });
  });

  app.post('/internal/releases', requireToken(deployerToken), (req, res: Reply<'reportRelease'>) => {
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
