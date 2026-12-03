import { Suspense, lazy } from 'react';
import { Loading } from '../components/Status';
import { CHUNK_RELOAD_KEY as RELOAD_KEY } from './reloadGuard';

/**
 * 자주 안 쓰는 화면(운영자·감독관 /admin, 제안·빌드 작성, 방침·약관, 6-124부터 마이페이지·설정·자유게시판·문의·알림·내 제안/빌드)은
 * 처음 들어갈 때만 불러온다 — 첫 화면(홈·챔피언·매치업·로그인)의 자바스크립트가 작아진다. 불러오는 동안은 "불러오는 중…".
 */
export function lazyPage(load) {
  // 새 버전을 배포한 뒤에는 옛 화면 조각 파일이 사라져 불러오기가 실패할 수 있다 → 한 번만 새로고침해서 새 버전을 받는다
  const Page = lazy(() => load().then(
    (module) => {
      try { sessionStorage.removeItem(RELOAD_KEY); } catch { /* 저장소를 못 써도 화면은 그대로 */ }
      return module;
    },
    (error) => {
      try {
        if (!sessionStorage.getItem(RELOAD_KEY)) {
          sessionStorage.setItem(RELOAD_KEY, '1');
          window.location.reload();
          return new Promise(() => {}); // 새로고침되는 동안 "불러오는 중…"
        }
      } catch { /* 저장소를 못 쓰면 아래에서 그냥 오류 */ }
      throw error; // 이미 한 번 새로고침했으면 오류 화면(ErrorBoundary)
    },
  ));
  return function LazyPage(props) {
    return (
      <Suspense fallback={<Loading />}>
        <Page {...props} />
      </Suspense>
    );
  };
}
// 6-124: 첫 화면에 필요 없는 마이페이지·자유게시판·문의·알림·내 제안/빌드 화면도 처음 들어갈 때 불러온다
