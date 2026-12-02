// SPEC 6-136: GA 이벤트 — 허용 목록·값 검사, 검색어 미전송, 끔·/admin·운영자·개발 환경 차단, screen_leave 중복 방지, 위임 클릭, GA 실패 시 정상
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import {
  GA_EVENTS, classifyError, classifyHost, deps, firstSegment, reportPageView, resetAnalyticsForTest, setAnalyticsOn, startAnalytics, trackEvent,
} from '../lib/analytics';
import { fakeFetch } from './fakeDdragon';
import { fakeLogin } from './fakeSupabase';

const prod = () => { deps.prod = () => true; deps.host = () => 'top-lane-counter.pages.dev'; deps.origin = () => 'https://top-lane-counter.pages.dev'; };
const sent = (name) => (window.dataLayer ?? []).map((a) => [...a]).filter((e) => e[0] === 'event' && (!name || e[1] === name)).map((e) => ({ name: e[1], ...e[2] }));
const scripts = () => [...document.head.querySelectorAll('script[src*="googletagmanager"]')];
const ready = () => { prod(); startAnalytics(); reportPageView({ pathname: '/', known: true, operator: false }); };

beforeEach(() => {
  resetAnalyticsForTest(); window.localStorage.clear(); window.sessionStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); scripts().forEach((s) => s.remove()); resetAnalyticsForTest(); window.localStorage.clear(); vi.restoreAllMocks(); vi.useRealTimers(); });

test('허용 목록: 모르는 이벤트·변수는 버리고, 모든 이벤트에 access_env', () => {
  ready();
  expect(trackEvent('hacked_event', { a: 1 })).toBe(false);
  expect(trackEvent('champion_select', { champion: 'Garen', click_source: '/', nickname: '홍길동', user_id: 'x', email: 'a@b.c' })).toBe(true);
  const [e] = sent('champion_select');
  expect(e).toEqual({ name: 'champion_select', champion: 'Garen', click_source: '/', access_env: 'web' });
  Object.keys(GA_EVENTS).forEach((n) => { expect(n.length).toBeLessThanOrEqual(40); expect(n).toMatch(/^[a-z]+(_[a-z]+)*$/); });
  Object.values(GA_EVENTS).forEach((p) => expect(p.length).toBeLessThanOrEqual(24)); // + access_env ≤ 25
  const all = JSON.stringify(Object.values(GA_EVENTS));
  expect(all).not.toMatch(/user_id|nickname|email|query"|text|comment/);
});

test('값 검사: uuid·이메일 모양·100자 초과·한글 글·긴 글은 변수를 버린다', () => {
  ready();
  trackEvent('champion_select', { champion: '4d5eb179-b703-4b3a-b603-4742259dfbb8', click_source: 'a@b.com' });
  trackEvent('matchup_open', { champion: 'Garen', counter: 'x'.repeat(101), click_source: '내가 쓴 글' });
  trackEvent('tab_change', { tab: 'builds', screen: '/u/4d5eb179-b703-4b3a-b603-4742259dfbb8' });
  trackEvent('search_use', { screen: '/', query_length: 3, result_count: 7, query: '가렌' });
  const events = sent();
  expect(events.find((e) => e.name === 'champion_select')).toEqual({ name: 'champion_select', access_env: 'web' });
  expect(events.find((e) => e.name === 'matchup_open')).toEqual({ name: 'matchup_open', champion: 'Garen', access_env: 'web' });
  expect(events.find((e) => e.name === 'tab_change').screen).toBe('/u/:id');
  expect(events.find((e) => e.name === 'search_use')).toEqual({ name: 'search_use', screen: '/', query_length: 3, result_count: 7, access_env: 'web' });
  expect(JSON.stringify(events)).not.toMatch(/4d5eb179|@|가렌|내가 쓴/);
});

test('개발 환경·끔·/admin·운영자 모드·로그인 확인 전에는 하나도 안 보낸다', () => {
  expect(trackEvent('logout')).toBe(false); // 개발(PROD 아님)
  ready();
  expect(trackEvent('logout')).toBe(true);
  reportPageView({ pathname: '/admin/members', known: true, operator: false });
  expect(trackEvent('logout')).toBe(false);
  reportPageView({ pathname: '/', known: true, operator: true });
  expect(trackEvent('logout')).toBe(false);
  reportPageView({ pathname: '/', known: false, operator: false });
  expect(trackEvent('logout')).toBe(false); // 확인 전: 모아 두기만 한다
  expect(sent('logout')).toHaveLength(1);
  reportPageView({ pathname: '/', known: true, operator: false });
  expect(sent('logout')).toHaveLength(2); // 일반 방문자로 확인되어 보냄
  expect(trackEvent('logout')).toBe(true);
  setAnalyticsOn(false);
  expect(trackEvent('logout')).toBe(false);
  expect(sent('logout')).toHaveLength(3);
});

test('로그인 확인 전에 모아 둔 이벤트는 운영자·/admin으로 확인되면 버린다', () => {
  ready();
  reportPageView({ pathname: '/', known: false, operator: false });
  trackEvent('logout');
  reportPageView({ pathname: '/', known: true, operator: true });
  reportPageView({ pathname: '/', known: true, operator: false });
  expect(sent('logout')).toHaveLength(0);
});

test('screen_leave: 화면을 옮기면 한 번, pagehide·hidden이 겹쳐도 같은 화면에서 두 번 안 보낸다', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  ready();
  vi.setSystemTime(Date.now() + 12000);
  reportPageView({ pathname: '/champion/Garen', known: true, operator: false });
  const first = sent('screen_leave');
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({ screen: '/', engaged_seconds: 12, max_scroll_pct: 100, transport_type: 'beacon', access_env: 'web' });
  window.dispatchEvent(new Event('pagehide'));
  window.dispatchEvent(new Event('pagehide'));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(sent('screen_leave')).toHaveLength(2); // 새 화면 /champion/Garen 한 번
  expect(sent('screen_leave')[1].screen).toBe('/champion/Garen');
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('pagehide'));
  delete document.visibilityState;
  expect(sent('screen_leave')).toHaveLength(2);
});

