// SPEC 6-162: 조각 불러오기 실패 복구 통합 — 기다리는 워커 교체 후 새로고침, 60초 반복 방지, vite:preloadError, 직접 import() 보호, 앱(Capacitor) 그대로
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

let native = false;
vi.mock('../lib/native', () => ({ isNativeApp: () => native, isIosApp: () => false }));

const reload = vi.fn();
const realLocation = window.location;
const realSW = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
let clock = 1_000_000_000;
let postMessage;
let swHandlers;
let mods;

const CHUNK_FAIL = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/Champion-OLD.js'));

/** 모듈을 새로 불러온다(새 화면 = 새 문서). sessionStorage는 탭에 남는 것처럼 그대로 둔다 */
async function freshPage() {
  mods?.recovery.resetChunkRecoveryForTest(); // 앞 화면을 닫는다(대신 새로고침 타이머·preloadError 리스너 정리)
  vi.resetModules();
  const sw = await import('../lib/sw');
  const recovery = await import('../lib/chunkRecovery');
  const { lazyPage } = await import('../lib/lazyPage');
  const { default: ErrorBoundary } = await import('../components/ErrorBoundary');
  mods = { sw, recovery, lazyPage, ErrorBoundary };
  return mods;
}

/** 배포된 사이트의 서비스 워커 흉내. waiting = 기다리는 새 워커가 있는가 */
async function withWorker(waiting) {
  vi.stubEnv('PROD', true);
  postMessage = vi.fn();
  swHandlers = {};
  const reg = { waiting: waiting ? { postMessage } : null, addEventListener() {}, update: vi.fn(() => Promise.resolve()) };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register: vi.fn(() => Promise.resolve(reg)), controller: {}, addEventListener: (t, h) => { swHandlers[t] = h; } },
  });
  mods.sw.registerServiceWorker();
  window.dispatchEvent(new Event('load'));
  await vi.waitFor(() => expect(navigator.serviceWorker.register).toHaveBeenCalled());
  await Promise.resolve();
  expect(mods.sw.hasWaitingWorker()).toBe(Boolean(waiting));
}

beforeEach(async () => {
  native = false;
  clock = 1_000_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  reload.mockClear();
  sessionStorage.clear();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // 6-185: 새로고침 전 파일 다시 받기 — 기본은 정상 파일이 온다(엣지 오염 없음)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 200, headers: { 'content-type': 'application/javascript' } })));
  await freshPage();
});
afterEach(() => {
  cleanup();
  mods?.recovery.resetChunkRecoveryForTest();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  if (realSW) Object.defineProperty(navigator, 'serviceWorker', realSW);
  else delete navigator.serviceWorker;
  vi.restoreAllMocks();
});

const showLazy = (load) => {
  const Page = mods.lazyPage(load);
  const { ErrorBoundary } = mods;
  return render(<ErrorBoundary><Page /></ErrorBoundary>);
};

// ---------------- 1. 기다리는 워커 ----------------

test('조각 실패 + 기다리는 워커 있음 → 그냥 새로고침하지 않고 SKIP_WAITING, 워커가 넘겨받으면(controllerchange) 새로고침 1번', async () => {
  await withWorker(true);
  showLazy(CHUNK_FAIL);
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' }));
  expect(reload).not.toHaveBeenCalled();
  expect(screen.getByText(/불러오는 중/)).toBeDefined();
  swHandlers.controllerchange();
  expect(reload).toHaveBeenCalledTimes(1);
});

test('기다리는 워커가 넘겨받지 않으면 3초 뒤 일반 새로고침으로 대신한다 (멈춘 "불러오는 중…" 없음)', async () => {
  await withWorker(true);
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  expect(mods.recovery.recoverFromChunkError()).toBe(true);
  await mods.recovery.recoverySettledForTest(); // 6-185: 다시 받기가 끝난 뒤 새로고침
  expect(postMessage).toHaveBeenCalledTimes(1);
  expect(reload).not.toHaveBeenCalled();
  vi.advanceTimersByTime(mods.recovery.SW_SWAP_FALLBACK_MS);
  expect(reload).toHaveBeenCalledTimes(1);
});

test('조각 실패 + 기다리는 워커 없음 → 일반 새로고침 1번, SKIP_WAITING 없음', async () => {
  await withWorker(false);
  showLazy(CHUNK_FAIL);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(postMessage).not.toHaveBeenCalled();
});

