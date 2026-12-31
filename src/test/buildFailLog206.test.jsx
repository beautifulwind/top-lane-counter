// SPEC 6-206: 빌드 저장 실패 GA 값 정리 — 화면 검사 실패는 build_submit_invalid, 서버·네트워크 실패는 build_submit_fail + 고정 이름들.
// 화면 동작(검사·문구·저장 흐름)은 그대로이고, 원문 오류 문장·닉네임·빌드 내용은 어디에도 실리지 않는다.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { APP_VERSION_EVENTS, GA_EVENTS, classifyError, deps, reportPageView, resetAnalyticsForTest, startAnalytics, trackEvent } from '../lib/analytics';
import {
  REASON_DETAILS, VALIDATION_FIELDS, elapsedMs, errorCode, failParams, pick, reasonDetail, validationField,
} from '../lib/buildFailLog';
import { fakeFetch } from './fakeDdragon';
import { fakeLogin, fakeState } from './fakeSupabase';
import { fillWikiBuild } from './buildHelpers';

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  deps.prod = () => true; deps.host = () => 'top-lane-counter.pages.dev'; deps.origin = () => 'https://top-lane-counter.pages.dev';
  startAnalytics(); reportPageView({ pathname: '/', known: true, operator: false });
});
afterEach(() => { cleanup(); resetAnalyticsForTest(); window.localStorage.clear(); vi.restoreAllMocks(); });

const sent = (name) => (window.dataLayer ?? []).map((a) => [...a]).filter((e) => e[0] === 'event' && e[1] === name).map((e) => e[2]);
const NEW_BUILD = '/champion/Darius/counter/Quinn/build/new';
const open = async () => {
  fakeLogin('u-old');
  render(<MemoryRouter initialEntries={[NEW_BUILD]}><AppRoutes /></MemoryRouter>);
  await screen.findByRole('heading', { name: /새 빌드/ });
};
const submit = () => fireEvent.click(screen.getByRole('button', { name: '빌드 등록' }));

test('허용 목록: build_submit_invalid 추가, build_submit_fail 변수 추가, app_version은 저장 실패·불러오기 오류에도', () => {
  expect(GA_EVENTS.build_submit_invalid).toEqual(['form', 'champion', 'screen', 'validation_field']);
  expect(GA_EVENTS.build_submit_fail).toEqual(expect.arrayContaining(['form', 'reason', 'champion', 'screen', 'error_code', 'reason_detail', 'stage', 'online', 'elapsed_ms']));
  expect(GA_EVENTS.build_submit_fail).not.toContain('message');
  expect(APP_VERSION_EVENTS.has('build_submit_fail')).toBe(true);
  expect(APP_VERSION_EVENTS.has('api_error')).toBe(true);
  expect(APP_VERSION_EVENTS.has('cta_click')).toBe(true); // 기존 그대로
  Object.values(GA_EVENTS).forEach((p) => expect(p.length).toBeLessThanOrEqual(23)); // + access_env + app_version ≤ 25
});

test('분류: 활동 제한(TL423) 문장은 「시각」·「서버」가 들어 있어도 restricted — 코드만 있어도', () => {
  const msg = '활동이 제한된 상태입니다. 2026-12-31 15:21에 풀립니다. 사유: 서버 시간 장난';
  expect(classifyError({ message: msg })).toBe('restricted');
  expect(classifyError({ message: 'x', code: 'TL423' })).toBe('restricted');
  expect(reasonDetail({ message: msg })).toBe('restricted');
  expect(reasonDetail({ message: 'x', code: 'TL423' })).toBe('restricted');
  // 기존 분류는 그대로
  expect(classifyError(new Error('TypeError: Failed to fetch'))).toBe('network');
  expect(classifyError({ message: 'JWT expired' })).toBe('auth');
  expect(classifyError({ message: '권한 없음', code: '23514' })).toBe('auth'); // 코드 글자(514)가 server로 오해되지 않는다
  expect(classifyError(new Error('홍길동 님의 비밀 메시지'))).toBe('other');
});

