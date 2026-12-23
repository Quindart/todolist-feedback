import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeRelease } from '../scripts/make-release.ts';

test('gom mã FB trong tiêu đề commit, bỏ trùng', () => {
  const log = 'fix: b (FB-12) (#7)\nfeat: a (#3)\nfix: c (FB-2) (#4)\nfix: lại (FB-12) (#9)\ndocs: nhắc FB-99\n';
  assert.deepEqual(makeRelease('abc', log), { version: 'abc', feedbackIds: [2, 12] });
  assert.deepEqual(makeRelease('abc', ''), { version: 'abc', feedbackIds: [] });
});
