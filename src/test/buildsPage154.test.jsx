// SPEC 6-154: 전체 빌드 목록(/builds) 서버 쪽 나누기 — 085 all_builds_page로 한 쪽(20개)만 받기, 085 전 DB(PGRST202)면 예전 방식,
// 1분 재사용(빌드 등록·수정·숨김, 상대법 승인·숨김 때 지움), 너무 큰 쪽은 주소도 고침, 카드 모양(장인이 아닌 작성자)은 예전과 같음, GA 그대로
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { resetCountUp } from '../components/BuildCountBadge';
import BuildRow from '../components/BuildRow';
import { BUILD_PAGE_SIZE } from '../components/Pagination';
import { ALL_BUILDS_CACHE_MS, ALL_BUILDS_PAGE_SIZE, getAllBuildsPage, getAllPublicBuilds, invalidateAllBuilds } from '../api/allBuilds';
import { getPublicBuildCount, invalidateBuildCount } from '../api/buildCount';
import { hideBuild } from '../api/builds';
import { compareAllBuilds, compareRecentBuilds } from '../lib/wikiBuild';
import { deps, reportPageView, resetAnalyticsForTest, startAnalytics } from '../lib/analytics';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeBuild, fakeLogin, fakeState } from './fakeSupabase';

beforeEach(() => {
  invalidateBuildCount();
  resetCountUp();
  window.matchMedia = undefined;
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); resetAnalyticsForTest(); vi.restoreAllMocks(); });

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const rows = () => [...document.querySelectorAll('.all-builds > li')];
const ids = () => rows().map((li) => Number(li.querySelector('a').getAttribute('href').match(/build=(\d+)$/)[1]));
const pager = () => screen.getByRole('navigation', { name: '쪽 이동' });
const calls = () => fakeState.allBuildsCalls;
/** 예전 방식으로 공개 빌드를 다 받는 조회 (builds 표를 직접 읽음) */
const fullReads = () => fakeState.queryLog.filter((q) => q.table === 'builds' && q.kind !== 'rpc').length;

const GAREN_DARIUS = { id: 11, target_champion: 'Darius', counter_champion: 'Garen', status: 'approved' };
const TEEMO_VAYNE = { id: 12, target_champion: 'Vayne', counter_champion: 'Teemo', status: 'approved' };
const HIDDEN = { id: 13, target_champion: 'Kennen', counter_champion: 'Garen', status: 'hidden' };
const inf = (nickname) => ({ nickname, level: 5, main_title: null, influencer: 'streamer', photo_path: null });
const user = (nickname) => ({ nickname, level: 1, main_title: null, influencer: null });
const day = (d, h = 0) => `2026-11-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00Z`;

/** 섞인 빌드 n개: 장인·일반·탈퇴, 신뢰도(090)·시각이 겹치는 것·평가 없는 것, 숨긴 상대법 밑·대기 빌드 (규칙이 갈리는 경우를 고루) */
function mixed(n) {
  TABLES.builds = Array.from({ length: n }, (_, i) => {
    const who = i % 7 === 0 ? inf(`장인${i}`) : i % 11 === 0 ? null : user(`유저${i}`);
    const counter = i % 3 === 0 ? TEEMO_VAYNE : GAREN_DARIUS;
    return fakeBuild(400 + i, who, {
      up_count: (i * 7) % 5, ...(i % 6 === 5 ? {} : { trust_count: 1, trust_score: 50 + ((i * 7) % 5), trust_rank: 50 + ((i * 7) % 5) }), created_at: day(1 + (i % 9), i % 2), counter, counter_id: counter.id, name: i % 4 ? `빌드${i}` : null, seq: i + 1,
    });
  });
  TABLES.builds.push(fakeBuild(399, inf('숨김밑'), { up_count: 99, counter: HIDDEN, counter_id: 13 }));
  TABLES.builds.push(fakeBuild(398, user('대기'), { status: 'pending', up_count: 99, counter: GAREN_DARIUS, counter_id: 11 }));
}
/** 모든 쪽을 넘기며 줄 id를 모은다 */
async function walk() {
  const out = [];
  for (let p = 1; ; p += 1) {
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    await waitFor(() => expect(document.querySelector('.all-builds[aria-busy]')).toBeNull());
    out.push(...ids());
    const next = document.querySelector('.pagination') ? within(pager()).getByRole('button', { name: '다음 쪽' }) : null;
    if (!next || next.disabled) return out;
    const before = ids()[0];
    fireEvent.click(next);
    await waitFor(() => expect(ids()[0]).not.toBe(before));
  }
}