test('reason_detail: 서버 문장·코드 → 고정 이름, 모르면 other', () => {
  const cases = [
    ['새 상대법·빌드 등록은 60초에 한 번 할 수 있습니다. 37초 뒤에 다시 해 주세요.', 'throttle'],
    ['닉네임을 정해야 쓸 수 있어요.', 'no_nickname'],
    ['로그인이 필요해요.', 'not_logged_in'],
    ['종류를 모르는 핵심 템트리 아이템이 있습니다. 지금 상점에 없는 아이템이거나…', 'item_unknown'],
    ['빌드를 등록할 상대법을 찾지 못했습니다.', 'counter_missing'],
    ['스킬 순서 형식이 잘못됐습니다.', 'skill_format'],
    ['스킬 순서는 Q·W·E·R만 1~18칸까지 적을 수 있습니다.', 'skill_format'],
    ['빌드 이름은 20자 이하로 적어 주세요.', 'name_len'],
    ['다른 분이 먼저 수정했습니다. 최신 내용을 확인해 주세요.', 'conflict'],
    ['빌드를 등록하지 못했습니다. (Failed to fetch)', 'other'],
    ['홍길동 님이 쓴 처음 보는 오류', 'other'],
  ];
  cases.forEach(([message, want]) => expect(reasonDetail({ message })).toBe(want));
  expect(reasonDetail({ message: '아무 글', code: 'TL412' })).toBe('conflict');
  expect(reasonDetail(null)).toBe('other');
  cases.forEach(([message]) => expect(REASON_DETAILS).toContain(reasonDetail({ message })));
});

test('error_code는 코드 모양만, stage는 rpc|after_save, 고정 목록 밖은 other·rpc, elapsed_ms·online', () => {
  ['23514', '42501', 'TL423', 'TL412', 'P0002', 'PGRST301'].forEach((c) => expect(errorCode({ code: c })).toBe(c));
  ['', null, undefined, '홍길동', 'a@b.com', '4d5eb179-b703-4b3a-b603-4742259dfbb8', 'x'.repeat(50)].forEach((c) => expect(errorCode({ code: c })).toBeUndefined());
  expect(pick(REASON_DETAILS, 'secret text')).toBe('other');
  expect(failParams({ message: 'x' }, 1000).stage).toBe('rpc');
  expect(failParams({ message: 'x', stage: 'after_save' }, 1000).stage).toBe('after_save');
  expect(failParams({ message: 'x', stage: '내용' }, 1000).stage).toBe('rpc');
  expect(elapsedMs(1000, 1450)).toBe(450);
  expect(elapsedMs(undefined)).toBeUndefined();
  expect(typeof failParams({ message: 'x' }, Date.now()).online).toBe('boolean');
});

test('validation_field: 화면 검사 문장 → 6칸 중 하나, 모르면 other', () => {
  const cases = [
    ['빌드 이름은 20자 이하로 적어 주세요.', 'name'],
    ['주 경로를 골라 주세요.', 'runes'], ['보조 룬을 2개 골라 주세요.', 'runes'], ['능력치 파편을 줄마다 하나씩 골라 주세요.', 'runes'],
    ['소환사 주문을 2개 골라 주세요.', 'spells'], ['강타는 고를 수 없습니다. 다른 소환사 주문을 골라 주세요.', 'spells'],
    ['시작 아이템은 1~3개 골라 주세요.', 'items'], ['핵심 템트리는 1~10개 골라 주세요.', 'items'], ['게임 데이터에 없는 아이템이 있습니다.', 'items'],
    ['선마(첫 번째로 마스터할 스킬)를 골라 주세요.', 'skill'],
    ['한 줄 요약을 적어 주세요.', 'doc'], ['1레벨 딜교법은 꼭 적어야 합니다.', 'doc'], ['특이사항은 500자 이하로 적어 주세요.', 'doc'],
    ['바뀐 내용이 없습니다.', 'other'],
  ];
  cases.forEach(([text, want]) => expect(validationField(text)).toBe(want));
  cases.forEach(([text]) => expect([...VALIDATION_FIELDS, 'other']).toContain(validationField(text)));
});

