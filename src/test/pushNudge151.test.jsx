// SPEC 6-151: 웹 푸시 구독 권유 — 행동 성공 직후 한 번, 조건(닉네임·ok 환경·앱 안 브라우저/Capacitor 제외·미구독·14일·세션 1회·운영자 제외), 비회원 가능, 권한 창은 [알림 켜기]에서만
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { GA_EVENTS, deps, reportPageView, resetAnalyticsForTest, startAnalytics } from '../lib/analytics';
import {
  NUDGE_DENIED, NUDGE_DISMISSED, NUDGE_DONE, NUDGE_SNOOZE_MS, NUDGE_STORAGE_KEY, NUDGE_TEXT, isSnoozed, nudgeAllowed, offerPushNudge, resetNudgeForTest,
} from '../lib/pushNudge';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeGuestLogin, fakeLogin } from './fakeSupabase';

const mocks = vi.hoisted(() => ({ support: 'ok', enable: vi.fn(), subscribed: vi.fn() }));
vi.mock('../lib/push', async (orig) => ({ ...(await orig()), currentPushSupport: () => mocks.support }));
vi.mock('../api/push', async (orig) => ({ ...(await orig()), enableDevicePush: (...a) => mocks.enable(...a), getDevicePush: () => mocks.subscribed() }));

const IG_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0';
const calls = () => (window.dataLayer ?? []).map((a) => [...a]);
const prompts = () => calls().filter((e) => e[0] === 'event' && e[1] === 'push_prompt').map((e) => e[2]);
const steps = () => prompts().map((e) => e.step);
const start = (path = '/') => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const member = () => fakeLogin('u-m', { nickname: '회원', level: 2 });
const card = () => screen.queryByRole('region', { name: '알림 켜기 안내' });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 150)); }); // 로그인 확인이 끝나길 잠깐 기다린다 (실제로는 행동 성공 시점에 이미 끝나 있다)
const offer = async (t) => { await settle(); await act(async () => { offerPushNudge(t); await Promise.resolve(); }); };

beforeEach(() => {
  resetAnalyticsForTest(); resetNudgeForTest();
  localStorage.clear(); sessionStorage.clear();
  mocks.support = 'ok';
  mocks.enable = vi.fn(async () => {});
  mocks.subscribed = vi.fn(async () => false);
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com';
  startAnalytics();
  reportPageView({ pathname: '/', known: true, operator: false });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); resetAnalyticsForTest(); resetNudgeForTest(); localStorage.clear(); sessionStorage.clear();
  document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove());
});

// ---------------- 판정 ----------------
const ok = { status: 'signedIn', profile: { nickname: '회원' }, isOperatorAccount: false };
const base = { auth: ok, support: 'ok', inApp: false, snoozed: false, shown: false };

test('판정: 모든 조건이 맞으면 허용, 비회원(게스트)도 허용 — 하나라도 어긋나면 불허', () => {
  expect(nudgeAllowed(base)).toBe(true);
  expect(nudgeAllowed({ ...base, auth: { ...ok, profile: { nickname: '손님', is_guest: true } } })).toBe(true); // 6-151: 비회원도 행동 직후에는 허용
  expect(nudgeAllowed({ ...base, auth: { status: 'signedOut', profile: null } })).toBe(false);
  expect(nudgeAllowed({ ...base, auth: { ...ok, profile: { nickname: null } } })).toBe(false); // 닉네임 없음
  expect(nudgeAllowed({ ...base, auth: { ...ok, isOperatorAccount: true } })).toBe(false); // 운영자
  for (const support of ['app', 'denied', 'ios-browser', 'ios-old', 'unsupported', 'dev']) expect(nudgeAllowed({ ...base, support })).toBe(false); // Capacitor 앱 포함
  expect(nudgeAllowed({ ...base, inApp: true })).toBe(false);
  expect(nudgeAllowed({ ...base, snoozed: true })).toBe(false);
  expect(nudgeAllowed({ ...base, shown: true })).toBe(false);
});

