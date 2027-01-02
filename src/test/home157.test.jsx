// SPEC 6-157 (1.5 패치 홈 재배치): 제목 「전체 빌드 둘러보기」(+ 줄 전체 /builds 링크) · 알약 테두리 파동 ·
// 「라인전 100프로 보장 빌드 top3」 3개(추천 수 숨김·한 줄 결론·장인 배지·차단 제외) · 격자 상대법 많은 순(검색은 그대로) · 장인 줄 맨 아래
// 6-158: 파동 계속 반복(입력에 멈추지 않음, 움직임 줄이기면 없음) · 인기 카드 시안 A · 「전체 보기」「모두 보기」 제거 · cta_click 4종
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { HOME_BUILDS_LINK, HOME_LEAD, HOME_TITLE } from '../pages/Home';
import { resetCountUp } from '../components/BuildCountBadge';
import { CHAMP_ORDER_WAIT_MS, HOME_SECTIONS } from '../lib/homeLayout';
import { COUNTS_SELECT, sortByCounterCount } from '../api/championCounts';
import { GA_EVENTS, deps, resetAnalyticsForTest, startAnalytics } from '../lib/analytics';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeState } from './fakeSupabase';

const ctl = vi.hoisted(() => ({ countsHang: false }));
vi.mock('../api/championCounts', async (orig) => {
  const real = await orig();
  return { ...real, getChampionCounterCounts: () => (ctl.countsHang ? new Promise(() => {}) : real.getChampionCounterCounts()) };
});

const css = readFileSync('src/index.css', 'utf8');

beforeEach(() => {
  ctl.countsHang = false;
  resetCountUp();
  window.matchMedia = undefined;
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  localStorage.clear(); sessionStorage.clear();
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks();
  resetAnalyticsForTest();
  document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove());
  window.history.replaceState(null, '', '/');
});

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname}{l.search}</output>; }
const start = (path = '/') => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const gridNames = () => [...document.querySelectorAll('.champ-grid .champ-cell span')].map((s) => s.textContent);
const counter = (id, target, mine, status = 'approved') => TABLES.counters.push({ id, target_champion: target, counter_champion: mine, sort_order: 0, status, matchup_docs: null });
const inf = (id, nickname) => {
  TABLES.profiles.push({ id, nickname, role: 'user', level: 3, main_title: null, influencer: 'creator' });
  TABLES.influencer_follows.push({ follower_id: `fan-${id}`, influencer_id: id, created_at: '2026-11-10T00:00:00Z' });
};
const gaEvents = (name) => (window.dataLayer ?? []).map((a) => [...a]).filter((e) => e[0] === 'event' && e[1] === name).map((e) => e[2]);
const startGa = () => {
  deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com';
  startAnalytics();
};

// ---------------- 순서·제목 ----------------
test('섹션 순서: 제목 줄 → 허브(챔피언별 롤 상대법 모음) → 많이 찾는 상대법 → 장인 → FAQ (HOME_SECTIONS 한 곳에서 정함), 소개 문장은 허브 아래 — 6-198: 「라인전 100프로 보장 빌드 top3」 없음', async () => {
  expect(HOME_SECTIONS).toEqual(['champions', 'title', 'requests', 'vsRegulars', 'matchups', 'influencers', 'faq']); // [6-214] 허브 맨 위 → 제목 줄(닉네임 안내·h1·링크 줄) → 상대법 요청(092 전·요청 없음이면 안 그림) → … 
  inf('i-1', '페이커');
  start();
  const h1 = await screen.findByRole('heading', { level: 1, name: HOME_TITLE });
  const champ = await screen.findByRole('heading', { level: 2, name: /챔피언별 롤 상대법 모음/ });
  const infHead = await screen.findByRole('heading', { level: 2, name: /장인/ });
  const faq = screen.getByRole('heading', { level: 2, name: '자주 묻는 질문' });
  expect(screen.queryByRole('heading', { name: /100프로 보장|top ?3/i })).toBeNull();
  expect(document.querySelector('.home-popular')).toBeNull();
  const order = [champ, h1, infHead, faq]; // [6-214] 허브 → h1
  for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const lead = screen.getByText(HOME_LEAD);
  expect(champ.closest('section').contains(lead)).toBe(true);
  expect(screen.queryByRole('heading', { name: '챔피언 선택' })).toBeNull();
});

