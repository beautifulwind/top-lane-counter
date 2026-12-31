// SPEC 6-142: 검색 노출 — robots.txt·sitemap.xml, 챔피언 화면의 고유 제목·설명, 화면마다 canonical
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppRoutes } from '../App';
import { fakeFetch } from './fakeDdragon';
import { DEFAULT_DESCRIPTION, MIN_COUNTERS_FOR_INDEX, SITE_ORIGIN, canonicalUrl, championSeo, matchupSeo } from '../lib/seo';
import { pageTitle } from '../lib/pageTitle';
import { SITE_SEO_NAME } from '../lib/legal';
import { liveSitemap } from '../../vite.config.js';
import { GUIDE_PATHS, INFO_PATHS, PAGE, buildSitemap, fetchMatchups } from '../../scripts/sitemap.mjs';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); document.head.querySelectorAll('link[rel="canonical"]').forEach((e) => e.remove()); vi.restoreAllMocks(); });

const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const canonical = () => document.head.querySelector('link[rel="canonical"]')?.getAttribute('href');
const description = () => document.head.querySelector('meta[name="description"]')?.getAttribute('content');

test('robots.txt: 비공개 경로를 막고 끝에 sitemap 주소(대표 도메인)를 적는다', () => {
  const robots = readFileSync('public/robots.txt', 'utf8');
  for (const p of ['/admin', '/me']) expect(robots).toContain(`Disallow: ${p}\n`); // 6-191: /login 등은 막지 않고 noindex(_headers)로
  expect(robots).not.toMatch(/Disallow:\s*\/\s*$/m); // 사이트 전체를 막지 않는다
  expect(robots.trim().split('\n').at(-1)).toBe(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);
});