test('오류 분류·바깥 링크 분류·경로 첫 칸: 글은 새지 않는다', () => {
  expect(classifyError(new Error('TypeError: Failed to fetch'))).toBe('network');
  expect(classifyError({ message: 'JWT expired' })).toBe('auth');
  expect(classifyError(new Error('홍길동 님의 비밀 메시지'))).toBe('other');
  expect(classifyHost('www.youtube.com')).toBe('youtube');
  expect(classifyHost('play.google.com')).toBe('google_play');
  expect(classifyHost('evil.example')).toBe('other');
  expect(firstSegment('/가렌-사랑해/abc')).toBe('/:other');
  expect(firstSegment('/foo@bar.com/x')).toBe('/:other');
  expect(firstSegment('/abc/def')).toBe('/abc');
});

test('클릭 위임: 챔피언·상대법 링크, 바깥 사이트, 탭, 속성(data-ga-click)', () => {
  ready();
  document.body.insertAdjacentHTML('beforeend', `<div id="t">
    <a id="c" href="/champion/Garen">가렌</a><a id="m" href="/champion/Garen/counter/Aatrox">상대법</a>
    <a id="o" href="https://www.instagram.com/x" target="_blank">인스타</a><a id="x" class="ext-link" href="https://youtube.com/@a">외부</a>
    <button id="tab" role="tab" id="ft-list">탭</button><button id="d" data-ga-click="pagination" data-ga-page-number="3">3</button></div>`);
  document.querySelectorAll('#t a').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
  ['c', 'm', 'o', 'x', 'tab', 'd'].forEach((id) => fireEvent.click(document.getElementById(id)));
  expect(sent('champion_select')[0]).toMatchObject({ champion: 'Garen', click_source: '/' });
  expect(sent('matchup_open')[0]).toMatchObject({ champion: 'Garen', counter: 'Aatrox' });
  expect(sent('outbound_click')).toHaveLength(1); // ext-link는 확인 창의 [이동]에서 센다
  expect(sent('outbound_click')[0].target).toBe('instagram');
  expect(sent('tab_change')[0].tab).toBe('tab');
  expect(sent('pagination')[0].page_number).toBe(3);
  document.getElementById('t').remove();
});

