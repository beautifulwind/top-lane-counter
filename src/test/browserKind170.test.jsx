// SPEC 6-170: 앱 안 브라우저 구분 사용자 속성 browser_kind (instagram·facebook·other_inapp·none·app). 기존 in_app 이벤트 변수는 그대로, UA 원문은 보내지 않는다
import { afterEach, beforeEach, expect, test } from 'vitest';
import { GA_EVENTS, currentBrowserKind, deps, reportPageView, resetAnalyticsForTest, startAnalytics, trackEvent } from '../lib/analytics';
import { BROWSER_KINDS, browserKind, isInAppBrowser } from '../lib/inAppBrowser';

const UA = {
  instagramIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.3.23.54 (iPhone14,5; iOS 17_5; ko_KR; ko; scale=3.00; 1170x2532; 618227389)',
  instagramAndroid: 'Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.179 Mobile Safari/537.36 Instagram 330.0.0.40.92 Android (34/14; 480dpi; 1080x2115; samsung; SM-S918N; dm3q; qcom; ko_KR; 598911218)',
  facebookIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F79 [FBAN/FBIOS;FBAV/466.0.0.40.104;FBBV/612345678;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/ko_KR;FBOP/5;FBRV/0]',
  facebookAndroid: 'Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.179 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/466.0.0.52.106;]',
  kakaotalk: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.5',
  line: 'Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.179 Mobile Safari/537.36 Line/14.8.0/IAB',
  naver: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 NAVER(inapp; search; 2000; 12.6.3; 14PROMAX)',
  daum: 'Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Mobile Safari/537.36 DaumApps/8.5.1 DaumDevice/mobile',
  safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  chromeDesktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
};

test.each([
  ['instagramIos', 'instagram'], ['instagramAndroid', 'instagram'],
  ['facebookIos', 'facebook'], ['facebookAndroid', 'facebook'],
  ['kakaotalk', 'other_inapp'], ['line', 'other_inapp'], ['naver', 'other_inapp'], ['daum', 'other_inapp'],
  ['safari', 'none'], ['chromeAndroid', 'none'], ['chromeDesktop', 'none'], ['samsung', 'none'],
])('browserKind(%s) → %s', (k, want) => {
  expect(browserKind(UA[k], false)).toBe(want);
});

test('browserKind: 앱(Capacitor)은 UA와 무관하게 app, UA가 없거나 이상하면 none, 값은 다섯 가지뿐', () => {
  expect(browserKind(UA.chromeAndroid, true)).toBe('app');
  expect(browserKind(UA.instagramIos, true)).toBe('app');
  expect(browserKind('', false)).toBe('none');
  expect(browserKind(undefined, false)).toBe('none');
  expect(browserKind(null, false)).toBe('none');
  expect(browserKind(12345, false)).toBe('none');
  expect(BROWSER_KINDS).toEqual(['instagram', 'facebook', 'other_inapp', 'none', 'app']);
  for (const ua of Object.values(UA)) expect(BROWSER_KINDS).toContain(browserKind(ua, false));
});

test('기존 isInAppBrowser(로그인 안내·in_app 이벤트 변수)는 그대로', () => {
  expect(isInAppBrowser(UA.instagramIos, false)).toBe(true);
  expect(isInAppBrowser(UA.kakaotalk, false)).toBe(true);
  expect(isInAppBrowser(UA.safari, false)).toBe(false);
  expect(isInAppBrowser(UA.instagramIos, true)).toBe(false);
  expect(GA_EVENTS.login_start).toEqual(['method', 'screen', 'in_app']);
  expect(GA_EVENTS.login_wall_view).toEqual(['screen', 'in_app']);
});

// ---------------- GA 사용자 속성 ----------------
const calls = () => (window.dataLayer ?? []).map((a) => [...a]);
const prod = () => { deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com'; };
const ready = (path = '/') => { prod(); startAnalytics(); reportPageView({ pathname: path, known: true, operator: false }); };
beforeEach(() => { resetAnalyticsForTest(); window.localStorage.clear(); window.sessionStorage.clear(); });
afterEach(() => { document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove()); resetAnalyticsForTest(); });

test('GA 초기화: access_env와 같은 user_properties 한 번에 browser_kind (config보다 먼저 = 이후 모든 이벤트에 up.browser_kind)', () => {
  deps.userAgent = () => UA.instagramIos;
  ready('/');
  const c = calls();
  const up = c.filter((e) => e[0] === 'set' && e[1] === 'user_properties');
  expect(up).toEqual([['set', 'user_properties', { access_env: 'web', browser_kind: 'instagram' }]]);
  expect(c.findIndex((e) => e[0] === 'set' && e[1] === 'user_properties')).toBeLessThan(c.findIndex((e) => e[0] === 'config'));
  expect(currentBrowserKind()).toBe('instagram');
});

test('일반 브라우저는 none, 앱은 app', () => {
  deps.userAgent = () => UA.chromeAndroid;
  ready('/');
  expect(calls().find((e) => e[1] === 'user_properties')[2]).toEqual({ access_env: 'web', browser_kind: 'none' });
  resetAnalyticsForTest();
  deps.userAgent = () => UA.chromeAndroid; deps.native = () => true; deps.ios = () => false; deps.nativeVersion = async () => '1.5.0';
  ready('/');
  expect(calls().find((e) => e[1] === 'user_properties')[2]).toEqual({ access_env: 'android', browser_kind: 'app' });
});

test('UA 원문·일부는 어디에도 실리지 않고, in_app 이벤트 변수는 그대로 true/false', () => {
  deps.userAgent = () => UA.instagramAndroid;
  ready('/');
  trackEvent('login_start', { method: 'kakao', in_app: 'true' });
  trackEvent('login_wall_view', { screen: '/me', in_app: 'false' });
  trackEvent('cta_click', { cta: 'home_title', destination: '/builds' });
  reportPageView({ pathname: '/builds', known: true, operator: false });
  const all = JSON.stringify(calls());
  for (const piece of ['Mozilla', 'Instagram 330', 'SM-S918N', 'Chrome/124', 'Android 14', 'samsung', '598911218']) expect(all).not.toContain(piece);
  const ev = (n) => calls().find((e) => e[0] === 'event' && e[1] === n)[2];
  expect(ev('login_start')).toEqual({ method: 'kakao', screen: '/', in_app: 'true', access_env: 'web' });
  expect(ev('login_wall_view')).toEqual({ screen: '/me', in_app: 'false', access_env: 'web' });
  expect(ev('cta_click')).not.toHaveProperty('browser_kind'); // 이벤트 변수가 아니라 사용자 속성으로만
});

test('운영자·/admin·분석 끔이면 gtag.js를 불러오지 않아 browser_kind도 안 나간다', () => {
  deps.userAgent = () => UA.instagramIos;
  prod(); startAnalytics();
  reportPageView({ pathname: '/', known: true, operator: true });
  reportPageView({ pathname: '/admin', known: true, operator: false });
  expect(calls().some((e) => e[1] === 'user_properties')).toBe(false);
});
