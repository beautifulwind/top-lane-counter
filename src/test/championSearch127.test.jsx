// 6-127 챔피언 화면: 상대 챔피언 검색 · 20개씩 쪽 · champion_counters_page · 예전 방식 복귀 · 모르는 챔피언 id · 차단 변경 후 재요청
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import Champion, { NO_COUNTER_MATCH_TEXT } from '../pages/Champion';
import { AuthProvider, useAuth } from '../lib/auth';
import { pageCounters } from '../api/content';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeBuild, fakeLogin, fakeState } from './fakeSupabase';

const MINE = ['Quinn', 'Vayne', 'Kennen', 'Teemo', 'Garen'];
const SAVED = { builds: [...TABLES.builds], counters: structuredClone(TABLES.counters) };
const PERSON = { nickname: '탑고수', level: 1, main_title: null };
let scroll;

/** 다리우스 상대법 n개 (id 1000+). 가짜 Data Dragon의 챔피언 5개를 돌려 쓴다 (화면 검사용이라 같은 상대가 여러 줄) */
function seed(n, champOf = (i) => MINE[i % MINE.length]) {
  TABLES.counters = Array.from({ length: n }, (_, i) => ({
    id: 1000 + i, target_champion: 'Darius', counter_champion: champOf(i), sort_order: i, status: 'approved',
    matchup_docs: { counter_id: 1000 + i, summary: `요약 ${i + 1}` },
  }));
  TABLES.builds = [];
}

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  TABLES.builds = [...SAVED.builds];
  TABLES.counters = structuredClone(SAVED.counters);
  TABLES.user_blocks = [];
});

function Where() { const l = useLocation(); return <output data-testid="where">{l.search}</output>; }
const start = (path = '/champion/Darius') => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const rows = () => [...document.querySelectorAll('.counter-card')];
const ranks = () => rows().map((li) => Number(li.querySelector('.rank').textContent));
const search = (value) => fireEvent.change(screen.getByRole('searchbox', { name: '상대 챔피언 검색' }), { target: { value } });
const calls = () => fakeState.counterPageCalls;
const pager = () => screen.getByRole('navigation', { name: '쪽 이동' });
const goPage = (n) => fireEvent.click(within(pager()).getByRole('button', { name: `${n}쪽` }));

test('20개씩: 처음은 p_counters null · 1쪽, 다음 쪽은 순위 21부터, 맨 위로 부드럽게', async () => {
  seed(45);
  start();
  await vi.waitFor(() => expect(rows()).toHaveLength(20));
  expect(calls()[0]).toEqual({ p_champion: 'Darius', p_counters: null, p_page: 1, p_size: 20 });
  expect(document.querySelector('.count-badge').textContent).toContain('45');
  scroll.mockClear();
  goPage(2);
  await vi.waitFor(() => expect(ranks()[0]).toBe(21));
  expect(ranks()).toHaveLength(20);
  expect(rows()[0].className).toBe('counter-card');
  expect(where()).toBe('?page=2');
  expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  goPage(3);
  await vi.waitFor(() => expect(ranks()).toEqual([41, 42, 43, 44, 45]));
});

test('검색: 초성으로 찾은 id를 p_counters로, 순위는 전체 순위 그대로, 입력이 비면 다시 null', async () => {
  seed(10);
  start();
  await vi.waitFor(() => expect(rows()).toHaveLength(10));
  calls().length = 0;
  search('ㅂ');
  search('ㅂㅇ');
  await vi.waitFor(() => expect(rows()).toHaveLength(2));
  expect(calls()).toHaveLength(1); // 디바운스: 마지막 글자만 요청
  expect(calls()[0].p_counters).toEqual(['Vayne']);
  expect(ranks()).toEqual([2, 7]);
  expect(where()).toContain('q=');
  search('');
  await vi.waitFor(() => expect(rows()).toHaveLength(10));
  expect(calls().at(-1).p_counters).toBeNull();
});

test('검색 결과가 없으면 안내, 검색창은 그대로', async () => {
  seed(3);
  start();
  await vi.waitFor(() => expect(rows()).toHaveLength(3));
  search('없는이름');
  expect(await screen.findByText(NO_COUNTER_MATCH_TEXT)).toBeDefined();
  expect(calls().at(-1).p_counters).toEqual([]);
  expect(screen.getByRole('searchbox', { name: '상대 챔피언 검색' })).toBeDefined();
  expect(screen.queryByText(/첫 기여자가 되어 주세요/)).toBeNull();
});

test('검색어를 바꾸면 1쪽으로', async () => {
  seed(130, (i) => (i % 2 ? 'Vayne' : 'Quinn'));
  start('/champion/Darius?page=3');
  await vi.waitFor(() => expect(ranks()[0]).toBe(41));
  search('베인');
  await vi.waitFor(() => expect(ranks()[0]).toBe(2));
  expect(where()).not.toContain('page=');
  expect(calls().at(-1).p_page).toBe(1);
});

