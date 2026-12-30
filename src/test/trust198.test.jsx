// SPEC 6-198 (1.6 패치 ⑤) 빌드 신뢰도 막대 v1 — 2단계 웹 화면
// 막대·평가 칸(로그인 안내·내 빌드 숨김·평가하기·고치기·낮은 점수 뒤 안내 + 댓글 미리 채우기), 빌드 탭 점수, 평가 인원수 없음,
// 090 전 DB(칸·표·함수 없음)에서도 화면이 비지 않음, 운영자 일괄 평가 /admin/rate, 장군 조건 문구, 검색엔진용 첫 빌드 순서.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeBuild, fakeLogin, fakeRate, fakeState, fakeTrustMissing } from './fakeSupabase';
import { TRUST_NOT_READY, isMissingTrust } from '../api/ratings';
import { RATE_TEXT } from '../components/TrustRate';
import { LOW_TRUST, TRUST_CRITERIA_NOTE, TRUST_GUIDE, TRUST_MARKS, commentPrefill, compareTrust, trustBand, trustColor, trustLabel, trustMarkLabel, trustText, TRUST_STOPS } from '../lib/trust';
import { titleCondition } from '../lib/titles';
import { pickBuild } from '../prerender/html';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const MATCHUP = '/champion/Darius/counter/Quinn';
const rpcCalls = (name) => fakeState.rpcCalls.filter((c) => c.name === name).map((c) => c.args);
const bar = () => document.querySelector('section.trust-bar');
const tabs = () => screen.getAllByRole('tab').map((t) => t.textContent);
const opened = () => screen.findByText(/퀸으로 다리우스 이기는 법/);
const asUser = () => fakeLogin('u-old');
const asOperator = () => fakeLogin('u-op', { nickname: '영자', role: 'admin', level: 0, main_title: null });
const rate = async (score) => {
  fireEvent.click(screen.getByRole('button', { name: '평가하기' }));
  const slider = screen.getByRole('slider');
  expect(document.activeElement).toBe(slider); // 열면 바로 슬라이더로
  fireEvent.change(slider, { target: { value: String(score) } });
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
};

// ---------------- 규칙 (lib/trust.js) ----------------

test('규칙: 점수 글자·읽는 이름·눈금 이름·GA 구간·정렬·댓글 미리 채우기', () => {
  expect([trustText(72.4), trustText(null), trustText(undefined), trustText('abc'), trustText(140)]).toEqual(['72', '-', '-', '-', '100']);
  expect([trustLabel(72), trustLabel(null)]).toEqual(['신뢰도 72', '신뢰도 평가 없음']);
  expect(TRUST_MARKS.map((m) => [m.at, m.label])).toEqual([[0, '읽을 필요도 없음'], [25, '보완이 필요함'], [50, '무난함'], [75, '정말 유용함'], [100, '완벽함']]);
  expect([0, 24, 25, 50, 74, 75, 99, 100].map(trustMarkLabel)).toEqual(['읽을 필요도 없음', '읽을 필요도 없음', '보완이 필요함', '무난함', '무난함', '정말 유용함', '정말 유용함', '완벽함']);
  expect([null, 0, 25, 26, 50, 51, 75, 76, 100].map(trustBand)).toEqual(['none', '0-25', '0-25', '26-50', '26-50', '51-75', '51-75', '76-100', '76-100']);
  expect(LOW_TRUST).toBe(50);
  const b = (id, rank, d) => ({ id, trust_rank: rank, created_at: `2026-11-0${d}T00:00:00Z` });
  expect([b(1, null, 9), b(2, 55, 1), b(3, 60, 1), b(4, 55, 5), b(5, null, 2)].sort(compareTrust).map((x) => x.id)).toEqual([3, 4, 2, 1, 5]);
  expect(commentPrefill({ name: '정복자 딜교형', seq: 3 })).toBe('정복자 딜교형 빌드 의견: ');
  expect(commentPrefill({ name: null, seq: 3 })).toBe('빌드 3 의견: ');
  expect(commentPrefill({ name: null }, 1)).toBe('빌드 2 의견: ');
});

