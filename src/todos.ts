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
