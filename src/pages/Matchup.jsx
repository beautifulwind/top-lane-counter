import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { STAT_SHARDS, getChampionMapWith, getItems, getLatestVersion, getRunes, getSummonerSpells } from '../api/ddragon';
import { getMatchup } from '../api/content';
import { getBuilds, hideBuild } from '../api/builds';
import { DOC_COMMENT_OPS, getDocComments, getEditRules } from '../api/board';
import CommentThread from '../components/CommentThread';
import { useAsync } from '../lib/useAsync';
import { TrackBuildDirect, trackBuildOpen } from '../lib/analytics';
import { canModerate, isBlocked, useAuth } from '../lib/auth';
import { blockMenuItem } from '../lib/blocks';
import { ErrorBox, Loading, PageLoading } from '../components/Status';
import BuildCard from '../components/BuildCard';
import NoteForm from '../components/NoteForm';
import MoreMenu from '../components/MoreMenu';
import ContributorsDialog from '../components/ContributorsDialog';
import WikiReportBox from '../components/WikiReport';
import { LevelList, SummaryBox } from '../components/DocView';
import SectionHead from '../components/SectionHead';
import { useArrivalNotice } from '../lib/historyNav';
import { AlertIcon, LayersIcon, TrendingUpIcon } from '../components/Icons';
import TrustBar from '../components/TrustBar';
import TrustRate from '../components/TrustRate';
import TrustScore from '../components/TrustScore';
import NotFound from './NotFound';
import { matchupTitle } from '../lib/josa';
import { matchupHeading, matchupSeo, seoProps } from '../lib/seo';
import { matchupAliasLine } from '../lib/seoText';
import { patchMinor } from '../lib/buildContent';
import { buildTitleText } from '../lib/wikiBuild';
import BuildTitle from '../components/BuildTitle';
import BuildPicker from '../components/BuildPicker';
import BuildLinkBox from '../components/BuildLinkBox';
import LinkActions from '../components/LinkActions';
import VideoLink from '../components/VideoLink';
import { displayNickname } from '../lib/nickname';
import FollowButton from '../components/FollowButton';
import { getFollowStatus } from '../api/follow';
import { safeImport } from '../lib/chunkRecovery';
import RelatedMatchups from '../components/RelatedMatchups';
import { PairCancel, PairError, PairRequestButton, canShowRequest, usePairRequest } from '../components/RequestParts';
import { REQ_TEXT, waitingText } from '../lib/requests';

// 일찍 시작한 요청이 먼저 실패해도 처리 안 된 거부가 되지 않게 결과를 담아 두고, 원래 순서대로 풀어 본다
const settle = (p) => Promise.resolve(p).then((value) => ({ value }), (error) => ({ error }));
const unwrap = (r) => {
  if (r.error) throw r.error;
  return r.value;
};

const day = (ts) => (ts ? String(ts).slice(0, 10) : null);

/**
 * 빌드 카드용 게임 데이터 (6-168): 화면 본문과 따로 받는다. 받는 동안은 { items: null, ... } → 빌드 카드가 아이콘 자리만 같은 크기로 잡아 둔다.
 * 실패하면 빈 값 → 아이콘이 「게임 데이터에 없음」 표시(?)로 (본문은 그대로). 받아 둔 것은 ddragon.js가 다시 쓴다.
 */
const GAME_PENDING = { items: null, runes: null, spells: null, latest: null };
const GAME_FAILED = { items: {}, runes: { runes: {}, paths: {}, shards: STAT_SHARDS }, spells: {}, latest: null };
function useGameData() {
  const [game, setGame] = useState(GAME_PENDING);
  useEffect(() => {
    let alive = true;
    Promise.all([getItems(), getRunes(), getSummonerSpells(), getLatestVersion()]).then(
      ([items, runes, spells, latest]) => alive && setGame({ items, runes, spells, latest }),
      () => alive && setGame(GAME_FAILED),
    );
    return () => { alive = false; };
  }, []);
  return game;
}

