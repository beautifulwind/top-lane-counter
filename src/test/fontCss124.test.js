// @vitest-environment node
// 6-124 글꼴 CSS: Black Han Sans 선언에서 woff를 빼고 woff2는 그대로 (글꼴 패키지 모양이 바뀌면 여기서 알아챈다)
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { expect, test } from 'vitest';
import { dropWoffFallback } from '../../vite.config.js';

test('woff 주소만 빠지고 woff2·글자 범위는 그대로', async () => {
  const css = readFileSync('node_modules/@fontsource/black-han-sans/400.css', 'utf8');
  const { css: out } = await postcss([dropWoffFallback()]).process(css, { from: undefined });
  const count = (s, re) => (s.match(re) ?? []).length;
  const faces = count(css, /@font-face/g);
  expect(faces).toBeGreaterThan(0);
  expect(count(out, /\.woff2\) format\('woff2'\)/g)).toBe(faces);
  expect(out).not.toMatch(/\.woff\)/);
  expect(out.match(/unicode-range:[^;]+;/g)).toEqual(css.match(/unicode-range:[^;]+;/g));
});
