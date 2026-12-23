import { useState, type FormEvent } from 'react';
import { api, messageOf, unwrap } from './api.ts';

export function FeedbackForm() {
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [result, setResult] = useState('');
  const [sending, setSending] = useState(false);

  async function send(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    try {
      const body = { message, email: email || undefined, page: location.pathname };
      const { id } = await unwrap(api.POST('/api/feedback', { body }));
      setMessage('');
      setEmail('');
      setResult(`Cảm ơn bạn. Mã góp ý: ${id}`);
    } catch (error) {
      setResult(messageOf(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card secondary">
      <h2>Góp ý cho chúng tôi</h2>
      <form id="feedback" onSubmit={send}>
        <label htmlFor="message">Bạn gặp lỗi gì hoặc muốn cải thiện điều gì?</label>
        <textarea id="message" rows={4} maxLength={2000} required value={message} onChange={(event) => setMessage(event.target.value)} />
        <label htmlFor="email">Email (không bắt buộc)</label>
        <input id="email" type="email" maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        <button disabled={sending}>Gửi góp ý</button>
        <p id="result" role="status">{result}</p>
      </form>
    </section>
  );
}
