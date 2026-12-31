// SPEC 6-209: 얇은 챔피언 화면 — 공개 상대법이 MIN_COUNTERS_FOR_INDEX개 미만이면 noindex + sitemap 제외 (같은 상수 하나)
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { onRequest } from '../prerender/handler';
import { resetPause } from '../prerender/data';
import { championPage } from '../prerender/html';
import { MIN_COUNTERS_FOR_INDEX, isThinChampion } from '../lib/seoText';
import { buildSitemap } from '../../scripts/sitemap.mjs';

const INDEX = readFileSync('index.html', 'utf8');
const ORIGIN = 'https://topsinbyeongja.com';
const items = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, rank: i + 1, counter_champion: ['Sett', 'Gwen', 'Garen', 'Jax'][i], summary: `요약 ${i}`, top_influencer: false }));
const ok = (v) => ({ ok: true, status: 200, json: async () => v });
const ask = async (path, champion) => {
  const fetch = vi.fn(async (url, init) => {
    if (url.includes('champion_counters_page')) return champion(JSON.parse(init.body).p_champion);
    throw new Error(url);
  });
  const next = vi.fn(async () => new Response(INDEX, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  const res = await onRequest({ request: new Request(`${ORIGIN}${path}`), env: { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }, next, waitUntil: () => {} }, { fetch, caches: undefined });
  return { res, text: await res.text() };
};

beforeEach(() => { resetPause(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

test('기준 상수는 2이고, 수를 모르면(조회 실패) 얇다고 보지 않는다', () => {
  expect(MIN_COUNTERS_FOR_INDEX).toBe(2);
  expect([0, 1].map(isThinChampion)).toEqual([true, true]);
  expect([2, 3, 20].map(isThinChampion)).toEqual([false, false, false]);
  expect([undefined, null, NaN].map(isThinChampion)).toEqual([false, false, false]);
});

test('원본 HTML: 상대법 0개·1개 → noindex, 2개 이상 → 색인 대상 (화면 본문은 개수와 상관없이 같은 모양)', async () => {
  for (const n of [0, 1]) {
    const { res } = await ask('/champion/Fiora', () => ok({ total: n, items: items(n) }));
    expect([n, res.status, res.headers.get('x-robots-tag')]).toEqual([n, 200, 'noindex']);
  }
  for (const n of [2, 3]) {
    const { res } = await ask('/champion/Fiora', () => ok({ total: n, items: items(n) }));
    expect([n, res.status, res.headers.get('x-robots-tag')]).toEqual([n, 200, null]);
  }
});

test('noindex만 달라진다: 상대법 1개 챔피언의 제목·본문은 noindex 여부와 상관없이 그대로', () => {
  const champ = { id: 'Fiora', name: '피오라', title: '결투의 대가' };
  const known = new Map([['Sett', { id: 'Sett', name: '세트', title: 't' }]]);
  const one = championPage(champ, { total: 1, items: items(1) }, known);
  expect(one.noindex).toBe(true);
  expect(one.title).toBe('피오라 상대법·카운터 챔피언 - 탑신병자');
  expect(one.body).toContain('1개');
  expect(one.body).toContain('요약 0');
  expect(one.body).toContain('/champion/Fiora/counter/Sett');
  expect(championPage(champ, { total: 2, items: items(2) }, new Map([...known, ['Gwen', { id: 'Gwen', name: '그웬', title: 't' }]])).noindex).toBe(false);
});

test('조회 실패 → noindex 안 붙고 최소 본문 (색인에서 빠지지 않는다)', async () => {
  const { res, text } = await ask('/champion/Fiora', () => ({ ok: false, status: 500, json: async () => ({}) }));
  expect([res.status, res.headers.get('x-robots-tag')]).toEqual([200, null]);
  expect(text).toContain('목록을 잠시 불러오지 못했습니다'); // 챔피언 화면의 목록 실패 문구(LOAD_FAILED)
  expect(championPage({ id: 'Fiora', name: '피오라', title: 't' }, null, new Map()).noindex).toBe(false);
});

test('sitemap: 상대법 0·1개 챔피언은 빠지고 2개 이상은 들어간다. 상대법 화면은 모두 남는다. 기준은 같은 상수', () => {
  const rows = [
    ['One', 'A'], ['Two', 'A'], ['Two', 'B'], ['Three', 'A'], ['Three', 'B'], ['Three', 'C'],
  ].map(([target_champion, counter_champion]) => ({ target_champion, counter_champion }));
  const made = buildSitemap(rows);
  const locs = [...made.xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1].replace(ORIGIN, ''));
  expect(locs.filter((u) => /^\/champion\/[^/]+$/.test(u))).toEqual(['/champion/Three', '/champion/Two']);
  expect(locs.filter((u) => u.includes('/counter/'))).toHaveLength(6); // 챔피언 화면이 빠져도 상대법 화면은 그대로
  expect(locs).toContain('/champion/One/counter/A');
  expect([made.champions, made.thin]).toEqual([2, 1]);
  // 같은 상수로 두 곳이 일치: sitemap에 있는 챔피언 ⇔ 원본 HTML이 noindex가 아닌 챔피언
  const counts = { One: 1, Two: 2, Three: 3 };
  for (const [id, n] of Object.entries(counts)) {
    expect(locs.includes(`/champion/${id}`)).toBe(!championPage({ id, name: id, title: 't' }, { total: n, items: [] }, new Map()).noindex);
  }
  // 저장소의 대체 sitemap도 같은 규칙: 챔피언 줄마다 상대법 줄이 기준 개수 이상
  const repo = [...readFileSync('public/sitemap.xml', 'utf8').matchAll(/<loc>[^<]*\/champion\/([^/<]+)(\/counter\/[^<]+)?<\/loc>/g)];
  const per = new Map();
  for (const [, id, c] of repo) if (c) per.set(id, (per.get(id) ?? 0) + 1);
  for (const [, id, c] of repo) if (!c) expect(per.get(id) ?? 0).toBeGreaterThanOrEqual(MIN_COUNTERS_FOR_INDEX);
});
