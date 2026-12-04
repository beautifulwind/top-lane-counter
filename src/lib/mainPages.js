import { CHAMPION_PATH, MATCHUP_PATH } from './mainPagePaths';

// 6-152: 챔피언·상대법 화면은 처음 쓸 때 불러온다 (App.jsx lazyPage) → 홈·/builds·/login 첫 로딩이 가벼워진다.
// 같은 import()를 여러 번 불러도 파일은 한 번만 받으므로 미리 받기와 lazyPage가 같은 함수를 쓴다.
export const loadChampion = () => import('../pages/Champion');
export const loadMatchup = () => import('../pages/Matchup');

const quiet = (load) => load().catch(() => {}); // 미리 받기 실패는 조용히 — 실제로 열 때 lazyPage가 다시 받고 자동 새로고침을 맡는다

/**
 * 앱 시작 때 한 번 (index.jsx).
 * - /champion/… 으로 바로 들어오면(광고 랜딩) 그 화면 조각을 바로 받기 시작한다.
 *   운영 빌드는 index.html의 미리 받기(vite.config.js mainPagePreload)가 앱 파일과 동시에 받아 두므로 여기서는 이미 받은 것을 쓴다.
 * - 다른 화면으로 들어오면 첫 화면이 뜬 뒤 한가할 때 두 화면을 미리 받아 둔다 (홈 → 챔피언 → 상대법 이동이 바로 열리게).
 */
export function preloadMainPages(path = window.location.pathname) {
  if (MATCHUP_PATH.test(path)) quiet(loadMatchup);
  else if (CHAMPION_PATH.test(path)) quiet(loadChampion);
  const later = () => {
    const run = () => { quiet(loadChampion); quiet(loadMatchup); };
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 1000);
  };
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
}
