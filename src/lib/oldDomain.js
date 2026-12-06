import { isNativeApp } from './native';
import { SITE_ORIGIN } from './seo';

// 옛 주소 이전 안내 (SPEC 6-163, 6-156 후보 C 중 안내 띠만). 강제 이동은 없다 — 사용자가 [새 주소로 이동]을 눌러야 간다.
// 옛 주소와 새 주소는 서로 다른 출처라 로그인·서비스 워커·푸시 구독이 따로다. 그래서 이동하면 로그인을 다시 해야 한다.

export const OLD_HOST = 'top-lane-counter.pages.dev';
export const NEW_ORIGIN = SITE_ORIGIN; // 대표 도메인은 seo.js 한 곳에서만 정한다 (seo142.test.jsx)
export const NEW_HOST = new URL(SITE_ORIGIN).host;
export const OLD_DOMAIN_KEY = 'tlc.oldDomainBanner';
export const OLD_DOMAIN_HIDE_MS = 14 * 24 * 60 * 60 * 1000; // 닫으면 14일 숨김

/** 정확히 옛 주소일 때만 true (새 주소·localhost·앱·미리보기 하위 주소 abc.top-lane-counter.pages.dev는 false) */
export function isOldDomain(hostname = window.location.hostname, native = isNativeApp()) {
  return !native && String(hostname).toLowerCase() === OLD_HOST;
}

// 로그인 돌아오기(콜백) 값은 새 주소로 가져가지 않는다 — 옛 주소에서 받은 코드·토큰이 다른 출처로 새면 안 된다
const AUTH_PARAMS = new Set(['code', 'access_token', 'refresh_token', 'state', 'error', 'error_description', 'error_code', 'provider_token', 'provider_refresh_token', 'token_type', 'expires_in', 'expires_at', 'token_hash', 'type']);

/** 새 주소의 같은 화면: 대표 주소 + pathname + search (인증 값은 빼고 utm 등은 유지, hash는 항상 버림) */
export function newDomainUrl(pathname = window.location.pathname, search = window.location.search) {
  const q = new URLSearchParams(search);
  for (const k of [...q.keys()]) if (AUTH_PARAMS.has(k.toLowerCase())) q.delete(k);
  const rest = q.toString();
  return `${NEW_ORIGIN}${pathname}${rest ? `?${rest}` : ''}`;
}

const storage = () => { try { return window.localStorage; } catch { return null; } };

/** 닫은 뒤 14일 안인가 (저장소를 못 쓰면 숨기지 않고 계속 보인다) */
export function isHidden(now = Date.now()) {
  try {
    const raw = storage()?.getItem(OLD_DOMAIN_KEY);
    return raw ? Number(JSON.parse(raw).until) > now : false;
  } catch { return false; }
}
export function hideFor14Days(now = Date.now()) {
  try { storage()?.setItem(OLD_DOMAIN_KEY, JSON.stringify({ until: now + OLD_DOMAIN_HIDE_MS })); } catch { /* 저장 불가 — 이번 화면에서만 닫힘 */ }
}
