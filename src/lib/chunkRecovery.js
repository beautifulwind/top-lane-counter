import { applyUpdate, hasWaitingWorker } from './sw';
import { isNativeApp } from './native';

// SPEC 6-162: 조각 파일(지연 로딩 화면·직접 import()) 불러오기 실패 복구를 한 곳에 모은다.
// 새 배포 뒤 오래 열어 둔 탭·PWA가 옛 이름의 조각을 요청하면 Cloudflare가 index.html(text/html)을 돌려줘 MIME 오류가 난다(6-156).
// - 기다리는 새 서비스 워커가 있으면 applyUpdate()(SKIP_WAITING → controllerchange → 새로고침)로 교체하면서 새로고침
//   → 새로고침 뒤 "새 버전이 있습니다" 알림이 남지 않는다. 없으면 일반 새로고침. 앱(Capacitor)은 워커가 없어 항상 일반 새로고침.
// - 반복 방지: 마지막 자동 복구 시각을 sessionStorage에 적고, 60초 안에 또 실패하면 자동 새로고침 없이 오류 화면(ErrorBoundary).
//   성공해도 지우지 않는다(시각이 지나야만 다시 허용). 저장소를 못 쓰면 증명할 수 없으므로 자동 새로고침하지 않는다.

export const CHUNK_RECOVERY_KEY = 'tlc:chunk-recovered-at';
export const RETRY_WINDOW_MS = 60 * 1000;
/** applyUpdate 뒤 새 워커가 넘겨받지 않으면(controllerchange 없음) 이 시간 뒤 일반 새로고침 */
export const SW_SWAP_FALLBACK_MS = 3000;

let recovering = false; // 이 화면에서 이미 새로고침을 시작했다 — 같은 실패가 여러 곳에서 와도 한 번만
let fallbackTimer = null;

/** 새로고침(기다리는 워커가 있으면 교체하면서). 자동 복구와 오류 화면의 버튼이 같이 쓴다 */
export function refreshPage() {
  if (!isNativeApp() && hasWaitingWorker()) {
    applyUpdate();
    clearTimeout(fallbackTimer);
    fallbackTimer = setTimeout(() => window.location.reload(), SW_SWAP_FALLBACK_MS);
    return;
  }
  window.location.reload();
}

/**
 * 조각 불러오기가 실패했을 때 부른다. 자동 새로고침을 시작했으면(또는 이미 시작돼 있으면) true —
 * 부른 쪽은 끝나지 않는 Promise로 "불러오는 중…"을 유지한다. false면 원래 오류를 그대로 던진다(오류 화면).
 */
export function recoverFromChunkError(now = Date.now()) {
  if (recovering) return true;
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RECOVERY_KEY));
    if (last && now - last >= 0 && now - last < RETRY_WINDOW_MS) return false;
    sessionStorage.setItem(CHUNK_RECOVERY_KEY, String(now));
  } catch {
    return false;
  }
  recovering = true;
  refreshPage();
  return true;
}

/** 불러온 값이 모듈이 아니다(vite:preloadError를 막으면 import()가 undefined로 끝난다) */
const notModule = (m) => m == null;

/** import()를 감싼다: 실패하면 recoverFromChunkError, 새로고침 중이면 끝나지 않는 Promise. lazyPage도 이것을 쓴다 */
export function safeImport(load) {
  const fail = (error) => {
    if (recoverFromChunkError()) return new Promise(() => {});
    throw error;
  };
  return load().then(
    (module) => (notModule(module) ? fail(new Error('화면 파일을 불러오지 못했습니다.')) : module),
    fail,
  );
}

/**
 * 앱 시작 때 한 번(index.jsx), 웹에서만: Vite의 vite:preloadError(조각·미리 받기 실패)를 같은 복구로.
 * 새로고침을 시작했을 때만 기본 동작(오류 던지기)을 막는다 — 60초 안이라 복구하지 않을 때는 원래 오류가 그대로 오류 화면까지 간다.
 * 앱(Capacitor)에서는 등록하지 않는다(조각이 앱 안에 있고, 플러그인 import 실패는 각 코드가 처리한다). 등록했으면 true
 */
let preloadListener = null;
export function startChunkRecovery(native = isNativeApp()) {
  if (native || preloadListener) return false;
  preloadListener = (event) => {
    if (recoverFromChunkError()) event.preventDefault();
  };
  window.addEventListener('vite:preloadError', preloadListener);
  return true;
}

/** 오류가 조각 불러오기 실패처럼 보이는가 (브라우저마다 문구가 다르다) */
export function isChunkError(error) {
  const msg = String(error?.message ?? error ?? '');
  return /dynamically imported module|Importing a module script failed|MIME type|Unable to preload|module script|화면 파일을 불러오지 못했습니다/i.test(msg);
}

/** 검사용: 이 화면의 상태(새로고침 시작함·대신 새로고침 타이머·리스너)를 되돌린다 = 화면을 닫은 것과 같게 */
export function resetChunkRecoveryForTest() {
  recovering = false;
  clearTimeout(fallbackTimer);
  fallbackTimer = null;
  if (preloadListener) window.removeEventListener('vite:preloadError', preloadListener);
  preloadListener = null;
}
