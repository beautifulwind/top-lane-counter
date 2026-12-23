// SPEC 6-143 (1): 새 배포 뒤 옛 화면의 조각 파일(lazy import) 불러오기가 실패하면 한 번만 자동 새로고침, 또 실패하면 오류 화면(흰 화면 없음)
// 6-162: 표시는 "한 번 했음"(1) 대신 마지막 자동 복구 시각 — 60초 안 재실패는 오류 화면, 성공해도 지우지 않는다
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import ErrorBoundary from '../components/ErrorBoundary';
import { lazyPage } from '../lib/lazyPage';
import { CHUNK_RECOVERY_KEY as CHUNK_RELOAD_KEY, resetChunkRecoveryForTest } from '../lib/chunkRecovery';

const reload = vi.fn();
const realLocation = window.location;
beforeEach(() => {
  reload.mockClear();
  sessionStorage.clear();
  resetChunkRecoveryForTest();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // 6-185: 새로고침 전 파일 다시 받기 — 정상 파일이 온다
  vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 200, headers: { 'content-type': 'application/javascript' } })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); Object.defineProperty(window, 'location', { configurable: true, value: realLocation }); vi.restoreAllMocks(); });

const failing = () => lazyPage(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
const okPage = () => lazyPage(() => Promise.resolve({ default: () => <p>불러왔습니다</p> }));
const show = (Page) => render(<ErrorBoundary><Page /></ErrorBoundary>);

test('처음 실패하면 표시를 남기고 한 번 새로고침한다 — 그동안은 "불러오는 중…"', async () => {
  const Page = failing();
  show(Page);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(Number(sessionStorage.getItem(CHUNK_RELOAD_KEY))).toBeGreaterThan(0); // 6-162: 자동 복구 시각
  expect(screen.getByText(/불러오는 중/)).toBeDefined();
});

test('이미 한 번 새로고침했는데(60초 안) 또 실패하면 다시 새로고침하지 않고 오류 화면을 보인다(무한 새로고침 없음)', async () => {
  sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  show(failing());
  expect(await screen.findByRole('alert')).toBeDefined();
  expect(screen.getByText('화면 파일을 받지 못했습니다.')).toBeDefined(); // 6-162: 조각 실패 전용 안내
  expect(reload).not.toHaveBeenCalled();
});

test('6-162: 불러오기에 성공해도 표시를 지우지 않는다 — 다른 화면 성공으로 60초 반복 방지가 풀리지 않는다', async () => {
  const at = String(Date.now());
  sessionStorage.setItem(CHUNK_RELOAD_KEY, at);
  show(okPage());
  expect(await screen.findByText('불러왔습니다')).toBeDefined();
  expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBe(at);
  expect(reload).not.toHaveBeenCalled();
});

test('저장소를 못 쓰는 환경(앱 웹뷰 제한·사생활 보호)에서도 새로고침 루프 없이 오류 화면', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
  show(failing());
  expect(await screen.findByRole('alert')).toBeDefined();
  expect(reload).not.toHaveBeenCalled();
});
