// 빌드 신뢰도 평가 (090, SPEC 6-198). 쓰기는 rate_build 하나뿐(로그인·정식 회원·닉네임·활동 제한·공개 빌드·내 빌드 아님은 DB가 막는다).
// 내 평가는 build_ratings에서 내 줄만 읽힌다(RLS). 평가 인원수는 화면에 보이지 않는다.
//
// 090을 운영 DB에 적용하기 전에도 화면이 죽지 않게 (2단계 웹을 090과 같은 날 배포하지만, 미리보기·배포 순서가 어긋날 때를 위해):
// - 점수 칸(trust_score·trust_count·trust_rank)이 없다는 오류가 오면 trustMissing을 기억하고 예전 칸으로 다시 묻는다(withTrust) → 점수는 null = 「-」.
// - build_ratings 표가 없으면 내 평가는 「없음」(빈 값), rate_build가 없으면 저장할 때만 「준비 중」 안내.
import { db } from './supabase';
import { invalidateContentScreens } from '../lib/screenCache';
import { cleanTrust } from '../lib/trust';
import { invalidateAllBuilds } from './allBuilds';
import { invalidatePopularBuilds } from './homePopular';
import { publicBuilds } from './buildCount';

export const TRUST_NOT_READY = '빌드 평가 기능을 준비하고 있습니다. 잠시 뒤 다시 시도해 주세요.';

const MISSING_CODES = ['42703', '42P01', '42883', 'PGRST200', 'PGRST202', 'PGRST204', 'PGRST205'];

/** 090 칸·표·함수가 아직 없다는 오류인가 (없는 칸 42703, 표 42P01·PGRST205, 함수 42883·PGRST202, 관계 PGRST200) */
export function isMissingTrust(error) {
  if (!error) return false;
  const msg = String(error.message ?? '');
  const about = /trust_(score|count|rank|sum)|build_ratings|rate_build/.test(msg);
  return about && (MISSING_CODES.includes(error.code) || /does not exist|schema cache|could not find/i.test(msg));
}

let trustMissing = false; // 이번 실행에서 090 칸이 없다고 확인함 → 다시 묻지 않는다 (새로 고치면 다시 확인)

/** 지금 DB에 점수 칸이 있다고 보나 (모르면 true) */
export const trustReady = () => !trustMissing;

/**
 * 점수 칸을 넣어 묻고, 「칸 없음」이면 한 번만 빼고 다시 묻는다. make(withTrust: boolean) → Supabase 요청(then하면 { data, error }).
 * 돌려주는 값은 Supabase 응답 그대로 ({ data, error }).
 */
export async function withTrust(make) {
  if (!trustMissing) {
    const res = await make(true);
    if (!res?.error || !isMissingTrust(res.error)) return res;
    trustMissing = true;
  }
  return make(false);
}

function friendly(error) {
  if (isMissingTrust(error)) return new Error(TRUST_NOT_READY);
  const msg = String(error?.message ?? '');
  if (/[가-힣]/.test(msg)) return new Error(msg); // DB가 주는 한국어 사유 (로그인·비회원·닉네임·0~100·공개 빌드만·내 빌드·활동 제한)
  if (/failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(msg)) {
    return new Error('인터넷 연결이 불안정합니다. 잠시 뒤 다시 눌러 주세요.');
  }
  if (error?.code === '42501' || /permission denied/i.test(msg)) return new Error('로그인한 뒤 평가할 수 있습니다.');
  return new Error(`평가를 저장하지 못했습니다. (${msg})`);
}

/** 평가 저장(처음·고치기 같음) → { trust: 화면 점수 | null, mine: 내 점수 } */
export async function rateBuild(buildId, score) {
  const s = Math.round(Number(score));
  if (!Number.isFinite(s) || s < 0 || s > 100) throw new Error('평가 점수는 0~100 사이여야 합니다.');
  const { data, error } = await db().rpc('rate_build', { p_build_id: buildId, p_score: s });
  if (error) throw friendly(error);
  invalidateContentScreens(); // 6-171: 상대법·챔피언·/builds 화면 기억 (점수·순서가 바뀐다)
  invalidateAllBuilds(); // /builds 한 쪽 1분 기억
  invalidatePopularBuilds(); // 홈 「많이 찾는 상대법」(신뢰도순)
  return { trust: cleanTrust(data?.trust), mine: cleanTrust(data?.mine) ?? s };
}

/**
 * 이 상대법에서 내가 매긴 평가 { 빌드 id: 점수 }. 상대법 화면이 빌드와 함께 부른다.
 * 실패하거나 090 전이면 빈 값 — 「평가해 주세요」 안내만 보이고 화면은 그대로 열린다.
 */
export async function getMyRatingsInCounter(userId, counterRowId) {
  if (!userId) return {};
  try {
    const { data, error } = await db().from('build_ratings').select('build_id, score, builds!inner(counter_id)')
      .eq('user_id', userId).eq('builds.counter_id', counterRowId);
    if (error) return {};
    return Object.fromEntries((data ?? []).map((r) => [r.build_id, cleanTrust(r.score)]));
  } catch {
    return {};
  }
}

/**
 * 내가 평가한 빌드 id 전부 (운영자 일괄 평가 /admin/rate). → { ids: Set, ready: false면 090 전(표 없음) }
 * 090 전이 아닌 오류는 던진다.
 */
export async function getMyRatedIds(userId) {
  const ids = new Set();
  if (!userId) return { ids, ready: true };
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db().from('build_ratings').select('build_id').eq('user_id', userId)
      .order('build_id', { ascending: true }).range(from, from + 999);
    if (error) {
      if (isMissingTrust(error)) return { ids, ready: false };
      throw new Error(`내 평가를 불러오지 못했습니다. (${error.message})`);
    }
    for (const r of data ?? []) ids.add(r.build_id);
    if ((data ?? []).length < 1000) break;
  }
  return { ids, ready: true };
}

/**
 * 운영자 일괄 평가 (/admin/rate): 공개 빌드(배지·/builds와 같은 조건) 중 내가 아직 평가하지 않았고 내가 만들지 않은 것, 오래된 순.
 * → { items: [{ id, name, seq, summary, max_skill, patch, created_at, target, mine }], ready: false면 090 전(평가 표 없음) }
 * 공개 빌드를 1000개씩 이어 받는다 (출시 전후 규모). 차단은 거르지 않는다(운영자 평가용).
 */
export async function getUnratedBuilds(userId) {
  const [{ ids, ready }, rows] = await Promise.all([getMyRatedIds(userId), allPublicForRating()]);
  const items = rows
    .filter((b) => b.counter?.status === 'approved' && !ids.has(b.id) && b.author_id !== userId)
    .map((b) => ({
      id: b.id, name: b.name ?? null, seq: b.seq ?? null, summary: String(b.summary ?? '').trim(), max_skill: b.max_skill ?? null,
      patch: b.patch ?? null, created_at: b.created_at, target: b.counter.target_champion, mine: b.counter.counter_champion,
    }));
  return { items, ready };
}

async function allPublicForRating() {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await publicBuilds('id, name, seq, summary, max_skill, patch, created_at, author_id', 'target_champion, counter_champion, status')
      .order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, from + 999);
    if (error) throw new Error(`빌드 목록을 불러오지 못했습니다. (${error.message})`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return rows;
}

/** 검사용: 「칸 없음」 기억을 지운다 */
export function resetTrustForTest() {
  trustMissing = false;
}
