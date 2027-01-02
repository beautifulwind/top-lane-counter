// SPEC 6-203 (1.6 패치) 상대법 요청 — 2단계 웹 화면. 092는 운영 DB에 아직 없으므로 가짜 응답(fakeSupabase requestRpc)으로 시험한다.
// 홈 섹션(버튼 3상태·0개 한 줄·더보기·전체 보기), 아직 없는 상대법·빌드 0개 상대법의 요청 버튼(요청 전·후·취소·막힘),
// /requests(탭·요청하기·이미 빌드 있음·신고 시트·내 요청·접힘), 알림 두 종류, 알림 설정 줄, 운영자 관리, 092 전 DB에서 조용히 숨김, Edge Function 문구.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeBuild, fakeGuestLogin, fakeLogin, fakeRequests, fakeRequestsMissing, fakeState } from './fakeSupabase';
import { HOME_SECTIONS } from '../lib/homeLayout';
import { REQ_TEXT, requestDay, requestMeta, waitingText } from '../lib/requests';
import { REQUESTS_NOT_READY, isMissingRequests } from '../api/requests';
import { REQUEST_SOLVED_TITLE, describeNotification } from '../lib/notifications';
import { PUSH_DEFAULTS } from '../api/push';
import { reasonsText } from '../components/RequestAdmin';
import { REQUEST_SOLVED_TITLE as EDGE_TITLE, describePush, loadChampionNames } from '../../supabase/functions/web-push/index.ts';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const calls = (name) => fakeState.rpcCalls.filter((c) => c.name === name).map((c) => c.args);
const asMember = (id = 'u-1', nickname = '탑고수') => fakeLogin(id, { nickname });
const asOperator = () => fakeLogin('u-op', { nickname: '영자', role: 'admin', level: 0, main_title: null });
const homeSection = () => screen.findByRole('region', { name: /고수를 기다리는 상대법/ });
const rows = (root) => [...root.querySelectorAll('li.req-row')];
const MISSING = '/matchup/missing?target=Darius&mine=Garen';
const ZERO = '/champion/Darius/counter/Garen';
/** 빌드 0개 상대법 (다리우스 vs 가렌) */
const zeroBuildMatchup = () => TABLES.counters.push({
  id: 3, target_champion: 'Darius', counter_champion: 'Garen', sort_order: 2, status: 'approved',
  matchup_docs: { counter_id: 3, summary: '가렌 요약', level_notes: {}, lane_cautions: '', updated_at: null, revision_id: 9 },
});

// ---------------- 규칙 ----------------

test('규칙: 「N명이 기다려요」, 「12월 3일 요청」(한국 시간), 줄 둘째 줄, 092 전 DB 알아보기', () => {
  expect(waitingText(3)).toBe('3명이 기다려요');
  expect(requestDay('2026-12-02T16:30:00Z')).toBe('12월 3일 요청'); // 한국 시간 12월 3일 01:30
  expect(requestDay(null)).toBe('');
  expect(requestMeta({ waiting: 3, createdAt: '2026-12-03T03:00:00Z' })).toBe('3명이 기다려요 · 12월 3일 요청');
  expect(isMissingRequests({ code: 'PGRST202', message: 'Could not find the function public.build_requests_page in the schema cache' })).toBe(true);
  expect(isMissingRequests({ code: '42883', message: 'function public.request_build(text, text) does not exist' })).toBe(true);
  expect(isMissingRequests({ code: '42501', message: 'permission denied for function request_build' })).toBe(false);
  expect(isMissingRequests({ code: 'PGRST202', message: 'Could not find the function public.rate_build' })).toBe(false);
  expect(HOME_SECTIONS.indexOf('requests')).toBe(2); // [6-214] 허브·제목 줄 다음 (허브가 맨 위)
});

// ---------------- 홈 섹션 ----------------

