// SPEC 6-171: 화면 데이터 기억 (stale-while-revalidate) — 공개 화면(홈 챔피언·챔피언 상대법 목록·상대법·/builds)과 칭호 정보
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { useAsync } from '../lib/useAsync';
import {
  SCREEN_CACHE_TTL, clearScreenCache, invalidateScreenCache, readScreenCache, screenCacheKeys, screenCacheSize, writeScreenCache,
} from '../lib/screenCache';
import { getPublicTitleInfo } from '../api/rewards';
import { TITLE_INFO_KEEP_MS, TITLE_INFO_STORAGE_KEY, loadTitleInfo, resetTitleInfo, titleInfo } from '../lib/titles';
import * as analytics from '../lib/analytics';
import { hideBuild, voteBuild } from '../api/builds';
import { saveBuild } from '../api/bookmarks';
import { rateBuild } from '../api/ratings';
import { blockUser } from '../api/blocks';
import { reportWiki } from '../api/wikiReports';
import { setBuildLink } from '../api/links';
import { hideCounter } from '../api/proposals';
import { TABLES, fakeLogin, fakeState } from './fakeSupabase';
import * as rewards from '../api/rewards';
import { fakeFetch } from './fakeDdragon';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// ---------------- 훅 (useAsync cache 옵션) ----------------
function Probe({ loader, deps = ['x'], cache = 'matchup', log }) {
  const r = useAsync(loader, deps, { cache });
  const renders = useRef(0);
  renders.current += 1;
  useEffect(() => { log?.push(r.data); }, [r.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (r.loading) return <p>불러오는 중…</p>;
  if (r.error) return <p role="alert">오류</p>;
  return <p data-testid="v">{JSON.stringify(r.data)}</p>;
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

test('저장된 값이 없으면 예전처럼 로딩 → 받은 값, 저장해 둔다', async () => {
  const loader = vi.fn(async () => ({ a: 1 }));
  render(<Probe loader={loader} />);
  expect(screen.getByText('불러오는 중…')).toBeDefined();
  expect(await screen.findByTestId('v')).toHaveTextContent('{"a":1}');
  expect(loader).toHaveBeenCalledWith({ background: false });
  expect(readScreenCache('matchup|["x"]', SCREEN_CACHE_TTL.matchup)).toEqual({ a: 1 });
});

test('저장된 값이 있으면 로딩 없이 바로 그리고, 뒤에서 받은 값이 다르면 바꾼다', async () => {
  writeScreenCache('matchup|["x"]', { a: 1 });
  let release;
  const loader = vi.fn(() => new Promise((r) => { release = r; }));
  render(<Probe loader={loader} />);
  expect(screen.queryByText('불러오는 중…')).toBeNull();
  expect(screen.getByTestId('v')).toHaveTextContent('{"a":1}'); // 첫 그림부터
  await flush();
  expect(loader).toHaveBeenCalledWith({ background: true });
  await act(async () => { release({ a: 2 }); });
  expect(screen.getByTestId('v')).toHaveTextContent('{"a":2}');
  expect(readScreenCache('matchup|["x"]', SCREEN_CACHE_TTL.matchup)).toEqual({ a: 2 });
});

test('새로 받은 값이 같으면 같은 객체 그대로 — data를 보는 효과가 다시 돌지 않고 화면(DOM)도 그대로', async () => {
  const saved = { a: 1, list: [1, 2] };
  writeScreenCache('matchup|["x"]', saved);
  const log = [];
  const loader = vi.fn(async () => ({ a: 1, list: [1, 2] })); // 내용은 같고 다른 객체
  render(<Probe loader={loader} log={log} />);
  const node = screen.getByTestId('v');
  const changes = [];
  const mo = new MutationObserver((m) => changes.push(...m));
  mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  await flush(); await flush();
  mo.disconnect();
  expect(loader).toHaveBeenCalledTimes(1);
  expect(log).toEqual([saved]); // 한 번만 (같은 객체)
  expect(log[0]).toBe(saved);
  expect(changes).toHaveLength(0);
  expect(screen.getByTestId('v')).toBe(node);
});

test('뒤에서 받기가 실패하면 저장된 값을 그대로 (오류 상자로 바꾸지 않고 api_error도 없음)', async () => {
  writeScreenCache('matchup|["x"]', { a: 1 });
  render(<Probe loader={async () => { throw new Error('network down'); }} />);
  await flush(); await flush();
  expect(screen.getByTestId('v')).toHaveTextContent('{"a":1}');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('저장된 값이 없을 때 실패하면 예전처럼 오류', async () => {
  render(<Probe loader={async () => { throw new Error('network down'); }} />);
  expect(await screen.findByRole('alert')).toBeDefined();
});

test('보관 시간이 지나면 쓰지 않고 로딩 뒤 새로 받는다 (종류별 시간)', async () => {
  const now = Date.now();
  const spy = vi.spyOn(Date, 'now').mockReturnValue(now);
  writeScreenCache('matchup|["x"]', { a: 1 });
  spy.mockReturnValue(now + SCREEN_CACHE_TTL.matchup + 1);
  render(<Probe loader={async () => ({ a: 9 })} />);
  expect(screen.getByText('불러오는 중…')).toBeDefined();
  expect(await screen.findByTestId('v')).toHaveTextContent('{"a":9}');
  expect(SCREEN_CACHE_TTL).toEqual({ champions: 86400000, championMap: 86400000, champion: 300000, matchup: 180000, allBuilds: 300000 });
});

test('cache 옵션이 없으면 예전 그대로 (매번 로딩, 로더는 인자 없이)', async () => {
  function Plain({ loader }) { const r = useAsync(loader, ['p']); return r.loading ? <p>불러오는 중…</p> : <p data-testid="v">{r.data}</p>; }
  const loader = vi.fn(async (...args) => args.length);
  render(<Plain loader={loader} />);
  expect(await screen.findByTestId('v')).toHaveTextContent('0');
  cleanup();
  render(<Plain loader={loader} />);
  expect(screen.getByText('불러오는 중…')).toBeDefined();
  expect(screenCacheSize()).toBe(0);
});

test('키 = 종류 + 조회 조건 전체 — 다른 조건(쪽·사용자)은 서로 쓰지 않는다', async () => {
  writeScreenCache('allBuilds|["recent",null,"u-a",""]', 'A의 값');
  render(<Probe loader={async () => 'B의 값'} cache="allBuilds" deps={['recent', null, 'u-b', '']} />);
  expect(screen.getByText('불러오는 중…')).toBeDefined();
  expect(await screen.findByTestId('v')).toHaveTextContent('B의 값');
});

// ---------------- 쓰기 뒤 지우기 ----------------
const KEYS = ['champion|["Darius"]', 'matchup|["Darius","Quinn",null]', 'allBuilds|["recommended",null,null,""]', 'champions|[]'];
const seedAll = () => KEYS.forEach((k) => writeScreenCache(k, 1));
const left = () => KEYS.filter((k) => readScreenCache(k, 1e12) !== undefined);

test.each([
  ['빌드 숨김(hide_build)', () => { fakeLogin('u-op', { role: 'admin', level: 0 }); return hideBuild(102, '장난'); }],
  ['추천(vote_build)', () => { fakeLogin('u-old'); return voteBuild(102, 1); }],
  ['신뢰도 평가(rate_build, 090)', () => { fakeLogin('u-old'); return rateBuild(102, 40); }],
  ['차단', () => { fakeLogin('u-old'); return blockUser('u-old', 'u-102'); }],
  ['오류 신고', () => { fakeLogin('u-old'); return reportWiki({ counterId: 1, reason: 'wrong' }); }],
  ['빌드 링크', () => { fakeLogin('u-102', { influencer: 'creator' }); return setBuildLink(102, 'https://chzzk.naver.com/video/1').catch(() => {}); }],
  ['상대법 숨김', () => { fakeLogin('u-op', { role: 'admin', level: 0 }); return hideCounter(1, '사유'); }],
])('%s 뒤에는 챔피언·상대법·/builds 저장을 지운다 (챔피언 목록은 그대로)', async (_, act1) => {
  seedAll();
  await act1();
  expect(left()).toEqual(['champions|[]']);
});

test('빌드 저장(북마크) 뒤에는 상대법 저장만 지운다', async () => {
  fakeLogin('u-old');
  seedAll();
  await saveBuild(102).catch(() => {});
  expect(left()).not.toContain('matchup|["Darius","Quinn",null]');
  expect(left()).toContain('champion|["Darius"]');
});

test('invalidateScreenCache: 종류 앞부분이 정확히 같은 것만', () => {
  writeScreenCache('champion|a', 1); writeScreenCache('championMap|b', 2); writeScreenCache('champions|c', 3);
  invalidateScreenCache('champion');
  expect([readScreenCache('champion|a', 1e9), readScreenCache('championMap|b', 1e9), readScreenCache('champions|c', 1e9)]).toEqual([undefined, 2, 3]);
});

// ---------------- 실제 화면 ----------------
const MATCHUP = '/champion/Darius/counter/Quinn';
const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const logout = () => act(async () => { fakeState.session = null; fakeState.listeners.forEach((cb) => cb('SIGNED_OUT', null)); });

test('상대법: 다시 열면 저장된 화면으로 그린다 — 뒤에서 받기가 실패해도 본문 그대로·오류 상자 없음', async () => {
  start(MATCHUP);
  await screen.findByText(/퀸으로 다리우스 이기는 법/);
  cleanup();
  fakeState.error = 'boom'; // 이제부터 모든 조회 실패
  start(MATCHUP);
  await screen.findByText(/퀸으로 다리우스 이기는 법/);
  await flush(); await flush();
  expect(screen.getByText(/퀸으로 다리우스 이기는 법/)).toBeDefined();
  expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
});

test('상대법: 저장된 값으로 그린 뒤 뒤에서 받을 때 댓글 미리 받기를 하지 않는다(댓글 칸이 한 번만 묻는다), 저장값에는 미리 받기 약속이 없다', async () => {
  start(MATCHUP);
  await screen.findByText(/퀸으로 다리우스 이기는 법/);
  const key = screenCacheKeys().find((k) => k.startsWith('matchup|'));
  expect(readScreenCache(key, 1e9).preload).toBeNull();
  cleanup();
  const before = fakeState.queryLog.length;
  start(MATCHUP);
  await screen.findByText(/퀸으로 다리우스 이기는 법/);
  await flush(); await flush();
  const asked = fakeState.queryLog.slice(before).filter((q) => /doc_comments/.test(JSON.stringify(q)));
  expect(asked.length).toBeLessThanOrEqual(1);
});

test('같은 기기에서 운영진이 빌드를 숨기면 다시 열어도 그 빌드가 저장값으로 보이지 않는다', async () => {
  fakeLogin('u-op', { role: 'admin', level: 0 });
  start(`${MATCHUP}?build=102`);
  await screen.findByRole('article', { name: '빌드: 탑고수' });
  cleanup();
  await hideBuild(102, '장난');
  TABLES.builds.find((b) => b.id === 102).status = 'hidden'; // DB가 숨긴 결과 (가짜 DB는 호출만 적는다)
  const seen = [];
  const mo = new MutationObserver(() => { if (document.querySelector('[aria-label="빌드: 탑고수"]')) seen.push(true); });
  mo.observe(document.body, { subtree: true, childList: true });
  start(`${MATCHUP}?build=102`);
  expect(screen.queryByRole('article', { name: '빌드: 탑고수' })).toBeNull(); // 첫 그림에서도
  await screen.findByText(/퀸으로 다리우스 이기는 법/);
  expect(screen.queryByRole('article', { name: '빌드: 탑고수' })).toBeNull();
  mo.disconnect();
  expect(seen).toHaveLength(0); // 한 순간도 그려지지 않았다
  await flush();
  expect(screen.queryByRole('article', { name: '빌드: 탑고수' })).toBeNull();
});

test('차단한 사람의 빌드는 저장된 값으로 그려도 화면에서 걸러진다', async () => {
  fakeLogin('u-old');
  start(`${MATCHUP}?build=102`);
  await screen.findByRole('article', { name: '빌드: 탑고수' });
  cleanup();
  TABLES.user_blocks.push({ blocker_id: 'u-old', blocked_id: 'u-102' }); // 다른 기기에서 차단 (저장은 남아 있음)
  start(`${MATCHUP}?build=102`);
  await screen.findByText(/퀸으로 다리우스 이기는 법/);
  await waitFor(() => expect(screen.queryByRole('article', { name: '빌드: 탑고수' })).toBeNull());
});

test('사용자 A의 내 평가(090)가 사용자 B에게 보이지 않고, 로그아웃·계정 전환이면 저장을 전부 지운다', async () => {
  fakeLogin('u-old');
  start(`${MATCHUP}?build=102`);
  await screen.findByRole('article', { name: '빌드: 탑고수' });
  fireEvent.click(screen.getByRole('button', { name: '평가하기' }));
  fireEvent.change(screen.getByRole('slider'), { target: { value: '77' } });
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  expect(await screen.findByText('고치기')).toBeDefined();
  expect(document.querySelector('.trust-mine').textContent).toContain('내 평가 77');
  cleanup();
  start(`${MATCHUP}?build=102`); // A가 다시 열기 (평가 뒤 지웠으니 새로 받아 내 평가 그대로)
  await screen.findByRole('article', { name: '빌드: 탑고수' });
  await waitFor(() => expect(document.querySelector('.trust-mine')?.textContent).toContain('내 평가 77'));
  expect(screenCacheKeys().some((k) => k.includes('u-old'))).toBe(true);
  await logout();
  await waitFor(() => expect(screenCacheKeys().some((k) => k.includes('u-old'))).toBe(false)); // 로그아웃 뒤 다시 받은 비로그인 값만 남을 수 있다
  cleanup();
  fakeLogin('u-new');
  start(`${MATCHUP}?build=102`);
  await screen.findByRole('article', { name: '빌드: 탑고수' });
  expect(document.querySelector('.trust-mine')).toBeNull(); // B에게 A의 평가는 없다
});

test('계정 전환(A → B, 로그아웃 없이)도 저장을 전부 지운다', async () => {
  fakeLogin('u-old');
  start(MATCHUP);
  await screen.findByText(/퀸으로 다리우스 이기는 법/);
  expect(screenCacheKeys().some((k) => k.includes('u-old'))).toBe(true);
  await act(async () => { fakeLogin('u-new'); });
  await waitFor(() => expect(screenCacheKeys().some((k) => k.includes('u-old'))).toBe(false));
});

test('/builds: 다시 열면 로딩 없이, 뒤에서 받기가 실패해도 보던 목록 그대로 (api_error 없음)', async () => {
  const track = vi.spyOn(analytics, 'trackEvent');
  start('/builds');
  await waitFor(() => expect(document.querySelectorAll('.build-card').length).toBeGreaterThan(0));
  const n = document.querySelectorAll('.build-card').length;
  cleanup();
  fakeState.error = 'boom';
  start('/builds');
  await waitFor(() => expect(document.querySelectorAll('.build-card').length).toBe(n));
  await flush(); await flush();
  expect(document.querySelectorAll('.build-card').length).toBe(n);
  expect(screen.queryByRole('button', { name: /다시/ })).toBeNull();
  expect(track.mock.calls.filter(([name]) => name === 'api_error')).toHaveLength(0);
});

test('홈 챔피언 격자: 다시 열면 로딩 문구 없이 바로', async () => {
  start('/');
  await screen.findByRole('link', { name: '가렌' });
  expect(readScreenCache('champions|[]', SCREEN_CACHE_TTL.champions)).toBeDefined();
  cleanup();
  start('/');
  expect(screen.queryByText('불러오는 중…')).toBeNull(); // 챔피언 목록 로딩 문구 없이
  await screen.findByRole('link', { name: '가렌' });
});

// ---------------- 칭호 정보 (기기 저장) ----------------
const ROWS = [{ key: 'ltd_x', kind: 'limited', name: '한정판', icon: null, color: '#fff' }];

test('칭호 정보: 기기에 둔 값(버전·시각)으로 받기 전부터 배지, 뒤에서 받은 서버 값으로 바꿔 다시 저장', async () => {
  window.localStorage.setItem(TITLE_INFO_STORAGE_KEY, JSON.stringify({ v: 1, at: Date.now(), rows: ROWS }));
  const p = loadTitleInfo();
  expect(titleInfo('ltd_x')?.name).toBe('한정판'); // 받기 전부터
  await p;
  const server = await getPublicTitleInfo();
  const saved = JSON.parse(window.localStorage.getItem(TITLE_INFO_STORAGE_KEY));
  expect(saved.v).toBe(1);
  expect(saved.rows).toEqual(server);
  expect(titleInfo('ltd_x')).toEqual(server.find((r) => r.key === 'ltd_x') ?? null); // 서버에 없으면 더는 안 보인다
});

test('칭호 정보: 뒤에서 받기가 실패하면 기기에 둔 값 그대로', async () => {
  window.localStorage.setItem(TITLE_INFO_STORAGE_KEY, JSON.stringify({ v: 1, at: Date.now(), rows: ROWS }));
  vi.spyOn(rewards, 'getPublicTitleInfo').mockRejectedValue(new Error('network')); // 이번 받기만 실패
  await loadTitleInfo();
  expect(titleInfo('ltd_x')?.name).toBe('한정판');
});

test.each([
  ['버전이 다름', { v: 2, at: Date.now(), rows: ROWS }],
  ['24시간 지남', { v: 1, at: Date.now() - TITLE_INFO_KEEP_MS - 1, rows: ROWS }],
  ['모양이 이상함', { v: 1, at: Date.now(), rows: [{ key: 5 }] }],
])('칭호 정보 기기 저장을 쓰지 않는 경우: %s', (_, value) => {
  resetTitleInfo();
  window.localStorage.setItem(TITLE_INFO_STORAGE_KEY, JSON.stringify(value));
  loadTitleInfo();
  expect(titleInfo('ltd_x')).toBeNull();
  expect(window.localStorage.getItem(TITLE_INFO_STORAGE_KEY)).toBeNull(); // 버린다
});

test('정리: 사용자별 데이터 화면(알림·내 글·운영자)은 화면 기억을 쓰지 않는다', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const files = [...readdirSync('src/pages').map((f) => `src/pages/${f}`), ...readdirSync('src/pages/admin').map((f) => `src/pages/admin/${f}`), ...readdirSync('src/components').map((f) => `src/components/${f}`)]
    .filter((f) => /\.jsx$/.test(f));
  const using = files.filter((f) => /cache: '/.test(readFileSync(f, 'utf8'))).sort();
  expect(using).toEqual(['src/pages/AllBuilds.jsx', 'src/pages/Champion.jsx', 'src/pages/Home.jsx', 'src/pages/Matchup.jsx']);
  clearScreenCache();
});
