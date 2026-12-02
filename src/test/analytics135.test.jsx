// SPEC 6-135: 이용 현황 분석(GA4) — 개발에서 안 보냄, 끄면 안 보냄, 주소 정리, /admin·운영자 모드 제외, GA 로딩 실패해도 정상, 문구 합니다체
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import {
  ANALYTICS_CLIENT_KEY, ANALYTICS_STORAGE_KEY, GA_MEASUREMENT_ID, accessEnv, analyticsAllowedHere, deps, reportPageView,
  resetAnalyticsForTest, sanitizePath, setAnalyticsOn, startAnalytics,
} from '../lib/analytics';
import { fakeFetch } from './fakeDdragon';
import { fakeLogin } from './fakeSupabase';

const prod = () => { deps.prod = () => true; deps.host = () => 'top-lane-counter.pages.dev'; deps.origin = () => 'https://top-lane-counter.pages.dev'; };
const events = () => (window.dataLayer ?? []).map((a) => [...a]);
// 첫 화면의 page_view는 GA가 gtag.js를 불러올 때 스스로 보낸다 — 그때 싣는 값은 `js`보다 먼저 건 `set`이다(6-139). 그 뒤 화면 이동은 우리가 보낸 page_view 이벤트.
const firstView = () => { const list = events(); const at = list.findIndex((e) => e[0] === 'js'); return list.slice(0, at < 0 ? 0 : at).find((e) => e[0] === 'set' && e[1]?.page_location)?.[1]; };
const pageViews = () => [firstView(), ...events().filter((e) => e[0] === 'event' && e[1] === 'page_view').map((e) => e[2])].filter(Boolean);
const scripts = () => [...document.head.querySelectorAll('script[src*="googletagmanager"]')];

beforeEach(() => {
  resetAnalyticsForTest();
  window.localStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); scripts().forEach((s) => s.remove()); resetAnalyticsForTest(); window.localStorage.clear(); vi.restoreAllMocks(); });

test('개발·테스트·localhost에서는 불러오지도 보내지도 않는다', () => {
  expect(startAnalytics()).toBe(false); // 테스트(PROD 아님)
  expect(scripts()).toHaveLength(0);
  deps.prod = () => true;
  deps.host = () => 'localhost';
  expect(analyticsAllowedHere()).toBe(false);
  expect(startAnalytics()).toBe(false);
  deps.host = () => 'abc-3000.app.github.dev';
  expect(analyticsAllowedHere()).toBe(false);
  expect(window.dataLayer).toBeUndefined();
});

test('운영: gtag.js를 한 번만 불러오고, 광고 기능은 끄고, 정리된 값을 js보다 먼저 건다', () => {
  prod();
  expect(startAnalytics()).toBe(true);
  expect(startAnalytics()).toBe(false); // 한 번만
  expect(scripts()).toHaveLength(0); // 6-137: 로그인 확인 전에는 아직 안 불러온다
  reportPageView({ pathname: '/', known: true, operator: false });
  reportPageView({ pathname: '/champion/Garen', known: true, operator: false });
  expect(scripts()).toHaveLength(1);
  expect(scripts()[0].src).toBe(`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`);
  const cfg = events().find((e) => e[0] === 'config');
  expect(cfg[1]).toBe('G-F077QTGEJS');
  expect(cfg[2]).toMatchObject({ allow_google_signals: false, allow_ad_personalization_signals: false });
  expect(cfg[2].send_page_view).toBeUndefined(); // GA는 이 값을 줘도 첫 page_view를 자동으로 보내므로 기대지 않는다(6-139)
  expect(events().some((e) => e[0] === 'set' && e[2]?.user_id)).toBe(false);
  expect(JSON.stringify(events())).not.toMatch(/user_id/);
});

test('주소 정리: 쿼리·해시 제거, /u/<id>는 /u/:id, uuid 칸은 :id', () => {
  expect(sanitizePath('/champion/Garen')).toBe('/champion/Garen');
  expect(sanitizePath('/u/4d5eb179-b703-4b3a-b603-4742259dfbb8')).toBe('/u/:id');
  expect(sanitizePath('/u/nick-name')).toBe('/u/:id');
  expect(sanitizePath('/builds?q=가렌#top')).toBe('/builds');
  expect(sanitizePath('/inf/4d5eb179-b703-4b3a-b603-4742259dfbb8/x')).toBe('/inf/:id/x');
  expect(sanitizePath('/')).toBe('/');
});

