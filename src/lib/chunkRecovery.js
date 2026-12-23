import { applyUpdate, checkForUpdate, hasWaitingWorker } from './sw';
import { isNativeApp } from './native';
import { trackEvent } from './analytics';

// SPEC 6-162: 조각 파일(지연 로딩 화면·직접 import()) 불러오기 실패 복구를 한 곳에 모은다.
// 새 배포 뒤 오래 열어 둔 탭·PWA가 옛 이름의 조각을 요청하면 Cloudflare가 index.html(text/html)을 돌려줘 MIME 오류가 난다(6-156).
// - 기다리는 새 서비스 워커가 있으면 applyUpdate()(SKIP_WAITING → controllerchange → 새로고침)로 교체하면서 새로고침
//   → 새로고침 뒤 "새 버전이 있습니다" 알림이 남지 않는다. 없으면 일반 새로고침. 앱(Capacitor)은 워커가 없어 항상 일반 새로고침.
// - 반복 방지: 마지막 자동 복구 시각을 sessionStorage에 적고, 60초 안에 또 실패하면 자동 새로고침 없이 오류 화면(ErrorBoundary).
//   성공해도 지우지 않는다(시각이 지나야만 다시 허용). 저장소를 못 쓰면 증명할 수 없으므로 자동 새로고침하지 않는다.
// SPEC 6-185 (웹만): 배포 순간 엣지·브라우저에 index.html이 화면 파일 이름으로 1년(immutable) 저장되면 새로고침만으로는 낫지 않는다.
// - 새로고침 전에 실패한 파일들을 fetch(u, {cache:'reload'})로 다시 받아 브라우저에 저장된 잘못된 응답을 덮어쓴다.
// - 그래도 HTML이면 쿼리를 붙여(엣지 저장과 다른 주소) 한 번 더 받는다: 이번엔 파일이 오면 = 엣지에 잘못 저장됨(오염).
//   새로고침해도 같은 응답이므로 자동 새로고침하지 않고 「잠시 뒤 다시 시도」 안내 + GA chunk_poisoned(파일 이름).
//   둘 다 HTML이면 = 정말 없는 옛 파일(오래 열어 둔 탭) → 지금처럼 새로고침.
// - 앱(Capacitor)은 화면 파일이 앱 안에 있어 이 단계를 모두 건너뛴다(지금과 같음).

export const CHUNK_RECOVERY_KEY = 'tlc:chunk-recovered-at';
export const RETRY_WINDOW_MS = 60 * 1000;
/** applyUpdate 뒤 새 워커가 넘겨받지 않으면(controllerchange 없음) 이 시간 뒤 일반 새로고침 */
export const SW_SWAP_FALLBACK_MS = 3000;
/** 다시 받기가 이 시간 안에 끝나지 않으면 기다리지 않고 새로고침 (연결이 느려도 "불러오는 중…"에 멈추지 않게) */
export const REPAIR_TIMEOUT_MS = 5000;
/** 한 번에 다시 받는 파일 수 상한 */
export const REPAIR_MAX_FILES = 80;
/** 엣지 저장을 피해 원본을 받을 때 붙이는 쿼리 이름 (public/sw.js와 같다) */
export const BYPASS_PARAM = 'tlc_r';

let recovering = false; // 이 화면에서 이미 새로고침을 시작했다 — 같은 실패가 여러 곳에서 와도 한 번만
let fallbackTimer = null;
let recovery = null; // 자동 복구 진행: 새로고침을 시작하면 끝나지 않고, 엣지 오염이면 PoisonedChunkError로 실패한다
let recoverySettled = Promise.resolve(); // 검사용: 새로고침 시작(또는 오염 판정)까지
let generation = 0; // 검사용 화면 닫기(resetChunkRecoveryForTest)마다 바뀐다 — 닫힌 화면의 늦은 복구는 새로고침하지 않는다

const NEVER = () => new Promise(() => {});