test('끝 쪽을 넘는 주소는 끝 쪽으로', async () => {
  seed(25);
  start('/champion/Darius?page=9');
  await vi.waitFor(() => expect(ranks()).toEqual([21, 22, 23, 24, 25]));
  expect(where()).toBe('?page=2');
});

test('상대법이 없으면 예전 안내, 검색창 없음', async () => {
  seed(0);
  start();
  expect(await screen.findByText(/첫 기여자가 되어 주세요/)).toBeDefined();
  expect(screen.queryByRole('searchbox', { name: '상대 챔피언 검색' })).toBeNull();
});

test('맨 앞 빌드: 요약·장인 칩·?build= 링크', async () => {
  seed(1);
  TABLES.builds = [
    fakeBuild(501, PERSON, { counter_id: 1000, up_count: 9, summary: '일반 요약' }),
    fakeBuild(502, { ...PERSON, nickname: '장인', influencer: 'pro' }, { counter_id: 1000, up_count: 1, summary: '장인 요약' }),
  ];
  start();
  const link = await screen.findByRole('link', { name: /퀸/ });
  expect(link.getAttribute('href')).toBe('/champion/Darius/counter/Quinn?build=502');
  expect(link.textContent).toContain('장인 요약');
  expect(screen.getByText('장인 빌드')).toBeDefined();
});

test.each([
  ['082 전 DB', 'counterPageMissing', true],
  ['그 밖의 실패', 'counterPageError', '서버 오류'],
])('%s: 조용히 예전 방식으로 — 검색·쪽은 화면 안에서, 다시 받지 않는다', async (_, key, value) => {
  seed(45);
  fakeState[key] = value;
  start();
  await vi.waitFor(() => expect(rows()).toHaveLength(20));
  expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
  const reads = () => fakeState.queryLog.filter((q) => q.table === 'counters').length;
  expect(reads()).toBe(1);
  goPage(3);
  await vi.waitFor(() => expect(ranks()).toEqual([41, 42, 43, 44, 45]));
  search('ㅂㅇ');
  await vi.waitFor(() => expect(ranks()).toEqual([2, 7, 12, 17, 22, 27, 32, 37, 42]));
  search('없는이름');
  expect(await screen.findByText(NO_COUNTER_MATCH_TEXT)).toBeDefined();
  expect(reads()).toBe(1);
  expect(calls()).toHaveLength(1);
});

test('Data Dragon에 없는 상대가 섞이면 아는 챔피언만 다시 요청 — 개수·쪽이 맞는다', async () => {
  seed(22, (i) => (i === 0 || i === 5 ? 'Newchamp' : MINE[i % MINE.length]));
  start();
  await vi.waitFor(() => expect(rows()).toHaveLength(20));
  expect(calls()).toHaveLength(2);
  expect(calls()[1].p_counters).toContain('Quinn');
  expect(calls()[1].p_counters).not.toContain('Newchamp');
  expect(document.querySelector('.count-badge').textContent).toContain('20');
  expect(ranks()[0]).toBe(2); // 순위는 서버의 전체 순위
  expect(screen.queryByRole('navigation', { name: '쪽 이동' })).toBeNull();
});

let authNow;
function Spy() { authNow = useAuth(); return null; }

test('차단·해제하면 목록을 다시 요청해 요약이 바뀐다', async () => {
  seed(1);
  TABLES.builds = [
    fakeBuild(501, PERSON, { counter_id: 1000, author_id: 'u-102', up_count: 9, trust_count: 2, trust_score: 90, trust_rank: 61.4, summary: '고수 요약' }),
    fakeBuild(502, PERSON, { counter_id: 1000, author_id: 'u-103', up_count: 1, trust_count: 1, trust_score: 60, trust_rank: 51.7, summary: '다음 요약' }),
  ];
  fakeLogin('u-old');
  render(
    <MemoryRouter initialEntries={['/champion/Darius']}>
      <AuthProvider><Spy /><Routes><Route path="/champion/:id" element={<Champion />} /></Routes></AuthProvider>
    </MemoryRouter>,
  );
  expect(await screen.findByText('고수 요약')).toBeDefined();
  await vi.waitFor(() => expect(authNow.blocksReady).toBe(true));
  const before = calls().length;
  await act(() => authNow.block('u-102'));
  expect(await screen.findByText('다음 요약')).toBeDefined();
  expect(calls().length).toBe(before + 1);
  await act(() => authNow.unblock('u-102'));
  expect(await screen.findByText('고수 요약')).toBeDefined();
  expect(calls().length).toBe(before + 2);
});

test('pageCounters: 모르는 챔피언은 빼고 순위를 매긴다', () => {
  const list = [1, 2, 3].map((i) => ({ id: i, counter_champion: i === 1 ? 'X' : 'Quinn', builds: [], docSummary: '' }));
  expect(pageCounters(list, { known: { Quinn: {} }, page: 9 })).toMatchObject({ total: 2, page: 1, items: [{ id: 2, rank: 1 }, { id: 3, rank: 2 }] });
});
