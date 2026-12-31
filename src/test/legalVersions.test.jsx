// 6-88·6-123: 방침·약관은 2026-12-02판. 본문은 저장해 둔 글과 같아야 하고(뜻하지 않은 문구 변경 방지),
// 판(시행일) 전환 장치는 다음 개정판을 위해 가짜 날짜(2027-01-01)로 계속 검사한다.
// 6-198: 방침만 2026-12-30판(빌드 신뢰도 평가 기록)이 더해졌다 — 12-02판 글은 한 글자도 안 바뀐다(<Since>, 안내 상자 빼고 비교).
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { LegalVersionProvider, Since } from '../components/LegalVersion';
import { LEGAL, kstDate, resolveLegalVersion } from '../lib/legal';
import { fakeFetch } from './fakeDdragon';

const SAVED = { ...LEGAL, revisions: [...LEGAL.revisions], privacyRevisions: [...(LEGAL.privacyRevisions ?? [])] };
const FIRST = '2026-12-02';
const TRUST = '2026-12-30'; // 6-198 방침만 바뀐 판
const REQ = '2026-12-31'; // 6-203·6-205 방침·약관이 함께 바뀐 판 (상대법 요청, 추천→평가)
const NEXT = '2027-01-01'; // 검사용 가짜 개정판
const TODAY = '2026-12-02T03:00:00Z'; // 한국 12:00
const LAST_MOMENT = '2026-12-31T14:59:59Z'; // 한국 12-31 23:59:59
const FIRST_MOMENT = '2026-12-31T15:00:00Z'; // 한국 01-01 00:00:00

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); Object.assign(LEGAL, SAVED); });

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
const open = async (path, now, heading) => {
  vi.setSystemTime(new Date(now));
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
  await screen.findByRole('heading', { level: 1, name: heading });
  return document.querySelector('article.legal');
};
const PRIVACY = '개인정보처리방침';
const TERMS = '이용약관';
const note = () => screen.queryByRole('note', { name: '판 안내' });
const squash = (t) => t.replace(/\s+/g, ' ').trim();
/** 더 안 쪼개지는 글 덩이(li·p·h2·h3·td·th) 글 목록 */
const leaves = (article) => [...article.querySelectorAll('li, p, h2, h3, td, th')]
  .filter((el) => !el.closest('.legal-version') && !el.querySelector('li, p, ul, ol, table'))
  .map((el) => squash(el.textContent));
const golden = (name) => readFileSync(`src/test/fixtures/legal-${FIRST}-${name}.txt`, 'utf8');
/** 판 안내 상자를 뺀 본문 글 (방침은 12-30판이 예정돼 있어 12-02에 안내 상자가 보인다) */
const bodyText = (article) => {
  const copy = article.cloneNode(true);
  copy.querySelectorAll('.legal-version').forEach((el) => el.remove());
  return copy.textContent;
};
const date = (iso) => new Date(iso).getTime();

test('판: 방침은 12-02 → 12-30(6-198) → 12-31, 약관은 12-02 → 12-31', () => {
  expect(resolveLegalVersion(null, date(TODAY), 'privacy')).toMatchObject({ versions: [FIRST, TRUST, REQ], current: FIRST });
  expect(resolveLegalVersion(null, date('2026-12-29T14:59:59Z'), 'privacy').current).toBe(FIRST); // 한국 12-29 23:59:59
  expect(resolveLegalVersion(null, date('2026-12-29T15:00:00Z'), 'privacy').current).toBe(TRUST); // 한국 12-30 0시
  expect(resolveLegalVersion(null, date(TODAY))).toMatchObject({ versions: [FIRST, REQ], current: FIRST });
  expect(resolveLegalVersion(null, date('2026-12-30T14:59:59Z'))).toMatchObject({ current: FIRST }); // 한국 12-30 23:59:59
  expect(resolveLegalVersion(null, date('2026-12-30T15:00:00Z'))).toMatchObject({ current: REQ }); // 한국 12-31 0시
  expect(resolveLegalVersion(null, date('2026-12-30T15:00:00Z'), 'privacy')).toMatchObject({ current: REQ });
});

test.each([['/privacy', 'privacy', PRIVACY], ['/terms', 'terms', TERMS]])('%s: 12-02판 본문은 저장해 둔 글 그대로', async (path, name, heading) => {
  const article = await open(path, TODAY, heading);
  expect(bodyText(article)).toBe(golden(name));
  expect(article.textContent).toContain(`시행일: ${FIRST}`);
  expect(note().textContent).toContain(`${REQ}부터 새 판이 시행됩니다.`);
  if (name === 'privacy') expect(note().textContent).toContain(`${TRUST}부터 새 판이 시행됩니다.`);
});

