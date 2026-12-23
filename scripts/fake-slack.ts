// Slack giả cho máy dev: in tin nhận được ra terminal.
import { createServer } from 'node:http';

let count = 0;
createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const { text, thread_ts } = JSON.parse(raw || '{}') as { text?: string; thread_ts?: string };
  const ts = `${++count}.000`;
  console.log(`\n[ts ${ts}${thread_ts ? `, trả lời thread ${thread_ts}` : ''}]\n${text}`);
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, ts }));
}).listen(4000, '127.0.0.1', () => console.log('Slack giả ở http://127.0.0.1:4000/api'));
