import { FeedbackForm } from './FeedbackForm.tsx';
import { TodoList } from './TodoList.tsx';

export function App() {
  return (
    <>
      <nav aria-label="Điều hướng chính">
        <div className="wrap">
          <strong>Todolist</strong>
          <a href="#tasks">Việc cần làm</a>
          <a href="#feedback">Góp ý</a>
        </div>
      </nav>
      <header>
        <div className="wrap">
          <h1>Việc cần làm</h1>
          <p>Ghi lại, làm xong, đánh dấu.</p>
        </div>
      </header>
      <main>
        <TodoList />
        <FeedbackForm />
      </main>
      <footer>
        <div className="wrap">
          <span>Todolist · Việc cần làm</span>
          <a href="#feedback">Góp ý cho chúng tôi</a>
        </div>
      </footer>
    </>
  );
}