test('검색: 검색어 글은 이벤트에 없고 글자 수·결과 수만, 결과 없으면 search_empty', async () => {
  ready();
  render(<MemoryRouter initialEntries={['/']}><AppRoutes /></MemoryRouter>);
  const input = await screen.findByRole('combobox');
  fireEvent.change(input, { target: { value: 'ㅋㅋㅋㅋㅋ없는챔프' } });
  await waitFor(() => expect(sent('search_use')).toHaveLength(1), { timeout: 4000 });
  const e = sent('search_use')[0];
  expect(e).toMatchObject({ screen: '/', query_length: 'ㅋㅋㅋㅋㅋ없는챔프'.length, access_env: 'web' });
  expect(typeof e.result_count).toBe('number');
  expect(JSON.stringify(sent())).not.toContain('없는챔프');
});

test('GA를 못 불러와도 화면은 정상: 이벤트 호출이 던지지 않는다', async () => {
  ready();
  window.gtag = () => { throw new Error('blocked'); };
  expect(() => trackEvent('logout')).not.toThrow();
  render(<MemoryRouter initialEntries={['/nothing-here']}><AppRoutes /></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: '문서를 찾을 수 없습니다' })).toBeTruthy();
});

test('없는 주소: not_found_view는 첫 칸만, 개인 페이지 없음은 /u/:id', async () => {
  ready();
  render(<MemoryRouter initialEntries={['/가렌사랑해/abc']}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('heading', { name: '문서를 찾을 수 없습니다' });
  await waitFor(() => expect(sent('not_found_view')).toHaveLength(1));
  expect(sent('not_found_view')[0].view_path).toBe('/:other');
  cleanup();
  render(<MemoryRouter initialEntries={['/u/nobody']}><AppRoutes /></MemoryRouter>);
  await screen.findByText('아직 공개된 페이지가 없습니다');
  await waitFor(() => expect(sent('not_found_view').map((e) => e.view_path)).toContain('/u/:id'));
});

test('방침·약관 열람, 로그인 벽, 로그인 시작·끝', async () => {
  ready();
  render(<MemoryRouter initialEntries={['/privacy']}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  await waitFor(() => expect(sent('policy_view').map((e) => e.doc)).toEqual(['privacy']));
  cleanup();
  render(<MemoryRouter initialEntries={[{ pathname: '/login', state: { from: '/me/settings?x=1' } }]}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('heading', { name: '로그인 · 가입' });
  await waitFor(() => expect(sent('login_wall_view')).toHaveLength(1));
  expect(sent('login_wall_view')[0].screen).toBe('/me/settings');
  fireEvent.click(screen.getByRole('button', { name: /구글/ }));
  expect(sent('login_start')[0].method).toBe('google');
  expect(window.sessionStorage.getItem('tlc.ga.loginMethod')).toBe('google');
});

test('로그인이 끝나 돌아오면 login_complete 한 번(방식만), 운영자는 안 보냄', async () => {
  ready();
  window.sessionStorage.setItem('tlc.ga.loginMethod', 'google');
  fakeLogin('u-old');
  render(<MemoryRouter initialEntries={['/']}><AppRoutes /></MemoryRouter>);
  await waitFor(() => expect(sent('login_complete')).toHaveLength(1));
  expect(sent('login_complete')[0]).toEqual({ name: 'login_complete', method: 'google', access_env: 'web' });
  expect(window.sessionStorage.getItem('tlc.ga.loginMethod')).toBeNull();
  expect(JSON.stringify(sent())).not.toMatch(/u-old/);
});

test('방침: 이용 분석 행에 화면 이동 경로·클릭·검색어 미전송이 적혀 있다', async () => {
  render(<MemoryRouter initialEntries={['/privacy']}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const t = document.querySelector('article.legal').textContent.replace(/\s+/g, ' ');
  expect(t).toContain('방문한 화면과 화면 이동 경로');
  expect(t).toContain('클릭과 중요한 동작');
  expect(t).toContain('검색어·작성한 글·댓글·닉네임 같은 입력 내용은 보내지 않습니다');
  expect(t).toContain('회원 번호·닉네임·이메일은 보내지 않으며, 사이트 계정 정보와 연결하지 않습니다');
});
