// 상대법 요청 (092, SPEC 6-203). 함수 이름·인자는 supabase/migrations/092_build_requests.sql 그대로.
// 회원: request_build(상대, 내 챔피언) · cancel_build_request(요청) · report_build_request(요청, 이유, 내용)
// 읽기: build_requests_page(건너뛸 수, 개수, 'all'|'mine') · build_request_for(상대, 내 챔피언)
// 운영자: admin_build_requests(종류, 건너뛸 수, 개수) · hide_/restore_/delete_build_request
//
// 092를 운영 DB에 적용하기 전에도 다른 화면이 깨지지 않게 (2단계 웹을 092와 같은 날 배포하지만, 미리보기·순서가 어긋날 때를 위해):
// - 함수·표가 없다는 오류(또는 빈 응답)면 requestsMissing을 기억하고, 읽기는 null(= 요청 칸·버튼을 그리지 않음)을 돌려준다.
// - 그 밖의 읽기 오류도 null — 홈·상대법 화면은 요청 칸만 조용히 숨긴다 (쓰기 오류만 문장으로 보여 준다).
import { db } from './supabase';

export const REQUESTS_NOT_READY = '상대법 요청 기능을 준비하고 있습니다. 잠시 뒤 다시 시도해 주세요.';
export const REQUEST_PAGE = 5;

const MISSING_CODES = ['42703', '42P01', '42883', 'PGRST200', 'PGRST202', 'PGRST204', 'PGRST205'];
const ABOUT = /build_request|request_build|request_id|requests/;

/** 092 함수·표·칸이 아직 없다는 오류인가 */
export function isMissingRequests(error) {
  if (!error) return false;
  const msg = String(error.message ?? '');
  return ABOUT.test(msg) && (MISSING_CODES.includes(error.code) || /does not exist|schema cache|could not find/i.test(msg));
}

let requestsMissing = false; // 이번 실행에서 092가 없다고 확인함 → 다시 묻지 않는다 (새로 고치면 다시 확인)
/** 지금 DB에 요청 기능이 있다고 보나 (모르면 true) */
export const requestsReady = () => !requestsMissing;
/** 시험용: 기억을 지운다 */
export function resetRequestsForTest() { requestsMissing = false; }

const markMissing = (error) => {
  if (isMissingRequests(error)) requestsMissing = true;
};

function friendly(error, fallback) {
  if (isMissingRequests(error)) return new Error(REQUESTS_NOT_READY);
  const msg = String(error?.message ?? '');
  if (/[가-힣]/.test(msg)) return new Error(msg); // DB가 주는 한국어 사유 (로그인·비회원·닉네임·빌드 있음·숨김·활동 제한)
  if (/failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(msg)) {
    return new Error('인터넷 연결이 불안정합니다. 잠시 뒤 다시 눌러 주세요.');
  }
  if (error?.code === '42501' || /permission denied/i.test(msg)) return new Error('로그인한 뒤 요청할 수 있습니다.');
  return new Error(`${fallback} (${msg})`);
}

const CHAMP = /^[A-Za-z]{1,30}$/;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** 목록 한 줄을 화면 모양으로 (모르는 모양의 줄은 null) */
function cleanItem(r) {
  if (!r || !CHAMP.test(r.target ?? '') || !CHAMP.test(r.mine ?? '')) return null;
  return {
    id: r.id, target: r.target, mine: r.mine, status: r.status ?? 'open',
    createdAt: r.created_at ?? null, solvedAt: r.solved_at ?? null, buildId: r.build_id ?? null,
    waiting: num(r.waiting), joined: r.joined === true,
  };
}

/** 응답이 092 모양인가 (없는 함수를 흉내 낸 빈 응답 data null도 「없음」) */
const pageShape = (d) => d && typeof d === 'object' && Array.isArray(d.items);

/**
 * 요청 목록 한 쪽. scope = 'all'(기다리는 상대법, 최초 요청 순) | 'mine'(내 요청: 기다림 먼저, 그다음 완료 최근 순).
 * 돌려주는 값: { total, items, hasMore } — 092 전 DB·오류면 null (화면은 그 칸을 그리지 않음)
 */
export async function getRequestsPage(offset = 0, limit = REQUEST_PAGE, scope = 'all') {
  if (requestsMissing) return null;
  try {
    const { data, error } = await db().rpc('build_requests_page', { p_offset: offset, p_limit: limit, p_scope: scope });
    if (error) { markMissing(error); return null; }
    if (!pageShape(data)) return null;
    return { total: num(data.total), items: data.items.map(cleanItem).filter(Boolean), hasMore: data.has_more === true };
  } catch {
    return null;
  }
}

/**
 * 한 쌍의 요청 상태 (빌드 0개 상대법·아직 없는 상대법의 버튼). 092 전 DB·오류면 null (버튼을 그리지 않음).
 * 돌려주는 값: { publicBuilds, counterId, canRequest, blocked, request: { id, createdAt, waiting, joined } | null }
 */
