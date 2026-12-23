// Đọc tiêu đề commit từ stdin, in release.json: git log --format=%s | node scripts/make-release.ts <sha>
import { readFileSync } from 'node:fs';
import type { Release } from '../src/release.ts';

export function makeRelease(version: string, subjects: string): Release {
  const ids = [...subjects.matchAll(/\(FB-([1-9]\d{0,8})\)/g)].map((match) => Number(match[1]));
  return { version, feedbackIds: [...new Set(ids)].sort((a, b) => a - b) };
}

if (import.meta.main) {
  const version = process.argv[2];
  if (!version) throw new Error('Thiếu mã commit');
  console.log(JSON.stringify(makeRelease(version, readFileSync(0, 'utf8'))));
}
