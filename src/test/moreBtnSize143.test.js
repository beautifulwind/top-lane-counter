// SPEC 6-143 (4): ⋮ 아이콘 글자 16px, 누르는 칸은 --tap-min 그대로, [더보기](.more-btn)는 영향 없음
import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/index.css', 'utf8');

test('⋮ 버튼 글자는 16px, 누르는 칸은 --tap-min 이상', () => {
  expect(css).toMatch(/\.more-menu \.more-btn \{ font-size: var\(--fs-md\); \}/);
  expect(css).toMatch(/\.more-btn \{\s*min-width: var\(--tap-min\); min-height: var\(--tap-min\);/);
});

test('16px 규칙은 .more-menu 안으로만 — [더보기] 버튼(.btn.more-btn)에는 걸리지 않는다', () => {
  expect(css.match(/(^|\n)\.more-btn \{[^}]*font-size: (16px|var\(--fs-md\))/g)).toBeNull();
});