export async function getRequestFor(target, mine) {
  if (requestsMissing || !CHAMP.test(target ?? '') || !CHAMP.test(mine ?? '') || target === mine) return null;
  try {
    const { data, error } = await db().rpc('build_request_for', { p_target: target, p_mine: mine });
    if (error) { markMissing(error); return null; }
    if (!data || typeof data !== 'object' || !('can_request' in data)) return null;
    const r = data.request;
    return {
      publicBuilds: num(data.public_builds), counterId: data.counter_id ?? null,
      canRequest: data.can_request === true, blocked: data.blocked ?? null,
      request: r ? { id: r.id, createdAt: r.created_at ?? null, waiting: num(r.waiting), joined: r.joined === true } : null,
    };
  } catch {
    return null;
  }
}

/** 요청하기·「나도 필요해요」 → { requestId, created, already, waiting } */
export async function requestBuild(target, mine) {
  const { data, error } = await db().rpc('request_build', { p_target: target, p_mine: mine });
  if (error) { markMissing(error); throw friendly(error, '요청하지 못했습니다.'); }
  if (!data) throw new Error(REQUESTS_NOT_READY);
  return { requestId: data.request_id, created: data.created === true, already: data.already === true, waiting: num(data.waiting) };
}

/** 내 요청 취소 → { waiting, removed } (마지막 사람이 취소하면 removed = 요청이 지워짐) */
export async function cancelRequest(requestId) {
  const { data, error } = await db().rpc('cancel_build_request', { p_request: requestId });
  if (error) { markMissing(error); throw friendly(error, '요청을 취소하지 못했습니다.'); }
  return { waiting: num(data?.waiting), removed: data?.removed === true };
}

/** 신고 이유 (DB 값 → 화면 글) */
export const REPORT_REASONS = [
  { key: 'troll', label: '장난·말이 안 되는 조합' },
  { key: 'spam', label: '도배' },
  { key: 'other', label: '기타(직접 쓰기)' },
];
export const REPORT_DETAIL_MAX = 200;

/** 요청 신고 (이유 troll·spam·other, 기타는 내용 필수 200자) */
export async function reportRequest(requestId, reason, detail = null) {
  const text = String(detail ?? '').trim();
  if (reason === 'other' && !text) throw new Error('기타 이유를 적어 주세요.');
  if ([...text].length > REPORT_DETAIL_MAX) throw new Error('신고 내용은 200자까지 쓸 수 있습니다.');
  const { error } = await db().rpc('report_build_request', { p_request: requestId, p_reason: reason, p_detail: text || null });
  if (error) { markMissing(error); throw friendly(error, '신고하지 못했습니다.'); }
}

// ---------------- 운영자 ----------------
/** 운영자 목록 탭: 기다림 / 신고 있음 / 숨김 / 완료 */
export const ADMIN_REQUEST_TABS = [
  { key: 'open', label: '기다림' },
  { key: 'reported', label: '신고 있음' },
  { key: 'hidden', label: '숨김' },
  { key: 'done', label: '완료' },
];

/** 운영자 목록 → { total, items, hasMore, fold } (092 전 DB·빈 응답이면 null = 칸을 그리지 않음, 그 밖의 오류는 던짐) */
export async function getAdminRequests(filter = 'open', offset = 0, limit = 20) {
  if (requestsMissing) return null;
  const { data, error } = await db().rpc('admin_build_requests', { p_filter: filter, p_offset: offset, p_limit: limit });
  if (error) {
    markMissing(error);
    if (isMissingRequests(error)) return null;
    throw friendly(error, '요청 목록을 불러오지 못했습니다.');
  }
  if (!pageShape(data)) return null;
  return {
    total: num(data.total), hasMore: data.has_more === true, fold: num(data.fold) || 3,
    items: data.items.filter((r) => r && r.target && r.mine).map((r) => ({
      id: r.id, target: r.target, mine: r.mine, status: r.status, createdAt: r.created_at ?? null, solvedAt: r.solved_at ?? null,
      buildId: r.build_id ?? null, hiddenAt: r.hidden_at ?? null, hideReason: r.hide_reason ?? null, waiting: num(r.waiting),
      reports: num(r.reports), reasons: r.report_reasons ?? {}, first: r.first ?? null,
    })),
  };
}

export async function hideRequest(requestId, reason) {
  const why = String(reason ?? '').trim();
  if (!why) throw new Error('숨기는 이유를 적어 주세요.');
  const { error } = await db().rpc('hide_build_request', { p_request: requestId, p_reason: why });
  if (error) throw friendly(error, '요청을 숨기지 못했습니다.');
}

export async function restoreRequest(requestId) {
  const { error } = await db().rpc('restore_build_request', { p_request: requestId });
  if (error) throw friendly(error, '요청을 다시 보이게 하지 못했습니다.');
}

export async function deleteRequest(requestId, reason = null) {
  const { error } = await db().rpc('delete_build_request', { p_request: requestId, p_reason: String(reason ?? '').trim() || null });
  if (error) throw friendly(error, '요청을 삭제하지 못했습니다.');
}