test('090 전 DB 알아보기: 신뢰도 칸·평가 표·rate_build가 없다는 오류만', () => {
  expect(isMissingTrust({ code: '42703', message: 'column builds.trust_score does not exist' })).toBe(true);
  expect(isMissingTrust({ code: 'PGRST205', message: "Could not find the table 'public.build_ratings' in the schema cache" })).toBe(true);
  expect(isMissingTrust({ code: 'PGRST202', message: 'Could not find the function public.rate_build(p_build_id, p_score) in the schema cache' })).toBe(true);
  expect(isMissingTrust({ code: '42703', message: 'column builds.other does not exist' })).toBe(false);
  expect(isMissingTrust({ code: '42501', message: 'permission denied for build_ratings' })).toBe(false);
  expect(isMissingTrust(null)).toBe(false);
});

// ---------------- 빌드 상세: 막대 ----------------

test('막대: 목차 오른쪽 칸(같은 줄 .toc-row), 큰 점수, 0·25·50·75·100 눈금과 이름 — 평가 인원수는 어디에도 없다', async () => {
  start(MATCHUP);
  await opened();
  const row = document.querySelector('.toc-row');
  expect(row.querySelector('.toc')).not.toBeNull();
  expect(row.contains(bar())).toBe(true);
  expect(row.querySelector('.toc').compareDocumentPosition(bar()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // 목차 다음(오른쪽)
  expect(within(bar()).getByRole('heading', { name: '신뢰도' })).toBeDefined();
  expect(bar().querySelector('.trust-bar-score').textContent).toBe('80');
  expect(bar().querySelector('.trust-bar-fill').style.width).toBe('80%');
  expect(bar().querySelectorAll('.trust-tick')).toHaveLength(5);
  expect([...bar().querySelectorAll('.trust-mark')].map((li) => [li.style.left, li.textContent])).toEqual([
    ['0%', '0: 읽을 필요도 없음'], ['25%', '25: 보완이 필요함'], ['50%', '50: 무난함'], ['75%', '75: 정말 유용함'], ['100%', '100: 완벽함'],
  ]);
  expect(document.body.textContent).not.toMatch(/평가 ?\d+ ?명|\d+명(이|이 )?평가/);
});

test('평가 0명: 막대 자리에 「아직 평가 없음」, 점수 「-」, 빌드 탭도 「-」', async () => {
  start(`${MATCHUP}?build=105`);
  await opened();
  expect(bar().querySelector('.trust-bar-score').textContent).toBe('-');
  expect(within(bar()).getByText('아직 평가 없음')).toBeDefined();
  expect(bar().querySelector('.trust-bar-fill')).toBeNull();
  expect(screen.getByRole('tab', { name: '빌드 5 신뢰도 평가 없음' }).querySelector('.build-tab-ups').textContent).toBe('-신뢰도 평가 없음');
  expect(tabs()).toEqual(['빌드 2 80신뢰도 80', '빌드 3 70신뢰도 70', '빌드 1 60신뢰도 60', '빌드 5 -신뢰도 평가 없음']);
});

test('CSS: 막대 줄은 600px 미만에서 한 줄(목차 아래), 슬라이더 손잡이 44px, 안내 상자는 주황', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync('src/index.css', 'utf8');
  const narrow = css.slice(css.indexOf('@media (max-width: 599px)', css.indexOf('090 빌드 신뢰도')));
  expect(narrow).toMatch(/\.toc-row \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  expect(narrow).toMatch(/\.trust-slider::-webkit-slider-thumb \{[^}]*width: 44px; height: 44px;/);
  expect(css).toMatch(/\.trust-ask, \.trust-help \{[^}]*border: 1px solid var\(--brand\);[^}]*background: var\(--brand-tint\);/);
});

// ---------------- 평가 칸 ----------------

test('비로그인: 평가 칸 대신 로그인 안내(누르면 로그인 → 보던 빌드로), 슬라이더 없음', async () => {
  start(`${MATCHUP}?build=103`);
  await opened();
  const box = document.querySelector('.trust-ask');
  expect(box.textContent).toContain(RATE_TEXT.login);
  expect(screen.queryByRole('button', { name: '평가하기' })).toBeNull();
  expect(screen.queryByRole('slider')).toBeNull();
  fireEvent.click(within(box).getByRole('link', { name: '로그인하고 평가하기' }));
  expect(await screen.findByRole('heading', { name: '로그인 · 가입' })).toBeDefined();
});

test('내 빌드: 평가 칸이 아예 없다 (막대는 그대로)', async () => {
  fakeLogin('u-102', { nickname: '탑고수' });
  start(MATCHUP);
  await opened();
  expect(bar()).not.toBeNull();
  expect(document.querySelector('.trust-rate, .trust-ask')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: /^빌드 3/ }));
  expect(screen.getByRole('button', { name: '평가하기' })).toBeDefined(); // 남의 빌드는 평가 가능
});

