export type SlackCall = (method: string, body: object) => Promise<any>;

export function createSlackCall(token: string, apiUrl = 'https://slack.com/api'): SlackCall {
  return async (method, body) => {
    const response = await fetch(`${apiUrl}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!data.ok) throw new Error(`Slack ${method}: ${data.error ?? `HTTP ${response.status}`}`);
    return data;
  };
}

const REFRESH_MS = 10 * 60_000;

/**
 * Nhận lượt bấm nút qua Socket Mode, bot tự nối ra nên không cần mở cổng.
 * Cứ 10 phút nối lại một lần, vì kết nối có thể chết âm thầm khi máy Mac ngủ.
 */
export async function listen(
  callApp: SlackCall,
  onInteraction: (payload: any) => void,
  { retryMs = 1000, signal }: { retryMs?: number; signal?: AbortSignal } = {},
): Promise<void> {
  let failures = 0;
  /** Kết nối gần nhất đã sẵn sàng. */
  let ready: WebSocket | undefined;
  while (!signal?.aborted) {
    let socket: WebSocket | undefined;
    try {
      const { url } = await callApp('apps.connections.open', {});
      const opening = (socket = new WebSocket(url));
      await new Promise<void>((resolve, reject) => {
        const giveUp = setTimeout(() => reject(new Error('Slack không trả lời')), 15_000);
        let refresh: NodeJS.Timeout | undefined;
        opening.addEventListener('message', ({ data }) => {
          const message = JSON.parse(String(data));
          if (message.type === 'hello') {
            console.log('Đã nối Slack');
            failures = 0;
            clearTimeout(giveUp);
            refresh = setTimeout(resolve, REFRESH_MS);
            // Kết nối mới sẵn sàng rồi mới đóng kết nối cũ, để không lỡ lượt bấm nào.
            const old = ready;
            ready = opening;
            old?.close();
          } else if (message.type === 'disconnect') {
            resolve();
          } else if (message.envelope_id) {
            // Slack đòi xác nhận trong 3 giây, nên xác nhận trước rồi mới xử lý.
            opening.send(JSON.stringify({ envelope_id: message.envelope_id }));
            if (message.type === 'interactive') onInteraction(message.payload);
          }
        });
        opening.addEventListener('close', () => {
          clearTimeout(giveUp);
          clearTimeout(refresh);
          resolve();
        });
        opening.addEventListener('error', () => {
          clearTimeout(giveUp);
          clearTimeout(refresh);
          reject(new Error('Mất kết nối Slack'));
        });
      });
    } catch (error) {
      failures++;
      console.error(`Socket Mode lỗi: ${(error as Error).message}`);
    }
    // Chưa từng sẵn sàng thì bỏ. Kết nối đã sẵn sàng được giữ tới khi có cái thay thế.
    if (socket !== ready) socket?.close();
    await new Promise((resolve) => setTimeout(resolve, Math.min(60_000, retryMs * 2 ** failures)));
  }
}
