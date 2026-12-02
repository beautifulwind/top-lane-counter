// SPEC 6-132: 일반 회원 닉네임 → 개인 페이지 링크 (084 member_pages_open) · 운영자 「닉네임 누르면 이동」 · /u/ 안내 문구
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeComment, fakeLogin, fakePost, fakeState } from './fakeSupabase';
import { MEMBER_PAGES_CHUNK, clearMemberPages, useMemberPageOpen } from '../lib/memberPages';
import { OPERATOR_NAV_KEY, setOperatorNav } from '../lib/operatorNav';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const OPEN = 'u-open'; // 공개 빌드 5개 → 열림
const SHORT = 'u-short'; // 4개 → 닫힘
const INF = 'u-inf'; // 장인
const person = (id, nickname, extra = {}) => ({ nickname, level: 2, main_title: null, ...extra });
const asked = () => fakeState.memberPagesOpenCalls;
const flat = () => asked().flat();

/** 일반 회원 하나와 그 공개 빌드 n개 */
function member(id, nickname, n, extra = {}) {
  TABLES.profiles.push({ id, nickname, role: 'user', xp: 0, level: 2, main_title: null, ...extra });
  const base = TABLES.builds.find((b) => b.id === 102);
  for (let i = 0; i < n; i++) {
    TABLES.builds.push({
      ...structuredClone(base), id: 5000 + TABLES.builds.length, author_id: id, author: { nickname, level: 2, main_title: null },
      status: 'approved', counter: { ...base.counter, status: 'approved' },
    });
  }
}
/** 글 1: 글쓴이 OPEN, 댓글: SHORT·INF·OPEN·탈퇴 */
function seedBoard() {
  member(OPEN, '열린사람', 5);
  member(SHORT, '짧은사람', 4);
  TABLES.profiles.push({ id: INF, nickname: '장인님', role: 'user', xp: 0, level: 3, main_title: null, influencer: 'creator' });
  TABLES.posts.push(fakePost(1, { author_id: OPEN, author: person(OPEN, '열린사람'), comment_count: 3 }));
  TABLES.post_comments.push(
    fakeComment(11, 1, { author_id: SHORT, author: person(SHORT, '짧은사람'), body: '댓글 가' }),
    fakeComment(12, 1, { author_id: INF, author: person(INF, '장인님', { influencer: 'creator' }), body: '댓글 나' }),
    fakeComment(13, 1, { author_id: OPEN, author: person(OPEN, '열린사람'), body: '댓글 다' }),
  );
}
const nickLinks = (name) => screen.queryAllByRole('link', { name: new RegExp(name) });

// ---------------- 링크가 걸리는 경우 · 안 걸리는 경우 ----------------

test('글·댓글 닉네임: 페이지가 열린 회원만 /u/:id 링크, 5개 미만은 글자만, 장인은 예전 링크 — 물어보는 것은 한 번(장인 id 제외)', async () => {
  seedBoard();
  fakeLogin('u-old');
  start('/board/1');
  await screen.findByText('댓글 다');
  await waitFor(() => expect(nickLinks('열린사람').length).toBeGreaterThan(0));
  for (const a of nickLinks('열린사람')) expect(a.getAttribute('href')).toBe(`/u/${OPEN}`);
  expect(nickLinks('열린사람')).toHaveLength(2); // 글쓴이 + 댓글
  expect(nickLinks('짧은사람')).toHaveLength(0);
  expect(screen.getByText('짧은사람')).toBeTruthy(); // 글자는 그대로
  expect(nickLinks('장인님')[0].getAttribute('href')).toBe(`/u/${INF}`); // 장인 = 예전 방식
  // 서버 호출: 한 번, 장인은 묻지 않고 같은 id는 한 번만
  expect(asked()).toHaveLength(1);
  expect([...flat()].sort()).toEqual([OPEN, SHORT].sort());
});

