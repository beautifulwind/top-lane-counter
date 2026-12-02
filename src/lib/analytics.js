import { useEffect, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { isNativeApp, isIosApp } from './native';
import { useAuth } from './auth';

/**
 * 이용 현황 분석 — Google Analytics 4 (gtag.js 직접 설치, 구글 태그 관리자 안 씀, SPEC 6-135).
 * 웹·홈 화면 앱(PWA)·iOS·Android 앱(Capacitor)이 같은 웹 코드를 쓰므로 측정 ID 하나로 모두 모은다.
 *
 * 보내는 것: 화면 이동(page_view)과 GA가 자동으로 모으는 클릭·스크롤·기기·브라우저·대략적 지역, 접속 환경(access_env).
 * 보내지 않는 것: 회원 id·닉네임·이메일(user_id를 쓰지 않는다), 주소의 쿼리·해시, 페이지 제목(닉네임이 들어갈 수 있어 주소로 대신한다).
 * 안 보내는 곳: 개발·테스트·localhost, /admin, 운영자 모드가 켜진 운영자, 이용 분석을 끈 기기. GA가 막혀도(광고 차단·네트워크) 아무 일도 없다.
 */
export const GA_MEASUREMENT_ID = 'G-F077QTGEJS';
/** 이용 분석 선택 값 (이 기기에만 저장, 서버 저장 없음). 'off'면 끔, 없으면 켜짐(기본) */
export const ANALYTICS_STORAGE_KEY = 'tlc.analytics';
/** 앱(쿠키가 믿을 수 없는 WebView)에서만 쓰는 무작위 기기 번호 — 회원 정보와 무관 */
export const ANALYTICS_CLIENT_KEY = 'tlc.analyticsClientId';
/** 앱 화면의 주소는 capacitor://localhost 처럼 웹 주소가 아니어서, 앱에서는 이 주소를 기준으로 보낸다 */
export const ANALYTICS_SITE_ORIGIN = 'https://top-lane-counter.pages.dev';

const DISABLE_KEY = `ga-disable-${GA_MEASUREMENT_ID}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 검사에서 바꿔 끼우는 바깥 값들 */
export const deps = {
  prod: () => import.meta.env.PROD,
  host: () => window.location.hostname,
  origin: () => window.location.origin,
  referrer: () => document.referrer,
  native: () => isNativeApp(),
  ios: () => isIosApp(),
  storage: () => window.localStorage,
};
export const resetDeps = () => Object.assign(deps, {
  prod: () => import.meta.env.PROD, host: () => window.location.hostname, origin: () => window.location.origin,
  referrer: () => document.referrer, native: () => isNativeApp(), ios: () => isIosApp(), storage: () => window.localStorage,
});

const read = (key) => { try { return deps.storage().getItem(key); } catch { return null; } };
const write = (key, value) => { try { if (value === null) deps.storage().removeItem(key); else deps.storage().setItem(key, value); } catch { /* 저장소가 막혀도 동작 */ } };

// ---------------- 선택 값 ----------------
let memoryOff = false; // 저장소가 막혀 있어도 이번 실행 동안은 지킨다
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());
export const isAnalyticsOn = () => !(memoryOff || read(ANALYTICS_STORAGE_KEY) === 'off');
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const useAnalyticsOn = () => useSyncExternalStore(subscribe, isAnalyticsOn, () => true);

// ---------------- 주소·환경 ----------------
/** 보낼 화면 경로: 쿼리·해시 없이 경로만, 회원 id 자리는 :id (/u/<무엇이든> → /u/:id, 그 밖의 uuid 모양 칸도 :id) */
export function sanitizePath(pathname) {
  const clean = String(pathname ?? '/').split(/[?#]/)[0] || '/';
  const parts = clean.split('/');
  const out = parts.map((seg, i) => (i === 2 && parts[1] === 'u' && seg ? ':id' : UUID.test(seg) ? ':id' : seg));
  const path = out.join('/') || '/';
  return path.startsWith('/') ? path : `/${path}`;
}

/** web | pwa | ios | android */
export function accessEnv() {
  try {
    if (deps.native()) return deps.ios() ? 'ios' : 'android';
    if ((typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true) return 'pwa';
  } catch { /* 모르면 web */ }
  return 'web';
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1', '0.0.0.0']);
/** 이 환경에서 보내도 되나 (운영 빌드이고 개발 주소가 아닐 때 — 앱은 주소가 localhost라 예외) */
export function analyticsAllowedHere() {
  if (!deps.prod()) return false;
  if (deps.native()) return true;
  const host = String(deps.host() ?? '').toLowerCase();
  return !LOCAL_HOSTS.has(host) && !host.endsWith('.localhost') && !host.endsWith('.app.github.dev');
}

// ---------------- 불러오기 ----------------
let loaded = false;
let blocked = { admin: false, operator: false, waiting: true }; // 이유별 멈춤 (하나라도 true면 안 보냄)
const nativeClientId = () => {
  let id = read(ANALYTICS_CLIENT_KEY);
  if (!id) {
    const rand = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}.${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`);
    id = rand();
    write(ANALYTICS_CLIENT_KEY, id);
  }
  return id;
};

function apply() {
  if (typeof window === 'undefined') return;
  window[DISABLE_KEY] = !isAnalyticsOn() || blocked.admin || blocked.operator || blocked.waiting;
}

