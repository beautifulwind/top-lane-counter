// SPEC 6-177: 홈 「내 챔피언으로 탑 단골 이기기」 — 상대 대체 · 고르기 → 상대법/안내 화면 · 바꾸기 · 기억 · 로그인 복귀 · 측정
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { VS_GUIDE_EMPTY, VS_GUIDE_FILLED, VS_MISSING, VS_PICK_FIRST, VS_TITLE } from '../components/HomeVsRegulars';
import { HOME_SECTIONS } from '../lib/homeLayout';
import { VS_CHAMPION_KEY, opponentsFor } from '../lib/vsRegulars';
import { deps, resetAnalyticsForTest, reportPageView, startAnalytics } from '../lib/analytics';
import { fakeFetch } from './fakeDdragon';
import { TABLES } from './fakeSupabase';

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); resetAnalyticsForTest(); document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove()); });

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname}{l.search}</output>; }
const start = (path = '/') => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const section = () => screen.findByRole('region', { name: VS_TITLE });
const cards = (sec) => [...sec.querySelectorAll('li.rg-card')];
const choose = (name) => fireEvent.click(within(screen.getByRole('dialog', { name: '내 챔피언 고르기' })).getByRole('button', { name }));
const events = (name) => (window.dataLayer ?? []).map((a) => [...a]).filter((e) => e[0] === 'event' && e[1] === name).map((e) => e[2]);
const startGa = () => {
  deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com';
  startAnalytics(); reportPageView({ pathname: '/', known: true, operator: false });
};

test('상대 3명: 겹치면 레넥톤 → 모데카이저 → 볼리베어로 대체, 항상 서로 다른 3명', () => {
  expect(opponentsFor(null)).toEqual(['Gangplank', 'Darius', 'Yone']);
  expect(opponentsFor('Gangplank')).toEqual(['Renekton', 'Darius', 'Yone']);
  expect(opponentsFor('Darius')).toEqual(['Gangplank', 'Renekton', 'Yone']);
  expect(opponentsFor('Yone')).toEqual(['Gangplank', 'Darius', 'Renekton']);
  expect(opponentsFor('Renekton')).toEqual(['Gangplank', 'Darius', 'Yone']);
});

test('비어 있을 때: 홈 맨 위(6-198에서 인기 빌드 top3를 없앴다), 상대 챔피언 앞, 안내 문구·카드 3장', async () => {
  expect(HOME_SECTIONS.indexOf('vsRegulars')).toBe(3); // [6-214] 허브(champions)·제목 줄(title) 다음 requests, 그다음 vsRegulars
  expect(HOME_SECTIONS.indexOf('requests')).toBe(2);
  expect(HOME_SECTIONS.indexOf('vsRegulars')).toBeGreaterThan(HOME_SECTIONS.indexOf('champions')); // [6-214] 허브가 위
  start();
  const sec = await section();
  expect(sec.textContent).toContain(VS_GUIDE_EMPTY);
  expect(cards(sec)).toHaveLength(3);
  expect(sec.querySelectorAll('.rg-plus')).toHaveLength(3);
  expect(within(sec).getAllByText(VS_PICK_FIRST)).toHaveLength(3);
  expect(within(sec).queryByRole('button', { name: '내 챔피언 바꾸기' })).toBeNull();
});

test('+ → 초성 검색으로 고르기 → 상대법이 있으면 그 상대법으로, 기억한다', async () => {
  start();
  const sec = await section();
  fireEvent.click(cards(sec)[1].querySelector('button')); // 다리우스 카드
  fireEvent.change(screen.getByRole('searchbox', { name: '내 챔피언 검색' }), { target: { value: 'ㅋ' } });
  choose('퀸');
  await waitFor(() => expect(where()).toMatch(/^\/champion\/Darius\/counter\/Quinn/));
  expect(localStorage.getItem(VS_CHAMPION_KEY)).toBe('Quinn');
});

