// 6-81: 첫 화면 "지금까지 N개의 빌드" 배지 → 전체 빌드 목록 /builds
// 누구나 봄, 정렬(091 추천순: 장인 먼저 → 각 묶음 안은 정렬 점수 → 평가 없음은 뒤 → 최신), 줄 내용, 상대법으로 이동, 20개씩 쪽 번호(?page=에 기억), 차단 숨김 안내, 숨긴 상대법 제외, 배지 = 목록 개수
// 6-87: 안내 문장 없음(목록 이름만), 줄 = 왼쪽 강조선 카드(장인 주황 is-influencer·일반 회색), 이전 · 1 2 3 … · 다음
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { AppRoutes } from '../App';
import { resetCountUp } from '../components/BuildCountBadge';
import { getPublicBuildCount, invalidateBuildCount } from '../api/buildCount';
import { invalidateAllBuilds } from '../api/allBuilds';
import { compareAllBuilds } from '../lib/wikiBuild';
import { pageItems } from '../components/Pagination';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeBuild, fakeLogin, fakeState } from './fakeSupabase';
import { clearScreenCache } from '../lib/screenCache';

beforeEach(() => {
  invalidateBuildCount();
  resetCountUp();
  window.matchMedia = undefined;
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

let nav;
function Where() {
  const l = useLocation();
  nav = useNavigate();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const rows = () => [...document.querySelectorAll('.all-builds > li')];
const matchupOf = (li) => li.querySelector('.inf-build-matchup').textContent;

const GAREN_DARIUS = { id: 11, target_champion: 'Darius', counter_champion: 'Garen', status: 'approved' };
const TEEMO_VAYNE = { id: 12, target_champion: 'Vayne', counter_champion: 'Teemo', status: 'approved' };
const HIDDEN = { id: 13, target_champion: 'Kennen', counter_champion: 'Garen', status: 'hidden' };
const inf = (nickname) => ({ nickname, level: 5, main_title: null, influencer: 'streamer' });
const user = (nickname) => ({ nickname, level: 1, main_title: null, influencer: null });
const day = (d) => `2026-11-${String(d).padStart(2, '0')}T00:00:00Z`;
/** 090 신뢰도 집계 (평균 score, count명) — 정렬 점수 = (합 + 250) / (수 + 5) */
const tr = (score, count) => ({ trust_count: count, trust_sum: score * count, trust_score: score, trust_rank: (score * count + 250) / (count + 5) });

/** 장인 2 + 일반 4 + 숨긴 상대법 1 + 승인 대기 1 */
function seed() {
  TABLES.builds = [
    fakeBuild(201, user('일반A'), { up_count: 9, ...tr(90, 2), created_at: day(1), counter: GAREN_DARIUS, counter_id: 11, max_skill: 'E', name: '착취' }),
    fakeBuild(202, inf('장인B'), { up_count: 1, ...tr(85, 3), created_at: day(2), counter: TEEMO_VAYNE, counter_id: 12, max_skill: 'Q', name: '독버섯' }),
    fakeBuild(203, inf('장인C'), { up_count: 1, ...tr(90, 4), created_at: day(5), counter: GAREN_DARIUS, counter_id: 11, max_skill: 'W', name: null, seq: 2 }),
    fakeBuild(204, user('일반D'), { up_count: 3, ...tr(70, 1), created_at: day(3), counter: TEEMO_VAYNE, counter_id: 12 }),
    fakeBuild(205, user('일반E'), { up_count: 3, ...tr(80, 1), created_at: day(4), counter: TEEMO_VAYNE, counter_id: 12 }),
    fakeBuild(206, null, { up_count: 0, created_at: day(6), counter: GAREN_DARIUS, counter_id: 11 }), // 탈퇴한 작성자, 평가 없음
    fakeBuild(207, inf('장인숨김'), { up_count: 50, ...tr(100, 9), counter: HIDDEN, counter_id: 13 }),
    fakeBuild(208, user('대기'), { status: 'pending', up_count: 99, ...tr(100, 9), counter: GAREN_DARIUS, counter_id: 11 }),
  ];
}
/** 같은 조건의 일반 빌드 n개 */
function many(n) {
  TABLES.builds = Array.from({ length: n }, (_, i) => fakeBuild(300 + i, user(`유저${i}`), {
    up_count: n - i, trust_count: 1, trust_score: 50, trust_rank: n - i, created_at: day(1), counter: GAREN_DARIUS, counter_id: 11,
  }));
}

test('정렬 (091 추천순): 장인 빌드 묶음 먼저 → 각 묶음 안은 정렬 점수 높은 순 → 평가 없는 빌드는 묶음 뒤(그 안에서 최신순) → 같으면 최신 → id — 추천 수는 보지 않는다', () => {
  const b = (id, influencer, rank, d, up = 0) => ({ id, author: influencer ? { influencer: 'streamer' } : null, trust_rank: rank, up, created_at: day(d) });
  const list = [b(1, false, 61, 1, 99), b(2, true, null, 2), b(3, true, 55, 5), b(4, false, 61, 3), b(5, false, null, 4), b(6, true, 70, 9)];
  expect(list.sort(compareAllBuilds).map((x) => x.id)).toEqual([6, 3, 2, 4, 1, 5]); // 장인 6(70) 3(55) 2(평가 없음) → 일반 4(61, 최신) 1(61) 5(평가 없음)
  // 평가가 하나도 없으면: 장인 먼저 + 각 묶음 안은 최신순
  const none = [b(1, false, null, 9), b(2, true, null, 1), b(3, false, null, 5), b(4, true, null, 3)];
  expect(none.sort(compareAllBuilds).map((x) => x.id)).toEqual([4, 2, 1, 3]);
});

test('비로그인도 본다: 공개 빌드만(숨긴 상대법·승인 대기 제외), 추천순(091), 줄 내용 (추천 수 대신 신뢰도)', async () => {
  seed();
  start('/builds');
  expect(await screen.findByRole('heading', { level: 1, name: /전체 빌드/ })).toBeDefined();
  expect(screen.queryByText(/장인 빌드가 먼저|누르면 그 상대법으로 갑니다/)).toBeNull(); // 6-87: 제목 아래 안내 문장 삭제
  expect(screen.getByRole('list', { name: '공개된 빌드 6개' })).toBeDefined(); // 스크린리더용 이름은 남김
  expect(rows().map((li) => li.querySelector('a').getAttribute('href'))).toEqual([
    '/champion/Darius/counter/Garen?build=203', // 90점 4명 (정렬 67.8)
    '/champion/Vayne/counter/Teemo?build=202', // 85점 3명 (63.1)
    '/champion/Darius/counter/Garen?build=201', // 90점 2명 (61.4) — 화면 점수가 같아도 평가가 적으면 뒤
    '/champion/Vayne/counter/Teemo?build=205', // 80점 1명 (55)
    '/champion/Vayne/counter/Teemo?build=204', // 70점 1명 (53.3)
    '/champion/Darius/counter/Garen?build=206', // 평가 없음 → 맨 뒤
  ]);
  const [first, , third] = rows();
  expect(matchupOf(first)).toBe('가렌 vs 다리우스'); // 내 챔피언 vs 상대
  expect(within(first).queryByText('장인 빌드')).toBeNull(); // design-1 E: 작성자 「장인」 태그가 보이는 줄은 「장인 빌드」 배지 없이
  expect(first.querySelector('.inf-build-name').textContent).toMatch(/^빌드 \d+$/); // 이름 없는 장인 빌드 = 「빌드 N」
  expect(first.querySelector('.skill-key').textContent).toBe('W');
  expect(first.querySelector('.trust-score .sr-only').textContent).toBe('신뢰도 90');
  expect(first.querySelector('.vote-count')).toBeNull(); // 추천 수는 없다
  expect(within(third).queryByText('장인 빌드')).toBeNull();
  expect(third.textContent).toContain('착취');
  expect(third.querySelector('.skill-key').textContent).toBe('E');
  expect(third.querySelector('.trust-score .sr-only').textContent).toBe('신뢰도 90');
  expect(rows()[5].querySelector('.trust-score').textContent).toBe('신뢰도-신뢰도 평가 없음'); // 평가 없음 = 「-」
  expect(document.querySelector('.all-builds').textContent).not.toMatch(/평가 \d+명/); // 평가 인원수는 어디에도 없다
  // 강조선 = 장인 빌드 뱃지와 같은 판정 (뱃지가 있는 줄만 주황)
  expect(rows().map((li) => li.classList.contains('is-influencer'))).toEqual([true, true, false, false, false, false]);
  expect(rows().every((li) => li.classList.contains('build-card'))).toBe(true);
  expect(rows().some((li) => !!li.querySelector('.inf-build-tag'))).toBe(false); // /builds는 장인 닉네임이 늘 보여 배지를 안 그린다 (강조선만)
  expect(screen.queryByRole('navigation', { name: '쪽 이동' })).toBeNull(); // 20개 이하면 쪽 번호 없음
});

test('닉네임을 정하기 전인 회원도 본다', async () => {
  seed();
  fakeLogin('u-new', { nickname: null });
  start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(6));
  expect(where()).toBe('/builds');
});

test('줄을 누르면 그 상대법 화면(그 빌드를 고른 채로)', async () => {
  seed();
  start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(6));
  fireEvent.click(rows()[2].querySelector('a'));
  expect(where()).toBe('/champion/Darius/counter/Garen?build=201');
});

const pager = () => screen.getByRole('navigation', { name: '쪽 이동' });
const pagerLabels = () => within(pager()).getAllByRole('listitem').map((li) => li.textContent);

test('20개씩 쪽 번호 — 쪽은 주소(?page=)에 남아 상대법에 갔다 와도 그대로, 쪽을 바꾸면 목록 맨 위로', async () => {
  many(45);
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(20));
  expect(pagerLabels()).toEqual(['이전', '1', '2', '3', '다음']);
  expect(within(pager()).getByRole('button', { name: '1쪽' })).toHaveAttribute('aria-current', 'page');
  expect(within(pager()).getByRole('button', { name: '이전 쪽' })).toBeDisabled();
  fireEvent.click(within(pager()).getByRole('button', { name: '2쪽' }));
  await waitFor(() => expect(where()).toBe('/builds?page=2'));
  // 6-154: 새 쪽은 서버에서 받아 온다 → 받은 뒤에 바뀌고, 그때 맨 위로·첫 줄로 초점
  await waitFor(() => expect(rows()[0].querySelector('a').getAttribute('href')).toMatch(/build=320$/)); // 21번째 (신뢰도순)
  expect(rows()).toHaveLength(20);
  expect(within(pager()).getByRole('button', { name: '2쪽' })).toHaveAttribute('aria-current', 'page');
  await waitFor(() => expect(document.activeElement).toBe(rows()[0].querySelector('a'))); // 새 쪽의 첫 줄로 초점
  expect(scroll).toHaveBeenCalled(); // 목록 맨 위로
  fireEvent.click(rows()[5].querySelector('a'));
  expect(where()).toMatch(/^\/champion\/Darius\/counter\/Garen\?build=/);
  nav(-1);
  await waitFor(() => expect(where()).toBe('/builds?page=2'));
  await waitFor(() => expect(rows()[0].querySelector('a').getAttribute('href')).toMatch(/build=320$/)); // 뒤로 와도 같은 쪽
  fireEvent.click(within(pager()).getByRole('button', { name: '다음 쪽' }));
  await waitFor(() => expect(where()).toBe('/builds?page=3'));
  await waitFor(() => expect(rows()).toHaveLength(5)); // 마지막 쪽 45 - 40
  expect(within(pager()).getByRole('button', { name: '다음 쪽' })).toBeDisabled();
  fireEvent.click(within(pager()).getByRole('button', { name: '1쪽' }));
  await waitFor(() => expect(where()).toBe('/builds')); // 1쪽이면 주소에 없음
  delete Element.prototype.scrollIntoView;
});