test('아직 평가 안 한 회원: 주황 안내 + [평가하기] → 슬라이더(처음 50) → 저장 → 안내가 사라지고 내 점수·탭·막대가 바뀐다', async () => {
  asUser();
  start(MATCHUP);
  await opened();
  const ask = document.querySelector('.trust-ask');
  expect(ask.textContent).toContain('이 빌드를 평가해 주세요. 평가하면 이 안내가 사라져요.');
  fireEvent.click(within(ask).getByRole('button', { name: '평가하기' }));
  const slider = screen.getByRole('slider');
  expect(slider).toHaveAttribute('min', '0');
  expect(slider).toHaveAttribute('max', '100');
  expect(slider).toHaveValue('50');
  expect(slider).toHaveAttribute('aria-valuetext', '50점, 무난함');
  fireEvent.change(slider, { target: { value: '100' } });
  expect(slider).toHaveAttribute('aria-valuetext', '100점, 완벽함');
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  expect((await screen.findByText('평가가 저장되었어요')).getAttribute('role')).toBe('status');
  expect(rpcCalls('rate_build')).toEqual([{ p_build_id: 102, p_score: 100 }]);
  expect(document.querySelector('.trust-ask')).toBeNull();
  expect(document.querySelector('.trust-help')).toBeNull(); // 51 이상이면 도움 안내 없음
  expect(document.querySelector('.trust-mine').textContent).toContain('내 평가 100');
  expect(bar().querySelector('.trust-bar-score').textContent).toBe('85'); // (240 + 100) / 4
  expect(screen.getByRole('tab', { name: '빌드 2 신뢰도 85' })).toBeDefined();
  // 다른 빌드에 갔다가 돌아와도 내 점수가 남는다
  fireEvent.click(screen.getByRole('tab', { name: /^빌드 3/ }));
  expect(screen.getByRole('button', { name: '평가하기' })).toBeDefined();
  fireEvent.click(screen.getByRole('tab', { name: /^빌드 2/ }));
  expect(document.querySelector('.trust-mine').textContent).toContain('내 평가 100');
});

test('이미 평가한 빌드: 내 점수 + [고치기] → 슬라이더가 내 점수에서 시작, [취소]는 그대로, 고쳐 저장하면 한 줄만 바뀐다', async () => {
  fakeRate(103, 'u-old', 64);
  asUser();
  start(`${MATCHUP}?build=103`);
  await opened();
  await waitFor(() => expect(document.querySelector('.trust-mine')?.textContent).toContain('내 평가 64'));
  expect(document.querySelector('.trust-ask')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '고치기 (내 평가 64점)' }));
  expect(screen.getByRole('slider')).toHaveValue('64');
  fireEvent.click(screen.getByRole('button', { name: '취소' }));
  expect(screen.queryByRole('slider')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '고치기 (내 평가 64점)' }));
  fireEvent.change(screen.getByRole('slider'), { target: { value: '90' } });
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(document.querySelector('.trust-mine')?.textContent).toContain('내 평가 90'));
  expect(TABLES.build_ratings.filter((r) => r.build_id === 103 && r.user_id === 'u-old')).toHaveLength(1);
});