test('page_view: 정리된 주소만 보내고 제목·회원 정보는 없다, 같은 화면은 한 번만', () => {
  prod();
  startAnalytics();
  expect(reportPageView({ pathname: '/u/4d5eb179-b703-4b3a-b603-4742259dfbb8', known: true, operator: false })).toBe(true);
  expect(reportPageView({ pathname: '/u/4d5eb179-b703-4b3a-b603-4742259dfbb8', known: true, operator: false })).toBe(false);
  expect(reportPageView({ pathname: '/champion/Garen?x=1#t', known: true, operator: false })).toBe(true); // 이동 → 우리가 한 번
  expect(pageViews().map((v) => v.page_location)).toEqual(['https://top-lane-counter.pages.dev/u/:id', 'https://top-lane-counter.pages.dev/champion/Garen']);
  expect(pageViews()[1]).toMatchObject({ page_path: '/champion/Garen', page_title: '/champion/Garen', page_referrer: 'https://top-lane-counter.pages.dev/u/:id', access_env: 'web' });
  const [pv] = pageViews();
  expect(pv).toMatchObject({ page_location: 'https://top-lane-counter.pages.dev/u/:id', page_title: '/u/:id' });
  expect(JSON.stringify(events())).not.toMatch(/4d5eb179|email|nickname|@/i);
});

test('/admin 화면·운영자 모드·로그인 확인 전에는 보내지 않고, 풀리면 다시 보낸다', () => {
  prod();
  startAnalytics();
  expect(reportPageView({ pathname: '/admin/members', known: true, operator: false })).toBe(false);
  expect(window['ga-disable-G-F077QTGEJS']).toBe(true);
  expect(reportPageView({ pathname: '/', known: true, operator: true })).toBe(false);
  expect(reportPageView({ pathname: '/', known: false, operator: false })).toBe(false);
  expect(pageViews()).toHaveLength(0);
  expect(reportPageView({ pathname: '/', known: true, operator: false })).toBe(true);
  expect(window['ga-disable-G-F077QTGEJS']).toBe(false);
  expect(pageViews()).toHaveLength(1);
});

test('끄면 즉시 멈추고 다음 실행부터는 gtag.js를 불러오지 않는다 (선택은 이 기기에만)', () => {
  prod();
  startAnalytics();
  reportPageView({ pathname: '/', known: true, operator: false });
  document.cookie = '_ga=GA1.1.1.1';
  setAnalyticsOn(false);
  expect(window.localStorage.getItem(ANALYTICS_STORAGE_KEY)).toBe('off');
  expect(window['ga-disable-G-F077QTGEJS']).toBe(true);
  expect(reportPageView({ pathname: '/champion/Garen', known: true, operator: false })).toBe(false);
  expect(document.cookie).not.toContain('_ga=');
  // 다음 실행
  scripts().forEach((s) => s.remove());
  const keep = window.localStorage.getItem(ANALYTICS_STORAGE_KEY);
  resetAnalyticsForTest(); prod();
  window.localStorage.setItem(ANALYTICS_STORAGE_KEY, keep);
  expect(startAnalytics()).toBe(false);
  expect(scripts()).toHaveLength(0);
});

test('접속 환경: web / pwa / ios / android', () => {
  expect(accessEnv()).toBe('web');
  deps.native = () => true; deps.ios = () => true;
  expect(accessEnv()).toBe('ios');
  deps.ios = () => false;
  expect(accessEnv()).toBe('android');
  deps.native = () => false;
  window.matchMedia = () => ({ matches: true });
  expect(accessEnv()).toBe('pwa');
  delete window.matchMedia;
});

test('앱(Capacitor): localhost여도 보내고, 쿠키 대신 무작위 번호를 쓰며, 주소는 사이트 주소 기준', () => {
  deps.prod = () => true; deps.host = () => 'localhost'; deps.native = () => true; deps.ios = () => true;
  deps.origin = () => 'capacitor://localhost';
  expect(startAnalytics()).toBe(true);
  reportPageView({ pathname: '/', known: true, operator: false });
  const cfg = events().find((e) => e[0] === 'config')[2];
  expect(cfg.client_storage).toBe('none');
  expect(cfg.client_id).toBe(window.localStorage.getItem(ANALYTICS_CLIENT_KEY));
  reportPageView({ pathname: '/', known: true, operator: false });
  expect(pageViews()[0]).toMatchObject({ page_location: 'https://top-lane-counter.pages.dev/' });
  setAnalyticsOn(false);
  expect(window.localStorage.getItem(ANALYTICS_CLIENT_KEY)).toBeNull();
});