test('?page=이 이상하면 1쪽, 너무 크면 마지막 쪽 (예전 ?n= 주소도 죽지 않음)', async () => {
  many(45);
  const first = start('/builds?page=abc');
  await waitFor(() => expect(rows()).toHaveLength(20));
  expect(within(pager()).getByRole('button', { name: '1쪽' })).toHaveAttribute('aria-current', 'page');
  first.unmount();
  const second = start('/builds?page=99');
  await waitFor(() => expect(rows()).toHaveLength(5));
  expect(within(pager()).getByRole('button', { name: '3쪽' })).toHaveAttribute('aria-current', 'page');
  second.unmount();
  start('/builds?n=40');
  await waitFor(() => expect(rows()).toHaveLength(20));
});

test('23개(지금 정도)면 20개 + 3개, 쪽 번호 이전 · 1 2 · 다음', async () => {
  many(23);
  start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(20));
  expect(pagerLabels()).toEqual(['이전', '1', '2', '다음']);
  fireEvent.click(within(pager()).getByRole('button', { name: '2쪽' }));
  await waitFor(() => expect(rows()).toHaveLength(3));
});

test('쪽이 많으면 일부만: 1 … 4 5 6 … 12 (폰에서는 1 … 5 … 12), 사이가 한 쪽뿐이면 그 번호', () => {
  const text = (page, pages, compact) => pageItems(page, pages, compact).map((i) => (i.kind === 'gap' ? '…' : i.n)).join(' ');
  expect(text(1, 1)).toBe('');
  expect(text(1, 3)).toBe('1 2 3');
  expect(text(5, 7)).toBe('1 2 3 4 5 6 7');
  expect(text(5, 12)).toBe('1 … 4 5 6 … 12');
  expect(text(1, 12)).toBe('1 2 … 12');
  expect(text(2, 12)).toBe('1 2 3 … 12');
  expect(text(3, 12)).toBe('1 2 3 4 … 12');
  expect(text(4, 12)).toBe('1 2 3 4 5 … 12'); // 사이가 한 쪽(2)뿐이면 점 대신 번호
  expect(text(11, 12)).toBe('1 … 10 11 12');
  expect(text(12, 12)).toBe('1 … 11 12');
  expect(text(5, 12, true)).toBe('1 … 5 … 12');
  expect(text(1, 12, true)).toBe('1 … 12');
  expect(text(2, 12, true)).toBe('1 2 … 12');
  expect(text(12, 12, true)).toBe('1 … 12');
  expect(text(3, 4, true)).toBe('1 2 3 4'); // 4쪽 이하는 폰에서도 전부
  expect(text(3, 5, true)).toBe('1 … 3 … 5');
});