test('이미 물어본 id는 화면을 옮기거나 다시 열어도 다시 묻지 않는다 — 기억은 로그인 사용자가 바뀌면 비운다', async () => {
  seedBoard();
  fakeLogin('u-old');
  start('/board/1');
  await waitFor(() => expect(nickLinks('열린사람').length).toBeGreaterThan(0));
  expect(asked()).toHaveLength(1);
  cleanup();
  start('/board/1'); // 다시 열기 (모듈 기억)
  await waitFor(() => expect(nickLinks('열린사람').length).toBeGreaterThan(0));
  expect(nickLinks('열린사람')[0].getAttribute('href')).toBe(`/u/${OPEN}`); // 링크는 처음부터
  expect(asked()).toHaveLength(1);
  // 로그아웃하면 비우고, 화면에 떠 있는 닉네임은 다시 묻는다
  act(() => { fakeState.session = null; fakeState.listeners.forEach((cb) => cb('SIGNED_OUT', null)); });
  await waitFor(() => expect(asked()).toHaveLength(2));
  await waitFor(() => expect(nickLinks('열린사람').length).toBeGreaterThan(0));
});

test('빌드 카드 작성자 · [수정 기록] 기여자 · 팔로워 목록도 같은 규칙 (BuildAuthor·ContributorsDialog·InfluencerName)', async () => {
  member(OPEN, '열린사람', 5);
  member(SHORT, '짧은사람', 4);
  fakeLogin('u-old');
  const { default: UserName, InfluencerName } = await import('../components/UserName');
  const { default: BuildAuthorName } = await import('../components/BuildAuthorName');
  render(
    <MemoryRouter>
      <ul>
        <li><BuildAuthorName author={{ nickname: '열린사람' }} linkTo={OPEN} /></li>
        <li><BuildAuthorName author={{ nickname: '짧은사람' }} linkTo={SHORT} /></li>
        <li><UserName profile={{ nickname: '열린사람', level: 2 }} plain linkTo={OPEN} /></li>
        <li><InfluencerName profile={{ nickname: '짧은사람' }} linkTo={SHORT} /></li>
        <li><BuildAuthorName author={{ nickname: '링크없음' }} /></li>
      </ul>
    </MemoryRouter>,
  );
  await waitFor(() => expect(nickLinks('열린사람').length).toBe(2));
  expect(nickLinks('짧은사람')).toHaveLength(0);
  expect(screen.queryByRole('link', { name: /링크없음/ })).toBeNull(); // linkTo가 없는 자리(/builds·/following 카드)는 그대로 링크 없음
  expect(asked()).toHaveLength(1);
  expect([...flat()].sort()).toEqual([OPEN, SHORT].sort());
});

// ---------------- 100개 나눔 · 실패 ----------------

