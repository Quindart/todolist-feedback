import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Todo } from '../src/api.ts';
import { App } from '../src/App.tsx';

let todos: Todo[];
let calls: { route: string; body: unknown }[];
/** Đặt để request ghi tiếp theo trả lỗi. */
let failure: Response | undefined;

const json = (body: unknown, status = 200) => Response.json(body, { status });

beforeEach(() => {
  // Đã xoá việc id 1, nên id không trùng với vị trí trong danh sách.
  todos = [{ id: 2, title: 'Mua sữa', done: false }, { id: 5, title: 'Đọc sách', done: false }];
  calls = [];
  failure = undefined;
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET') return json(todos);
    const text = await request.text();
    const body = text ? JSON.parse(text) : undefined;
    calls.push({ route: `${request.method} ${pathname}`, body });
    if (failure) return failure;
    if (pathname === '/api/feedback') return json({ id: 'FB-7' }, 201);
    const id = Number(pathname.split('/').at(-1));
    if (request.method === 'DELETE') {
      todos = todos.filter((todo) => todo.id !== id);
      return new Response(null, { status: 204 });
    }
    if (request.method === 'PATCH') {
      todos = todos.map((todo) => (todo.id === id ? { ...todo, ...body } : todo));
      return json(todos.find((todo) => todo.id === id));
    }
    todos = [...todos, { id: 6, title: body.title, done: false }];
    return json(todos.at(-1), 201);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open() {
  render(<App />);
  await screen.findByText('Mua sữa');
  return userEvent.setup();
}

test('có header, footer và hai khung riêng', async () => {
  await open();
  expect(within(screen.getByRole('banner')).getByRole('heading', { level: 1 }).textContent).toBe('Việc cần làm');
  expect(within(screen.getByRole('contentinfo')).getByRole('link').getAttribute('href')).toBe('#feedback');
  expect(document.querySelectorAll('main > section.card')).toHaveLength(2);
  expect(document.querySelector('main > section:last-child #feedback')).not.toBeNull();
});

test('xoá đúng việc được chọn theo id (FB-3)', async () => {
  const user = await open();
  await user.click(screen.getByRole('button', { name: 'Xoá Mua sữa' }));
  await waitFor(() => expect(screen.queryByText('Mua sữa')).toBeNull());
  expect(calls).toEqual([{ route: 'DELETE /api/todos/2', body: undefined }]);
  expect(screen.getByText('Đọc sách')).toBeTruthy();
});

test('thêm việc rồi xoá trắng ô nhập', async () => {
  const user = await open();
  const input = screen.getByLabelText<HTMLInputElement>('Việc mới');
  await user.type(input, 'Tập chạy{Enter}');
  await screen.findByText('Tập chạy');
  expect(calls).toEqual([{ route: 'POST /api/todos', body: { title: 'Tập chạy' } }]);
  expect(input.value).toBe('');
});

test('đánh dấu xong', async () => {
  const user = await open();
  await user.click(screen.getByRole('checkbox', { name: 'Đọc sách' }));
  await waitFor(() => expect(calls).toEqual([{ route: 'PATCH /api/todos/5', body: { done: true } }]));
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Đọc sách' }).checked).toBe(true);
});

test('đánh dấu lỗi thì trở lại như cũ và báo lỗi', async () => {
  const user = await open();
  failure = json({ error: 'Không tìm thấy' }, 404);
  await user.click(screen.getByRole('checkbox', { name: 'Đọc sách' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Không tìm thấy'));
  await waitFor(() => expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Đọc sách' }).checked).toBe(false));
});

test('sửa tên việc (FB-6)', async () => {
  const user = await open();
  await user.click(screen.getByRole('button', { name: 'Sửa Đọc sách' }));
  // Tên cũ được bôi đen sẵn nên gõ là thay luôn.
  await user.keyboard('Đọc báo{Enter}');
  await screen.findByText('Đọc báo');
  expect(calls).toEqual([{ route: 'PATCH /api/todos/5', body: { title: 'Đọc báo' } }]);
});

test.each(['Huỷ', 'Escape'])('bỏ sửa bằng %s thì giữ tên cũ và trả focus về nút Sửa', async (way) => {
  const user = await open();
  await user.click(screen.getByRole('button', { name: 'Sửa Đọc sách' }));
  await user.keyboard('Khác');
  if (way === 'Huỷ') await user.click(screen.getByRole('button', { name: 'Huỷ' }));
  else await user.keyboard('{Escape}');
  expect(screen.getByText('Đọc sách')).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Sửa Đọc sách' }));
  expect(calls).toEqual([]);
});

test('gửi góp ý, không gửi email khi để trống', async () => {
  const user = await open();
  const message = screen.getByLabelText<HTMLTextAreaElement>(/Bạn gặp lỗi gì/);
  await user.type(message, 'Nút hỏng');
  await user.click(screen.getByRole('button', { name: 'Gửi góp ý' }));
  await screen.findByText('Cảm ơn bạn. Mã góp ý: FB-7');
  expect(calls).toEqual([{ route: 'POST /api/feedback', body: { message: 'Nút hỏng', page: '/' } }]);
  expect(message.value).toBe('');
});

test('lỗi không phải JSON thì báo chung, giữ nội dung đã gõ', async () => {
  const user = await open();
  failure = new Response('<h1>Bad gateway</h1>', { status: 502 });
  const message = screen.getByLabelText<HTMLTextAreaElement>(/Bạn gặp lỗi gì/);
  await user.type(message, 'Nút hỏng');
  await user.click(screen.getByRole('button', { name: 'Gửi góp ý' }));
  await screen.findByText('Có lỗi xảy ra, hãy thử lại');
  expect(message.value).toBe('Nút hỏng');
});

test('báo khi chưa có việc nào', async () => {
  todos = [];
  render(<App />);
  expect(await screen.findByText('Chưa có việc nào.')).toBeTruthy();
});

test('navbar có tên trang và link tới hai khung (FB-8)', async () => {
  await open();
  const nav = within(screen.getByRole('navigation', { name: 'Điều hướng chính' }));
  expect(nav.getByText('Todolist')).toBeTruthy();
  for (const name of ['Việc cần làm', 'Góp ý']) {
    const href = nav.getByRole('link', { name }).getAttribute('href')!;
    expect(document.querySelector(`main ${href}`)).not.toBeNull();
  }
});
