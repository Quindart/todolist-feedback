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
