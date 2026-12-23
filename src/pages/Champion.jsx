import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { WRITE_GATE_ENABLED } from '../lib/features';
import { getChampionMapWith } from '../api/ddragon';
import { COUNTER_PAGE_SIZE, getCountersFor, getCountersPage, pageCounters } from '../api/content';
import { rankChampions, tokenize } from '../lib/championSearch';
import { useAsync } from '../lib/useAsync';
import { ErrorBox, PageLoading } from '../components/Status';
import { useAuth } from '../lib/auth';
import NoteForm from '../components/NoteForm';
import EnemyCard from '../components/EnemyCard';
import SectionHead from '../components/SectionHead';
import { useArrivalNotice } from '../lib/historyNav';
import SearchField from '../components/SearchField';
import Pagination, { clampPage } from '../components/Pagination';
import { SEARCH_WAIT_MS } from '../components/InfluencerSearch';
import { ChevronIcon, SparklesIcon } from '../components/Icons';
import NotFound from './NotFound';
import { josa, matchupTitle } from '../lib/josa';
import { championSeo, seoProps } from '../lib/seo';
import { CHAMPION_HUB_LINK, championAliasLine } from '../lib/seoText';
import { safeImport } from '../lib/chunkRecovery';

const QUERY_MAX = 40;
export const NO_COUNTER_MATCH_TEXT = '일치하는 상대 챔피언이 없습니다.';

/** 차단 목록을 다 읽은 뒤에 바뀌면(차단·해제) 1씩 늘어난다 → 상대법 목록을 다시 요청 */
function useBlockVersion(auth) {
  const key = auth.blocksReady ? [...auth.blocked].sort().join(',') : null;
  const seen = useRef(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (key === null) return;
    if (seen.current !== null && seen.current !== key) setVersion((v) => v + 1);
    seen.current = key;
  }, [key]);
  return version;
}

/**
 * 챔피언 화면 상대법 목록 (6-127): 검색(?q=)·20개씩 쪽(?page=)은 주소에 남는다.
 * 서버 쪽 나누기(champion_counters_page)를 쓰고, 실패하면 이 화면에서는 getCountersFor로 받아 화면 안에서 거르고 나눈다.
 */
