// SPEC 6-163: 옛 주소(top-lane-counter.pages.dev) 전용 이전 안내 띠 — 판별, 새 주소 URL, 14일 숨김, cta_click 2개, 강제 이동 없음, 다른 띠와 순서
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { GA_EVENTS, deps, reportPageView, resetAnalyticsForTest, startAnalytics } from '../lib/analytics';
import { OLD_DOMAIN_HIDE_MS, OLD_DOMAIN_KEY, hideFor14Days, isHidden, isOldDomain, newDomainUrl } from '../lib/oldDomain';
import { fakeFetch } from './fakeDdragon';

let native = false;
vi.mock('../lib/native', async (orig) => ({ ...(await orig()), isNativeApp: () => native }));

const OLD = 'top-lane-counter.pages.dev';
const realLocation = window.location;
const setHost = (hostname) => Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, hostname, pathname: realLocation.pathname, search: '' } });
const calls = () => (window.dataLayer ?? []).map((a) => [...a]);
const ctas = () => calls().filter((e) => e[0] === 'event' && e[1] === 'cta_click').map((e) => e[2].cta);
const start = (path = '/') => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const band = () => screen.queryByText('탑신병자가 새 주소로 이전했습니다.');

beforeEach(() => {
  native = false;
  resetAnalyticsForTest();
  localStorage.clear(); sessionStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com';
  startAnalytics();
  reportPageView({ pathname: '/', known: true, operator: false });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); resetAnalyticsForTest(); localStorage.clear(); sessionStorage.clear();
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove());
});

// ---------------- 판별 ----------------
test('판별: 정확히 옛 주소만 true — 새 주소·localhost·미리보기 하위 주소·비슷한 이름·Capacitor 앱은 false', () => {
  expect(isOldDomain(OLD, false)).toBe(true);
  expect(isOldDomain('TOP-LANE-COUNTER.PAGES.DEV', false)).toBe(true);
  for (const h of ['topsinbyeongja.com', 'www.topsinbyeongja.com', 'localhost', '127.0.0.1', `abc.${OLD}`, `${OLD}.evil.com`, 'evil-top-lane-counter.pages.dev', 'pages.dev', '']) expect(isOldDomain(h, false)).toBe(false);
  expect(isOldDomain(OLD, true)).toBe(false); // 앱
});

// ---------------- 새 주소 URL ----------------
test('새 주소 URL: pathname 유지, 인증 파라미터·hash 제거, utm 등은 유지', () => {
  expect(newDomainUrl('/champion/Garen', '')).toBe('https://topsinbyeongja.com/champion/Garen');
  expect(newDomainUrl('/', '')).toBe('https://topsinbyeongja.com/');
  expect(newDomainUrl('/builds', '?utm_source=ig&utm_campaign=a%20b&page=2')).toBe('https://topsinbyeongja.com/builds?utm_source=ig&utm_campaign=a+b&page=2');
  const auth = '?code=abc&access_token=t&refresh_token=r&state=s&error=e&error_description=d&provider_token=p&utm_source=ig';
  expect(newDomainUrl('/login', auth)).toBe('https://topsinbyeongja.com/login?utm_source=ig');
  expect(newDomainUrl('/login', '?code=abc&state=s')).toBe('https://topsinbyeongja.com/login');
  expect(newDomainUrl('/x', '?CODE=1&Access_Token=2')).toBe('https://topsinbyeongja.com/x');
  window.history.replaceState(null, '', '/zz?utm_source=a#frag');
  expect(newDomainUrl()).toBe('https://topsinbyeongja.com/zz?utm_source=a'); // hash는 항상 버린다
});

// ---------------- 띠 ----------------
test('띠는 옛 주소에서만 보인다 — 새 주소·localhost·앱에서는 없다', async () => {
  start(); await act(async () => {});
  expect(band()).toBeNull(); // localhost
  cleanup(); setHost('topsinbyeongja.com'); start(); await act(async () => {});
  expect(band()).toBeNull();
  cleanup(); setHost(OLD); native = true; start(); await act(async () => {});
  expect(band()).toBeNull(); // 앱
  cleanup(); native = false; start(); await act(async () => {});
  expect(band()).not.toBeNull();
  expect(screen.getByText('topsinbyeongja.com에서 계속 이용할 수 있습니다. 이동하면 로그인을 다시 해야 합니다.')).toBeDefined();
});

test('처음 그릴 때부터 보인다(늦게 떠서 화면을 밀지 않는다) — 첫 렌더에 이미 있음', () => {
  setHost(OLD);
  start();
  expect(band()).not.toBeNull();
});

