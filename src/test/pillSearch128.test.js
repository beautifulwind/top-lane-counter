import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// 6-128: 알약 검색창의 입력칸은 전역 입력칸 규칙(배경·focus-visible 테두리)에 지지 않고, 알약 모양을 따른다
const css = readFileSync('src/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const body = (selector) => css.split('\n').find((l) => l.startsWith(`${selector} {`)) ?? '';

test('알약 검색창 입력칸: 투명 배경 · 오른쪽 둥근 모양 · 네모 테두리 없음, 전역 규칙보다 높은 우선순위(#)', () => {
  const rule = body('.pill-search input:not(#_)');
  expect(rule).toContain('background: transparent;');
  expect(rule).toContain('border-radius: 0 var(--radius-pill) var(--radius-pill) 0;');
  expect(rule).toContain('outline: 2px solid transparent;');
});

test('초점 표시는 알약 테두리가 한다', () => {
  expect(body('.pill-search:focus-within')).toContain('box-shadow: 0 0 0 1px var(--brand);');
});

test('전역 입력칸 규칙은 그대로', () => {
  expect(css).toContain('textarea, select {\n  background: var(--field);');
  expect(css).toContain(':is(a, button, input, textarea, select, summary, [tabindex]):focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }');
});