/**
 * 상대법 화면 (038): 플레이할 챔피언 vs 상대 챔피언. 빌드(공략 한 벌)가 여러 개 → 가로로 넘기는 탭으로 고른다.
 * 처음에는 신뢰도순(090: 정렬 점수 → 평가 없음은 뒤 → 최신)으로 맨 앞 빌드. ?build=빌드 id로 고른 빌드를 주소에 남긴다 (공유·뒤로 가기).
 * 댓글: 상대법 전체 댓글(제목 「댓글」, 번호 없음 — 6-83) 하나 — 059부터 답글(2단계, 정식 회원만). 058의 빌드 댓글은 없앴다 (6-60).
 */
export default function Matchup() {
  const { targetId, counterId } = useParams();
  const auth = useAuth();
  const { isOperator, user } = auth;
  const userId = user?.id ?? null;
  const navigate = useNavigate();
  const location = useLocation();
  const [search, setSearch] = useSearchParams();
  const seenBuilds = useRef(new Set()); // 6-147: 이 화면 진입에서 이미 센 빌드 열람 (build_open 중복 방지)
  const [hiding, setHiding] = useState(null); // 'matchup' | 빌드 id
  const [reporting, setReporting] = useState(null); // 오류 신고 칸: 'matchup' | 빌드 id (043)
  const [notice, setNotice] = useArrivalNotice(); // 등록·수정 뒤 안내 — 한 번만 (기록의 state에서 지운다)
  const [arrivedDone] = useState(() => location.state?.done != null); // 6-147: 방금 등록·수정하고 온 진입인가 (안내를 지운 뒤에도 그대로)
  const { data, error, loading, retry } = useAsync(
    async ({ background = false } = {}) => {
      // 6-168: 챔피언 지도(요약본으로 바로 — 주소의 두 챔피언이 요약본에 없을 때만 Data Dragon 확인을 기다림)와 상대법 문서를 함께 시작하고,
      // 문서 id(counter.id)가 오자마자 빌드·내 표·편집자 수·링크와 댓글·고치기 규칙을 시작한다 (챔피언 목록을 기다리지 않는다).
      // 게임 데이터(아이템·룬·주문)는 본문을 막지 않는다 — 아래 useGameData가 따로 받아 빌드 카드 아이콘만 나중에 채운다.
      // 오류는 예전 순서(챔피언·문서 → 빌드)대로 먼저 난 쪽을 던진다.
      const champsReq = settle(getChampionMapWith([targetId, counterId]));
      const matchupReq = settle(getMatchup(targetId, counterId));
      const found = await matchupReq;
      const row = found.value;
      // 6-171: 저장된 화면을 먼저 그린 뒤 뒤에서 받을 때는 댓글을 미리 받지 않는다 (댓글 칸이 이미 스스로 받는 중)
      const comments = row && !background ? settle(Promise.all([getDocComments(row.counter.id), getEditRules()])) : null;
      const buildsReq = row ? settle(getBuilds(row.counter.id, userId)) : null;
      const champs = unwrap(await champsReq);
      const matchup = unwrap(found);
      const builds = buildsReq ? unwrap(await buildsReq) : [];
      return { champs, matchup, builds, preload: comments && { counterRowId: matchup.counter.id, result: comments } };
    },
    [targetId, counterId, userId],
    // 로그인 확인이 끝난 뒤 한 번만 불러온다 (확인 전·후로 두 번 도는 것 방지). 기다리는 동안은 같은 로딩 표시
    // 6-171: 화면 데이터 기억 — 키에 사용자 id(내 표·저장 여부가 섞임). 댓글 미리 받기 약속은 저장하지 않는다(다음에 그리면 댓글 칸이 새로 받는다)
    { enabled: auth.status !== 'loading', cache: 'matchup', store: (d) => (d.preload ? { ...d, preload: null } : d) },
  );
  // 090: 평가 결과 {빌드 id: {trust, myScore}} — 빌드 탭·[더보기] 창·막대의 점수와, 다른 빌드를 봤다가 돌아왔을 때 내 평가 표시에 쓴다.
  // 정렬 순서는 불러온 그대로(평가할 때마다 탭이 뒤바뀌지 않게). 새로 불러오면 비운다
  const [voted, setVoted] = useState({});
  useEffect(() => { setVoted((m) => (Object.keys(m).length ? {} : m)); }, [data]);
  // 066: 저장(북마크) 결과 { saved }도 같은 곳에 합쳐 둔다 (평가 결과와 서로 지우지 않게 합친다)
  const onVoted = useCallback((id, next) => setVoted((m) => ({ ...m, [id]: { ...m[id], ...next } })), []);
  // 090 낮은 평가 뒤 [댓글에 의견 남기기]: 댓글 칸으로 옮기고 새 댓글 입력창에 미리 채울 글 { text, n } (n = 누를 때마다 바뀜)
  const [say, setSay] = useState(null);
  const onComment = useCallback((text) => setSay((prev) => ({ text, n: (prev?.n ?? 0) + 1 })), []);
  const game = useGameData();
  // 050: 장인 [+] 팔로우 상태 — 빌드 목록의 장인 작성자를 한 번에 묻는다(follow_status). { 장인 id: true/false }
  const [follows, setFollows] = useState({});
  const loadedBuilds = data?.builds;
  useEffect(() => {
    setFollows({});
    if (!userId || !loadedBuilds) return undefined;
    const ids = loadedBuilds.filter((b) => b.author?.influencer && b.author_id && b.author_id !== userId).map((b) => b.author_id);
    if (ids.length === 0) return undefined;
    let alive = true;
    getFollowStatus(ids).then((m) => alive && setFollows(m));
    return () => { alive = false; };
  }, [loadedBuilds, userId]);

  if (loading) return <PageLoading />;
  if (error) return <ErrorBox error={error} onRetry={retry} />;
  const target = data.champs[targetId];
  const counter = data.champs[counterId];
  if (!target || !counter) return <NotFound />;
  const title = matchupTitle(counter.name, target.name);
  const aliasLine = matchupAliasLine(counter, target); // 6-183: 줄임말 본문 한 줄 (없으면 '')
  const heading = matchupHeading(counter.name, target.name); // 6-179: 화면 제목은 「세트 vs 피오라 상대법」, 예전 제목(title)은 부제
  const path = `/champion/${targetId}/counter/${counterId}`;

  const crumbs = (
    <nav className="crumbs">
      <Link to="/">홈</Link> › <Link to={`/champion/${targetId}`}>{target.name}</Link> › {counter.name}
    </nav>
  );

  if (!data.matchup) {
    return (
      <article>
        {crumbs}
        <h1 className="doc-title">{heading}</h1>
        <p className="doc-sub">{title}</p>
        {aliasLine && <p className="doc-sub champ-alias">{aliasLine}</p>}
        <p className="empty">아직 등록되지 않은 상대법입니다. 지금 등록하면 바로 공개됩니다.</p>
        <div className="actions">
          <Link to={`/matchup/new?target=${targetId}&mine=${counterId}`} className="btn" data-write>+ 상대법 등록</Link>
        </div>
        <RelatedMatchups target={target} mine={counter} /> {/* 6-186 */}
      </article>
    );
  }

  // 061: 내가 차단한 사람이 처음 만든 빌드는 보이지 않는다 (탭·선택·"빌드 N"에서 모두 빠진다)
  const builds = data.builds.filter((b) => !isBlocked(auth, b.author_id)).map((b) => (voted[b.id] ? { ...b, ...voted[b.id] } : b));
  const doc = data.matchup.doc;
  const wanted = Number(search.get('build')) || null;
  const index = Math.max(0, builds.findIndex((b) => b.id === wanted));
  const selected = builds[index] ?? null;
  const select = (id) => {
    if (id !== selected?.id) trackBuildOpen(id, 'tab', { champion: targetId }, seenBuilds.current); // 6-147: 빌드 탭 전환
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      next.set('build', String(id));
      return next;
    }, { replace: true });
    setHiding(null);
    setReporting(null);
  };

  // ⋮ "오류 신고" (043): 누구에게나 보인다. 로그인 전이면 로그인으로, 비회원은 연결 안내, 정식 회원은 신고 칸
  const reportItem = (target) => ({
    label: '오류 신고',
    write: !!user,
    onSelect: () => {
      if (!user) {
        navigate('/login', { state: { steps: 1, from: `${location.pathname}${location.search}` } });
        return;
      }
      setHiding(null);
      setReporting(target);
    },
  });
  const reported = (message) => {
    setNotice(message);
    setReporting(null);
  };
  const matchupMenu = [
    reportItem('matchup'),
    ...(isOperator ? [
      { label: '상대법 숨기기', op: true, onSelect: () => { setReporting(null); setHiding('matchup'); } },
      { label: '예전 문서 수정 기록', op: true, to: `/admin/history/${targetId}/${counterId}` },
    ] : []),
  ];

  return (
    <article>
      {crumbs}
      <header className="vs-card">
        <div className="vs-side mine">
          <img src={counter.icon} alt="" width="64" height="64" />
          <span className="vs-role">플레이할 챔피언</span>
          <strong>{counter.name}</strong>
        </div>
        <span className="vs" aria-hidden="true">VS</span>
        <div className="vs-side enemy">
          <img src={target.icon} alt="" width="64" height="64" />
          <span className="vs-role">상대</span>
          <strong>{target.name}</strong>
        </div>
      </header>
      <div className="title-row">
        <div>
          <h1 className="doc-title" {...(data.builds.length > 0 ? seoProps(matchupSeo(counter.name, target.name)) : {})}>{heading}</h1>
          <p className="doc-sub">{title}</p>
          {aliasLine && <p className="doc-sub champ-alias">{aliasLine}</p>}
        </div>
        <MoreMenu items={matchupMenu} label="상대법 더보기" />
      </div>
      {notice && <p className="notice" role="status">{notice}</p>}
      {reporting === 'matchup' && (
        <WikiReportBox
          id="report-matchup"
          auth={auth}
          counterId={data.matchup.counter.id}
          what="상대법"
          onCancel={() => setReporting(null)}
          onDone={reported}
        />
      )}
      {hiding === 'matchup' && (
        <NoteForm
          id="hide-reason"
          label="숨기는 사유 (필수, 등록한 분에게 보입니다)"
          hint="숨기면 다른 사람에게 이 상대법과 모든 빌드·댓글이 안 보입니다. 운영자 페이지에서 다시 공개할 수 있습니다."
          confirmLabel="숨기기 확정"
          busyLabel="숨기는 중…"
          onCancel={() => setHiding(null)}
          onSubmit={async (reason) => {
            // 6-152: 운영자만 쓰는 승인 제도 API는 누를 때 불러온다 (상대법 화면 첫 로딩에서 뺀다)
            const { hideCounter } = await safeImport(() => import('../api/proposals')); // 6-162: 실패 시 조각 복구
            await hideCounter(data.matchup.counter.id, reason);
            navigate(`/champion/${targetId}`, { state: { done: `숨겼습니다: ${title}` } });
          }}
        />
      )}

      <section className="section" id="builds">
        <SectionHead icon={LayersIcon} num={1} count={builds.length}>빌드</SectionHead>
        {builds.length === 0 ? (
          <>
            <p className="empty">공개된 빌드가 없습니다.</p>
            <EmptyBuildActions path={path} target={targetId} mine={counterId} />
          </>
        ) : (
          <BuildTabs builds={builds} selected={selected} onSelect={select} newTo={`${path}/build/new?from=${selected.id}`} />
        )}
      </section>

      {wanted && selected && !arrivedDone && <TrackBuildDirect id={selected.id} seen={seenBuilds.current} champion={targetId} />}{/* 6-147: 주소로 바로 진입 (내가 방금 등록해 온 경우는 제외) */}
      {selected && (
        <BuildPanel
          key={selected.id}
          build={selected}
          onVoted={onVoted}
          onComment={onComment}
          index={index}
          doc={doc}
          auth={auth}
          data={data}
          game={game}
          path={path}
          isOperator={isOperator}
          canHide={canModerate(auth, selected.author_id, selected.author)}
          lastOne={data.builds.length === 1}
          canLink={!!auth.profile?.influencer && !!userId && selected.author_id === userId}
          follow={selected.author?.influencer && selected.author_id && selected.author_id !== userId ? {
            following: !!follows[selected.author_id],
            onChange: (r) => setFollows((m) => ({ ...m, [selected.author_id]: !!r?.following })),
          } : null}
          onLinkSaved={(message) => { setNotice(message); retry(); }}
          hiding={hiding === selected.id}
          setHiding={(v) => { setReporting(null); setHiding(v); }}
          reportItem={reportItem(selected.id)}
          blockItem={blockMenuItem(auth, selected.author_id, selected.author, {
            onLogin: () => navigate('/login', { state: { steps: 1, from: `${location.pathname}${location.search}` } }),
            onDone: (message) => { setNotice(message); setHiding(null); setReporting(null); },
          })}
          reportBox={reporting === selected.id && (
            <WikiReportBox
              id={`report-build-${selected.id}`}
              auth={auth}
              counterId={data.matchup.counter.id}
              buildId={selected.id}
              what={buildTitleText(selected, index)}
              onCancel={() => setReporting(null)}
              onDone={reported}
            />
          )}
          onHidden={(message) => {
            setNotice(message);
            setHiding(null);
            setSearch({}, { replace: true });
            retry();
          }}
        />
      )}

      <DocComments counterRowId={data.matchup.counter.id} auth={auth} live preload={data.preload} prefill={say} />
      <RelatedMatchups target={target} mine={counter} /> {/* 6-186: 같은 상대를 이기는 다른 챔피언 + 챔피언 화면 링크 */}
    </article>
  );
}