test.each([`/privacy?version=2026-12-23`, `/privacy?version=2026-12-14`])('없어진 판 주소(%s)는 현행 판', async (path) => {
  const article = await open(path, TODAY, PRIVACY);
  expect(bodyText(article)).toBe(golden('privacy'));
});

test('방침 12-30판(6-198): 신뢰도 평가 기록 — 수집·생성·이용 목적·탈퇴·공개 범위, 12-02판에는 없다', async () => {
  const lines = [
    '빌드에 매긴 신뢰도 평가: 누가 어떤 빌드에 몇 점(0~100점)을 매겼는지, 처음 매긴 시각과 마지막으로 고친 시각',
    '빌드 신뢰도 평가는 이용자가 빌드 화면이나 운영자 평가 화면에서 점수를 저장할 때 생성됩니다.',
    '빌드 신뢰도 점수(평균) 계산과 빌드 정렬, 한 사람이 한 빌드에 한 점수만 매기게 하기(다시 매기면 점수가 고쳐집니다)',
    '매긴 사람 표시만 지우고 남김(점수 유지): 내가 빌드에 매긴 신뢰도 평가.',
    '누가 어떤 빌드에 몇 점을 매겼는지는 다른 이용자에게 공개하지 않으며, 운영진의 관리 화면에도 보이지 않습니다.',
    '평가한 사람 수는 화면에 표시하지 않습니다.',
  ];
  const now = squash((await open('/privacy', '2026-12-30T03:00:00Z', PRIVACY)).textContent);
  expect(now).toContain(`시행일: ${TRUST}`);
  expect(note().textContent).toContain(`${REQ}부터 새 판이 시행됩니다.`); // 12-31판이 예정돼 있다
  lines.forEach((l) => expect(now).toContain(l));
  cleanup();
  const before = squash((await open('/privacy', '2026-12-29T03:00:00Z', PRIVACY)).textContent);
  expect(before).toContain(`시행일: ${FIRST}`);
  lines.forEach((l) => expect(before).not.toContain(l));
  expect(before).toContain('빌드 신뢰도 평가 기록(누가 어떤 빌드에 몇 점을 매겼는지와 그 시각)을 수집 항목에 더하고'); // 시행 예정 안내
});

test('방침 12-31판(6-203): 상대법 요청 — 수집·생성·이용 목적·보유 기간·공개 범위·알림, 12-30판에는 없다', async () => {
  const lines = [
    '상대법 요청: 상대법을 요청하거나 ‘나도 필요해요’를 누른 챔피언 조합과 그 시각, 신고한 경우 신고 이유와 직접 쓴 내용(200자 이내)',
    '상대법 요청은 이용자가 [다른 고수에게 요청하기]·[나도 필요해요]를 누르거나 요청 목록에서 신고할 때 생성됩니다.',
    '같은 요청을 모아 기다리는 사람 수를 보여 주고, 빌드가 올라오면 요청한 분께 알림을 보내고, 장난·도배 요청을 막고, 요청을 해결한 작성자에게 경험치를 주기 위해 씁니다.',
    '누가 요청했는지(「나도 필요해요」를 누른 기록)는 요청을 취소하거나 탈퇴하면 바로 지웁니다.',
    '사람 정보가 없는 요청 기록(챔피언 조합·요청 시각·완료 여부)은 남깁니다.',
    '신고 기록(신고 이유와 직접 쓴 내용)은 운영자가 처리하거나 그 요청이 지워지면 지웁니다.',
    '기다리는 사람 수만 보여 줍니다. 운영자는 남용에 대응하려고 처음 요청한 분의 닉네임을 볼 수 있습니다.',
    '요청한 상대법에 빌드가 올라오면 요청한 분께 앱 안 알림과 휴대폰 알림을 보냅니다. 휴대폰 알림은 [계정 설정]의 알림 설정 “요청한 상대법”에서 끌 수 있으며',
  ];
  const now = squash((await open('/privacy', '2026-12-31T03:00:00Z', PRIVACY)).textContent);
  expect(now).toContain(`시행일: ${REQ}`);
  expect(note()).toBeNull();
  lines.forEach((l) => expect(now).toContain(l));
  cleanup();
  const before = squash((await open('/privacy', '2026-12-30T03:00:00Z', PRIVACY)).textContent);
  expect(before).toContain(`시행일: ${TRUST}`);
  lines.forEach((l) => expect(before).not.toContain(l));
  expect(before).toContain('상대법 요청 기록(요청한 챔피언 조합과 시각, 신고 이유·내용)을 수집 항목에 더하고'); // 시행 예정 안내
});

