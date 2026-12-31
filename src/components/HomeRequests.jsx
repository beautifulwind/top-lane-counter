import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { REQUEST_PAGE, getRequestsPage } from '../api/requests';
import { useAuth } from '../lib/auth';
import { REQ_TEXT } from '../lib/requests';
import { RequestRow } from './RequestParts';
import { ChevronIcon, UsersIcon } from './Icons';

/**
 * 홈 맨 위 「고수를 기다리는 상대법 N」 (SPEC 6-203, 확정 Q10). 6-198에서 지운 top3 자리.
 * 요청 줄 5개(최초 요청 순, 오래 기다린 것이 위) + [더보기](같은 자리에서 5개씩, 다 펼치면 [접기]) + 제목 줄 「전체 보기 ›」(/requests).
 * 요청 0개면 섹션 대신 한 줄 「궁금한 상대법을 고수에게 요청해 보세요 ›」. 092 전 DB·오류·불러오는 중이면 아무것도 그리지 않는다.
 * 원본 HTML(src/prerender)에는 넣지 않는다(검색용이 아님).
 */
export default function HomeRequests({ champions }) {
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const ready = auth.status !== 'loading';
  const [page, setPage] = useState(null); // { total, items, hasMore }
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!ready) return undefined;
    let live = true;
    getRequestsPage(0, REQUEST_PAGE, 'all').then((p) => { if (live) setPage(p); });
    return () => { live = false; };
  }, [ready, userId]);

  if (!page || !(champions?.length > 0)) return null;
  const byId = Object.fromEntries(champions.map((c) => [c.id, c]));
  const shown = page.items.filter((r) => byId[r.target] && byId[r.mine]);

  if (page.total === 0 || shown.length === 0) {
    return (
      <p className="req-home-empty" key="requests">
        <Link to="/requests" className="req-home-empty-link" data-ga-click="cta_click" data-ga-cta="home_request_empty">
          {REQ_TEXT.homeEmpty} <ChevronIcon size={16} />
        </Link>
      </p>
    );
  }

  const more = async () => {
    setBusy(true);
    const next = await getRequestsPage(page.items.length, REQUEST_PAGE, 'all');
    setBusy(false);
    if (next) setPage((p) => ({ total: next.total, items: [...p.items, ...next.items.filter((x) => !p.items.some((y) => y.id === x.id))], hasMore: next.hasMore }));
  };
  const fold = () => setPage((p) => ({ ...p, items: p.items.slice(0, REQUEST_PAGE), hasMore: p.total > REQUEST_PAGE }));
  const change = (id) => (next) => setPage((p) => {
    if (next) return { ...p, items: p.items.map((x) => (x.id === id ? next : x)) };
    return { ...p, total: Math.max(0, p.total - 1), items: p.items.filter((x) => x.id !== id) }; // 마지막 사람이 취소 → 요청이 지워짐
  });

  return (
    <section className="section req-home" aria-labelledby="req-home-title">
      <div className="section-head req-head">
        <h2 className="section-title" id="req-home-title">
          <UsersIcon size={22} className="title-icon" /> {REQ_TEXT.homeTitle} <span className="req-count">{page.total}</span>
        </h2>
        <Link to="/requests" className="req-all" data-ga-click="cta_click" data-ga-cta="home_request_all">{REQ_TEXT.all} ›</Link>
      </div>
      <ul className="req-list" aria-labelledby="req-home-title" id="req-home-list">
        {shown.map((item) => <RequestRow key={item.id} item={item} byId={byId} onChange={change(item.id)} />)}
      </ul>
      {(page.hasMore || page.items.length > REQUEST_PAGE) && (
        <div className="req-more-row">
          {page.hasMore ? (
            <button type="button" className="btn btn-small" onClick={more} disabled={busy} aria-controls="req-home-list">{REQ_TEXT.more}</button>
          ) : (
            <button type="button" className="btn btn-small" onClick={fold} aria-controls="req-home-list">{REQ_TEXT.fold}</button>
          )}
        </div>
      )}
    </section>
  );
}
