import { todoPath } from './todo-path.js';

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
  remove.addEventListener('click', () => run(() => api('DELETE', todoPath(todo))));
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
