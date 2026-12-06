// SPEC 6-161: 홈 닉네임 안내 카드(정식 회원 + 닉네임 없음만, [나중에] 14일, 푸시 카드와 겹치지 않음, nickname_prompt 4단계)
// + 닉네임 없는 정식 회원도 /me·/me/settings(계정 연결·알림·탈퇴)에 들어감 + /welcome 변경 주기 문구는 xp_rules 값
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { GA_EVENTS, deps, reportPageView, resetAnalyticsForTest, startAnalytics } from '../lib/analytics';
import { NICKNAME_ROUTES, needsNicknameFor } from '../lib/auth';
import {
  NICK_NUDGE_BODY, NICK_NUDGE_SNOOZE_MS, NICK_NUDGE_STORAGE_KEY, NICK_NUDGE_TITLE, isNickNudgeShowing, isNickNudgeSnoozed,
  resetNickNudgeForTest, setNickNudgeShowing,
} from '../lib/nicknameNudge';
import { nudgeAllowed, resetNudgeForTest } from '../lib/pushNudge';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeGuestLogin, fakeLogin, fakeState } from './fakeSupabase';

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname}</output>; }
const start = (path = '/') => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const card = () => screen.queryByRole('region', { name: '닉네임 정하기 안내' });
const BAND = /닉네임을 정하면 제안·빌드·투표·글·댓글을 쓸 수 있습니다/;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 150)); });
const prompts = () => (window.dataLayer ?? []).map((a) => [...a]).filter((e) => e[0] === 'event' && e[1] === 'nickname_prompt').map((e) => e[2]);
const steps = () => prompts().map((e) => e.step);
const rule = () => TABLES.xp_rules.find((r) => r.key === 'nickname_change_days');

beforeEach(() => {
  resetAnalyticsForTest(); resetNudgeForTest(); resetNickNudgeForTest();
  localStorage.clear(); sessionStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com';
  startAnalytics();
  reportPageView({ pathname: '/', known: true, operator: false });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); resetAnalyticsForTest(); resetNudgeForTest(); resetNickNudgeForTest();
  localStorage.clear(); sessionStorage.clear();
  rule().value = 30;
  document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove());
});

// ---------------- 보이는 조건 ----------------

test('정식 회원 + 닉네임 없음: 홈 맨 위(제목 줄 위)에 카드, 홈에서는 띠 대신 카드 · 다른 화면은 띠 그대로', async () => {
  fakeLogin('u-new');
  start('/');
  const c = await screen.findByRole('region', { name: '닉네임 정하기 안내' });
  expect(within(c).getByText(NICK_NUDGE_TITLE)).toBeDefined();
  expect(within(c).getByText(NICK_NUDGE_BODY)).toBeDefined();
  expect(NICK_NUDGE_TITLE).toBe('닉네임을 정하면 글과 추천을 남길 수 있습니다');
  expect(NICK_NUDGE_BODY).toBe('닉네임만 정하면 상대법과 빌드를 쓰고 추천할 수 있습니다.');
  expect(within(c).getByRole('link', { name: '닉네임 정하기' }).getAttribute('href')).toBe('/welcome');
  expect(within(c).getByRole('button', { name: '나중에' })).toBeDefined();
  const h1 = screen.getByRole('heading', { level: 1 });
  expect(c.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByText(BAND)).toBeNull();
  cleanup();
  start('/champion/Darius');
  expect(await screen.findByText(BAND)).toBeDefined();
  expect(card()).toBeNull();
});

test('비회원(닉네임 없음)·닉네임 있는 회원·로그아웃에는 카드가 없다 (비회원은 홈에서도 띠 그대로)', async () => {
  fakeGuestLogin('g-1');
  start('/');
  expect(await screen.findByText(BAND)).toBeDefined();
  await settle();
  expect(card()).toBeNull();
  cleanup();
  fakeLogin('u-has', { nickname: '있음' });
  start('/');
  await screen.findByRole('heading', { level: 1 });
  await settle();
  expect(card()).toBeNull();
  expect(screen.queryByText(BAND)).toBeNull();
  cleanup();
  fakeState.session = null;
  start('/');
  await screen.findByRole('heading', { level: 1 });
  await settle();
  expect(card()).toBeNull();
});

