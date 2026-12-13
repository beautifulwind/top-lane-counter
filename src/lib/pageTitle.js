// 브라우저 탭 제목 (SPEC 3장): "화면 제목 - 탑신병자", 홈은 "탑신병자 - 롤 라인전 공략"(검색용), 운영자 화면은 앞에 "[운영]".
// 화면 제목 = 본문의 첫 h1 글자 (h1에 data-page-title이 있으면 그 값). 페이지마다 따로 적지 않아도
// 데이터를 불러와 제목이 바뀌면 탭 제목도 따라 바뀐다 (Layout이 본문을 지켜본다).
import { useEffect, useState } from 'react';
import { SITE_NAME, SITE_SEO_NAME } from './legal';
import { isChampionPath, useSeoMeta } from './seo';

export function pageTitle(pathname, heading) {
  const h = (heading ?? '').replace(/\s+/g, ' ').trim();
  if (pathname === '/' || !h) return SITE_SEO_NAME;
  if (isChampionPath(pathname)) return `${h} 상대법·빌드 - ${SITE_NAME}`; // 검색용 (SPEC 6-142)
  return `${pathname.startsWith('/admin') ? '[운영] ' : ''}${h} - ${SITE_NAME}`;
}

/** mainRef 안의 첫 h1을 지켜보며 document.title을 맞춘다 */
export function usePageTitle(mainRef, pathname) {
  const [heading, setHeading] = useState('');
  useSeoMeta(pathname, heading); // 대표 주소·설명도 같은 화면 이름으로 맞춘다 (SPEC 6-142)
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return undefined;
    const update = () => {
      const h1 = main.querySelector('h1');
      const heading = h1?.dataset.pageTitle ?? h1?.textContent;
      const next = pageTitle(pathname, heading);
      if (document.title !== next) document.title = next;
      setHeading((prev) => { const h = (heading ?? '').replace(/\s+/g, ' ').trim(); return prev === h ? prev : h; });
    };
    update();
    const watcher = new MutationObserver(update);
    watcher.observe(main, { childList: true, subtree: true, characterData: true });
    return () => watcher.disconnect();
  }, [mainRef, pathname]);
}