/**
 * 빌드 0개 칸 (6-203): [+ 새 빌드] 옆에 요청 버튼(아직 없는 상대법 화면과 같은 조각).
 * 요청 뒤에는 「요청함 ✓ · N명이 기다려요」 + [요청 취소]. 092 전 DB·빌드가 있음(차단한 작성자의 빌드만 남은 경우 등)이면 버튼 없음
 */
function EmptyBuildActions({ path, target, mine }) {
  const pair = usePairRequest(target, mine);
  const joined = canShowRequest(pair.info) && pair.info.request?.joined;
  return (
    <>
      <div className="actions req-actions">
        <Link to={`${path}/build/new`} className="btn btn-primary" data-write data-ga-click="cta_click" data-ga-cta="matchup_new_build">+ 새 빌드</Link>
        <PairRequestButton pair={pair} />
      </div>
      {joined && (
        <p className="req-joined-line">
          <span className="req-joined-tag">{REQ_TEXT.joined} · {waitingText(pair.info.request.waiting)}</span>
          <PairCancel pair={pair} />
        </p>
      )}
      <PairError pair={pair} />
    </>
  );
}

/** 좁은 폰: [+ 새 빌드] 옆에 탭이 안 들어가면 탭 줄을 한 줄 전체로 쓰고 버튼은 아랫줄로 (index.css와 같은 420px) */
const NARROW = '(max-width: 420px)';