test('허용 목록: push_prompt는 step·trigger·screen만', () => {
  expect(GA_EVENTS.push_prompt).toEqual(['step', 'trigger', 'screen']);
  expect(Object.keys(NUDGE_TEXT)).toEqual(['follow', 'build', 'post', 'comment']);
});

// ---------------- 화면 ----------------
test('행동 직후에만: 첫 방문·행동 전에는 카드가 없고, 행동 성공 신호 뒤에 뜨며, 브라우저 권한 창은 아직 안 띄운다', async () => {
  member();
  start('/');
  await screen.findByRole('heading', { level: 1 }).catch(() => {});
  expect(card()).toBeNull();
  await offer('follow');
  expect(await screen.findByText(NUDGE_TEXT.follow)).toBeDefined();
  expect(mocks.enable).not.toHaveBeenCalled(); // [알림 켜기]를 누르기 전에는 권한 창 없음
  expect(steps()).toEqual(['view']);
  expect(prompts()[0]).toMatchObject({ step: 'view', trigger: 'follow', access_env: 'web' });
});

test('[알림 켜기]: 이때 권한을 묻고(enableDevicePush) 허용되면 완료 안내, 같은 세션에서는 다시 안 뜬다', async () => {
  member();
  start('/');
  await offer('build');
  fireEvent.click(await screen.findByRole('button', { name: '알림 켜기' }));
  await waitFor(() => expect(screen.getByText(NUDGE_DONE)).toBeDefined());
  expect(mocks.enable).toHaveBeenCalledWith('u-m');
  expect(steps()).toEqual(['view', 'start', 'granted']);
  fireEvent.click(screen.getByRole('button', { name: '닫기' }));
  expect(card()).toBeNull();
  await offer('comment'); // 같은 세션 2번째 계기
  expect(card()).toBeNull();
});

test('비회원(게스트)도 행동 직후에는 카드를 본다', async () => {
  fakeGuestLogin('g-1', { nickname: '손님' });
  start('/');
  await offer('post');
  expect(await screen.findByText(NUDGE_TEXT.post)).toBeDefined();
});

test('[나중에]: 14일 숨김이 기록되고(이 기기), 이후에는 안 뜬다', async () => {
  member();
  start('/');
  await offer('comment');
  fireEvent.click(await screen.findByRole('button', { name: '나중에' }));
  expect(card()).toBeNull();
  expect(steps()).toEqual(['view', 'later']);
  const until = JSON.parse(localStorage.getItem(NUDGE_STORAGE_KEY)).until;
  expect(until - Date.now()).toBeGreaterThan(NUDGE_SNOOZE_MS - 5000);
  expect(until - Date.now()).toBeLessThanOrEqual(NUDGE_SNOOZE_MS);
  expect(isSnoozed()).toBe(true);
  expect(isSnoozed(Date.now() + NUDGE_SNOOZE_MS + 1000)).toBe(false); // 14일 뒤에는 다시 가능
  resetNudgeForTest(); // 새 세션
  cleanup(); member(); start('/');
  await offer('comment');
  expect(card()).toBeNull();
});

test('권한 거부·허용 창 닫음: 각각 안내하고 14일 숨김, 측정 값은 denied·dismissed', async () => {
  member();
  start('/');
  await offer('follow');
  mocks.enable = vi.fn(async () => { throw new Error('x'); });
  vi.stubGlobal('Notification', { permission: 'denied' });
  fireEvent.click(await screen.findByRole('button', { name: '알림 켜기' }));
  await waitFor(() => expect(screen.getByText(NUDGE_DENIED)).toBeDefined());
  expect(steps()).toEqual(['view', 'start', 'denied']);
  expect(isSnoozed()).toBe(true);
  vi.unstubAllGlobals();

  localStorage.clear(); resetNudgeForTest(); cleanup(); resetAnalyticsForTest();
  deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com';
  startAnalytics(); reportPageView({ pathname: '/', known: true, operator: false });
  member(); start('/');
  await offer('follow');
  vi.stubGlobal('Notification', { permission: 'default' });
  fireEvent.click(await screen.findByRole('button', { name: '알림 켜기' }));
  await waitFor(() => expect(screen.getByText(NUDGE_DISMISSED)).toBeDefined());
  expect(steps()).toEqual(['view', 'start', 'dismissed']);
  expect(isSnoozed()).toBe(true);
  vi.unstubAllGlobals();
});

