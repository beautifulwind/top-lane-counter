import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getChampions } from '../api/ddragon';
import { REQUEST_PAGE, getRequestsPage, requestsReady } from '../api/requests';
import { useAuth } from '../lib/auth';
import { useAsync } from '../lib/useAsync';
import { REQ_TEXT, waitingText } from '../lib/requests';
import AdminTabs, { TabPanel, useTabParam } from '../components/AdminTabs';
import ChampionPickDialog from '../components/ChampionPickDialog';
import { PairError, ReportSheet, RequestRow, canShowRequest, usePairRequest } from '../components/RequestParts';
import { ErrorBox, Loading } from '../components/Status';
import { toLoginState } from '../lib/historyNav';

const TABS = [{ key: 'all', label: REQ_TEXT.tabAll }, { key: 'mine', label: REQ_TEXT.tabMine }];

/**
 * /requests 상대법 요청 (SPEC 6-203, 검색 제외 noindex — public/_headers). 탭 [기다리는 상대법] [내 요청](?tab=mine).
 * 맨 위 「궁금한 상대법 요청하기」: 챔피언 두 칸 + [요청하기] (고른 쌍에 빌드가 있으면 「이미 빌드가 있어요 → 보러 가기」).
 * 기다리는 상대법: 요청 줄 5개 + [더보기], 줄 끝 「⋯」 → 신고 시트. 내 요청: 기다리는 것 먼저, 완료는 「빌드가 올라왔어요 · 보러 가기 ›」.
 * 092 전 DB면 「준비하고 있습니다」 한 줄만.
 */
export default function Requests() {
  const [tab, setTab] = useTabParam(TABS);
  const { data: champions, error, loading, retry } = useAsync(() => getChampions(), []); // 사용자별 목록 화면이라 화면 기억(cache)은 쓰지 않는다 (6-171)
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={retry} />;
  const byId = Object.fromEntries(champions.map((c) => [c.id, c]));
  return (
    <article className="req-page">
      <h1 className="doc-title page-title">{REQ_TEXT.pageTitle}</h1>
      <AdminTabs tabs={TABS} active={tab} onChange={setTab} label="상대법 요청 탭" idPrefix="req" />
      <TabPanel tabKey="all" active={tab} idPrefix="req">
        <AskBox champions={champions} byId={byId} />
        <RequestList scope="all" byId={byId} />
      </TabPanel>
      <TabPanel tabKey="mine" active={tab} idPrefix="req">
        <MineList byId={byId} />
      </TabPanel>
    </article>
  );
}

/** 「궁금한 상대법 요청하기」: 내 챔피언 / 상대 고르기 → 그 쌍의 상태(usePairRequest)에 따라 [요청하기]·「이미 빌드가 있어요」·「요청함 ✓」 */
function AskBox({ champions, byId }) {
  const [mine, setMine] = useState(null);
  const [target, setTarget] = useState(null);
  const [picking, setPicking] = useState(null); // 'mine' | 'target'
  const both = mine && target && mine !== target;
  return (
    <section className="section req-ask-box" aria-labelledby="req-ask-title">
      <h2 className="section-title" id="req-ask-title">{REQ_TEXT.askBox}</h2>
      <div className="req-pick-row">
        <PickSlot label={REQ_TEXT.pickMine} champ={byId[mine]} onClick={() => setPicking('mine')} />
        <span className="req-vs" aria-hidden="true">vs</span>
        <PickSlot label={REQ_TEXT.pickTarget} champ={byId[target]} onClick={() => setPicking('target')} />
      </div>
      {mine && target && mine === target && <p className="form-error" role="alert">같은 챔피언끼리는 요청할 수 없습니다.</p>}
      {both ? <PairAsk key={`${target}/${mine}`} target={target} mine={mine} /> : (
        <div className="row-actions"><button type="button" className="btn btn-primary" disabled>{REQ_TEXT.askButton}</button></div>
      )}
      {picking && (
        <ChampionPickDialog
          champions={champions}
          title={picking === 'mine' ? '내 챔피언 고르기' : '상대 고르기'}
          onClose={() => setPicking(null)}
          onPick={(id) => { (picking === 'mine' ? setMine : setTarget)(id); setPicking(null); }}
        />
      )}
    </section>
  );
}

function PickSlot({ label, champ, onClick }) {
  return (
    <button type="button" className="req-slot" onClick={onClick} aria-label={champ ? `${label}: ${champ.name} (바꾸기)` : `${label} 고르기`}>
      {champ ? <img className="req-slot-ico" src={champ.icon} alt="" width={40} height={40} /> : <span className="req-slot-ico req-slot-plus" aria-hidden="true">+</span>}
      <span className="req-slot-text"><small>{label}</small>{champ ? champ.name : '고르기'}</span>
    </button>
  );
}

