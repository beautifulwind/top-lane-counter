// SPEC 6-148: 광고 전후 개선 — 앱 안 브라우저 구글 로그인 안내(처음부터 표시), Turnstile 오류 안내, slow_load 화면 고정, /builds 소개·[빌드 쓰기](cta_click)
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
// 6-153: 로그인 전 쓰기 화면은 스위치(WRITE_GATE_ENABLED)가 꺼진 동작으로 고정해 검사한다 — 켜진 동작은 writeGate153on.test.jsx
vi.mock('../lib/features', async (importOriginal) => ({ ...(await importOriginal()), WRITE_GATE_ENABLED: false }));
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { IN_APP_GOOGLE_NOTICE, isInAppBrowser } from '../lib/inAppBrowser';
import { CAPTCHA_FAILED } from '../components/Captcha';
import { BUILDS_INTRO } from '../pages/AllBuilds';
import { GA_EVENTS, deps, reportPageView, resetAnalyticsForTest, startAnalytics } from '../lib/analytics';
import { fakeFetch } from './fakeDdragon';
import { fakeState } from './fakeSupabase';
import * as authApi from '../api/auth';
import * as nativeLib from '../lib/native';

const UA = {
  instagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0',
  facebook: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/450.0.0.0;]',
  kakao: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 KAKAOTALK 10.6.0',
  naver: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 NAVER(inapp; search; 2000; 12.5.0)',
  line: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.0.0',
  safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  chrome: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0 Mobile Safari/537.36',
  androidWebView: 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36',
};

let uaSpy = null;
const setUa = (ua) => { uaSpy = vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(ua); };

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  localStorage.clear(); sessionStorage.clear();
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllEnvs(); uaSpy = null;
  delete window.turnstile;
  resetAnalyticsForTest();
  document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove());
  window.history.replaceState(null, '', '/');
});

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname}</output>; }
const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);

// ---------------- 1. 앱 안 브라우저 ----------------
test('앱 안 브라우저 감지: 인스타·페북·카톡·네이버·라인은 참, 사파리·크롬·삼성·일반 웹뷰는 거짓, 우리 앱(Capacitor)은 늘 거짓', () => {
  for (const k of ['instagram', 'facebook', 'kakao', 'naver', 'line']) expect(isInAppBrowser(UA[k], false)).toBe(true);
  for (const k of ['safari', 'chrome', 'samsung', 'androidWebView']) expect(isInAppBrowser(UA[k], false)).toBe(false);
  for (const k of Object.keys(UA)) expect(isInAppBrowser(UA[k], true)).toBe(false); // com.topsinbyeongja.app
  expect(isInAppBrowser(undefined, false)).toBe(false);
  expect(IN_APP_GOOGLE_NOTICE).toBe('구글 로그인은 앱 안 브라우저에서는 안 될 수 있습니다. 카카오·비회원으로 시작하거나 기본 브라우저로 열어 주세요.');
});

test('로그인: 앱 안 브라우저면 화면을 열 때부터 구글 버튼 위에 안내가 보이고, 구글 버튼은 막히지 않고 로그인을 시작한다', async () => {
  setUa(UA.instagram);
  const signIn = vi.spyOn(authApi, 'signIn').mockResolvedValue(undefined);
  start('/login');
  const google = await screen.findByRole('button', { name: '구글로 시작하기' });
  const note = screen.getByRole('note');
  expect(note).toHaveTextContent(IN_APP_GOOGLE_NOTICE); // 누르기 전부터
  expect(note.compareDocumentPosition(google) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // 버튼 위
  expect(google.disabled).toBe(false);
  fireEvent.click(google);
  expect(signIn).toHaveBeenCalledWith('google', '/');
  expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0); // 클릭 뒤 따로 뜨는 안내 상자는 없다
  expect(screen.getAllByText(IN_APP_GOOGLE_NOTICE)).toHaveLength(1);
});

test('로그인: 일반 브라우저에서는 안내가 없다', async () => {
  setUa(UA.safari);
  const signIn = vi.spyOn(authApi, 'signIn').mockResolvedValue(undefined);
  start('/login');
  fireEvent.click(await screen.findByRole('button', { name: '구글로 시작하기' }));
  expect(signIn).toHaveBeenCalledWith('google', '/');
  expect(screen.queryByText(IN_APP_GOOGLE_NOTICE)).toBeNull();
});