test('sitemap.xml: 홈 + 상대법이 있는 챔피언 + 상대법 화면, canonical과 같은 주소(쿼리 없음), 회원·빌드 주소는 없다', () => {
  const xml = readFileSync('public/sitemap.xml', 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(locs[0]).toBe(`${SITE_ORIGIN}/`);
  expect(new Set(locs).size).toBe(locs.length);
  const matchups = locs.filter((u) => u.includes('/counter/'));
  expect(matchups.length).toBeGreaterThan(100);
  // [6-207] 홈 다음은 정보 페이지 3개
  expect(locs.slice(1, 1 + INFO_PATHS.length)).toEqual(INFO_PATHS.map((p) => `${SITE_ORIGIN}${p}`));
  locs.splice(1, INFO_PATHS.length);
  // [6-208] 그다음은 가이드 글 5편
  expect(locs.slice(1, 1 + GUIDE_PATHS.length)).toEqual(GUIDE_PATHS.map((p) => `${SITE_ORIGIN}${p}`));
  locs.splice(1, GUIDE_PATHS.length);
  for (const u of locs.slice(1)) {
    expect(u).toMatch(new RegExp(`^${SITE_ORIGIN}/champion/[A-Za-z0-9]+(/counter/[A-Za-z0-9]+)?$`));
    expect(canonicalUrl(new URL(u).pathname)).toBe(u);
  }
  // 챔피언 화면은 공개 상대법이 MIN_COUNTERS_FOR_INDEX개 이상인 챔피언만, 빠짐없이 (6-209)
  const per = new Map();
  for (const u of matchups) per.set(u.split('/counter/')[0], (per.get(u.split('/counter/')[0]) ?? 0) + 1);
  expect(locs.slice(1).filter((u) => !u.includes('/counter/'))).toEqual([...per].filter(([, n]) => n >= MIN_COUNTERS_FOR_INDEX).map(([u]) => u));
});

test('사이트맵 만들기: 챔피언은 한 번씩, 이상한 id는 빼고, 1000줄이 넘으면 이어 받는다', async () => {
  const made = buildSitemap([
    { target_champion: 'Fiora', counter_champion: 'Sett' }, { target_champion: 'Fiora', counter_champion: 'Gwen' },
    { target_champion: 'Sett', counter_champion: 'Fiora' }, { target_champion: 'A<b', counter_champion: 'Gwen' },
  ]);
  expect(made).toMatchObject({ champions: 1, thin: 1, matchups: 3 }); // 6-209: Sett(상대법 1개)는 챔피언 화면만 빠지고 상대법 화면은 그대로
  expect(made.xml).toContain(`<loc>${SITE_ORIGIN}/champion/Fiora/counter/Sett</loc>`);
  expect(made.xml).not.toContain('A<b');
  expect(made.xml).toContain(`<loc>${SITE_ORIGIN}/champion/Fiora</loc>`);
  expect(made.xml).not.toContain(`<loc>${SITE_ORIGIN}/champion/Sett</loc>`);
  const row = { target_champion: 'Fiora', counter_champion: 'Sett' };
  const get = vi.fn(async (u) => ({ ok: true, json: async () => (u.includes('offset=0') ? Array(PAGE).fill(row) : [row]) }));
  expect(await fetchMatchups({ url: 'https://db.test', key: 'k', fetch: get })).toHaveLength(PAGE + 1);
  expect(get.mock.calls[0][0]).toContain('status=eq.approved'); // 공개 상대법만
});

test('사이트맵 만들기: 키 없음·오류 응답·0개면 던진다 → 빌드는 성공하고 저장소 파일이 그대로 나간다', async () => {
  await expect(fetchMatchups({})).rejects.toThrow();
  await expect(fetchMatchups({ url: 'u', key: 'k', fetch: async () => ({ ok: false, status: 500 }) })).rejects.toThrow('500');
  await expect(fetchMatchups({ url: 'u', key: 'k', fetch: async () => ({ ok: true, json: async () => [] }) })).rejects.toThrow('0개');
  const root = mkdtempSync(join(tmpdir(), 'sitemap-'));
  const file = join(root, 'sitemap.xml');
  writeFileSync(file, '저장소 파일');
  const logger = { info: vi.fn(), warn: vi.fn() };
  const run = async (make) => {
    const plugin = liveSitemap({ make });
    plugin.configResolved({ root, build: { outDir: '.' }, env: {}, logger });
    await plugin.closeBundle();
    return readFileSync(file, 'utf8');
  };
  expect(await run(async () => { throw new Error('연결 실패'); })).toBe('저장소 파일');
  expect(logger.warn).toHaveBeenCalledTimes(1);
  expect(await run(async () => ({ xml: '새 파일', champions: 1, matchups: 1 }))).toBe('새 파일');
});

test('robots.txt·sitemap.xml은 SPA 대체 규칙에 가려지지 않는다 — public에 정적 파일로 있고 _redirects가 없다', () => {
  const files = readdirSync('public');
  expect(files).toContain('robots.txt');
  expect(files).toContain('sitemap.xml');
  expect(files).not.toContain('_redirects');
});

test('대표 도메인은 src에서 seoText.js 한 곳에서만 정한다', () => {
  const found = [];
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (e.name !== 'test') walk(p); } else if (/\.(js|jsx)$/.test(e.name) && !/\.test\./.test(e.name) && readFileSync(p, 'utf8').includes('topsinbyeongja.com')) found.push(p);
  });
  walk('src');
  expect(found).toEqual(['src/lib/seoText.js']);
});

test('canonical: 도메인 + 경로, 쿼리·해시·끝의 / 는 없다', () => {
  expect(canonicalUrl('/')).toBe('https://topsinbyeongja.com/');
  expect(canonicalUrl('/champion/Garen')).toBe('https://topsinbyeongja.com/champion/Garen');
  expect(canonicalUrl('/champion/Garen/')).toBe('https://topsinbyeongja.com/champion/Garen');
});

