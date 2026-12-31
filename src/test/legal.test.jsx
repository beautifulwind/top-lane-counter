import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { RIOT_NOTICE } from '../components/Layout';
import { LEGAL } from '../lib/legal';
import { fakeFetch } from './fakeDdragon';
import { fakeLogin } from './fakeSupabase';

const SAVED = { ...LEGAL };
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-02T03:00:00Z')); // 6-88: 판 전환이 오늘 날짜를 보므로 고정 (6-123: 시행일 2026-12-02)
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); Object.assign(LEGAL, SAVED); });

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname}</output>; }
const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const footer = () => screen.getByRole('contentinfo');

test('푸터: 개인정보처리방침·이용약관 링크로 이동하고, Riot 고지 문구는 그대로 있다 (로그인 없이)', async () => {
  start('/');
  const links = within(footer()).getByRole('navigation', { name: '사이트 정보' }) // [6-207] 링크 5개라 이름을 바꿨다;
  expect(within(footer()).getByText(RIOT_NOTICE)).toBeDefined();
  fireEvent.click(within(links).getByRole('link', { name: '개인정보처리방침' }));
  expect(await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' })).toBeDefined();
  expect(where()).toBe('/privacy');
  fireEvent.click(within(footer()).getByRole('link', { name: '이용약관' }));
  expect(await screen.findByRole('heading', { level: 1, name: '이용약관' })).toBeDefined();
  expect(where()).toBe('/terms');
  expect(within(footer()).getByText(RIOT_NOTICE)).toBeDefined();
});

test('빈칸(운영자 이메일·Supabase 지역·시행일)은 노란 칸 "채워 주세요"로 보인다', async () => {
  Object.assign(LEGAL, { contactEmail: null, supabaseRegion: null, effectiveDate: null, privacyEffectiveDate: null });
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const blanks = [...document.querySelectorAll('mark.fill-me')].map((m) => m.textContent);
  expect(new Set(blanks)).toEqual(new Set(['【채워 주세요: 운영자 이메일】', '【채워 주세요: Supabase 서버 지역】', '【채워 주세요: 시행일】']));
  cleanup();
  start('/terms');
  await screen.findByRole('heading', { level: 1, name: '이용약관' });
  expect(screen.getAllByText('【채워 주세요: 운영자 이메일】').length).toBeGreaterThan(0);
  expect(screen.getAllByText('【채워 주세요: 시행일】').length).toBeGreaterThan(0);
});

test('legal.js에 값을 넣으면 그 값이 보이고(이메일은 메일 링크), 노란 칸은 사라진다', async () => {
  Object.assign(LEGAL, { contactEmail: 'op@example.com', supabaseRegion: '대한민국 (서울)', effectiveDate: '2026년 11월 15일', privacyEffectiveDate: '2026년 11월 15일' });
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  expect(document.querySelector('mark.fill-me')).toBeNull();
  expect(screen.getAllByRole('link', { name: 'op@example.com' })[0].getAttribute('href')).toBe('mailto:op@example.com');
  expect(screen.getByText(/대한민국 \(서울\)/)).toBeDefined();
  expect(screen.getAllByText(/2026년 11월 15일/).length).toBeGreaterThan(0);
});

test('개인정보처리방침: 수집 항목·탈퇴 요청·만 14세 미만 안내가 있다', async () => {
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  expect(screen.getByText('구글 계정 이메일, 이름, 프로필 사진')).toBeDefined();
  expect(screen.getByText('카카오계정 이메일(필수 동의), 카카오 닉네임, 프로필 사진')).toBeDefined();
  expect(screen.getByRole('heading', { name: '9. 회원 탈퇴(계정 삭제)' })).toBeDefined();
  expect(screen.getByText(/만 14세 미만 아동의 회원 가입을 받지 않습니다/)).toBeDefined();
});

test('개인정보처리방침 (037): 휴대폰 알림 수집 항목·삭제 시점·전달 업체', async () => {
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const text = document.querySelector('article.legal').textContent;
  expect(text).toContain('휴대폰 알림을 켠 경우: 기기(브라우저)마다 브라우저 푸시 서비스가 만든 알림 주소와 암호화 키');
  expect(text).toContain('그 기기에서 알림을 끄거나 로그아웃하면 바로 지웁니다');
  expect(text).toContain('휴대폰 알림 주소와 알림 종류 설정');
  expect(text).toContain('브라우저 푸시 서비스: Google LLC');
});

test('방침·약관 (046 장인 인증): 수집·보관·공개 범위, 인증 절차, 사칭 금지 / 시행일 2026-12-02', async () => {
  const before = { ...LEGAL };
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const privacy = document.querySelector('article.legal').textContent;
  expect(privacy).toContain('공식 이메일과 라이엇 닉네임#태그는 심사가 끝나면 삭제하고, 중복 신청 방지를 위한 암호화 값(해시)은 인증이 유지되는 동안 보관한 뒤 해제·탈퇴 때 삭제합니다.');
  expect(privacy).toContain('신청한 본인과 운영자만 보며, 감독관과 다른 이용자에게는 공개하지 않습니다');
  expect(privacy).toContain('끝난 날(해제는 해제한 날)부터 1년');
  expect(privacy).not.toContain('시초');
  expect(privacy).not.toContain('캡처');
  cleanup();
  start('/terms');
  await screen.findByRole('heading', { level: 1, name: '이용약관' });
  const apply = screen.getByRole('heading', { name: '제4조의2 (장인 인증)' }).closest('section').textContent;
  expect(apply).toContain('크리에이터·프로게이머(이메일 회신)');
  expect(apply).toContain('그랜드마스터 이상(친구 요청)');
  expect(apply).toContain('운영자는 요청을 수락하지 않고');
  expect(apply).not.toContain('캡처');
  const nick = screen.getByRole('heading', { name: '제4조 (닉네임)' }).closest('section').textContent;
  expect(nick).toContain('“[장인]”·“(장인)”이 들어간 닉네임');
  expect(nick).toContain('“장인 ”으로 시작하는 닉네임');
  expect(LEGAL).toEqual(before);
});

test('이용약관 (021): 실존 인물·고인 비하, 혐오 표현, 신상 공개 금지 / 실존 인물 이름 닉네임은 허용', async () => {
  start('/terms');
  await screen.findByRole('heading', { level: 1, name: '이용약관' });
  const banned = screen.getByRole('heading', { name: '제6조 (금지 행위)' }).closest('section').textContent;
  expect(banned).toContain('실존 인물(프로게이머·방송인 등)과 고인을 비하하거나 조롱하는 행위');
  expect(banned).toContain('혐오 표현');
  expect(banned).toContain('신상 공개');
  const nick = screen.getByRole('heading', { name: '제4조 (닉네임)' }).closest('section').textContent;
  expect(nick).toContain('실존 인물(프로게이머·방송인 등)의 이름이 들어간 닉네임은 쓸 수 있습니다');
  expect(nick).toContain('비하하거나 조롱하는 표현');
  expect(nick).toContain('신상 정보');
  expect(screen.getByText(/자동으로 걸러 내는 금칙어는 쓰지 않습니다/)).toBeDefined();
});

test('닉네임을 아직 안 정한 로그인 상태에서도 두 페이지(와 다른 읽기 화면)는 닉네임 설정으로 끌려가지 않는다', async () => {
  fakeLogin('u-new'); // 닉네임 없음
  start('/privacy');
  expect(await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' })).toBeDefined();
  expect(where()).toBe('/privacy');
  fireEvent.click(within(footer()).getByRole('link', { name: '이용약관' }));
  expect(await screen.findByRole('heading', { level: 1, name: '이용약관' })).toBeDefined();
  expect(where()).toBe('/terms');
  fireEvent.click(screen.getByRole('link', { name: '탑신병자' }));
  await vi.waitFor(() => expect(where()).toBe('/')); // 읽기 화면은 닉네임 없이도 (017)
});

test('로그인 화면: 버튼 아래 동의 문구와 두 링크, 만 14세 이상 안내', async () => {
  start('/login');
  await screen.findByRole('heading', { name: '로그인 · 가입' });
  const consent = document.querySelector('.login-consent');
  expect(consent.textContent).toMatch(/이용약관과 개인정보처리방침에 동의하는 것으로 봅니다/);
  expect(consent.textContent).toMatch(/만 14세 이상만 가입할 수 있습니다/);
  expect(within(consent).getByRole('link', { name: '이용약관' }).getAttribute('href')).toBe('/terms');
  expect(within(consent).getByRole('link', { name: '개인정보처리방침' }).getAttribute('href')).toBe('/privacy');
});

test('지금 legal.js에는 빈칸이 없다 (배포 전 체크)', async () => {
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  expect(document.querySelector('mark.fill-me')).toBeNull();
  expect(screen.getByText(/대한민국\(서울\), AWS ap-northeast-2/)).toBeDefined();
});

test('칭호 도감 문구: 약관 제4조의4, 방침의 수집·처리 기록·공개 정보, 시행일 2026-12-02', async () => {
  start('/terms');
  await screen.findByRole('heading', { level: 1, name: '이용약관' });
  const sec = screen.getByRole('heading', { name: '제4조의4 (칭호 도감)' }).closest('section');
  expect(sec.textContent).toMatch(/활동 칭호.*장인 칭호.*한정판 칭호/s);
  expect(sec.textContent).toMatch(/운영자가 직접 지급하고 회수/);
  expect(sec.textContent).toMatch(/대표 칭호로 고를 수 있는 것은 활동 칭호와, 운영자가 대표로 쓸 수 있게 정한 한정판 칭호입니다\./);
  expect(sec.textContent).toMatch(/회수되거나 대표로 쓸 수 없게 바뀌면 대표 칭호가 비워집니다/);
  expect(sec.textContent).toMatch(/기간이 끝나도 이미 받은 칭호는 유지/);
  expect(sec.textContent).toMatch(/부정한 방법으로 칭호를 얻은 것이 확인되면/);
  expect(screen.getByRole('heading', { name: '제7조 (운영자의 조치)' }).closest('section').textContent).toMatch(/제4조의4에 따라 한정판 칭호를 지급하거나 회수/);
  cleanup();
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const text = document.querySelector('article').textContent;
  expect(text).toMatch(/고른 대표 칭호\(활동 칭호와, 운영자가 대표로 쓸 수 있게 정한 한정판 칭호도 대표로 고를 수 있습니다/);
  expect(text).toMatch(/장인 칭호는 따로 기록하지 않고 장인 인증 상태로 표시/);
  expect(text).toMatch(/한정판 칭호 지급·회수.*메모는 최대 500자/);
  expect(text).toMatch(/한정판 칭호와 장인 칭호\(장인 표시\)도 다른 이용자에게 보일 수 있습니다/);
  expect(text).toMatch(/한정판 칭호 지급: 운영자가 한정판 칭호를 지급하거나 회수/);
  expect(LEGAL.effectiveDate).toBe('2026-12-02');
});

test('방침·약관 (055 회원 탈퇴 정리): 추천 익명 유지, 신청·처리 기록 정리, 탈퇴한 장인 닉네임 30일 예약 / 시행일 2026-12-02', async () => {
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const privacy = document.querySelector('article.legal').textContent;
  const removed = [...document.querySelectorAll('li')].find((li) => li.textContent.startsWith('삭제:')).textContent;
  expect(removed).not.toMatch(/추천·비추천|·추천·/);
  expect(removed).toContain('장인 인증 신청 기록 중 나를 알아볼 수 있는 정보');
  expect(privacy).toContain('누른 사람 표시만 지우고 남김(수 유지): 내가 빌드에 누른 추천·비추천과 탑신병자 커뮤니티 글에 누른 추천');
  expect(privacy).toContain('장인 인증 신청 기록(나를 알아볼 수 있는 정보는 지우고 유형·상태·시각만 1년 보관)');
  expect(privacy).toContain('그 회원이 탈퇴하면 대상을 “탈퇴한 이용자”로 바꾸고, 메모에 적힌 그 회원의 닉네임과 링크 주소를 지웁니다');
  expect(privacy).toContain('유형·상태·시각만 남겨 끝난 날(심사 중이거나 인증된 상태였으면 탈퇴한 날)부터 1년');
  expect(privacy).not.toContain('신청 기록과 계정의 연결을 끊고');
  expect(privacy).toContain('탈퇴한 장인 닉네임 예약: 인증된 장인이 탈퇴하면 그 닉네임을 30일 동안 보관해');
  expect(privacy).toContain('누구의 닉네임이었는지는 남기지 않습니다');
  expect(privacy).toContain('[탈퇴]를 누르고 내 닉네임을 입력한 뒤 [탈퇴 확정]');
  // 6-65: 탈퇴 때 Apple 연결 해제
  expect(privacy).toContain('카카오·Apple로 로그인한 적이 있으면 그쪽 연결도 함께 끊습니다.');
  expect(privacy).toContain('이때 받은 Apple 인증 정보는 저장하지 않고 연결을 끊는 데만 씁니다.');
  expect(privacy).toContain('iPhone 설정 → [내 이름] → 로그인 및 보안 → Apple로 로그인에서 직접 중단할 수 있습니다.');
  expect(privacy).not.toContain('카카오로 로그인한 적이 있으면 카카오 쪽 연결도 함께 끊습니다.');
  expect(privacy).toContain('[계정 설정]의 “공지”에서 끌 수 있습니다');
  cleanup();
  start('/terms');
  await screen.findByRole('heading', { level: 1, name: '이용약관' });
  const sec = (name) => screen.getByRole('heading', { name }).closest('section').textContent;
  expect(sec('제4조 (닉네임)')).toContain('인증된 장인이 탈퇴하면 그 닉네임과 같거나 비슷한 닉네임은 30일 동안 누구도 쓸 수 없습니다');
  expect(sec('제4조의2 (장인 인증)')).toContain('그 닉네임과 비슷한 닉네임은 30일 동안 다른 사람이 쓸 수 없습니다');
  expect(sec('제9조 (탈퇴)')).toContain('익명으로 남아, 추천 수는 그대로 유지됩니다');
  expect(sec('제9조 (탈퇴)')).toContain('탈퇴하면 카카오·Apple 로그인의 연결도 함께 끊습니다(iOS 앱에서는 Apple 확인을 한 번 더 합니다).');
  expect(sec('제9조 (탈퇴)')).toContain('iPhone 설정의 “Apple로 로그인”에서 직접 중단할 수 있습니다.');
  const change = sec('제12조 (약관의 변경)');
  expect(change).toContain('시행 7일 전부터 이 페이지에 알립니다. 이용자에게 불리한 변경은 시행 30일 전부터 알립니다.');
  expect(change).toContain('바뀐 약관을 알린 뒤 시행일까지 거부 의사를 밝히지 않고 계속 이용하면 바뀐 약관에 동의한 것으로 봅니다.');
  expect(change).toContain('동의하지 않으면 시행일 전에 [마이페이지] → [계정 설정](/me/settings)에서 탈퇴할 수 있습니다.');
  expect(sec('제9조 (탈퇴)')).toContain('[마이페이지] → [계정 설정](닉네임 전이면 닉네임 정하기 화면)의 “비회원 기록 지우기”');
  expect(LEGAL.effectiveDate).toBe('2026-12-02');
});

test('방침·약관 (6-54 댓글·답글, 6-60 빌드 댓글 → 문서 댓글 답글): 비회원 권한, 승인 없이 게시, 삭제된 댓글 표시, 탈퇴 삭제·남김, 공개 범위 / 시행일 2026-12-02', async () => {
  start('/terms');
  await screen.findByRole('heading', { level: 1, name: '이용약관' });
  const terms = document.querySelector('article.legal').textContent;
  expect(terms).toContain('탑신병자 커뮤니티 댓글·답글과 문서 댓글의 답글, 다른 이용자의 빌드 수정');
  expect(terms).toContain('탑신병자 커뮤니티 글·댓글·답글, 문서 댓글·답글은 승인 없이 바로 올라가며');
  expect(terms).toContain('그 자리에 ‘삭제된 댓글입니다.’만 남고 다른 이용자의 답글은 그대로 보입니다. 답글에는 다시 답글을 달 수 없습니다.');
  cleanup();
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const privacy = document.querySelector('article.legal').textContent;
  expect(privacy).toContain('매치업 문서에 쓴 댓글(내용, 답글이면 어느 댓글에 단 답글인지, 쓴 시각');
  expect(privacy).toContain('내용(답글이면 어느 댓글에 단 답글인지 포함)');
  expect(privacy).toContain('탑신병자 커뮤니티의 내 댓글(지운 것 포함, 아래 남김 항목 제외)');
  expect(privacy).toContain('매치업 문서에 쓴 내 댓글(지운 것 포함, 아래 남김 항목 제외)');
  expect(privacy).toContain('다른 사람 답글이 달린 내 탑신병자 커뮤니티 댓글·문서 댓글(본문을 지우고 ‘삭제된 댓글입니다.’로만 표시하며, 그 답글이 모두 정리되면 함께 지워집니다)');
  // 060: 빌드 댓글은 없앴다 — 방침·약관 어디에도 남지 않는다
  expect(privacy).not.toContain('빌드 댓글');
  expect(terms).not.toContain('빌드 댓글');
  expect(privacy).toContain('새 댓글·답글 알림');
  expect(LEGAL.effectiveDate).toBe('2026-12-02');
});

test('방침·약관 (Apple 로그인): iOS 앱 전용 수집 항목·이메일 가리기 안내, 시행일 2026-12-02 그대로', async () => {
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const privacy = document.querySelector('article.legal').textContent;
  expect(privacy).toContain('Apple로 로그인할 때 (iOS 앱에서만 제공)');
  expect(privacy).toContain('Apple 사용자 식별값(ID), 이메일 주소(“이메일 가리기”를 선택하면 Apple이 만든 대체 주소). 이름은 요청하지 않음');
  expect(privacy).toContain('구글·카카오·Apple 로그인을 한 계정으로 연결');
  expect(privacy).toContain('(구글·카카오·Apple 로그인만 사용)');
  expect(privacy).not.toMatch(/Apple[^.]*(연결 해제|토큰 취소)/);
  cleanup();
  start('/terms');
  await screen.findByRole('heading', { level: 1, name: '이용약관' });
  const terms = document.querySelector('article.legal').textContent;
  expect(terms).toContain('구글 또는 카카오 로그인(iOS 앱에서는 Apple 로그인도 가능)으로');
  expect(terms).toContain('Apple 로그인에서 “이메일 가리기”를 선택하면 다른 로그인 수단과 자동으로 합쳐지지 않고 별도 계정이 될 수 있습니다.');
  expect(terms).toContain('구글·카카오·Apple 없이 [비회원으로 시작하기]');
  expect(LEGAL.effectiveDate).toBe('2026-12-02');
});

test('방침·약관 (6-67 사용자 차단): 차단 목록 수집·용도·삭제 시점, 약관의 이용 제한 조항 / 시행일 2026-12-02', async () => {
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const privacy = document.querySelector('article.legal').textContent;
  expect(privacy).toContain('다른 이용자를 차단한 경우: 차단한 이용자와 차단한 시각(차단 목록)');
  expect(privacy).toContain('차단당한 이용자에게는 알리지 않습니다');
  expect(privacy).toContain('차단한 이용자 목록은 계정과 연결되어 저장되며');
  expect(privacy).toContain('차단한 사람 또는 차단당한 사람이 탈퇴하면(비회원 계정 정리 포함) 함께 삭제합니다.');
  expect(privacy).toContain('내 차단 목록과 다른 이용자가 나를 차단한 기록');
  cleanup();
  start('/terms');
  await screen.findByRole('heading', { level: 1, name: '이용약관' });
  const terms = document.querySelector('article.legal').textContent;
  // 운영자의 제재 조항은 원래 있다 (바꾸지 않음)
  expect(terms).toContain('제6조를 어기면 운영자는 해당 내용을 숨기거나 삭제하고, 이용을 제한할 수 있습니다.');
  expect(LEGAL.effectiveDate).toBe('2026-12-02');
});

test('방침·약관 (062·064 장인 프로필 사진·신청 사진): 수집·이용·보관·공개 범위·탈퇴 / 시행일 2026-12-02 그대로', async () => {
  start('/privacy');
  await screen.findByRole('heading', { level: 1, name: '개인정보처리방침' });
  const privacy = document.querySelector('article.legal').textContent;
  expect(privacy).toContain('장인 인증을 신청하면서 고른 신청 사진(선택 사항, 같은 항목)');
  expect(privacy).toContain('가운데를 정사각형으로 잘라 줄이며, 이때 촬영 위치·기기 정보 같은 사진 속 정보(EXIF)는 빠집니다');
  expect(privacy).toContain('신청 사진은 운영자가 심사 때 확인해, 승인하면 장인 프로필 사진으로 등록합니다');
  expect(privacy).toContain('신청 사진은 심사 중에만 보관하며, 신청이 반려·만료·취소되거나 탈퇴하면, 또는 운영자가 사진 없이 승인하면 하루 안에 지웁니다');
  expect(privacy).toContain('op.gg 링크·신청 사진·처리 메모)은 신청한 본인과 운영자만 보며');
  expect(privacy).toContain('신청 사진은 승인된 뒤에만 장인 페이지 프로필 사진으로 공개됩니다.');
  expect(privacy).toContain('닉네임·장인 유형·프로필 사진(올린 경우)·팔로워 수');
  const removed = [...document.querySelectorAll('li')].find((li) => li.textContent.startsWith('삭제:')).textContent;
  expect(removed).toContain('장인 프로필 사진과 장인 인증 신청 사진(파일은 하루 안에 삭제)');
  expect(screen.getAllByText(/2026-12-02/).length).toBeGreaterThan(0); // 시행일 (6-123)
  cleanup();
  start('/terms');
  await screen.findByRole('heading', { level: 1, name: '이용약관' });
  const sec = (name) => screen.getByRole('heading', { name }).closest('section').textContent;
  expect(sec('제4조의2 (장인 인증)')).toContain('신청할 때 프로필 사진을 고를 수 있습니다(선택). 심사 중에는 신청한 본인과 운영자만 보고, 승인되면 장인 페이지 프로필 사진이 됩니다.');
  expect(document.querySelector('article.legal').textContent).toContain('장인 프로필 사진과 장인 인증 신청 때 고르는 사진도 같습니다.');
});
