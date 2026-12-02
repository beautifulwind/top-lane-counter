// SPEC 6-137: 운영자 방문은 GA로 아무것도 안 보낸다 — gtag.js는 로그인 확인이 끝난 뒤에만 불러온다
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { ANALYTICS_FALLBACK_MS, deps, reportPageView, resetAnalyticsForTest, setAnalyticsOn, startAnalytics, trackEvent } from '../lib/analytics';
import { fakeFetch } from './fakeDdragon';
import { fakeLogin } from './fakeSupabase';

const prod = () => { deps.prod = () => true; deps.host = () => 'top-lane-counter.pages.dev'; deps.origin = () => 'https://top-lane-counter.pages.dev'; };
const sent = (name) => (window.dataLayer ?? []).map((a) => [...a]).filter((e) => e[0] === 'event' && (!name || e[1] === name)).map((e) => ({ name: e[1], ...e[2] }));
const firstView = () => { const list = (window.dataLayer ?? []).map((a) => [...a]); const at = list.findIndex((e) => e[0] === 'js'); return list.slice(0, at < 0 ? 0 : at).find((e) => e[0] === 'set' && e[1]?.page_location)?.[1]; }; // 첫 화면은 GA 자동 page_view가 싣는 값(6-139)
const scripts = () => [...document.head.querySelectorAll('script[src*="googletagmanager"]')];
const FLAG = 'ga-disable-G-F077QTGEJS';

beforeEach(() => {
  resetAnalyticsForTest(); window.localStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); scripts().forEach((s) => s.remove()); resetAnalyticsForTest(); window.localStorage.clear(); vi.restoreAllMocks(); vi.useRealTimers(); });

test('시작만으로는 gtag.js를 불러오지 않는다 — 로그인 확인 전에는 자동 이벤트도 못 나간다', () => {
  prod();
  expect(startAnalytics()).toBe(true);
  reportPageView({ pathname: '/', known: false, operator: false });
  expect(scripts()).toHaveLength(0);
  expect(window.dataLayer).toBeUndefined();
});

test('비로그인으로 확인되면 즉시 불러오고, 현재 화면 하나만 page_view', () => {
  prod();
  startAnalytics();
  reportPageView({ pathname: '/', known: false, operator: false });
  reportPageView({ pathname: '/champion/Garen', known: false, operator: false }); // 확인 전에 화면이 바뀜
  expect(scripts()).toHaveLength(0);
  reportPageView({ pathname: '/champion/Garen', known: true, operator: false });
  expect(scripts()).toHaveLength(1);
  expect(window[FLAG]).toBe(false);
  expect(firstView().page_location).toBe('https://top-lane-counter.pages.dev/champion/Garen');
  expect(sent('page_view')).toHaveLength(0); // 첫 화면은 GA가 자동으로 한 번 — 우리는 또 보내지 않는다
});

test('운영자로 확인되면 gtag.js를 아예 안 불러오고 ga-disable이 켜져 있으며, 모아 둔 이벤트는 버린다', () => {
  prod();
  startAnalytics();
  reportPageView({ pathname: '/', known: false, operator: false });
  trackEvent('logout');
  expect(window[FLAG]).toBe(true);
  reportPageView({ pathname: '/', known: true, operator: true });
  expect(scripts()).toHaveLength(0);
  expect(window[FLAG]).toBe(true);
  reportPageView({ pathname: '/', known: true, operator: false }); // 이후 일반 화면이라도 모아 둔 것은 이미 버려짐
  expect(sent('logout')).toHaveLength(0);
});

test('확인이 늦으면 3초 뒤 일반 방문자로 불러오고, 그 뒤 운영자로 판명되면 ga-disable로 끊는다', () => {
  vi.useFakeTimers();
  prod();
  startAnalytics();
  reportPageView({ pathname: '/', known: false, operator: false });
  vi.advanceTimersByTime(ANALYTICS_FALLBACK_MS - 1);
  expect(scripts()).toHaveLength(0);
  vi.advanceTimersByTime(2);
  expect(scripts()).toHaveLength(1);
  expect(firstView().page_location).toBe('https://top-lane-counter.pages.dev/');
  reportPageView({ pathname: '/', known: true, operator: true });
  expect(window[FLAG]).toBe(true);
  expect(trackEvent('logout')).toBe(false);
  expect(sent('logout')).toHaveLength(0);
});

test('/admin에서는 불러오지 않는다', () => {
  prod();
  startAnalytics();
  reportPageView({ pathname: '/admin/members', known: true, operator: false });
  expect(scripts()).toHaveLength(0);
});

test('끄기·개발 환경은 여전히 우선: 끄면 준비도 안 하고 개발 환경은 시작이 false', () => {
  expect(startAnalytics()).toBe(false); // 개발(PROD 아님)
  prod();
  window.localStorage.setItem('tlc.analytics', 'off');
  expect(startAnalytics()).toBe(false);
  reportPageView({ pathname: '/', known: true, operator: false });
  expect(scripts()).toHaveLength(0);
  deps.host = () => 'localhost';
  window.localStorage.clear();
  expect(startAnalytics()).toBe(false);
  expect(scripts()).toHaveLength(0);
});

test('불러온 뒤 끄면 바로 멈춘다 (ga-disable)', () => {
  prod();
  startAnalytics();
  reportPageView({ pathname: '/', known: true, operator: false });
  expect(scripts()).toHaveLength(1);
  setAnalyticsOn(false);
  expect(window[FLAG]).toBe(true);
  expect(trackEvent('logout')).toBe(false);
});