test('6-186: h1 「롤 상대법」(링크 아님) 바로 아래 「전체 빌드 둘러보기」 /builds 링크(cta=home_title), 알약도 /builds(cta=home_pill), 링크 줄 안에 둘 다', async () => {
  start();
  const h1 = await screen.findByRole('heading', { level: 1, name: HOME_TITLE });
  expect(within(h1).queryByRole('link')).toBeNull();
  const title = screen.getByRole('link', { name: HOME_BUILDS_LINK });
  expect(h1.nextElementSibling).toBe(title.closest('.home-title-row'));
  expect(title.getAttribute('href')).toBe('/builds');
  expect(title.dataset.gaClick).toBe('cta_click');
  expect(title.dataset.gaCta).toBe('home_title');
  await waitFor(() => expect(document.querySelector('a.build-count')).not.toBeNull());
  const pill = document.querySelector('a.build-count');
  expect(pill.getAttribute('href')).toBe('/builds');
  expect(pill.dataset.gaCta).toBe('home_pill');
  const row = document.querySelector('.home-title-row');
  expect(row.contains(title) && row.contains(pill)).toBe(true);
  expect(title.contains(pill)).toBe(false); // 링크 안의 링크 없음
  fireEvent.click(title);
  await waitFor(() => expect(where()).toBe('/builds'));
});

test('알약을 누르면 /builds', async () => {
  start();
  await waitFor(() => expect(document.querySelector('a.build-count')).not.toBeNull());
  fireEvent.click(document.querySelector('a.build-count'));
  await waitFor(() => expect(where()).toBe('/builds'));
});

test('CSS: 링크 줄 전체가 눌림(::after로 늘림, 48px), 알약은 그 위 (6-158: 「전체 보기」·「모두 보기」 스타일은 없어짐)', () => {
  expect(css).toMatch(/\.home-title-row \{ position: relative; min-height: var\(--control-h\); \}/);
  expect(css).toMatch(/\.home-title-link \{[^}]*min-height: var\(--control-h\);/);
  expect(css).toMatch(/\.home-title-link::after \{ content: ''; position: absolute; inset: 0; \}/);
  expect(css).toMatch(/\.home-title-row a\.build-count \{ position: relative; z-index: 1; \}/);
  expect(css).not.toMatch(/home-pop-all|home-pop-more/);
});

// ---------------- 알약 테두리 파동 (6-158: 계속 반복, 사용자 입력에 멈추지 않음) ----------------
test('파동: 홈에서 보이고, CSS로 계속 반복(infinite, 한 번 2.4초 이상), transform·opacity만 움직인다', async () => {
  start();
  await waitFor(() => expect(document.querySelector('.build-count-pulse')).not.toBeNull());
  const m = css.match(/\.build-count-pulse \{[^}]*animation: build-count-pulse ([\d.]+)s ease-out [\d.]+s infinite both;/);
  expect(m).not.toBeNull();
  expect(Number(m[1])).toBeGreaterThanOrEqual(2.4);
  expect(css).not.toMatch(/build-count-blink/); // 6-78 점 깜빡임은 그대로 없음
  const frames = css.match(/@keyframes build-count-pulse \{(.*)\}/)[1];
  expect(frames.match(/[a-z-]+(?=:)/g).every((p) => p === 'transform' || p === 'opacity')).toBe(true);
  fireEvent.animationEnd(document.querySelector('.build-count-pulse'));
  expect(document.querySelector('.build-count-pulse')).not.toBeNull(); // 끝나도 지우지 않는다(반복)
});

test.each(['scroll', 'wheel', 'touchstart', 'pointerdown', 'keydown'])('파동: 사용자가 %s 해도 멈추지 않는다', async (type) => {
  start();
  await waitFor(() => expect(document.querySelector('.build-count-pulse')).not.toBeNull());
  Object.defineProperty(window, 'scrollY', { value: 200, configurable: true });
  window.dispatchEvent(new Event(type));
  await new Promise((r) => setTimeout(r, 20));
  expect(document.querySelector('.build-count-pulse')).not.toBeNull();
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
});

test('파동: 같은 방문에서 홈에 다시 와도 계속 보인다', async () => {
  const first = start();
  await waitFor(() => expect(document.querySelector('.build-count-pulse')).not.toBeNull());
  first.unmount();
  start();
  await waitFor(() => expect(document.querySelector('.build-count-pulse')).not.toBeNull());
});

test('파동: 움직임 줄이기(prefers-reduced-motion)면 처음부터 없다 + CSS에서도 숨김', async () => {
  window.matchMedia = (q) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  start();
  await waitFor(() => expect(document.querySelector('a.build-count')).not.toBeNull());
  expect(document.querySelector('.build-count-pulse')).toBeNull();
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.build-count-pulse \{ display: none; animation: none; \}/);
});

// ---------------- 인기 빌드 ----------------
test('격자: 상대법(공개) 많은 순 → 같으면 가나다, 대기 상대법은 세지 않는다. 「N개」·검색창은 그대로', async () => {
  counter(11, 'Teemo', 'Quinn'); counter(12, 'Teemo', 'Vayne'); counter(13, 'Quinn', 'Darius');
  counter(14, 'Kennen', 'Quinn', 'pending'); counter(15, 'Kennen', 'Vayne', 'pending');
  start();
  await waitFor(() => expect(gridNames()).toHaveLength(6));
  expect(gridNames()).toEqual(['티모', '다리우스', '퀸', '가렌', '베인', '케넨']);
  const head = screen.getByRole('heading', { level: 2, name: /챔피언별 롤 상대법 모음/ });
  expect(head.closest('.section-head').querySelector('.count-badge').textContent).toBe('6개');
  expect(fakeState.queryLog.filter((q) => q.table === 'counters' && q.select === COUNTS_SELECT)).toHaveLength(1);
});

