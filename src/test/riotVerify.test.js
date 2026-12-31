// SPEC 6-193: Riot 소유권 확인용 public/riot.txt — 코드 한 줄만, SPA 라우팅·헤더·Functions에 가로채이지 않는다
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { route } from '../prerender/handler.js';

const CODE = '4a64b77f-f179-45a5-881b-6b39c7fe6ddf';

test('public/riot.txt는 코드 한 줄만 — 앞뒤 공백·개행·다른 글자 없음', () => {
  expect(readFileSync('public/riot.txt', 'utf8')).toBe(CODE);
});

test('/riot.txt는 SPA 예외에 걸리지 않는다 — _redirects 없음, _headers 규칙 없음, Functions 범위 밖', () => {
  expect(existsSync('public/_redirects')).toBe(false);
  const headers = readFileSync('public/_headers', 'utf8');
  const sources = headers.split('\n').filter((l) => l.trim() && !/^\s/.test(l) && !l.trim().startsWith('#')).map((l) => l.trim());
  for (const s of sources) {
    const re = new RegExp(`^${s.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/:[A-Za-z]\w*/g, '[^/]+')}$`);
    expect(re.test('/riot.txt'), s).toBe(false);
  }
  // [6-207] Functions는 /* 전체로 넓혔고 /riot.txt는 exclude로 뺀다. 함수까지 와도 파일 그대로(텍스트라 404로 바꾸지 않는다)
  expect(JSON.parse(readFileSync('public/_routes.json', 'utf8')).exclude).toContain('/riot.txt');
  expect(route('/riot.txt')).toEqual({ kind: 'unknown' });
});