test('검색용 제목·설명 문구: 조사, 상대법 수, 상대법 없는 챔피언, 반대 방향 구분', () => {
  expect(championSeo('피오라', 4)).toEqual({
    title: '피오라 상대법·카운터 챔피언',
    description: '롤에서 피오라를 이기는 법을 정리했습니다. 카운터 챔피언 4개와 상대별 룬, 카운터 템, 라인전 공략을 확인할 수 있습니다.',
  });
  expect(championSeo('가렌').description).toContain('롤에서 가렌을 이기는 법을 정리했습니다. 카운터 챔피언과 상대별 룬');
  expect(championSeo('럭스', 0)).toEqual({
    title: '럭스 상대법',
    description: '럭스 상대법은 아직 등록되지 않았습니다. 롤에서 럭스를 이기는 챔피언과 공략을 직접 등록할 수 있습니다.',
  });
  expect(matchupSeo('세트', '피오라')).toEqual({
    title: '세트 vs 피오라 상대법·룬·빌드',
    description: '세트로 피오라를 이기는 법입니다. 룬, 템트리, 스킬 순서와 레벨별 딜교법을 정리했습니다. 두 챔피언의 상성을 확인할 수 있습니다.',
  });
  expect(matchupSeo('피오라', '세트').title).toBe('피오라 vs 세트 상대법·룬·빌드');
  expect(pageTitle('/champion/NoSuch', '문서를 찾을 수 없습니다')).toBe('문서를 찾을 수 없습니다 - 탑신병자');
});

test('index.html의 제목·기본 설명이 SITE_SEO_NAME·DEFAULT_DESCRIPTION과 같다', () => {
  expect(readFileSync('index.html', 'utf8')).toContain(`<title>${SITE_SEO_NAME}</title>`);
  expect(readFileSync('index.html', 'utf8')).toContain(`<meta name="description" content="${DEFAULT_DESCRIPTION}" />`);
});

test('화면: 홈 canonical·기본 설명 → 챔피언 화면 고유 제목·설명·canonical → 쿼리가 붙어도 canonical은 그대로', async () => {
  start('/');
  await screen.findByRole('heading', { level: 1, name: '롤 상대법' });
  await vi.waitFor(() => expect(canonical()).toBe('https://topsinbyeongja.com/'));
  expect(description()).toBe(DEFAULT_DESCRIPTION);
  cleanup();
  start('/champion/Darius?q=quinn&page=2#top');
  await screen.findByRole('heading', { level: 1, name: '다리우스 상대법' });
  await vi.waitFor(() => expect(document.title).toBe('다리우스 상대법·카운터 챔피언 - 탑신병자'));
  expect(canonical()).toBe('https://topsinbyeongja.com/champion/Darius');
  await vi.waitFor(() => expect(description()).toBe(championSeo('다리우스').description)); // 검색 중에는 개수를 넣지 않는다
});

test('화면: 상대법 — h1·부제·제목·설명·canonical, 한 줄 결론은 설명에 없다. 미등록 상대법은 룬·빌드라고 하지 않는다', async () => {
  start('/champion/Darius/counter/Quinn?build=1');
  const h1 = await screen.findByRole('heading', { level: 1, name: '퀸 vs 다리우스 상대법' });
  expect(h1.nextElementSibling.textContent).toBe('퀸으로 다리우스 이기는 법');
  await vi.waitFor(() => expect(document.title).toBe('퀸 vs 다리우스 상대법·룬·빌드 - 탑신병자'));
  await vi.waitFor(() => expect(description()).toBe(matchupSeo('퀸', '다리우스').description));
  expect(canonical()).toBe('https://topsinbyeongja.com/champion/Darius/counter/Quinn');
  expect(description()).not.toContain(document.querySelector('.doc-summary').textContent);
  cleanup();
  start('/champion/Darius/counter/Garen');
  await screen.findByRole('heading', { level: 1, name: '가렌 vs 다리우스 상대법' });
  await vi.waitFor(() => expect(document.title).toBe('가렌 vs 다리우스 상대법 - 탑신병자'));
  await vi.waitFor(() => expect(description()).toBe(DEFAULT_DESCRIPTION));
});