test('50점 이하 저장: 「평가가 저장되었어요 / 더 좋은 빌드가 되도록 도와주시겠어요?」 + [댓글에 의견 남기기]는 댓글 칸에 「빌드 N 의견: 」을 채운다', async () => {
  asUser();
  start(MATCHUP);
  await opened();
  await rate(LOW_TRUST);
  const help = await waitFor(() => {
    const el = document.querySelector('.trust-help');
    expect(el).not.toBeNull();
    return el;
  });
  expect(help.textContent).toContain('평가가 저장되었어요');
  expect(help.textContent).toContain('더 좋은 빌드가 되도록 도와주시겠어요?');
  expect(document.activeElement).toBe(help); // 스크린리더·키보드가 안내로
  expect(within(help).getByRole('link', { name: '직접 보완해 보시겠어요?' }).getAttribute('href')).toBe(`${MATCHUP}/build/102/edit`);
  fireEvent.click(within(help).getByRole('button', { name: '댓글에 의견 남기기' }));
  const box = await screen.findByLabelText('댓글 쓰기');
  await waitFor(() => expect(box).toHaveValue('빌드 2 의견: '));
  await waitFor(() => expect(document.activeElement).toBe(box));
  expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  expect(rpcCalls('add_doc_comment')).toEqual([]); // 채우기만 — 보내지 않는다, 작성자 알림 없음
  fireEvent.click(within(help).getByRole('link', { name: '직접 보완해 보시겠어요?' }));
  await waitFor(() => expect(where()).toBe(`${MATCHUP}/build/102/edit`));
});

test('이름 있는 빌드는 「[빌드 이름] 빌드 의견: 」, 이미 쓰던 댓글은 지우지 않는다', async () => {
  TABLES.builds.find((b) => b.id === 102).name = '정복자 딜교형';
  asUser();
  start(MATCHUP);
  await opened();
  const box = await screen.findByLabelText('댓글 쓰기');
  await rate(10);
  fireEvent.click(await screen.findByRole('button', { name: '댓글에 의견 남기기' }));
  await waitFor(() => expect(box).toHaveValue('정복자 딜교형 빌드 의견: '));
  fireEvent.change(box, { target: { value: '쓰던 글' } });
  fireEvent.click(screen.getByRole('button', { name: '댓글에 의견 남기기' }));
  await new Promise((r) => setTimeout(r, 20));
  expect(box).toHaveValue('쓰던 글');
});

test('운영자도 같은 평가 칸 (한 표, 가중치 없음)', async () => {
  asOperator();
  start(MATCHUP);
  await opened();
  await rate(70);
  await waitFor(() => expect(rpcCalls('rate_build')).toEqual([{ p_build_id: 102, p_score: 70 }]));
  await waitFor(() => expect(bar().querySelector('.trust-bar-score').textContent).toBe('78')); // (240 + 70) / 4 = 77.5 → 78
});

test('서버가 거절하면 이유를 보여 주고 점수는 그대로', async () => {
  asUser();
  start(MATCHUP);
  await opened();
  fakeState.rpcError = '공개된 빌드에만 평가할 수 있습니다.';
  await rate(30);
  expect(await screen.findByRole('alert')).toHaveTextContent('공개된 빌드에만 평가할 수 있습니다.');
  expect(screen.getByRole('slider')).toBeDefined(); // 칸은 열린 채
  expect(bar().querySelector('.trust-bar-score').textContent).toBe('80');
});

// ---------------- 090 전 DB ----------------

test('090 전 DB: 상대법 화면은 그대로 열리고 탭·막대는 「-」/「아직 평가 없음」, 평가를 저장하면 「준비 중」 안내', async () => {
  fakeTrustMissing();
  asUser();
  start(MATCHUP);
  await opened();
  expect(tabs()).toEqual(['빌드 5 -신뢰도 평가 없음', '빌드 3 -신뢰도 평가 없음', '빌드 2 -신뢰도 평가 없음', '빌드 1 -신뢰도 평가 없음']); // 정렬 점수가 없어 최신순
  expect(within(bar()).getByText('아직 평가 없음')).toBeDefined();
  expect(screen.getByRole('heading', { level: 3 })).toBeDefined(); // 빌드 본문도 그대로
  await rate(80);
  expect(await screen.findByRole('alert')).toHaveTextContent(TRUST_NOT_READY);
});

test.each(['/builds', '/champion/Darius', '/lists', '/me'])('090 전 DB: %s도 비지 않는다', async (path) => {
  fakeTrustMissing();
  asUser();
  start(path);
  await waitFor(() => expect(document.querySelector('h1')).not.toBeNull());
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText(/문제가 생겼습니다|오류가 났습니다/)).toBeNull();
  expect(document.querySelector('h1').textContent.length).toBeGreaterThan(0);
});

test('090 전 DB: /builds 줄은 「-」로 보인다', async () => {
  fakeTrustMissing();
  start('/builds');
  await waitFor(() => expect(document.querySelectorAll('.all-builds > li').length).toBeGreaterThan(0));
  expect([...document.querySelectorAll('.all-builds .trust-score')].every((el) => el.textContent.startsWith('신뢰도-'))).toBe(true);
});

