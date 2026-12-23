// 홈 「라인전 100프로 보장 빌드 top3」 (SPEC 6-157). 공개 빌드(배지·/builds와 같은 publicBuilds 조건) 중 추천 수 많은 순 → 최신 → id 큰 순.
// /builds 「추천순」(085 all_builds_page)과 달리 장인 빌드를 따로 앞세우지 않는다 — 그래서 085를 쓰지 않고 표를 직접 읽는다(DB 변경 없음).
// 비로그인도 읽을 수 있다(builds·counters는 RLS가 공개 줄만 돌려준다). 추천 수는 순서에만 쓰고 화면에는 보이지 않는다.
// 내가 차단한 사람의 빌드는 화면이 빼므로(061) 넉넉히 POPULAR_FETCH개를 받는다. 10분 동안 다시 쓰고, 빌드·상대법이 바뀌면 지운다.
import { publicBuilds } from './buildCount';
import { POPULAR_MATCHUP_FETCH, pickPopularMatchups } from '../lib/popularMatchups';

export const POPULAR_FETCH = 10;
export const POPULAR_TTL_MS = 10 * 60 * 1000;
export const POPULAR_SELECT = 'id, name, seq, summary, up_count, created_at, author_id, author:profiles!builds_author_id_fkey(influencer)';

/** 추천 많은 순 → 최신 → id 큰 순 (서버도 같은 순서로 주지만, 같은 기준으로 한 번 더 맞춘다) */
export const comparePopular = (a, b) => (b.up ?? 0) - (a.up ?? 0)
  || String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))
  || b.id - a.id;

let cached = null; // { at, promise }

async function load() {
  const { data, error } = await publicBuilds(POPULAR_SELECT, 'target_champion, counter_champion, status')
    .order('up_count', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false })
    .limit(POPULAR_FETCH);
  if (error) throw new Error(`인기 빌드를 불러오지 못했습니다. (${error.message})`);
  return (data ?? [])
    .filter((b) => b.counter?.status === 'approved')
    .map((b) => {
      const a = Array.isArray(b.author) ? b.author[0] : b.author;
      return {
        id: b.id, name: b.name ?? null, seq: b.seq ?? null, summary: String(b.summary ?? '').trim(), up: b.up_count ?? 0,
        created_at: b.created_at, author_id: b.author_id ?? null,
        author: a?.influencer ? { influencer: a.influencer } : null,
        target: b.counter.target_champion, mine: b.counter.counter_champion,
      };
    })
    .sort(comparePopular);
}

/** 인기 빌드 후보(최대 POPULAR_FETCH개, 차단 거르기 전). 실패하면 캐시하지 않고 오류를 던진다(화면은 섹션을 숨긴다) */
export function getPopularBuilds() {
  if (cached && Date.now() - cached.at < POPULAR_TTL_MS) return cached.promise;
  const entry = { at: Date.now(), promise: null };
  entry.promise = load().catch((e) => {
    if (cached === entry) cached = null;
    throw e;
  });
  cached = entry;
  return entry.promise;
}

/** 빌드 등록·수정·숨김, 상대법 승인·숨김 직후 → 다음에 홈에서 새로 받는다 */
export function invalidatePopularBuilds() {
  cached = null;
  matchupsCached = null;
}

// ---------------- 6-186 「많이 찾는 상대법」 ----------------
let matchupsCached = null; // { at, promise }
/** 많이 찾는 상대법이 읽는 빌드 칸 (상대법 칸은 publicBuilds가 붙인다) — 시험에서 검색 목록 요청과 구분 */
export const POPULAR_MATCHUPS_SELECT = 'id, up_count';

/** [{ target, mine }] 최대 POPULAR_MATCHUP_COUNT개. 실패하면 캐시하지 않고 던진다(화면은 섹션을 숨긴다) */
export function getPopularMatchups() {
  if (matchupsCached && Date.now() - matchupsCached.at < POPULAR_TTL_MS) return matchupsCached.promise;
  const entry = { at: Date.now(), promise: null };
  entry.promise = publicBuilds(POPULAR_MATCHUPS_SELECT, 'target_champion, counter_champion, status')
    .order('up_count', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false })
    .limit(POPULAR_MATCHUP_FETCH)
    .then(({ data, error }) => {
      if (error) throw new Error(`많이 찾는 상대법을 불러오지 못했습니다. (${error.message})`);
      return pickPopularMatchups((data ?? []).filter((b) => b.counter?.status === 'approved').map((b) => b.counter));
    })
    .catch((e) => {
      if (matchupsCached === entry) matchupsCached = null;
      throw e;
    });
  matchupsCached = entry;
  return entry.promise;
}