test('한 쪽 개수는 화면 쪽 번호와 같고(20), 캐시는 1분', () => {
  expect(ALL_BUILDS_PAGE_SIZE).toBe(BUILD_PAGE_SIZE);
  expect(BUILD_PAGE_SIZE).toBe(20);
  expect(ALL_BUILDS_CACHE_MS).toBe(60 * 1000);
});

test('서버 방식: 한 쪽에 한 번 묻고(20개), 공개 빌드 전부를 받지 않는다', async () => {
  mixed(45);
  start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(20));
  expect(calls()).toEqual([{ p_sort: 'recommended', p_page: 1, p_size: 20, me: null }]);
  expect(fullReads()).toBe(0);
  fireEvent.click(within(pager()).getByRole('button', { name: '2쪽' }));
  await waitFor(() => expect(calls()).toHaveLength(2));
  expect(calls()[1]).toEqual({ p_sort: 'recommended', p_page: 2, p_size: 20, me: null });
  expect(fullReads()).toBe(0);
});

test('순서: 서버 방식으로 모든 쪽을 넘긴 순서 = 예전 방식(전부 받아 compareAllBuilds / compareRecentBuilds) — 신뢰도순·최신순', async () => {
  mixed(53);
  const old = await getAllPublicBuilds();
  const expectRec = [...old].sort(compareAllBuilds).map((b) => b.id);
  const expectNew = [...old].sort(compareRecentBuilds).map((b) => b.id);
  expect(expectRec).not.toEqual(expectNew);
  start('/builds');
  expect(await walk()).toEqual(expectRec);
  cleanup();
  start('/builds?sort=recent');
  expect(await walk()).toEqual(expectNew);
  // 함수가 없는 DB(예전 방식)로 그린 화면도 같은 순서
  cleanup(); invalidateAllBuilds(); fakeState.allBuildsMissing = true;
  start('/builds');
  expect(await walk()).toEqual(expectRec);
  cleanup();
  start('/builds?sort=recent');
  expect(await walk()).toEqual(expectNew);
});

test('085 전 DB(PGRST202): 예전처럼 전부 받아 같은 화면(순서·쪽·차단 안내·개수) — 함수는 한 번만 묻고 다시 묻지 않는다', async () => {
  mixed(45);
  fakeState.allBuildsMissing = true;
  const blockedId = TABLES.builds.find((b) => b.id === 401).author_id;
  fakeLogin('u-me', { nickname: '나' });
  TABLES.user_blocks.push({ blocker_id: 'u-me', blocked_id: blockedId, blocked: { nickname: '유저1' } });
  start('/builds');
  expect(await screen.findByText('차단한 사용자의 빌드 1개는 숨겼습니다.')).toHaveAttribute('role', 'note');
  await waitFor(() => expect(rows()).toHaveLength(20));
  expect(ids()).not.toContain(401);
  expect(screen.getByRole('list', { name: '공개된 빌드 45개' })).toBeDefined();
  expect(calls()).toHaveLength(1);
  expect(fullReads()).toBeGreaterThan(0);
  const reads = fullReads();
  fireEvent.click(within(pager()).getByRole('button', { name: '3쪽' }));
  await waitFor(() => expect(where()).toBe('/builds?page=3'));
  await waitFor(() => expect(rows()).toHaveLength(4)); // 보이는 44개 → 마지막 쪽 4개
  expect(calls()).toHaveLength(1); // 함수가 없다고 기억 → 다시 묻지 않음
  expect(fullReads()).toBe(reads); // 1분 안이면 전부 받은 것을 다시 쓴다(쪽을 오가도 다시 받지 않음)
  expect(await getPublicBuildCount()).toBe(45); // 배지 = 전체(차단 포함)
});

