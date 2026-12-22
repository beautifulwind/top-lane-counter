// 리뷰 반영 (뒤로가기 기록): 1단계 조사에서 "확실"로 적은 경로 1~6·8 + 완료 안내 한 번만(7)
// 뒤로가기 = navigate(-1) — 브라우저 뒤로·안드로이드 하드웨어 뒤로(history.back)·상단 ←가 모두 같은 한 걸음이다 (lib/backButton.js)
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { AppRoutes } from '../App';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeLogin, fakePost } from './fakeSupabase';
import { pickMore } from './moreMenu';
import { fillWikiBuild } from './buildHelpers';
import { resetHistoryTrackForTest } from '../lib/historyNav';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  resetHistoryTrackForTest();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

let nav = null;
function Probe() {
  const l = useLocation();
  nav = useNavigate();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}
const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Probe /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
/** 화면 안 링크를 누른 것처럼 한 화면 더 쌓는다 (push) */
const go = async (to) => { await act(async () => { nav(to); }); };
/** 브라우저·하드웨어 뒤로가기 한 번 */
const back = async () => { await act(async () => { nav(-1); }); };
const topBack = () => screen.getByRole('button', { name: '뒤로 가기' });
const MATCHUP = '/champion/Darius/counter/Quinn';
const myPost = () => TABLES.posts.push(fakePost(1, { title: '내 글', created_at: new Date().toISOString() }));

test('경로 1: 목록 → 글 → "← 탑신병자 커뮤니티" → 목록 → 뒤로 → 글로 되돌아가지 않고 목록 전 화면', async () => {
  myPost();
  start('/');
  await go('/board');
  fireEvent.click(await screen.findByRole('link', { name: /내 글/ }));
  await screen.findByRole('heading', { level: 1, name: '내 글' });
  expect(topBack()).toBeDefined(); // 상단 ←도 보인다
  fireEvent.click(screen.getByRole('link', { name: '← 탑신병자 커뮤니티' }));
  await vi.waitFor(() => expect(where()).toBe('/board'));
  await back();
  expect(where()).toBe('/');
});

test('경로 1 (알림·공유 링크로 글에 바로 들어옴): ← 링크·상단 ← 모두 목록으로, 사이트 밖으로 나가지 않는다', async () => {
  myPost();
  start('/board/1');
  await screen.findByRole('heading', { level: 1, name: '내 글' });
  fireEvent.click(screen.getByRole('link', { name: '← 탑신병자 커뮤니티' }));
  await vi.waitFor(() => expect(where()).toBe('/board'));
  cleanup();
  resetHistoryTrackForTest();
  start('/board/1');
  await screen.findByRole('heading', { level: 1, name: '내 글' });
  fireEvent.click(topBack());
  await vi.waitFor(() => expect(where()).toBe('/board'));
});

test('경로 2: 글 → ⋮ 고치기 → 저장 → 글 → 뒤로 → 같은 글이 또 나오지 않고 목록', async () => {
  myPost();
  fakeLogin('u-old');
  start('/board');
  fireEvent.click(await screen.findByRole('link', { name: /내 글/ }));
  await screen.findByRole('button', { name: '글 더보기' });
  pickMore(screen, '고치기', '글 더보기');
  fireEvent.change(await screen.findByLabelText('제목'), { target: { value: '내 글 (고침)' } });
  fireEvent.click(screen.getByRole('button', { name: '고친 내용 저장' }));
  expect(await screen.findByText('글을 고쳤습니다.')).toBeDefined();
  expect(where()).toBe('/board/1');
  await back();
  expect(where()).toBe('/board');
});

test('고치기 [취소]·"← 글로 돌아가기": 고치기 화면이 기록에 남지 않는다', async () => {
  myPost();
  fakeLogin('u-old');
  start('/board');
  fireEvent.click(await screen.findByRole('link', { name: /내 글/ }));
  await screen.findByRole('button', { name: '글 더보기' });
  pickMore(screen, '고치기', '글 더보기');
  fireEvent.click(await screen.findByRole('link', { name: '취소' }));
  await vi.waitFor(() => expect(where()).toBe('/board/1'));
  await back();
  expect(where()).toBe('/board');
});

test('경로 3: 목록 → 글쓰기 → [취소] → 목록 → 뒤로 → 글쓰기 화면이 아니라 그 전 화면', async () => {
  fakeLogin('u-old');
  start('/');
  await go('/board');
  fireEvent.click(await screen.findByRole('link', { name: '글쓰기' }));
  await screen.findByRole('heading', { level: 1, name: '글쓰기' });
  expect(topBack()).toBeDefined();
  fireEvent.click(screen.getByRole('link', { name: '취소' }));
  await vi.waitFor(() => expect(where()).toBe('/board'));
  await back();
  expect(where()).toBe('/');
});

test('새 글: 목록 → 글쓰기 → 올리기 → 새 글 → 뒤로 → 목록 (글쓰기 화면은 남지 않는다)', async () => {
  fakeLogin('u-old');
  start('/board');
  fireEvent.click(await screen.findByRole('link', { name: '글쓰기' }));
  fireEvent.change(await screen.findByLabelText('제목'), { target: { value: '새 글 제목' } });
  fireEvent.change(screen.getByLabelText('본문'), { target: { value: '본문' } });
  fireEvent.click(screen.getByRole('button', { name: '글 올리기' }));
  expect(await screen.findByText('글을 올렸습니다.')).toBeDefined();
  expect(where()).toMatch(/^\/board\/\d+$/);
  await back();
  expect(where()).toBe('/board');
});

