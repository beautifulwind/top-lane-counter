// 홈 「내 챔피언으로 탑 단골 이기기」 (SPEC 6-177): 상대 3명 고르기와 고른 내 챔피언 기억. DOM·Supabase를 부르지 않는다.
export const REGULARS = ['Gangplank', 'Darius', 'Yone'];
/** 내 챔피언이 상대 셋 중 하나일 때 그 자리를 채우는 순서 */
export const SUBSTITUTES = ['Renekton', 'Mordekaiser', 'Volibear'];
export const VS_CHAMPION_KEY = 'home:vsChampion';

/** 카드 3장의 상대 (항상 3개, 서로 다르고 내 챔피언과도 다르다) */
export function opponentsFor(mine) {
  const used = new Set(REGULARS);
  return REGULARS.map((r) => {
    if (r !== mine) return r;
    const next = SUBSTITUTES.find((s) => s !== mine && !used.has(s));
    used.add(next);
    return next;
  });
}

export function loadVsChampion() {
  try { return window.localStorage.getItem(VS_CHAMPION_KEY) || null; } catch { return null; }
}

export function saveVsChampion(id) {
  try { window.localStorage.setItem(VS_CHAMPION_KEY, id); } catch { /* 저장 못 해도 이번 화면에서는 그대로 쓴다 */ }
}

export const matchupPath = (target, mine, buildId) => `/champion/${target}/counter/${mine}${buildId ? `?build=${buildId}` : ''}`;
export const missingPath = (target, mine) => `/matchup/missing?target=${target}&mine=${mine}`;
