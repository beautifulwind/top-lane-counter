import { useSyncExternalStore } from 'react';

/**
 * 운영자 모드의 「닉네임 누르면 이동」 선택 (SPEC 6-132). 'admin' = 회원 관리 화면(기본값), 'public' = 공개 페이지.
 * 이 기기(브라우저·앱)에만 저장하고 서버에는 보내지 않는다. 저장소를 못 쓰면(막힘) 이번 실행 동안만 기억한다.
 * 「공개 페이지」여도 그 회원의 페이지가 열려 있지 않으면 회원 관리 화면으로 간다(UserName).
 */
export const OPERATOR_NAV_KEY = 'tlc.operatorNickTarget';
export const OPERATOR_NAV = { admin: '회원 관리 화면', public: '공개 페이지' };

let memory = 'admin';
const listeners = new Set();
const valid = (v) => (v === 'public' ? 'public' : 'admin');

export function getOperatorNav() {
  try {
    const raw = window.localStorage.getItem(OPERATOR_NAV_KEY);
    if (raw !== null) return valid(raw);
  } catch { /* 저장소를 못 씀 — 이번 실행 동안만 */ }
  return memory;
}

export function setOperatorNav(value) {
  memory = valid(value);
  try { window.localStorage.setItem(OPERATOR_NAV_KEY, memory); } catch { /* 무시 */ }
  listeners.forEach((fn) => fn());
}

const subscribe = (fn) => {
  listeners.add(fn);
  window.addEventListener('storage', fn); // 다른 탭에서 바꾸면 따라간다
  return () => { listeners.delete(fn); window.removeEventListener('storage', fn); };
};

export const useOperatorNav = () => useSyncExternalStore(subscribe, getOperatorNav, () => 'admin');