// ---------------- 운영자 일괄 평가 /admin/rate ----------------

test('/admin/rate: 운영자만 — 일반 회원은 「운영자만 볼 수 있습니다.」, 운영자 페이지에서 들어갈 수 있다', async () => {
  asUser();
  start('/admin/rate');
  expect(await screen.findByText('운영자만 볼 수 있습니다.')).toBeDefined();
  expect(screen.queryByRole('list', { name: '평가할 빌드' })).toBeNull();
  cleanup();
  asOperator();
  start('/admin?tab=content');
  fireEvent.click(await screen.findByRole('link', { name: '일괄 평가 열기' }));
  expect(await screen.findByRole('heading', { level: 1, name: /빌드 일괄 평가/ })).toBeDefined();
  expect(where()).toBe('/admin/rate');
});

test('/admin/rate: 아직 평가 안 한 공개 빌드(내 빌드·평가한 빌드 제외) 오래된 순, 저장하면 줄이 빠지고 다음 줄로', async () => {
  fakeRate(103, 'u-op', 70); // 이미 평가함
  TABLES.builds.push(fakeBuild(110, { nickname: '영자', role: 'admin', level: 0, main_title: null }, { author_id: 'u-op' })); // 내 빌드
  asOperator();
  start('/admin/rate');
  const list = await screen.findByRole('list', { name: '평가할 빌드' });
  const rows = () => within(list).getAllByRole('listitem');
  expect(rows().map((li) => li.getAttribute('aria-label'))).toEqual(['퀸 vs 다리우스 · 빌드 1', '퀸 vs 다리우스 · 빌드 2', '퀸 vs 다리우스 · 빌드 5']);
  const first = rows()[0];
  expect(first.querySelector('.rate-summary').textContent.length).toBeGreaterThan(0); // 한 줄 결론
  expect(within(first).getByRole('link', { name: /빌드 보기/ }).getAttribute('href')).toBe(`${MATCHUP}?build=101`);
  fireEvent.change(within(first).getByRole('spinbutton'), { target: { value: '40' } });
  expect(within(first).getByRole('slider')).toHaveValue('40');
  fireEvent.click(within(first).getByRole('button', { name: /저장/ }));
  await waitFor(() => expect(rows()).toHaveLength(2));
  expect(rpcCalls('rate_build')).toEqual([{ p_build_id: 101, p_score: 40 }]);
  expect(screen.getByText('저장됨 40 · 이번에 1개 평가했습니다.').getAttribute('role')).toBe('status');
  await waitFor(() => expect(document.activeElement).toBe(rows()[0].querySelector('.rate-head strong'))); // 다음 줄로
  expect(TABLES.builds.find((b) => b.id === 101).trust_score).toBe(50); // (60 + 40) / 2
});

test('/admin/rate: 090 전 DB면 목록은 보이고 「준비 중」 안내, 저장하면 같은 안내', async () => {
  fakeTrustMissing();
  asOperator();
  start('/admin/rate');
  const list = await screen.findByRole('list', { name: '평가할 빌드' });
  expect(screen.getByRole('note')).toHaveTextContent(TRUST_NOT_READY);
  const first = within(list).getAllByRole('listitem')[0];
  fireEvent.click(within(first).getByRole('button', { name: /저장/ }));
  expect(await within(first).findByRole('alert')).toHaveTextContent(TRUST_NOT_READY);
});

// ---------------- 칭호·검색엔진 ----------------

test('칭호 「장군」 조건: 평균 신뢰도 70 이상, 평가 100명 이상 (진행도·인원수 없음)', () => {
  expect(titleCondition('general')).toBe('평균 신뢰도 70 이상, 평가 100명 이상');
});

test('검색엔진용 첫 빌드(pickBuild): 신뢰도순, 평가 없는 빌드는 뒤, 090 전(정렬 점수 없음)이면 최신순 — 추천 수는 보지 않는다', () => {
  const b = (id, rank, up, d) => ({ id, trust_rank: rank, up_count: up, created_at: `2026-11-0${d}T00:00:00Z` });
  expect(pickBuild([b(1, null, 99, 9), b(2, 52, 0, 1), b(3, 61, 0, 2)]).build.id).toBe(3);
  expect(pickBuild([b(1, null, 99, 1), b(2, null, 0, 5)]).build.id).toBe(2);
  expect(pickBuild([b(1, 70, 0, 1), b(2, 50, 0, 1)], 2)).toMatchObject({ build: { id: 2 }, index: 1 });
});