test('함수가 없다는 것 말고 다른 실패는 예전 방식으로 숨기지 않고 오류·다시 시도 (api_error 측정 그대로)', async () => {
  mixed(5);
  fakeState.allBuildsError = 'DB가 바쁩니다';
  start('/builds');
  expect(await screen.findByRole('button', { name: /다시/ })).toBeDefined();
  expect(fullReads()).toBe(0);
  fakeState.allBuildsError = null;
  fireEvent.click(screen.getByRole('button', { name: /다시/ }));
  await waitFor(() => expect(rows()).toHaveLength(5)); // 실패는 기억하지 않는다
});

test('1분 재사용: 다시 열어도 묻지 않고, 1분이 지나거나 빌드를 숨기면(등록·수정·숨김 공통 경로) 새로 묻는다', async () => {
  mixed(5);
  let now = Date.parse('2026-12-04T00:00:00Z');
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const first = start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(5));
  first.unmount();
  const again = start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(5));
  expect(calls()).toHaveLength(1);
  again.unmount();
  now += ALL_BUILDS_CACHE_MS + 1;
  const later = start('/builds');
  await waitFor(() => expect(calls()).toHaveLength(2));
  later.unmount();
  fakeLogin('u-op', { nickname: '운영', role: 'admin' });
  await hideBuild(401, '검사'); // 빌드 쓰기 함수(api/builds.js rpc)가 성공하면 지운다
  start('/builds');
  await waitFor(() => expect(calls()).toHaveLength(3));
});

test('getAllBuildsPage: 같은 사람·차단 목록·정렬·쪽이면 같은 결과, 하나라도 다르면 새로 묻는다', async () => {
  mixed(25);
  await getAllBuildsPage({ sort: 'recommended', page: 1 });
  await getAllBuildsPage({ sort: 'recommended', page: '1' });
  expect(calls()).toHaveLength(1);
  await getAllBuildsPage({ sort: 'recent', page: 1 });
  await getAllBuildsPage({ sort: 'recommended', page: 2 });
  await getAllBuildsPage({ sort: 'recommended', page: 1, userId: 'u-x' });
  await getAllBuildsPage({ sort: 'recommended', page: 1, userId: 'u-x', blockKey: 'u-401' });
  expect(calls()).toHaveLength(5);
});

test('너무 큰 쪽(?page=999)은 서버가 마지막 쪽으로 맞추고 주소도 고친다 — 고친 주소로 다시 묻지 않음', async () => {
  mixed(45);
  start('/builds?page=999');
  await waitFor(() => expect(where()).toBe('/builds?page=3'));
  await waitFor(() => expect(rows()).toHaveLength(5));
  expect(within(pager()).getByRole('button', { name: '3쪽' })).toHaveAttribute('aria-current', 'page');
  expect(calls().map((c) => c.p_page)).toEqual([999]);
  cleanup();
  start('/builds?page=abc&sort=recent');
  await waitFor(() => expect(where()).toBe('/builds?sort=recent')); // 이상한 값 → 1쪽(주소에 없음), 정렬은 그대로
});

test('정렬 칩: 1쪽으로 돌아가 그 정렬로 묻는다, 받는 동안 보던 목록은 그대로(aria-busy)', async () => {
  mixed(45);
  start('/builds?page=2');
  await waitFor(() => expect(rows()).toHaveLength(20));
  let release;
  fakeState.allBuildsDelay = new Promise((r) => { release = r; });
  fireEvent.click(screen.getByRole('button', { name: '최신순' }));
  expect(where()).toBe('/builds?sort=recent');
  await waitFor(() => expect(calls().at(-1)).toMatchObject({ p_sort: 'recent', p_page: 1 }));
  expect(rows()).toHaveLength(20); // 빈 화면·로딩으로 바뀌지 않음
  release();
  await waitFor(() => expect(screen.getByRole('list', { name: /공개된 빌드/ })).not.toHaveAttribute('aria-busy'));
});