test('GA를 못 불러와도(광고 차단) 화면은 정상', async () => {
  prod();
  startAnalytics();
  reportPageView({ pathname: '/', known: true, operator: false });
  scripts()[0].onerror?.(new Event('error'));
  scripts()[0].dispatchEvent(new Event('error'));
  delete window.gtag; // 아예 없어도
  render(<MemoryRouter initialEntries={['/privacy']}><AppRoutes /></MemoryRouter>);
  expect(await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' })).toBeTruthy();
});

test('푸터 「이용 현황 분석」: 기본 켜짐, 끄면 저장, 로그인 전에도 보임, 합니다체 한 줄 안내', async () => {
  render(<MemoryRouter initialEntries={['/privacy']}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const box = screen.getByRole('checkbox', { name: '이용 현황 분석' });
  expect(box.checked).toBe(true);
  expect(document.querySelector('.analytics-setting small').textContent).toMatch(/연결하지 않습니다/);
  fireEvent.click(box);
  expect(screen.getByRole('checkbox', { name: '이용 현황 분석' }).checked).toBe(false);
  expect(window.localStorage.getItem(ANALYTICS_STORAGE_KEY)).toBe('off');
  fireEvent.click(screen.getByRole('checkbox', { name: '이용 현황 분석' }));
  expect(window.localStorage.getItem(ANALYTICS_STORAGE_KEY)).toBeNull();
});

test('운영자 모드가 켜진 운영자 방문은 라우터에서도 보내지 않는다', async () => {
  prod();
  startAnalytics();
  fakeLogin('u-admin', { role: 'admin' });
  render(<MemoryRouter initialEntries={['/']}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('main');
  await new Promise((r) => setTimeout(r, 50));
  expect(pageViews().length).toBe(0);
});

test('방침 문구: 수집·목적·제공받는 자·보유 14개월·거부·저장소·광고 미사용', async () => {
  render(<MemoryRouter initialEntries={['/privacy']}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const t = document.querySelector('article.legal').textContent.replace(/\s+/g, ' ');
  expect(t).toContain('방문한 화면');
  expect(t).toContain('회원 번호·닉네임·이메일은 보내지 않으며, 사이트 계정 정보와 연결하지 않습니다');
  expect(t).toContain('광고나 맞춤 광고에는 쓰지 않으며');
  expect(t).toContain('Google LLC (Google Analytics 4, 미국 등)');
  expect(t).toContain('14개월');
  expect(t).toContain('푸터의 “이용 현황 분석”을 끄거나 브라우저에서 쿠키를 막아 거부할 수 있으며');
  expect(t).toContain('분석용 쿠키(_ga 등) 또는 기기 식별자를 브라우저에 둡니다');
  expect(t).not.toContain('방문 분석·광고용 쿠키는 쓰지 않습니다');
  // IP 주소: 구글 설명에 따라 쓰이고 폐기된다고 적는다 — 「저장하지 않는다」 단정은 다시 들어오면 안 된다
  expect(t).toContain('접속 IP 주소가 쓰이며, Google의 설명에 따르면 IP 주소는 회원 번호·닉네임·이메일 같은 사용자 식별자와 연결되지 않고 쓴 뒤 폐기됩니다');
  expect(t).not.toMatch(/IP 주소를 저장하지 않/);
});

test('대조: 일반 회원 방문은 라우터에서 보낸다 (닉네임·회원 id 없이)', async () => {
  prod();
  startAnalytics();
  fakeLogin('u-old');
  render(<MemoryRouter initialEntries={['/u/u-old?x=1']}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('main');
  await vi.waitFor(() => expect(pageViews().length).toBe(1));
  expect(pageViews()[0].page_location).toBe('https://top-lane-counter.pages.dev/u/:id');
  expect(JSON.stringify(events())).not.toMatch(/u-old|x=1/);
});
