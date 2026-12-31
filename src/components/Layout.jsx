import { useEffect, useRef } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import BackButton from './BackButton';
import ErrorBoundary from './ErrorBoundary';
import { ShieldIcon } from './Icons';
import SiteMenu from './SiteMenu';
import StoreLinks from './StoreLinks';
import AnalyticsSetting from './AnalyticsSetting';
import { pushKindFromPath, trackEvent } from '../lib/analytics';
import UpdateBanner from './UpdateBanner';
import AppUpdateBanner from './AppUpdateBanner';
import OldDomainBanner from './OldDomainBanner';
import PushNudge from './PushNudge';
import RestrictionBanner from './RestrictionBanner';
import WarningBanner from './WarningBanner';
import { useRestriction } from '../lib/restriction';
import { isGuest, needsNickname, needsNicknameFor, useAuth } from '../lib/auth';
import { nicknameNudgeTarget } from '../lib/nicknameNudge';
import { noticeText, startFresh } from '../api/auth';
import { usePageTitle } from '../lib/pageTitle';
import { FOOTER_LINKS } from '../lib/infoPages';
import { RIOT_NOTICE } from '../lib/legal';
import { dropPrerendered } from '../lib/prerendered';
import { SITE_NAME, SITE_TAGLINE } from '../lib/legal';
import { onOpenPath, stripPushMark } from '../lib/sw';
import { onPushOpen } from '../lib/nativePush';
import { isSettling, leaveLogin, recordLocation, useSettleAfterBack } from '../lib/historyNav';

// Riot 비보증 고지: 문구는 lib/legal.js 한곳 (6-207 — 원본 HTML의 푸터도 같은 문구를 쓴다). 예전 import 경로도 그대로 쓸 수 있게 다시 내보낸다
export { RIOT_NOTICE };

