// 6-130: 개인 페이지 팔로우 버튼·팔로워 수, 팔로우 목록의 일반 회원(my_follows_page, 083), 「개인 페이지가 열렸다」 알림·이동
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { describeNotification } from '../lib/notifications';
import { pushPath } from '../lib/nativePush';
import { resetTitleInfo } from '../lib/titles';
import { onWriteBlocked, resetRestrictionForTest } from '../lib/restriction';
import { describePush } from '../../supabase/functions/web-push/index.ts';
import { CLOSED_PAGE_TEXT } from '../components/InfluencerRow';
import { UNFOLLOWED_CLOSED_TEXT } from '../pages/Following';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeGuestLogin, fakeLogin, fakeState } from './fakeSupabase';

beforeEach(() => {
  resetTitleInfo();
  resetRestrictionForTest();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); resetRestrictionForTest(); });

let loc;
function Where() { loc = useLocation(); return null; }
const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const main = () => screen.getByRole('main');
const MEMBER = 'u-old';

/** id 회원의 개인 페이지를 연다: 공개 빌드 n개 */
function addBuilds(id, n = 5) {
  const base = TABLES.builds.find((b) => b.id === 102);
  for (let i = 0; i < n; i++) {
    const bid = 3000 + TABLES.builds.length;
    TABLES.builds.push({ ...structuredClone(base), id: bid, author_id: id, name: `빌드 ${bid}`, status: 'approved', counter: { ...base.counter, status: 'approved' } });
  }
}
const addMember = (id, nickname, n = 5) => {
  TABLES.profiles.push({ id, nickname, role: 'user', level: 2, main_title: null, email: `${id}@x.com` });
  addBuilds(id, n);
};
const followM = (who, whom, at = '2026-11-20T00:00:00Z') => TABLES.member_follows.push({ follower_id: who, member_id: whom, created_at: at });
const writes = (name) => fakeState.rpcCalls.filter((c) => c.name === name);
const meta = () => main().querySelector('.inf-meta').textContent;
const rows = () => [...main().querySelectorAll('li.inf-row')];
const nick = (r) => r.querySelector('.user-nick').textContent;

// ---------------- 개인 페이지 ----------------

test('개인 페이지: 「팔로워 N」과 [팔로우] → [팔로우중](aria-pressed) → 다시 누르면 취소. 팔로워 목록은 없음', async () => {
  addBuilds(MEMBER);
  followM('u-other', MEMBER);
  fakeLogin('u-fan', { nickname: '팬' });
  start(`/u/${MEMBER}`);
  const btn = await screen.findByRole('button', { name: '기존유저 팔로우' });
  expect(meta()).toMatch(/빌드 5 · 팔로워 1$/);
  expect(btn.closest('.inf-btn-row')).not.toBeNull(); // 장인 페이지와 같은 자리
  expect(btn).toHaveClass('btn', 'follow-btn');
  expect(btn.textContent).toBe('팔로우');
  expect(btn.getAttribute('title')).not.toContain('알림'); // 회원 팔로우는 새 빌드 알림이 없다
  fireEvent.click(btn);
  const on = await screen.findByRole('button', { name: '기존유저 팔로우 취소' });
  expect(on.textContent).toBe('팔로우중');
  expect(on.getAttribute('aria-pressed')).toBe('true');
  expect(meta()).toMatch(/팔로워 2$/);
  expect(writes('follow_member')).toHaveLength(1);
  expect(writes('follow_influencer')).toHaveLength(0);
  fireEvent.click(on);
  expect(await screen.findByRole('button', { name: '기존유저 팔로우' })).toBeTruthy();
  expect(meta()).toMatch(/팔로워 1$/);
  expect(writes('unfollow_member')).toHaveLength(1);
  expect(screen.queryByRole('button', { name: /팔로워 목록/ })).toBeNull();
});

test('개인 페이지 비로그인: 수는 보이고, 누르면 로그인 안내 (함수를 부르지 않음)', async () => {
  addBuilds(MEMBER);
  start(`/u/${MEMBER}`);
  fireEvent.click(await screen.findByRole('button', { name: '기존유저 팔로우' }));
  expect(await screen.findByText(/로그인하면 팔로우할 수 있습니다/)).toBeTruthy();
  expect(meta()).toMatch(/팔로워 0$/);
  expect(writes('follow_member')).toHaveLength(0);
});

test('내 개인 페이지: 팔로워 수는 보이고 버튼은 없다', async () => {
  addBuilds(MEMBER);
  followM('u-fan', MEMBER);
  fakeLogin(MEMBER, { nickname: '기존유저' });
  start(`/u/${MEMBER}`);
  await waitFor(() => expect(meta()).toMatch(/팔로워 1$/));
  expect(main().querySelector('.follow')).toBeNull();
});

