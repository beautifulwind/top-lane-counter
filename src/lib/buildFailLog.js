// 빌드 저장 실패 GA 값 만들기 (SPEC 6-206). 모두 고정 목록의 이름만 돌려준다 — 오류 문장·닉네임·빌드 내용은 어디에도 담지 않는다.
// 화면 동작(검사·문구·저장 흐름)은 건드리지 않는다: 이미 만들어진 오류·검사 문장을 읽어 분류만 한다.

/** build_submit_invalid의 validation_field */
export const VALIDATION_FIELDS = ['runes', 'spells', 'items', 'skill', 'name', 'doc'];
/** build_submit_fail의 reason_detail */
export const REASON_DETAILS = ['throttle', 'restricted', 'no_nickname', 'not_logged_in', 'item_unknown', 'counter_missing', 'skill_format', 'name_len', 'conflict', 'other'];
/** build_submit_fail의 stage */
export const FAIL_STAGES = ['rpc', 'after_save'];

// 화면 검사 문장(wikiBuildProblem·buildProblem·seqProblem·docProblem) → 어느 칸 때문인가. 위에서부터 먼저 맞는 것.
const FIELD_RULES = [
  ['name', /빌드 이름/],
  ['spells', /소환사 주문|강타/],
  ['skill', /선마|스킬/],
  ['runes', /룬|경로|파편/],
  ['items', /아이템|핵심 템트리|골드/],
  ['doc', /한 줄 요약|딜교법|특이사항|레벨 내용|레벨은 1~18/],
];

/** 화면 검사 문장 → validation_field. 목록에 없으면 other (예: 「바뀐 내용이 없습니다.」) */
export function validationField(problem) {
  const text = String(problem ?? '');
  return (FIELD_RULES.find(([, re]) => re.test(text)) ?? ['other'])[0];
}

// 서버가 내는 문장·코드 → 고정 이름 (db 038·056·065·068 함수). 코드가 있으면 코드를 먼저 본다.
const DETAIL_RULES = [
  ['restricted', /활동이 제한된 상태/],
  ['no_nickname', /닉네임을 정해야/],
  ['not_logged_in', /로그인이 필요/],
  ['item_unknown', /종류를 모르는 핵심 템트리/],
  ['counter_missing', /빌드를 등록할 상대법을 찾지 못/],
  ['skill_format', /스킬 순서/],
  ['name_len', /빌드 이름은 \d+자 이하/],
  ['conflict', /먼저 수정했/],
  ['throttle', /초에 한 번 할 수 있/],
];
const DETAIL_CODES = { TL423: 'restricted', TL412: 'conflict' };

/** 서버·네트워크 오류 → reason_detail (REASON_DETAILS 중 하나) */
export function reasonDetail(error) {
  const byCode = DETAIL_CODES[String(error?.code ?? '')];
  if (byCode) return byCode;
  const text = String(error?.message ?? error ?? '');
  return (DETAIL_RULES.find(([, re]) => re.test(text)) ?? ['other'])[0];
}

/** DB·API 오류 코드 모양만 통과 (23514 · 42501 · TL423 · P0002 · PGRST301 …). 아니면 생략 */
const CODE_SHAPE = /^(\d{5}|TL\d{3}|P\d{4}|PGRST\d{3})$/;
export function errorCode(error) {
  const c = String(error?.code ?? '');
  return CODE_SHAPE.test(c) ? c : undefined;
}

/** 없는 값·목록 밖 값은 other(또는 첫 값) */
export const pick = (list, v, fallback = 'other') => (list.includes(v) ? v : fallback);

/** 등록 버튼을 누른 뒤 걸린 시간(ms, 정수). 시계를 못 읽으면 생략 */
export function elapsedMs(startedAt, now = Date.now()) {
  return Number.isFinite(startedAt) ? Math.max(0, Math.round(now - startedAt)) : undefined;
}

/** navigator.onLine 모르면 생략 */
export const onlineNow = () => (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : undefined);

/** build_submit_fail의 변수 (reason은 analytics.classifyError 값을 따로 넣는다) */
export function failParams(error, startedAt) {
  return {
    error_code: errorCode(error),
    reason_detail: pick(REASON_DETAILS, reasonDetail(error)),
    stage: pick(FAIL_STAGES, error?.stage, 'rpc'), // 지금 저장 흐름의 실패는 모두 저장 호출 단계(별점 저장 실패는 던지지 않는다)
    online: onlineNow(),
    elapsed_ms: elapsedMs(startedAt),
  };
}