export default function Layout() {
  const location = useLocation();
  const { pathname, search, state } = location;
  recordLocation(location, useNavigationType()); // 바로 아래 기록이 어느 화면인지 따라간다 (lib/historyNav.js, 같은 key면 그대로)
  useSettleAfterBack();
  const siteNotice = typeof state?.siteNotice === 'string' ? state.siteNotice : null; // 예: 탈퇴한 뒤 홈에서 한 번
  const auth = useAuth();
  const mainRef = useRef(null);
  const navigate = useNavigate();
  const restricted = !!useRestriction(auth.user?.id).restriction; // 068: 쓰기 버튼(data-write)을 흐리게
  // 잠금 화면 알림을 눌러 돌아오면 그 주소로 (037)
  useEffect(() => {
    const stop = onOpenPath((raw) => { const path = stripPushMark(raw); trackEvent('push_open', { kind: pushKindFromPath(path), channel: 'web_push' }); navigate(path); }); // 6-149: 표시가 섞여 와도 지우고 이동 // 6-136: 알림 내용은 안 보냄
    return stop;
  }, [navigate]);
  // 앱(P-3): 휴대폰 알림을 누르면 서버가 data.url에 담은 주소로 (앱이 꺼져 있다가 켜졌어도)
  useEffect(() => {
    const stop = onPushOpen((path) => { trackEvent('push_open', { kind: pushKindFromPath(path), channel: 'app_push' }); navigate(path); });
    return stop;
  }, [navigate]);
  // 앱(6-57): 시스템 브라우저에서 로그인을 마치면 웹에서 돌아왔을 경로로.
  // 로그인 화면에 push로 왔고(steps 1) 바로 아래가 그 화면이면 한 걸음 뒤로 — 같은 화면이 두 번 쌓이지 않게 (리뷰 반영)
  const { goTo, clearGoTo } = auth;
  useEffect(() => {
    if (!goTo) return;
    clearGoTo();
    if (goTo === pathname + search) return;
    if (pathname === '/login') leaveLogin(navigate, location, goTo);
    else navigate(goTo, { replace: true });
  }, [goTo, clearGoTo, navigate, pathname, search]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { dropPrerendered(pathname); }, [pathname]); // 6-181: 다른 화면으로 가면 원본 본문은 버린다
  usePageTitle(mainRef, pathname); // 탭 제목 = 본문 첫 h1 (SPEC 3장)
  // 로그인했는데 닉네임이 없으면: 읽기는 어디서나, 쓰기 화면·/me에 오면 닉네임 정하기로 (정하면 돌아온다).
  // 막 가입하고 돌아온 때도 한 번 보여 준다 ([나중에 정하기]로 건너뜀)
  // 6-161: 정식 회원은 닉네임 없이도 /me·/me/settings에 들어간다. 계정 연결을 마치고 /me/settings로 돌아온 때(cameBack)도 끌고 가지 않는다
  const noNickname = needsNickname(auth);
  const guest = isGuest(auth);
  const linkReturn = !guest && pathname === '/me/settings';
  if (noNickname && pathname !== '/welcome' && (needsNicknameFor(pathname, guest) || (auth.cameBack && !linkReturn))) {
    return <Navigate to="/welcome" replace state={{ from: pathname + search }} />;
  }
  return (
    <div className={restricted ? 'app is-restricted' : 'app'}>
      <OldDomainBanner /> {/* 6-163: 옛 주소에서만, 가장 위 (다른 띠·배너는 그 아래 그대로) */}
      <header className="topbar">
        <nav className="top-nav" aria-label="사이트">
          <BackButton />
          <span className="brand-wrap">
            <Link to="/" className="brand">
              <span className="brand-logo"><ShieldIcon size={18} /></span>
              {SITE_NAME}
            </Link>
            <span className="tagline">{SITE_TAGLINE}</span>
          </span>
        </nav>
        <div className="top-actions">
          <SiteMenu />
        </div>
      </header>
      <AppUpdateBanner />
      {auth.loginError && (
        <div className="login-error" role="alert">
          <p><strong>{auth.loginError.title ?? '로그인하지 못했습니다.'}</strong> {auth.loginError.message}</p>
          {auth.loginError.detail && <small>상세: {auth.loginError.detail}</small>}
          <div className="login-error-actions">
            {auth.loginError.existing ? (
              // 비회원이 연결하려던 구글·카카오가 이미 다른 회원 것: 합치지 않고, 원하면 그 계정으로 로그인 (비회원 기록은 넘어가지 않음)
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => startFresh(auth.loginError.existing, pathname + search).catch((e) => alert(e.message))}
              >
                기존 계정으로 로그인
              </button>
            ) : (
              <Link to={auth.loginError.retryTo ?? '/login'} className="btn" onClick={auth.clearLoginError}>
                {auth.loginError.retryTo === '/login' || !auth.loginError.retryTo ? '다시 로그인' : '다시 연결하기'}
              </Link>
            )}
            <button type="button" className="btn" onClick={auth.clearLoginError}>닫기</button>
          </div>
        </div>
      )}
      {auth.notice && (
        <div className="login-notice" role="status">
          <p>{noticeText(auth.notice)}</p>
          <div className="login-error-actions">
            {auth.notice.type === 'merged' && (
              <Link to="/me" className="btn" onClick={auth.clearNotice}>연결된 로그인 보기</Link>
            )}
            <button type="button" className="btn" onClick={auth.clearNotice}>닫기</button>
          </div>
        </div>
      )}
      {siteNotice && (
        <div className="login-notice" role="status">
          <p>{siteNotice}</p>
        </div>
      )}
      <WarningBanner userId={auth.user?.id} />
      <RestrictionBanner userId={auth.user?.id} />
      {/* 6-161: 홈에서는 정식 회원에게 이 띠 대신 NicknameNudge 카드(닫으면 14일 숨김). 비회원·다른 화면은 띠 그대로 */}
      {noNickname && pathname !== '/welcome' && !(pathname === '/' && nicknameNudgeTarget(auth)) && (
        <div className="login-notice nickname-band" role="status">
          <p>닉네임을 정하면 제안·빌드·투표·글·댓글을 쓸 수 있습니다. 둘러보기는 지금도 됩니다.</p>
          <div className="login-error-actions">
            <Link to="/welcome" state={{ steps: 1, from: pathname + search }} className="btn">닉네임 정하기</Link>
          </div>
        </div>
      )}
      <main className="content" ref={mainRef}>
        {/* 페이지마다 새 경계: 한 페이지에서 오류가 나도 머리말·고지 문구는 남고, 이동하면 초기화 */}
        <ErrorBoundary key={pathname}>
          {isSettling(location) ? null : <Outlet />}
        </ErrorBoundary>
      </main>
      <footer className="footer">
        {/* 6-207: 서비스 소개·이용 가이드·문의·방침·약관 5개 (원본 HTML의 푸터도 같은 목록 — prerender/html.js) */}
        <nav className="footer-links" aria-label="사이트 정보">
          {FOOTER_LINKS.map(([to, label]) => (
            <Link key={to} to={to} className={to === '/privacy' ? 'footer-privacy' : undefined}>{label}</Link>
          ))}
        </nav>
        <AnalyticsSetting />
        {pathname !== '/login' && <StoreLinks />} {/* 로그인 화면에는 창 안의 작은 묶음만 (SPEC 6-70) */}
        <p>{RIOT_NOTICE}</p>
      </footer>
      <UpdateBanner />
      <PushNudge /> {/* 6-151: 행동 성공 직후 웹 푸시 구독 권유 (조건에 맞을 때만) */}
    </div>
  );
}