test('내가 차단한 사람의 빌드는 숨기고 몇 개 숨겼는지 알려 준다 (개수 문장은 전체 기준)', async () => {
  seed();
  fakeLogin('u-me', { nickname: '나' });
  const blockedId = TABLES.builds.find((b) => b.id === 201).author_id;
  TABLES.user_blocks.push({ blocker_id: 'u-me', blocked_id: blockedId, blocked: { nickname: '일반A' } });
  start('/builds');
  expect(await screen.findByText('차단한 사용자의 빌드 1개는 숨겼습니다.')).toHaveAttribute('role', 'note');
  await waitFor(() => expect(rows()).toHaveLength(5));
  expect(rows().some((li) => li.querySelector('a').getAttribute('href').endsWith('build=201'))).toBe(false);
  expect(screen.getByRole('list', { name: '공개된 빌드 6개' })).toBeDefined();
});

test('빌드가 없으면 안내, 불러오기 실패면 오류와 다시 시도', async () => {
  TABLES.builds = [];
  const first = start('/builds');
  expect(await screen.findByText('아직 공개된 빌드가 없습니다.')).toBeDefined();
  first.unmount();
  fakeState.error = 'boom';
  invalidateAllBuilds(); // 6-154: 1분 재사용 → 1분이 지난 것처럼
  clearScreenCache(); // 6-171: 화면 데이터 기억도 없을 때만 오류 화면 (있으면 저장된 값을 그대로 둔다 — screenCache171)
  start('/builds');
  expect(await screen.findByRole('button', { name: /다시/ })).toBeDefined();
});

