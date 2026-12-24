// polish-1 (6-188): 화면 흔들림(CLS) — 꼬리말은 첫 화면 아래에서, 장인 이름 줄 한 줄 고정, 기기 한글 글꼴 폭 맞춤, body 위 여백
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const tokens = readFileSync('src/styles/tokens.css', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
const rule = (selector) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

test('본문 최소 높이 = 화면 − 상단 막대 56 − 안전 영역 (꼬리말이 받는 동안 첫 화면에 보이지 않게)', () => {
  const content = rule('.content');
  expect(content).toContain('min-height: calc(100vh - 56px - env(safe-area-inset-top));');
  expect(content).toContain('min-height: calc(100svh - 56px - env(safe-area-inset-top));');
  expect(content).toContain('flex: 1 0 auto;');
  expect(css).toMatch(/\.topbar \{[^}]*height: calc\(56px \+ env\(safe-area-inset-top\)\);/); // 막대 높이를 바꾸면 위 값도 같이
});

test('장인 이름 줄은 한 줄 고정 (⋮ 메뉴가 줄을 오가지 않게)', () => {
  expect(rule('.inf-hero-top')).toContain('flex-wrap: nowrap;');
  expect(rule('.inf-hero-top .inf-hero-actions')).toContain('flex: none;');
  expect(rule('.inf-hero-top .doc-title')).toContain('overflow-wrap: anywhere;');
});

test('기기 한글 글꼴은 94%로 Pretendard 폭에 맞춘다 (한글만, local만)', () => {
  const face = tokens.slice(tokens.indexOf('@font-face'), tokens.indexOf('}', tokens.indexOf('@font-face')));
  expect(face).toContain("font-family: 'Pretendard Fallback';");
  expect(face).toContain('size-adjust: 94%;');
  expect(face).toContain('U+AC00-D7A3');
  expect(face).not.toMatch(/url\(/);
  expect(tokens).toMatch(/--font-body: 'Pretendard Variable', Pretendard, 'Pretendard Fallback', -apple-system,/);
});

test('「불러오는 중…」 문단 여백 0, 스크롤 막대 자리 고정', () => {
  expect(rule('#root > p')).toContain('margin: 0;');
  expect(css).toMatch(/^html \{[^}]*scrollbar-gutter: stable;/m);
});

test('임시 간격 토큰 --sp-* 없음 (6-189: 4·8 격자 --gap-*만)', () => {
  expect(tokens).not.toMatch(/--sp-\d+\s*:/);
  expect(css).not.toMatch(/var\(--sp-/);
});