/**
 * 빌드 탭 줄 모양 (6-77): { wrap: 탭 줄을 한 줄 전체로, more: [더보기]를 보일까 }.
 * 탭 줄의 지금 폭이 아니라 "탭 전체 길이"를 줄 폭과 비교한다 → 줄을 바꿔 탭 칸이 넓어져도 결과가 그대로라 버튼이 나왔다 사라졌다 하지 않는다.
 * - PC·넓은 폰: [+ 새 빌드] 옆 자리에 다 안 들어가면 [더보기]
 * - 좁은 폰: [+ 새 빌드] 옆에 안 들어가면 줄을 바꾸고, 한 줄 전체로도 안 들어갈 때만 [더보기]
 * - 빌드가 하나면 고를 것이 없어 [더보기]도 없다
 */
function tabsLayout(row, tabs) {
  const kids = [...tabs.children];
  if (kids.length < 2) return { wrap: false, more: false };
  const gap = parseFloat(getComputedStyle(tabs).columnGap) || 0;
  const content = kids.reduce((sum, k) => sum + k.offsetWidth, 0) + gap * (kids.length - 1) + 4; // 4 = 탭 줄 좌우 여백
  const newBtn = row.querySelector('.new-build');
  const rowGap = parseFloat(getComputedStyle(row).columnGap) || 0;
  const beside = content > row.clientWidth - (newBtn ? newBtn.offsetWidth + rowGap : 0) + 1;
  const narrow = !!window.matchMedia?.(NARROW).matches;
  if (!narrow) return { wrap: false, more: beside };
  return { wrap: beside, more: content > row.clientWidth + 1 };
}

