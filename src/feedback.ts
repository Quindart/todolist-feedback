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
