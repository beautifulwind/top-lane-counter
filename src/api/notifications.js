// 알림 접근 계층 (SPEC 6-17, 027). 알림은 DB 함수만 만든다 — 화면은 읽기와 읽음 처리만.
// /notifications를 열면 그 화면 맨 위 알림까지 한 번에 읽음 처리 → ☰·[알림]의 빨간 점이 꺼진다.
import { db } from './supabase';

function friendly(error, fallback) {
  const msg = error?.message ?? '';
  if (/[가-힣]/.test(msg)) return new Error(msg);
  return new Error(`${fallback} (${msg})`);
}

const NOTIFICATIONS_CHANGED = 'tlc:notifications-changed';
/** 읽음 처리 등으로 알림 개수가 바뀌었을 때 빨간 점이 다시 세도록 */
export function onNotificationsChanged(cb) {
  window.addEventListener(NOTIFICATIONS_CHANGED, cb);
  return () => window.removeEventListener(NOTIFICATIONS_CHANGED, cb);
}

/** 알림이 새로 왔거나(웹 푸시) 읽음 처리됐다 → 빨간 점이 다시 센다 */
export function announceNotificationsChanged() {
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
}

/**
 * 안 읽은 내 알림 개수 (빨간 점·마이페이지 [알림 보기]). RLS가 내 것만 돌려준다.
 * id 목록을 받지 않고 개수만 센다(count + head). 조건은 부분 인덱스 notifications_unread_idx (user_id) where read_at is null과 같다
 */
export async function getUnreadCount(userId) {
  const { count, error } = await db().from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', userId).is('read_at', null);
  if (error) throw friendly(error, '알림을 불러오지 못했습니다.');
  return count ?? 0;
}

export const NOTIFICATIONS_PAGE = 20;
const FIELDS = [
  // 089: comment_id(댓글 알림의 그 댓글)를 위해 칸 이름 대신 * — 089 전 DB에서도 같은 조회가 그대로 동작한다(없는 칸을 묻지 않음)
  '*',
  'counter:counters!notifications_counter_id_fkey(target_champion, counter_champion, status)',
  'proposal:edit_proposals!notifications_proposal_id_fkey(type, target_champion, counter_champion)',
  // author_id: 050 팔로우한 장인의 새 빌드 알림 → 그 장인 페이지 (숨겨진 빌드는 RLS가 빼서 null)
  // 1-E: 운영자가 받는 새 상대법·새 빌드 알림에 「장인 빌드」 표시를 붙이려고 작성자의 닉네임·장인 유형을 같은 조회에 조인 (프로필의 닉네임·장인 칸은 누구나 읽음)
  'build:builds!notifications_build_id_fkey(author_id, author:profiles!builds_author_id_fkey(nickname, influencer), counter:counters!builds_counter_id_fkey(target_champion, counter_champion))',
  'post:posts!notifications_post_id_fkey(title)',
].join(', ');
// 092(6-203): 요청 알림 두 종류의 챔피언 쌍. 092 전 DB에는 request_id 칸·관계가 없어 붙이면 오류(PGRST200 등) → 한 번 기억하고 빼고 다시 읽는다
const REQUEST_FIELD = 'request:build_requests!notifications_request_id_fkey(target_champion, counter_champion, status)';
let requestJoinMissing = false;
/** 시험용: 기억을 지운다 */
export function resetNotificationJoinForTest() { requestJoinMissing = false; }
const missingRequestJoin = (error) => /build_requests|request_id/.test(error?.message ?? '')
  && (['PGRST200', 'PGRST100', '42703', '42P01'].includes(error?.code) || /relationship|does not exist|schema cache/i.test(error?.message ?? ''));

/**
 * 내 알림 최신순(번호 큰 순) NOTIFICATIONS_PAGE개. before = 지금 화면 맨 아래 알림 번호 (더 보기).
 * 돌려주는 값: { rows, more } — more = 더 오래된 알림이 남았는가
 */
export async function getNotifications(userId, before = null) {
  const ask = (fields) => {
    let q = db().from('notifications').select(fields).eq('user_id', userId);
    if (before != null) q = q.lt('id', before);
    return q.order('id', { ascending: false }).limit(NOTIFICATIONS_PAGE + 1);
  };
  let { data, error } = requestJoinMissing ? { data: null, error: null } : await ask(`${FIELDS}, ${REQUEST_FIELD}`);
  if (requestJoinMissing || (error && missingRequestJoin(error))) {
    requestJoinMissing = true;
    ({ data, error } = await ask(FIELDS));
  }
  if (error) throw friendly(error, '알림을 불러오지 못했습니다.');
  return { rows: data.slice(0, NOTIFICATIONS_PAGE), more: data.length > NOTIFICATIONS_PAGE };
}

/** upto 번호까지 내 안 읽은 알림을 모두 읽음 처리. 처리한 시각(read_at에 들어간 값)을 돌려준다 */
export async function markAllNotificationsRead(upto) {
  const { data, error } = await db().rpc('mark_all_notifications_read', { p_upto: upto });
  if (error) throw friendly(error, '알림을 확인 처리하지 못했습니다.');
  announceNotificationsChanged();
  return data;
}

/** 알림 하나만 읽음 처리 (기존 DB 함수 mark_notifications_read에 id 하나만 넘긴다, 1.3 패치 1-D). 처리한 개수(0이면 이미 읽음)를 돌려준다 */
export async function markNotificationRead(id) {
  const { data, error } = await db().rpc('mark_notifications_read', { p_ids: [id] });
  if (error) throw friendly(error, '알림을 확인 처리하지 못했습니다.');
  announceNotificationsChanged();
  return data;
}