/**
 * 빌드 탭: 가로로 넘긴다 (폰). 이름(없으면 "빌드 N", 장인 빌드면 앞에 "장인 빌드") + 신뢰도 숫자(090, 평가 없으면 「-」 — 예전 추천 수 자리). ←→·Home·End로 옮기면 바로 그 빌드가 보인다.
 * 6-77: 탭이 화면 폭을 넘치면 [더보기]가 나타나고, 누르면 빌드 전부를 담은 창(BuildPicker)에서 고른다.
 * 넘치는지는 개수가 아니라 실제 폭으로 잰다 (tabsLayout) — 넓은 PC에서 다 보이면 버튼이 없다.
 */
function BuildTabs({ builds, selected, onSelect, newTo }) {
  const refs = useRef({});
  const moved = useRef(false);
  const list = useRef(null);
  const moreBtn = useRef(null);
  const [layout, setLayout] = useState({ wrap: false, more: false });
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    const el = refs.current[selected.id];
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (moved.current) el?.focus();
    moved.current = false;
  }, [selected.id]);

  // 탭 줄이 넘치는지: 처음·빌드가 바뀔 때·창 크기나 줄 폭이 바뀔 때·글꼴을 다 받은 뒤 다시 잰다
  useLayoutEffect(() => {
    const el = list.current;
    const row = el?.parentElement;
    if (!el || !row) return undefined;
    let alive = true;
    const check = () => {
      if (!alive) return;
      const next = tabsLayout(row, el);
      setLayout((prev) => (prev.wrap === next.wrap && prev.more === next.more ? prev : next));
    };
    check();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(check) : null;
    ro?.observe(row);
    window.addEventListener('resize', check);
    document.fonts?.ready?.then(check).catch(() => {});
    return () => {
      alive = false;
      ro?.disconnect();
      window.removeEventListener('resize', check);
    };
  }, [builds]);

  const onKeyDown = (e) => {
    const at = builds.findIndex((b) => b.id === selected.id);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: builds.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = builds[(to + builds.length) % builds.length];
    moved.current = true;
    if (next.id === selected.id) refs.current[next.id]?.focus();
    else onSelect(next.id);
  };

  // 창에서 고르면: 그 빌드로 바꾸고 그 탭으로 초점 (탭 줄은 위 효과가 그 탭까지 스크롤)
  const pick = (id) => {
    setPicking(false);
    if (id === selected.id) refs.current[id]?.focus();
    else {
      moved.current = true;
      onSelect(id);
    }
  };
  // 고르지 않고 닫으면 [더보기]로 초점
  const close = () => {
    setPicking(false);
    moreBtn.current?.focus();
  };

  return (
    <div className={layout.wrap ? 'build-tabs-row wrap' : 'build-tabs-row'}>
      <div ref={list} className="build-tabs" role="tablist" aria-label="빌드 고르기" onKeyDown={onKeyDown}>
        {builds.map((b, i) => {
          const on = b.id === selected.id;
          return (
            <button
              key={b.id}
              ref={(el) => { refs.current[b.id] = el; }}
              type="button"
              role="tab"
              id={`build-tab-${b.id}`}
              aria-selected={on}
              aria-controls="build-panel"
              tabIndex={on ? 0 : -1}
              className={on ? 'build-tab on' : 'build-tab'}
              onClick={() => onSelect(b.id)}
            >
              <span className="build-tab-name"><BuildTitle build={b} index={i} /></span>{' '}
              <TrustScore value={b.trust} compact className="build-tab-ups" />
            </button>
          );
        })}
      </div>
      {layout.more && (
        <button
          ref={moreBtn}
          type="button"
          className="btn btn-small build-more"
          aria-haspopup="dialog"
          aria-expanded={picking}
          onClick={() => setPicking(true)}
        >
          더보기<span className="sr-only"> (빌드 {builds.length}개 전체에서 고르기)</span>
        </button>
      )}
      <Link to={newTo} className="btn btn-small new-build" data-write data-ga-click="cta_click" data-ga-cta="matchup_new_build">+ 새 빌드</Link>
      {picking && <BuildPicker builds={builds} selectedId={selected.id} onPick={pick} onClose={close} />}
    </div>
  );
}

