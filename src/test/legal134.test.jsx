// SPEC 6-134: 방침·약관 2026-12-02판(단일판) — 회원 팔로우·개인 페이지 열림 알림·브라우저 저장소(IndexedDB) 문구
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { LEGAL, legalVersions } from '../lib/legal';
import { fakeFetch } from './fakeDdragon';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-02T03:00:00Z'));
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

const squash = (t) => t.replace(/\s+/g, ' ').trim();
const page = async (path, heading) => {
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('heading', { level: 1, name: heading });
  return squash(document.querySelector('article.legal').textContent);
};

test('시행일 2026-12-02 — 첫 판, 뒤에 방침 12-30판(6-198)과 방침·약관 12-31판(6-205)', async () => {
  expect(LEGAL.effectiveDate).toBe('2026-12-02');
  expect(LEGAL.privacyEffectiveDate).toBe('2026-12-02');
  expect(LEGAL.revisions).toEqual(['2026-12-31']);
  expect(legalVersions('privacy')).toEqual(['2026-12-02', '2026-12-30', '2026-12-31']);
  expect(legalVersions('terms')).toEqual(['2026-12-02', '2026-12-31']);
  for (const [path, name] of [['/privacy', '개인정보처리방침'], ['/terms', '이용약관']]) {
    const t = await page(path, name);
    expect(t).toContain('시행일: 2026-12-02');
    const box = screen.getByRole('note', { name: '판 안내' }).textContent;
    expect(box).toContain('2026-12-31부터 새 판이 시행됩니다.');
    if (name === '개인정보처리방침') expect(box).toContain('2026-12-30부터 새 판이 시행됩니다.');
    cleanup();
  }
});

test('방침: 회원 팔로우 기록·개인 페이지 열림 알림 기록(수집), 이용 목적, 삭제 시점, 공개 범위', async () => {
  const t = await page('/privacy', '개인정보처리방침');
  // 1. 수집
  expect(t).toContain('개인 페이지가 열린 회원을 팔로우한 경우: 누가 어떤 회원을 언제 팔로우했는지(팔로우한 사람, 팔로우한 회원, 팔로우한 시각)');
  expect(t).toContain('개인 페이지 열림 알림 기록: ');
  expect(t).toContain('알림을 보낸 회원과 보낸 시각을 남깁니다');
  // 3. 이용 목적
  expect(t).toContain('회원 팔로우: 개인 페이지가 열린 회원을 팔로우해 내 팔로우 목록에서 모아 보고');
  expect(t).toContain('회원 팔로우로는 새 빌드 알림을 보내지 않으며');
  expect(t).toContain('[계정 설정]의 “공지”에서 끌 수 있으며, 꺼도 사이트 알림 목록에는 쌓입니다');
  // 4. 보유 기간
  expect(t).toContain('회원 팔로우 기록(개인 페이지가 열린 회원을 팔로우한 기록)도 팔로우를 취소하거나, 팔로우한 사람 또는 그 회원이 탈퇴하거나, 비회원(게스트) 계정이 정리되거나, 내가 그 회원을 차단하면 바로 지웁니다');
  expect(t).toContain('개인 페이지가 닫혀도(공개 빌드 5개 미만·활동 제한) 기록은 지우지 않고 남겨 두어 다시 열리면 그대로 이어지며');
  expect(t).toContain('개인 페이지 열림 알림 기록(알림을 보낸 시각)은 그 회원이 탈퇴하거나 비회원 계정이 정리될 때 바로 지웁니다');
  // 5. 공개 범위
  expect(t).toContain('팔로워 수는 그 개인 페이지에서 로그인하지 않은 사람도 볼 수 있습니다');
  expect(t).toContain('개인 페이지에는 팔로워 목록이 없어 누가 팔로우했는지는 화면에 보이지 않습니다');
  expect(t).toContain('내가 팔로우한 사람 목록(장인과 회원)은 나만 볼 수 있습니다');
});

test('방침 7번: 게임 자료 IndexedDB 저장 문장 (정해 준 문장 그대로)', async () => {
  const t = await page('/privacy', '개인정보처리방침');
  expect(t).toContain('화면을 빨리 보여 주려고 Riot Games의 공개 게임 자료(챔피언·아이템·룬·소환사 주문 정보)를 브라우저(앱) 저장소(IndexedDB)에 둡니다. 개인정보는 담지 않으며, 새 패치가 나오면 새 자료로 바꿉니다.');
});

test('약관 제4조의3 「팔로우와 알림」: 장인 팔로우 그대로 + 회원 팔로우 + 개인 페이지 열림 알림(한 번, 「공지」로 끔)', async () => {
  const t = await page('/terms', '이용약관');
  expect(screen.getByRole('heading', { name: '제4조의3 (팔로우와 알림)' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: /장인 팔로우와 알림/ })).toBeNull();
  const sec = squash(screen.getByRole('heading', { name: '제4조의3 (팔로우와 알림)' }).closest('section').textContent);
  // 기존 장인 팔로우 설명은 그대로
  expect(sec).toContain('장인 팔로우: 로그인한 이용자(비회원 포함)는 인증된 장인을 팔로우하고 언제든 취소할 수 있습니다');
  expect(sec).toContain('팔로우한 장인이 새 빌드를 올리면 알림을 보냅니다');
  expect(sec).toContain('장인에게는 하루에 한 번 그날 새로 생긴 팔로워 수만 알림으로 보냅니다');
  // 일반 회원도 팔로우
  expect(sec).toContain('회원 팔로우: 장인이 아닌 회원은 공개 빌드가 5개 이상이면 개인 페이지가 열리고');
  expect(sec).toContain('로그인한 이용자(비회원 포함)는 개인 페이지가 열린 회원을 팔로우하고 언제든 취소할 수 있습니다');
  expect(sec).toContain('회원 팔로우로는 새 빌드 알림을 보내지 않으며');
  expect(sec).toContain('내가 팔로우한 사람 목록은 나만 봅니다');
  expect(sec).toContain('활동이 제한된 동안에는 새로 팔로우할 수 없고(제7조의2), 팔로우 취소는 할 수 있습니다');
  // 개인 페이지 열림 알림
  expect(sec).toContain('개인 페이지 열림 알림: 공개 빌드가 5개 이상이 되어 개인 페이지가 열린 회원에게는 「개인 페이지가 열렸다」는 알림을 한 번만 보내며, 이후 다시 보내지 않습니다');
  expect(sec).toContain('[계정 설정]의 알림 설정에서 “공지”로 끌 수 있습니다. 꺼도 사이트 알림 목록에는 쌓입니다');
  // 다른 조항과 어긋나지 않음 (제2조·비회원 권한)
  expect(t).toContain('인증된 장인과 개인 페이지가 열린 회원을 팔로우해 모아 볼 수 있습니다(제4조의3)');
  expect(t).toContain('개인 페이지가 열린 회원은 다른 이용자가 팔로우할 수 있습니다(제4조의3)');
  expect(t).toContain('장인·회원 팔로우, 빌드 저장');
  expect(t).not.toMatch(/제4조의3 \(장인 팔로우와 알림\)/);
});
