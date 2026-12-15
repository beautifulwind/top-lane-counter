// 브라우저 탭 제목 (SPEC 3장): "화면 제목 - 탑신병자", 홈은 "탑신병자 - 롤 탑 상대법·라인전 공략"(검색용), 운영자 화면은 앞에 "[운영]".
// 화면 제목 = 본문의 첫 h1 글자 (h1에 data-page-title이 있으면 그 값 — 검색용 제목, data-page-desc는 설명. lib/seo.js의 seoProps). 페이지마다 따로 적지 않아도
// 데이터를 불러와 제목이 바뀌면 탭 제목도 따라 바뀐다 (Layout이 본문을 지켜본다).
import { useEffect, useRef, useState } from 'react';
import { SITE_NAME, SITE_SEO_NAME } from './legal';
import { useSeoMeta } from './seo';

export function pageTitle(pathname, heading) {
  const h = (heading ?? '').replace(/\s+/g, ' ').trim();
  if (pathname === '/' || !h) return SITE_SEO_NAME;
  return `${pathname.startsWith('/admin') ? '[운영] ' : ''}${h} - ${SITE_NAME}`;
}

/** mainRef 안의 첫 h1을 지켜보며 document.title을 맞춘다 */
export function usePageTitle(mainRef, pathname) {
  const [description, setDescription] = useState(null); // null = 아직 정하지 않음 (원본 HTML의 설명을 그대로)
  const first = useRef(pathname); // 처음 연 화면은 h1이 나올 때까지 원본 HTML의 제목·설명을 그대로 둔다 (6-181) — 로딩 중에 홈 제목으로 바뀌지 않게
  useSeoMeta(pathname, description); // 대표 주소·설명도 함께 맞춘다 (SPEC 6-142·6-179)
  useEffect(() => {
    const main = mainRef.current;
    if (first.current !== pathname) first.current = null;
    if (!main) return undefined;
    const update = () => {
      const h1 = main.querySelector('h1');
      if (!h1 && first.current === pathname) return;
      const heading = h1?.dataset.pageTitle ?? h1?.textContent;
      const next = pageTitle(pathname, heading);
      if (document.title !== next) document.title = next;
      setDescription(h1?.dataset.pageDesc ?? '');
    };
    update();
    const watcher = new MutationObserver(update);
    watcher.observe(main, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-page-title', 'data-page-desc'] });
    return () => watcher.disconnect();
  }, [mainRef, pathname]);
}
