import { Suspense, lazy } from 'react';
import { PageLoading } from '../components/Status';
import { safeImport } from './chunkRecovery';

/**
 * 자주 안 쓰는 화면(운영자·감독관 /admin, 제안·빌드 작성, 방침·약관, 6-124부터 마이페이지·설정·자유게시판·문의·알림·내 제안/빌드)은
 * 처음 들어갈 때만 불러온다 — 첫 화면(홈·챔피언·매치업·로그인)의 자바스크립트가 작아진다. 불러오는 동안은 "불러오는 중…".
 * 새 배포 뒤 옛 조각 파일을 못 받으면 lib/chunkRecovery.js가 복구한다(6-162: 60초에 한 번만 자동 새로고침, 기다리는 워커는 교체).
 */
export function lazyPage(load) {
  const Page = lazy(() => safeImport(load));
  return function LazyPage(props) {
    return (
      <Suspense fallback={<PageLoading />}>
        <Page {...props} />
      </Suspense>
    );
  };
}