test('검색·초성 검색은 예전 그대로(가나다 순서에서 맞는 것만), 지우면 다시 상대법 많은 순', async () => {
  counter(13, 'Quinn', 'Darius'); counter(16, 'Quinn', 'Vayne');
  start();
  await waitFor(() => expect(gridNames()[0]).toBe('퀸'));
  const box = screen.getByRole('combobox');
  fireEvent.change(box, { target: { value: 'ㅋ' } });
  await waitFor(() => expect(gridNames()).toEqual(['케넨', '퀸']));
  fireEvent.change(box, { target: { value: 'ㄷㄹ' } });
  await waitFor(() => expect(gridNames()).toEqual(['다리우스']));
  fireEvent.change(box, { target: { value: '' } });
  await waitFor(() => expect(gridNames()).toEqual(['퀸', '다리우스', '가렌', '베인', '케넨', '티모']));
});

test(`격자: 상대법 수가 ${CHAMP_ORDER_WAIT_MS}ms 안에 안 오면 가나다순으로 그린다(첫 화면을 막지 않음)`, async () => {
  ctl.countsHang = true;
  start();
  await screen.findByRole('heading', { level: 1, name: HOME_TITLE });
  await waitFor(() => expect(gridNames()).toEqual(['가렌', '다리우스', '베인', '케넨', '퀸', '티모']), { timeout: CHAMP_ORDER_WAIT_MS + 1500 });
});

test('sortByCounterCount: 수가 없으면 그대로, 원본 배열은 바꾸지 않는다', () => {
  const list = [{ id: 'B', name: '나' }, { id: 'A', name: '가' }];
  expect(sortByCounterCount(list, null)).toBe(list);
  const sorted = sortByCounterCount(list, new Map([['B', 1]]));
  expect(sorted.map((c) => c.id)).toEqual(['B', 'A']);
  expect(sortByCounterCount(list, new Map([['Z', 1]])).map((c) => c.id)).toEqual(['A', 'B']);
  expect(list.map((c) => c.id)).toEqual(['B', 'A']);
});

// ---------------- GA ----------------
test('GA: 새 값은 cta_click의 cta 값만 — 허용 목록(이벤트·변수)은 그대로', () => {
  expect(GA_EVENTS.cta_click).toEqual(['cta', 'screen', 'destination', 'card_rank', 'matchup_pair']); // 6-169: 변수 추가(기존 cta·screen 그대로)
  expect(GA_EVENTS.build_open).toEqual(['build_type', 'card_kind', 'champion', 'screen']);
  expect(GA_EVENTS.sign_up).toEqual(['method']);
});

test.each([
  ['home_title', () => screen.getByRole('link', { name: HOME_BUILDS_LINK })],
  ['home_pill', () => document.querySelector('a.build-count')],
])('GA: %s 클릭 → cta_click 한 번(screen=/)', async (cta, el) => {
  startGa();
  start();
  await waitFor(() => expect(document.querySelector('a.build-count')).not.toBeNull());
  await waitFor(() => expect(window.dataLayer).toBeDefined());
  fireEvent.click(el());
  expect(gaEvents('cta_click')).toEqual([{ cta, screen: '/', destination: '/builds', access_env: 'web', app_version: 'unknown' }]); // 6-169
});

test('GA(6-158·6-198): home_popular_all·home_popular_more·home_popular_card(top3와 함께 없앰)는 코드에 남지 않고, 홈 cta 값은 4개만', () => {
  const src = ['src/pages/Home.jsx', 'src/components/BuildCountBadge.jsx', 'src/components/HomeMatchups.jsx'].map((f) => readFileSync(f, 'utf8')).join('\n');
  expect(src).not.toMatch(/home_popular_all|home_popular_more/);
  expect([...new Set(src.match(/home_[a-z_]+(?=['"])/g))].sort()).toEqual(['home_grid_champion', 'home_hub_matchup', 'home_pill', 'home_title']);
  expect(src).not.toMatch(/home_popular_card/);
});

test('GA: 격자 챔피언 클릭 → cta_click(home_grid_champion) + 기존 champion_select도 그대로', async () => {
  startGa();
  start();
  await waitFor(() => expect(gridNames().length).toBeGreaterThan(0));
  await waitFor(() => expect(window.dataLayer).toBeDefined());
  fireEvent.click(screen.getByRole('link', { name: '가렌' }));
  expect(gaEvents('cta_click')).toEqual([{ cta: 'home_grid_champion', screen: '/', destination: '/champion/Garen', access_env: 'web', app_version: 'unknown' }]); // 6-169
  expect(gaEvents('champion_select')).toEqual([expect.objectContaining({ champion: 'Garen' })]);
});