test('한 화면에서 100개를 넘으면 100개씩 나눠 부른다 (모두 한 틈에 모아서)', async () => {
  const ids = Array.from({ length: 230 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`);
  function Probe({ id }) { return <span data-open={String(useMemberPageOpen(id))}>{id}</span>; }
  render(<div>{ids.map((id) => <Probe key={id} id={id} />)}</div>);
  await waitFor(() => expect(asked()).toHaveLength(3));
  expect(asked().map((c) => c.length).sort((a, b) => b - a)).toEqual([MEMBER_PAGES_CHUNK, MEMBER_PAGES_CHUNK, 30]);
  expect(new Set(flat()).size).toBe(230); // 중복 없음
  expect(fakeState.rpcLog.filter((n) => n === 'member_pages_open')).toHaveLength(3);
});

test('조회가 실패해도 화면은 그대로 뜨고 링크만 없다 — 오류 문구 없음, 다음에 다시 물을 수 있다', async () => {
  seedBoard();
  fakeState.memberPagesOpenError = '서버가 느립니다';
  fakeLogin('u-old');
  start('/board/1');
  await screen.findByText('댓글 다');
  await waitFor(() => expect(asked()).toHaveLength(1));
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  expect(nickLinks('열린사람')).toHaveLength(0);
  expect(screen.getAllByText('열린사람').length).toBeGreaterThan(0);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(document.body.textContent).not.toMatch(/서버가 느립니다|불러오지 못했습니다/);
  // 실패는 기억하지 않는다 → 다시 열면 다시 묻고, 이번엔 링크가 걸린다
  fakeState.memberPagesOpenError = null;
  cleanup();
  start('/board/1');
  await waitFor(() => expect(nickLinks('열린사람').length).toBeGreaterThan(0));
  expect(asked()).toHaveLength(2);
});

test('clearMemberPages: 기억을 비우면 같은 id를 다시 묻는다', async () => {
  member(OPEN, '열린사람', 5);
  function Probe() { return <span>{String(useMemberPageOpen(OPEN))}</span>; }
  render(<Probe />);
  await screen.findByText('true');
  expect(asked()).toHaveLength(1);
  cleanup();
  render(<Probe />);
  await screen.findByText('true');
  expect(asked()).toHaveLength(1);
  cleanup();
  clearMemberPages();
  render(<Probe />);
  await screen.findByText('true');
  expect(asked()).toHaveLength(2);
});

// ---------------- 운영자 「닉네임 누르면 이동」 ----------------

const asOp = () => fakeLogin('u-op', { nickname: '영자', role: 'admin', level: 0, main_title: null });

test('운영자 기본값 「회원 관리 화면」: 어느 닉네임이든 /admin/members/:id — 열림 여부를 묻지 않는다', async () => {
  seedBoard();
  asOp();
  start('/board/1');
  await screen.findByText('댓글 다');
  await waitFor(() => expect(nickLinks('열린사람').length).toBeGreaterThan(0));
  expect(nickLinks('열린사람')[0].getAttribute('href')).toBe(`/admin/members/${OPEN}`);
  expect(nickLinks('짧은사람')[0].getAttribute('href')).toBe(`/admin/members/${SHORT}`);
  expect(nickLinks('장인님')[0].getAttribute('href')).toBe(`/admin/members/${INF}`);
  expect(asked()).toHaveLength(0);
});

test('운영자 「공개 페이지」: 열린 회원·장인은 /u/:id, 닫힌 회원은 회원 관리 화면 (빈 화면 없음)', async () => {
  seedBoard();
  setOperatorNav('public');
  asOp();
  start('/board/1');
  await screen.findByText('댓글 다');
  await waitFor(() => expect(nickLinks('열린사람')[0].getAttribute('href')).toBe(`/u/${OPEN}`));
  expect(nickLinks('짧은사람')[0].getAttribute('href')).toBe(`/admin/members/${SHORT}`);
  expect(nickLinks('장인님')[0].getAttribute('href')).toBe(`/u/${INF}`);
  expect(flat()).not.toContain(INF); // 장인은 묻지 않는다
  expect(asked()).toHaveLength(1);
});

test('운영자 「공개 페이지」: 조회가 실패하면 회원 관리 화면으로 (열린 걸 모르는 동안도 같다)', async () => {
  seedBoard();
  setOperatorNav('public');
  fakeState.memberPagesOpenError = '느림';
  asOp();
  start('/board/1');
  await screen.findByText('댓글 다');
  await waitFor(() => expect(asked()).toHaveLength(1));
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  expect(nickLinks('열린사람')[0].getAttribute('href')).toBe(`/admin/members/${OPEN}`);
});

test('계정 설정: 「닉네임 누르면 이동」은 운영자 모드가 켜진 운영자에게만, 고르면 이 기기(localStorage)에만 저장하고 서버를 부르지 않는다', async () => {
  fakeLogin('u-old');
  start('/me/settings');
  await screen.findByRole('heading', { name: /계정 설정|설정/ });
  expect(screen.queryByText('닉네임 누르면 이동')).toBeNull();
  cleanup();

  asOp();
  start('/me/settings');
  const group = (await screen.findByText('닉네임 누르면 이동')).closest('fieldset');
  const admin = within(group).getByRole('radio', { name: /회원 관리 화면/ });
  const pub = within(group).getByRole('radio', { name: /공개 페이지/ });
  expect(admin.checked).toBe(true); // 기본값
  const before = fakeState.rpcCalls.length;
  fireEvent.click(pub);
  await waitFor(() => expect(pub.checked).toBe(true));
  expect(window.localStorage.getItem(OPERATOR_NAV_KEY)).toBe('public');
  expect(fakeState.rpcCalls.length).toBe(before); // 서버에 아무것도 보내지 않음
  fireEvent.click(admin);
  await waitFor(() => expect(admin.checked).toBe(true));
  expect(window.localStorage.getItem(OPERATOR_NAV_KEY)).toBe('admin');
});

test('회원 관리 화면의 [공개 프로필 보기]: 장인 + 페이지가 열린 일반 회원에게 나온다 (닫힌 회원·운영자에게는 없음)', async () => {
  const info = (id, nickname, extra = {}) => ({
    info: { id, nickname, role: 'user', level: 5, is_guest: false, created_at: '2026-11-01T00:00:00Z', providers: ['google'], titles: [], posts: 0, builds: 0, comments: 0, matchups: 0, xp: 1, ...extra },
    posts: [], comments: [], edited_builds: [], moderation: [],
  });
  member(OPEN, '열린사람', 5);
  member(SHORT, '짧은사람', 4);
  TABLES.profiles.push({ id: INF, nickname: '장인님', role: 'user', xp: 0, level: 3, main_title: null, influencer: 'creator' });
  fakeState.memberDetail[OPEN] = info(OPEN, '열린사람');
  fakeState.memberDetail[SHORT] = info(SHORT, '짧은사람');
  fakeState.memberDetail[INF] = info(INF, '장인님', { influencer: 'creator' });
  asOp();
  start(`/admin/members/${OPEN}`);
  expect((await screen.findByRole('link', { name: '공개 프로필 보기' })).getAttribute('href')).toBe(`/u/${OPEN}`);
  cleanup();
  start(`/admin/members/${INF}`);
  expect((await screen.findByRole('link', { name: '공개 프로필 보기' })).getAttribute('href')).toBe(`/u/${INF}`);
  cleanup();
  start(`/admin/members/${SHORT}`);
  await screen.findByRole('region', { name: '기본 정보' });
  await waitFor(() => expect(flat()).toContain(SHORT));
  await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
  expect(screen.queryByRole('link', { name: '공개 프로필 보기' })).toBeNull();
});

// ---------------- /u/ 안내 문구 ----------------

test('/u/:id에 볼 수 있는 페이지가 없으면 어떤 이유든 같은 친절한 안내 + [홈으로] (이유·존재 여부를 알리지 않음)', async () => {
  member(OPEN, '열린사람', 5);
  member(SHORT, '짧은사람', 4);
  TABLES.profiles.push({ id: 'u-guest', nickname: '손님', role: 'user', xp: 0, level: 1, main_title: null, is_guest: true });
  const text = async (path) => {
    start(path);
    expect(await screen.findByRole('heading', { name: '아직 공개된 페이지가 없습니다' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '홈으로' }).getAttribute('href')).toBe('/');
    const t = screen.getByRole('main').textContent;
    cleanup();
    return t;
  };
  const none = await text('/u/nobody');
  expect(none).not.toMatch(/문서를 찾을 수 없습니다|5개|제한|비회원|탈퇴|운영자/);
  expect(await text(`/u/${SHORT}`)).toBe(none);
  expect(await text('/u/u-guest')).toBe(none);
  expect(await text('/u/u-op')).toBe(none);
  start(`/u/${OPEN}`); // 열린 페이지는 그대로 보인다
  expect(await screen.findByRole('heading', { name: /열린사람/ })).toBeTruthy();
});