test('배지 숫자 = 목록 개수 (같은 조건: 숨긴 상대법 밑 빌드는 배지도 세지 않음, 목록을 받으면 배지도 그 숫자)', async () => {
  seed();
  expect(await getPublicBuildCount()).toBe(6);
  invalidateBuildCount();
  start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(6));
  const before = fakeState.queryLog.length;
  expect(await getPublicBuildCount()).toBe(6); // 목록이 맞춰 둔 값 — 다시 묻지 않음
  expect(fakeState.queryLog.length).toBe(before);
});

test('첫 화면 배지는 /builds로 가는 링크 (스크린리더: 숫자 문장 + "전체 빌드 목록 보기", 눈에 보이는 부분은 aria-hidden)', async () => {
  seed();
  start('/');
  const link = await screen.findByRole('link', { name: '지금까지 6개의 빌드가 등록되었습니다. 전체 빌드 목록 보기' });
  expect(link).toHaveAttribute('href', '/builds');
  expect(link.querySelector('.build-count-visual')).toHaveAttribute('aria-hidden', 'true');
  expect(link.querySelector('.build-count-go')).not.toBeNull(); // 오른쪽 작은 ›
  fireEvent.click(link);
  expect(where()).toBe('/builds');
  await waitFor(() => expect(rows()).toHaveLength(6));
  expect(screen.getByRole('button', { name: '뒤로 가기' })).toBeDefined(); // 상단 ← (6-78 규칙: 그 밖의 모든 화면)
});

