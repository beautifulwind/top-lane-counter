// 6-124 화면 코드 분할: 나눈 화면이 주소마다 실제로 뜨고, App.jsx가 다시 한꺼번에 가져오지 않는다
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { fakeFetch } from './fakeDdragon';
import { fakeLogin } from './fakeSupabase';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const SPLIT = ['Me', 'MySettings', 'Board', 'BoardPost', 'BoardWrite', 'Inquiries', 'Notifications', 'MyBuild', 'MyProposal'];

test('나눈 화면은 App.jsx에서 lazyPage로만 가져온다', () => {
  const app = readFileSync('src/App.jsx', 'utf8');
  for (const name of SPLIT) {
    expect(app).toContain(`const ${name} = lazyPage(() => import('./pages/${name}'));`);
    expect(app).not.toMatch(new RegExp(`^import .*from './pages/${name}';`, 'm'));
  }
});

test.each([
  '/me', '/me/settings', '/board', '/board/new', '/board/1', '/board/1/edit',
  '/inquiries', '/notifications', '/me/builds/1', '/me/proposals/501',
])('%s 화면이 뜬다', async (path) => {
  fakeLogin('u-old');
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
  await waitFor(() => {
    expect(document.querySelector('main h1')).not.toBeNull();
    expect(screen.queryByText('불러오는 중…')).toBeNull();
  }, { timeout: 5000 });
  expect(document.querySelector('main').textContent).not.toMatch(/문제가 생겼|오류가 발생|다시 시도/);
});
