// SPEC 6-142: 검색 노출 — robots.txt·sitemap.xml, 챔피언 화면의 고유 제목·설명, 화면마다 canonical
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync, readdirSync } from 'node:fs';
import { AppRoutes } from '../App';
import { fakeFetch } from './fakeDdragon';
import { DEFAULT_DESCRIPTION, SITE_ORIGIN, canonicalUrl, pageDescription } from '../lib/seo';
import { pageTitle } from '../lib/pageTitle';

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
  for (const p of ['/admin', '/me', '/login']) expect(robots).toContain(`Disallow: ${p}\n`);
  expect(robots).not.toMatch(/Disallow:\s*\/\s*$/m); // 사이트 전체를 막지 않는다
  expect(robots.trim().split('\n').at(-1)).toBe(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);
});

test('sitemap.xml: 홈 + 챔피언 화면만, 회원·상대법·빌드 상세 주소는 없다', () => {
  const xml = readFileSync('public/sitemap.xml', 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(locs[0]).toBe(`${SITE_ORIGIN}/`);
  expect(locs.length).toBeGreaterThan(150);
  expect(new Set(locs).size).toBe(locs.length);
  for (const u of locs.slice(1)) expect(u).toMatch(new RegExp(`^${SITE_ORIGIN}/champion/[A-Za-z]+$`));
  expect(locs.some((u) => /\/u\/|\/counter|\/build|\/admin|\/me/.test(u))).toBe(false);
});

test('robots.txt·sitemap.xml은 SPA 대체 규칙에 가려지지 않는다 — public에 정적 파일로 있고 _redirects가 없다', () => {
  const files = readdirSync('public');
  expect(files).toContain('robots.txt');
  expect(files).toContain('sitemap.xml');
  expect(files).not.toContain('_redirects');
});

test('대표 도메인은 src에서 seo.js 한 곳에서만 정한다', () => {
  const found = [];
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (e.name !== 'test') walk(p); } else if (/\.(js|jsx)$/.test(e.name) && !/\.test\./.test(e.name) && readFileSync(p, 'utf8').includes('topsinbyeongja.com')) found.push(p);
  });
  walk('src');
  expect(found).toEqual(['src/lib/seo.js']);
});

test('canonical: 도메인 + 경로, 쿼리·해시·끝의 / 는 없다', () => {
  expect(canonicalUrl('/')).toBe('https://topsinbyeongja.com/');
  expect(canonicalUrl('/champion/Garen')).toBe('https://topsinbyeongja.com/champion/Garen');
  expect(canonicalUrl('/champion/Garen/')).toBe('https://topsinbyeongja.com/champion/Garen');
});

test('챔피언 화면 제목·설명 문구, 그 밖의 화면은 기본 설명', () => {
  expect(pageTitle('/champion/Garen', '가렌')).toBe('가렌 상대법·빌드 - 탑신병자');
  expect(pageTitle('/champion/Darius/counter/Quinn', '퀸으로 다리우스 이기는 법')).toBe('퀸으로 다리우스 이기는 법 - 탑신병자'); // 상대법 상세는 그대로
  expect(pageDescription('/champion/Garen', '가렌')).toBe('가렌 상대법·라인전 공략·추천 빌드를 한곳에 모았습니다. 상대 탑 라이너를 이기는 방법을 확인해 주세요.');
  expect(pageDescription('/', '챔피언 선택')).toBe(DEFAULT_DESCRIPTION);
  expect(pageDescription('/board', '게시판')).toBe(DEFAULT_DESCRIPTION);
});

test('index.html의 기본 설명과 DEFAULT_DESCRIPTION이 같다', () => {
  expect(readFileSync('index.html', 'utf8')).toContain(`<meta name="description" content="${DEFAULT_DESCRIPTION}" />`);
});

test('화면: 홈 canonical·기본 설명 → 챔피언 화면 고유 제목·설명·canonical → 쿼리가 붙어도 canonical은 그대로', async () => {
  start('/');
  await screen.findByRole('heading', { level: 1, name: '전체 빌드 둘러보기' });
  await vi.waitFor(() => expect(canonical()).toBe('https://topsinbyeongja.com/'));
  expect(description()).toBe(DEFAULT_DESCRIPTION);
  cleanup();
  start('/champion/Darius?q=quinn&page=2#top');
  await screen.findByRole('heading', { level: 1, name: '다리우스' });
  await vi.waitFor(() => expect(document.title).toBe('다리우스 상대법·빌드 - 탑신병자'));
  expect(canonical()).toBe('https://topsinbyeongja.com/champion/Darius');
  await vi.waitFor(() => expect(description()).toBe('다리우스 상대법·라인전 공략·추천 빌드를 한곳에 모았습니다. 상대 탑 라이너를 이기는 방법을 확인해 주세요.'));
});
