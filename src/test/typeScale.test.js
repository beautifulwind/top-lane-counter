// 리뷰 반영 2단계: 글자 위계(페이지 28/32 · 섹션 20 · 카드 18)·섹션 간격 32, 문장 속 링크 밑줄, 제한 중 쓰기 버튼 대비
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const tokens = readFileSync('src/styles/tokens.css', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
const rule = (selector) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const lum = (c) => {
  const [r, g, b] = hex(c).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const token = (name) => tokens.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))[1];

test('글자 단계: 페이지 제목 28(넓은 화면 32) > 섹션 제목 20 > 카드 제목 18, --fs-xl(22)은 그대로', () => {
  expect(tokens).toMatch(/--fs-2xl:\s*28px/);
  expect(tokens).toMatch(/--fs-3xl:\s*32px/);
  expect(tokens).toMatch(/--fs-section:\s*20px/);
  expect(tokens).toMatch(/--fs-xl:\s*22px/);
  expect(tokens).toMatch(/--fw-bold:\s*700/);
  expect(rule('.doc-title')).toContain('font-size: var(--fs-2xl)');
  expect(rule('.section-title')).toContain('font-size: var(--fs-section)');
  for (const sel of ['.build-name', '.sub-head h2', '.sub-head h3']) {
    expect(rule(sel), sel).toMatch(/font-family: var\(--font-body\); font-weight: var\(--fw-bold\); font-size: var\(--fs-lg\)/);
  }
  expect(rule('.brand')).toContain('font-size: var(--fs-lg)'); // 상단 바 사이트 이름 18px
});

test('여백: 페이지 제목 아래 12, 섹션 사이 32', () => {
  expect(tokens).toMatch(/--gap-section:\s*32px/);
  expect(rule('.doc-title')).toContain('margin: 0 0 var(--gap-md)');
  expect(rule('.section')).toContain('margin-top: var(--gap-section)');
});

test('문장 속 링크는 밑줄, 버튼 모양 링크는 제외', () => {
  expect(css).toMatch(/:is\(\.lead, \.hint, \.post-body, \.legal, \.doc-sub[^)]*\) a:not\(\.btn\) \{\s*text-decoration: underline/);
});

test('제한 중 쓰기 버튼: 흐리게(opacity) 대신 회색 바탕 + 보조 글자, 대비 4.5:1 이상 (주황 버튼의 마우스 올림 규칙보다 뒤)', () => {
  expect(css).not.toMatch(/\.is-restricted \[data-write\] \{ opacity/);
  const at = css.indexOf('.app.is-restricted [data-write]:hover');
  expect(at).toBeGreaterThan(css.indexOf('.btn.btn-primary:hover'));
  expect(css.slice(at, css.indexOf('}', at))).toContain('background: var(--raised); border-color: var(--line-hover); color: var(--muted)');
  expect(contrast(token('muted'), token('raised'))).toBeGreaterThan(4.5);
});