test('화면: 덜 쓰고 [빌드 등록] → build_submit_invalid(validation_field), build_submit_fail은 없음. 안내 문구는 그대로', async () => {
  await open();
  submit();
  expect(await screen.findByRole('alert')).toBeDefined(); // 화면 문구·흐름은 그대로 (오류 상자)
  await waitFor(() => expect(sent('build_submit_invalid')).toHaveLength(1));
  const [e] = sent('build_submit_invalid');
  expect(e).toMatchObject({ form: 'new_build', champion: 'Darius' });
  expect(VALIDATION_FIELDS).toContain(e.validation_field);
  expect(e.reason).toBeUndefined();
  expect(sent('build_submit_fail')).toHaveLength(0);
  expect(fakeState.rpcLog.includes('create_build')).toBe(false); // 서버까지 가지 않았다
});

test.each([
  ['새 상대법·빌드 등록은 60초에 한 번 할 수 있습니다. 37초 뒤에 다시 해 주세요.', '23514', 'throttle', 'other'],
  ['활동이 제한된 상태입니다. 2026-12-31 15:21에 풀립니다. 사유: 시간 약속', 'TL423', 'restricted', 'restricted'],
  ['닉네임을 정해야 쓸 수 있어요.', '42501', 'no_nickname', 'other'],
  ['종류를 모르는 핵심 템트리 아이템이 있습니다. 지금 상점에 없는 아이템이거나, 운영자가 아이템 가격표를 갱신해야 합니다.', '23514', 'item_unknown', 'other'],
])('화면: 서버 실패(%#) → build_submit_fail에 reason_detail·error_code·stage·online·elapsed_ms, 오류 글·내용은 없음', async (message, code, detail, reason) => {
  await open();
  fillWikiBuild({ name: '비밀 빌드 이름', summary: '비밀 요약 내용' });
  fakeState.rpcError = message;
  fakeState.rpcErrorCode = code;
  submit();
  await waitFor(() => expect(sent('build_submit_fail')).toHaveLength(1));
  const [e] = sent('build_submit_fail');
  expect(e).toMatchObject({ form: 'new_build', champion: 'Darius', reason, reason_detail: detail, error_code: code, stage: 'rpc', online: 'true' });
  expect(e.elapsed_ms).toBeGreaterThanOrEqual(0);
  expect(typeof e.app_version).toBe('string');
  expect(sent('build_submit_invalid')).toHaveLength(0);
  const all = JSON.stringify(e);
  expect(all).not.toMatch(/비밀|요약|풀립니다|한 번|닉네임|가격표/); // 원문 문장·내용이 실리지 않는다
  expect(screen.getByRole('alert')).toBeDefined(); // 화면 오류 안내는 그대로
});

test('화면: 네트워크 실패는 reason network + reason_detail other (가짜 DB는 코드를 안 주면 42501을 붙인다 — 코드 생략은 위 단위 시험)', async () => {
  await open();
  fillWikiBuild();
  fakeState.rpcError = 'TypeError: Failed to fetch';
  fakeState.rpcErrorCode = null;
  submit();
  await waitFor(() => expect(sent('build_submit_fail')).toHaveLength(1));
  const [e] = sent('build_submit_fail');
  expect(e).toMatchObject({ reason: 'network', reason_detail: 'other', stage: 'rpc' });
});

test('trackEvent: 고정 목록 밖 값·글·uuid는 버린다 (reason_detail에 자유 문장 불가)', () => {
  deps.prod = () => true;
  trackEvent('build_submit_fail', { form: 'new_build', reason: 'other', reason_detail: '홍길동이 쓴 글', error_code: 'a@b.com', stage: 'rpc', message: '비밀' });
  const [e] = sent('build_submit_fail');
  expect(e.reason_detail).toBeUndefined();
  expect(e.error_code).toBeUndefined();
  expect(e.message).toBeUndefined();
  expect(e.stage).toBe('rpc');
});