test('활동 제한 중: [팔로우]는 눌러도 요청 대신 안내(data-write), [팔로우중] 취소는 된다', async () => {
  addBuilds(MEMBER);
  addMember('u-two', '둘째');
  fakeLogin('u-fan', { nickname: '팬' });
  followM('u-fan', 'u-two');
  fakeState.restriction = { id: 1, reason: '욕설', ends_at: '2999-01-01T00:00:00Z' };
  const blocked = vi.fn();
  const off = onWriteBlocked(blocked);
  start(`/u/${MEMBER}`);
  await screen.findByText(/활동이 제한된 상태입니다/);
  const btn = await screen.findByRole('button', { name: '기존유저 팔로우' });
  expect(btn.hasAttribute('data-write')).toBe(true);
  fireEvent.click(btn);
  expect(blocked).toHaveBeenCalled();
  expect(writes('follow_member')).toHaveLength(0);
  cleanup();
  start('/u/u-two');
  const on = await screen.findByRole('button', { name: '둘째 팔로우 취소' });
  expect(on.hasAttribute('data-write')).toBe(false);
  fireEvent.click(on);
  expect(await screen.findByRole('button', { name: '둘째 팔로우' })).toBeTruthy();
  expect(TABLES.member_follows).toHaveLength(0);
  off();
});

test('DB가 거부하면 이유를 보여 준다 / 083 함수가 없으면 버튼·팔로워 수만 빠지고 페이지는 그대로', async () => {
  addBuilds(MEMBER);
  fakeLogin('u-fan', { nickname: '팬' });
  fakeState.rpcError = '팔로우를 너무 자주 눌렀습니다. 1분 뒤에 다시 해 주세요.';
  start(`/u/${MEMBER}`);
  fireEvent.click(await screen.findByRole('button', { name: '기존유저 팔로우' }));
  expect((await screen.findByRole('alert')).textContent).toContain('너무 자주');
  cleanup();
  fakeState.rpcError = null;
  fakeState.memberFollowsMissing = true;
  start(`/u/${MEMBER}`);
  await screen.findByRole('list', { name: '빌드 목록' });
  expect(meta()).toBe('빌드 5');
  expect(main().querySelector('.follow')).toBeNull();
});

// ---------------- 팔로우 목록 ----------------

function mixed() {
  TABLES.profiles.push({ id: 'i-a', nickname: '장인님', role: 'user', level: 3, main_title: null, influencer: 'pro' });
  addMember('u-two', '둘째');
  addMember('u-closed', '닫힌분', 3);
  fakeLogin('u-fan', { nickname: '팬' });
  TABLES.influencer_follows.push({ follower_id: 'u-fan', influencer_id: 'i-a', created_at: '2026-11-23T00:00:00Z' });
  followM('u-fan', 'u-two', '2026-11-22T00:00:00Z');
  followM('u-fan', 'u-closed', '2026-11-21T00:00:00Z');
}

test.each(['/following?tab=list', '/lists?tab=following'])('%s: 장인(인증)과 일반 회원(회원)이 함께, 닫힌 회원은 링크·수 없이 안내', async (path) => {
  mixed();
  start(path);
  await waitFor(() => expect(rows().map(nick)).toEqual(['장인님', '둘째', '닫힌분']));
  const [inf, two, closed] = rows();
  expect(inf.querySelector('.inf-tag').textContent).toBe('인증');
  expect(inf.querySelector('.muted').textContent).toMatch(/^프로게이머 · /);
  expect(two.querySelector('.inf-tag').textContent).toBe('회원');
  expect(two.querySelector('.inf-tag')).toHaveClass('member-tag');
  expect(two.querySelector('.muted').textContent).toBe('빌드 5 · 팔로워 1');
  expect(within(two).getByRole('link', { name: /둘째/ }).getAttribute('href')).toBe('/u/u-two');
  expect(closed.querySelector('.muted').textContent).toBe(CLOSED_PAGE_TEXT);
  expect(within(closed).queryByRole('link')).toBeNull();
  expect(main().textContent).toContain('팔로우한 사람 3명');
  // 닫힌 회원 취소: 다시 팔로우 버튼은 없다
  fireEvent.click(within(closed).getByRole('button', { name: '닫힌분 팔로우 취소' }));
  expect(await within(closed).findByText(UNFOLLOWED_CLOSED_TEXT)).toBeTruthy();
  expect(within(closed).queryByRole('button')).toBeNull();
  expect(writes('unfollow_member').map((c) => c.args.p_user)).toEqual(['u-closed']);
  // 회원 취소·다시 팔로우는 회원 함수, 장인은 장인 함수
  fireEvent.click(within(two).getByRole('button', { name: '둘째 팔로우 취소' }));
  fireEvent.click(await within(two).findByRole('button', { name: '둘째 팔로우' }));
  expect(await within(two).findByRole('button', { name: '둘째 팔로우 취소' })).toBeTruthy();
  expect(writes('follow_member').map((c) => c.args.p_user)).toEqual(['u-two']);
  fireEvent.click(within(inf).getByRole('button', { name: '장인님 팔로우 취소' }));
  await within(inf).findByRole('button', { name: '장인님 팔로우' });
  expect(writes('unfollow_influencer')).toHaveLength(1);
});