test('홈 맨 위: 제목 「고수를 기다리는 상대법 N」 + 「전체 보기 ›」, 줄 5개(오래 기다린 것 위), 버튼 3상태 — [나도 필요해요]·「요청함 ✓」', async () => {
  fakeRequests([
    { id: 1, target: 'Darius', mine: 'Garen', day: 1, members: ['u-2', 'u-3'] },
    { id: 2, target: 'Darius', mine: 'Teemo', day: 2, members: ['u-1'] },
    { id: 3, target: 'Quinn', mine: 'Garen', day: 3, members: ['u-2'] },
  ]);
  asMember();
  start('/');
  const sec = await homeSection();
  const h2 = within(sec).getByRole('heading', { level: 2 });
  expect(h2.textContent).toMatch(/고수를 기다리는 상대법\s*3$/);
  expect(within(sec).getByRole('link', { name: '전체 보기 ›' }).getAttribute('href')).toBe('/requests');
  await waitFor(() => expect(rows(sec)).toHaveLength(3));
  expect(rows(sec).map((r) => r.querySelector('.req-pair').textContent)).toEqual(['가렌 vs 다리우스', '티모 vs 다리우스', '가렌 vs 퀸']);
  expect(rows(sec)[0].querySelector('.req-meta').textContent).toBe('2명이 기다려요 · 12월 1일 요청');
  expect(within(rows(sec)[0]).getByRole('button', { name: REQ_TEXT.join })).toBeDefined();
  expect(within(rows(sec)[1]).getByRole('button', { name: REQ_TEXT.joined })).toBeDefined();
  // 홈 맨 위: 「내 챔피언으로 탑 단골 이기기」보다 앞
  const vs = document.querySelector('.rg-regulars');
  expect(sec.compareDocumentPosition(vs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // [나도 필요해요] → 「요청함 ✓」, 기다리는 수 +1
  fireEvent.click(within(rows(sec)[0]).getByRole('button', { name: REQ_TEXT.join }));
  expect(await within(rows(sec)[0]).findByRole('button', { name: REQ_TEXT.joined })).toBeDefined();
  expect(rows(sec)[0].querySelector('.req-meta').textContent).toMatch(/^3명이 기다려요/);
  expect(calls('request_build')).toEqual([{ p_target: 'Darius', p_mine: 'Garen' }]);
  // 줄을 누르면 그 쌍으로 (상대법이 없으면 안내 화면)
  expect(rows(sec)[0].querySelector('a.req-main').getAttribute('href')).toBe(MISSING);
});

test('홈: 비로그인이 [나도 필요해요]를 누르면 로그인 화면(돌아올 주소 = 홈)으로, 요청은 보내지 않는다', async () => {
  fakeRequests([{ id: 1, target: 'Darius', mine: 'Garen', members: ['u-2'] }]);
  start('/');
  const sec = await homeSection();
  await waitFor(() => expect(rows(sec)).toHaveLength(1));
  fireEvent.click(within(sec).getByRole('button', { name: REQ_TEXT.join }));
  expect(await screen.findByRole('heading', { name: '로그인 · 가입' })).toBeDefined();
  expect(calls('request_build')).toEqual([]);
});

test('홈: 「요청함 ✓」을 누르면 「요청을 취소할까요?」 → [취소하기] → cancel_build_request, 마지막 사람이면 줄이 사라진다', async () => {
  fakeRequests([{ id: 7, target: 'Darius', mine: 'Garen', members: ['u-1'] }, { id: 8, target: 'Quinn', mine: 'Garen', members: ['u-2'] }]);
  asMember();
  start('/');
  const sec = await homeSection();
  await waitFor(() => expect(rows(sec)).toHaveLength(2));
  fireEvent.click(within(rows(sec)[0]).getByRole('button', { name: REQ_TEXT.joined }));
  expect(within(sec).getByText(REQ_TEXT.confirmCancel)).toBeDefined();
  fireEvent.click(within(sec).getByRole('button', { name: REQ_TEXT.confirmNo })); // 그대로 두기
  expect(within(rows(sec)[0]).getByRole('button', { name: REQ_TEXT.joined })).toBeDefined();
  fireEvent.click(within(rows(sec)[0]).getByRole('button', { name: REQ_TEXT.joined }));
  fireEvent.click(within(sec).getByRole('button', { name: REQ_TEXT.confirmYes }));
  await waitFor(() => expect(rows(sec)).toHaveLength(1));
  expect(calls('cancel_build_request')).toEqual([{ p_request: 7 }]);
  expect(within(sec).getByRole('heading', { level: 2 }).textContent).toMatch(/1$/);
});

test('홈: 6개 이상이면 [더보기] → 5개씩 더, 다 펼치면 [접기] → 5개로', async () => {
  fakeRequests(['Quinn', 'Vayne', 'Kennen', 'Teemo', 'Garen'].flatMap((mine, i) => [
    { id: 10 + i, target: 'Darius', mine, day: 1 + i, members: ['u-2'] },
  ]).concat([{ id: 20, target: 'Quinn', mine: 'Garen', day: 9, members: ['u-2'] }]));
  start('/');
  const sec = await homeSection();
  await waitFor(() => expect(rows(sec)).toHaveLength(5));
  fireEvent.click(within(sec).getByRole('button', { name: REQ_TEXT.more }));
  await waitFor(() => expect(rows(sec)).toHaveLength(6));
  fireEvent.click(within(sec).getByRole('button', { name: REQ_TEXT.fold }));
  expect(rows(sec)).toHaveLength(5);
  expect(within(sec).getByRole('button', { name: REQ_TEXT.more })).toBeDefined();
});

test('홈: 요청이 0개면 섹션 대신 한 줄 「궁금한 상대법을 고수에게 요청해 보세요 ›」(/requests)', async () => {
  fakeRequests([]);
  start('/');
  const link = await screen.findByRole('link', { name: /궁금한 상대법을 고수에게 요청해 보세요/ });
  expect(link.getAttribute('href')).toBe('/requests');
  expect(screen.queryByRole('region', { name: /고수를 기다리는 상대법/ })).toBeNull();
});

test('092 전 DB(요청 함수 없음): 홈은 요청 칸만 조용히 숨기고 다른 섹션·오류 없음', async () => {
  fakeRequestsMissing();
  start('/');
  expect(await screen.findByRole('heading', { level: 1 })).toBeDefined();
  expect(document.querySelector('.rg-regulars')).not.toBeNull();
  await waitFor(() => expect((fakeState.requestReads ?? []).length).toBeGreaterThan(0));
  expect(screen.queryByRole('region', { name: /고수를 기다리는 상대법/ })).toBeNull();
  expect(screen.queryByText(/궁금한 상대법을 고수에게/)).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('요청 기능이 빈 응답(092 전과 같은 모양)이어도 홈은 그대로 — 기존 시험이 이 상태', async () => {
  start('/');
  expect(await screen.findByRole('heading', { level: 1 })).toBeDefined();
  await waitFor(() => expect((fakeState.requestReads ?? []).length).toBeGreaterThan(0));
  expect(document.querySelector('.req-home, .req-home-empty')).toBeNull();
});

// ---------------- 아직 없는 상대법 /matchup/missing ----------------

test('아직 없는 상대법: [상대법 작성하기] 옆 [다른 고수에게 요청하기] → 요청 뒤 「요청했어요. 빌드가 올라오면 알려 드릴게요. (1명이 기다려요)」 + [요청 취소]', async () => {
  fakeRequests([]);
  asMember();
  start(MISSING);
  expect(await screen.findByRole('heading', { level: 1, name: '가렌 vs 다리우스' })).toBeDefined();
  expect(screen.getByRole('link', { name: REQ_TEXT.write }).getAttribute('href')).toBe('/matchup/new?target=Darius&mine=Garen');
  fireEvent.click(await screen.findByRole('button', { name: REQ_TEXT.ask }));
  expect(await screen.findByText('요청했어요. 빌드가 올라오면 알려 드릴게요. (1명이 기다려요)')).toBeDefined();
  expect(screen.queryByRole('button', { name: REQ_TEXT.ask })).toBeNull();
  expect(TABLES.build_requests).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: REQ_TEXT.cancel }));
  expect(await screen.findByRole('button', { name: REQ_TEXT.ask })).toBeDefined(); // 마지막 사람이 취소 → 요청이 지워져 처음 상태
  expect(TABLES.build_requests).toHaveLength(0);
  expect(screen.getByText(/아직 상대법이 없습니다/)).toBeDefined();
});

test('아직 없는 상대법: 다른 분이 요청했으면 [나도 필요해요 · 2명이 기다려요]', async () => {
  fakeRequests([{ id: 5, target: 'Darius', mine: 'Garen', members: ['u-2', 'u-3'] }]);
  asMember();
  start(MISSING);
  fireEvent.click(await screen.findByRole('button', { name: '나도 필요해요 · 2명이 기다려요' }));
  expect(await screen.findByText('요청했어요. 빌드가 올라오면 알려 드릴게요. (3명이 기다려요)')).toBeDefined();
  expect(TABLES.build_requests).toHaveLength(1); // 같은 쌍은 하나로 합쳐진다
});

test('아직 없는 상대법: 비로그인은 로그인 화면으로 / 비회원은 「구글·카카오를 연결하면 요청할 수 있어요.」', async () => {
  fakeRequests([]);
  start(MISSING);
  fireEvent.click(await screen.findByRole('button', { name: REQ_TEXT.ask }));
  expect(await screen.findByRole('heading', { name: '로그인 · 가입' })).toBeDefined();
  cleanup();
  fakeGuestLogin('g-1', { nickname: '손님1' });
  start(MISSING);
  fireEvent.click(await screen.findByRole('button', { name: REQ_TEXT.ask }));
  expect((await screen.findByRole('alert')).textContent).toBe(REQ_TEXT.guest);
  expect(calls('request_build')).toEqual([]);
});

test('아직 없는 상대법: 숨긴 요청(운영자)·092 전 DB면 요청 버튼이 없고 작성 버튼은 그대로', async () => {
  fakeRequests([{ id: 5, target: 'Darius', mine: 'Garen', status: 'hidden', members: ['u-2'] }]);
  asMember();
  start(MISSING);
  expect(await screen.findByRole('link', { name: REQ_TEXT.write })).toBeDefined();
  await waitFor(() => expect(fakeState.requestReads.some((r) => r.name === 'build_request_for')).toBe(true));
  expect(screen.queryByRole('button', { name: /요청하기|나도 필요해요/ })).toBeNull();
  cleanup();
  fakeRequestsMissing();
  start(MISSING);
  expect(await screen.findByRole('link', { name: REQ_TEXT.write })).toBeDefined();
  expect(screen.queryByRole('button', { name: /요청하기|나도 필요해요/ })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

// ---------------- 빌드 0개 상대법 ----------------

test('빌드 0개 상대법: [+ 새 빌드] 옆 요청 버튼 → 「요청함 ✓ · 1명이 기다려요」 + [요청 취소]', async () => {
  zeroBuildMatchup();
  fakeRequests([]);
  asMember();
  start(ZERO);
  expect(await screen.findByText('공개된 빌드가 없습니다.')).toBeDefined();
  expect(screen.getByRole('link', { name: '+ 새 빌드' })).toBeDefined();
  fireEvent.click(await screen.findByRole('button', { name: REQ_TEXT.ask }));
  expect(await screen.findByText('요청함 ✓ · 1명이 기다려요')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: REQ_TEXT.cancel }));
  expect(await screen.findByRole('button', { name: REQ_TEXT.ask })).toBeDefined();
  expect(calls('cancel_build_request')).toHaveLength(1);
});

test('빌드가 있는 상대법(차단 등으로 0개로 보여도 공개 빌드가 있으면)·092 전 DB: 요청 버튼 없음, 화면은 그대로', async () => {
  fakeRequests([]);
  start('/champion/Darius/counter/Quinn');
  expect(await screen.findByText(/퀸으로 다리우스 이기는 법/)).toBeDefined();
  expect(screen.queryByRole('button', { name: REQ_TEXT.ask })).toBeNull();
  cleanup();
  zeroBuildMatchup();
  fakeRequestsMissing();
  start(ZERO);
  expect(await screen.findByText('공개된 빌드가 없습니다.')).toBeDefined();
  expect(screen.getByRole('link', { name: '+ 새 빌드' })).toBeDefined();
  expect(screen.queryByRole('button', { name: REQ_TEXT.ask })).toBeNull();
});

// ---------------- /requests ----------------

test('/requests: h1 「상대법 요청」, 탭 [기다리는 상대법](선택) [내 요청], 요청하기 상자 — 고른 쌍에 빌드가 있으면 「이미 빌드가 있어요 → 보러 가기」', async () => {
  fakeRequests([]);
  asMember();
  start('/requests');
  expect(await screen.findByRole('heading', { level: 1, name: '상대법 요청' })).toBeDefined();
  expect(screen.getAllByRole('tab').map((t) => [t.textContent, t.getAttribute('aria-selected')])).toEqual([['기다리는 상대법', 'true'], ['내 요청', 'false']]);
  expect(screen.getByRole('button', { name: REQ_TEXT.askButton })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '내 챔피언 고르기' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '퀸' }));
  fireEvent.click(screen.getByRole('button', { name: '상대 고르기' }));
  expect(within(screen.getByRole('dialog')).getByRole('heading', { name: '상대 고르기' })).toBeDefined();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '다리우스' }));
  expect(await screen.findByText(/이미 빌드가 있어요/)).toBeDefined();
  expect(screen.getByRole('link', { name: REQ_TEXT.seeBuilds }).getAttribute('href')).toBe('/champion/Darius/counter/Quinn');
  // 빌드 없는 쌍으로 바꾸면 [요청하기]
  fireEvent.click(screen.getByRole('button', { name: /내 챔피언: 퀸/ }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '가렌' }));
  fireEvent.click(await screen.findByRole('button', { name: REQ_TEXT.askButton }));
  expect(await screen.findByText(/요청함 ✓ · 1명이 기다려요/)).toBeDefined();
  expect(calls('request_build')).toEqual([{ p_target: 'Darius', p_mine: 'Garen' }]);
});