test('약관 12-31판(6-205): 추천 → 신뢰도 평가, 제4조의5 신뢰도 평가·제4조의6 상대법 요청, 12-02판에는 없다', async () => {
  const article = await open('/terms', '2026-12-31T03:00:00Z', TERMS);
  const t = squash(article.textContent);
  expect(t).toContain(`시행일: ${REQ}`);
  expect(note()).toBeNull();
  [
    '0~100점의 신뢰도 평가를 매길 수 있습니다',
    '제4조의5 (빌드 신뢰도 평가)', '신뢰도 점수는 이용자 평가의 평균입니다',
    '누가 어떤 빌드에 몇 점을 매겼는지는 다른 이용자와 빌드 작성자에게 공개하지 않습니다',
    '장난이나 조작으로 보이는 평가', '운영자가 점수 계산에서 제외하거나 되돌릴 수 있으며',
    '제4조의6 (상대법 요청)', '장난·도배 등 서비스 취지에 맞지 않는 요청은 운영자가 알리지 않고 숨기거나 삭제할 수 있습니다',
    '요청을 처음 해결한 빌드의 작성자에게 운영 정책에 따른 경험치를 줄 수 있습니다',
    '부정한 방법으로 받은 경험치는 회수하고 활동을 제한할 수 있습니다',
  ].forEach((l) => expect(t).toContain(l));
  expect(t).not.toContain('추천·비추천을 한 빌드에 한 표씩'); // 없어진 기능 문구
  expect(t).not.toContain('빌드 추천·비추천, 탑신병자');
  cleanup();
  const old = squash((await open('/terms', TODAY, TERMS)).textContent);
  expect(old).not.toContain('제4조의5');
  expect(old).not.toContain('제4조의6');
});

test('방침: 저장한 빌드·빌드 수정 알림·경고 기록·내 챔피언·앱 알림 토큰·개인 페이지', async () => {
  const article = await open('/privacy', TODAY, PRIVACY);
  const t = squash(article.textContent);
  [
    '저장한 빌드: 이용자(비회원 포함)가 [저장]한 빌드 목록(계정 식별 번호, 빌드, 저장한 시각).',
    '저장을 해제하거나 회원 탈퇴·비회원 계정 정리·빌드 삭제 때 함께 삭제합니다.',
    '수정한 회원의 닉네임이 들어간 알림을 보냅니다.',
    '알림은 만든 날부터 90일 동안 보관하며, 수정한 회원이 탈퇴하면 알림 속 닉네임은 “탈퇴한 사용자”로 바뀝니다.',
    '빌드 수정 알림도 같습니다.',
    '경고 알림을 읽은 시각과 경고를 확인한 시각을 기록합니다.',
    '이 기록은 본인과 운영자만 볼 수 있고, 탈퇴하면 바로 삭제합니다.',
    '탈퇴하면 바로 삭제: 내가 저장한 빌드 목록',
    '공지·새 팔로워·빌드 수정·댓글)',
    '내 챔피언: 이용자가 [내 챔피언]에서 직접 등록한 챔피언 목록(최대 10개',
    '앱의 알림 토큰은 이용자가 앱에서 알림을 허용하면 만들어지며',
    '장인이 아닌 회원(비회원·운영자 제외)은 공개 빌드가 5개 이상이면 개인 페이지가 열리며',
  ].forEach((line) => expect(t).toContain(line));
  expect(t).not.toContain('장인이 아닌 회원의 공개 프로필은 없습니다');
  const row = [...article.querySelectorAll('tr')].find((tr) => squash(tr.querySelector('th')?.textContent ?? '').startsWith('앱 푸시 서비스'));
  expect(squash(row.textContent)).toContain('Apple·Google이 제목과 내용을 받아 처리합니다');
});

test('방침: 게임 그림을 Riot 서버에서 바로 불러와 접속 정보가 전달될 수 있다는 한 문장', async () => {
  const article = await open('/privacy', TODAY, PRIVACY);
  expect(leaves(article)).toContain('챔피언·아이템·룬 그림 등 게임 자료는 Riot Games 서버에서 바로 불러오며, 이 과정에서 IP 주소·브라우저 정보 같은 접속 정보가 Riot 서버로 전달될 수 있습니다.');
});

