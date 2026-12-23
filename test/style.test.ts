import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../web/src/style.css', import.meta.url), 'utf8');
// Giá trị [sáng, tối] của một biến màu viết dạng light-dark(#hex, #hex).
function color(name: string): string[] {
  const m = css.match(new RegExp(`--${name}: light-dark\\((#\\w+), (#\\w+)\\)`));
  assert.ok(m, `thiếu biến --${name}`);
  return [m[1], m[2]].map((h) => (h.length === 4 ? h.replace(/\w/g, '$&$&') : h));
}
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const luminance = (h: string) => {
  const [r, g, b] = rgb(h).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('nền header và trang dịu mắt, không dùng màu gắt', () => {
  assert.match(css, /header \{ background: var\(--header\)/);
  for (const name of ['header', 'page', 'surface']) {
    for (const hex of color(name)) {
      assert.ok(Math.max(...rgb(hex)) - Math.min(...rgb(hex)) < 0.15, `--${name} ${hex} quá đậm`);
    }
  }
});

test('chữ đủ tương phản ở cả giao diện sáng và tối (WCAG AA)', () => {
  const pairs = [['ink', 'header'], ['ink', 'page'], ['ink', 'surface'], ['accent', 'page'], ['accent', 'surface'], ['on-accent', 'accent']];
  for (const [fg, bg] of pairs) {
    for (const i of [0, 1]) {
      const ratio = contrast(color(fg)[i], color(bg)[i]);
      assert.ok(ratio >= 4.5, `--${fg} trên --${bg}: ${ratio.toFixed(2)}`);
    }
  }
});