// ---------------- 6-199 다듬기: 구간 색 · 닫기 · 안내 문구 ----------------

test('그라데이션 색: 경계값 0·25·50·75·100은 정지점 색, 사이는 직선 보간, 평가 없음은 null', () => {
  expect([0, 25, 50, 75, 100].map(trustColor)).toEqual(['#ef4444', '#f4631e', '#f2e03c', '#34c759', '#14b8a6']);
  expect(trustColor(62)).toBe('#97d44a'); // 50(#f2e03c)~75(#34c759) 사이 12/25
  expect(trustColor(12)).toBe('#f15332'); // 0~25 사이 12/25
  expect(trustColor(90)).toBe('#21be87'); // 75~100 사이 15/25
  expect(trustColor(null)).toBeNull();
  expect(trustColor('')).toBeNull();
  expect(trustColor(150)).toBe('#14b8a6');
  expect(TRUST_STOPS.map((x) => x.at)).toEqual([0, 25, 50, 75, 100]);
});

test('막대: 큰 점수는 그 점수 위치의 색, 채움은 점수 폭(전체 폭 기준 그라데이션), 읽는 이름에 점수·5단계 이름, 평가 없음은 회색 점선(채움·색 없음), 탭 숫자엔 색 없음', async () => {
  start(MATCHUP);
  await opened();
  expect(bar().className).toBe('trust-bar');
  expect(bar().querySelector('.trust-bar-score').style.color).toBe(`rgb(${hexRgb(trustColor(80))})`); // 80
  expect(bar().querySelector('.trust-bar-fill').style.getPropertyValue('--trust-full')).toBe('125%'); // 채움 폭의 100/80 = 전체 폭
  expect(bar().querySelector('.trust-bar-track').getAttribute('aria-label')).toBe('100점 중 80점, 정말 유용함');
  fireEvent.click(screen.getByRole('tab', { name: /^빌드 1/ })); // 60
  expect(bar().querySelector('.trust-bar-track').getAttribute('aria-label')).toBe('100점 중 60점, 무난함');
  expect(bar().querySelector('.trust-bar-score').style.color).toBe(`rgb(${hexRgb(trustColor(60))})`);
  fireEvent.click(screen.getByRole('tab', { name: /^빌드 5/ }));
  expect(bar().className).toBe('trust-bar is-empty');
  expect(bar().querySelector('.trust-bar-fill')).toBeNull();
  expect(bar().querySelector('.trust-bar-score').getAttribute('style')).toBeNull();
  expect(document.querySelector('.build-tab-ups').getAttribute('style')).toBeNull();
  // 눈금 아래 5단계 글씨는 그대로
  expect(bar().querySelectorAll('.trust-mark')).toHaveLength(5);
});

function hexRgb(h) { return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', '); }

test('CSS: 그라데이션 정지점 5색(브랜드 주황과 다른 주홍) tokens.css, 연속 그라데이션·어두운 칠, 안내 12px 회색, 닫기 44px', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync('src/index.css', 'utf8');
  const tokens = readFileSync('src/styles/tokens.css', 'utf8'); // 색 값은 tokens.css 한 곳
  TRUST_STOPS.forEach((x, i) => expect(tokens).toContain(`--trust-c${i}: ${x.hex};`)); // JS 정지점 = 토큰
  expect(tokens).toMatch(/--trust-rest: rgba\(10, 10, 10, 0\.82\);/);
  expect(tokens).not.toMatch(/--zone-/);
  expect(tokens).toMatch(/--brand: #fe9a00;/); // 주홍(#f4631e)은 브랜드 주황과 다른 톤
  expect(css).toMatch(/linear-gradient\(to right, var\(--trust-c0\) 0%, var\(--trust-c1\) 25%, var\(--trust-c2\) 50%, var\(--trust-c3\) 75%, var\(--trust-c4\) 100%\)/);
  expect(css).not.toMatch(/zone-(red|orange|yellow|green)/);
  expect(css).toMatch(/\.trust-bar:not\(\.is-empty\) \.trust-bar-track \{ background: linear-gradient\(var\(--trust-rest\), var\(--trust-rest\)\), var\(--trust-grad\); \}/);
  expect(css).toMatch(/\.trust-criteria-key \{ color: var\(--text\); font-weight: var\(--fw-black\); \}/);
  expect(css).toMatch(/\.trust-guide \{[^}]*color: var\(--muted\); font-size: var\(--fs-xs\);/);
  expect(css).toMatch(/\.trust-help-close \{[^}]*width: var\(--tap-min\); height: var\(--tap-min\);/);
});