test('약관: 제7조의2 4개 항(제한 중 할 수 있는 일·없는 일), 제7조에서 연결, 유지 칭호', async () => {
  const article = await open('/terms', TODAY, TERMS);
  const heading = screen.getByRole('heading', { name: '제7조의2 (경고와 이용 제한)' });
  const items = within(heading.closest('section')).getAllByRole('listitem').map((li) => squash(li.textContent));
  expect(items).toHaveLength(4);
  expect(items[1]).toBe('활동이 제한된 동안에는 빌드·상대법의 등록·수정·되돌리기·제안, 추천, 글·댓글 쓰기와 고치기, 신고, 팔로우, 빌드 저장, 내 챔피언 등록, 장인 신청, 사진·링크 올리기, 닉네임·대표 칭호 바꾸기를 할 수 없습니다. 읽기, 로그인, 내 글 지우기, 팔로우 취소, 빌드 저장 해제, 내 챔피언 해제, 내 사진 지우기, 장인 신청 취소, 차단, 알림 설정, 문의, 탈퇴는 그대로 할 수 있습니다.');
  const heads = [...article.querySelectorAll('h2')];
  expect(heads.indexOf(heading)).toBe(heads.findIndex((h) => h.textContent === '제7조 (운영자의 조치)') + 1);
  expect(squash(article.textContent)).toContain('경고와 활동 제한은 제7조의2에 따릅니다.');
  expect(squash(article.textContent)).toContain('「한 번 얻으면 유지」라고 적힌 칭호는 조건이 더 이상 맞지 않아도 회수하지 않습니다(부정한 방법으로 얻은 경우는 제외합니다).');
  expect(squash(article.textContent)).toContain('약관을 바꾸면 시행 7일 전부터 이 페이지에 알립니다. 이용자에게 불리한 변경은 시행 30일 전부터 알립니다.');
});

test('다음 개정판이 생기면: 시행일(한국 0시) 전에는 앞 판, 0시부터 새 판, ?version=으로 오간다', () => {
  LEGAL.revisions = [NEXT];
  const at = (iso, asked) => resolveLegalVersion(asked, date(iso));
  expect(kstDate(date(LAST_MOMENT))).toBe('2026-12-31');
  expect(kstDate(date(FIRST_MOMENT))).toBe(NEXT);
  expect(at('2026-11-20T00:00:00Z').current).toBe(FIRST); // 첫 판 전이어도 첫 판
  expect(at(LAST_MOMENT).current).toBe(FIRST);
  expect(at(FIRST_MOMENT).current).toBe(NEXT);
  expect(at(TODAY, NEXT)).toMatchObject({ shown: NEXT, current: FIRST, shownIdx: 1, currentIdx: 0 });
  expect(at(FIRST_MOMENT, FIRST)).toMatchObject({ shown: FIRST, current: NEXT });
  expect(at(TODAY, 'abc').shown).toBe(FIRST);
});

test('다음 개정판이 생기면: 시행 예정 안내 → 미리 보기 → 현행 판으로, 시행 뒤 지난 판 표시', async () => {
  LEGAL.revisions = [NEXT];
  await open('/terms', TODAY, TERMS);
  expect(note().textContent).toContain(`${NEXT}부터 새 판이 시행됩니다.`);
  fireEvent.click(within(note()).getByRole('link', { name: '시행 예정 판 미리 보기' }));
  await screen.findByText(`이 판은 ${NEXT}부터 시행됩니다. 지금은 미리 보는 화면입니다.`);
  expect(screen.getByTestId('where').textContent).toBe(`/terms?version=${NEXT}`);
  fireEvent.click(within(note()).getByRole('link', { name: '지금 시행 중인 판 보기' }));
  await screen.findByText(`${NEXT}부터 새 판이 시행됩니다.`);
  cleanup();
  await open(`/terms?version=${FIRST}`, FIRST_MOMENT, TERMS);
  expect(note().textContent).toContain(`이 판은 지난 판(${FIRST}판)입니다.`);
});

test('Since: 그 판부터 보이고 앞 판에서는 안 보인다', () => {
  const versions = [FIRST, NEXT];
  const show = (shownIdx) => {
    render(<LegalVersionProvider value={{ versions, shownIdx }}><Since v={NEXT}>새 문장</Since></LegalVersionProvider>);
    const seen = screen.queryByText('새 문장') !== null;
    cleanup();
    return seen;
  };
  expect(show(0)).toBe(false);
  expect(show(1)).toBe(true);
});

test('첫 판 시행일이 비면 안내 상자 없이 노란 칸', async () => {
  LEGAL.effectiveDate = null;
  await open('/terms', TODAY, TERMS);
  expect(note()).toBeNull();
  expect(screen.getAllByText('【채워 주세요: 시행일】').length).toBe(2);
});