test('applyUpdate([새로고침] 알림)는 더 이상 복구 시각을 지우지 않는다 — 복구가 applyUpdate를 불러도 반복 방지가 유지된다', async () => {
  await withWorker(true);
  sessionStorage.setItem(mods.recovery.CHUNK_RECOVERY_KEY, String(clock));
  mods.sw.applyUpdate();
  expect(sessionStorage.getItem(mods.recovery.CHUNK_RECOVERY_KEY)).toBe(String(clock));
});

// ---------------- 2. vite:preloadError ----------------

const preloadError = () => {
  const e = new Event('vite:preloadError', { cancelable: true });
  e.payload = new Error('Unable to preload CSS for /assets/x.css');
  window.dispatchEvent(e);
  return e;
};

test('vite:preloadError는 같은 복구를 부르고, 새로고침을 시작했으면 기본 동작(오류 던지기)을 막는다', async () => {
  expect(mods.recovery.startChunkRecovery(false)).toBe(true);
  expect(mods.recovery.startChunkRecovery(false)).toBe(false); // 한 번만 등록
  const e = preloadError();
  expect(e.defaultPrevented).toBe(true);
  await mods.recovery.recoverySettledForTest();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(Number(sessionStorage.getItem(mods.recovery.CHUNK_RECOVERY_KEY))).toBe(clock);
});

test('vite:preloadError + 기다리는 워커 → SKIP_WAITING 경로', async () => {
  await withWorker(true);
  mods.recovery.startChunkRecovery(false);
  expect(preloadError().defaultPrevented).toBe(true);
  await mods.recovery.recoverySettledForTest();
  expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
});

test('preloadError를 막아 import()가 undefined로 끝나도 lazyPage는 새로고침을 한 번만 하고 "불러오는 중…"을 유지한다', async () => {
  mods.recovery.startChunkRecovery(false);
  preloadError(); // 이 화면에서 복구 시작
  showLazy(() => Promise.resolve(undefined));
  await new Promise((r) => setTimeout(r, 20));
  expect(reload).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/불러오는 중/)).toBeDefined();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('60초 안 preloadError는 막지 않는다 — 원래 오류가 그대로 오류 화면까지 간다(자동 새로고침 없음)', async () => {
  sessionStorage.setItem(mods.recovery.CHUNK_RECOVERY_KEY, String(clock - 10_000));
  mods.recovery.startChunkRecovery(false);
  expect(preloadError().defaultPrevented).toBe(false);
  expect(reload).not.toHaveBeenCalled();
});

// ---------------- 3. 60초 반복 방지 ----------------

test('60초 안 두 번째 실패(새로고침 뒤 새 화면)는 자동 새로고침 없이 ErrorBoundary 안내', async () => {
  showLazy(CHUNK_FAIL);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  cleanup();
  clock += 30_000; // 새로고침 뒤 30초
  await freshPage();
  showLazy(CHUNK_FAIL);
  expect(await screen.findByRole('alert')).toBeDefined();
  expect(screen.getByText('화면 파일을 받지 못했습니다.')).toBeDefined();
  expect(reload).toHaveBeenCalledTimes(1);
});

test('60초가 지나면 다시 자동 복구를 허용한다', async () => {
  sessionStorage.setItem(mods.recovery.CHUNK_RECOVERY_KEY, String(clock - mods.recovery.RETRY_WINDOW_MS));
  showLazy(CHUNK_FAIL);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(Number(sessionStorage.getItem(mods.recovery.CHUNK_RECOVERY_KEY))).toBe(clock);
});

test('다른 화면이 성공해도 시각은 지워지지 않는다 → 60초 안 재실패는 여전히 오류 화면', async () => {
  sessionStorage.setItem(mods.recovery.CHUNK_RECOVERY_KEY, String(clock - 5_000));
  showLazy(() => Promise.resolve({ default: () => <p>다른 화면</p> }));
  expect(await screen.findByText('다른 화면')).toBeDefined();
  cleanup();
  showLazy(CHUNK_FAIL);
  expect(await screen.findByRole('alert')).toBeDefined();
  expect(reload).not.toHaveBeenCalled();
});

test('기기 시계가 뒤로 간 값(미래 시각 저장)은 막지 않는다 — 한 번 복구하고 그 시각으로 다시 막는다', async () => {
  sessionStorage.setItem(mods.recovery.CHUNK_RECOVERY_KEY, String(clock + 3_600_000));
  expect(mods.recovery.recoverFromChunkError()).toBe(true);
  await mods.recovery.recoverySettledForTest();
  await freshPage();
  expect(mods.recovery.recoverFromChunkError()).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
});

