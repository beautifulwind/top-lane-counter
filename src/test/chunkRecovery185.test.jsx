// SPEC 6-185: 엣지·브라우저에 잘못 저장된 화면 파일 복구 — 새로고침 전 다시 받기(cache:'reload'), 엣지 오염 판정(자동 새로고침 없음 + 안내 + GA),
// 오류 화면 [새로고침]의 정리(서비스 워커 저장소의 화면 파일·새 버전 확인·다시 받기), 60초 반복 방지 유지, 앱(Capacitor)은 건너뜀
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

let native = false;
vi.mock('../lib/native', () => ({ isNativeApp: () => native, isIosApp: () => false }));
const tracked = [];
vi.mock('../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal()),
  trackEvent: (name, params) => { tracked.push([name, params]); return true; },
}));

const ORIGIN = window.location.origin;
const reload = vi.fn();
const realLocation = window.location;
const realSW = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
let mods;
let fetchMock;

const js = () => new Response('export default 1', { status: 200, headers: { 'content-type': 'application/javascript' } });
const html = () => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
const FAIL = (file = 'DocView-abc.js') => () => Promise.reject(new TypeError(`Failed to fetch dynamically imported module: ${ORIGIN}/assets/${file}`));

/** 주소별 응답: plain = 쿼리 없는 주소, bypass = ?tlc_r= 붙은 주소 */
function serve({ plain = js, bypass = js } = {}) {
  fetchMock.mockImplementation(async (url) => (String(url).includes('?tlc_r=') ? bypass() : plain()));
}

async function freshPage() {
  mods?.recovery.resetChunkRecoveryForTest();
  vi.resetModules();
  const sw = await import('../lib/sw');
  const recovery = await import('../lib/chunkRecovery');
  const { lazyPage } = await import('../lib/lazyPage');
  const { default: ErrorBoundary } = await import('../components/ErrorBoundary');
  mods = { sw, recovery, lazyPage, ErrorBoundary };
  return mods;
}

let postMessage;
let update;
async function withWorker(waiting) {
  vi.stubEnv('PROD', true);
  postMessage = vi.fn();
  update = vi.fn(() => Promise.resolve());
  const reg = { waiting: waiting ? { postMessage } : null, addEventListener() {}, update, unregister: vi.fn() };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register: vi.fn(() => Promise.resolve(reg)), controller: {}, addEventListener() {} },
  });
  mods.sw.registerServiceWorker();
  window.dispatchEvent(new Event('load'));
  await vi.waitFor(() => expect(navigator.serviceWorker.register).toHaveBeenCalled());
  await Promise.resolve();
  return reg;
}

/** 서비스 워커 저장소 흉내: 이름 → 주소 목록 */
function fakeCaches(content) {
  const stores = new Map(Object.entries(content).map(([name, urls]) => [name, new Set(urls)]));
  const api = {
    keys: vi.fn(async () => [...stores.keys()]),
    open: vi.fn(async (name) => ({
      keys: async () => [...(stores.get(name) ?? [])].map((url) => ({ url })),
      delete: async (req) => stores.get(name)?.delete(req.url),
    })),
    delete: vi.fn(async (name) => stores.delete(name)),
  };
  vi.stubGlobal('caches', api);
  return { api, stores };
}

