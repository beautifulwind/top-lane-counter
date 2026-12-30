// 홈 「많이 찾는 상대법」 (SPEC 6-186): 공개 빌드를 신뢰도순(090: 정렬 점수 → 평가 없음은 뒤 → 최신 → id 큰 순)으로 보고, 처음 나오는 상대법(상대 + 내 챔피언)만 차례로 고른다.
// 화면(api/homePopular.js getPopularMatchups)과 원본 HTML(src/prerender/data.js)이 같은 조회·같은 함수를 쓴다 → 순서가 같다.
// 상대법 주소 링크만 만들고 회원 글은 쓰지 않는다 — 그래서 차단한 사람의 빌드도 거르지 않는다(누가 보든 같은 목록).

export const POPULAR_MATCHUP_COUNT = 8;
/** 같은 상대법의 빌드가 여러 개일 수 있어 넉넉히 받는다 */
export const POPULAR_MATCHUP_FETCH = 60;
const ID = /^[A-Za-z0-9]+$/;

/** rows = [{ target_champion, counter_champion }] (이미 순서대로) → [{ target, mine }] 최대 count개 */
export function pickPopularMatchups(rows, count = POPULAR_MATCHUP_COUNT) {
  const seen = new Set();
  const out = [];
  for (const r of rows ?? []) {
    const target = r?.target_champion;
    const mine = r?.counter_champion;
    if (!ID.test(target ?? '') || !ID.test(mine ?? '')) continue;
    const key = `${target}/${mine}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ target, mine });
    if (out.length >= count) break;
  }
  return out;
}

/** 상대법 주소 (?build= 없음 = canonical과 같다) */
export const matchupHref = (target, mine) => `/champion/${target}/counter/${mine}`;
