// SPEC 6-143 (1): 새 배포 뒤 옛 화면의 조각 파일(lazy import) 불러오기가 실패하면 한 번만 자동 새로고침, 또 실패하면 오류 화면(흰 화면 없음)
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import ErrorBoundary from '../components/ErrorBoundary';
import { lazyPage } from '../lib/lazyPage';
import { CHUNK_RELOAD_KEY } from '../lib/reloadGuard';

const reload = vi.fn();
const realLocation = window.location;
beforeEach(() => {
  reload.mockClear();
  sessionStorage.clear();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); Object.defineProperty(window, 'location', { configurable: true, value: realLocation }); vi.restoreAllMocks(); });

const failing = () => lazyPage(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
const okPage = () => lazyPage(() => Promise.resolve({ default: () => <p>불러왔습니다</p> }));
const show = (Page) => render(<ErrorBoundary><Page /></ErrorBoundary>);

test('처음 실패하면 표시를 남기고 한 번 새로고침한다 — 그동안은 "불러오는 중…"', async () => {
  const Page = failing();
  show(Page);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBe('1');
  expect(screen.getByText(/불러오는 중/)).toBeDefined();
});

test('이미 한 번 새로고침했는데 또 실패하면 다시 새로고침하지 않고 오류 화면을 보인다(무한 새로고침 없음)', async () => {
  sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
  show(failing());
  expect(await screen.findByRole('alert')).toBeDefined();
  expect(screen.getByText(/Failed to fetch dynamically imported module/)).toBeDefined();
  expect(reload).not.toHaveBeenCalled();
});

test('불러오기에 성공하면 표시를 지운다 — 다음 배포 때 다시 한 번 새로고침할 수 있다', async () => {
  sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
  show(okPage());
  expect(await screen.findByText('불러왔습니다')).toBeDefined();
  expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBeNull();
  expect(reload).not.toHaveBeenCalled();
});

test('저장소를 못 쓰는 환경(앱 웹뷰 제한·사생활 보호)에서도 새로고침 루프 없이 오류 화면', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
  show(failing());
  expect(await screen.findByRole('alert')).toBeDefined();
  expect(reload).not.toHaveBeenCalled();
});