function gtagCall() { window.dataLayer.push(arguments); } // eslint-disable-line prefer-rest-params

/** 앱 시작 때 한 번: 켜져 있고 보내도 되는 환경이면 gtag.js를 불러온다 (아니면 아무것도 안 함). 불러왔으면 true */
export function startAnalytics() {
  if (typeof window === 'undefined' || loaded || !analyticsAllowedHere() || !isAnalyticsOn()) return false;
  loaded = true;
  try {
    window.dataLayer = window.dataLayer || [];
    window.gtag = gtagCall;
    apply(); // 로그인 상태(운영자인지)를 알기 전에는 아무것도 안 나가게 먼저 멈춰 둔다
    window.gtag('js', new Date());
    window.gtag('set', 'user_properties', { access_env: accessEnv() });
    const config = {
      send_page_view: false, // 화면 이동마다 직접 보낸다 (자동 page_view와 겹치지 않게)
      allow_google_signals: false, // 구글 신호·광고 개인 최적화 끔 (광고 기능은 쓰지 않는다)
      allow_ad_personalization_signals: false,
    };
    if (deps.native()) { config.client_storage = 'none'; config.client_id = nativeClientId(); } // 앱: 쿠키 대신 기기에 둔 무작위 번호
    window.gtag('config', GA_MEASUREMENT_ID, config);
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`;
    script.onerror = () => {}; // 광고 차단·네트워크 실패는 조용히 — 보내지 못할 뿐 화면은 그대로
    document.head.appendChild(script);
  } catch {
    /* GA 문제는 사이트에 영향을 주지 않는다 */
  }
  return true;
}

function clearAnalyticsCookies() {
  try {
    const names = ['_ga', `_ga_${GA_MEASUREMENT_ID.replace(/^G-/, '')}`, '_gid', '_gat'];
    const host = window.location.hostname.split('.');
    const domains = ['', window.location.hostname, ...(host.length > 2 ? [`.${host.slice(-2).join('.')}`] : [`.${window.location.hostname}`])];
    for (const n of names) for (const d of domains) document.cookie = `${n}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d ? `; domain=${d}` : ''}`;
  } catch { /* 무시 */ }
}

/** 이용 현황 분석 켜기·끄기. 끄면 바로 멈추고 이 기기의 분석 쿠키·번호를 지우며, 다음 실행부터는 gtag.js를 불러오지 않는다 */
export function setAnalyticsOn(on) {
  memoryOff = !on;
  write(ANALYTICS_STORAGE_KEY, on ? null : 'off');
  if (!on) { clearAnalyticsCookies(); write(ANALYTICS_CLIENT_KEY, null); }
  apply();
  if (on) startAnalytics(); // 다시 켜면 이번 실행부터 (아직 안 불러왔으면 지금 불러온다)
  apply();
  emit();
}

// ---------------- 화면 이동 ----------------
let lastPath = null; // 마지막으로 보낸 경로
let lastLocation = null;

/** 한 화면을 보낸다. 멈춤 이유(운영자·/admin·로그인 확인 전)가 있으면 보내지 않고, 풀리면 지금 화면을 다시 보낸다 */
export function reportPageView({ pathname, known, operator }) {
  const path = sanitizePath(pathname);
  blocked = { admin: path === '/admin' || path.startsWith('/admin/'), operator: !!operator, waiting: !known };
  if (typeof window === 'undefined' || !window.gtag || !loaded) { if (blocked.admin || blocked.operator || blocked.waiting) lastPath = null; return false; }
  apply();
  if (blocked.admin || blocked.operator || blocked.waiting || !isAnalyticsOn()) { lastPath = null; return false; }
  if (lastPath === path) return false;
  try {
    const base = deps.native() ? ANALYTICS_SITE_ORIGIN : deps.origin();
    const location = `${base}${path}`;
    let referrer = lastLocation;
    if (!referrer) { try { const r = deps.referrer(); referrer = r ? `${new URL(r).origin}/` : undefined; } catch { referrer = undefined; } }
    window.gtag('event', 'page_view', {
      page_location: location, page_path: path, page_title: path, // 제목에는 닉네임이 들어갈 수 있어 주소로 대신한다
      ...(referrer ? { page_referrer: referrer } : {}),
      access_env: accessEnv(),
    });
    lastPath = path;
    lastLocation = location;
    return true;
  } catch {
    return false;
  }
}

/** 라우터 안에서 화면이 바뀔 때마다 알린다 (AppRoutes에 한 번) */
export function Analytics() {
  const { pathname } = useLocation();
  const auth = useAuth();
  const on = useAnalyticsOn();
  const known = auth.status === 'signedOut' || (auth.status === 'signedIn' && (auth.profile !== undefined || !!auth.profileError));
  const operator = !!auth.isOperator;
  useEffect(() => {
    reportPageView({ pathname, known, operator });
  }, [pathname, known, operator, on]);
  return null;
}

/** 검사용: 모듈 안 기억을 처음 상태로 */
export function resetAnalyticsForTest() {
  loaded = false;
  blocked = { admin: false, operator: false, waiting: true };
  lastPath = null;
  lastLocation = null;
  memoryOff = false;
  if (typeof window !== 'undefined') { delete window[DISABLE_KEY]; delete window.gtag; delete window.dataLayer; }
  resetDeps();
}