/**
 * 고른 빌드 한 벌: 이름·패치·최근 수정 → 한 줄 결론 → 목차 + 신뢰도 막대(090) → 평가 칸 → 룬·주문·아이템·선마·저장 → 레벨별 딜교법 → 특이사항 → [빌드 수정]·[수정 기록]
 */
function BuildPanel({ build, onVoted, onComment, index, doc, auth, data, game, path, isOperator, canHide, lastOne, hiding, setHiding, onHidden, reportItem, blockItem, reportBox, canLink, onLinkSaved, follow }) {
  const [showPeople, setShowPeople] = useState(false);
  const peopleBtn = useRef(null);
  const label = buildTitleText(build, index);
  // 038 뒤 공개된 빌드는 글이 다 채워져 있다. 혹시 비어 있으면 예전 문서 내용으로
  const summary = build.summary ?? doc?.summary ?? null;
  const notes = build.level_notes ?? doc?.level_notes ?? null;
  const cautions = build.lane_cautions ?? doc?.lane_cautions ?? '';
  const updated = day(build.updated_at ?? build.edited_at ?? build.created_at);

  // 숨기기: 운영자는 전부, 감독관은 일반 회원·탈퇴한 분이 처음 만든 빌드만 (043, 실제 검사는 DB). 수정 기록 자세히·되돌리기는 운영자만
  const menu = [
    reportItem,
    canHide && {
      label: '빌드 숨기기', op: true, disabled: lastOne, onSelect: () => setHiding(build.id),
      hint: lastOne ? '마지막 공개 빌드라 숨길 수 없습니다. 상대법을 숨겨 주세요.' : null,
    },
    isOperator && { label: '수정 기록 자세히', op: true, to: `/admin/builds/${build.id}/history` },
    blockItem, // 061: 처음 만든 분 [이 사용자 차단]
  ];

  return (
    <div id="build-panel" role="tabpanel" aria-labelledby={`build-tab-${build.id}`} className="build-panel">
      <div className="title-row">
        <h3 className="build-name"><BuildTitle build={build} index={index} editors /></h3>
        <MoreMenu items={menu} label={`${label} 더보기`} />
      </div>
      <p className="doc-sub">
        {build.patch && <>패치 {patchMinor(build.patch)}</>}
        {updated && <>{build.patch ? ' · ' : ''}최근 수정 {updated}</>}
      </p>
      {build.link && (
        // 047: 처음 만든 장인이 단 링크 (빌드 내용과 따로). 누르면 이동 확인 창
        <div className="build-link-row link-item">
          <VideoLink link={build.link} />
          {/* 3b: 신고(정식 회원) / 삭제(운영자 전부, 감독관은 일반 장인 링크만) */}
          <LinkActions link={build.link} ownerId={build.author_id} owner={build.author} label="장인 링크 더보기" onDone={onLinkSaved} />
        </div>
      )}
      {reportBox}
      {hiding && (
        <NoteForm
          id={`hide-build-${build.id}`}
          label="숨기는 사유 (필수, 처음 만든 분에게 보입니다)"
          hint="숨기면 다른 사람에게 이 빌드가 안 보입니다. 평가는 그대로 남고, 운영자 페이지의 숨긴 빌드에서 다시 공개할 수 있습니다."
          confirmLabel="숨기기 확정"
          busyLabel="숨기는 중…"
          onCancel={() => setHiding(null)}
          onSubmit={async (reason) => {
            await hideBuild(build.id, reason);
            onHidden(`빌드를 숨겼습니다. (${label} · ${displayNickname(build.author)})`);
          }}
        />
      )}
      {summary && <SummaryBox summary={summary} />}

      {/* 090: 목차 오른쪽 칸에 신뢰도 막대 (600px 미만은 목차 아래로 세로 — index.css .toc-row) */}
      <div className="toc-row">
        <nav className="toc" aria-label="목차">
          <strong>목차</strong>
          <ol>
            <li><a href="#builds">빌드</a></li>
            <li><a href="#levels">레벨별 딜교법</a></li>
            <li><a href="#cautions">특이사항</a></li>
            <li><a href="#comments">댓글</a></li>
          </ol>
        </nav>
        <TrustBar score={build.trust} />
      </div>
      <TrustRate build={build} index={index} path={path} onRated={onVoted} onComment={onComment} />

      <BuildCard
        build={build} {...data} {...game} interactive onVoted={onVoted}
        authorExtra={follow && (
          // 050: 장인이 처음 만든 빌드의 작성자 옆 [+] (내 빌드·장인 아닌 작성자는 없음). 닉네임을 누르면 장인 페이지 — 그대로
          <>{' '}<FollowButton plus id={build.author_id} nickname={build.author?.nickname} following={follow.following} onChange={follow.onChange} /></>
        )}
      />

      <section className="section" id="levels">
        <SectionHead icon={TrendingUpIcon} num={2}>레벨별 딜교법</SectionHead>
        <LevelList doc={notes ? { level_notes: notes } : null} />
      </section>

      <section className="section" id="cautions">
        <SectionHead icon={AlertIcon} num={3}>특이사항</SectionHead>
        {cautions ? (
          <div className="prose caution-box">{cautions}</div>
        ) : (
          <p className="empty">아직 작성된 내용이 없습니다.</p>
        )}
        <div className="actions">
          <Link to={`${path}/build/${build.id}/edit`} className="btn" data-write>빌드 수정</Link>
          <button
            ref={peopleBtn}
            type="button"
            className="btn"
            aria-haspopup="dialog"
            onClick={() => setShowPeople(true)}
          >
            수정 기록
          </button>
        </div>
      </section>
      {canLink && <BuildLinkBox build={build} onSaved={onLinkSaved} />}
      {showPeople && (
        <ContributorsDialog build={build} title={label} opener={peopleBtn} onClose={() => setShowPeople(false)} />
      )}
    </div>
  );
}