test('091 추천순 화면: 신뢰도가 낮은 장인 빌드도 일반 빌드보다 앞, 평가 없는 장인 빌드는 장인 묶음 맨 뒤 — 최신순은 장인 먼저 없음', async () => {
  TABLES.builds = [
    fakeBuild(501, user('일반고득점'), { ...tr(100, 9), created_at: day(1), counter: GAREN_DARIUS, counter_id: 11 }),
    fakeBuild(502, inf('장인저득점'), { ...tr(20, 1), created_at: day(2), counter: GAREN_DARIUS, counter_id: 11 }),
    fakeBuild(503, inf('장인평가없음'), { created_at: day(9), counter: TEEMO_VAYNE, counter_id: 12 }),
    fakeBuild(504, user('일반평가없음'), { created_at: day(8), counter: TEEMO_VAYNE, counter_id: 12 }),
  ];
  start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(4));
  expect(screen.getByRole('button', { name: '추천순' })).toHaveAttribute('aria-pressed', 'true');
  const order = () => rows().map((li) => Number(li.querySelector('a').getAttribute('href').split('build=')[1]));
  expect(order()).toEqual([502, 503, 501, 504]);
  expect(fakeState.rpcCalls.filter((c) => c.name === 'all_builds_page').at(-1)?.args ?? { p_sort: 'recommended' }).toMatchObject({ p_sort: 'recommended' });
  fireEvent.click(screen.getByRole('button', { name: '최신순' }));
  await waitFor(() => expect(order()).toEqual([503, 504, 502, 501]));
});
