import { useEffect } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import Home from './pages/Home';
import { APPROVAL_ENABLED, APPROVAL_OFF_NOTICE } from './lib/features';
import NotFound from './pages/NotFound';
import { GUIDE_SLUGS } from './data/guides';
import Login from './pages/Login';
import Welcome from './pages/Welcome';
import { AuthProvider, useAuth } from './lib/auth';
import { Analytics } from './lib/analytics';
import { RequireLogin } from './components/RequireOperator';
import { lazyPage } from './lib/lazyPage';
import { loadTitleInfo } from './lib/titles';
import { loadChampion, loadMatchup } from './lib/mainPages';

// 6-152: 챔피언·상대법 화면도 처음 쓸 때 불러온다. 바로 들어오면 시작하자마자, 아니면 한가할 때 미리 받는다 (lib/mainPages.js, vite.config.js)
const Champion = lazyPage(loadChampion);
const Matchup = lazyPage(loadMatchup);
const Me = lazyPage(() => import('./pages/Me'));
const MySettings = lazyPage(() => import('./pages/MySettings'));
const Board = lazyPage(() => import('./pages/Board'));
const BoardPost = lazyPage(() => import('./pages/BoardPost'));
const BoardWrite = lazyPage(() => import('./pages/BoardWrite'));
const Inquiries = lazyPage(() => import('./pages/Inquiries'));
const Notifications = lazyPage(() => import('./pages/Notifications'));
const MyBuild = lazyPage(() => import('./pages/MyBuild'));
const MyProposal = lazyPage(() => import('./pages/MyProposal'));
const MatchupNew = lazyPage(() => import('./pages/MatchupNew'));
const MatchupMissing = lazyPage(() => import('./pages/MatchupMissing')); // 6-177
const ProposeEdit = lazyPage(() => import('./pages/ProposeEdit'));
const BuildNew = lazyPage(() => import('./pages/BuildNew'));
const BuildEdit = lazyPage(() => import('./pages/BuildEdit'));

/**
 * 승인 제도를 끈 동안(lib/features.js) 승인용 화면(문서 수정 제안, 제안·빌드 고쳐서 다시 보내기) 주소로 오면
 * 그 내용을 보는 화면으로 보내고 안내를 띄운다 (예전 알림·북마크 링크). 화면 코드는 지우지 않는다.
 */
function ApprovalOff({ to }) {
  const params = useParams();
  return <Navigate to={to(params)} replace state={{ done: APPROVAL_OFF_NOTICE, sent: APPROVAL_OFF_NOTICE }} />;
}

/** 예전 주소 (승인 제도 때 새 카운터 제안) /champion/:id/propose?counter=X[&from=제안 id] → 새 상대법 등록 /matchup/new?target=:id&mine=X[&from=] */
function ProposeRedirect() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const next = new URLSearchParams({ target: id });
  if (params.get('counter')) next.set('mine', params.get('counter'));
  if (params.get('from')) next.set('from', params.get('from'));
  return <Navigate to={`/matchup/new?${next}`} replace />;
}
const AdminHome = lazyPage(() => import('./pages/admin/AdminHome'));
const AdminProposal = lazyPage(() => import('./pages/admin/AdminProposal'));
const AdminOrder = lazyPage(() => import('./pages/admin/AdminOrder'));
const AdminHistory = lazyPage(() => import('./pages/admin/AdminHistory'));
const AdminPreview = lazyPage(() => import('./pages/admin/AdminPreview'));
const AdminDelete = lazyPage(() => import('./pages/admin/AdminDelete'));
const AdminBuild = lazyPage(() => import('./pages/admin/AdminBuild'));
const AdminBuildHistory = lazyPage(() => import('./pages/admin/AdminBuildHistory'));
const AdminReports = lazyPage(() => import('./pages/admin/AdminReports'));
const AdminInquiries = lazyPage(() => import('./pages/admin/AdminInquiries'));
const AdminMembers = lazyPage(() => import('./pages/admin/AdminMembers'));
const AdminMember = lazyPage(() => import('./pages/admin/AdminMember'));
const AdminInfluencers = lazyPage(() => import('./pages/admin/AdminInfluencers'));
const AdminRate = lazyPage(() => import('./pages/admin/AdminRate')); // 090 빌드 일괄 평가 (운영자 전용)
const InfluencerApply = lazyPage(() => import('./pages/InfluencerApply'));
const MyLinks = lazyPage(() => import('./pages/MyLinks')); // 047 장인 링크 관리
const PublicProfile = lazyPage(() => import('./pages/PublicProfile')); // 047 장인 공개 프로필
const Following = lazyPage(() => import('./pages/Following')); // 050 팔로우 모아보기
const AllBuilds = lazyPage(() => import('./pages/AllBuilds')); // 6-81 전체 빌드 목록 (첫 화면 빌드 수 배지)
const Influencers = lazyPage(() => import('./pages/Influencers')); // 1-B1 전체 장인 목록
const MyLists = lazyPage(() => import('./pages/MyLists')); // 6-82 내 목록 (저장한 빌드·팔로우한 장인)
const Requests = lazyPage(() => import('./pages/Requests')); // 6-203 상대법 요청 (noindex)
const Resubmit = lazyPage(() => import('./pages/Resubmit'));
const ResubmitBuild = lazyPage(() => import('./pages/ResubmitBuild'));
const Privacy = lazyPage(() => import('./pages/Privacy'));
const Terms = lazyPage(() => import('./pages/Terms'));
const About = lazyPage(() => import('./pages/About')); // 6-207 정보 페이지 (원본 HTML에도 본문 — 빌드 때 미리 그림)
const Guide = lazyPage(() => import('./pages/Guide'));
const GuideArticle = lazyPage(() => import('./pages/GuideArticle'));
const Contact = lazyPage(() => import('./pages/Contact'));