export default function Champion() {
  const { id } = useParams();
  const auth = useAuth();
  const { isOperator, status } = auth;
  const [hiding, setHiding] = useState(null); // 숨기기 사유 입력창을 연 카운터 id
  const location = useLocation();
  const [done, setDone] = useArrivalNotice(); // 숨긴 뒤 안내 — 한 번만 (기록의 state에서 지운다) (매치업 문서에서 숨기고 온 경우 포함)
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') ?? '').trim().slice(0, QUERY_MAX);
  const wantPage = Math.max(1, Number.parseInt(params.get('page') ?? '', 10) || 1);
  const [input, setInput] = useState(query);
  const blockVersion = useBlockVersion(auth);
  // legacy: 예전 방식으로 받아 둔 줄(검색·쪽을 바꿔도 다시 받지 않는다) / strict: Data Dragon에 없는 상대가 섞여 아는 챔피언만 요청하는 중
  const mode = useRef({ legacy: null, strict: null });
  const listRef = useRef(null);
  const moved = useRef(false);

  /** 주소의 검색어·쪽을 바꾼다 (주소 기록은 쌓지 않는다) */
  const update = (patch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => {
      if (v == null || v === '' || (k === 'page' && v <= 1)) next.delete(k);
      else next.set(k, String(v));
    });
    setParams(next, { replace: true });
  };

  // 입력을 멈추고 잠깐 뒤 검색어를 주소에 올린다 (글자마다 요청하지 않게). 검색어가 바뀌면 1쪽
  useEffect(() => {
    const term = input.trim();
    if (term === query) return undefined;
    const t = setTimeout(() => update({ q: term, page: null }), SEARCH_WAIT_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input]);
  useEffect(() => { setInput((cur) => (cur.trim() === query ? cur : query)); }, [query]);

  const list = useAsync(async () => {
    const tokens = tokenize(query);
    const call = (counters) => getCountersPage(id, { counters, page: wantPage }).catch(() => null);
    const useServer = mode.current.legacy?.id !== id;
    const champsReq = getChampionMapWith([id]); // 6-168: 요약본으로 바로 (이 챔피언이 요약본에 없을 때만 Data Dragon 확인을 기다린다)
    // 검색이 없으면 챔피언 목록을 기다리지 않고 함께 요청한다
    const early = useServer && tokens.length === 0 && mode.current.strict !== id ? call(null) : null;
    let champs = await champsReq;
    const matched = tokens.length > 0 ? rankChampions(tokens, Object.values(champs)).map((c) => c.id) : null;
    if (useServer) {
      let result = await (early ?? call(matched ?? Object.keys(champs)));
      // 6-168: 요약본에 없는 상대(새 챔피언)면 Data Dragon 확인을 기다려 다시 본다
      if (result?.items.some((c) => !champs[c.counter_champion])) champs = await getChampionMapWith(result.items.map((c) => c.counter_champion));
      if (result?.items.some((c) => !champs[c.counter_champion])) {
        // 이 기기의 Data Dragon에 없는 상대(새 챔피언 등): 아는 챔피언만 다시 요청해 개수·쪽이 어긋나지 않게
        mode.current.strict = id;
        result = await call(matched ?? Object.keys(champs));
      }
      if (result) return { id, q: query, champs, result };
    }
    const rows = useServer ? await getCountersFor(id) : mode.current.legacy.rows;
    mode.current.legacy = { id, rows };
    return { id, q: query, champs, rows, matched };
  }, [id, query, wantPage, blockVersion, auth.user?.id ?? null], { enabled: status !== 'loading', cache: 'champion' }); // 6-171: 키에 사용자·차단 버전 포함

  // 다음 쪽·검색 결과를 받는 동안 이전 목록을 그대로 보여 준다 (깜빡임·검색창 초점 유지)
  const last = useRef(null);
  if (list.data) last.current = list.data;
  const data = list.data ?? (list.loading && last.current?.id === id ? last.current : null);
  // 예전 방식은 화면에서 계산 → 차단 목록이 늦게 와도 바로 반영
  const view = !data ? null : data.result ?? pageCounters(data.rows, {
    known: data.champs, blocked: auth.blocked, matched: data.matched, page: wantPage,
  });
  const pages = view ? Math.max(1, Math.ceil(view.total / COUNTER_PAGE_SIZE)) : 1;
  const page = clampPage(wantPage, pages);

  // 끝 쪽을 넘는 주소(상대법이 줄었거나 손으로 고친 주소)는 끝 쪽으로
  useEffect(() => { if (list.data && wantPage > pages) update({ page: pages }); }, [list.data, wantPage, pages]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!moved.current || !list.data) return;
    moved.current = false;
    listRef.current?.querySelector('li a')?.focus({ preventScroll: true });
  }, [list.data]);

  const go = (n) => {
    moved.current = true;
    update({ page: n });
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  };
  const reload = () => {
    mode.current = { legacy: null, strict: null };
    last.current = null;
    list.retry();
  };

  if (list.error) return <ErrorBox error={list.error} onRetry={reload} />;
  if (!data) return <PageLoading />;
  const target = data.champs[id];
  if (!target) return <NotFound />;
  const shown = view.items.filter((c) => data.champs[c.counter_champion]);
  const empty = view.total === 0 && data.q === ''; // 상대법이 하나도 없는 챔피언
  const signedIn = status === 'signedIn';

  return (
    <article>
      <nav className="crumbs">
        <Link to="/">홈</Link> › {target.name}
      </nav>
      <EnemyCard champ={target}>
        <h1 className="doc-title" {...seoProps(championSeo(target.name, data.q === '' ? view.total : null))}>{target.name} 상대법</h1>
        <p className="doc-sub">{target.title}</p>
        {championAliasLine(target) && <p className="doc-sub champ-alias">{championAliasLine(target)}</p>}
      </EnemyCard>

      {done && <p className="notice" role="status">{done}</p>}
      <section className="section">
        <SectionHead icon={SparklesIcon} num={1} count={view.total}>{target.name} 상대법</SectionHead>

        {!empty && (
          <div className="champ-counter-search" role="search">
            <SearchField
              value={input} onChange={setInput} onClear={() => update({ q: null, page: null })} maxLength={QUERY_MAX}
              label="상대 챔피언 검색" placeholder="상대 챔피언 이름·초성으로 검색"
              onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
            />
          </div>
        )}

        {empty ? (
          <div className="invite-card">
            <p className="invite-title">아직 비어 있습니다. 첫 기여자가 되어 주세요.</p>
            <p>
              {josa(target.name, '을/를')} 이기는 챔피언과 공략을 등록해 주세요. 등록하면 바로 공개됩니다.
            </p>
            {signedIn || WRITE_GATE_ENABLED ? ( // 6-153: 스위치가 켜지면 로그인 전에도 바로 쓰기 화면으로 (로그인은 등록할 때)
              <div className="actions">
                <Link to={`/matchup/new?target=${id}`} className="btn btn-primary" data-write data-ga-click="cta_click" data-ga-cta="champion_new_matchup">+ 상대법 등록</Link>
              </div>
            ) : (
              <>
                <p className="hint">상대법을 등록하려면 로그인해 주세요.</p>
                <div className="actions">
                  <Link to="/login" state={{ steps: 1, from: `/matchup/new?target=${id}` }} className="btn btn-primary" data-ga-click="cta_click" data-ga-cta="champion_new_matchup">로그인하고 상대법 등록</Link>
                </div>
              </>
            )}
          </div>
        ) : view.total === 0 ? (
          <p className="notice" role="status">{NO_COUNTER_MATCH_TEXT}</p>
        ) : (
          <ol className="counter-list cards" ref={listRef} aria-busy={list.loading}>
            {shown.map((c) => {
              const champ = data.champs[c.counter_champion];
              const title = `${matchupTitle(champ.name, target.name)}`;
              return (
                <li key={c.id} className={c.rank === 1 ? 'counter-card first' : 'counter-card'}>
                  <div className="counter-item">
                    <Link to={`/champion/${id}/counter/${champ.id}${c.top_build_id ? `?build=${c.top_build_id}` : ''}`} className="counter-row">
                      <span className={c.rank <= 3 ? 'rank top' : 'rank'} aria-label={`${c.rank}위`}>{c.rank}</span>
                      <img src={champ.icon} alt="" width="48" height="48" />
                      <span className="counter-text">
                        <span className="counter-name">
                          <strong>{champ.name}</strong>
                          {c.top_influencer && <span className="inf-build-tag">장인 빌드</span>}
                        </span>
                        <span className="counter-summary">{c.summary || '공략 문서가 아직 비어 있습니다.'}</span>
                      </span>
                      <span className="chev" aria-hidden="true"><ChevronIcon size={20} /></span>
                    </Link>
                    {isOperator && (
                      <button
                        type="button"
                        className="btn btn-small btn-op row-action"
                        onClick={() => setHiding(hiding === c.id ? null : c.id)}
                        aria-expanded={hiding === c.id}
                        aria-label={`${champ.name} 숨기기`}
                      >
                        숨기기
                      </button>
                    )}
                  </div>
                  {hiding === c.id && (
                    <NoteForm
                      id={`hide-reason-${c.id}`}
                      label={`${champ.name} 숨기는 사유 (필수, 제안자에게 보입니다)`}
                      hint="숨기면 다른 사람에게 이 상대법·문서·빌드가 안 보입니다. 운영자 페이지에서 다시 공개할 수 있습니다."
                      confirmLabel="숨기기 확정"
                      busyLabel="숨기는 중…"
                      onCancel={() => setHiding(null)}
                      onSubmit={async (reason) => {
                        // 6-152: 운영자만 쓰는 승인 제도 API는 누를 때 불러온다 (챔피언 화면 첫 로딩에서 뺀다)
                        const { hideCounter } = await safeImport(() => import('../api/proposals')); // 6-162: 실패 시 조각 복구
                        await hideCounter(c.id, reason);
                        setHiding(null);
                        setDone(`숨겼습니다: ${title}`);
                        reload();
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ol>
        )}

        <Pagination page={page} pages={pages} go={go} />

        <div className="actions">
          {!empty && <Link to={`/matchup/new?target=${id}`} className="btn" data-write data-ga-click="cta_click" data-ga-cta="champion_new_matchup">+ 상대법 등록</Link>}
          {isOperator && <Link to={`/admin/order/${id}`} className="btn btn-op">순서 변경</Link>}
        </div>
      </section>
      <p className="hub-back"><Link to="/" className="hub-back-link">{CHAMPION_HUB_LINK}</Link></p>{/* 6-186: 홈(허브)으로 */}
    </article>
  );
}
