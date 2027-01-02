import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getChampions, onChampionsUpdate } from '../api/ddragon';
import { getPublicBuildCount } from '../api/buildCount';
import { getChampionCounterCounts, peekChampionCounterCounts, sortByCounterCount } from '../api/championCounts';
import { champMatch, tokenize } from '../lib/championSearch';
import { trackEvent } from '../lib/analytics';
import BuildCountBadge from '../components/BuildCountBadge';
import BuildSearch from '../components/BuildSearch';
import HomeInfluencers from '../components/HomeInfluencers';
import HomeVsRegulars from '../components/HomeVsRegulars';
import HomeRequests from '../components/HomeRequests';
import NicknameNudge from '../components/NicknameNudge';
import { CHAMP_ORDER_WAIT_MS, CHAMP_VISIBLE_ROWS, HOME_SECTIONS, gridColumnCount } from '../lib/homeLayout';
import { useAsync } from '../lib/useAsync';
import { ErrorBox, Loading } from '../components/Status';
import SectionHead from '../components/SectionHead';
import HomeMatchups from '../components/HomeMatchups';
import HomeFaq from '../components/HomeFaq';
import { isNativeApp } from '../lib/native';
import { ChevronIcon, CrosshairIcon } from '../components/Icons';
import { HOME_BUILDS_LINK, HOME_H1, HOME_HUB_TITLE, HOME_LEAD } from '../lib/seoText';

// 6-186: h1은 검색용 「롤 상대법」, 예전 제목 「전체 빌드 둘러보기 ›」는 h1 바로 아래 /builds 링크(GA cta=home_title 그대로)
export const HOME_TITLE = HOME_H1;
export { HOME_BUILDS_LINK, HOME_HUB_TITLE, HOME_LEAD };

/**
 * 격자 순서용 상대법 수 (6-157): CHAMP_ORDER_WAIT_MS 안에 오면 그 수, 아니면(느림·실패) null = 가나다순.
 * ready가 된 뒤에는 늦게 온 값으로 다시 섞지 않는다(보던 격자가 갑자기 바뀌지 않게). 첫 화면을 막지 않는다(격자는 인기 빌드 아래).
 */