test('로그인: 앱 안 브라우저 UA여도 Capacitor 앱에서는 안내가 없다', async () => {
  setUa(UA.instagram);
  vi.spyOn(nativeLib, 'isNativeApp').mockReturnValue(true);
  start('/login');
  await screen.findByRole('button', { name: '구글로 시작하기' });
  expect(screen.queryByText(IN_APP_GOOGLE_NOTICE)).toBeNull();
});

// ---------------- 2. Turnstile 오류 안내 ----------------
test('캡차: 위젯 오류·시간 초과면 안내가 뜨고(버튼은 계속 비활성), 다시 통과하면 안내가 사라진다', async () => {
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key');
  let opts = null;
  window.turnstile = { render: vi.fn((_, o) => { opts = o; return 'w1'; }), remove: vi.fn(), reset: vi.fn() };
  start('/login');
  fireEvent.click(await screen.findByRole('button', { name: '비회원으로 시작하기' }));
  const panel = screen.getByRole('region', { name: '비회원으로 시작' });
  const go = within(panel).getByRole('button', { name: '비회원으로 시작' });
  await vi.waitFor(() => expect(opts).not.toBeNull());
  act(() => opts['error-callback']());
  expect(within(panel).getByRole('alert')).toHaveTextContent(CAPTCHA_FAILED);
  expect(go.disabled).toBe(true);
  act(() => opts.callback('tok-1'));
  expect(within(panel).queryByRole('alert')).toBeNull();
  expect(go.disabled).toBe(false);
  act(() => opts['timeout-callback']());
  expect(within(panel).getByRole('alert')).toHaveTextContent(CAPTCHA_FAILED);
  expect(go.disabled).toBe(true);
  expect(fakeState.anonCalls ?? []).toEqual([]);
});

// ---------------- 3. slow_load 화면 고정 ----------------
test('slow_load: 보고 시점에 다른 화면이어도 로딩이 시작된 화면으로 보낸다', () => {
  vi.useFakeTimers();
  let observerCb = null;
  vi.stubGlobal('PerformanceObserver', class { constructor(cb) { observerCb = cb; } observe() {} disconnect() {} });
  window.history.replaceState(null, '', '/builds?page=2');
  deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com';
  startAnalytics();
  reportPageView({ pathname: '/builds', known: true, operator: false });
  observerCb({ getEntries: () => [{ startTime: 4200 }] });
  reportPageView({ pathname: '/champion/Garen', known: true, operator: false }); // 그 사이 화면 이동
  vi.advanceTimersByTime(10000);
  const ev = (window.dataLayer ?? []).map((a) => [...a]).filter((e) => e[0] === 'event' && e[1] === 'slow_load');
  expect(ev).toHaveLength(1);
  expect(ev[0][2]).toMatchObject({ screen: '/builds', bucket: '4_to_6s' });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ---------------- 4. /builds 소개·[빌드 쓰기] ----------------
test('/builds: 소개 문장과 [빌드 쓰기] → 새 상대법·빌드 화면(로그인 전이면 로그인), cta_click(cta=builds_write) 허용 목록', async () => {
  start('/builds');
  expect(await screen.findByText(BUILDS_INTRO)).toBeDefined();
  const link = screen.getByRole('link', { name: '빌드 쓰기' });
  expect(link.getAttribute('href')).toBe('/matchup/new');
  expect(link.dataset.gaClick).toBe('cta_click');
  expect(link.dataset.gaCta).toBe('builds_write');
  expect(GA_EVENTS.cta_click).toEqual(['cta', 'screen', 'destination', 'card_rank', 'matchup_pair']); // 6-169: 변수 추가(기존 cta·screen 그대로)
  fireEvent.click(link);
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/login'));
});

test('/builds [빌드 쓰기] 클릭은 cta_click 한 번(cta=builds_write, screen=/builds)으로 보낸다', async () => {
  deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com';
  startAnalytics();
  start('/builds');
  const link = await screen.findByRole('link', { name: '빌드 쓰기' });
  await waitFor(() => expect(window.dataLayer).toBeDefined());
  fireEvent.click(link);
  const ev = window.dataLayer.map((a) => [...a]).filter((e) => e[0] === 'event' && e[1] === 'cta_click');
  expect(ev).toHaveLength(1);
  expect(ev[0][2]).toEqual({ cta: 'builds_write', screen: '/builds', destination: '/matchup/new', access_env: 'web', app_version: 'unknown' }); // 6-169: destination·app_version 추가
});