test('라우터: 운영자 계정은 운영자 모드가 꺼져 있어도 gtag.js를 안 불러온다', async () => {
  prod();
  startAnalytics();
  fakeLogin('u-admin', { role: 'admin', operator_mode: false });
  render(<MemoryRouter initialEntries={['/']}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('main');
  await new Promise((r) => setTimeout(r, 150));
  expect(scripts()).toHaveLength(0);
  expect(window[FLAG]).toBe(true);
});

test('라우터: 비로그인 방문자는 확인이 끝나면 gtag.js를 불러오고 page_view를 보낸다', async () => {
  prod();
  startAnalytics();
  render(<MemoryRouter initialEntries={['/privacy']}><AppRoutes /></MemoryRouter>);
  await waitFor(() => expect(scripts()).toHaveLength(1));
  await waitFor(() => expect(firstView()?.page_location).toBe('https://top-lane-counter.pages.dev/privacy'));
  expect(sent('page_view')).toHaveLength(0);
  expect(window[FLAG]).toBe(false);
});

// ---------------- SPEC 6-139: 첫 로딩 page_view 한 번, 정리된 값 ----------------
const dl = () => (window.dataLayer ?? []).map((a) => [...a]);
const SECRET = '4d5eb179-b703-4b3a-b603-4742259dfbb8';

test('6-139: 정리된 page_location·page_title·page_referrer를 js·config보다 먼저 set으로 건다 (자동 page_view·first_visit·session_start가 싣는 값)', () => {
  prod();
  deps.referrer = () => `https://example.com/search?q=secret&uid=${SECRET}`;
  startAnalytics();
  reportPageView({ pathname: `/u/${SECRET}?x=1`, known: true, operator: false });
  const list = dl();
  const setAt = list.findIndex((e) => e[0] === 'set' && e[1]?.page_location);
  expect(setAt).toBeGreaterThanOrEqual(0);
  expect(setAt).toBeLessThan(list.findIndex((e) => e[0] === 'js'));
  expect(setAt).toBeLessThan(list.findIndex((e) => e[0] === 'config'));
  expect(list[setAt][1]).toEqual({ page_location: 'https://top-lane-counter.pages.dev/u/:id', page_title: '/u/:id', page_referrer: 'https://example.com/' });
  expect(JSON.stringify(list)).not.toMatch(new RegExp(`${SECRET}|x=1|secret`, 'i'));
});

test('6-139: 첫 로딩에서 우리는 page_view를 따로 보내지 않는다 (GA가 자동으로 한 번) — 같은 화면을 다시 알려도 마찬가지', () => {
  prod();
  startAnalytics();
  expect(reportPageView({ pathname: '/champion/Aatrox', known: true, operator: false })).toBe(true);
  expect(reportPageView({ pathname: '/champion/Aatrox', known: true, operator: false })).toBe(false);
  expect(sent('page_view')).toHaveLength(0);
});

test('6-139: 화면 이동은 page_view 한 번 — 정리된 주소·제목·출처(이전 화면)를 set과 이벤트에 같이 싣는다', () => {
  prod();
  startAnalytics();
  reportPageView({ pathname: `/u/${SECRET}?x=1`, known: true, operator: false });
  expect(reportPageView({ pathname: '/champion/Aatrox?foo=1#h', known: true, operator: false })).toBe(true);
  expect(reportPageView({ pathname: '/champion/Aatrox', known: true, operator: false })).toBe(false);
  const views = sent('page_view');
  expect(views).toHaveLength(1);
  expect(views[0]).toMatchObject({ page_location: 'https://top-lane-counter.pages.dev/champion/Aatrox', page_title: '/champion/Aatrox', page_path: '/champion/Aatrox', page_referrer: 'https://top-lane-counter.pages.dev/u/:id' });
  const sets = dl().filter((e) => e[0] === 'set' && e[1]?.page_location);
  expect(sets.at(-1)[1].page_location).toBe('https://top-lane-counter.pages.dev/champion/Aatrox'); // 이후 scroll 같은 자동 이벤트도 이 값
  expect(JSON.stringify(dl())).not.toMatch(new RegExp(`${SECRET}|foo=1|x=1`, 'i'));
});

test('6-139: send_page_view는 기대지 않는다 — config에 넣지 않고(GA가 줘도 자동으로 보냄), 광고 신호만 끈다', () => {
  prod();
  startAnalytics();
  reportPageView({ pathname: '/', known: true, operator: false });
  const cfg = dl().find((e) => e[0] === 'config')[2];
  expect('send_page_view' in cfg).toBe(false);
  expect(cfg).toMatchObject({ allow_google_signals: false, allow_ad_personalization_signals: false });
});

test('6-139: 앱(Capacitor)은 사이트 주소 기준으로 정리하고, 출처가 없으면 page_referrer를 싣지 않는다', () => {
  deps.prod = () => true; deps.host = () => 'localhost'; deps.native = () => true; deps.ios = () => false; deps.origin = () => 'capacitor://localhost'; deps.referrer = () => '';
  startAnalytics();
  reportPageView({ pathname: `/u/${SECRET}`, known: true, operator: false });
  const set = dl().find((e) => e[0] === 'set' && e[1]?.page_location)[1];
  expect(set).toEqual({ page_location: 'https://top-lane-counter.pages.dev/u/:id', page_title: '/u/:id' });
});

test('6-139: 운영자·/admin·끔·개발에서는 set도 page_view도 없다 (gtag.js 자체를 안 불러옴)', () => {
  prod();
  startAnalytics();
  reportPageView({ pathname: '/', known: true, operator: true });
  reportPageView({ pathname: '/admin/members', known: true, operator: false });
  expect(window.dataLayer).toBeUndefined();
  expect(scripts()).toHaveLength(0);
});