function useCounterCounts() {
  // 6-171: 이미 받아 둔 순서가 있으면 처음부터 ready (홈에 돌아왔을 때 격자 로딩 없이)
  const [state, setState] = useState(() => { const counts = peekChampionCounterCounts(); return counts ? { ready: true, counts } : { ready: false, counts: null }; });
  useEffect(() => {
    if (state.ready) return undefined;
    let done = false;
    const finish = (counts) => { if (!done) { done = true; setState({ ready: true, counts }); } };
    const timer = setTimeout(() => finish(null), CHAMP_ORDER_WAIT_MS);
    getChampionCounterCounts().then(finish, () => finish(null));
    return () => { done = true; clearTimeout(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/**
 * 6-168: 첫 목록(요약본·기기에 남은 것)이 뜬 뒤 Data Dragon 확인으로 챔피언이 늘거나 줄면 그 목록으로 바꾼다.
 * 같은 챔피언들이면(버전만 다름) 보던 격자를 그대로 둔다 — 아이콘을 다시 받지 않게. 새 주소는 다음 화면부터.
 */
function useLiveChampions(loaded) {
  const [fresh, setFresh] = useState(null);
  const shown = useRef(null);
  shown.current = fresh ?? loaded ?? null;
  useEffect(() => {
    const off = onChampionsUpdate(() => {
      getChampions().then((list) => {
        const now = shown.current;
        const same = now && now.length === list.length && list.every((c) => now.some((o) => o.id === c.id));
        if (!same) setFresh(list);
      }, () => {});
    });
    return () => { off(); };
  }, []);
  return fresh ?? loaded;
}

export default function Home() {
  const { data: loaded, error, loading, retry } = useAsync(() => getChampions(), [], { cache: 'champions' }); // 6-171: 돌아오면 로딩 없이 (뒤에서 확인)
  const champions = useLiveChampions(loaded);
  const [query, setQuery] = useState('');
  // 등록된 빌드 수 (6-78): 챔피언 격자를 기다리지 않고 따로 받는다. 실패·0개면 조용히 숨긴다
  // 6-186: 받는 동안(null)은 알약 크기 빈 자리 — 좁은 폰에서 알약이 아랫줄로 내려가며 밀리지 않게 (원본 HTML도 같다)
  const [buildCount, setBuildCount] = useState(null);
  useEffect(() => {
    let live = true;
    getPublicBuildCount().then((n) => { if (live) setBuildCount(n); }, () => { if (live) setBuildCount(0); });
    return () => { live = false; };
  }, []);

  const order = useCounterCounts();

  const tokens = useMemo(() => tokenize(query), [query]);
  // 격자: 모든 단어가 맞는 챔피언 (이름·초성·영문·별명, 6-61). 단어가 둘 이상이면 후보 목록이 주인공이라 격자는 숨긴다
  // 6-157: 검색하지 않을 때는 상대법 많은 순 → 같으면 가나다. 검색 중에는 예전 그대로(가나다 순서에서 맞는 것만)
  const filtered = useMemo(
    () => (tokens.length === 0
      ? sortByCounterCount(champions ?? [], order.counts)
      : (champions ?? []).filter((c) => champMatch(tokens, c) > 0)),
    [champions, tokens, order.counts],
  );

  // 격자 4줄 제한 (1-B2): 한 줄 칸 수는 화면 폭에 따라 달라서(CSS auto-fill) 그려진 격자에서 읽고, 폭이 바뀌면 다시 읽는다. 못 읽으면 5칸으로 본다.
  const [expanded, setExpanded] = useState(false);
  const [cols, setCols] = useState(0);
  const gridRef = useRef(null);
  const gridReady = !!champions && order.ready;
  const showGrid = gridReady && filtered.length > 0;
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return undefined;
    const read = () => setCols(gridColumnCount(el));
    read();
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(read);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, [showGrid]);
  const searching = tokens.length > 0; // 검색 중에는 4줄 제한 없이 결과를 모두
  const limit = (cols || 5) * CHAMP_VISIBLE_ROWS;
  const canFold = !searching && filtered.length > limit;
  const folded = canFold && !expanded;
  const shown = folded ? filtered.slice(0, limit) : filtered; // 접힌 줄은 그리지 않아 키보드 초점·스크린리더에서도 빠진다

  const sections = {
    requests: <HomeRequests key="requests" champions={champions} />, // 6-203 상대법 요청 (092 전 DB면 아무것도 그리지 않음)
    vsRegulars: <HomeVsRegulars key="vsRegulars" champions={champions} pending={!champions && !error} />,
    champions: (champions || !error) ? (
      <section className="section" key="champions">
        <SectionHead icon={CrosshairIcon} count={gridReady && !(tokens.length >= 2 && filtered.length === 0) ? filtered.length : undefined}>{HOME_HUB_TITLE}</SectionHead>
        <p className="lead home-champ-lead">{HOME_LEAD}</p>
        <BuildSearch champions={champions ?? []} value={query} onChange={setQuery} />
        {gridReady && !(tokens.length >= 2 && filtered.length === 0) && (filtered.length === 0 ? (
          <p className="status">‘{query}’에 맞는 챔피언이 없습니다.</p>
        ) : (
          <>
            <ul className="champ-grid" id="champ-grid" ref={gridRef}>
              {shown.map((c) => (
                <li key={c.id}>
                  <Link to={`/champion/${c.id}`} className="champ-cell" onClick={() => trackEvent('cta_click', { cta: 'home_grid_champion', destination: `/champion/${c.id}` })}>
                    <img src={c.icon} alt="" loading="lazy" width="56" height="56" />
                    <span>{c.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {canFold && (
              <div className="champ-more">
                <button type="button" className="btn btn-small" aria-expanded={expanded} aria-controls="champ-grid" onClick={() => setExpanded((v) => !v)}>
                  {expanded ? '접기' : '모두 보기'}
                </button>
              </div>
            )}
          </>
        ))}
        {(loading || (champions && !order.ready)) && <div className="champ-hold"><Loading /></div>} {/* 6-214: 허브가 맨 위라, 격자가 뜰 때 아래가 밀리지 않게 접힌 격자(4줄 + 모두 보기) 높이를 미리 잡아 둔다 */}
        {error && <ErrorBox error={error} onRetry={retry} />}
      </section>
    ) : (
      <div key="champions">{error && <ErrorBox error={error} onRetry={retry} />}</div>
    ),
    matchups: <HomeMatchups key="matchups" />,
    influencers: <HomeInfluencers key="influencers" />,
    // 6-190: 앱(1.5.3~)에서는 FAQ만 숨긴다 — 검색용 문답이라. 웹·원본 HTML(FAQ·FAQPage JSON-LD, src/prerender)은 그대로
    faq: isNativeApp() ? null : <HomeFaq key="faq" />,
  };

  // 6-157: 링크 줄 전체(알약 빼고)가 /builds 링크 — 링크를 줄 전체로 늘리고(.home-title-link::after), 알약은 그 위에 따로 있는 링크
  // 6-186: h1은 링크 줄 위 (원본 HTML src/prerender/html.js homePage와 같은 순서·class)
  sections.title = (
    <Fragment key="title">
      <NicknameNudge /> {/* 6-161: 닉네임 없는 정식 회원만 (홈에서는 Layout의 띠 대신) */}
      <h1 className="doc-title home-title">{HOME_TITLE}</h1>
      <div className="home-title-row">
        <Link to="/builds" className="home-title-link" data-ga-click="cta_click" data-ga-cta="home_title">
          {HOME_BUILDS_LINK}<ChevronIcon size={20} className="home-title-go" />
        </Link>
        {buildCount === null && <span className="build-count-hold" aria-hidden="true" />}
        {buildCount > 0 && <BuildCountBadge count={buildCount} gaCta="home_pill" />}
      </div>
    </Fragment>
  );
  return <>{HOME_SECTIONS.map((k) => sections[k])}</>;
}
