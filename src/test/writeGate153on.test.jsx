// 6-153 작성 동선 — 스위치(WRITE_GATE_ENABLED) 켜짐: 빌드·상대법 쓰기만 로그인 전에 열고, [등록] 때 로그인 + 임시 저장·복원
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
vi.mock('../lib/features', async (importOriginal) => ({ ...(await importOriginal()), WRITE_GATE_ENABLED: true }));
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { DRAFT_KEY, readDraft, saveDraft } from '../lib/writeDraft';
import { deps, reportPageView, resetAnalyticsForTest, startAnalytics } from '../lib/analytics';
import { fakeFetch } from './fakeDdragon';
import { fakeGuestLogin, fakeLogin, fakeState } from './fakeSupabase';
import { WIKI_PAYLOAD, fillWikiBuild } from './buildHelpers';

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  deps.prod = () => true; deps.host = () => 'top-lane-counter.pages.dev'; deps.origin = () => 'https://top-lane-counter.pages.dev';
  startAnalytics(); reportPageView({ pathname: '/', known: true, operator: false });
});
afterEach(() => { cleanup(); resetAnalyticsForTest(); window.localStorage.clear(); vi.restoreAllMocks(); });

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const MATCHUP = '/champion/Darius/counter/Quinn';
const NEW_BUILD = `${MATCHUP}/build/new`;
const sent = (name) => (window.dataLayer ?? []).map((a) => [...a]).filter((e) => e[0] === 'event' && e[1] === name).map((e) => e[2]);
const rpc = (name) => fakeState.rpcCalls.filter((c) => c.name === name);

/** 로그인 전에 새 빌드를 다 쓰고 [로그인하고 빌드 등록]까지 */
async function writeSignedOut() {
  start(NEW_BUILD);
  await screen.findByRole('heading', { name: /새 빌드/ });
  fillWikiBuild({ name: '로그인 전 빌드' });
  fireEvent.click(screen.getByRole('button', { name: '로그인하고 빌드 등록' }));
  await screen.findByRole('heading', { name: '로그인 · 가입' });
}

test('켜짐: 로그인 전에도 새 빌드 화면이 열리고, 등록할 때 로그인한다는 안내와 버튼', async () => {
  start(NEW_BUILD);
  await screen.findByRole('heading', { name: /새 빌드/ });
  expect(where()).toBe(NEW_BUILD);
  expect(screen.getByRole('button', { name: '로그인하고 빌드 등록' })).toBeDefined();
  expect(screen.getByText(/등록할 때 로그인합니다\. 쓴 내용은 이 기기에 남겨 두고/)).toBeDefined();
  await waitFor(() => expect(sent('build_start')).toEqual([expect.objectContaining({ form: 'new_build', auth_state: 'signed_out' })]));
});

test('켜짐: 덜 쓰면 로그인으로 보내지 않고 이유를 보여 준다 (남기지도 않음)', async () => {
  start(NEW_BUILD);
  await screen.findByRole('heading', { name: /새 빌드/ });
  fireEvent.click(screen.getByRole('button', { name: '로그인하고 빌드 등록' }));
  expect(screen.getByRole('alert')).toHaveTextContent('한 줄 요약을 적어 주세요.');
  expect(where()).toBe(NEW_BUILD);
  expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull();
});

test('켜짐: [등록] → 내용을 남기고 로그인 화면(남겨 뒀다는 안내) → 로그인하고 돌아오면 채워 두고 → 다시 [빌드 등록]으로 등록, 남긴 것은 지운다', async () => {
  await writeSignedOut();
  expect(rpc('create_build')).toEqual([]); // 로그인 전에는 서버에 아무것도 보내지 않는다
  expect(readDraft('new_build', 'Darius/Quinn').value.name).toBe('로그인 전 빌드');
  expect(screen.getByText('쓴 내용은 이 기기에 남겨 두었습니다. 로그인하면 같은 화면에서 이어서 등록할 수 있습니다.')).toBeDefined();
  expect(sent('write_login_prompt')).toEqual([expect.objectContaining({ form: 'new_build' })]);
  await waitFor(() => expect(sent('login_wall_view')).toEqual([expect.objectContaining({ screen: NEW_BUILD, in_app: 'false' })]));
  cleanup();

  fakeLogin('u-old'); // 구글·카카오에서 돌아온 상태 (signIn(provider, from)의 from = 이 화면)
  start(NEW_BUILD);
  expect(await screen.findByText('로그인 전에 쓰던 내용을 채웠습니다. 확인하고 다시 [빌드 등록]을 눌러 주세요.')).toBeDefined();
  expect(screen.getByLabelText('빌드 이름 (선택)')).toHaveValue('로그인 전 빌드');
  await waitFor(() => expect(sent('draft_restore')).toEqual([expect.objectContaining({ form: 'new_build', result: 'restored' })]));
  expect(rpc('create_build')).toEqual([]); // 자동으로 등록하지 않는다
  fireEvent.click(screen.getByRole('button', { name: '빌드 등록' }));
  await vi.waitFor(() => expect(where()).toMatch(new RegExp(`^${MATCHUP}\\?build=\\d+$`)));
  expect(rpc('create_build').map((c) => c.args)).toEqual([{ p_counter: 1, p_build: WIKI_PAYLOAD({ name: '로그인 전 빌드' }) }]);
  expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull();
});

