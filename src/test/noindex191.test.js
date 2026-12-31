// SPEC 6-191: 비공개·작성 화면 noindex 보강 — public/_headers의 X-Robots-Tag, robots.txt는 /admin·/me만 막는다
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { route } from '../prerender/handler.js';

/** _headers를 Cloudflare Pages 방식으로 읽는다: 주소 줄 다음의 들여쓴 줄이 그 주소의 헤더. `*`는 아무 글자(빗금 포함), `:이름`은 빗금 없는 한 칸 */
function parseHeaders(text) {
  const rules = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (/^\s/.test(line)) {
      const [name, ...rest] = line.trim().split(':');
      rules.at(-1).headers.push([name.trim().toLowerCase(), rest.join(':').trim()]);
    } else {
      const source = line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/:[A-Za-z]\w*/g, '[^/]+');
      rules.push({ pattern: line.trim(), re: new RegExp(`^${source}$`), headers: [] });
    }
  }
  return rules;
}
const RULES = parseHeaders(readFileSync('public/_headers', 'utf8'));
const robotsTag = (path) => RULES.filter((r) => r.re.test(path)).flatMap((r) => r.headers).find(([n]) => n === 'x-robots-tag')?.[1] ?? null;

const PRIVATE = [
  '/board/new', '/board/12/edit', '/matchup/new', '/me', '/me/settings', '/me/builds/3/edit', '/me/proposals/4/edit',
  '/login', '/welcome', '/admin', '/admin/members/abc', '/admin/builds/9/history', '/notifications', '/following', '/lists', '/inquiries',
  '/u/abc', '/matchup/missing', '/requests', // [6-203] 상대법 요청 목록
];
const PUBLIC = [
  '/', '/champion/Darius', '/champion/Mordekaiser/counter/Volibear', '/builds', '/board', '/board/12', '/influencers', '/privacy', '/terms',
  '/sitemap.xml', '/robots.txt', '/version.json', '/go.html', '/go', '/sw.js', '/index.html', '/manifest.json', '/offline.html',
  '/assets/index-abc123.js', '/icons/icon-192.png', '/og/share.png', '/titles/x.png', '/favicon.ico',
  '/member', '/users', '/lists-old', '/meta', '/administrator', '/boards/new',
];

test('비공개·작성 화면 주소에는 _headers가 X-Robots-Tag: noindex를 붙인다', () => {
  for (const p of PRIVATE) expect(robotsTag(p), p).toBe('noindex');
});

test('공개 화면·정적 파일에는 _headers의 noindex가 붙지 않는다', () => {
  for (const p of PUBLIC) expect(robotsTag(p), p).toBeNull();
});

test('_headers 규칙은 홈·/champion/*(Functions가 정함)과 겹치지 않는다 — 작성·수정 화면 noindex는 Functions가 그대로 붙인다', () => {
  // [6-207] Functions는 /* 전체 — 대신 _headers의 noindex 주소는 모두 _routes.json exclude로 빼서 Functions를 거치지 않게 한다 (아래 테스트)
  for (const rule of RULES) {
    for (const p of ['/', '/champion/Darius', '/champion/A/counter/B', '/champion/A/counter/B/build/15/edit', '/champion/A/counter/B/build/new', '/champion/A/counter/B/edit', '/champion/A/propose']) {
      if (rule.headers.some(([n]) => n === 'x-robots-tag')) expect(rule.re.test(p), `${rule.pattern} ${p}`).toBe(false);
    }
  }
  for (const p of ['/champion/A/counter/B/build/15/edit', '/champion/A/counter/B/build/new', '/champion/A/counter/B/edit', '/champion/A/propose']) {
    expect(route(p), p).toEqual({ kind: 'form' });
  }
  expect(JSON.parse(readFileSync('public/_routes.json', 'utf8')).include).toEqual(['/*']); // [6-207]
});

test('[6-207] noindex가 붙는 비공개 화면은 Functions 밖(_routes.json exclude)이라 _headers가 그대로 붙거나, 함수가 같은 noindex를 붙인다', () => {
  const { exclude } = JSON.parse(readFileSync('public/_routes.json', 'utf8'));
  const excluded = (p) => route(p).noindex === true || exclude.some((e) => (e.endsWith('/*') ? p.startsWith(e.slice(0, -1)) : p === e));
  for (const p of PRIVATE) expect(excluded(p), p).toBe(true);
  for (const rule of RULES.filter((r) => r.headers.some(([n]) => n === 'x-robots-tag'))) {
    expect(excluded(rule.pattern.replace(/\*/g, 'x').replace(/:[A-Za-z]\w*/g, 'x')), rule.pattern).toBe(true);
  }
  // 원본 HTML에 본문이 들어가야 하는 공개 화면은 exclude에 없다 (Cloudflare의 /x/*는 /x도 잡으므로 /board/* 같은 규칙은 쓰지 않는다)
  for (const p of ['/board', '/builds', '/influencers', '/about', '/privacy']) {
    expect(exclude.some((e) => e === p || (e.endsWith('/*') && (p + '/').startsWith(e.slice(0, -1)))), p).toBe(false);
  }
});

test('robots.txt는 /admin·/me만 막고, noindex를 읽어야 하는 주소는 막지 않는다', () => {
  const robots = readFileSync('public/robots.txt', 'utf8');
  const disallow = [...robots.matchAll(/^Disallow:\s*(\S+)\s*$/gm)].map((m) => m[1]);
  expect(disallow).toEqual(['/admin', '/me']);
  for (const p of ['/login', '/welcome', '/notifications', '/following', '/lists', '/inquiries', '/matchup/new', '/board/new']) {
    expect(disallow.some((d) => p.startsWith(d)), p).toBe(false);
  }
});
