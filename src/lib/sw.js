import { useSyncExternalStore } from 'react';
import { announceNotificationsChanged } from '../api/notifications';
import { pushKindFromPath, trackEvent } from './analytics';

// 서비스 워커 등록과 새 버전 알림 (SPEC 2장 PWA). 개발 서버에서는 등록하지 않는다 (프로덕션 빌드에서만).
// 새 버전이 설치되어 기다리는 중이면 화면에 "새 버전이 있습니다. [새로고침]" → applyUpdate()

const CHECK_EVERY = 60 * 60 * 1000; // 1시간마다 새 버전 확인 (앱을 다시 열 때도 확인)
let registration = null;
let waiting = false;
let applying = false; // [새로고침]을 눌렀을 때만 true — 처음 설치·자동 교체로는 새로고침하지 않는다
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

function watch(reg) {
  const check = () => {
    // 이미 이 화면을 조종하는 워커가 있을 때만 "새 버전" (맨 처음 설치는 알리지 않는다)
    if (reg.waiting && navigator.serviceWorker.controller) { waiting = true; emit(); }
  };
  check();
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    worker?.addEventListener('statechange', () => { if (worker.state === 'installed') check(); });
  });
}

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      registration = reg;
      watch(reg);
      const update = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') update(); });
      setInterval(update, CHECK_EVERY);
    }).catch(() => { /* 등록하지 못해도 사이트는 그대로 */ });
  });
  // 웹 푸시 (037): 서비스 워커가 보내는 신호 — 알림이 왔다(빨간 점 다시 세기) / 알림을 눌렀다(그 주소로 이동)
  navigator.serviceWorker.addEventListener('message', (e) => handleWorkerMessage(e.data));
  // 새 워커가 일을 넘겨받으면(= [새로고침]을 눌러 교체됨) 새 화면으로
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!applying) return;
    window.location.reload();
  });
}

const OPEN_PATH = 'tlc:open-path';

// ---------------- 웹 푸시 유입 (6-149) ----------------
// 서비스 워커가 알림으로 새 창을 열 때 주소에 tlc_push=web을 붙인다. 시작할 때 읽고 바로 지운 뒤 push_open을 한 번 보낸다.
// utm_* 와는 다른 이름이라 광고 유입 정보(analytics.js의 첫 광고 정보)를 덮어쓰지 않는다. page_location에는 원래 utm만 남는다.
export const PUSH_MARK_KEY = 'tlc_push';

/** 주소 문자열(경로+쿼리+해시)에서 표시만 뺀다. 다른 쿼리·해시는 그대로 */
export function stripPushMark(path) {
  const s = String(path ?? '');
  const hashAt = s.indexOf('#');
  const head = hashAt >= 0 ? s.slice(0, hashAt) : s;
  const hash = hashAt >= 0 ? s.slice(hashAt) : '';
  const qAt = head.indexOf('?');
  if (qAt < 0) return s;
  const q = new URLSearchParams(head.slice(qAt + 1));
  if (!q.has(PUSH_MARK_KEY)) return s;
  q.delete(PUSH_MARK_KEY);
  const rest = q.toString();
  return `${head.slice(0, qAt)}${rest ? `?${rest}` : ''}${hash}`;
}

/**
 * 앱 시작 때 한 번(index.jsx, startAnalytics 다음·화면 그리기 전): 주소에 표시가 있으면 지우고(history.replaceState) push_open을 보낸다.
 * 지운 뒤라 새로고침·뒤로 가기로는 다시 보내지 않는다. 보냈으면(=표시가 있었으면) true
 */
export function consumePushMark() {
  try {
    const { pathname, search, hash } = window.location;
    if (!new URLSearchParams(search).has(PUSH_MARK_KEY)) return false;
    const clean = stripPushMark(`${pathname}${search}${hash}`);
    window.history.replaceState(window.history.state, '', clean);
    trackEvent('push_open', { kind: pushKindFromPath(pathname), channel: 'web_push' }); // 종류·경로 짐작만, 회원 정보 없음
    return true;
  } catch {
    return false;
  }
}

/** 서비스 워커 메시지 처리 (테스트에서도 부른다) */
export function handleWorkerMessage(data) {
  if (data?.type === 'PUSH_RECEIVED') announceNotificationsChanged();
  if (data?.type === 'OPEN_PATH' && typeof data.path === 'string' && data.path.startsWith('/') && !data.path.startsWith('//')) {
    window.dispatchEvent(new CustomEvent(OPEN_PATH, { detail: data.path }));
  }
}

/** 알림을 눌러 이 화면으로 돌아왔을 때 cb(사이트 안 주소). 해제 함수를 돌려준다 (Layout이 react-router로 이동) */
export function onOpenPath(cb) {
  const h = (e) => cb(e.detail);
  window.addEventListener(OPEN_PATH, h);
  return () => window.removeEventListener(OPEN_PATH, h);
}

/** [새로고침]: 기다리는 새 버전으로 바꾸고 다시 불러온다 */
export function applyUpdate() {
  applying = true;
  // 6-162: 조각 복구 표시(chunkRecovery의 시각)는 여기서 지우지 않는다 — 복구가 이 함수를 부르므로 지우면 60초 반복 방지가 깨진다
  const worker = registration?.waiting;
  if (worker) worker.postMessage({ type: 'SKIP_WAITING' });
  else window.location.reload();
}

/** 6-185: 서비스 워커 새 버전이 있는지 지금 확인한다(오류 화면 [새로고침]). 등록 전·앱에서는 아무것도 하지 않는다. 등록 해제는 하지 않는다 */
export function checkForUpdate() {
  return registration ? registration.update().then(() => {}) : Promise.resolve();
}

/** 6-162: 기다리는 새 워커가 있는가 (조각 복구·오류 화면 버튼이 교체 새로고침을 고를 때). 등록 전·앱에서는 false */
export const hasWaitingWorker = () => Boolean(registration?.waiting);

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
export const useUpdateAvailable = () => useSyncExternalStore(subscribe, () => waiting, () => false);
