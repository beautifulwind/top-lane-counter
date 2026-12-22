// 6-153 작성 동선 — 스위치(WRITE_GATE_ENABLED) 꺼짐: 지금과 같은 로그인 벽 + 지금 켜지는 것(측정·안내·댓글 복귀)
// 켜진 상태는 writeGate153on.test.jsx (두 파일 모두 스위치 값을 테스트 안에서 고정한다 → 기본값을 바꿔도 둘 다 그대로 돈다)
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
// 6-153: 로그인 전 쓰기 화면은 스위치(WRITE_GATE_ENABLED)가 꺼진 동작으로 고정해 검사한다 — 켜진 동작은 writeGate153on.test.jsx
vi.mock('../lib/features', async (importOriginal) => ({ ...(await importOriginal()), WRITE_GATE_ENABLED: false }));
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { WRITE_GATE_ENABLED } from '../lib/features';
import { DRAFT_KEY, DRAFT_TTL_MS, clearDraft, fitDraft, readDraft, saveDraft } from '../lib/writeDraft';
import { authState, commentReturnPath, loginReturnHint } from '../lib/writeGate';
import { GA_EVENTS, deps, reportPageView, resetAnalyticsForTest, startAnalytics } from '../lib/analytics';
import { fakeFetch } from './fakeDdragon';
import { fakeDocComment, fakeGuestLogin, fakeLogin } from './fakeSupabase';

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); resetAnalyticsForTest(); window.localStorage.clear(); vi.restoreAllMocks(); });

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
const start = (path, state) => render(<MemoryRouter initialEntries={[state ? { pathname: path.split('?')[0], search: path.includes('?') ? `?${path.split('?')[1]}` : '', state } : path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const MATCHUP = '/champion/Darius/counter/Quinn';
const prodGa = () => {
  deps.prod = () => true; deps.host = () => 'top-lane-counter.pages.dev'; deps.origin = () => 'https://top-lane-counter.pages.dev';
  startAnalytics(); reportPageView({ pathname: '/', known: true, operator: false });
};
const sent = (name) => (window.dataLayer ?? []).map((a) => [...a]).filter((e) => e[0] === 'event' && e[1] === name).map((e) => e[2]);

test('이 파일은 꺼진 동작을 검사한다 (실제 기본값은 lib/features.js 한 줄)', () => {
  expect(WRITE_GATE_ENABLED).toBe(false);
  expect(readFileSync('src/lib/features.js', 'utf8')).toMatch(/^export const WRITE_GATE_ENABLED = (true|false);$/m);
});

test.each([`${MATCHUP}/build/new`, '/matchup/new?target=Darius', '/board/new'])('꺼짐: 로그인 전 %s → 지금처럼 로그인 화면, 「남겨 둡니다」 약속 없음, 저장 없음', async (path) => {
  start(path);
  expect(await screen.findByRole('heading', { name: '로그인 · 가입' })).toBeDefined();
  expect(where()).toBe('/login');
  expect(screen.getByText('로그인하면 쓰기 화면으로 바로 돌아옵니다. 처음이면 닉네임을 정한 뒤 돌아옵니다.')).toBeDefined();
  expect(document.body.textContent).not.toMatch(/남겨 두/);
  expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull();
});

test('꺼짐: 로그인한 회원의 새 빌드 화면은 지금과 같다 (버튼 글자·안내·복원 없음)', async () => {
  fakeLogin('u-old');
  saveDraft('new_build', 'Darius/Quinn', { value: { name: '남은 내용' } }); // 스위치가 꺼져 있으면 남은 게 있어도 채우지 않는다
  start(`${MATCHUP}/build/new`);
  await screen.findByRole('heading', { name: /새 빌드/ });
  expect(screen.getByRole('button', { name: '빌드 등록' })).toBeDefined();
  expect(screen.getByLabelText('빌드 이름 (선택)')).toHaveValue('');
  expect(document.body.textContent).not.toMatch(/남겨 두|로그인 전에 쓰던/);
});

test('꺼짐: 챔피언 화면이 비어 있을 때 로그인 전에는 지금처럼 [로그인하고 상대법 등록]', async () => {
  start('/champion/Garen');
  const link = await screen.findByRole('link', { name: '로그인하고 상대법 등록' });
  expect(link.getAttribute('href')).toBe('/login');
});

test('로그인 창 안내 문구(D): 쓰기 화면·댓글에서 왔을 때만, 스위치가 꺼져 있으면 남겨 둔다는 말은 하지 않는다', () => {
  expect(loginReturnHint('/matchup/new?target=Garen')).toMatch(/쓰기 화면으로 바로 돌아옵니다/);
  expect(loginReturnHint(`${MATCHUP}/build/new?from=3`)).toMatch(/쓰기 화면으로/);
  expect(loginReturnHint('/board/new')).toMatch(/쓰기 화면으로/);
  expect(loginReturnHint(`${MATCHUP}?build=3&focus=comments`)).toMatch(/보던 댓글 자리로/);
  expect(loginReturnHint(`${MATCHUP}/build/3/edit`)).toBeNull();
  expect(loginReturnHint('/me')).toBeNull();
  expect(loginReturnHint(undefined)).toBeNull();
  expect(loginReturnHint('/matchup/new', { draft: true, gateOn: false })).not.toMatch(/남겨/); // 꺼짐이면 draft 표시가 와도 약속하지 않음
  expect(loginReturnHint('/matchup/new', { draft: true, gateOn: true })).toMatch(/남겨 두었습니다/);
});

test('임시 저장 칸: 같은 화면만 읽고, 24시간이 지나면 지운다', () => {
  const now = 1_800_000_000_000;
  saveDraft('new_build', 'Darius/Quinn', { value: { name: 'a' }, difficulty: { laning: 3 } }, now);
  expect(readDraft('new_build', 'Darius/Quinn', now + 1000)).toEqual({ value: { name: 'a' }, difficulty: { laning: 3 } });
  expect(readDraft('new_build', 'Garen/Quinn', now)).toBeNull();
  expect(readDraft('new_matchup', 'Darius/Quinn', now)).toBeNull();
  expect(window.localStorage.getItem(DRAFT_KEY)).not.toBeNull(); // 다른 화면이면 지우지 않는다
  expect(readDraft('new_build', 'Darius/Quinn', now + DRAFT_TTL_MS + 1)).toBeNull();
  expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull();
  saveDraft('new_build', 'Darius/Quinn', { value: { name: 'a' } }, now);
  clearDraft();
  expect(readDraft('new_build', 'Darius/Quinn', now)).toBeNull();
  window.localStorage.setItem(DRAFT_KEY, '{망가진');
  expect(readDraft('new_build', 'Darius/Quinn', now)).toBeNull();
});

test('auth_state 값', () => {
  expect(authState({ status: 'signedOut' })).toBe('signed_out');
  expect(authState({ status: 'loading' })).toBeUndefined();
  expect(authState({ status: 'signedIn', profile: { is_guest: true } })).toBe('guest');
  expect(authState({ status: 'signedIn', profile: { is_guest: false }, user: {} })).toBe('member');
});

test('GA 허용 목록: 새 이벤트·변수 (기존 것은 그대로)', () => {
  expect(GA_EVENTS.build_start).toEqual(['form', 'champion', 'screen', 'auth_state']);
  expect(GA_EVENTS.login_start).toEqual(['method', 'screen', 'in_app']);
  expect(GA_EVENTS.login_wall_view).toEqual(['screen', 'in_app']);
  expect(GA_EVENTS.write_login_prompt).toEqual(['form', 'screen']);
  expect(GA_EVENTS.draft_restore).toEqual(['form', 'result', 'screen']);
  expect(GA_EVENTS.cta_click).toEqual(['cta', 'screen', 'destination', 'card_rank', 'matchup_pair']); // 6-169: 변수 추가(기존 cta·screen 그대로)
  expect(GA_EVENTS.build_submit).toEqual(['form', 'champion', 'screen']);
});

test('측정: 로그인 벽 in_app, 로그인 버튼 in_app, 새 빌드 화면 build_start의 auth_state', async () => {
  prodGa();
  start(`${MATCHUP}/build/new`);
  await screen.findByRole('heading', { name: '로그인 · 가입' });
  await waitFor(() => expect(sent('login_wall_view')).toEqual([expect.objectContaining({ screen: `${MATCHUP}/build/new`, in_app: 'false' })]));
  for (const b of screen.getAllByRole('button', { name: /시작하기/ })) expect(b.dataset.gaInApp).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: '비회원으로 시작하기' }));
  expect(sent('login_start')).toEqual([expect.objectContaining({ method: 'guest', in_app: 'false' })]);
  cleanup();
  fakeLogin('u-old');
  start(`${MATCHUP}/build/new`);
  await screen.findByRole('heading', { name: /새 빌드/ });
  await waitFor(() => expect(sent('build_start')).toEqual([expect.objectContaining({ form: 'new_build', auth_state: 'member', champion: 'Darius' })]));
  cleanup();
  fakeGuestLogin('g-1', { nickname: '손님' });
  start(`${MATCHUP}/build/new`);
  await screen.findByRole('heading', { name: /새 빌드/ });
  await waitFor(() => expect(sent('build_start').at(-1)).toEqual(expect.objectContaining({ auth_state: 'guest' })));
});