function PairAsk({ target, mine }) {
  const pair = usePairRequest(target, mine);
  const { info } = pair;
  if (!info) return <Loading />;
  if (info.blocked === 'has_builds') {
    return (
      <p className="req-has-builds">
        {REQ_TEXT.hasBuilds} → <Link to={`/champion/${target}/counter/${mine}`}>{REQ_TEXT.seeBuilds}</Link>
      </p>
    );
  }
  if (!canShowRequest(info)) return <p className="hint">이 상대법은 요청할 수 없습니다.</p>;
  if (info.request?.joined) {
    return (
      <p className="req-has-builds">
        <span className="req-joined-tag">{REQ_TEXT.joined} · {waitingText(info.request.waiting)}</span> {REQ_TEXT.done}
      </p>
    );
  }
  return (
    <>
      <div className="row-actions">
        <button type="button" className="btn btn-primary" onClick={pair.request} disabled={pair.busy}>
          {info.request?.waiting > 0 ? `${REQ_TEXT.join} · ${waitingText(info.request.waiting)}` : REQ_TEXT.askButton}
        </button>
      </div>
      <PairError pair={pair} />
    </>
  );
}

/** 요청 줄 목록 5개씩 + [더보기]. scope 'all'은 「⋯」 신고, 'mine'은 완료 줄 포함 */
function RequestList({ scope, byId }) {
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const ready = auth.status !== 'loading';
  const [page, setPage] = useState(undefined); // undefined 불러오는 중, null 092 전·오류
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(null);
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    if (!ready) return undefined;
    let live = true;
    setPage(undefined);
    getRequestsPage(0, REQUEST_PAGE, scope).then((p) => { if (live) setPage(p); });
    return () => { live = false; };
  }, [ready, userId, scope]);

  if (page === undefined) return <Loading />;
  if (page === null) return <p className="status">{requestsReady() ? '요청 목록을 불러오지 못했습니다.' : REQ_TEXT.notReady}</p>;
  const more = async () => {
    setBusy(true);
    const next = await getRequestsPage(page.items.length, REQUEST_PAGE, scope);
    setBusy(false);
    if (next) setPage((p) => ({ total: next.total, items: [...p.items, ...next.items.filter((x) => !p.items.some((y) => y.id === x.id))], hasMore: next.hasMore }));
  };
  const change = (id) => (next) => setPage((p) => {
    if (next && (scope === 'all' || next.joined)) return { ...p, items: p.items.map((x) => (x.id === id ? next : x)) };
    return { ...p, total: Math.max(0, p.total - 1), items: p.items.filter((x) => x.id !== id) }; // 지워짐·내 요청에서 취소
  });
  const rows = page.items.filter((r) => byId[r.target] && byId[r.mine]);
  return (
    <section className="section" aria-label={scope === 'all' ? REQ_TEXT.tabAll : REQ_TEXT.tabMine}>
      {notice && <p className="notice" role="status">{notice}</p>}
      {rows.length === 0 ? (
        <p className="empty">{scope === 'all' ? REQ_TEXT.emptyAll : REQ_TEXT.emptyMine}</p>
      ) : (
        <ul className="req-list" id={`req-list-${scope}`}>
          {rows.map((item) => (
            <RequestRow
              key={item.id} item={item} byId={byId} onChange={change(item.id)}
              onReport={scope === 'all' ? (it) => { setNotice(null); setReporting(it); } : undefined}
            />
          ))}
        </ul>
      )}
      {page.hasMore && (
        <div className="req-more-row">
          <button type="button" className="btn btn-small" onClick={more} disabled={busy} aria-controls={`req-list-${scope}`}>{REQ_TEXT.more}</button>
        </div>
      )}
      {reporting && (
        <ReportSheet
          item={reporting}
          title={`${byId[reporting.mine]?.name} vs ${byId[reporting.target]?.name}`}
          onClose={() => setReporting(null)}
          onDone={() => { setReporting(null); setNotice(REQ_TEXT.reported); }}
        />
      )}
    </section>
  );
}

function MineList({ byId }) {
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading />;
  if (auth.status !== 'signedIn') {
    return (
      <div className="notice">
        <p>{REQ_TEXT.loginMine}</p>
        <Link to="/login" state={toLoginState('/requests?tab=mine')} className="btn btn-small btn-primary">로그인</Link>
      </div>
    );
  }
  return <RequestList scope="mine" byId={byId} />;
}