test('낮은 평가 안내 상자: 오른쪽 위 [닫기]로 상자만 닫힘(평가 유지), 다시 50 이하로 저장하면 다시 나오고, 화면을 새로 열면 안 나온다', async () => {
  asUser();
  start(MATCHUP);
  await opened();
  await rate(20);
  const help = await waitFor(() => { const el = document.querySelector('.trust-help'); expect(el).not.toBeNull(); return el; });
  fireEvent.click(within(help).getByRole('button', { name: '닫기' }));
  expect(document.querySelector('.trust-help')).toBeNull();
  expect(document.querySelector('.trust-mine').textContent).toContain('내 평가 20');
  expect(TABLES.build_ratings.find((r) => r.build_id === 102 && r.user_id === 'u-old').score).toBe(20);
  fireEvent.click(screen.getByRole('button', { name: '고치기 (내 평가 20점)' }));
  fireEvent.change(screen.getByRole('slider'), { target: { value: '30' } });
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  expect(await screen.findByRole('button', { name: '닫기' })).toBeDefined(); // 다시 표시
  cleanup();
  start(MATCHUP);
  await opened();
  await waitFor(() => expect(document.querySelector('.trust-mine')?.textContent).toContain('내 평가 30'));
  expect(document.querySelector('.trust-help')).toBeNull();
});

test('주황 「평가해 주세요」 안내 상자에는 닫기 버튼이 없다', async () => {
  asUser();
  start(MATCHUP);
  await opened();
  expect(within(document.querySelector('.trust-ask')).queryByRole('button', { name: '닫기' })).toBeNull();
});

test('막대 아래 안내 문구: 읽는 사람·비로그인·평가 없음에서도 보이고, [평가 기준 보기]로 4가지 기준 + 맨 아래 참고 문장이 펼쳐진다', async () => {
  start(`${MATCHUP}?build=105`); // 비로그인 + 평가 없음
  await opened();
  const guide = bar().querySelector('.trust-guide');
  expect(guide.textContent).toContain(TRUST_GUIDE);
  expect(TRUST_GUIDE).toBe('상황별 대처법(상대 선택지, 라인 상태, 변수)까지 상세하게 적을수록 높은 평가를 받을 가능성이 높습니다.');
  expect(bar().querySelector('.trust-marks').compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // 눈금 글씨 바로 아래
  const btn = within(guide).getByRole('button', { name: '평가 기준 보기' });
  expect(btn).toHaveAttribute('aria-expanded', 'false');
  expect(bar().querySelector('.trust-criteria')).toBeNull();
  fireEvent.click(btn);
  expect(btn).toHaveAttribute('aria-expanded', 'true');
  const box = bar().querySelector('.trust-criteria');
  expect([...box.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
    '상세함 (룬·아이템·스킬 순서의 이유까지 설명했는가)',
    '상황별 대처 (상대 선택지와 라인 상태에 따른 대응이 있는가)',
    '패치 반영 (현재 패치 기준으로 맞는가)',
    '정확성 (실제로 따라 했을 때 도움이 되는가)',
  ]);
  expect(box.lastElementChild.textContent).toBe(TRUST_CRITERIA_NOTE);
  const key = box.lastElementChild.querySelectorAll('strong');
  expect(key).toHaveLength(1); // 「평균」 두 글자만 강조
  expect(key[0].textContent).toBe('평균');
  expect(key[0].className).toBe('trust-criteria-key');
  expect(TRUST_CRITERIA_NOTE).toBe('참고 기준이며, 점수는 사용자 평가의 평균입니다.');
  fireEvent.click(btn);
  expect(bar().querySelector('.trust-criteria')).toBeNull();
});