test('측정: 쓰기 진입 버튼 cta_click 새 값 3개', async () => {
  fakeLogin('u-old');
  start(MATCHUP);
  const add = await screen.findByRole('link', { name: '+ 새 빌드' });
  expect(add.dataset).toEqual(expect.objectContaining({ gaClick: 'cta_click', gaCta: 'matchup_new_build' }));
  cleanup();
  start('/champion/Darius');
  const reg = await screen.findByRole('link', { name: '+ 상대법 등록' });
  expect(reg.dataset).toEqual(expect.objectContaining({ gaClick: 'cta_click', gaCta: 'champion_new_matchup' }));
  cleanup();
  start('/board');
  const write = await screen.findByRole('link', { name: /글쓰기/ });
  expect(write.dataset).toEqual(expect.objectContaining({ gaClick: 'cta_click', gaCta: 'board_write' }));
  const src = readFileSync('src/pages/Champion.jsx', 'utf8');
  expect(src.match(/data-ga-cta="champion_new_matchup"/g)).toHaveLength(3); // 비었을 때(로그인 전·후)와 목록 아래
  expect(readFileSync('src/pages/Matchup.jsx', 'utf8').match(/data-ga-cta="matchup_new_build"/g)).toHaveLength(2); // 빌드 없음·탭 줄
});

