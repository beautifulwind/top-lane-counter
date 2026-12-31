import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { App as CapacitorApp } from '@capacitor/app';
import { isNativeApp, isIosApp } from './native';
import { browserKind } from './inAppBrowser';
import { useAuth } from './auth';

/**
 * 이용 현황 분석 — Google Analytics 4 (gtag.js 직접 설치, 구글 태그 관리자 안 씀, SPEC 6-135).
 * 웹·홈 화면 앱(PWA)·iOS·Android 앱(Capacitor)이 같은 웹 코드를 쓰므로 측정 ID 하나로 모두 모은다.
 *
 * 보내는 것: 화면 이동(page_view)과 GA가 자동으로 모으는 클릭·스크롤·기기·브라우저·대략적 지역, 접속 환경(access_env).
 * 보내지 않는 것: 회원 id·닉네임·이메일(user_id를 쓰지 않는다), 주소의 쿼리·해시, 실제 페이지 제목(닉네임이 들어갈 수 있어 정리된 경로로 대신한다), 들어온 곳의 경로·쿼리(도메인만).
 * 모든 요청(자동 page_view·first_visit·session_start·scroll 포함)의 page_location·page_title·page_referrer는 gtag `set`으로 덮어쓴다(6-139).
 * 안 보내는 곳: 개발·테스트·localhost, /admin, 운영자 계정(운영자 모드와 무관), 이용 분석을 끈 기기. gtag.js는 로그인 확인이 끝난 뒤에만 불러온다(6-137). GA가 막혀도(광고 차단·네트워크) 아무 일도 없다.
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
  search: () => window.location.search,
  native: () => isNativeApp(),
  ios: () => isIosApp(),
  storage: () => window.localStorage,
  userAgent: () => window.navigator.userAgent,
  entryScript: () => document.querySelector('script[type="module"][src*="/assets/index-"]')?.getAttribute('src'),
  nativeVersion: async () => (await CapacitorApp.getInfo())?.version, // 이미 쓰는 @capacitor/app (nativeAuth와 같은 모듈)
};
export const resetDeps = () => Object.assign(deps, {
  prod: () => import.meta.env.PROD, host: () => window.location.hostname, origin: () => window.location.origin,
  referrer: () => document.referrer, search: () => window.location.search, native: () => isNativeApp(), ios: () => isIosApp(), storage: () => window.localStorage,
  userAgent: () => window.navigator.userAgent,
  entryScript: () => document.querySelector('script[type="module"][src*="/assets/index-"]')?.getAttribute('src'),
  nativeVersion: async () => (await CapacitorApp.getInfo())?.version, // 이미 쓰는 @capacitor/app (nativeAuth와 같은 모듈)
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
const EMAIL = /[^\s@]+(@|%40)[^\s@]+/i;
const UUID_ANYWHERE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** uuid·이메일처럼 보이는 값 (어디에 들어 있어도) */
const looksPrivate = (v) => EMAIL.test(v) || UUID_ANYWHERE.test(v);