test('켜짐: [지우고 새로 쓰기]는 빈 칸으로 되돌리고 남긴 것을 지운다', async () => {
  await writeSignedOut();
  cleanup();
  fakeLogin('u-old');
  start(NEW_BUILD);
  fireEvent.click(await screen.findByRole('button', { name: '지우고 새로 쓰기' }));
  expect(screen.getByLabelText('빌드 이름 (선택)')).toHaveValue('');
  expect(screen.queryByText(/로그인 전에 쓰던 내용/)).toBeNull();
  expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull();
  expect(sent('draft_restore').map((e) => e.result)).toEqual(['restored', 'discarded']);
});

test('켜짐: 비회원으로 시작해 돌아와도 채워진다', async () => {
  await writeSignedOut();
  cleanup();
  fakeGuestLogin('g-1', { nickname: '손님' }); // [비회원으로 시작] → 닉네임 → 원래 화면 (Login·Welcome 흐름은 그대로)
  start(NEW_BUILD);
  expect(await screen.findByText(/로그인 전에 쓰던 내용을 채웠습니다/)).toBeDefined();
  expect(screen.getByLabelText('빌드 이름 (선택)')).toHaveValue('로그인 전 빌드');
});

test('켜짐: 닉네임이 없는 회원은 지금처럼 먼저 닉네임 정하기로, 남긴 내용은 그대로 둔다', async () => {
  await writeSignedOut();
  cleanup();
  fakeLogin('u-brand-new'); // 닉네임 없음
  start(NEW_BUILD);
  await vi.waitFor(() => expect(where()).toBe('/welcome'));
  expect(readDraft('new_build', 'Darius/Quinn')).not.toBeNull();
});

test('켜짐: 다른 상대법의 새 빌드 화면에는 채우지 않는다', async () => {
  saveDraft('new_build', 'Garen/Quinn', { value: { name: '다른 화면' } });
  fakeLogin('u-old');
  start(NEW_BUILD);
  await screen.findByRole('heading', { name: /새 빌드/ });
  expect(screen.getByLabelText('빌드 이름 (선택)')).toHaveValue('');
  expect(screen.queryByText(/로그인 전에 쓰던 내용/)).toBeNull();
});

test('켜짐: 새 상대법도 로그인 전에 열리고, [등록] 때 그 두 챔피언 칸으로 남긴다', async () => {
  start('/matchup/new?target=Darius&mine=Garen');
  await screen.findByRole('heading', { name: '새 상대법 등록' });
  fillWikiBuild();
  fireEvent.click(screen.getByRole('button', { name: '로그인하고 상대법 등록' }));
  await screen.findByRole('heading', { name: '로그인 · 가입' });
  expect(readDraft('new_matchup', 'Darius/Garen')).not.toBeNull();
  expect(rpc('create_matchup')).toEqual([]);
});

test('켜짐: 챔피언 화면이 비어 있으면 로그인 전에도 바로 [+ 상대법 등록]', async () => {
  start('/champion/Garen');
  const link = await screen.findByRole('link', { name: '+ 상대법 등록' });
  expect(link.getAttribute('href')).toBe('/matchup/new?target=Garen');
});

test('켜짐이어도 게시판 글쓰기는 그대로 로그인 벽 (남겨 둔다는 약속 없음)', async () => {
  start('/board/new');
  await screen.findByRole('heading', { name: '로그인 · 가입' });
  expect(where()).toBe('/login');
  expect(document.body.textContent).not.toMatch(/남겨 두/);
});

test('켜짐이어도 빌드 고치기 화면은 로그인한 사람만', async () => {
  start(`${MATCHUP}/build/103/edit`);
  await screen.findByRole('heading', { name: '로그인 · 가입' });
});

test('켜짐: 예전 모양으로 남은 값(칸 일부만)이어도 화면이 깨지지 않고 있는 칸만 채운다', async () => {
  saveDraft('new_build', 'Darius/Quinn', { value: { name: '예전 모양', summary: '요약만' } });
  fakeLogin('u-old');
  start(NEW_BUILD);
  expect(await screen.findByText(/로그인 전에 쓰던 내용을 채웠습니다/)).toBeDefined();
  expect(screen.getByLabelText('빌드 이름 (선택)')).toHaveValue('예전 모양');
  expect(screen.getByLabelText('1레벨 (필수)')).toHaveValue('');
});
