// SPEC 6-147: 광고 성과 측정용 GA4 정리 — build_open 중복·유형(click/direct/tab), champion, login_complete·sign_up, UTM 유지·로그인 도메인 출처 제외
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import {
  GA_EVENTS, TrackBuildDirect, UTM_KEYS, captureCampaign, deps, reportPageView, resetAnalyticsForTest, startAnalytics, trackBuildOpen, trackEvent,
} from '../lib/analytics';
import { fakeFetch } from './fakeDdragon';
import { fakeLogin } from './fakeSupabase';

const prod = () => { deps.prod = () => true; deps.host = () => 'top-lane-counter.pages.dev'; deps.origin = () => 'https://top-lane-counter.pages.dev'; };
const calls = () => (window.dataLayer ?? []).map((a) => [...a]);
const sent = (name) => calls().filter((e) => e[0] === 'event' && (!name || e[1] === name)).map((e) => ({ name: e[1], ...e[2] }));
const ready = (path = '/builds') => { prod(); startAnalytics(); reportPageView({ pathname: path, known: true, operator: false }); };
const go = (path) => reportPageView({ pathname: path, known: true, operator: false });
const wipe = () => { window.localStorage.clear(); window.sessionStorage.clear(); };

beforeEach(() => {
  resetAnalyticsForTest(); wipe();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove()); resetAnalyticsForTest(); wipe(); vi.restoreAllMocks(); });

const link = (id, href) => {
  document.body.insertAdjacentHTML('beforeend', `<a id="${id}" class="counter-row" href="${href}">x</a>`);
  const a = document.getElementById(id);
  a.addEventListener('click', (e) => e.preventDefault());
  return a;
};

// ---------------- [1] 빌드 이벤트 ----------------
test('허용 목록: build 이벤트에 champion·screen, build_open에 build_type·card_kind, sign_up 추가, 기존 이름은 그대로', () => {
  ['build_start', 'build_submit', 'build_submit_fail', 'build_open'].forEach((n) => { expect(GA_EVENTS[n]).toContain('champion'); expect(GA_EVENTS[n]).toContain('screen'); });
  expect(GA_EVENTS.build_open).toEqual(expect.arrayContaining(['build_type', 'card_kind']));
  expect(GA_EVENTS.sign_up).toEqual(['method']);
  expect(GA_EVENTS.login_complete).toEqual(['method']);
  expect(GA_EVENTS.build_start).toEqual(expect.arrayContaining(['form']));
});

test('build_open(click): 같은 화면 진입에서 같은 빌드를 다시 눌러도 1번, 다른 빌드는 각각, 화면을 떠났다 오면 다시 센다', () => {
  ready('/champion/Garen');
  const a = link('a', '/champion/Garen/counter/Aatrox?build=77');
  const b = link('b', '/champion/Garen/counter/Aatrox?build=78');
  fireEvent.click(a); fireEvent.click(a); fireEvent.click(a);
  fireEvent.click(b);
  expect(sent('build_open')).toHaveLength(2);
  expect(sent('build_open')[0]).toEqual({ name: 'build_open', build_type: 'click', card_kind: 'counter_list', champion: 'Garen', screen: '/champion/Garen', access_env: 'web' });
  go('/champion/Garen/counter/Aatrox'); go('/champion/Garen'); // 갔다가 돌아옴 = 새 진입
  fireEvent.click(a);
  expect(sent('build_open')).toHaveLength(3);
  expect(JSON.stringify(sent('build_open'))).not.toMatch(/77|78/);
  a.remove(); b.remove();
});

test('build_open(direct·tab): 클릭으로 센 빌드는 도착해도 direct로 또 세지 않고, 탭 전환·같은 빌드 재선택은 중복 없이 센다', () => {
  ready('/champion/Garen');
  const a = link('a', '/champion/Garen/counter/Aatrox?build=77');
  fireEvent.click(a); // click 1
  go('/champion/Garen/counter/Aatrox'); // 도착
  const seen = new Set(); // Matchup이 화면 진입마다 갖는 기억
  render(<TrackBuildDirect id={77} seen={seen} champion="Garen" />);
  expect(sent('build_open').map((e) => e.build_type)).toEqual(['click']); // direct 건너뜀
  expect(trackBuildOpen(78, 'tab', { champion: 'Garen' }, seen)).toBe(true);
  expect(trackBuildOpen(78, 'tab', { champion: 'Garen' }, seen)).toBe(false); // 같은 빌드 다시
  expect(trackBuildOpen(77, 'tab', { champion: 'Garen' }, seen)).toBe(false); // 처음 본 빌드로 돌아와도 한 번
  expect(sent('build_open').map((e) => e.build_type)).toEqual(['click', 'tab']);
  a.remove();
});