/** 무한 새로고침 증명: 실패가 계속되는 탭을 1초마다 새로 열어(새 문서) 5분 동안 — 어느 경로든 60초에 자동 새로고침은 최대 1번 */
const PATHS = {
  lazyPage: async () => { showLazy(CHUNK_FAIL); await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)); },
  safeImport: async () => { mods.recovery.safeImport(CHUNK_FAIL).catch(() => {}); await new Promise((r) => setTimeout(r, 0)); },
  safeImportUndefined: async () => { mods.recovery.safeImport(() => Promise.resolve(undefined)).catch(() => {}); await new Promise((r) => setTimeout(r, 0)); },
  preloadError: async () => { mods.recovery.startChunkRecovery(false); preloadError(); },
  directCall: async () => { mods.recovery.recoverFromChunkError(); },
};
const settle = async () => { await mods.recovery.recoverySettledForTest(); }; // 6-185: 다시 받기가 끝날 때까지(그 화면을 닫기 전에)
for (const [name, fail] of Object.entries(PATHS)) {
  test(`무한 새로고침 없음 — ${name}: 계속 실패해도 60초마다 최대 1번`, async () => {
    const at = [];
    reload.mockImplementation(() => at.push(clock));
    for (let s = 0; s < 300; s += 1) {
      await freshPage();
      await fail();
      await settle();
      cleanup();
      clock += 1000;
    }
    expect(at.length).toBeGreaterThan(0);
    expect(at.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < at.length; i += 1) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(mods.recovery.RETRY_WINDOW_MS);
  });
}

test('무한 새로고침 없음 — 여러 경로가 한 화면에서 동시에 실패해도 새로고침은 1번', async () => {
  mods.recovery.startChunkRecovery(false);
  preloadError();
  preloadError();
  mods.recovery.safeImport(CHUNK_FAIL).catch(() => {});
  showLazy(CHUNK_FAIL);
  await new Promise((r) => setTimeout(r, 20));
  expect(reload).toHaveBeenCalledTimes(1);
});

test('저장소를 못 쓰면 어느 경로도 자동 새로고침하지 않는다(증명할 수 없으면 오류 화면)', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
  mods.recovery.startChunkRecovery(false);
  expect(preloadError().defaultPrevented).toBe(false);
  await expect(mods.recovery.safeImport(CHUNK_FAIL)).rejects.toThrow(/dynamically imported/);
  showLazy(CHUNK_FAIL);
  expect(await screen.findByRole('alert')).toBeDefined();
  expect(reload).not.toHaveBeenCalled();
});

// ---------------- 4. 직접 import() ----------------

test('safeImport: 성공하면 모듈 그대로, 실패하면 복구(새로고침 중에는 끝나지 않음), 60초 안이면 원래 오류', async () => {
  const mod = { hideCounter: () => 'ok' };
  await expect(mods.recovery.safeImport(() => Promise.resolve(mod))).resolves.toBe(mod);
  let settled = false;
  mods.recovery.safeImport(CHUNK_FAIL).then(() => { settled = true; }, () => { settled = true; });
  await new Promise((r) => setTimeout(r, 20));
  expect(settled).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
  await freshPage(); // 새로고침 뒤 새 화면, 같은 60초 안
  await expect(mods.recovery.safeImport(CHUNK_FAIL)).rejects.toThrow(/dynamically imported/);
  expect(reload).toHaveBeenCalledTimes(1);
});