/** 엣지에 잘못된 응답이 저장돼 새로고침으로는 고칠 수 없는 상태 (오류 화면이 「잠시 뒤 다시 시도」를 보인다) */
export class PoisonedChunkError extends Error {
  constructor(files) {
    super('화면 파일을 받지 못했습니다(서버 저장 오류).');
    this.name = 'PoisonedChunkError';
    this.files = files;
  }
}
export const isPoisonedError = (error) => error?.name === 'PoisonedChunkError';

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

// ---------------- 6-185: 다시 받기 ----------------

const ASSET_URL = /(?:https?:\/\/[^\s'"()]+)?\/assets\/[A-Za-z0-9_.~-]+\.(?:js|css)/g;

/** 이 사이트의 /assets/ 주소만, 쿼리·해시 없이 (다른 출처·이상한 값은 버린다) */
function sameOriginAsset(raw) {
  try {
    const u = new URL(raw, window.location.origin);
    if (u.origin !== window.location.origin || !u.pathname.startsWith('/assets/')) return null;
    return `${u.origin}${u.pathname}`;
  } catch {
    return null;
  }
}

/** 다시 받을 파일: 오류 문구 속 주소 + 이 화면이 받은 /assets/ 파일(기록) + modulepreload. 중복 없이 상한까지 */
export function repairCandidates(errors = []) {
  const found = [];
  for (const e of errors) {
    const msg = String(e?.message ?? e ?? '');
    found.push(...(msg.match(ASSET_URL) ?? []));
    if (Array.isArray(e?.files)) found.push(...e.files.map((f) => `/assets/${f}`)); // PoisonedChunkError가 판정한 파일
  }
  try {
    for (const entry of performance.getEntriesByType('resource')) found.push(entry.name);
  } catch { /* 기록이 없는 환경 */ }
  try {
    document.querySelectorAll('link[rel="modulepreload"][href], link[rel="stylesheet"][href], script[type="module"][src]')
      .forEach((el) => found.push(el.getAttribute('href') ?? el.getAttribute('src')));
  } catch { /* 문서가 없는 환경 */ }
  const out = [];
  for (const raw of found) {
    const u = sameOriginAsset(raw);
    if (u && /\.(js|css)$/.test(u) && !out.includes(u)) out.push(u);
    if (out.length >= REPAIR_MAX_FILES) break;
  }
  return out;
}

const isHtml = (res) => (res.headers.get('content-type') ?? '').includes('text/html');
const fileName = (u) => u.slice(u.lastIndexOf('/') + 1);

/** 한 파일 판정: 'ok'(다시 받아 고침/원래 정상) · 'missing'(원본에도 없음 = 옛 파일) · 'poisoned'(엣지에만 잘못 저장) */
async function repairOne(u) {
  const res = await fetch(u, { cache: 'reload', credentials: 'same-origin' });
  if (res.ok && !isHtml(res)) return 'ok';
  const probe = await fetch(`${u}?${BYPASS_PARAM}=${Date.now().toString(36)}`, { cache: 'no-store', credentials: 'same-origin' });
  return probe.ok && !isHtml(probe) ? 'poisoned' : 'missing';
}

/** 파일들을 다시 받는다. 엣지 오염으로 보이는 파일 이름 목록을 돌려준다 (받기 자체가 실패한 파일은 판정하지 않는다) */
export async function repairAssets(urls) {
  const results = await Promise.all(urls.map((u) => repairOne(u).catch(() => 'unknown')));
  return urls.filter((_, i) => results[i] === 'poisoned').map(fileName);
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((resolve) => { setTimeout(() => resolve(null), ms); })]);

/** 자동 복구 본체(웹): 다시 받기 → 오염이면 안내(자동 새로고침 없음), 아니면 새로고침 */
function startRecovery(errors) {
  if (isNativeApp()) {
    refreshPage();
    recoverySettled = Promise.resolve();
    return NEVER();
  }
  const gen = generation;
  const work = withTimeout(repairAssets(repairCandidates(errors)), REPAIR_TIMEOUT_MS).catch(() => null);
  const decided = work.then((poisoned) => {
    if (gen !== generation) return null;
    if (poisoned?.length) {
      trackEvent('chunk_poisoned', { file: poisoned[0], count: poisoned.length });
      return new PoisonedChunkError(poisoned);
    }
    refreshPage();
    return null;
  });
  recoverySettled = decided.then(() => {});
  return decided.then((poisonedError) => (poisonedError ? Promise.reject(poisonedError) : NEVER()));
}

/**
 * 조각 불러오기가 실패했을 때 부른다. 자동 복구를 시작했으면(또는 이미 시작돼 있으면) true —
 * 부른 쪽은 recoveryPromise()를 기다린다("불러오는 중…" 유지, 오염이면 PoisonedChunkError). false면 원래 오류를 그대로 던진다(오류 화면).
 * errors: 실패 오류들(문구 속 파일 주소를 다시 받는다)
 */
export function recoverFromChunkError(now = Date.now(), errors = []) {
  if (recovering) return true;
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RECOVERY_KEY));
    if (last && now - last >= 0 && now - last < RETRY_WINDOW_MS) return false;
    sessionStorage.setItem(CHUNK_RECOVERY_KEY, String(now));
  } catch {
    return false;
  }
  recovering = true;
  recovery = startRecovery(errors);
  recovery.catch(() => {}); // 기다리는 쪽이 없어도 처리되지 않은 거부로 남지 않게
  return true;
}

