import { useEffect, useState, type FormEvent } from 'react';
import { api, messageOf, unwrap, type Todo } from './api.ts';
import { TodoRow } from './TodoRow.tsx';

export function TodoList() {
  /** null: chưa tải xong lần đầu. */
  const [todos, setTodos] = useState<Todo[] | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');

  async function reload() {
    try {
      setTodos(await unwrap(api.GET('/api/todos')));
    } catch (error) {
      setError(messageOf(error));
    }
  }

  /** Chạy một thao tác rồi luôn tải lại, để màn hình khớp với server kể cả khi thao tác lỗi. */
  async function run(action: () => Promise<unknown>) {
    setError('');
    try {
      await action();
    } catch (error) {
      setError(messageOf(error));
    }
    await reload();
  }

  useEffect(() => {
    void reload();
  }, []);

  function add(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await unwrap(api.POST('/api/todos', { body: { title } }));
      setTitle('');
    });
  }

  function toggle({ id }: Todo, done: boolean) {
    // Đổi ngay trên màn hình, không chờ mạng.
    setTodos((current) => current && current.map((todo) => (todo.id === id ? { ...todo, done } : todo)));
    void run(() => unwrap(api.PATCH('/api/todos/{id}', { params: { path: { id } }, body: { done } })));
  }

  return (
    <section id="tasks" className="card" aria-label="Danh sách việc">
      <form id="add" onSubmit={add}>
        <label htmlFor="title">Việc mới</label>
        <div className="line">
          <input
            id="title"
            placeholder="Bạn cần làm gì?"
            maxLength={200}
            required
            autoComplete="off"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <button>Thêm</button>
        </div>
      </form>
      <ul id="todos">
        {todos?.map((todo) => (
          <TodoRow
            key={todo.id}
            todo={todo}
            onToggle={(done) => toggle(todo, done)}
            onRename={(title) =>
              run(() => unwrap(api.PATCH('/api/todos/{id}', { params: { path: { id: todo.id } }, body: { title } })))
            }
            onDelete={() => void run(() => unwrap(api.DELETE('/api/todos/{id}', { params: { path: { id: todo.id } } })))}
          />
        ))}
      </ul>
      {todos?.length === 0 && <p id="empty">Chưa có việc nào.</p>}
      <p id="error" role="alert">{error}</p>
    </section>
  );
}
