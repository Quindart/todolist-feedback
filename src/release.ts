import { readFileSync } from 'node:fs';

export interface Release {
  version: string;
  feedbackIds: number[];
}

/** release.json do CI tạo trong image. Không có file nghĩa là đang chạy ở máy dev. */
export function loadRelease(path: string): Release {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 'dev', feedbackIds: [] };
    throw error;
  }
  const data = JSON.parse(raw) as Partial<Release>;
  const ids = data.feedbackIds;
  if (typeof data.version !== 'string' || !Array.isArray(ids) || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) {
    throw new Error(`${path} sai định dạng`);
  }
  return { version: data.version, feedbackIds: ids };
}
