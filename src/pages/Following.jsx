import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { getFollowedBuilds, getMyFollowingCards, getMyFollows } from '../api/follow';
import { getChampionMap } from '../api/ddragon';
import { isGuest, useAuth } from '../lib/auth';
import { useAsync } from '../lib/useAsync';
import { useBuildDifficulties } from '../lib/useBuildDifficulties';
import { INFLUENCER_KINDS } from '../lib/nickname';
import { ErrorBox, Loading } from '../components/Status';
import Pagination from '../components/Pagination';
import { useTitleInfo } from '../lib/titles';
import InfluencerBuildCard from '../components/InfluencerBuildCard';
import FollowButton from '../components/FollowButton';
import InfluencerRow from '../components/InfluencerRow';
import { LayersIcon } from '../components/Icons';
import MyChampions from '../components/MyChampions';

export const NO_FOLLOW_TEXT = '아직 팔로우한 장인이 없습니다. 상단의 돋보기(장인 찾기)로 찾아보세요.';
export const NO_FOLLOWING_TEXT = '아직 팔로우한 사람이 없습니다. 상단의 돋보기(장인 찾기)로 장인을 찾거나, 개인 페이지에서 [팔로우]를 눌러 주세요.';
export const GUEST_FOLLOWING_TEXT = '비회원은 팔로우한 사람 목록을 볼 수 없습니다. 마이페이지에서 구글·카카오를 연결해 주세요.';
export const UNFOLLOWED_CLOSED_TEXT = '팔로우를 취소했습니다.';
const FOLLOW_PAGE_SIZE = 20;

/**
 * 팔로우 모아보기 (/following, 050 · SPEC 6-36). 상단 돋보기(장인 찾기) 검색 칸의 [내가 팔로우한 장인의 빌드 보기],
 * 내 목록(/lists, 6-82) [팔로우한 장인] 탭의 링크로 온다.
 * 탭 세 개 (?tab=list · ?tab=champions로 주소에 남는다):
 *  - 빌드: followed_builds — 팔로우한 장인들의 공개 빌드, 최근 수정순 20개씩 [더보기]. 카드 = 장인 닉네임·챔피언·상대법 이름 → 그 빌드로
 *  - 팔로우: 장인 + 개인 페이지 회원(my_follows_page, 083·6-130. 없거나 실패하면 my_following_cards → my_following, 장인만) — 20개씩 쪽 번호(?page=),
 *    장인 목록(/influencers)과 같은 카드(InfluencerRow): 사진(없으면 첫 글자 원)·닉네임·「인증」 또는 「회원」·빌드 수·팔로워 수 + [팔로우중](누르면 취소, 다시 누르면 팔로우).
 *    페이지가 닫힌 회원은 링크·수 없이 안내만, 취소할 수 있다(다시 팔로우는 못 함). 정지 중·탈퇴한 사람은 DB가 뺀다.
 *    063: 팔로우한 날은 보이지 않는다(DB도 주지 않음). 비회원(게스트)은 이 탭에서 안내만(DB도 거부).
 *  - 내 챔피언 (6-116, 080): 내 목록(/lists?tab=champions)과 같은 화면(components/MyChampions). 비회원도 쓸 수 있다.
 * 로그인하지 않았으면 로그인 안내만. 게스트도 빌드·내 챔피언 탭은 쓸 수 있다.
 */