test('이동 링크: 새 주소의 같은 경로·utm, 인증 값 없음 — 자동 이동은 없다', async () => {
  setHost(OLD);
  const replace = vi.fn(); const assign = vi.fn();
  window.location.replace = replace; window.location.assign = assign;
  start('/champion/Garen?utm_source=ig&code=zzz');
  await act(async () => {});
  const link = screen.getByRole('link', { name: '새 주소로 이동' });
  expect(link.getAttribute('href')).toBe('https://topsinbyeongja.com/champion/Garen?utm_source=ig');
  expect(replace).not.toHaveBeenCalled(); expect(assign).not.toHaveBeenCalled();
});

test('닫기: 14일 숨김(localStorage tlc.oldDomainBanner), 새로고침해도 안 나오고, 만료 뒤 다시 보인다', async () => {
  setHost(OLD);
  const { unmount } = start(); await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: '닫기' }));
  expect(band()).toBeNull();
  const until = JSON.parse(localStorage.getItem(OLD_DOMAIN_KEY)).until;
  expect(until - Date.now()).toBeGreaterThan(OLD_DOMAIN_HIDE_MS - 5000);
  expect(until - Date.now()).toBeLessThanOrEqual(OLD_DOMAIN_HIDE_MS);
  unmount(); start(); await act(async () => {});
  expect(band()).toBeNull(); // 새로고침 = 새로 그림
  expect(isHidden(until - 1)).toBe(true);
  expect(isHidden(until + 1)).toBe(false);
  cleanup(); localStorage.setItem(OLD_DOMAIN_KEY, JSON.stringify({ until: Date.now() - 1 }));
  start(); await act(async () => {});
  expect(band()).not.toBeNull();
});

test('저장소를 못 쓰면 숨김 없이 계속 보이고(닫기는 이번 화면만), 던지지 않는다', async () => {
  setHost(OLD);
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
  expect(isHidden()).toBe(false);
  expect(() => hideFor14Days()).not.toThrow();
  start(); await act(async () => {});
  expect(band()).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '닫기' }));
  expect(band()).toBeNull();
});

// ---------------- GA ----------------
test('GA: cta_click의 cta 값 old_domain_move·old_domain_close만 — 허용 목록 그대로', async () => {
  expect(GA_EVENTS.cta_click).toEqual(['cta', 'screen', 'destination', 'card_rank', 'matchup_pair']); // 6-169: 변수 추가(기존 cta·screen 그대로)
  setHost(OLD);
  start(); await act(async () => {});
  const link = screen.getByRole('link', { name: '새 주소로 이동' });
  link.addEventListener('click', (e) => e.preventDefault()); // jsdom이 실제로 이동하지 않게
  fireEvent.click(link);
  fireEvent.click(screen.getByRole('button', { name: '닫기' }));
  expect(ctas()).toEqual(['old_domain_move', 'old_domain_close']);
});

// ---------------- 순서 ----------------
test('가장 위: 안내 띠가 머리말(header)보다 앞, 다른 띠·배너는 그 아래 순서 그대로', async () => {
  setHost(OLD);
  const { container } = start(); await act(async () => {});
  const app = container.querySelector('.app');
  expect(app.firstElementChild.className).toBe('old-domain-band');
  expect(app.children[1].tagName).toBe('HEADER');
  const src = readFileSync('src/components/Layout.jsx', 'utf8');
  const at = (s) => src.indexOf(s);
  expect(at('<OldDomainBanner />')).toBeLessThan(at('<header className="topbar">'));
  expect(at('<header className="topbar">')).toBeLessThan(at('<AppUpdateBanner />'));
  expect(at('<AppUpdateBanner />')).toBeLessThan(at('auth.loginError &&'));
  expect(at('<WarningBanner')).toBeLessThan(at('<RestrictionBanner'));
  expect(at('<UpdateBanner />')).toBeGreaterThan(at('<footer'));
});

// ---------------- 건드리지 않은 것 ----------------
test('강제 이동 없음·옛 주소 상수 불변: version.json·sw.js·VERSION_URL·ANALYTICS_SITE_ORIGIN', () => {
  for (const f of ['src/lib/oldDomain.js', 'src/components/OldDomainBanner.jsx']) {
    const src = readFileSync(f, 'utf8');
    expect(src).not.toMatch(/location\.(replace|assign|href\s*=)|http-equiv|window\.open/);
  }
  expect(readFileSync('src/lib/appUpdate.js', 'utf8')).toContain("'https://top-lane-counter.pages.dev/version.json'");
  expect(readFileSync('src/lib/analytics.js', 'utf8')).toContain("ANALYTICS_SITE_ORIGIN = 'https://top-lane-counter.pages.dev'");
  expect(() => readFileSync('public/_redirects')).toThrow();
});