beforeEach(async () => {
  native = false;
  tracked.length = 0;
  reload.mockClear();
  sessionStorage.clear();
  document.head.innerHTML = '';
  Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  serve();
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
const plainCalls = () => fetchMock.mock.calls.filter(([u]) => !String(u).includes('?tlc_r='));

// ---------------- 다시 받을 파일 ----------------

test('다시 받을 파일: 오류 문구 속 주소·판정된 파일·modulepreload/stylesheet/module script — 이 사이트 /assets/ JS·CSS만, 중복 없이', () => {
  document.head.innerHTML = `
    <link rel="modulepreload" href="/assets/preload-helper-x1.js">
    <link rel="stylesheet" href="/assets/index-c1.css">
    <script type="module" src="/assets/index-e1.js"></script>
    <link rel="modulepreload" href="https://other.test/assets/evil.js">
    <link rel="icon" href="/icons/icon-192.png">`;
  const urls = mods.recovery.repairCandidates([
    new TypeError(`Failed to fetch dynamically imported module: ${ORIGIN}/assets/Matchup-m1.js?x=1`),
    new Error('Unable to preload CSS for /assets/Matchup-m1.css'),
    new mods.recovery.PoisonedChunkError(['DocView-d1.js']),
    'Failed to load module script /assets/index-e1.js',
  ]);
  expect(urls).toEqual(expect.arrayContaining([
    `${ORIGIN}/assets/Matchup-m1.js`, `${ORIGIN}/assets/Matchup-m1.css`, `${ORIGIN}/assets/DocView-d1.js`,
    `${ORIGIN}/assets/preload-helper-x1.js`, `${ORIGIN}/assets/index-c1.css`, `${ORIGIN}/assets/index-e1.js`,
  ]));
  expect(urls).toHaveLength(6);
  expect(urls.some((u) => u.includes('other.test') || u.includes('/icons/'))).toBe(false);
});

test('다시 받을 파일은 상한까지만', () => {
  const many = Array.from({ length: 120 }, (_, i) => `/assets/f-${i}.js`).join(' ');
  expect(mods.recovery.repairCandidates([many])).toHaveLength(mods.recovery.REPAIR_MAX_FILES);
});

// ---------------- 자동 복구 (웹) ----------------

test('조각 실패 → 새로고침 전에 실패한 파일을 cache:"reload"로 다시 받고(브라우저 저장 덮어쓰기), 정상이면 새로고침 1번', async () => {
  showLazy(FAIL());
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  const call = plainCalls().find(([u]) => u === `${ORIGIN}/assets/DocView-abc.js`);
  expect(call?.[1]).toMatchObject({ cache: 'reload', credentials: 'same-origin' });
  expect(fetchMock.mock.calls.some(([u]) => String(u).includes('?tlc_r='))).toBe(false); // 정상이면 원본 확인은 하지 않는다
  expect(tracked.find(([n]) => n === 'chunk_poisoned')).toBeUndefined();
});

test('엣지 오염(쿼리 없는 주소는 HTML, 쿼리 붙인 원본은 JS) → 자동 새로고침 없이 「잠시 뒤 다시 시도」 안내 + GA chunk_poisoned(파일 이름)', async () => {
  serve({ plain: html, bypass: js });
  showLazy(FAIL('DocView-Caa6ikAP.js'));
  expect(await screen.findByText(/잠시 뒤 다시 시도해 주세요/)).toBeDefined();
  expect(screen.getByText('화면 파일을 받지 못했습니다.')).toBeDefined();
  expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
  expect(reload).not.toHaveBeenCalled();
  const ev = tracked.find(([n]) => n === 'chunk_poisoned');
  expect(ev?.[1]).toEqual({ file: 'DocView-Caa6ikAP.js', count: 1 });
  const probe = fetchMock.mock.calls.find(([u]) => String(u).includes('?tlc_r='));
  expect(probe[0]).toMatch(new RegExp(`^${ORIGIN}/assets/DocView-Caa6ikAP\\.js\\?tlc_r=[0-9a-z]+$`));
  expect(probe[1]).toMatchObject({ cache: 'no-store' });
});

test('원본에도 없는 옛 파일(둘 다 HTML, 오래 열어 둔 탭) → 지금처럼 새로고침 1번, GA 없음', async () => {
  serve({ plain: html, bypass: html });
  showLazy(FAIL('Champion-OLD.js'));
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(tracked.find(([n]) => n === 'chunk_poisoned')).toBeUndefined();
});

test('다시 받기가 실패해도(연결 끊김) 새로고침한다', async () => {
  fetchMock.mockImplementation(async () => { throw new TypeError('offline'); });
  showLazy(FAIL());
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
});

test('다시 받기가 끝나지 않으면 REPAIR_TIMEOUT_MS 뒤 새로고침 ("불러오는 중…"에 멈추지 않음)', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  fetchMock.mockImplementation(() => new Promise(() => {}));
  expect(mods.recovery.recoverFromChunkError(Date.now(), [new Error('/assets/a-1.js')])).toBe(true);
  await Promise.resolve();
  expect(reload).not.toHaveBeenCalled();
  vi.advanceTimersByTime(mods.recovery.REPAIR_TIMEOUT_MS);
  await mods.recovery.recoverySettledForTest();
  expect(reload).toHaveBeenCalledTimes(1);
});

test('엣지 오염 판정도 60초 반복 방지 시각을 남긴다 — 60초 안 재실패는 다시 받지 않고 바로 오류 화면', async () => {
  serve({ plain: html, bypass: js });
  showLazy(FAIL());
  expect(await screen.findByText(/잠시 뒤 다시 시도해 주세요/)).toBeDefined();
  expect(Number(sessionStorage.getItem(mods.recovery.CHUNK_RECOVERY_KEY))).toBeGreaterThan(0);
  cleanup();
  await freshPage();
  fetchMock.mockClear();
  showLazy(FAIL());
  expect(await screen.findByRole('alert')).toBeDefined();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
});

test('같은 화면에서 여러 곳이 동시에 실패해도 다시 받기·판정은 한 번, 모두 같은 안내', async () => {
  serve({ plain: html, bypass: js });
  const a = mods.recovery.safeImport(FAIL());
  const b = mods.recovery.safeImport(FAIL());
  await expect(a).rejects.toMatchObject({ name: 'PoisonedChunkError' });
  await expect(b).rejects.toMatchObject({ name: 'PoisonedChunkError' });
  expect(tracked.filter(([n]) => n === 'chunk_poisoned')).toHaveLength(1);
  expect(reload).not.toHaveBeenCalled();
});

// ---------------- 오류 화면 [새로고침] ----------------

test('[새로고침]: 서비스 워커 저장소의 /assets/ 파일만 지우고(오프라인 화면 유지) 새 버전 확인 → 파일 다시 받기 → 새로고침, 등록 해제 없음', async () => {
  const reg = await withWorker(false);
  const { stores } = fakeCaches({
    'tlc-static-abc': [`${ORIGIN}/assets/DocView-abc.js`, `${ORIGIN}/offline.html`, `${ORIGIN}/icons/icon-192.png`],
    'other-cache': [`${ORIGIN}/assets/keep.js`],
  });
  render(<mods.ErrorBoundary><Boom error={new TypeError(`Failed to fetch dynamically imported module: ${ORIGIN}/assets/DocView-abc.js`)} /></mods.ErrorBoundary>);
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect([...stores.get('tlc-static-abc')]).toEqual([`${ORIGIN}/offline.html`, `${ORIGIN}/icons/icon-192.png`]);
  expect([...stores.get('other-cache')]).toEqual([`${ORIGIN}/assets/keep.js`]);
  expect(update).toHaveBeenCalledTimes(1);
  expect(reg.unregister).not.toHaveBeenCalled();
  expect(plainCalls().find(([u]) => u === `${ORIGIN}/assets/DocView-abc.js`)?.[1]).toMatchObject({ cache: 'reload' });
});

test('[새로고침] + 새 버전 확인 뒤 기다리는 워커 → SKIP_WAITING으로 교체', async () => {
  await withWorker(true);
  fakeCaches({});
  render(<mods.ErrorBoundary><Boom error={new TypeError('Failed to fetch dynamically imported module')} /></mods.ErrorBoundary>);
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' }));
  expect(reload).not.toHaveBeenCalled();
});

test('엣지 오염 안내의 [새로고침]은 판정된 파일을 다시 받는다', async () => {
  fakeCaches({});
  render(<mods.ErrorBoundary><Boom error={new mods.recovery.PoisonedChunkError(['DocView-d1.js'])} /></mods.ErrorBoundary>);
  expect(screen.getByText(/잠시 뒤 다시 시도해 주세요/)).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(plainCalls().some(([u]) => u === `${ORIGIN}/assets/DocView-d1.js`)).toBe(true);
});

test('[새로고침]: 정리가 끝나지 않아도 REPAIR_TIMEOUT_MS 뒤 새로고침', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  vi.stubGlobal('caches', { keys: () => new Promise(() => {}) });
  const done = mods.recovery.cleanRefresh([]);
  vi.advanceTimersByTime(mods.recovery.REPAIR_TIMEOUT_MS);
  await done;
  expect(reload).toHaveBeenCalledTimes(1);
});