export default function Following() {
  const auth = useAuth();
  const location = useLocation();
  const [search, setSearch] = useSearchParams();
  const tab = ['list', 'champions'].includes(search.get('tab')) ? search.get('tab') : 'builds';
  const setTab = (t) => setSearch(t === 'builds' ? {} : { tab: t }, { replace: true });
  const tabId = { builds: 'ft-builds', list: 'ft-list', champions: 'ft-champions' }[tab];

  if (auth.status === 'loading') return <Loading />;
  return (
    <article className="me-page following-page">
      <h1 className="doc-title page-title"><LayersIcon size={26} className="title-icon" /> 팔로우한 장인의 빌드</h1>
      {auth.status !== 'signedIn' ? (
        <p className="notice" role="status">
          로그인하면 팔로우한 장인의 빌드를 모아 볼 수 있습니다.{' '}
          <Link to="/login" state={{ steps: 1, from: `${location.pathname}${location.search}` }}>로그인</Link>
        </p>
      ) : (
        <>
          <div className="following-tabs" role="tablist" aria-label="보기">
            <button type="button" role="tab" id="ft-builds" aria-selected={tab === 'builds'} aria-controls="ft-panel"
              className={tab === 'builds' ? 'btn btn-small on' : 'btn btn-small'} onClick={() => setTab('builds')}>빌드</button>
            <button type="button" role="tab" id="ft-list" aria-selected={tab === 'list'} aria-controls="ft-panel"
              className={tab === 'list' ? 'btn btn-small on' : 'btn btn-small'} onClick={() => setTab('list')}>팔로우</button>
            <button type="button" role="tab" id="ft-champions" aria-selected={tab === 'champions'} aria-controls="ft-panel"
              className={tab === 'champions' ? 'btn btn-small on' : 'btn btn-small'} onClick={() => setTab('champions')}>내 챔피언</button>
          </div>
          <div id="ft-panel" role="tabpanel" aria-labelledby={tabId}>
            {tab === 'champions' ? <MyChampions userId={auth.user.id} />
              : tab === 'list'
                ? (isGuest(auth) ? <p className="notice" role="status">{GUEST_FOLLOWING_TEXT}</p> : <FollowingList userId={auth.user.id} />)
                : <FollowedBuilds userId={auth.user.id} />}
          </div>
        </>
      )}
    </article>
  );
}

/** 한 쪽씩 이어 붙이는 목록 (첫 쪽은 useAsync, [더보기]는 다음 쪽) */
function usePaged(load, deps) {
  const first = useAsync(load(1), deps);
  const [extra, setExtra] = useState({ base: null, items: [], page: 1, busy: false, error: null });
  const ext = extra.base === first.data ? extra : { base: first.data, items: [], page: 1, busy: false, error: null };
  const items = first.data ? [...first.data.page.items, ...ext.items] : [];
  const total = Number(first.data?.page.total) || 0;
  const more = async () => {
    setExtra({ ...ext, busy: true, error: null });
    try {
      const r = await load(ext.page + 1)();
      const seen = new Set(items.map((x) => x.id));
      setExtra({ base: first.data, items: [...ext.items, ...r.page.items.filter((x) => !seen.has(x.id))], page: ext.page + 1, busy: false, error: null });
    } catch (e) {
      setExtra({ ...ext, busy: false, error: e.message });
    }
  };
  return { ...first, items, total, more, moreBusy: ext.busy, moreError: ext.error };
}

function MoreButton({ list, unit }) {
  return (
    <>
      {list.items.length < list.total && (
        <div className="actions">
          <button type="button" className="btn" onClick={list.more} disabled={list.moreBusy}>
            {list.moreBusy ? '불러오는 중…' : `더보기 (${list.total - list.items.length}${unit} 남음)`}
          </button>
        </div>
      )}
      {list.moreError && <p className="form-error" role="alert">{list.moreError}</p>}
    </>
  );
}

function FollowedBuilds({ userId }) {
  const list = usePaged((page) => async () => {
    const [p, champs] = await Promise.all([getFollowedBuilds(page), getChampionMap().catch(() => ({}))]);
    return { page: p, champs };
  }, [userId]);
  const ratings = useBuildDifficulties(list.items.map((b) => b.id)); // 6-104: 난이도 별점은 followed_builds에 없어 보이는 id로 한 번 더 (새로 늘어난 id만)
  if (list.loading && !list.data) return <Loading />;
  if (list.error) return <ErrorBox error={list.error} onRetry={list.retry} />;
  if (list.total === 0) return <p className="empty">{NO_FOLLOW_TEXT}</p>;
  return (
    <section aria-label="팔로우한 장인의 빌드">
      <p className="hint">팔로우한 장인이 처음 만든 공개 빌드를 최근 수정한 순서로 보여 줍니다.</p>
      <ul className="build-cards">
        {list.items.map((b) => <InfluencerBuildCard key={b.id} b={{ ...b, difficulty: ratings[b.id] ?? null }} champs={list.data.champs} showAuthor />)}
      </ul>
      <MoreButton list={list} unit="개" />
    </section>
  );
}

