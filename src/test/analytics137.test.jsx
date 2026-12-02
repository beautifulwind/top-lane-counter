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
  expect(sent('page_view').map((e) => e.page_path)).toEqual(['/champion/Garen']);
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
  expect(sent('page_view')).toHaveLength(1);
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
  await waitFor(() => expect(sent('page_view').map((e) => e.page_path)).toEqual(['/privacy']));
  expect(window[FLAG]).toBe(false);
});
