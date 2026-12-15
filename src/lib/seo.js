// 화면에서 쓰는 쪽: 경로가 바뀔 때 canonical·설명을 맞춘다. 문구와 대표 도메인은 seoText.js에 있다.
import { useEffect } from 'react';
import { DEFAULT_DESCRIPTION, canonicalUrl } from './seoText.js';

export * from './seoText.js';

function headTag(selector, make) {
  let el = document.head.querySelector(selector);
  if (!el) { el = make(); document.head.appendChild(el); }
  return el;
}

/** 경로·설명이 바뀔 때 canonical 링크와 description 메타를 맞춘다 (화면이 설명을 정하지 않았으면 기본 설명, null이면 원본 HTML의 설명을 그대로 둔다) */
export function useSeoMeta(pathname, description) {
  useEffect(() => {
    const link = headTag('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }));
    const href = canonicalUrl(pathname);
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
    if (description === null) return;
    const meta = headTag('meta[name="description"]', () => Object.assign(document.createElement('meta'), { name: 'description' }));
    const text = description || DEFAULT_DESCRIPTION;
    if (meta.getAttribute('content') !== text) meta.setAttribute('content', text);
  }, [pathname, description]);
}