test('+ → 상대법이 없으면 안내 화면 → 작성하러 가기(로그인 전이면 로그인 화면)', async () => {
  startGa();
  start();
  const sec = await section();
  fireEvent.click(cards(sec)[1].querySelector('button'));
  choose('가렌');
  expect(await screen.findByRole('heading', { level: 1, name: '가렌 vs 다리우스' })).toBeDefined();
  expect(where()).toBe('/matchup/missing?target=Darius&mine=Garen');
  const write = screen.getByRole('link', { name: '상대법 작성하기' }); // [6-203] 「작성하러 가기」 → 「상대법 작성하기」 (옆에 요청 버튼)
  expect(write.getAttribute('href')).toBe('/matchup/new?target=Darius&mine=Garen');
  fireEvent.click(write);
  expect(await screen.findByRole('heading', { name: '로그인 · 가입' })).toBeDefined();
  expect(events('popular_plus_click')[0].enemy_champion).toBe('Darius');
  expect(events('popular_champion_select')[0]).toMatchObject({ my_champion: 'Garen', enemy_champion: 'Darius' });
  expect(events('popular_matchup_missing')).toHaveLength(1);
  expect(events('popular_write_click')).toHaveLength(1);
});

test('채워진 뒤: 카드 설명·링크, 왼쪽 초상·「챔피언 바꾸기」는 이동 없이 세 카드를 바꾼다', async () => {
  startGa();
  localStorage.setItem(VS_CHAMPION_KEY, 'Quinn');
  start();
  const sec = await section();
  await waitFor(() => expect(within(sec).getAllByText(VS_MISSING)).toHaveLength(2));
  expect(sec.textContent).toContain(VS_GUIDE_FILLED);
  const link = cards(sec)[1].querySelector('a');
  expect(link.textContent).toContain('퀸 vs 다리우스');
  expect(link.getAttribute('href')).toMatch(/^\/champion\/Darius\/counter\/Quinn/);
  expect(cards(sec)[0].querySelector('a').getAttribute('href')).toBe('/matchup/missing?target=Gangplank&mine=Quinn');
  fireEvent.click(within(cards(sec)[1]).getByRole('button', { name: '내 챔피언 바꾸기' }));
  choose('가렌');
  expect(where()).toBe('/');
  expect(within(sec).getAllByText(/^가렌 vs /)).toHaveLength(3);
  fireEvent.click(within(sec).getByRole('button', { name: '챔피언 바꾸기' }));
  choose('티모');
  expect(where()).toBe('/');
  expect(within(sec).getAllByText(/^티모 vs /)).toHaveLength(3);
  expect(events('popular_champion_change').map((e) => e.my_champion)).toEqual(['Garen', 'Teemo']);
  expect(events('popular_champion_select')).toHaveLength(0);
});

test('localStorage가 막혀도 고를 수 있다', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation((k) => { if (k === VS_CHAMPION_KEY) throw new Error('blocked'); return null; });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation((k) => { if (k === VS_CHAMPION_KEY) throw new Error('blocked'); });
  start();
  const sec = await section();
  fireEvent.click(within(sec).getByRole('button', { name: '챔피언 바꾸기' }));
  choose('가렌');
  expect(within(sec).getAllByText(/^가렌 vs /)).toHaveLength(3);
});

test('안내 화면: 상대법이 이미 있으면 그 상대법으로, 챔피언이 이상하면 홈으로', async () => {
  expect(TABLES.counters.some((c) => c.target_champion === 'Darius' && c.counter_champion === 'Quinn')).toBe(true);
  start('/matchup/missing?target=Darius&mine=Quinn');
  await waitFor(() => expect(where()).toMatch(/^\/champion\/Darius\/counter\/Quinn/));
  cleanup();
  start('/matchup/missing?target=Darius&mine=Nobody');
  await waitFor(() => expect(where()).toBe('/'));
});

test('CSS: 움직임 줄이기면 펄스 없음, 바꾸기 버튼 44px', () => {
  const css = readFileSync('src/index.css', 'utf8');
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.rg-plus \{ animation: none; \} \}/);
  expect(css).toMatch(/\.rg-swap \{[^}]*width: 44px; height: 44px;/);
});