test('/requests: 요청 줄 끝 「⋯」 → 신고 시트(장난·말이 안 되는 조합 / 도배 / 기타 직접 쓰기) → report_build_request', async () => {
  fakeRequests([{ id: 4, target: 'Darius', mine: 'Garen', members: ['u-2'] }]);
  asMember();
  start('/requests');
  fireEvent.click(await screen.findByRole('button', { name: '가렌 vs 다리우스 요청 신고' }));
  const sheet = screen.getByRole('dialog', { name: '요청 신고' });
  expect(within(sheet).getAllByRole('radio').map((r) => r.closest('label').textContent)).toEqual(['장난·말이 안 되는 조합', '도배', '기타(직접 쓰기)']);
  fireEvent.click(within(sheet).getByRole('button', { name: REQ_TEXT.report }));
  expect(within(sheet).getByRole('alert').textContent).toBe('신고 이유를 골라 주세요.');
  fireEvent.click(within(sheet).getByRole('radio', { name: '기타(직접 쓰기)' }));
  fireEvent.click(within(sheet).getByRole('button', { name: REQ_TEXT.report }));
  expect((await within(sheet).findByRole('alert')).textContent).toBe('기타 이유를 적어 주세요.');
  fireEvent.change(within(sheet).getByRole('textbox', { name: '기타 신고 이유' }), { target: { value: '없는 조합' } });
  fireEvent.click(within(sheet).getByRole('button', { name: REQ_TEXT.report }));
  expect(await screen.findByText(REQ_TEXT.reported)).toBeDefined();
  expect(calls('report_build_request')).toEqual([{ p_request: 4, p_reason: 'other', p_detail: '없는 조합' }]);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('/requests: 신고 3명이면 공개 목록에서 접힌다 (운영자 화면에는 「접힘」)', async () => {
  fakeRequests([
    { id: 4, target: 'Darius', mine: 'Garen', members: ['u-2'], reports: [{ reporter_id: 'a', reason: 'troll' }, { reporter_id: 'b', reason: 'troll' }, { reporter_id: 'c', reason: 'spam' }] },
    { id: 5, target: 'Quinn', mine: 'Garen', members: ['u-2'], reports: [{ reporter_id: 'a', reason: 'spam' }] },
  ]);
  start('/requests');
  const list = await screen.findByRole('region', { name: '기다리는 상대법' });
  await waitFor(() => expect(rows(list)).toHaveLength(1));
  expect(rows(list)[0].textContent).toContain('가렌 vs 퀸');
  cleanup();
  asOperator();
  start('/admin');
  const sec = await screen.findByRole('region', { name: /상대법 요청/ });
  await waitFor(() => expect(sec.querySelectorAll('.req-admin-row')).toHaveLength(2));
  const [folded, open] = sec.querySelectorAll('.req-admin-row');
  expect(within(folded).getByText('접힘')).toBeDefined();
  expect(folded.textContent).toContain('3건 (장난 2 · 도배 1)');
  expect(within(open).queryByText('접힘')).toBeNull();
  expect(reasonsText({ other: 1, troll: 2 })).toBe('장난 2 · 기타 1');
});

test('/requests 내 요청 탭: 기다리는 것(요청함 ✓) 먼저, 완료는 「빌드가 올라왔어요 · 보러 가기 ›」 → 그 빌드 / 비로그인은 로그인 안내', async () => {
  fakeRequests([
    { id: 1, target: 'Darius', mine: 'Quinn', status: 'done', solved_at: '2026-12-20T00:00:00Z', solved_build_id: 102, members: ['u-1'] },
    { id: 2, target: 'Darius', mine: 'Garen', members: ['u-1', 'u-2'] },
    { id: 3, target: 'Quinn', mine: 'Garen', members: ['u-2'] },
  ]);
  asMember();
  start('/requests?tab=mine');
  const list = await screen.findByRole('region', { name: '내 요청' });
  await waitFor(() => expect(rows(list)).toHaveLength(2));
  expect(rows(list)[0].textContent).toContain('가렌 vs 다리우스');
  expect(within(rows(list)[0]).getByRole('button', { name: REQ_TEXT.joined })).toBeDefined();
  expect(rows(list)[1].querySelector('.req-meta').textContent).toBe('빌드가 올라왔어요 · 보러 가기 ›');
  expect(rows(list)[1].querySelector('a').getAttribute('href')).toBe('/champion/Darius/counter/Quinn?build=102');
  expect(within(rows(list)[1]).queryByRole('button')).toBeNull(); // 완료 뒤에는 취소 없음
  cleanup();
  fakeState.session = null;
  start('/requests?tab=mine');
  expect(await screen.findByText(REQ_TEXT.loginMine)).toBeDefined();
});

test('CSS: 「완료」 초록 점은 6-204 토큰 체계의 초록(--trust-c3) — 없어진 --zone-* 색을 쓰지 않는다', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync('src/index.css', 'utf8');
  const req = css.slice(css.indexOf('/* 상대법 요청 (SPEC 6-203)'));
  expect(req).toMatch(/\.req-dot \{[^}]*background: var\(--trust-c3\);/);
  expect(req).not.toMatch(/--zone-/);
});

test('/requests: 092 전 DB면 「준비하고 있습니다」 한 줄', async () => {
  fakeRequestsMissing();
  start('/requests');
  expect(await screen.findByText(REQ_TEXT.notReady)).toBeDefined();
  expect(REQUESTS_NOT_READY).toMatch(/준비/);
});

test('/requests는 noindex (public/_headers) — 사이트맵·검색용 원본 HTML에 넣지 않는다', async () => {
  const { readFileSync } = await import('node:fs');
  expect(readFileSync('public/_headers', 'utf8')).toMatch(/\n\/requests\n {2}X-Robots-Tag: noindex/);
  expect(readFileSync('src/prerender/html.js', 'utf8')).not.toContain('/requests');
});

// ---------------- 알림 ----------------

test('알림 두 종류: 완료 「요청한 상대법에 빌드가 올라왔어요」·「[요청] 가렌 vs 다리우스」 → 그 빌드 / 합류 「내가 요청한 상대법을 3명이 기다려요」 → 내 요청 탭', async () => {
  zeroBuildMatchup();
  TABLES.builds.push(fakeBuild(301, null, { counter_id: 3, status: 'approved' }));
  fakeRequests([{ id: 9, target: 'Darius', mine: 'Garen', status: 'done', members: ['u-1'] }, { id: 10, target: 'Quinn', mine: 'Garen', members: ['u-1', 'u-2', 'u-3'] }]);
  asMember();
  TABLES.notifications.push(
    { id: 2, user_id: 'u-1', kind: 'request_joined', message: '내가 요청한 상대법을 3명이 기다려요.', request_id: 10, created_at: new Date(Date.now() - 5 * 60000).toISOString(), read_at: null },
    { id: 3, user_id: 'u-1', kind: 'request_solved', message: '요청한 상대법에 빌드가 올라왔어요.', request_id: 9, build_id: 301, counter_id: 3, created_at: new Date().toISOString(), read_at: null },
  );
  start('/notifications');
  const solved = await screen.findByText('요청한 상대법에 빌드가 올라왔어요');
  const solvedRow = solved.closest('li');
  expect(solvedRow.textContent).toContain('[요청] 가렌 vs 다리우스');
  expect(solvedRow.querySelector('a').getAttribute('href')).toBe('/champion/Darius/counter/Garen?build=301');
  const joinedRow = screen.getByText('내가 요청한 상대법을 3명이 기다려요').closest('li');
  expect(joinedRow.textContent).toContain('가렌 vs 퀸');
  expect(joinedRow.querySelector('a').getAttribute('href')).toBe('/requests?tab=mine');
});

test('알림: 092 전 DB(요청 관계 없음)여도 알림 목록은 다시 읽어 그대로 보인다', async () => {
  fakeRequestsMissing();
  asMember();
  TABLES.notifications.push({ id: 1, user_id: 'u-1', kind: 'notice_posted', message: '새 공지가 올라왔습니다. 「점검」', created_at: new Date().toISOString(), read_at: null });
  start('/notifications');
  expect(await screen.findByText('새 공지가 올라왔습니다')).toBeDefined();
  expect(screen.queryByRole('alert')).toBeNull();
  // 숨겨진 빌드: 상대법 화면 / 상대법도 숨겨지면 링크 없음 (describeNotification 규칙)
  const n = { kind: 'request_solved', build_id: 5, request: { target_champion: 'Darius', counter_champion: 'Garen' } };
  expect(describeNotification({ ...n, build: null, counter: { target_champion: 'Darius', counter_champion: 'Garen', status: 'approved' } }).to).toBe('/champion/Darius/counter/Garen');
  expect(describeNotification({ ...n, build: null, counter: { status: 'hidden' } }).to).toBeNull();
});

// ---------------- 알림 설정 ----------------

test('알림 설정: 「요청한 상대법」 줄 + 「요청한 상대법에 빌드가 올라오면 알려 드려요」, 기본 켜짐 → 끄면 requests=false 저장', async () => {
  expect(PUSH_DEFAULTS.requests).toBe(true);
  asMember();
  start('/me/settings');
  const box = await screen.findByRole('checkbox', { name: /^요청한 상대법/ });
  expect(box).toBeChecked();
  expect(screen.getByText(/요청한 상대법에 빌드가 올라오면 알려 드려요/)).toBeDefined();
  fireEvent.click(box);
  await waitFor(() => expect(TABLES.push_settings).toEqual([expect.objectContaining({ user_id: 'u-1', requests: false, comments: true })]));
  expect(box).not.toBeChecked();
});

test('알림 설정: 092 전 DB(requests 칸 없음)면 그 칸만 빼고 다시 저장해 다른 설정은 저장된다', async () => {
  fakeState.requestsPushMissing = true;
  asMember();
  start('/me/settings');
  fireEvent.click(await screen.findByRole('checkbox', { name: /팔로우한 장인의 새 빌드/ }));
  await waitFor(() => expect(TABLES.push_settings).toEqual([expect.objectContaining({ user_id: 'u-1', follow_builds: false })]));
  expect('requests' in TABLES.push_settings[0]).toBe(false);
  expect(screen.queryByRole('alert')).toBeNull();
});

// ---------------- 운영자 ----------------

test('운영자 요청 관리: 탭 [기다림] [신고 있음(빨간 숫자)] [숨김] [완료], 줄 정보, [숨기기] → 이유 입력 → hide_build_request', async () => {
  fakeRequests([
    { id: 4, target: 'Darius', mine: 'Garen', day: 3, members: ['u-old', 'u-2'], reports: [{ reporter_id: 'a', reason: 'spam' }] },
    { id: 6, target: 'Quinn', mine: 'Garen', status: 'hidden', hide_reason: '장난', members: ['u-2'] },
  ]);
  asOperator();
  start('/admin');
  const sec = await screen.findByRole('region', { name: /상대법 요청/ });
  const tabs = () => within(sec).getAllByRole('tab').map((t) => t.textContent);
  await waitFor(() => expect(tabs()).toEqual(['기다림', '신고 있음 1', '숨김', '완료']));
  expect(sec.querySelector('.req-red-badge').textContent).toBe('1');
  await waitFor(() => expect(sec.querySelector('.req-admin-row')?.textContent).toContain('가렌 vs 다리우스')); // 챔피언 이름은 운영자 페이지가 받아 오면 바뀐다
  const row = sec.querySelector('.req-admin-row');
  expect(row.textContent).toContain('2명');
  expect(row.textContent).toContain('기존유저'); // 처음 요청한 분 (운영자에게만)
  expect(row.textContent).toContain('1건 (도배 1)');
  fireEvent.click(within(row).getByRole('button', { name: '숨기기' }));
  const confirm = within(row).getByRole('button', { name: '숨기기 확정' });
  expect(confirm).toBeDisabled(); // 이유를 써야 확정
  fireEvent.change(within(row).getByRole('textbox'), { target: { value: '말이 안 되는 조합' } });
  fireEvent.click(confirm);
  expect(await within(sec).findByText('숨겼습니다: 가렌 vs 다리우스')).toBeDefined();
  expect(calls('hide_build_request')).toEqual([{ p_request: 4, p_reason: '말이 안 되는 조합' }]);
  // 숨김 탭 → [다시 보이기]
  fireEvent.click(within(sec).getByRole('tab', { name: '숨김' }));
  await waitFor(() => expect(sec.querySelectorAll('.req-admin-row')).toHaveLength(2));
  fireEvent.click(within(sec.querySelectorAll('.req-admin-row')[1]).getByRole('button', { name: '다시 보이기' }));
  await waitFor(() => expect(calls('restore_build_request')).toHaveLength(1));
});

test('운영자: 092 전 DB면 요청 관리 칸을 그리지 않고 운영자 페이지는 그대로', async () => {
  fakeRequestsMissing();
  asOperator();
  start('/admin');
  expect(await screen.findByRole('heading', { level: 1, name: /운영자 페이지/ })).toBeDefined();
  await waitFor(() => expect(fakeState.requestReads.some((r) => r.name === 'admin_build_requests')).toBe(true));
  expect(screen.queryByRole('region', { name: /상대법 요청/ })).toBeNull();
});

// ---------------- Edge Function (배포 전, 코드만) ----------------

test('Edge Function: 휴대폰 알림은 「요청한 상대법에 빌드가 올라왔어요」 한 종류 — 제목은 화면과 같고, 본문 「가렌 vs 다리우스」, 누르면 그 빌드', async () => {
  expect(EDGE_TITLE).toBe(REQUEST_SOLVED_TITLE);
  const n = { id: 5, kind: 'request_solved', message: '요청한 상대법에 빌드가 올라왔어요.', proposal_id: null, build_id: 301, counter_id: 3, target_champion: 'Darius', counter_champion: 'Garen' };
  expect(describePush({ ...n, target_name: '다리우스', counter_name: '가렌' })).toEqual({ title: REQUEST_SOLVED_TITLE, body: '가렌 vs 다리우스', url: '/champion/Darius/counter/Garen?build=301', tag: 'n-5' });
  expect(describePush(n).body).toBe('Garen vs Darius'); // 이름을 못 읽으면 영문 id
  expect(describePush({ ...n, target_champion: null, counter_champion: null }).url).toBe('/notifications');
  // 합류 알림은 DB push_group이 묶음 없음이라 보내지 않는다 (092 SQL)
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync('supabase/migrations/092_build_requests.sql', 'utf8');
  expect(sql).toMatch(/when p_kind in \('request_solved'\) then 'requests'/);
  expect(sql).not.toMatch(/'request_joined'\) then '/);
  // 챔피언 이름: Data Dragon ko_KR, 실패하면 빈 값
  const fetcher = vi.fn(async (url) => ({ json: async () => (String(url).endsWith('versions.json') ? ['16.23.1'] : { data: { Garen: { id: 'Garen', name: '가렌' } } }) }));
  expect(await loadChampionNames(fetcher)).toEqual({ Garen: '가렌' });
  expect(await loadChampionNames(fetcher)).toEqual({ Garen: '가렌' }); // 기억한 값
  expect(fetcher).toHaveBeenCalledTimes(2);
});
