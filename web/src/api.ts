import createClient from 'openapi-fetch';
import type { components, paths } from '../../src/api.gen.ts';

export type Todo = components['schemas']['Todo'];

export const api = createClient<paths>({
  baseUrl: location.origin,
  // Tra fetch ở mỗi lần gọi để test thay được.
  fetch: (request) => globalThis.fetch(request),
});

type Result<T> = { data?: T; error?: unknown; response: Response };

/** Trả về data, hoặc ném lỗi kèm thông báo của server để hiện cho người dùng. */
export async function unwrap<T>(call: Promise<Result<T>>): Promise<T> {
  const { data, error, response } = await call;
  if (!response.ok) {
    const message = (error as { error?: unknown } | undefined)?.error;
    throw new Error(typeof message === 'string' ? message : 'Có lỗi xảy ra, hãy thử lại');
  }
  return data as T;
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