test('build_open(direct): 광고 주소로 ?build= 바로 진입하면 한 번만', () => {
  ready('/champion/Garen/counter/Aatrox');
  const seen = new Set();
  const { rerender } = render(<TrackBuildDirect id={90} seen={seen} champion="Garen" />);
  rerender(<TrackBuildDirect id={90} seen={seen} champion="Garen" />);
  expect(sent('build_open')).toEqual([{ name: 'build_open', build_type: 'direct', champion: 'Garen', screen: '/champion/Garen/counter/Aatrox', access_env: 'web' }]);
});

test('build_start·build_submit: champion은 화면 경로에서, 직접 주면 그 값, 개인정보 모양은 버린다', () => {
  ready('/champion/Garen/counter/Aatrox/build/new');
  trackEvent('build_start', { form: 'new_build' });
  trackEvent('build_submit', { form: 'new_build' });
  trackEvent('build_start', { form: 'new_matchup', champion: 'Zed' });
  trackEvent('build_start', { form: 'new_matchup', champion: 'a@b.com' });
  expect(sent('build_start')[0]).toEqual({ name: 'build_start', form: 'new_build', champion: 'Garen', screen: '/champion/Garen/counter/Aatrox/build/new', access_env: 'web' });
  expect(sent('build_submit')[0].champion).toBe('Garen');
  expect(sent('build_start')[1].champion).toBe('Zed');
  expect(sent('build_start')[2].champion).toBeUndefined();
});

// ---------------- [2] 로그인 완료·가입 ----------------
const renderApp = (path = '/') => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const fresh = () => new Date(Date.now() - 20 * 1000).toISOString();

test('login_complete: sessionStorage가 비어도(다른 창으로 돌아옴) localStorage에 적어 둔 방식으로 한 번 보낸다 + 처음 가입이면 sign_up', async () => {
  ready('/');
  window.localStorage.setItem('tlc.ga.loginMethod', JSON.stringify({ method: 'kakao', t: Date.now() - 60 * 1000 }));
  fakeLogin('u-new', {}, { created_at: fresh(), email: 'secret@x.com' });
  renderApp();
  await waitFor(() => expect(sent('login_complete')).toHaveLength(1));
  expect(sent('login_complete')[0]).toEqual({ name: 'login_complete', method: 'kakao', access_env: 'web' });
  expect(sent('sign_up')).toEqual([{ name: 'sign_up', method: 'kakao', access_env: 'web' }]);
  expect(window.localStorage.getItem('tlc.ga.loginMethod')).toBeNull();
  expect(JSON.stringify(sent())).not.toMatch(/u-new|secret/);
});

test('login_complete: 기존 회원이면 sign_up 없음, 10분 지난 기록·게스트는 sign_up 없이/없이', async () => {
  ready('/');
  window.sessionStorage.setItem('tlc.ga.loginMethod', 'google');
  fakeLogin('u-old', {}, { created_at: '2026-01-01T00:00:00Z' });
  renderApp();
  await waitFor(() => expect(sent('login_complete')).toHaveLength(1));
  expect(sent('sign_up')).toHaveLength(0);
});

test('login_complete: 10분 넘은 옛 기록은 쓰지 않는다', async () => {
  ready('/');
  window.localStorage.setItem('tlc.ga.loginMethod', JSON.stringify({ method: 'google', t: Date.now() - 11 * 60 * 1000 }));
  fakeLogin('u-old', {}, { created_at: fresh() });
  renderApp();
  await waitFor(() => expect(document.body.textContent.length).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 50));
  expect(sent('login_complete')).toHaveLength(0);
  expect(sent('sign_up')).toHaveLength(0);
});

test('login_complete: 게스트 시작은 sign_up을 보내지 않는다', async () => {
  ready('/');
  window.sessionStorage.setItem('tlc.ga.loginMethod', 'guest');
  fakeLogin('u-g', {}, { created_at: fresh() });
  renderApp();
  await waitFor(() => expect(sent('login_complete')).toHaveLength(1));
  expect(sent('sign_up')).toHaveLength(0);
});

test('login_complete: 방식 기록이 없어도 구글·카카오에서 막 돌아왔으면(?code=) 로그인 제공자 이름으로 보낸다', async () => {
  window.history.replaceState({}, '', '/?code=abc');
  ready('/');
  fakeLogin('u-back', {}, { created_at: fresh(), app_metadata: { provider: 'kakao' } });
  renderApp();
  await waitFor(() => expect(sent('login_complete')).toHaveLength(1));
  expect(sent('login_complete')[0].method).toBe('kakao');
  expect(sent('sign_up')[0].method).toBe('kakao');
  window.history.replaceState({}, '', '/');
});

// ---------------- [3] 광고 UTM ----------------
const AD = '/?utm_source=instagram&utm_medium=paid_social&utm_campaign=launch1&utm_content=reel_a&fbclid=zzz&nick=%ED%99%8D';
const locs = () => calls().filter((e) => e[0] === 'set' && e[1]?.page_location).map((e) => e[1].page_location);
const lastLocation = () => sent('page_view').pop()?.page_location;