test('일반 오류 화면의 [새로고침]은 정리 없이 지금처럼 새로고침', () => {
  const { api } = fakeCaches({ 'tlc-static-abc': [`${ORIGIN}/assets/a.js`] });
  render(<mods.ErrorBoundary><Boom error={new Error('잠깐 오류')} /></mods.ErrorBoundary>);
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
  expect(reload).toHaveBeenCalledTimes(1);
  expect(api.keys).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

// ---------------- 앱(Capacitor) ----------------

test('앱: 자동 복구는 다시 받기 없이 바로 새로고침(지금과 같음)', async () => {
  native = true;
  expect(mods.recovery.recoverFromChunkError(Date.now(), [new Error('/assets/a-1.js')])).toBe(true);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(fetchMock).not.toHaveBeenCalled();
});

test('앱: 오류 화면 [새로고침]도 저장소 정리·다시 받기 없이 바로 새로고침', () => {
  native = true;
  const { api } = fakeCaches({ 'tlc-static-abc': [`${ORIGIN}/assets/a.js`] });
  render(<mods.ErrorBoundary><Boom error={new TypeError('Failed to fetch dynamically imported module')} /></mods.ErrorBoundary>);
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
  expect(reload).toHaveBeenCalledTimes(1);
  expect(api.keys).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

// ---------------- GA ----------------

test('GA chunk_poisoned 이벤트는 file·count·screen만 보낸다', async () => {
  const { GA_EVENTS } = await vi.importActual('../lib/analytics');
  expect(GA_EVENTS.chunk_poisoned).toEqual(['file', 'count', 'screen']);
});

function Boom({ error }) { throw error; }