test('로그인한 사람: 로그인 확인이 끝난 뒤 그 사람으로 묻는다(비로그인으로 먼저 묻지 않음)', async () => {
  mixed(10);
  fakeLogin('u-me', { nickname: '나' });
  start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(10));
  expect(calls().map((c) => c.me)).toEqual(['u-me']);
});

test('차단 목록을 받으면(또는 바뀌면) 그 목록으로 다시 묻고, 서버가 숨긴 수를 알려 준다', async () => {
  mixed(10);
  const blockedId = TABLES.builds.find((b) => b.id === 401).author_id;
  fakeLogin('u-me', { nickname: '나' });
  TABLES.user_blocks.push({ blocker_id: 'u-me', blocked_id: blockedId, blocked: { nickname: '유저1' } });
  start('/builds');
  expect(await screen.findByText('차단한 사용자의 빌드 1개는 숨겼습니다.')).toBeDefined();
  await waitFor(() => expect(rows()).toHaveLength(9));
  expect(ids()).not.toContain(401);
  expect(calls().every((c) => c.me === 'u-me')).toBe(true);
  expect(calls().length).toBeLessThanOrEqual(2); // 로그인 직후 한 번 + 차단 목록을 받은 뒤 한 번
});

test('조건 3: 장인이 아닌 작성자의 카드는 서버 줄(author null)이어도 예전 줄(닉네임 있음)과 똑같이 그려진다 — 일반·탈퇴·장인 모두', () => {
  const champs = { Garen: { id: 'Garen', name: '가렌', image: 'Garen.png' }, Darius: { id: 'Darius', name: '다리우스', image: 'Darius.png' } };
  const base = { id: 7, name: null, seq: 3, max_skill: 'Q', up: 4, difficulty: 3.5, created_at: day(2), target: 'Darius', mine: 'Garen' };
  const html = (b) => renderToStaticMarkup(<MemoryRouter><ul><BuildRow b={b} champs={champs} /></ul></MemoryRouter>);
  // 일반 회원: 예전 줄은 author_id·닉네임이 있었고, 새 줄은 author null
  const oldMember = html({ ...base, author_id: 'u-1', author: { influencer: null, nickname: '일반닉', photo_path: null } });
  const newMember = html({ ...base, author_id: null, author: null });
  expect(newMember).toBe(oldMember);
  expect(oldMember).not.toContain('일반닉'); // 예전에도 일반 회원 닉네임은 카드에 없었다
  // 탈퇴: 예전 줄도 author_id·author가 null이었다 → 서버 줄과 입력이 같다
  // 장인: 닉네임·사진·뱃지·주황 카드 그대로 (author_id만 없음)
  const a = { influencer: 'streamer', nickname: '장인닉', photo_path: null };
  const oldInf = html({ ...base, author_id: 'u-2', author: a });
  expect(html({ ...base, author_id: null, author: a })).toBe(oldInf);
  expect(oldInf).toContain('장인닉');
  expect(oldInf).toContain('is-influencer');
});