test('UTM: 광고 주소로 들어오면 네 값만 page_location에 붙고(다른 쿼리는 계속 제거), 화면을 옮겨도 유지된다', () => {
  window.history.replaceState({}, '', AD);
  ready('/');
  const first = locs()[0];
  expect(first).toBe('https://top-lane-counter.pages.dev/?utm_source=instagram&utm_medium=paid_social&utm_campaign=launch1&utm_content=reel_a');
  expect(first).not.toMatch(/fbclid|nick/);
  go('/champion/Garen');
  expect(lastLocation()).toBe('https://top-lane-counter.pages.dev/champion/Garen?utm_source=instagram&utm_medium=paid_social&utm_campaign=launch1&utm_content=reel_a');
  window.history.replaceState({}, '', '/');
});

test('UTM: 소셜 로그인으로 화면이 새로 열려도(주소에 utm 없음) 처음 광고 정보가 유지되고 다른 값으로 덮어쓰지 않는다', () => {
  window.history.replaceState({}, '', AD);
  prod(); startAnalytics(); // 첫 진입에서 붙잡는다
  expect(window.sessionStorage.getItem('tlc.ga.utm')).toContain('instagram');
  resetAnalyticsForTest(); // 구글·카카오에 다녀와 화면이 새로 열림 (같은 탭이라 sessionStorage는 남는다)
  window.history.replaceState({}, '', '/?code=abc&utm_source=other&utm_campaign=hack');
  ready('/');
  expect(locs()[0]).toBe('https://top-lane-counter.pages.dev/?utm_source=instagram&utm_medium=paid_social&utm_campaign=launch1&utm_content=reel_a');
  expect(JSON.parse(window.sessionStorage.getItem('tlc.ga.utm')).utm_source).toBe('instagram');
  // 다른 창으로 돌아와 sessionStorage가 비어도 localStorage(30분)에서 이어진다
  resetAnalyticsForTest(); window.sessionStorage.clear();
  window.history.replaceState({}, '', '/?code=abc');
  ready('/');
  expect(locs()[0]).toContain('utm_source=instagram');
  window.history.replaceState({}, '', '/');
});

test('UTM: 로그인 창에서 돌아온 출처(referrer)는 유입 출처로 보내지 않는다 (kakao·google·apple·supabase), 그 밖의 도메인은 그대로', () => {
  for (const [ref, expected] of [
    ['https://kauth.kakao.com/oauth/authorize?x=1', undefined],
    ['https://accounts.google.com/o/oauth2/v2/auth', undefined],
    ['https://appleid.apple.com/auth', undefined],
    ['https://abc.supabase.co/auth/v1/callback', undefined],
    ['https://l.instagram.com/?u=abc', 'https://l.instagram.com/'],
  ]) {
    resetAnalyticsForTest(); wipe();
    prod(); deps.referrer = () => ref;
    startAnalytics(); go('/');
    const set = calls().find((e) => e[0] === 'set' && e[1]?.page_location);
    expect(set[1].page_referrer).toBe(expected);
  }
});

test('UTM: 안전하지 않은 값(이메일·한글 글)은 저장하지 않고, utm이 없으면 쿼리가 붙지 않는다', () => {
  window.history.replaceState({}, '', '/?utm_source=a@b.com&utm_campaign=%ED%99%8D%EA%B8%B8%EB%8F%99');
  ready('/');
  expect(locs()[0]).toBe('https://top-lane-counter.pages.dev/');
  expect(window.sessionStorage.getItem('tlc.ga.utm')).toBeNull();
  expect(UTM_KEYS).toEqual(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']);
  window.history.replaceState({}, '', '/');
});

// ---------------- 상대법 화면 통합 ----------------
test('상대법 화면: ?build=로 바로 진입 → direct 1번, 탭 전환 → tab(같은 빌드 다시 눌러도 1번), 챔피언·화면 값', async () => {
  const { screen } = await import('@testing-library/react');
  ready('/');
  render(<MemoryRouter initialEntries={['/champion/Darius/counter/Quinn?build=103']}><AppRoutes /></MemoryRouter>);
  const tabs = await screen.findAllByRole('tab');
  expect(tabs.length).toBeGreaterThan(1);
  await waitFor(() => expect(sent('build_open')).toHaveLength(1));
  expect(sent('build_open')[0]).toMatchObject({ build_type: 'direct', champion: 'Darius', screen: '/champion/Darius/counter/Quinn' });
  const other = tabs.find((t) => t.getAttribute('aria-selected') === 'false');
  fireEvent.click(other); fireEvent.click(other);
  const first = (await screen.findAllByRole('tab')).find((t) => t.getAttribute('aria-selected') === 'false');
  fireEvent.click(first); // 처음 본 빌드로 돌아옴 (direct로 이미 셌다)
  await waitFor(() => expect(sent('build_open').map((e) => e.build_type)).toEqual(['direct', 'tab']));
});