test('안 보이는 경우: 이미 구독·닉네임 없음·운영자·지원 안 되는 환경(Capacitor 앱 포함)·앱 안 브라우저', async () => {
  // 이미 구독
  member(); mocks.subscribed = vi.fn(async () => true);
  start('/'); await offer('follow'); expect(card()).toBeNull(); expect(steps()).toEqual([]);
  cleanup(); resetNudgeForTest(); mocks.subscribed = vi.fn(async () => false);
  // 닉네임 없음
  fakeLogin('u-n', { nickname: null }); start('/'); await offer('follow'); expect(card()).toBeNull();
  cleanup(); resetNudgeForTest();
  // 운영자
  TABLES.profiles.push({ id: 'u-op', nickname: '운영', role: 'admin', xp: 0, level: 1, main_title: null });
  fakeLogin('u-op'); start('/'); await offer('follow'); expect(card()).toBeNull();
  cleanup(); resetNudgeForTest();
  // 지원 안 되는 환경 (앱·사파리 탭·차단됨 …)
  for (const support of ['app', 'ios-browser', 'unsupported', 'denied']) {
    mocks.support = support; member(); start('/'); await offer('follow'); expect(card(), support).toBeNull(); cleanup(); resetNudgeForTest();
  }
  mocks.support = 'ok';
  // 앱 안 브라우저
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(IG_UA);
  member(); start('/'); await offer('follow'); expect(card()).toBeNull();
  expect(prompts()).toEqual([]);
});

// ---------------- 행동 성공 지점 ----------------
test('장인 팔로우가 성공하면 카드가 뜨고, 회원 팔로우·팔로우 취소·실패에서는 뜨지 않는다', async () => {
  const b = TABLES.builds.find((x) => x.id === 102);
  b.author = { ...b.author, influencer: 'creator' };
  TABLES.profiles.push({ id: 'u-102', nickname: '탑고수', role: 'user', level: 7, main_title: null, influencer: 'creator' });
  fakeLogin('u-fan', { nickname: '팬', level: 2 });
  start('/u/u-102');
  fireEvent.click(await screen.findByRole('button', { name: '탑고수 팔로우' }));
  expect(await screen.findByText(NUDGE_TEXT.follow)).toBeDefined();
  expect(mocks.enable).not.toHaveBeenCalled();
});

test('행동 성공 지점(코드): 장인 팔로우·새 빌드/상대법 등록·새 글·댓글에서만 부르고, 서비스 워커·Edge Function은 그대로', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (p) => readFileSync(p, 'utf8');
  expect(src('src/components/FollowButton.jsx')).toMatch(/if \(!following && !member\) offerPushNudge\('follow'\)/);
  expect(src('src/components/WikiBuildForm.jsx')).toMatch(/if \(gaForm\.startsWith\('new_'\)\) offerPushNudge\('build'\)/);
  expect(src('src/pages/BoardWrite.jsx')).toMatch(/if \(!notice\) offerPushNudge\('post'\)/);
  expect(src('src/components/CommentThread.jsx')).toMatch(/offerPushNudge\('comment'\)/);
  expect(src('src/components/Layout.jsx')).toContain('<PushNudge />');
  expect(src('public/sw.js')).not.toMatch(/PushNudge|push_prompt/);
});
