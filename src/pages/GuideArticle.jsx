import { Link, useLocation } from 'react-router-dom';
import NotFound from './NotFound';
import { GUIDE_DATE, findGuide, guideDescription, guideNeighbors, guidePath, parseGuide } from '../data/guides';
import { seoProps } from '../lib/seoText';

/**
 * 가이드 글 (/guide/:slug, SPEC 6-208) — 사이트가 직접 쓴 글. 본문은 src/data/guides.js의 원문을 그대로 그린다.
 * 원본 HTML에도 같은 글이 들어간다(scripts/prerender-static.mjs가 이 화면을 빌드 때 그린다). 주소의 마지막 칸으로 글을 찾는다.
 */
export default function GuideArticle() {
  const slug = useLocation().pathname.split('/').filter(Boolean)[1];
  const guide = findGuide(slug);
  if (!guide) return <NotFound />;
  const { prev, next } = guideNeighbors(slug);
  return (
    <article className="legal info-page guide-article">
      <h1 className="doc-title" {...seoProps({ title: guide.title, description: guideDescription(guide) })}>{guide.title}</h1>
      <p className="doc-sub">작성일: {GUIDE_DATE}</p>
      {parseGuide(guide.source).map((b, i) => {
        if (b.t === 'h2') return <h2 key={i}>{b.text}</h2>;
        if (b.t === 'ul') return <ul key={i}>{b.items.map((t, j) => <li key={j}>{t}</li>)}</ul>;
        return <p key={i}>{b.text}</p>;
      })}
      <nav className="guide-end" aria-label="가이드 글 안내">
        <p><Link to="/">상대법 보러 가기</Link></p>
        <p>
          다른 가이드 글:{' '}
          {prev && <><Link to={guidePath(prev.slug)} rel="prev">이전 글 — {prev.title}</Link>{' · '}</>}
          {next && <><Link to={guidePath(next.slug)} rel="next">다음 글 — {next.title}</Link>{' · '}</>}
          <Link to="/guide">가이드 글 목록</Link>
        </p>
      </nav>
    </article>
  );
}