test('[나중에] → 14일 숨김(localStorage tlc.nicknameNudge), 다시 와도 안 보이고 14일 지나면 다시', async () => {
  fakeLogin('u-new');
  start('/');
  fireEvent.click(within(await screen.findByRole('region', { name: '닉네임 정하기 안내' })).getByRole('button', { name: '나중에' }));
  expect(card()).toBeNull();
  const saved = JSON.parse(localStorage.getItem(NICK_NUDGE_STORAGE_KEY));
  expect(saved.until - Date.now()).toBeGreaterThan(NICK_NUDGE_SNOOZE_MS - 5000);
  expect(NICK_NUDGE_SNOOZE_MS).toBe(14 * 24 * 60 * 60 * 1000);
  expect(isNickNudgeSnoozed()).toBe(true);
  expect(isNickNudgeSnoozed(Date.now() + NICK_NUDGE_SNOOZE_MS + 1000)).toBe(false);
  cleanup();
  start('/');
  await screen.findByRole('heading', { level: 1 });
  await settle();
  expect(card()).toBeNull();
});

test('푸시 안내 카드와 동시에 뜨지 않는다: 닉네임 카드가 떠 있는 동안 nudgeAllowed는 거절', async () => {
  const ok = { auth: { status: 'signedIn', profile: { nickname: '회원' }, isOperatorAccount: false }, support: 'ok', inApp: false, snoozed: false, shown: false };
  expect(nudgeAllowed({ ...ok, nicknameCard: false })).toBe(true);
  expect(nudgeAllowed({ ...ok, nicknameCard: true })).toBe(false);
  setNickNudgeShowing(true);
  expect(nudgeAllowed({ ...ok, nicknameCard: undefined })).toBe(false); // 기본값 = 지금 카드 상태
  setNickNudgeShowing(false);
  fakeLogin('u-new');
  start('/');
  await screen.findByRole('region', { name: '닉네임 정하기 안내' });
  expect(isNickNudgeShowing()).toBe(true);
  cleanup();
  expect(isNickNudgeShowing()).toBe(false);
});

// ---------------- GA ----------------

test('GA: nickname_prompt는 step·trigger·screen만, view는 화면 세션에 한 번, later', async () => {
  expect(GA_EVENTS.nickname_prompt).toEqual(['step', 'trigger', 'screen']);
  fakeLogin('u-new');
  start('/');
  await screen.findByRole('region', { name: '닉네임 정하기 안내' });
  await waitFor(() => expect(steps()).toEqual(['view']));
  expect(prompts()[0]).toMatchObject({ step: 'view', trigger: 'home_card', screen: '/' });
  cleanup();
  start('/');
  await screen.findByRole('region', { name: '닉네임 정하기 안내' });
  await settle();
  expect(steps()).toEqual(['view']); // 같은 세션 두 번째 홈
  fireEvent.click(screen.getByRole('button', { name: '나중에' }));
  await waitFor(() => expect(steps()).toEqual(['view', 'later']));
});

test('GA: [닉네임 정하기] → start, /welcome에서 저장 성공 → done (카드에서 시작한 흐름만) · 홈으로 돌아오면 카드 없음', async () => {
  fakeLogin('u-new');
  start('/');
  fireEvent.click(within(await screen.findByRole('region', { name: '닉네임 정하기 안내' })).getByRole('link', { name: '닉네임 정하기' }));
  await waitFor(() => expect(where()).toBe('/welcome'));
  fireEvent.change(screen.getByLabelText('닉네임'), { target: { value: '새회원' } });
  fireEvent.click(screen.getByRole('button', { name: '시작하기' }));
  await waitFor(() => expect(where()).toBe('/'));
  await waitFor(() => expect(steps()).toEqual(['view', 'start', 'done']));
  expect(prompts().every((p) => p.trigger === 'home_card')).toBe(true);
  expect(sessionStorage.getItem('tlc.nicknameNudgeFlow')).toBeNull();
  expect(card()).toBeNull();
});

