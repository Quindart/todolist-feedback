import assert from 'node:assert/strict';
import { test } from 'node:test';
import { todoPath } from '../public/todo-path.js';

test('đường dẫn của việc theo id, không theo vị trí trong danh sách', () => {
  // Đã xoá việc id 1 nên việc id 2 đang đứng đầu danh sách.
  const todos = [{ id: 2 }, { id: 5 }];
  assert.deepEqual(todos.map(todoPath), ['/api/todos/2', '/api/todos/5']);
});
