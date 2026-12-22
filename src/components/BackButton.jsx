import { Link, useLocation } from 'react-router-dom';
import { ArrowLeftIcon } from './Icons';
import { useGoBack } from '../lib/historyNav';

/**
 * 상단 바 왼쪽 ← 뒤로 가기 (SPEC 6-78). 앱·홈 화면 앱(PWA)에는 브라우저 뒤로 가기가 없어서 둔다.
 * 안 보이는 화면:
 *  - 홈(첫 챔피언 선택)·로그인·닉네임 정하기: 돌아갈 곳이 없거나 흐름 중간이라 필요 없다.
 *  - 본문에 이미 "← …" 돌아가기 링크가 있는 운영자 화면(회원·장인·문의·신고): 중복을 피한다.
 * 리뷰 반영: 자유게시판 글·글쓰기·고치기에도 보인다 (iOS 앱에는 이것 말고 뒤로 갈 길이 없다). 화면 안 "← …"·[취소]와 같은 동작.
 */
const NO_BACK = [/^\/$/, /^\/login$/, /^\/welcome$/];
const HAS_OWN_BACK = [/^\/admin\/(members|members\/[^/]+|influencers|inquiries|reports)$/];

const clean = (pathname) => (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname);

export function showsBackButton(pathname) {
  const p = clean(pathname);
  return ![...NO_BACK, ...HAS_OWN_BACK].some((re) => re.test(p));
}

/** 이전 기록이 없을 때(주소로 바로 들어옴) 갈 곳: 게시판 글·글쓰기 → 목록, 글 고치기 → 그 글, 나머지 → 홈 */
export function backFallback(pathname) {
  const p = clean(pathname);
  const edit = p.match(/^\/board\/([^/]+)\/edit$/);
  if (edit) return `/board/${edit[1]}`;
  if (/^\/board\/[^/]+$/.test(p)) return '/board';
  return '/';
}

export default function BackButton() {
  const { pathname } = useLocation();
  // 이전 기록이 있으면 한 걸음 뒤로, 없으면 backFallback으로 (기록을 바꿔서 — 사이트 밖으로 나가지 않게)
  const goBack = useGoBack(backFallback(pathname));
  if (!showsBackButton(pathname)) return null;
  return (
    <button type="button" className="back-btn" aria-label="뒤로 가기" onClick={goBack}>
      <ArrowLeftIcon size={22} />
    </button>
  );
}

/**
 * 화면 안 "← …" 돌아가기·[취소] (리뷰 반영): 상단 ←와 같은 동작 — 이전 기록이 있으면 한 걸음 뒤로, 없으면 fallback으로.
 * 링크 모양·주소(href)는 그대로 두어 새 탭 열기·화면 읽기 프로그램에서도 갈 곳이 보인다.
 */
export function BackLink({ fallback, className, children }) {
  const goBack = useGoBack(fallback);
  return (
    <Link
      to={fallback} className={className}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // 새 탭 열기 등은 브라우저대로
        e.preventDefault();
        goBack();
      }}
    >
      {children}
    </Link>
  );
}