test('GA: 카드를 거치지 않고 /welcome에서 정하면 done을 보내지 않는다', async () => {
  fakeLogin('u-new');
  start('/welcome');
  fireEvent.change(await screen.findByLabelText('닉네임'), { target: { value: '바로정함' } });
  fireEvent.click(screen.getByRole('button', { name: '시작하기' }));
  await waitFor(() => expect(where()).toBe('/'));
  await settle();
  expect(steps()).not.toContain('done');
});

// ---------------- /me 열림 ----------------

test('닉네임 없는 정식 회원: /me가 열리고 [닉네임 정하기] 링크, /me/settings에 알림·닉네임 정하기·탈퇴, 확인 단어 「탈퇴」로 탈퇴된다', async () => {
  fakeLogin('u-new');
  start('/me');
  expect(await screen.findByText('(닉네임 정하기 전)')).toBeDefined();
  expect(where()).toBe('/me');
  expect(screen.getAllByRole('link', { name: '닉네임 정하기' }).some((a) => a.getAttribute('href') === '/welcome')).toBe(true);
  cleanup();
  start('/me/settings');
  expect(await screen.findByRole('heading', { name: '계정 설정' })).toBeDefined();
  expect(where()).toBe('/me/settings');
  expect(screen.getByText(/아직 닉네임을 정하지 않았습니다/)).toBeDefined();
  expect(screen.getByRole('heading', { name: '로그인 연결' })).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: '탈퇴' }));
  const confirm = screen.getByLabelText(/확인을 위해/);
  expect(screen.getByText('탈퇴', { selector: 'strong' })).toBeDefined();
  const submit = screen.getByRole('button', { name: '탈퇴 확정' });
  fireEvent.change(confirm, { target: { value: '지우기' } });
  expect(submit.disabled).toBe(true);
  fireEvent.change(confirm, { target: { value: '탈퇴' } });
  fireEvent.click(submit);
  await waitFor(() => expect(fakeState.functionCalls.some((c) => c.name === 'delete-account' && c.body?.confirm === '탈퇴')).toBe(true));
});

test('닉네임 없는 비회원은 예전처럼 /me가 닉네임 정하기로 (비회원 기록 지우기는 /welcome)', async () => {
  fakeGuestLogin('g-2');
  start('/me');
  expect(await screen.findByRole('heading', { name: '닉네임 정하기' })).toBeDefined();
  expect(where()).toBe('/welcome');
  expect(screen.getByRole('button', { name: '비회원 기록 지우기' })).toBeDefined();
});

test('닉네임이 필요한 막힘은 그대로: 쓰기 화면·닉네임이 필요한 /me 하위 화면은 /welcome, 라우트 판정', async () => {
  expect(needsNicknameFor('/me', false)).toBe(false);
  expect(needsNicknameFor('/me/settings', false)).toBe(false);
  expect(needsNicknameFor('/me', true)).toBe(true);
  expect(needsNicknameFor('/me')).toBe(true); // 모르면 막는 쪽
  for (const p of ['/me/influencer', '/me/links', '/me/followers', '/me/page', '/me/proposals/3', '/me/builds/5', '/me/builds/5/edit', '/me/resubmit/2', '/board/new', '/matchup/new', '/champion/Darius/counter/Quinn/build/new']) {
    expect(needsNicknameFor(p, false)).toBe(true);
  }
  expect(NICKNAME_ROUTES.length).toBeGreaterThan(0);
  fakeLogin('u-new');
  start('/board/new');
  expect(await screen.findByRole('heading', { name: '닉네임 정하기' })).toBeDefined();
  expect(where()).toBe('/welcome');
});

// ---------------- 변경 주기 문구 ----------------

test('/welcome 안내의 변경 주기는 xp_rules.nickname_change_days 값', async () => {
  rule().value = 14;
  fakeLogin('u-new');
  start('/welcome');
  expect(await screen.findByText(/정한 뒤에는 14일에 한 번/)).toBeDefined();
});

test('Apple로만 가입한 정식 회원: /welcome의 「계정 설정」 링크가 /me/settings로 간다(되돌아오지 않음)', async () => {
  fakeLogin('u-apple', {}, { app_metadata: { providers: ['apple'] } });
  start('/welcome');
  fireEvent.click(await screen.findByRole('link', { name: '계정 설정' }));
  expect(await screen.findByRole('heading', { name: '계정 설정' })).toBeDefined();
  expect(where()).toBe('/me/settings');
});