/** 진행 중인 자동 복구 (recoverFromChunkError가 true였을 때) */
export const recoveryPromise = () => recovery ?? NEVER();

/** 검사용: 진행 중인 자동 복구가 새로고침을 시작하거나 오염으로 판정할 때까지 */
export const recoverySettledForTest = () => recoverySettled;

/**
 * 오류 화면의 [새로고침](사람이 누름, 자동 복구 시각은 바꾸지 않는다). 웹: 서비스 워커 저장소의 화면 파일을 지우고
 * 서비스 워커 새 버전을 확인한 뒤, 화면 파일을 다시 받아 새로고침한다. 서비스 워커 등록은 해제하지 않는다(웹 푸시 구독 유지).
 * 시간이 오래 걸려도 REPAIR_TIMEOUT_MS 뒤에는 새로고침한다. 앱은 지금처럼 바로 새로고침
 */
export function cleanRefresh(errors = []) {
  if (isNativeApp()) {
    refreshPage();
    return Promise.resolve();
  }
  const work = (async () => {
    const urls = repairCandidates(errors);
    await clearCachedAssets().catch(() => {});
    await checkForUpdate().catch(() => {});
    await repairAssets(urls).catch(() => {});
  })();
  return withTimeout(work, REPAIR_TIMEOUT_MS).then(() => refreshPage());
}

/** 서비스 워커 저장소(tlc-static-*)에서 /assets/ 파일만 지운다 — 오프라인 안내 화면·아이콘은 그대로 */
async function clearCachedAssets() {
  if (typeof caches === 'undefined') return;
  const names = (await caches.keys()).filter((k) => k.startsWith('tlc-static-'));
  for (const name of names) {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    await Promise.all(keys.filter((r) => new URL(r.url).pathname.startsWith('/assets/')).map((r) => cache.delete(r)));
  }
}

/** 불러온 값이 모듈이 아니다(vite:preloadError를 막으면 import()가 undefined로 끝난다) */
const notModule = (m) => m == null;

/** import()를 감싼다: 실패하면 recoverFromChunkError, 새로고침 중이면 끝나지 않는 Promise. lazyPage도 이것을 쓴다 */
export function safeImport(load) {
  const fail = (error) => {
    if (recoverFromChunkError(Date.now(), [error])) return recoveryPromise();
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
    if (recoverFromChunkError(Date.now(), [event.payload])) event.preventDefault();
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
  recovery = null;
  generation += 1;
  recoverySettled = Promise.resolve();
  clearTimeout(fallbackTimer);
  fallbackTimer = null;
  if (preloadListener) window.removeEventListener('vite:preloadError', preloadListener);
  preloadListener = null;
}
