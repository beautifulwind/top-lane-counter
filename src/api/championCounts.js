// 홈 챔피언 격자 순서용 "챔피언별 공개 상대법 수" (SPEC 6-157). 격자 칸 = 상대 챔피언(counters.target_champion) → 그 챔피언 화면의 상대법 수.
// 공개(approved) 상대법의 target_champion 칸 하나만 받아 화면에서 센다(2026-12-05 운영 93줄). DB 변경 없음 — 비로그인도 읽는 표(RLS가 공개 줄만).
// 1000줄씩 이어 받는다(Supabase 기본 상한). 10분 동안 다시 쓰고, 상대법 승인·숨김 직후 지운다.
// 상대법이 수천 개가 되면 읽기 함수(home_champion_counts, SPEC 6-157의 초안)로 바꾼다.
import { db } from './supabase';

export const COUNTS_PAGE = 1000;
export const COUNTS_TTL_MS = 10 * 60 * 1000;
export const COUNTS_SELECT = 'target_champion';

let cached = null; // { at, promise }

async function load() {
  const counts = new Map();
  for (let from = 0; ; from += COUNTS_PAGE) {
    const { data, error } = await db().from('counters').select(COUNTS_SELECT).eq('status', 'approved')
      .order('id', { ascending: true }).range(from, from + COUNTS_PAGE - 1);
    if (error) throw new Error(`상대법 수를 불러오지 못했습니다. (${error.message})`);
    for (const r of data ?? []) if (r.target_champion) counts.set(r.target_champion, (counts.get(r.target_champion) ?? 0) + 1);
    if (!data || data.length < COUNTS_PAGE) return counts;
  }
}

/** Map(챔피언 id → 공개 상대법 수). 실패하면 캐시하지 않고 오류를 던진다(격자는 가나다순 그대로) */
export function getChampionCounterCounts() {
  if (cached && Date.now() - cached.at < COUNTS_TTL_MS) return cached.promise;
  const entry = { at: Date.now(), promise: null, value: null };
  entry.promise = load().then((v) => { entry.value = v; return v; }).catch((e) => {
    if (cached === entry) cached = null;
    throw e;
  });
  cached = entry;
  return entry.promise;
}

/** 6-171: 이미 받아 둔 값(10분 안)이 있으면 바로 (없으면 null) — 홈에 돌아왔을 때 격자 순서를 기다리지 않게 */
export function peekChampionCounterCounts() {
  return cached && cached.value && Date.now() - cached.at < COUNTS_TTL_MS ? cached.value : null;
}

export function invalidateChampionCounts() {
  cached = null;
}

/** 상대법 많은 순 → 같으면 가나다(ko). champions는 바꾸지 않고 새 배열을 돌려준다 */
export function sortByCounterCount(champions, counts) {
  if (!counts || counts.size === 0) return champions;
  return [...champions].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'ko'));
}