/**
 * 내가 팔로우한 장인·회원 목록 — 내 목록(/lists) [팔로우] 탭도 쓴다. 20개씩 쪽 번호(주소 ?page=, 서버가 나눔).
 * 새 함수가 한 번 실패하면 이 화면에서는 계속 예전 방식(장인만).
 */
export function FollowingList({ userId }) {
  const [params, setParams] = useSearchParams();
  const wanted = Math.max(1, Number.parseInt(params.get('page') ?? '', 10) || 1);
  const legacy = useRef(false);
  const listRef = useRef(null);
  const moved = useRef(false);
  const { data, error, loading, retry } = useAsync(async () => {
    if (legacy.current) return getMyFollowingCards(wanted);
    const r = await getMyFollows(wanted);
    if (r.legacy) legacy.current = true;
    return r;
  }, [userId, wanted]);
  const [now, setNow] = useState({}); // 이 화면에서 바꾼 것 { id: { following, follower_count } }
  useTitleInfo(); // 회원의 대표 칭호 이름·그림

  const total = Number(data?.total) || 0;
  const pages = Math.max(1, Math.ceil(total / FOLLOW_PAGE_SIZE));
  const setPage = (n) => {
    const next = new URLSearchParams(params);
    if (n <= 1) next.delete('page');
    else next.set('page', String(n));
    setParams(next, { replace: true });
  };
  const go = (n) => { moved.current = true; setPage(n); };
  // 끝 쪽을 넘은 주소(취소로 줄어든 경우 등) → 끝 쪽
  const past = !loading && !!data && total > 0 && wanted > pages;
  useEffect(() => { if (past) setPage(pages); }, [past, pages]);
  useEffect(() => {
    if (!moved.current || loading) return;
    moved.current = false;
    listRef.current?.scrollIntoView?.({ block: 'start' });
    listRef.current?.querySelector('li a')?.focus({ preventScroll: true });
  });

  if (error) return <ErrorBox error={error} onRetry={retry} />;
  if (loading || !data || past) return <Loading />;
  if (total === 0) return <p className="empty">{NO_FOLLOWING_TEXT}</p>;
  return (
    <section aria-label="내가 팔로우한 사람">
      <p className="hint">팔로우한 사람 {total}명 · [팔로우중]을 누르면 팔로우를 취소합니다.</p>
      <ul className="inf-rows following-list" ref={listRef}>
        {data.items.map((p) => {
          const st = now[p.id];
          const member = p.kind === 'member';
          const closed = member && p.page_open === false;
          const following = st ? st.following : true;
          return (
            <InfluencerRow
              key={p.id} p={p} member={member} closed={closed}
              kind={member ? null : (INFLUENCER_KINDS[p.influencer] ?? '장인')}
              followerCount={st ? st.follower_count : p.follower_count}
            >
              {closed && !following ? (
                <span className="hint" role="status">{UNFOLLOWED_CLOSED_TEXT}</span> // 닫힌 페이지는 다시 팔로우할 수 없다
              ) : (
                <FollowButton
                  member={member} id={p.id} nickname={p.nickname} following={following}
                  onChange={(r) => setNow((m) => ({ ...m, [p.id]: { following: !!r?.following, follower_count: Number(r?.follower_count) || 0 } }))}
                />
              )}
            </InfluencerRow>
          );
        })}
      </ul>
      <Pagination page={Math.min(wanted, pages)} pages={pages} go={go} />
    </section>
  );
}
