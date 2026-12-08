// 화면 데이터 기억 (SPEC 6-171, 6-167 개선안 ③): 이전에 본 공개 화면 데이터를 메모리에만 둔다 (앱을 켜 둔 동안 화면을 오가도 유지, 새로 고치면 사라짐).
// useAsync의 cache 옵션이 쓴다 — 저장된 값이 있으면 로딩 없이 먼저 그리고 뒤에서 새로 받아(stale-while-revalidate) 달라졌을 때만 바꾼다.
// 기기에 영구 저장하지 않는다(상대법·빌드는 사람이 쓴 글이라 숨김·삭제가 생길 수 있다). 칭호 정보만 lib/titles.js가 따로 기기에 둔다.
//
// 키 = 종류(prefix) + 조회 조건(useAsync deps 전체 — 챔피언 id·상대 id·쪽·정렬·검색어·차단 목록 버전·사용자 id).
// 사용자별 값(내 표·저장 여부·차단으로 거른 목록)이 섞인 화면은 deps에 사용자 id가 들어 있어 다른 사람과 키가 겹치지 않고,
// 로그아웃·계정 전환 때는 전부 지운다(auth.jsx → clearScreenCache).
// 쓰기(빌드·상대법 등록·수정·숨김·삭제·추천·저장·신고·차단·링크) 직후에는 영향받는 종류를 지운다(invalidateScreenCache).

/** 종류별 최대 보관 시간 — 지나면 쓰지 않고 예전처럼 로딩 뒤 새로 받는다 */
export const SCREEN_CACHE_TTL = {
  champions: 24 * 60 * 60 * 1000, // 홈 챔피언 목록: Data Dragon(패치 때만 바뀜). getChampions가 새 패치를 따로 알린다
  championMap: 24 * 60 * 60 * 1000, // /builds의 챔피언 지도 (위와 같은 Data Dragon 값, 모양만 다름)
  champion: 5 * 60 * 1000, // 챔피언 화면 상대법 목록 (한 줄 요약·순서 — 바뀌는 일이 드묾)
  matchup: 3 * 60 * 1000, // 상대법 문서·빌드 (추천 수·새 빌드가 자주 바뀜)
  allBuilds: 5 * 60 * 1000, // /builds 한 쪽 (api/allBuilds가 1분 동안 같은 요청을 다시 쓴다)
};
const MAX_ENTRIES = 60; // 오래 켜 둬도 메모리가 늘지 않게 (가장 오래된 것부터 버린다)

let store = new Map(); // key → { at, value }

/** 저장된 값 (없거나 maxAge가 지났으면 undefined) */
export function readScreenCache(key, maxAge) {
  const hit = store.get(key);
  if (!hit) return undefined;
  if (!(Date.now() - hit.at < maxAge)) { store.delete(key); return undefined; }
  return hit.value;
}

export function writeScreenCache(key, value) {
  store.delete(key); // 넣은 순서 = 오래된 순서
  store.set(key, { at: Date.now(), value });
  while (store.size > MAX_ENTRIES) store.delete(store.keys().next().value);
}

export function dropScreenCache(key) { store.delete(key); }

/** 쓰기 직후: 이 종류들(prefix)의 저장을 지운다. 인자가 없으면 전부 */
export function invalidateScreenCache(...prefixes) {
  if (prefixes.length === 0) { store = new Map(); return; }
  for (const key of [...store.keys()]) if (prefixes.some((p) => key.startsWith(`${p}|`))) store.delete(key);
}

/** 로그아웃·계정 전환·탈퇴: 사용자별 값이 섞여 있을 수 있어 전부 지운다 */
export function clearScreenCache() { store = new Map(); }

/** 빌드·상대법 내용이 바뀌는 쓰기 뒤 (등록·수정·숨김·삭제·승인·난이도·링크·차단) */
export const invalidateContentScreens = () => invalidateScreenCache('champion', 'matchup', 'allBuilds');

/** 같은 값인가 (새로 받은 값이 같으면 화면을 다시 그리지 않으려고). 비교할 수 없으면 다르다고 본다 */
export function sameData(a, b) {
  if (a === b) return true;
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
}

/** 검사용 */
export const screenCacheSize = () => store.size;
export const screenCacheKeys = () => [...store.keys()];
