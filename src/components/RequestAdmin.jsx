import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ADMIN_REQUEST_TABS, REPORT_REASONS, deleteRequest, getAdminRequests, hideRequest, restoreRequest } from '../api/requests';
import { fmtDateTime } from '../lib/format';
import { displayNickname } from '../lib/nickname';
import { requestPairPath, solvedPath } from '../lib/requests';
import AdminTabs from './AdminTabs';
import NoteForm from './NoteForm';
import SectionHead from './SectionHead';
import { ErrorBox, Loading } from './Status';
import { UsersIcon } from './Icons';

const REASON_SHORT = { troll: '장난', spam: '도배', other: '기타' };
const PAGE = 20;

/** 「장난 2 · 도배 1」 (이유별 신고 수, 많은 순은 DB 순서 그대로가 아니라 이유 순) */
export const reasonsText = (reasons) => REPORT_REASONS.map((r) => (reasons?.[r.key] ? `${REASON_SHORT[r.key]} ${reasons[r.key]}` : null)).filter(Boolean).join(' · ');

/**
 * 운영자 페이지 「상대법 요청」 (SPEC 6-203, 3-7·시안 7): 탭 [기다림] [신고 있음(빨간 숫자)] [숨김] [완료].
 * 줄: 쌍 · 기다리는 수 · 최초 요청 시각 · 처음 요청한 분 닉네임(운영자에게만) · 신고 수(이유별, fold 이상이면 「접힘」)
 * · [숨기기](이유 입력 창) [다시 보이기] [삭제]. 092 전 DB면 이 칸 전체를 그리지 않는다.
 */
export default function RequestAdmin({ champs }) {
  const [tab, setTab] = useState('open');
  const [page, setPage] = useState(undefined);
  const [reportedCount, setReportedCount] = useState(null);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setPage(undefined);
    setError(null);
    Promise.all([getAdminRequests(tab, 0, PAGE), tab === 'reported' ? null : getAdminRequests('reported', 0, 1)]).then(
      ([p, r]) => {
        if (!live) return;
        setPage(p);
        if (p && tab === 'reported') setReportedCount(p.total);
        else if (r) setReportedCount(r.total);
      },
      (e) => { if (live) { setError(e); setPage(null); } },
    );
    return () => { live = false; };
  }, [tab, attempt]);

  if (page === null && !error) return null; // 092 전 DB: 조용히 숨김
  const name = (id) => champs?.[id]?.name ?? id;
  const tabs = ADMIN_REQUEST_TABS.map((t) => ({
    ...t,
    label: t.key === 'reported' && reportedCount > 0 ? <>{t.label} <span className="req-red-badge" aria-label={`${reportedCount}개`}>{reportedCount}</span></> : t.label,
  }));
  const finished = (message) => { setDone(message); setAttempt((n) => n + 1); };
  const more = async () => {
    const next = await getAdminRequests(tab, page.items.length, PAGE).catch(() => null);
    if (next) setPage((p) => ({ ...next, items: [...p.items, ...next.items] }));
  };

  return (
    <section className="section" id="admin-requests" aria-labelledby="admin-requests-title">
      <SectionHead icon={UsersIcon} count={page?.total} id="admin-requests-title">상대법 요청</SectionHead>
      {done && <p className="notice" role="status">{done}</p>}
      <AdminTabs tabs={tabs} active={tab} onChange={(k) => { setDone(null); setTab(k); }} label="상대법 요청 탭" idPrefix="admin-req" />
      <div role="tabpanel" id={`admin-req-panel-${tab}`} aria-labelledby={`admin-req-tab-${tab}`}>
        {page === undefined && <Loading />}
        {error && <ErrorBox error={error} onRetry={() => setAttempt((n) => n + 1)} />}
        {page && page.items.length === 0 && <p className="empty">없음</p>}
        {page && page.items.length > 0 && (
          <ul className="proposal-list req-admin-list">
            {page.items.map((r) => <AdminRow key={r.id} row={r} fold={page.fold} name={name} onDone={finished} />)}
          </ul>
        )}
        {page?.hasMore && <div className="req-more-row"><button type="button" className="btn btn-small" onClick={more}>더보기</button></div>}
      </div>
    </section>
  );
}

function AdminRow({ row, fold, name, onDone }) {
  const [hiding, setHiding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const pair = `${name(row.mine)} vs ${name(row.target)}`;
  const folded = row.status === 'open' && row.reports >= fold;
  const run = async (fn, message) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone(message);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <li className="req-admin-row">
      <p className="req-admin-pair">
        <Link to={row.status === 'done' ? solvedPath(row) : requestPairPath(row.target, row.mine)}>{pair}</Link>
        {folded && <span className="req-fold-tag">접힘</span>}
      </p>
      <dl className="req-admin-facts">
        <div><dt>기다리는 수</dt><dd>{row.waiting}명</dd></div>
        <div><dt>최초 요청</dt><dd>{fmtDateTime(row.createdAt)}</dd></div>
        <div><dt>처음 요청한 분</dt><dd>{row.first ? displayNickname(row.first) : '없음'}</dd></div>
        <div><dt>신고</dt><dd>{row.reports > 0 ? `${row.reports}건 (${reasonsText(row.reasons)})` : '없음'}</dd></div>
        {row.status === 'hidden' && <div><dt>숨긴 이유</dt><dd>{row.hideReason ?? '-'}</dd></div>}
        {row.status === 'done' && <div><dt>완료</dt><dd>{fmtDateTime(row.solvedAt)}</dd></div>}
      </dl>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!hiding && !deleting && (
        <div className="row-actions">
          {row.status === 'open' && <button type="button" className="btn btn-small btn-op" disabled={busy} onClick={() => setHiding(true)}>숨기기</button>}
          {(row.status === 'hidden' || (row.status === 'open' && row.reports > 0)) && (
            <button type="button" className="btn btn-small btn-op" disabled={busy} onClick={() => run(() => restoreRequest(row.id), `다시 보이게 했습니다: ${pair}`)}>다시 보이기</button>
          )}
          <button type="button" className="btn btn-small btn-op" disabled={busy} onClick={() => setDeleting(true)}>삭제</button>
        </div>
      )}
      {hiding && (
        <NoteForm
          id={`req-hide-${row.id}`}
          label="숨기는 이유 (필수, 200자까지 — 운영 기록에만 남습니다)"
          hint="숨긴 쌍은 다시 요청할 수 없습니다. [숨김] 탭에서 다시 보이게 할 수 있습니다."
          confirmLabel="숨기기 확정"
          busyLabel="숨기는 중…"
          onCancel={() => setHiding(false)}
          onSubmit={async (reason) => { await hideRequest(row.id, reason); onDone(`숨겼습니다: ${pair}`); }}
        />
      )}
      {deleting && (
        <NoteForm
          id={`req-del-${row.id}`}
          label="삭제 이유 (필수 — 운영 기록에만 남습니다)"
          hint="요청·요청한 사람·신고·이 요청의 알림이 함께 지워집니다. 지운 쌍은 바로 다시 요청할 수 있습니다."
          confirmLabel="삭제 확정"
          busyLabel="지우는 중…"
          onCancel={() => setDeleting(false)}
          onSubmit={async (memo) => { await deleteRequest(row.id, memo); onDone(`삭제했습니다: ${pair}`); }}
        />
      )}
    </li>
  );
}
