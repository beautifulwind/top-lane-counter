// 홈 「많이 찾는 상대법」 (SPEC 6-186) 조회. 공개 빌드(배지·/builds와 같은 publicBuilds 조건)를 신뢰도순으로 보고 처음 나오는 상대법을 고른다.
// 090(6-198): 순서 = 정렬 점수(trust_rank) 높은 순 → 평가 없는 빌드는 뒤 → 최신 → id 큰 순. 090 전 DB(칸 없음)면 최신 → id 큰 순.
// 「라인전 100프로 보장 빌드 top3」(6-157)는 090과 함께 홈에서 지웠다(Q3) — 그 조회(getPopularBuilds)도 없앴다.
// 비로그인도 읽을 수 있다(builds·counters는 RLS가 공개 줄만 돌려준다). 10분 동안 다시 쓰고, 빌드·상대법·평가가 바뀌면 지운다.
import { publicBuilds } from './buildCount';
import { withTrust } from './ratings';
import { POPULAR_MATCHUP_FETCH, pickPopularMatchups } from '../lib/popularMatchups';

export const POPULAR_TTL_MS = 10 * 60 * 1000;

/** 빌드 등록·수정·숨김, 상대법 승인·숨김, 평가 직후 → 다음에 홈에서 새로 받는다 */
export function invalidatePopularBuilds() {
  matchupsCached = null;
}

let matchupsCached = null; // { at, promise }
/** 많이 찾는 상대법이 읽는 빌드 칸 (상대법 칸은 publicBuilds가 붙인다) — 시험에서 검색 목록 요청과 구분 */
export const POPULAR_MATCHUPS_SELECT = 'id, created_at';

const matchupsQuery = (trust) => {
  const q = publicBuilds(POPULAR_MATCHUPS_SELECT, 'target_champion, counter_champion, status');
  return (trust ? q.order('trust_rank', { ascending: false, nullsFirst: false }) : q)
    .order('created_at', { ascending: false }).order('id', { ascending: false })
    .limit(POPULAR_MATCHUP_FETCH);
};

/** [{ target, mine }] 최대 POPULAR_MATCHUP_COUNT개. 실패하면 캐시하지 않고 던진다(화면은 섹션을 숨긴다) */
export function getPopularMatchups() {
  if (matchupsCached && Date.now() - matchupsCached.at < POPULAR_TTL_MS) return matchupsCached.promise;
  const entry = { at: Date.now(), promise: null };
  entry.promise = withTrust(matchupsQuery)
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