test('경로 4: 목록(3쪽) → 글 → 지우기 → 목록 → 뒤로 → 같은 목록이 또 나오지 않는다 (쪽은 그대로)', async () => {
  for (let i = 2; i <= 50; i += 1) TABLES.posts.push(fakePost(i, { title: `남의 글 ${i}`, author_id: 'u-x', created_at: `2026-11-01T00:${String(i).padStart(2, '0')}:00Z` }));
  myPost();
  fakeLogin('u-old');
  start('/');
  await go('/board?page=3');
  await screen.findByRole('list', { name: '글 목록' });
  await go('/board/1');
  await screen.findByRole('button', { name: '글 더보기' });
  pickMore(screen, '지우기', '글 더보기');
  fireEvent.click(within(screen.getByRole('group', { name: '글을 지우시겠습니까?' })).getByRole('button', { name: '지우기' }));
  expect(await screen.findByText('글을 지웠습니다.')).toBeDefined();
  expect(where()).toBe('/board?page=3');
  await back();
  expect(where()).toBe('/');
});

test('경로 5: 상대법 → + 새 빌드 → 등록 → 상대법 → 뒤로 → 빌드 등록 화면이 아니라 그 전 화면', async () => {
  fakeLogin('u-old');
  start('/champion/Darius');
  await go(MATCHUP);
  fireEvent.click(await screen.findByRole('link', { name: '+ 새 빌드' }));
  await screen.findByRole('heading', { name: /새 빌드/ });
  fillWikiBuild({ name: '착취 탱커' });
  fireEvent.click(screen.getByRole('button', { name: '빌드 등록' }));
  expect(await screen.findByText('새 빌드를 등록했습니다.')).toBeDefined();
  expect(where()).toMatch(new RegExp(`^${MATCHUP}\\?build=\\d+$`));
  await back();
  expect(where()).toBe('/champion/Darius');
});

test('경로 5 (빌드 수정): 상대법 → 빌드 수정 → 저장 → 상대법 → 뒤로 → 그 전 화면', async () => {
  fakeLogin('u-old');
  start('/champion/Darius');
  await go(`${MATCHUP}?build=103`);
  fireEvent.click(await screen.findByRole('link', { name: '빌드 수정' }));
  fireEvent.change(await screen.findByLabelText('빌드 이름 (선택)'), { target: { value: '견제형' } });
  fireEvent.click(screen.getByRole('button', { name: '수정 저장' }));
  expect(await screen.findByText('빌드를 수정했습니다.')).toBeDefined();
  expect(where()).toBe(`${MATCHUP}?build=103`);
  await back();
  expect(where()).toBe('/champion/Darius');
});

test('경로 6 (웹·이미 회원): 글 → 로그인 → 로그인됨 → 글 → 뒤로 → 같은 글이 또 나오지 않는다', async () => {
  myPost();
  start('/board');
  fireEvent.click(await screen.findByRole('link', { name: /내 글/ }));
  await screen.findByRole('heading', { level: 1, name: '내 글' });
  // 추천을 눌러 로그인으로 가는 길과 같은 state (from + steps 1)
  await act(async () => { nav('/login', { state: { steps: 1, from: '/board/1' } }); });
  await screen.findByRole('heading', { level: 1, name: /로그인/ });
  await act(async () => { fakeLogin('u-old'); });
  await vi.waitFor(() => expect(where()).toBe('/board/1'));
  await back();
  expect(where()).toBe('/board');
});

test('로그인이 필요한 화면에 바로 들어와 로그인하면 그 화면으로 바뀐다 (replace, steps 없음)', async () => {
  start('/');
  await go('/me');
  await vi.waitFor(() => expect(where()).toBe('/login'));
  await act(async () => { fakeLogin('u-old'); });
  await vi.waitFor(() => expect(where()).toBe('/me'));
  await back();
  expect(where()).toBe('/');
});

test('경로 8: 목록 1쪽 → 2쪽 → 3쪽 → 뒤로 한 번에 게시판을 벗어난다', async () => {
  for (let i = 1; i <= 50; i += 1) TABLES.posts.push(fakePost(i, { title: `글 ${i}`, created_at: `2026-11-01T00:${String(i).padStart(2, '0')}:00Z` }));
  start('/');
  await go('/board');
  fireEvent.click(await screen.findByRole('button', { name: '2쪽' }));
  await vi.waitFor(() => expect(where()).toBe('/board?page=2'));
  fireEvent.click(await screen.findByRole('button', { name: '3쪽' }));
  await vi.waitFor(() => expect(where()).toBe('/board?page=3'));
  await back();
  expect(where()).toBe('/');
});

test('완료 안내는 한 번만: 새 글 → 다른 화면 → 뒤로 와도 "글을 올렸습니다."가 다시 뜨지 않는다', async () => {
  fakeLogin('u-old');
  start('/board');
  fireEvent.click(await screen.findByRole('link', { name: '글쓰기' }));
  fireEvent.change(await screen.findByLabelText('제목'), { target: { value: '안내 확인' } });
  fireEvent.change(screen.getByLabelText('본문'), { target: { value: '본문' } });
  fireEvent.click(screen.getByRole('button', { name: '글 올리기' }));
  expect(await screen.findByText('글을 올렸습니다.')).toBeDefined();
  await go('/privacy');
  await back();
  await screen.findByRole('heading', { level: 1, name: '안내 확인' });
  expect(screen.queryByText('글을 올렸습니다.')).toBeNull();
});