test('(B) 댓글 로그인 복귀: 보던 빌드(?build=)와 댓글 칸(focus)까지 넘기고, 돌아오면 댓글 칸으로 옮긴 뒤 주소에서 focus를 뺀다', async () => {
  expect(commentReturnPath(MATCHUP, '?build=103', 'comments')).toBe(`${MATCHUP}?build=103&focus=comments`);
  expect(commentReturnPath('/board/1', '', 'comments')).toBe('/board/1?focus=comments');
  fakeDocComment(1, { counter_id: 1 });
  start(`${MATCHUP}?build=103`);
  const login = await screen.findByRole('link', { name: '로그인' });
  fireEvent.click(login);
  expect(await screen.findByText('로그인하면 보던 댓글 자리로 돌아옵니다. 처음이면 닉네임을 정한 뒤 돌아옵니다.')).toBeDefined();
  cleanup();
  const scrolled = vi.fn();
  Element.prototype.scrollIntoView = scrolled;
  fakeLogin('u-old');
  start(`${MATCHUP}?build=103&focus=comments`, { done: '안내' });
  await vi.waitFor(() => expect(where()).toBe(`${MATCHUP}?build=103`));
  expect(scrolled.mock.contexts.some((el) => el.id === 'comments')).toBe(true);
  delete Element.prototype.scrollIntoView;
});

test('지키는 것: 로그인·비회원·Turnstile 흐름 코드, 서비스 워커는 그대로', () => {
  const login = readFileSync('src/pages/Login.jsx', 'utf8');
  expect(login).toContain('if (await signIn(provider, from)) setBusy(null);');
  expect(login).toContain('await signInAsGuest(token);');
  expect(login).toContain("navigate('/welcome', { replace: true, state: { from, steps: location.state?.steps } });"); // 리뷰 반영: 몇 걸음 왔는지(steps)도 넘긴다
  expect(readFileSync('public/sw.js', 'utf8')).not.toMatch(/writeDraft|tlc\.writeDraft/);
});

test('남은 값 맞추기: 양식에 있는 칸·같은 종류만, 묶음은 안쪽까지, null 칸은 그대로 받는다', () => {
  const shape = { name: '', items: [], notes: { 1: '', 2: '' }, max: null };
  expect(fitDraft(shape, { name: 'a', items: ['x'], notes: { 1: '1렙', 2: 5, 9: '없는 칸' }, max: 'Q', extra: 'x' }))
    .toEqual({ name: 'a', items: ['x'], notes: { 1: '1렙', 2: '' }, max: 'Q' });
  expect(fitDraft(shape, { name: 3, items: 'x', notes: '망가짐' })).toEqual(shape);
  expect(fitDraft(shape, null)).toEqual(shape);
});
