// SPEC 6-149: 웹 푸시 유입 — 알림으로 열린 새 창의 표시(tlc_push=web)를 지우고 push_open 한 번, 광고 utm·다른 쿼리는 그대로
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { consumePushMark, handleWorkerMessage, stripPushMark } from '../lib/sw';
import { deps, reportPageView, resetAnalyticsForTest, startAnalytics } from '../lib/analytics';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import Layout from '../components/Layout';
import { Route, Routes } from 'react-router-dom';
import { fakeFetch } from './fakeDdragon';

const prod = () => { deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com'; };
const calls = () => (window.dataLayer ?? []).map((a) => [...a]);
const sent = (name) => calls().filter((e) => e[0] === 'event' && e[1] === name).map((e) => e[2]);
const known = (path = '/', operator = false) => reportPageView({ pathname: path, known: true, operator });
const go = (url) => window.history.replaceState(null, '', url);
const here = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

beforeEach(() => {
  resetAnalyticsForTest(); localStorage.clear(); sessionStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); resetAnalyticsForTest(); localStorage.clear(); sessionStorage.clear(); go('/');
  document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove());
});

test('stripPushMark: 표시만 빼고 다른 쿼리·해시는 그대로', () => {
  expect(stripPushMark('/board/12?tlc_push=web')).toBe('/board/12');
  expect(stripPushMark('/champion/Garen/counter/Aatrox?build=7&tlc_push=web')).toBe('/champion/Garen/counter/Aatrox?build=7');
  expect(stripPushMark('/board/12?tlc_push=web#c-3')).toBe('/board/12#c-3');
  expect(stripPushMark('/x?utm_source=instagram&tlc_push=web&page=2')).toBe('/x?utm_source=instagram&page=2');
  expect(stripPushMark('/me')).toBe('/me');
});

test('알림으로 열린 새 창: 표시를 지우고(다른 쿼리·utm·해시 유지) push_open 한 번 (로그인 확인 뒤), 회원 정보·표시는 안 보냄', () => {
  go('/champion/Garen/counter/Aatrox?build=7&tlc_push=web#builds');
  prod(); startAnalytics();
  expect(consumePushMark()).toBe(true);
  expect(here()).toBe('/champion/Garen/counter/Aatrox?build=7#builds');
  expect(sent('push_open')).toHaveLength(0); // 아직 로그인 확인 전: 대기열
  known('/champion/Garen/counter/Aatrox');
  expect(sent('push_open')).toEqual([{ kind: 'build', channel: 'web_push', access_env: 'web' }]);
  expect(JSON.stringify(calls())).not.toMatch(/tlc_push/);
  // 새로고침해도(표시가 이미 없음) 다시 보내지 않는다
  expect(consumePushMark()).toBe(false);
  expect(sent('push_open')).toHaveLength(1);
});

test('표시가 없으면 아무것도 안 하고, 회원 주소(/u/…)는 종류만(other) — 회원 번호는 안 나간다', () => {
  go('/board/3');
  prod(); startAnalytics(); known('/board/3');
  expect(consumePushMark()).toBe(false);
  expect(here()).toBe('/board/3');
  go('/u/4d5eb179-b703-4b3a-b603-4742259dfbb8?tlc_push=web');
  expect(consumePushMark()).toBe(true);
  expect(sent('push_open')).toEqual([{ kind: 'other', channel: 'web_push', access_env: 'web' }]);
  expect(JSON.stringify(calls())).not.toMatch(/4d5eb179/);
});

test('운영자 계정이면 push_open을 보내지 않는다 (표시는 지운다)', () => {
  go('/notifications?tlc_push=web');
  prod(); startAnalytics();
  consumePushMark();
  known('/notifications', true);
  expect(here()).toBe('/notifications');
  expect(sent('push_open')).toHaveLength(0);
});

test('광고로 먼저 들어온 세션: 알림 표시가 utm 광고 정보를 덮지 않고, page_location에는 utm만 남는다', () => {
  go('/?utm_source=instagram&utm_medium=paid_social&utm_campaign=launch1&utm_content=reel_a');
  prod(); startAnalytics(); known('/');
  resetAnalyticsForTest(); // 알림으로 새 창 (같은 브라우저, 저장된 광고 정보는 남음)
  go('/board/12?tlc_push=web');
  prod(); startAnalytics();
  consumePushMark();
  known('/board/12');
  expect(JSON.parse(sessionStorage.getItem('tlc.ga.utm')).utm_campaign).toBe('launch1');
  const loc = calls().find((e) => e[0] === 'set' && e[1]?.page_location)[1].page_location;
  expect(loc).toBe('https://topsinbyeongja.com/board/12?utm_source=instagram&utm_medium=paid_social&utm_campaign=launch1&utm_content=reel_a');
  expect(sent('push_open')).toEqual([{ kind: 'notice', channel: 'web_push', access_env: 'web' }]);
});

test('열린 탭으로 온 알림(OPEN_PATH): push_open 한 번, 주소에 표시가 섞여 와도 지우고 이동', async () => {
  prod(); startAnalytics();
  function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
  const { findByTestId, getByTestId } = render(
    <MemoryRouter initialEntries={['/']}>
      <Routes><Route element={<Layout />}><Route path="*" element={<Where />} /></Route></Routes>
    </MemoryRouter>,
  );
  await findByTestId('where');
  known('/');
  handleWorkerMessage({ type: 'OPEN_PATH', path: '/board/12?tlc_push=web' });
  await vi.waitFor(() => expect(getByTestId('where').textContent).toBe('/board/12'));
  expect(sent('push_open')).toEqual([{ kind: 'notice', channel: 'web_push', access_env: 'web' }]);
});
