// SPEC 6-186·6-187: 검색 노출 3차 — 홈 h1·허브·많이 찾는 상대법·FAQ, 챔피언 → 홈, 상대법 → 같은 상대의 다른 챔피언·챔피언 화면.
// 화면(React)과 원본 HTML(src/prerender/html.js)이 같은 class·같은 순서인지도 본다.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import HomeVsRegulars from '../components/HomeVsRegulars';
import { homePage, matchupPage } from '../prerender/html';
import { pickPopularMatchups } from '../lib/popularMatchups';
import { CHAMPION_HUB_LINK, DEFAULT_DESCRIPTION, HOME_FAQ, HOME_H1, HOME_HUB_TITLE, HOME_LEAD, championSeo, homeJsonLd, relatedIds } from '../lib/seoText';
import { fakeFetch } from './fakeDdragon';
import { TABLES } from './fakeSupabase';

beforeEach(() => {
  window.matchMedia = undefined;
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  localStorage.clear(); sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const addCounter = (id, target, mine) => TABLES.counters.push({ id, target_champion: target, counter_champion: mine, sort_order: id, status: 'approved', matchup_docs: null });
const classesOf = (root) => [...root.children].map((e) => e.className).filter(Boolean);
const parse = (html) => new DOMParser().parseFromString(`<main>${html}</main>`, 'text/html').querySelector('main');
/** a가 b 안에 같은 순서로 모두 있다 (화면에만 있는 섹션은 건너뛴다) */
const inOrder = (a, b) => { let i = 0; for (const x of b) if (x === a[i]) i += 1; return i === a.length; };

test('문구: h1 「롤 상대법」, 설명에 「사이트」 한 번·「~합니다」체, FAQ 4개는 「~습니까?」 질문', () => {
  expect(HOME_H1).toBe('롤 상대법');
  expect(DEFAULT_DESCRIPTION.match(/사이트/g)).toHaveLength(1);
  expect(DEFAULT_DESCRIPTION).toMatch(/^탑신병자는 롤 상대법 사이트입니다\. .+수 있습니다\.$/);
  // 6-187: 새 문구에 「탑」은 허브 소개 문장에 한 번만 (사이트 이름·기존 title 제외)
  const fresh = [HOME_H1, HOME_HUB_TITLE, DEFAULT_DESCRIPTION.replace('탑신병자', ''), CHAMPION_HUB_LINK, ...HOME_FAQ.flat(), championSeo('가렌').description, championSeo('가렌', 0).description].join('\n');
  expect(fresh).not.toContain('탑');
  expect(HOME_LEAD.match(/탑/g)).toHaveLength(1);
  expect(HOME_FAQ).toHaveLength(4);
  for (const [q, a] of HOME_FAQ) { expect(q).toMatch(/습니까\?$|니까\?$/); expect(a).toMatch(/니다\.$/); }
  const ld = homeJsonLd('탑신병자', '탑신병자 - 롤 탑 상대법·라인전 공략');
  expect(ld['@graph'].map((g) => g['@type'])).toEqual(['WebSite', 'FAQPage']);
});

test('많이 찾는 상대법: 같은 상대법은 한 번, 순서 그대로, 최대 8개, 이상한 id는 뺀다', () => {
  const rows = [
    ...Array.from({ length: 12 }, (_, i) => ({ target_champion: `T${i}`, counter_champion: 'M' })),
  ];
  rows.splice(1, 0, { target_champion: 'T0', counter_champion: 'M' }, { target_champion: 'x/y', counter_champion: 'M' });
  expect(pickPopularMatchups(rows).map((m) => m.target)).toEqual(['T0', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']);
  expect(relatedIds([{ counter_champion: 'A' }, { counter_champion: 'B' }, { counter_champion: 'C' }], 'B')).toEqual(['A', 'C']);
  expect(relatedIds(Array.from({ length: 9 }, (_, i) => ({ counter_champion: `C${i}` })), 'X')).toHaveLength(5);
});

test('홈 화면: h1(링크 아님) → /builds 링크 줄, 많이 찾는 상대법 링크(?build= 없음), 맨 아래 FAQ — 원본 HTML과 같은 class·순서', async () => {
  const { container } = start('/');
  const h1 = await screen.findByRole('heading', { level: 1, name: HOME_H1 });
  expect(within(h1).queryByRole('link')).toBeNull();
  const sec = await screen.findByRole('region', { name: '많이 찾는 상대법' });
  await waitFor(() => expect(sec.querySelectorAll('a.hub-link').length).toBeGreaterThan(0));
  const links = [...sec.querySelectorAll('a.hub-link')].map((a) => [a.getAttribute('href'), a.textContent]);
  expect(links).toEqual([['/champion/Darius/counter/Quinn', '퀸 vs 다리우스 상대법']]);
  expect(links.some(([href]) => href.includes('?'))).toBe(false);
  const faq = screen.getByRole('region', { name: '자주 묻는 질문' });
  expect([...faq.querySelectorAll('.faq-item')].map((e) => [e.querySelector('dt').textContent, e.querySelector('dd').textContent])).toEqual(HOME_FAQ);
  // 맨 아래
  const main = container.querySelector('main');
  expect([...main.querySelectorAll('section')].at(-1)).toBe(faq);

  const champs = new Map([['Darius', { id: 'Darius', name: '다리우스' }], ['Quinn', { id: 'Quinn', name: '퀸' }]]);
  const pre = parse(homePage([['Darius', 1]], champs, [{ target: 'Darius', mine: 'Quinn' }]).body);
  expect(inOrder(classesOf(pre), classesOf(main))).toBe(true);
  expect([...pre.querySelectorAll('a.hub-link')].map((a) => [a.getAttribute('href'), a.textContent])).toEqual(links);
});

test('챔피언 화면: 맨 아래 「롤 상대법 전체 보기」 → 홈 (원본 HTML과 같은 자리)', async () => {
  start('/champion/Darius');
  await screen.findByRole('heading', { level: 1, name: '다리우스 상대법' });
  const link = screen.getByRole('link', { name: CHAMPION_HUB_LINK });
  expect(link.getAttribute('href')).toBe('/');
  expect(link.closest('p').className).toBe('hub-back');
  expect(link.closest('article').lastElementChild).toBe(link.closest('p'));
});

test('상대법 화면: 「다리우스를 이기는 다른 챔피언」(지금 챔피언 빼고) + 「다리우스 상대법 더 보기」 — 원본 HTML과 같은 모양', async () => {
  addCounter(301, 'Darius', 'Garen');
  addCounter(302, 'Darius', 'Teemo');
  const { container } = start('/champion/Darius/counter/Quinn');
  const sec = await waitFor(() => { const s = container.querySelector('section.related-matchups'); expect(s?.querySelector('h2')).toBeTruthy(); return s; });
  expect(sec.querySelector('h2').textContent).toBe('다리우스를 이기는 다른 챔피언');
  const links = [...sec.querySelectorAll('a.hub-link')].map((a) => [a.getAttribute('href'), a.textContent]);
  expect(links).toEqual([['/champion/Darius/counter/Garen', '가렌 vs 다리우스 상대법'], ['/champion/Darius/counter/Teemo', '티모 vs 다리우스 상대법']]);
  const more = within(sec).getByRole('link', { name: '다리우스 상대법 더 보기' });
  expect(more.getAttribute('href')).toBe('/champion/Darius');
  expect(sec.closest('article').lastElementChild).toBe(sec);

  const darius = { id: 'Darius', name: '다리우스' };
  const pre = parse(matchupPage(darius, { id: 'Quinn', name: '퀸' }, null, null, [{ id: 'Garen', name: '가렌' }, { id: 'Teemo', name: '티모' }]).body);
  const preSec = pre.querySelector('section.related-matchups');
  expect(classesOf(preSec)).toEqual(classesOf(sec));
  expect([...preSec.querySelectorAll('a.hub-link')].map((a) => [a.getAttribute('href'), a.textContent])).toEqual(links);
});

test('CLS 빈 자리: 단골 칸은 챔피언 목록을 받는 동안만 같은 높이 빈 자리(원본 HTML과 같은 모양), 못 받으면 없음. 알약은 받는 동안 빈 자리, 0개면 없음', async () => {
  const one = render(<MemoryRouter><HomeVsRegulars champions={null} pending /></MemoryRouter>);
  expect(one.container.innerHTML).toBe('<section class="section rg-regulars" aria-hidden="true"><div class="rg-hold"></div></section>');
  one.unmount();
  const two = render(<MemoryRouter><HomeVsRegulars champions={null} /></MemoryRouter>);
  expect(two.container.innerHTML).toBe('');
  two.unmount();
  const { container } = start('/');
  expect(container.querySelector('.home-title-row .build-count-hold')).not.toBeNull();
  await waitFor(() => expect(container.querySelector('a.build-count')).not.toBeNull());
  expect(container.querySelector('.build-count-hold')).toBeNull();
});