function ScrollToTop() {
  const { pathname } = useLocation();
  // 중괄호 필수: scrollTo()는 최신 브라우저에서 Promise를 돌려줄 수 있는데,
  // 이를 그대로 return하면 React가 cleanup으로 호출해 "n is not a function" 오류가 난다.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** 옛 주소를 새 주소로 바꿔 보낸다 (뒤로 가기에 옛 주소가 남지 않게 replace) */
/** 083 「개인 페이지가 열렸다」 알림(목록·휴대폰)이 가는 곳 /me/page → 내 개인 페이지 /u/내 id */
function MyPage() {
  return (
    <RequireLogin>
      <MyPageInner />
    </RequireLogin>
  );
}
function MyPageInner() {
  const auth = useAuth();
  return <Navigate to={`/u/${auth.user.id}`} replace />;
}
/** 052 새 팔로워 알림이 가는 곳 /me/followers → 내 장인 페이지의 팔로워 목록(/u/내 id?followers=1). 장인이 아니면 안내만 */
function MyFollowers() {
  return (
    <RequireLogin>
      <MyFollowersInner />
    </RequireLogin>
  );
}
function MyFollowersInner() {
  const auth = useAuth();
  if (auth.profile?.influencer) return <Navigate to={`/u/${auth.user.id}?followers=1`} replace />;
  return (
    <article>
      <h1 className="doc-title">내 팔로워</h1>
      <p className="empty">장인 인증이 해제돼 팔로워 목록이 없습니다.</p>
      <p><Link to="/me">← 마이페이지</Link></p>
    </article>
  );
}

function OldPath({ to }) {
  const { id } = useParams();
  return <Navigate to={to(id)} replace />;
}

export function AppRoutes() {
  // 054: 닉네임 옆 칭호 배지(이름·그림·색)를 앱이 켜질 때 한 번 읽어서 모든 화면이 재사용한다 (비로그인도)
  useEffect(() => { loadTitleInfo(); }, []);
  return (
    <AuthProvider>
      <ScrollToTop />
      <Analytics /> {/* 6-135: 화면 이동을 이용 현황 분석(GA4)에 보낸다 — 운영 빌드·켜짐·비운영자일 때만, 닉네임·회원 id 없이 */}
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="champion/:id" element={<Champion />} />
          <Route path="champion/:id/propose" element={<ProposeRedirect />} />
          <Route path="matchup/new" element={<MatchupNew />} />
          <Route path="matchup/missing" element={<MatchupMissing />} />
          <Route path="champion/:targetId/counter/:counterId" element={<Matchup />} />
          <Route path="champion/:targetId/counter/:counterId/edit" element={APPROVAL_ENABLED ? <ProposeEdit /> : <ApprovalOff to={(p) => `/champion/${p.targetId}/counter/${p.counterId}`} />} />
          <Route path="champion/:targetId/counter/:counterId/build/new" element={<BuildNew />} />
          <Route path="champion/:targetId/counter/:counterId/build/:buildId/edit" element={<BuildEdit />} />
          <Route path="login" element={<Login />} />
          <Route path="welcome" element={<Welcome />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="terms" element={<Terms />} />
          <Route path="about" element={<About />} />
          <Route path="guide" element={<Guide />} />
          {/* 6-208: 가이드 글은 slug 목록에 있는 주소만 (없는 slug는 아래 * → NotFound). APP_PATHS에는 넣지 않는다 — 서버가 글 목록으로 따로 가린다 */}
          {GUIDE_SLUGS.map((slug) => <Route key={slug} path={`guide/${slug}`} element={<GuideArticle />} />)}
          <Route path="contact" element={<Contact />} />
          <Route path="me" element={<Me />} />
          <Route path="me/settings" element={<MySettings />} />
          <Route path="me/influencer" element={<InfluencerApply />} />
          <Route path="me/links" element={<MyLinks />} />
          <Route path="u/:id" element={<PublicProfile />} />
          <Route path="me/followers" element={<MyFollowers />} />
          <Route path="me/page" element={<MyPage />} />
          <Route path="following" element={<Following />} />
          <Route path="builds" element={<AllBuilds />} />
          <Route path="lists" element={<MyLists />} />
          <Route path="requests" element={<Requests />} />
          <Route path="influencers" element={<Influencers />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="inquiries" element={<Inquiries />} />
          <Route path="me/proposals/:id" element={<MyProposal />} />
          <Route path="me/proposals/:id/edit" element={APPROVAL_ENABLED ? <Resubmit /> : <ApprovalOff to={(p) => `/me/proposals/${p.id}`} />} />
          <Route path="me/builds/:id" element={<MyBuild />} />
          <Route path="me/builds/:id/edit" element={APPROVAL_ENABLED ? <ResubmitBuild /> : <ApprovalOff to={(p) => `/me/builds/${p.id}`} />} />
          {/* 옛 주소 (알림·북마크) → 새 주소 */}
          <Route path="me/resubmit/:id" element={<OldPath to={(id) => `/me/proposals/${id}/edit`} />} />
          <Route path="me/builds/:id/resubmit" element={<OldPath to={(id) => `/me/builds/${id}/edit`} />} />
          <Route path="admin" element={<AdminHome />} />
          <Route path="admin/proposals/:id" element={<AdminProposal />} />
          <Route path="admin/order/:championId" element={<AdminOrder />} />
          <Route path="admin/history/:targetId/:counterId" element={<AdminHistory />} />
          <Route path="admin/preview/:targetId/:counterId" element={<AdminPreview />} />
          <Route path="admin/delete/:targetId/:counterId" element={<AdminDelete />} />
          <Route path="admin/builds/:id" element={<AdminBuild />} />
          <Route path="admin/builds/:id/history" element={<AdminBuildHistory />} />
          <Route path="admin/reports" element={<AdminReports />} />
          <Route path="admin/inquiries" element={<AdminInquiries />} />
          {/* 042: 회원 관리 한 화면 (예전 /admin의 "회원"·"감독관 관리" 칸). 감독관 관리 자리는 감독관만 거른 회원 관리로 */}
          <Route path="admin/members" element={<AdminMembers />} />
          <Route path="admin/members/:id" element={<AdminMember />} />
          <Route path="admin/influencers" element={<AdminInfluencers />} />
          <Route path="admin/rate" element={<AdminRate />} />
          <Route path="admin/moderators" element={<Navigate to="/admin/members?role=moderator" replace />} />
          <Route path="board" element={<Board />} />
          <Route path="board/new" element={<BoardWrite />} />
          <Route path="board/:id" element={<BoardPost />} />
          <Route path="board/:id/edit" element={<BoardWrite />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppRoutes />
      </BrowserRouter>
    </ErrorBoundary>
  );
}
