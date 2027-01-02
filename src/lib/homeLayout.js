// 메인 화면 배치 설정 (1.3 패치 1-B2, SPEC 6-94 → 1.5 패치 6-157 「전체 빌드 둘러보기」 홈). 한 곳에서만 정한다.

/**
 * 홈 화면 위에서 아래 순서 (6-157, 6-214). 위치를 바꾸려면 이 배열 순서만 바꾼다.
 * vsRegulars = 내 챔피언으로 탑 단골 이기기(6-177), champions = 상대 챔피언(검색창 + 격자), influencers = 장인 줄
 */
// 6-186: matchups = 많이 찾는 상대법(허브 아래), faq = 자주 묻는 질문(맨 아래). 원본 HTML(src/prerender/html.js)도 같은 순서 — 장인 줄·단골 칸은 원본에 없다
// 090(6-198, Q3): 「라인전 100프로 보장 빌드 top3」(popular) 섹션은 지웠다 — 대체 노출 없음
// 092(6-203, Q10): 「고수를 기다리는 상대법」(requests)을 맨 앞(예전 top3 자리)에 — 092 전 DB면 그리지 않는다. 원본 HTML에는 없다
// 6-214: 「챔피언별 롤 상대법 모음」(champions)을 헤더 바로 아래 맨 위로. title = 닉네임 안내 + h1 + 「전체 빌드 둘러보기」·알약 줄(한 덩어리) — 나머지는 예전 순서 그대로 그 아래
export const HOME_SECTIONS = ['champions', 'title', 'requests', 'vsRegulars', 'matchups', 'influencers', 'faq'];

/** 챔피언 격자를 "상대법 많은 순"으로 그리려고 상대법 수를 기다리는 최대 시간. 넘으면 가나다순으로 그리고 늦게 와도 다시 섞지 않는다 */
export const CHAMP_ORDER_WAIT_MS = 1200;

/** 메인 장인 줄에 보이는 장인 수 (최근 활동순, 사진 없는 장인은 맨 뒤) */
export const HOME_INFLUENCER_COUNT = 8;

/** 사진 없는 장인을 뒤로 보내기 위해 먼저 받아 오는 장인 수 (이 중 사진 있는 순서로 앞 HOME_INFLUENCER_COUNT명만 보인다) */
export const HOME_INFLUENCER_FETCH = 20;

/** 챔피언 격자가 접힌 상태에서 보이는 줄 수 */
export const CHAMP_VISIBLE_ROWS = 4;

/**
 * 격자의 지금 한 줄 칸 수. CSS(auto-fill)가 화면 폭에 따라 정하므로 계산하지 않고 브라우저가 정한 칸 목록(grid-template-columns)을 센다.
 * 못 읽으면(0) 호출한 쪽이 기본값을 쓴다.
 */
export function gridColumnCount(el) {
  if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return 0;
  const cols = window.getComputedStyle(el).gridTemplateColumns;
  if (!cols || cols === 'none') return 0;
  return cols.trim().split(/\s+/).filter((c) => /^[\d.]+px$/.test(c)).length;
}