test('design-1 E: 작성자 「장인」 태그가 보이는 줄에서는 「장인 빌드」 배지를 빼고 이름만, 닉네임 없는 줄(저장한 빌드)은 배지 그대로', () => {
  const champs = { Garen: { id: 'Garen', name: '가렌', image: 'Garen.png' }, Darius: { id: 'Darius', name: '다리우스', image: 'Darius.png' } };
  const base = { id: 8, name: '정석 빌드', seq: 1, max_skill: 'Q', up: 2, difficulty: null, created_at: day(1), target: 'Darius', mine: 'Garen' };
  const html = (b) => renderToStaticMarkup(<MemoryRouter><ul><BuildRow b={b} champs={champs} /></ul></MemoryRouter>);
  const withAuthor = html({ ...base, author: { influencer: 'streamer', nickname: '장인닉', photo_path: null } });
  expect(withAuthor).toContain('장인닉');
  expect(withAuthor).not.toContain('장인 빌드');
  expect(withAuthor).toContain('정석 빌드');
  expect(withAuthor).toContain('is-influencer');
  const noName = html({ ...base, name: null, author: { influencer: 'streamer', nickname: '장인닉', photo_path: null } });
  expect(noName).toContain('빌드 1'); // 이름 없는 장인 빌드는 배지 대신 「빌드 N」
  const saved = html({ ...base, author: { influencer: 'streamer' } }); // 저장한 빌드: 닉네임을 모른다
  expect(saved).toContain('장인 빌드');
});

test('화면: 일반 카드에는 닉네임이 없고 장인 카드에는 닉네임, 서버 응답에도 일반 회원 닉네임이 없다', async () => {
  TABLES.builds = [
    fakeBuild(501, user('일반닉'), { up_count: 1, counter: GAREN_DARIUS, counter_id: 11 }),
    fakeBuild(502, inf('장인닉'), { up_count: 0, counter: GAREN_DARIUS, counter_id: 11 }),
  ];
  const page = await getAllBuildsPage({ sort: 'recommended', page: 1 });
  expect(JSON.stringify(page)).not.toContain('일반닉');
  expect(page.items.map((b) => b.author_id)).toEqual([null, null]);
  invalidateAllBuilds();
  start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(2));
  expect(rows()[0].textContent).toContain('장인닉');
  expect(rows()[1].textContent).not.toContain('일반닉');
});

test('빈 목록·전부 차단: 예전 문장 그대로 + empty_result_view(builds)', async () => {
  TABLES.builds = [];
  const first = start('/builds');
  expect(await screen.findByText('아직 공개된 빌드가 없습니다.')).toBeDefined();
  first.unmount();
  invalidateAllBuilds();
  TABLES.builds = [fakeBuild(601, user('막힘'), { counter: GAREN_DARIUS, counter_id: 11 })];
  fakeLogin('u-me', { nickname: '나' });
  TABLES.user_blocks.push({ blocker_id: 'u-me', blocked_id: 'u-501', blocked: { nickname: '막힘' } });
  TABLES.builds[0].author_id = 'u-501';
  start('/builds');
  expect(await screen.findByText('보여 줄 빌드가 없습니다.')).toBeDefined();
  expect(screen.getByText('차단한 사용자의 빌드 1개는 숨겼습니다.')).toBeDefined();
});

test('GA: 카드를 누르면 build_open(click) — card_kind는 장인 influencer · 일반 member 그대로, pagination 쪽 번호 그대로', async () => {
  deps.prod = () => true; deps.host = () => 'top-lane-counter.pages.dev'; deps.origin = () => 'https://top-lane-counter.pages.dev';
  startAnalytics(); reportPageView({ pathname: '/builds', known: true, operator: false });
  mixed(45);
  start('/builds');
  await waitFor(() => expect(rows()).toHaveLength(20));
  const sent = (name) => (window.dataLayer ?? []).map((x) => [...x]).filter((e) => e[0] === 'event' && e[1] === name).map((e) => e[2]);
  const isInf = (li) => li.matches('.is-influencer') || !!li.querySelector('.is-influencer');
  const infRow = rows().find(isInf);
  const memberRow = rows().find((li) => !isInf(li));
  [infRow, memberRow].forEach((li) => li.querySelector('a').addEventListener('click', (e) => e.preventDefault()));
  fireEvent.click(infRow.querySelector('a'));
  fireEvent.click(memberRow.querySelector('a'));
  expect(sent('build_open').map((e) => [e.build_type, e.card_kind])).toEqual([['click', 'influencer'], ['click', 'member']]);
  fireEvent.click(within(pager()).getByRole('button', { name: '2쪽' }));
  expect(sent('pagination').map((e) => e.page_number)).toEqual([2]);
});
