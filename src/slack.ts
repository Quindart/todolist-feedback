export class SlackError extends Error {
  readonly retryAfterMs: number;
  constructor(message: string, retryAfterMs = 0) {
    super(message);
    this.retryAfterMs = retryAfterMs;
  }
}

/** Gửi tin và trả về ts của tin đó. */
export type PostMessage = (text: string, threadTs: string | null) => Promise<string>;

export function createSlack(options: { apiUrl: string; token: string; channel: string }): PostMessage {
  return async (text, threadTs) => {
    const response = await fetch(`${options.apiUrl}/chat.postMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', authorization: `Bearer ${options.token}` },
      body: JSON.stringify({
        channel: options.channel,
        text,
        unfurl_links: false,
        unfurl_media: false,
        ...(threadTs ? { thread_ts: threadTs } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new SlackError(`HTTP ${response.status}`, (Number(response.headers.get('retry-after')) || 0) * 1000);
    }
    const body = (await response.json()) as { ok: boolean; ts?: string; error?: string };
    if (!body.ok || !body.ts) throw new SlackError(body.error ?? 'unknown_error');
    return body.ts;
  };
}
