import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Todo } from './api.ts';

interface Props {
  todo: Todo;
  onToggle(done: boolean): void;
  onRename(title: string): Promise<void>;
  onDelete(): void;
}

export function TodoRow({ todo, onToggle, onRename, onDelete }: Props) {
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);

  function cancel() {
    // Nút Sửa phải có lại trên trang thì mới trả focus về được.
    flushSync(() => setEditing(false));
    editButton.current?.focus();
  }

  if (editing) {
    return (
      <li>
        <EditForm
          title={todo.title}
          onCancel={cancel}
          onSave={async (title) => {
            await onRename(title);
            setEditing(false);
          }}
        />
      </li>
    );
  }
  return (
    <li>
      <label>
        <input type="checkbox" checked={todo.done} onChange={(event) => onToggle(event.target.checked)} />
        <span>{todo.title}</span>
      </label>
      <button type="button" ref={editButton} aria-label={`Sửa ${todo.title}`} onClick={() => setEditing(true)}>
        Sửa
      </button>
      <button type="button" aria-label={`Xoá ${todo.title}`} onClick={onDelete}>
        Xoá
      </button>
    </li>
  );
}

interface EditFormProps {
  title: string;
  onSave(title: string): Promise<void>;
  onCancel(): void;
}

function EditForm({ title, onSave, onCancel }: EditFormProps) {
  const [value, setValue] = useState(title);

  function submit(event: FormEvent) {
    event.preventDefault();
    void onSave(value);
  }

  return (
    <form className="line" onSubmit={submit}>
      <input
        aria-label={`Tên mới cho ${title}`}
        maxLength={200}
        required
        autoComplete="off"
        autoFocus
        onFocus={(event) => event.target.select()}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onCancel();
        }}
      />
      <button>Lưu</button>
      <button type="button" onClick={onCancel}>
        Huỷ
      </button>
    </form>
  );
}