/** 보낼 화면 경로: 쿼리·해시 없이 경로만, 회원 id 자리는 :id (/u/<무엇이든> → /u/:id, 그 밖의 uuid 모양 칸도 :id) */
export function sanitizePath(pathname) {
  const clean = String(pathname ?? '/').split(/[?#]/)[0] || '/';
  const parts = clean.split('/');
  const out = parts.map((seg, i) => {
    if (i === 2 && parts[1] === 'u' && seg) return ':id';
    if (UUID.test(seg) || looksPrivate(seg)) return ':id';
    return seg;
  });
  const path = out.join('/') || '/';
  return path.startsWith('/') ? path : `/${path}`;
}

/** 사용자 속성 browser_kind: instagram | facebook | other_inapp | none | app (6-170, 분류는 inAppBrowser.browserKind) */
export function currentBrowserKind() {
  try { return browserKind(deps.userAgent(), deps.native()); } catch { return 'none'; }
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

// ---------------- 앱·빌드 버전 app_version (SPEC 6-169) ----------------
// 웹: "web-" + 이번 배포의 시작 파일 이름에 붙은 빌드 해시(/assets/index-<해시>.js — Vite가 배포마다 정하는 기존 값, 새로 만들지 않는다).
//   sw-build-id(__BUILD_ID__)는 public/sw.js 안에만 들어가 화면 코드에서 바로 읽을 수 없어서(첫 방문엔 서비스 워커도 아직 없다) 이 값을 쓴다.
// 앱(Capacitor): "app-" + 설치된 앱 버전(@capacitor/app getInfo, 이미 쓰는 플러그인). 읽을 수 없으면(아직 못 읽음 포함) "unknown".
// 붙이는 곳은 아래 두 목록으로만 정한다 — 다른 화면·이벤트에 붙이려면 여기에 더하면 된다.
/** app_version을 page_view에 붙이는 화면(정리한 경로) */
export const APP_VERSION_SCREENS = new Set(['/']);
/** app_version을 붙이는 이벤트 */
export const APP_VERSION_EVENTS = new Set(['cta_click', 'build_submit_fail', 'api_error']); // 6-206: 저장 실패·화면 불러오기 오류가 구버전 앱 때문인지 가르려고
const VERSION_SHAPE = /^[A-Za-z0-9._-]{1,40}$/;
let appVersionValue = null;
let nativeAsked = false;
function askNativeVersion() {
  if (nativeAsked) return;
  nativeAsked = true;
  try {
    Promise.resolve(deps.nativeVersion()).then((v) => { appVersionValue = VERSION_SHAPE.test(String(v ?? '')) ? `app-${v}` : 'unknown'; }, () => { appVersionValue = 'unknown'; });
  } catch { appVersionValue = 'unknown'; }
}
/** web-<빌드 해시> | app-<앱 버전> | unknown */
export function appVersion() {
  if (appVersionValue) return appVersionValue;
  try {
    if (deps.native()) { askNativeVersion(); return 'unknown'; } // 앱 정보를 아직 못 받았다 (받으면 그 뒤부터 실린다)
    const src = deps.entryScript();
    const m = src ? /\/assets\/index-([A-Za-z0-9_-]{4,40})\.js$/.exec(new URL(src, 'https://x.invalid').pathname) : null;
    appVersionValue = m ? `web-${m[1]}` : 'unknown';
  } catch { appVersionValue = 'unknown'; }
  return appVersionValue;
}
/**
 * 이 화면의 page_view에만 붙는 값. 실측(2026-12-08, 실제 gtag.js): `set`·`config`로 깐 맞춤 변수는 어떤 이벤트에도 실리지 않고
 * 첫 page_view는 GA가 자동으로 보내므로, 앱을 처음 연 화면의 page_view에는 붙일 수 없다(두 번 보내면 조회가 두 번 잡혀 안 한다).
 * 화면 이동으로 보내는 page_view에만 직접 넣는다.
 */
const viewExtras = (path) => (APP_VERSION_SCREENS.has(path) ? { app_version: appVersion() } : {});

// ---------------- 불러오기 ----------------
let armed = false; // 시작했다(보내도 되는 환경·켜짐). 아직 gtag.js는 안 불러왔을 수 있다
let loaded = false; // gtag.js를 불러왔다 — 일반 방문자로 확인된 뒤에만
let fallbackTimer = null;
export const ANALYTICS_FALLBACK_MS = 3000; // 로그인 확인이 이만큼 걸리면 일반 방문자로 보고 불러온다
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

/**
 * 앱 시작 때 한 번: 켜져 있고 보내도 되는 환경이면 「준비」만 한다(클릭·스크롤 감시, 이벤트 모아 두기). 준비했으면 true.
 * gtag.js는 여기서 불러오지 않는다 — 운영자인지 알기 전에 GA가 자동 이벤트(first_visit·session_start·scroll …)를 보내지 않게
 * 로그인 확인이 끝난 뒤(reportPageView)에 불러온다. 확인이 3초 넘게 걸리면 일반 방문자로 보고 불러오고, 그 뒤 운영자로 판명되면 ga-disable로 끊는다.
 */
export function startAnalytics() {
  if (typeof window === 'undefined' || armed || !analyticsAllowedHere() || !isAnalyticsOn()) return false;
  armed = true;
  if (deps.native()) askNativeVersion(); // 첫 화면 전에 앱 버전을 미리 받아 둔다 (6-169)
  captureCampaign(); // 광고 주소로 들어왔으면 그 값을 먼저 붙잡아 둔다 (화면 이동·로그인 복귀 뒤에도 쓰려고)
  try {
    installListeners();
    clearTimeout(fallbackTimer);
    fallbackTimer = setTimeout(() => {
      if (loaded || !armed || blocked.admin || blocked.operator || !blocked.waiting) return;
      reportPageView({ pathname: currentPath, known: true, operator: false }); // 일반 방문자로 본다 (현재 화면 하나만 보낸다)
    }, ANALYTICS_FALLBACK_MS);
  } catch {
    /* GA 문제는 사이트에 영향을 주지 않는다 */
  }
  return true;
}

// ---------------- 광고 유입(UTM) 유지 (SPEC 6-147) ----------------
// GA는 광고 출처(utm_*)를 page_location의 쿼리에서 읽는다. 쿼리를 통째로 지우면 광고 출처가 GA에 전달되지 않으므로,
// 광고 네 값(utm_source·medium·campaign·content)만 안전한 문자열일 때 남겨 모든 화면의 page_location에 붙인다.
// 처음 들어온 광고 정보가 세션 동안 유지된다 (이동·소셜 로그인 복귀·다른 광고 주소로 덮어쓰지 않음). 다른 쿼리는 계속 지운다.
export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
export const UTM_STORAGE_KEY = 'tlc.ga.utm';
const UTM_KEEP_MS = 30 * 60 * 1000; // 같은 GA 세션 길이. 인스타 앱 안 브라우저에서 로그인이 다른 창으로 열려도 이어지게 localStorage에도 둔다
let memoryUtm = null;
const sessionStore = () => { try { return window.sessionStorage; } catch { return null; } };
function readUtm() {
  if (memoryUtm) return memoryUtm;
  try {
    const fromSession = sessionStore()?.getItem(UTM_STORAGE_KEY);
    if (fromSession) return (memoryUtm = JSON.parse(fromSession));
    const local = JSON.parse(read(UTM_STORAGE_KEY) ?? 'null');
    if (local && Date.now() - local.t < UTM_KEEP_MS) return (memoryUtm = local.v);
  } catch { /* 무시 */ }
  return null;
}
/** 지금 주소의 utm 네 값을 (처음 한 번만) 저장한다. 모양이 안전하지 않은 값은 버린다 */
export function captureCampaign() {
  try {
    if (readUtm()) return;
    const q = new URLSearchParams(deps.search());
    const v = {};
    for (const k of UTM_KEYS) { const x = q.get(k); if (x && cleanValue(x) !== undefined) v[k] = x; }
    if (!Object.keys(v).length) return;
    memoryUtm = v;
    try { sessionStore()?.setItem(UTM_STORAGE_KEY, JSON.stringify(v)); } catch { /* 무시 */ }
    write(UTM_STORAGE_KEY, JSON.stringify({ v, t: Date.now() }));
  } catch { /* 무시 */ }
}
const utmQuery = () => {
  const v = readUtm();
  return v ? `?${new URLSearchParams(UTM_KEYS.filter((k) => v[k]).map((k) => [k, v[k]])).toString()}` : '';
};

/** 이 화면의 page_view에 실을 정리된 값: 광고 네 값 말고는 쿼리·회원 번호 없는 주소, 경로를 제목으로, 출처는 주소 없이 도메인만 (6-139) */
function pageParams(path, referrer) {
  const base = deps.native() ? ANALYTICS_SITE_ORIGIN : deps.origin();
  return { page_location: `${base}${path}${utmQuery()}`, page_title: path, ...(referrer ? { page_referrer: referrer } : {}) };
}
/** 로그인 창의 도메인: 이곳에서 돌아온 것을 유입 출처로 잡으면 광고 출처를 덮어쓴다 (6-147) */
const LOGIN_REFERRERS = [/(^|\.)kakao\.com$/, /(^|\.)google\.com$/, /(^|\.)apple\.com$/, /(^|\.)supabase\.co$/];
/** 처음 들어온 곳(document.referrer)은 도메인만 남긴다 — 경로·쿼리에 무엇이 있을지 모른다. 로그인 창에서 돌아온 것이면 출처 없음 */
function entryReferrer() {
  try {
    const r = deps.referrer();
    if (!r) return undefined;
    const u = new URL(r);
    if (LOGIN_REFERRERS.some((re) => re.test(u.hostname))) return undefined;
    return `${u.origin}/`;
  } catch { return undefined; }
}

/**
 * gtag.js 불러오기 (일반 방문자로 확인된 뒤 한 번). 정리된 주소·제목·출처를 `js`보다 먼저 `set`으로 깔아 둔다 —
 * GA가 첫 로딩 때 스스로 보내는 page_view와 first_visit·session_start·scroll 같은 자동 이벤트도 실제 주소(회원 번호·쿼리) 대신 이 값을 싣는다(6-139).
 * 실측: `send_page_view:false`를 줘도 GA는 첫 page_view를 자동으로 내보낸다(우리 코드 없는 최소 페이지에서도 같다). 그래서 첫 화면의 page_view는 이 자동 한 번에 맡기고 따로 보내지 않는다.
 */
function loadGtag(path) {
  if (loaded || typeof window === 'undefined') return undefined;
  loaded = true;
  clearTimeout(fallbackTimer);
  try {
    window.dataLayer = window.dataLayer || [];
    window.gtag = gtagCall;
    apply();
    const first = pageParams(path, entryReferrer());
    window.gtag('set', first); // 반드시 js·config보다 먼저
    window.gtag('js', new Date());
    window.gtag('set', 'user_properties', { access_env: accessEnv(), browser_kind: currentBrowserKind() }); // 6-170: 앱 안 브라우저 분류 값 하나만 (UA 원문은 안 보냄)
    const config = {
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
    return first;
  } catch {
    return undefined; /* GA 문제는 사이트에 영향을 주지 않는다 */
  }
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
let currentPath = '/'; // 지금 화면(정리한 경로, 보내지 않는 때도 기억)
let lastLocation = null;

/** 한 화면을 보낸다. 멈춤 이유(운영자·/admin·로그인 확인 전)가 있으면 보내지 않고, 풀리면 지금 화면을 다시 보낸다 */
export function reportPageView({ pathname, known, operator }) {
  const path = sanitizePath(pathname);
  if (path !== currentPath) openedBuilds = new Set(); // 새 화면 진입: 빌드 열람 중복 기억을 비운다
  currentPath = path;
  if (view && view.path !== path) endView(); // 이전 화면의 떠남(멈춤 상태는 아직 이전 화면 기준)
  if (armed && (!view || view.path !== path)) beginView(path);
  blocked = { admin: path === '/admin' || path.startsWith('/admin/'), operator: !!operator, waiting: !known };
  if (typeof window === 'undefined' || !armed) return false;
  if (blocked.admin || blocked.operator || !isAnalyticsOn()) pending = [];
  let first; // 이번에 gtag.js를 처음 불러왔다면 그 첫 화면의 정리된 값
  if (!blocked.admin && !blocked.operator && !blocked.waiting && isAnalyticsOn() && !loaded) first = loadGtag(path); // 일반 방문자로 확인됨 → 이제 불러온다
  if (!loaded) { apply(); lastPath = null; return false; }
  apply();
  if (blocked.admin || blocked.operator || blocked.waiting || !isAnalyticsOn()) { lastPath = null; return false; }
  flushPending(); // 확인이 끝났다: 모아 둔 이벤트를 먼저 보낸다
  if (first) { lastPath = path; lastLocation = first.page_location; return true; } // 첫 화면의 page_view는 GA가 자동으로 한 번 보낸다(정리된 값으로)
  if (lastPath === path) return false;
  try {
    const params = pageParams(path, lastLocation ?? entryReferrer());
    window.gtag('set', params); // 이후 자동 이벤트(scroll 등)도 이 화면 값을 싣게
    window.gtag('event', 'page_view', { ...params, page_path: path, access_env: accessEnv(), ...viewExtras(path) }); // 6-169: 홈이면 app_version
    lastPath = path;
    lastLocation = params.page_location;
    return true;
  } catch {
    return false;
  }
}

// ---------------- 이벤트 (SPEC 6-136) ----------------
/**
 * 보낼 수 있는 이벤트와 변수의 허용 목록. 여기에 없는 이름·변수는 조용히 버린다.
 * 값은 짧은 문자열(100자 이하, 영문·숫자·_ . : / - ~ % 만 — 사용자가 쓴 글이 들어갈 수 없는 모양)이나 숫자.
 * uuid·이메일처럼 보이는 값은 보내지 않는다. user_id·닉네임·회원 id·검색어·댓글·글은 어느 이벤트에도 없다.
 * 이름은 GA 자동 수집(page_view·scroll·click·search·login …)과 겹치지 않게 정했다.
 */
export const GA_EVENTS = {
  champion_select: ['champion', 'click_source'],
  matchup_open: ['champion', 'counter', 'click_source'],
  build_start: ['form', 'champion', 'screen', 'auth_state'], // 6-153: auth_state = signed_out·guest·member
  build_submit: ['form', 'champion', 'screen'],
  build_submit_fail: ['form', 'reason', 'champion', 'screen', 'error_code', 'reason_detail', 'stage', 'online', 'elapsed_ms'], // 6-206: 서버·네트워크 실패만 (화면 검사 실패는 build_submit_invalid). app_version은 APP_VERSION_EVENTS가 붙인다
  build_submit_invalid: ['form', 'champion', 'screen', 'validation_field'], // 6-206: 필수 칸 부족 등 화면 검사 실패 — 서버까지 가지 않았다
  search_use: ['screen', 'query_length', 'result_count'],
  search_empty: ['screen'],
  pagination: ['screen', 'page_number'],
  follow: ['target_type', 'screen'],
  unfollow: ['target_type', 'screen'],
  login_start: ['method', 'screen', 'in_app'], // 6-153: in_app = 앱 안 브라우저(인스타 등)에서 눌렀나
  login_complete: ['method'],
  sign_up: ['method'], // 6-147: 처음 가입한 로그인에서만 (login_complete와 함께)
  logout: ['screen'],
  tab_change: ['screen', 'tab'],
  filter_change: ['screen', 'filter'],
  outbound_click: ['target', 'screen'],
  notification_open: ['kind'],
  setting_toggle: ['setting', 'setting_value'],
  policy_view: ['doc'],
  screen_leave: ['screen', 'engaged_seconds', 'max_scroll_pct', 'transport_type'],
  not_found_view: ['view_path'],
  load_error_view: ['screen'],
  chunk_poisoned: ['file', 'count', 'screen'], // 6-185: 엣지에 잘못 저장된 화면 파일(file = 파일 이름 하나, count = 그런 파일 수)
  api_error: ['screen', 'error_kind'],
  slow_load: ['screen', 'bucket'],
  login_wall_view: ['screen', 'in_app'],
  empty_result_view: ['screen', 'kind'],
  push_open: ['kind', 'channel'],
  build_vote: ['vote', 'screen'],
  build_save: ['screen'],
  build_unsave: ['screen'],
  share_click: ['kind', 'screen'],
  push_prompt: ['step', 'trigger', 'screen'], // 6-151: 웹 푸시 구독 권유 카드 (step: view·start·granted·denied·dismissed·later·error / trigger: follow·build·post·comment)
  nickname_prompt: ['step', 'trigger', 'screen'], // 6-161: 홈 닉네임 안내 카드 (step: view·start·later·done / trigger: home_card)
  cta_click: ['cta', 'screen', 'destination', 'card_rank', 'matchup_pair'], // 6-148: 안내 버튼(예: /builds의 [빌드 쓰기] → cta=builds_write). 6-169: destination(가는 경로만)·card_rank·matchup_pair(홈 top3 카드), app_version은 자동
  build_open: ['build_type', 'card_kind', 'champion', 'screen'], // 6-147: build_type = click | direct | tab, card_kind = 카드 종류
  my_champion_add: ['champion', 'screen'],
  my_champion_remove: ['champion', 'screen'],
  contact_submit: ['kind', 'screen'],
  write_login_prompt: ['form', 'screen'], // 6-153: 로그인 전에 쓰다가 [등록]을 눌러 로그인으로 보냈다 (스위치가 켜졌을 때만)
  draft_restore: ['form', 'result', 'screen'], // 6-153: 로그인 뒤 쓰던 내용 — result = restored(채움)·discarded([지우고 새로 쓰기])
  // 6-177 홈 「내 챔피언으로 탑 단골 이기기」 (챔피언 값은 영문 id)
  popular_section_view: ['screen'],
  popular_plus_click: ['enemy_champion', 'screen'],
  popular_champion_select: ['my_champion', 'enemy_champion', 'screen'],
  popular_champion_change: ['my_champion', 'screen'],
  popular_matchup_open: ['my_champion', 'enemy_champion', 'screen'],
  popular_matchup_missing: ['my_champion', 'enemy_champion', 'screen'],
  popular_write_click: ['my_champion', 'enemy_champion', 'screen'],
  // 6-203 상대법 요청: 버튼을 누름(auth_state = signed_out·guest·member) / 처리됨(result = created·joined·cancel). 챔피언 값은 영문 id
  request_click: ['my_champion', 'enemy_champion', 'screen', 'auth_state'],
  request_done: ['my_champion', 'enemy_champion', 'screen', 'result'],
};
/** champion을 따로 안 주면 지금 화면 경로(/champion/<이름>/…)에서 뽑는 이벤트 */
const CHAMPION_FROM_PATH = new Set(['build_start', 'build_submit', 'build_submit_fail', 'build_submit_invalid', 'build_open']);
const SAFE_STRING = /^[A-Za-z0-9_.:/~%-]{1,100}$/;

/** 가는 곳: 경로(pathname)만 — 쿼리·해시(토큰·인증 값)는 버리고 회원 id 자리는 :id. http(s)가 아니거나 모르면 undefined (6-169) */
export function destinationPath(raw) {
  try {
    if (typeof raw !== 'string' || !raw) return undefined;
    const u = new URL(raw, 'https://x.invalid');
    if (!/^https?:$/.test(u.protocol)) return undefined;
    return sanitizePath(u.pathname);
  } catch { return undefined; }
}
/** 상대법 쌍: 화면에 보이는 챔피언 한글 이름(못 구하면 영문 id) 두 개를 _로 (예: 올라프_가렌). 다른 모양은 버린다 (6-169) */
const PAIR_PART = "[가-힣A-Za-z0-9 .'&]{1,30}";
const MATCHUP_PAIR = new RegExp(`^${PAIR_PART}_${PAIR_PART}$`);
const cleanPair = (v) => (typeof v === 'string' && MATCHUP_PAIR.test(v) && !looksPrivate(v) ? v : undefined);

function cleanValue(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : undefined;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v !== 'string') return undefined;
  if (!SAFE_STRING.test(v) || looksPrivate(v)) return undefined;
  return v;
}

const canSend = () => typeof window !== 'undefined' && loaded && typeof window.gtag === 'function'
  && isAnalyticsOn() && !blocked.admin && !blocked.operator && !blocked.waiting;
// 로그인 확인이 끝나기 전(운영자인지 모르는 동안)에 생긴 이벤트는 잠깐 모아 두었다가, 일반 방문자로 확인되면 보내고 운영자·/admin이면 버린다
let pending = [];
const waitingOnly = () => typeof window !== 'undefined' && armed && isAnalyticsOn() && (blocked.waiting || !loaded) && !blocked.admin && !blocked.operator;
function flushPending() {
  const list = pending;
  pending = [];
  if (!canSend()) return;
  for (const [name, out] of list) { try { window.gtag('event', name, out); } catch { /* 무시 */ } }
}

/** 허용 목록·값 검사를 거쳐 이벤트 하나를 보낸다. 보냈으면 true (끔·개발·운영자·/admin·검사 탈락이면 false). 실패해도 던지지 않는다 */
export function trackEvent(name, params = {}) {
  try {
    const allowed = GA_EVENTS[name];
    if (!allowed) return false;
    const queue = !canSend() && waitingOnly();
    if (!queue && !canSend()) return false;
    const out = {};
    for (const key of allowed) {
      let raw = key === 'screen' && params.screen === undefined ? currentPath : params[key];
      if (key === 'champion' && raw === undefined && CHAMPION_FROM_PATH.has(name)) raw = /^\/champion\/([^/]+)/.exec(currentPath)?.[1]; // 6-147: 빌드 이벤트의 챔피언은 화면 경로에서
      if (raw === undefined || raw === null) continue;
      const v = key === 'screen' || key === 'view_path' ? cleanValue(typeof raw === 'string' ? sanitizePath(raw) : raw)
        : key === 'destination' ? cleanValue(destinationPath(raw))
          : key === 'matchup_pair' ? cleanPair(raw) : cleanValue(raw);
      if (v !== undefined) out[key] = v;
    }
    out.access_env = accessEnv();
    if (APP_VERSION_EVENTS.has(name)) out.app_version = appVersion(); // 6-169
    if (queue) { if (pending.length < 30) pending.push([name, out]); return false; }
    window.gtag('event', name, out);
    return true;
  } catch {
    return false;
  }
}

// ---- 빌드 열람(build_open) 중복 방지 (6-147) ----
// 같은 화면 진입 안에서 같은 빌드는 한 번만 센다. 화면 경로가 바뀌면(=새 진입) 다시 센다. 다른 빌드는 모두 센다.
// 빌드 id는 중복 판단에만 쓰고 GA로 보내지 않는다.
let openedBuilds = new Set();
let clickedNext = null; // 카드 클릭으로 센 빌드가 여는 화면(경로#id) — 도착 후 direct로 또 세지 않게
/**
 * 빌드 한 건을 열었다. type: 'click'(카드 클릭) | 'direct'(주소로 바로 진입) | 'tab'(빌드 탭 전환).
 * seen: 중복을 기억하는 곳 (기본은 지금 화면 진입). 센 것이 아니면(중복·건너뜀) false
 */
export function trackBuildOpen(buildId, type, extra = {}, seen = openedBuilds) {
  const id = String(buildId ?? '');
  if (!id || seen.has(id)) return false;
  seen.add(id);
  if (type === 'direct' && clickedNext === `${currentPath}#${id}`) { clickedNext = null; return false; } // 클릭으로 이미 셌다
  return trackEvent('build_open', { build_type: type, ...extra });
}

/** 상대법 화면 진입 때 주소에 ?build=가 있으면 direct로 한 번 (마운트 한 번만) */
export function TrackBuildDirect({ id, seen, champion }) {
  useEffect(() => { trackBuildOpen(id, 'direct', { champion }, seen); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** 누른 알림이 가는 화면으로 알림 종류를 짐작한다 (알림 내용은 보지 않는다) */
export function pushKindFromPath(path) {
  const p = sanitizePath(String(path ?? '').split('?')[0]);
  if (p === '/me/page') return 'member_page_open';
  if (p === '/me/followers') return 'new_followers';
  if (p.startsWith('/board/')) return 'notice';
  if (/^\/champion\/[^/]+\/counter\//.test(p)) return 'build';
  if (p.startsWith('/me/proposals') || p.startsWith('/me/builds')) return 'review_result';
  if (p === '/notifications') return 'list';
  return 'other';
}

/** 경로의 첫 칸만 (/abc/def → /abc). 알 수 없는 주소에 든 글이 새지 않게 모양이 안전하지 않으면 /:other */
export function firstSegment(pathname) {
  const seg = sanitizePath(pathname).split('/')[1] ?? '';
  return seg && !seg.startsWith(':') && SAFE_STRING.test(seg) && !looksPrivate(seg) ? `/${seg}` : '/:other';
}

/** 나타나면 이벤트 하나를 보내는 보이지 않는 칸 (화면 일부가 「결과 없음」일 때 등) */
export function TrackView({ name, params }) {
  useTrackOnce(name, params);
  return null;
}

/** 지금 화면(정리한 경로) */
export const currentScreen = () => currentPath;

/** 화면 일부가 나타났을 때 한 번 보내는 이벤트용 (screen·ids 없이 이름과 변수만) */
export function useTrackOnce(name, params, enabled = true) {
  const key = JSON.stringify(params ?? {});
  useEffect(() => { if (enabled) trackEvent(name, params); }, [name, key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** 검색: 입력이 잠잠해진 뒤(1초) 같은 검색어는 한 번만 「사용 여부·글자 수·결과 수」를 보낸다. 검색어 글은 보내지 않는다 */
export function useSearchTrack(screen, query, resultCount) {
  const last = useRef('');
  const q = String(query ?? '').trim();
  useEffect(() => {
    if (!q || resultCount == null || last.current === q) return undefined;
    const t = setTimeout(() => {
      last.current = q;
      trackEvent('search_use', { screen, query_length: q.length, result_count: resultCount });
      if (resultCount === 0) trackEvent('search_empty', { screen });
    }, 1000);
    return () => clearTimeout(t);
  }, [q, resultCount, screen]);
}

// 6-206: 활동 제한 문장(「…에 풀립니다. 사유: …」)은 「시각」·「서버」 같은 글이 섞일 수 있어 가장 먼저 본다
const API_KINDS = [['restricted', /활동이 제한된 상태/], ['network', /network|fetch|load failed|offline|연결|인터넷/i], ['timeout', /timeout|시간/i], ['auth', /jwt|auth|401|403|permission|policy|권한|로그인/i], ['rate_limit', /429|too many|잦/i], ['server', /5\d\d|server|서버/i]];
/** 오류 메시지를 분류 이름으로만 바꾼다 (메시지 글은 보내지 않는다) */
export function classifyError(error) {
  const text = String(error?.message ?? error ?? '');
  if (error?.code === 'TL423') return 'restricted'; // 오류 코드로도 (코드 글자를 다른 분류가 숫자로 오해하지 않게 메시지에는 섞지 않는다)
  return (API_KINDS.find(([, re]) => re.test(text)) ?? ['other'])[0];
}

const HOST_KINDS = [['google_play', /(^|\.)play\.google\.com$/], ['app_store', /(^|\.)apps\.apple\.com$/], ['instagram', /(^|\.)instagram\.com$/], ['youtube', /(^|\.)(youtube\.com|youtu\.be)$/], ['twitch', /(^|\.)twitch\.tv$/], ['chzzk', /(^|\.)chzzk\.naver\.com$/], ['soop', /(^|\.)(sooplive\.co\.kr|afreecatv\.com)$/]];
export const classifyHost = (host) => (HOST_KINDS.find(([, re]) => re.test(String(host).toLowerCase())) ?? ['other'])[0];

// ---- 화면 떠남(체류·스크롤) ----
let view = null; // { path, engagedMs, since, maxPct, sent }
let listening = false;
const nowMs = () => Date.now();
const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
function scrollPct() {
  try {
    const doc = document.documentElement;
    const total = Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0);
    const seen = (window.scrollY || window.pageYOffset || 0) + (window.innerHeight || doc.clientHeight || 0);
    if (!total || total <= (window.innerHeight || 0) + 1) return 100; // 스크롤할 것이 없으면 다 본 것
    return Math.min(100, Math.floor((seen / total) * 10) * 10);
  } catch { return 0; }
}
function onScroll() { if (view) view.maxPct = Math.max(view.maxPct, scrollPct()); }
function beginView(path) {
  view = { path, engagedMs: 0, since: visible() ? nowMs() : null, maxPct: 0, sent: false };
  onScroll();
}
/** 화면을 떠난다: 같은 화면에서 한 번만 보낸다 */
function endView() {
  const v = view;
  if (!v || v.sent) return;
  onScroll();
  if (v.since != null) { v.engagedMs += nowMs() - v.since; v.since = null; }
  v.sent = true;
  trackEvent('screen_leave', { screen: v.path, engaged_seconds: Math.min(3600, Math.round(v.engagedMs / 1000)), max_scroll_pct: v.maxPct, transport_type: 'beacon' });
}
function onVisibility() {
  if (!view) return;
  if (document.visibilityState === 'hidden') endView();
  else if (!view.sent && view.since == null) view.since = nowMs();
}

// ---- 클릭 이벤트 위임 ----
const snake = (k) => k.replace(/^ga/, '').replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '');
const CHAMP = /^\/champion\/([^/]+)\/?$/;
const MATCHUP = /^\/champion\/([^/]+)\/counter\/([^/]+)\/?$/;
function onDocClick(e) {
  try {
    const el = e.target?.closest?.('[data-ga-click], [role="tab"], a[href]');
    if (!el) return;
    // 1) 속성으로 표시한 클릭: data-ga-click="이벤트" data-ga-변수="값"
    const tagged = el.closest('[data-ga-click]');
    if (tagged) {
      const params = {};
      for (const [k, v] of Object.entries(tagged.dataset)) if (k.startsWith('ga') && k !== 'gaClick') params[snake(k)] = /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
      const name = tagged.dataset.gaClick;
      if (name === 'cta_click' && params.destination === undefined) { // 6-169: 링크면 가는 경로를 href에서 (버튼처럼 모르면 비워 둔다)
        const href = tagged.closest('a[href]')?.getAttribute('href');
        if (href) params.destination = href;
      }
      if (name === 'login_start' && params.method && isAnalyticsOn()) rememberLoginMethod(String(params.method)); // 6-147: 보낼 수 있는 상태인지와 무관하게 적어 둔다
      trackEvent(name, params);
      return;
    }
    // 2) 탭
    const tab = e.target.closest('[role="tab"]');
    if (tab) { trackEvent('tab_change', { tab: (tab.dataset.gaTab || tab.id || 'tab').replace(/-?\d+$/, '') }); return; }
    // 3) 링크: 바깥 사이트 / 챔피언·상대법 열기
    const a = e.target.closest('a[href]');
    if (!a || a.classList.contains('ext-link')) return; // ext-link는 확인 창의 [이동]에서 센다
    const url = new URL(a.href, window.location.href);
    if (!/^https?:$/.test(url.protocol)) return;
    const own = deps.native() ? new URL(ANALYTICS_SITE_ORIGIN).host : window.location.host;
    if (url.host !== window.location.host && url.host !== own) { trackEvent('outbound_click', { target: classifyHost(url.hostname) }); return; }
    const m = MATCHUP.exec(url.pathname);
    if (m) {
      trackEvent('matchup_open', { champion: m[1], counter: m[2], click_source: currentPath });
      const buildId = url.searchParams.get('build');
      if (buildId) { // 빌드 상세로 가는 링크: 클릭한 카드 종류만 (빌드 id·작성자는 안 보냄)
        const kind = a.closest('.build-card.is-influencer') ? 'influencer' : a.closest('.build-card') ? 'member' : a.closest('.counter-row') ? 'counter_list' : 'other';
        trackBuildOpen(buildId, 'click', { card_kind: kind, champion: m[1] });
        clickedNext = `${sanitizePath(url.pathname)}#${buildId}`;
      }
      return;
    }
    const c = CHAMP.exec(url.pathname);
    if (c) trackEvent('champion_select', { champion: c[1], click_source: currentPath });
  } catch { /* 분석이 화면을 막지 않는다 */ }
}

const LOGIN_FLAG = 'tlc.ga.loginMethod';
const LOGIN_FLAG_KEEP_MS = 10 * 60 * 1000;
let loginCompleteSent = false; // 이 화면 로딩에서 login_complete를 보냈다
let loginChecked = false; // 로그인 상태를 처음 확인했다
/**
 * 로그인 시작을 누른 방식을 적어 둔다 (방식 이름만). 구글·카카오에 다녀오면 화면이 새로 열리고, 인스타그램 앱 안 브라우저처럼
 * 로그인이 다른 창으로 열리면 sessionStorage가 비므로 localStorage(10분)에도 둔다 (6-147).
 */
function rememberLoginMethod(method) {
  try { window.sessionStorage.setItem(LOGIN_FLAG, method); } catch { /* 무시 */ }
  write(LOGIN_FLAG, JSON.stringify({ method, t: Date.now() }));
}
function takeLoginMethod() {
  let method = null;
  try { method = window.sessionStorage.getItem(LOGIN_FLAG); window.sessionStorage.removeItem(LOGIN_FLAG); } catch { /* 무시 */ }
  const raw = read(LOGIN_FLAG);
  write(LOGIN_FLAG, null);
  if (!method && raw) { try { const o = JSON.parse(raw); if (Date.now() - o.t < LOGIN_FLAG_KEEP_MS) method = o.method; } catch { /* 무시 */ } }
  return method;
}
const SOCIAL = new Set(['google', 'kakao', 'apple']);
const SIGN_UP_WINDOW_MS = 2 * 60 * 1000; // 계정이 이만큼 안에 만들어졌으면 처음 가입
let slowSent = false;
function watchSlowLoad() {
  try {
    if (typeof PerformanceObserver === 'undefined' || slowSent) return;
    let lcp = 0;
    const startScreen = sanitizePath(typeof window === 'undefined' ? '/' : window.location.pathname); // 첫 로딩의 화면
    const po = new PerformanceObserver((list) => { const last = list.getEntries().pop(); if (last) lcp = last.startTime; });
    po.observe({ type: 'largest-contentful-paint', buffered: true });
    const report = () => {
      if (slowSent) return;
      slowSent = true;
      po.disconnect();
      // 6-148: screen은 보고 시점이 아니라 로딩이 시작된 화면
      if (lcp >= 2500) trackEvent('slow_load', { screen: startScreen, bucket: lcp >= 6000 ? 'over_6s' : lcp >= 4000 ? '4_to_6s' : '2_5_to_4s' });
    };
    setTimeout(report, 10000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') report(); }, { once: true });
  } catch { /* 무시 */ }
}

function installListeners() {
  if (listening || typeof document === 'undefined') return;
  listening = true;
  document.addEventListener('click', onDocClick, true);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', endView);
  window.addEventListener('scroll', onScroll, { passive: true });
  watchSlowLoad();
}

/** 라우터 안에서 화면이 바뀔 때마다 알린다 (AppRoutes에 한 번) */
export function Analytics() {
  const { pathname } = useLocation();
  const auth = useAuth();
  const on = useAnalyticsOn();
  const known = auth.status === 'signedOut' || (auth.status === 'signedIn' && (auth.profile !== undefined || !!auth.profileError));
  const operator = !!auth.isOperatorAccount; // 운영자 계정이면 운영자 모드가 꺼져 있어도 보내지 않는다 (6-137)
  useEffect(() => {
    reportPageView({ pathname, known, operator });
  }, [pathname, known, operator, on]);
  // 로그인이 끝나 돌아오면 한 번 (방식만, 회원 정보 없음) + 처음 가입이면 sign_up도 (6-147)
  // 알리는 길 둘: ① 로그인 시작 때 적어 둔 방식(다른 창으로 돌아와도 localStorage) ② 구글·카카오·Apple에서 막 돌아옴(auth.cameBack) — 이때 방식은 세션의 로그인 제공자 이름
  useEffect(() => {
    if (auth.status !== 'signedIn' || !known || loginCompleteSent) return;
    try {
      let method = takeLoginMethod();
      const firstCheck = !loginChecked; // 막 돌아온 첫 확인에서만 (이후 화면 이동에서 다시 세지 않게)
      loginChecked = true;
      if (!method && firstCheck && auth.cameBack && !pathname.startsWith('/me')) { // /me…는 계정 연결·업그레이드 복귀라 로그인이 아니다
        const provider = auth.user?.app_metadata?.provider;
        method = SOCIAL.has(provider) ? provider : null;
      }
      if (!method) return;
      loginCompleteSent = true;
      trackEvent('login_complete', { method });
      const created = Date.parse(auth.user?.created_at ?? '');
      if (method !== 'guest' && Number.isFinite(created) && Date.now() - created < SIGN_UP_WINDOW_MS) trackEvent('sign_up', { method });
    } catch { /* 무시 */ }
  }, [auth.status, auth.cameBack, auth.user, known, on, pathname]);
  return null;
}

/** 검사용: 모듈 안 기억을 처음 상태로 */
export function resetAnalyticsForTest() {
  loaded = false;
  armed = false;
  clearTimeout(fallbackTimer);
  fallbackTimer = null;
  blocked = { admin: false, operator: false, waiting: true };
  lastPath = null;
  lastLocation = null;
  memoryOff = false;
  view = null;
  pending = [];
  openedBuilds = new Set();
  clickedNext = null;
  loginCompleteSent = false;
  loginChecked = false;
  currentPath = '/';
  slowSent = false;
  memoryUtm = null;
  appVersionValue = null;
  nativeAsked = false;
  if (typeof document !== 'undefined') { document.removeEventListener('click', onDocClick, true); document.removeEventListener('visibilitychange', onVisibility); }
  if (typeof window !== 'undefined') { window.removeEventListener('pagehide', endView); window.removeEventListener('scroll', onScroll); }
  listening = false;
  if (typeof window !== 'undefined') { delete window[DISABLE_KEY]; delete window.gtag; delete window.dataLayer; }
  resetDeps();
}