/**
 * 문서 댓글·답글 (SPEC 6-5, 059 답글 6-60): 문서와 따로 불러온다 → 댓글을 달거나 처리해도 문서 전체가 다시 그려지지 않는다.
 * live = 카운터가 공개 중인가 (숨긴 카운터 미리보기에서는 false: 새 댓글·고치기·신고 없음, 운영자 숨기기·다시 공개만)
 */
export function DocComments({ counterRowId, auth, live, num, preload = null, prefill = null }) {
  const [notice, setNotice] = useState(null);
  // preload = 상대법 화면이 문서를 읽자마자 미리 보낸 요청 { counterRowId, result }. 첫 로딩에만 쓰고, 댓글을 단 뒤 다시 읽을 때는 새로 읽는다
  const early = useRef(preload);
  const { data, error, loading, retry } = useAsync(async () => {
    const p = early.current;
    early.current = null;
    if (p && p.counterRowId === counterRowId) {
      const r = await p.result;
      if (r.error) throw r.error;
      const [comments, rules] = r.value;
      return { comments, rules };
    }
    const [comments, rules] = await Promise.all([getDocComments(counterRowId), getEditRules()]);
    return { comments, rules };
  }, [counterRowId]);
  const last = useRef(null);
  if (data) last.current = data;
  const shown = data ?? (loading ? last.current : null);

  if (!shown && loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={retry} />;
  return (
    <>
      {notice && <p className="notice" role="status">{notice}</p>}
      <CommentThread
        ops={DOC_COMMENT_OPS} parentId={counterRowId} comments={shown.comments} auth={auth} rules={shown.rules}
        open={live} live={live} num={num} prefill={prefill}
        closedHint={live ? null : '숨긴 상대법이라 새 댓글은 달 수 없습니다.'}
        onDone={(message) => {
          setNotice(message);
          retry();
        }}
        onReload={retry}
      />
    </>
  );
}