test('my_follows_page가 없거나 실패하면 조용히 예전 방식(my_following_cards, 장인만)', async () => {
  mixed();
  fakeState.memberFollowsMissing = true;
  start('/following?tab=list');
  await waitFor(() => expect(rows().map(nick)).toEqual(['장인님']));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(main().textContent).toContain('팔로우한 사람 1명');
  expect(fakeState.followCardsCalls).toBe(1);
});

test('20명씩 쪽 번호는 서버 쪽(?page=), 끝 쪽을 넘으면 끝 쪽', async () => {
  fakeLogin('u-fan', { nickname: '팬' });
  for (let i = 1; i <= 23; i++) {
    const id = `u-m${String(i).padStart(2, '0')}`;
    addMember(id, `회원${String(i).padStart(2, '0')}`, 0);
    followM('u-fan', id, `2026-11-${String(i).padStart(2, '0')}T00:00:00Z`);
  }
  start('/lists?tab=following&page=9');
  await waitFor(() => expect(rows()).toHaveLength(3));
  expect(`${loc.pathname}${loc.search}`).toBe('/lists?tab=following&page=2');
  fireEvent.click(screen.getByRole('button', { name: '1쪽' }));
  await waitFor(() => expect(rows()).toHaveLength(20));
  expect(loc.search).toBe('?tab=following');
});

test('비회원(게스트): 개인 페이지에서 팔로우는 되고 안내 한 줄, 목록은 부르지 않음', async () => {
  addBuilds(MEMBER);
  fakeGuestLogin('guest-1', { nickname: '손님' });
  start(`/u/${MEMBER}`);
  fireEvent.click(await screen.findByRole('button', { name: '기존유저 팔로우' }));
  expect(await screen.findByText(/게스트는 기록이 사라질 수 있습니다/)).toBeTruthy();
  cleanup();
  start('/following?tab=list');
  await screen.findByText(/비회원은 팔로우한 사람 목록을 볼 수 없습니다/);
  expect(fakeState.followsPageCalls).toHaveLength(0);
});

// ---------------- 알림 ----------------

const MESSAGE = '빌드 5개 이상 적어서 페이지가 생성됐습니다. 이제 다른 사람들이 팔로우해서 페이지를 확인할 수 있습니다.';
const NOTE = { id: 70, kind: 'member_page_opened', message: MESSAGE, proposal_id: null, build_id: null, post_id: null, counter_id: null };

test('알림 한 줄: 본문 그대로 · 누르면 /me/page (휴대폰 알림도 같은 주소, 앱 이동 처리 통과)', () => {
  expect(describeNotification(NOTE)).toEqual({ icon: 'users', title: MESSAGE, subject: null, detail: null, to: '/me/page' });
  const push = describePush(NOTE);
  expect(push).toEqual({ title: '개인 페이지가 열렸습니다', body: MESSAGE, url: '/me/page', tag: 'n-70' });
  expect(pushPath({ url: push.url, notification_id: '70' })).toBe('/me/page');
});

test('알림 목록에서 누르면 내 개인 페이지로 · /me/page는 로그인 전이면 로그인', async () => {
  addBuilds(MEMBER);
  fakeLogin(MEMBER, { nickname: '기존유저' });
  TABLES.notifications.push({ ...NOTE, user_id: MEMBER, created_at: '2026-12-01T00:00:00Z', read_at: null });
  start('/notifications');
  const link = await screen.findByRole('link', { name: new RegExp('페이지가 생성됐습니다') });
  expect(link.querySelector('.noti-icon.users svg')).not.toBeNull();
  expect(link.getAttribute('href')).toBe('/me/page');
  fireEvent.click(link);
  await waitFor(() => expect(loc.pathname).toBe(`/u/${MEMBER}`));
  expect(await screen.findByRole('list', { name: '빌드 목록' })).toBeTruthy();
});

test('/me/page 로그인 전: 로그인 화면으로', async () => {
  start('/me/page');
  await waitFor(() => expect(loc.pathname).toBe('/login'));
});

test('알림 설정 「공지」 설명에 개인 페이지 알림이 들어 있다', async () => {
  const src = (await import('../components/PushSettings.jsx?raw')).default;
  expect(src).toContain('공지: 운영자가 새 공지를 올렸을 때, 내 개인 페이지가 열렸을 때');
});