test('챔피언·상대법 숨김 버튼의 직접 import()는 safeImport를 거친다 — 화면 코드에 감싸지 않은 await import(가 없다', () => {
  for (const f of ['src/pages/Champion.jsx', 'src/pages/Matchup.jsx']) {
    expect(readFileSync(f, 'utf8')).toContain("await safeImport(() => import('../api/proposals'))");
  }
  const files = (dir) => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === 'test' ? [] : files(p);
    return /\.(js|jsx)$/.test(n) ? [p] : [];
  });
  // 예외: lazyPage/safeImport에 함수로 넘기는 곳, 미리 받기(조용히 — 실제로 열 때 lazyPage가 복구), 글꼴(없어도 됨), 앱 전용 플러그인
  const ALLOWED = new Set(['src/App.jsx', 'src/lib/mainPages.js', 'src/index.jsx', 'src/lib/appleAuth.js', 'src/lib/nativePush.js', 'src/setupTests.js']); // setupTests: 검사 준비
  const raw = files('src').filter((p) => !ALLOWED.has(p)).flatMap((p) => readFileSync(p, 'utf8').split('\n')
    .filter((l) => /(^|[^\w.])import\(/.test(l) && !/safeImport\(\(\) => import\(/.test(l) && !/^\s*(\/\/|\/?\*)/.test(l))
    .map((l) => `${p}: ${l.trim()}`));
  expect(raw).toEqual([]);
});

// ---------------- 5. 앱(Capacitor) ----------------

test('앱에서는 기다리는 워커가 있어도 워커 분기를 건너뛰고 일반 새로고침(지금과 같음)', async () => {
  await withWorker(true);
  native = true;
  showLazy(CHUNK_FAIL);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(postMessage).not.toHaveBeenCalled();
});

test('앱에서는 vite:preloadError 리스너를 등록하지 않는다', () => {
  native = true;
  expect(mods.recovery.startChunkRecovery()).toBe(false);
  expect(preloadError().defaultPrevented).toBe(false);
  expect(reload).not.toHaveBeenCalled();
});

test('index.jsx는 앱 시작 때 startChunkRecovery를 미리 받기보다 먼저 부른다', () => {
  const src = readFileSync('src/index.jsx', 'utf8');
  expect(src).toMatch(/^startChunkRecovery\(\);/m);
  expect(src.indexOf('startChunkRecovery();')).toBeLessThan(src.indexOf('preloadMainPages();'));
});

// ---------------- 6. ErrorBoundary 버튼 ----------------

function Boom({ error }) { throw error; }
const showError = (error, child) => {
  const { ErrorBoundary } = mods;
  return render(<ErrorBoundary>{child ?? <Boom error={error} />}</ErrorBoundary>);
};

test('조각 오류 화면: [다시 시도] 없이 [새로고침]만 — 같은 탭에서 같은 조각을 다시 그리지 않는다', async () => {
  showError(new TypeError('Failed to fetch dynamically imported module: /assets/NoteForm-OLD.js'));
  expect(screen.getByText('화면 파일을 받지 못했습니다.')).toBeDefined();
  expect(screen.getByText(/새 버전이 배포되었거나 연결이 불안정할 수 있습니다/)).toBeDefined();
  expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1)); // 6-185: 정리·다시 받기 뒤 새로고침
});

test('MIME 오류 문구도 조각 오류로 본다', () => {
  expect(mods.recovery.isChunkError(new TypeError("Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of \"text/html\"."))).toBe(true);
  expect(mods.recovery.isChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
  expect(mods.recovery.isChunkError(new Error('Cannot read properties of undefined'))).toBe(false);
});

test('조각 오류 화면 [새로고침] + 기다리는 워커 → SKIP_WAITING으로 교체 후 새로고침', async () => {
  await withWorker(true);
  showError(new TypeError('Failed to fetch dynamically imported module'));
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })); // 6-185: 정리·다시 받기 뒤
  expect(reload).not.toHaveBeenCalled();
  swHandlers.controllerchange();
  expect(reload).toHaveBeenCalledTimes(1);
});

test('일반 오류 화면: 워커 없으면 [다시 시도]는 다시 그리기(지금과 같음), [새로고침]은 새로고침', async () => {
  let fail = true;
  function Flaky() { if (fail) throw new Error('잠깐 오류'); return <p>다시 그렸습니다</p>; }
  showError(null, <Flaky />);
  expect(screen.getByText('화면을 표시하는 중에 문제가 생겼습니다.')).toBeDefined();
  expect(screen.getByText('잠깐 오류')).toBeDefined();
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  expect(await screen.findByText('다시 그렸습니다')).toBeDefined();
  expect(reload).not.toHaveBeenCalled();
});

test('일반 오류 화면 + 기다리는 워커: [다시 시도]·[새로고침] 모두 SKIP_WAITING', async () => {
  await withWorker(true);
  showError(new Error('잠깐 오류'));
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
  expect(postMessage).toHaveBeenCalledTimes(2);
  expect(reload).not.toHaveBeenCalled();
});

test('오류 화면 버튼(사람이 누름)은 자동 복구 시각을 바꾸지 않는다', () => {
  sessionStorage.setItem(mods.recovery.CHUNK_RECOVERY_KEY, String(clock - 1000));
  showError(new TypeError('Failed to fetch dynamically imported module'));
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
  expect(sessionStorage.getItem(mods.recovery.CHUNK_RECOVERY_KEY)).toBe(String(clock - 1000));
});
