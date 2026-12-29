import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getMemberActivity } from '../api/moderation';
import { fmtDateTime } from '../lib/format';
import { matchupTitle } from '../lib/josa';
import { ErrorBox, Loading } from './Status';

/** 회원 정보 「활동 글 · 댓글 · 상대법 · 빌드」 숫자 → 펼치는 목록 종류 (SPEC 6-194, 089 admin_member_activity) */
export const ACTIVITY_KINDS = [
  { key: 'posts', label: '글', field: 'posts' },
  { key: 'comments', label: '댓글', field: 'comments' },
  { key: 'matchups', label: '상대법', field: 'matchups' },
  { key: 'builds', label: '빌드', field: 'builds' },
];

// 상태 라벨: 운영자 화면이라 대기·숨김·거절·삭제까지 보이고, 라벨로 구분한다 (공개는 라벨 없음)
const STATE_LABEL = {
  hidden: '숨김', deleted: '삭제됨', pending: '승인 대기', rejected: '거절', revision_requested: '보완 요청',
};

/**
 * 한 줄 = { key, title, sub(댓글 앞부분 등), date, state(라벨 없으면 null), to(갈 곳, 지워져 갈 수 없으면 null) }
 * name = 챔피언 id → 이름
 */
export function activityLine(kind, r, name = (id) => id) {
  const vs = (row) => matchupTitle(name(row.counter_champion), name(row.target_champion));
  if (kind === 'posts') {
    return {
      key: `p${r.id}`, title: r.title, sub: null, date: r.created_at, notice: !!r.is_notice,
      state: STATE_LABEL[r.state] ?? null, to: r.state === 'deleted' ? null : `/board/${r.id}`,
    };
  }
  if (kind === 'comments') {
    const gone = r.state === 'deleted' || r.parent_state === 'deleted';
    const where = r.kind === 'post' ? `글 「${r.post_title}」` : `상대법 「${vs(r)}」`;
    const path = r.kind === 'post' ? `/board/${r.post_id}` : `/champion/${r.target_champion}/counter/${r.counter_champion}`;
    return {
      key: `${r.kind}${r.id}`, title: `${where}에 쓴 댓글`, sub: r.excerpt, date: r.created_at,
      state: r.state === 'deleted' ? STATE_LABEL.deleted
        : r.parent_state === 'deleted' ? (r.kind === 'post' ? '글 삭제됨' : '상대법 삭제됨') : (STATE_LABEL[r.state] ?? null),
      to: gone ? null : `${path}#comment-${r.id}`,
    };
  }
  if (kind === 'matchups') {
    return {
      key: `m${r.id}-${r.state}`, title: vs(r), sub: null, date: r.created_at,
      state: STATE_LABEL[r.state] ?? null, to: r.state === 'deleted' ? null : `/champion/${r.target_champion}/counter/${r.counter_champion}`,
    };
  }
  // 빌드: 공개 빌드(공개 상대법)는 상대법 화면의 그 빌드로, 그 밖(대기·숨김·거절·보완 요청)은 운영자 빌드 검토 화면으로
  const open = r.state === 'approved' && r.parent_state === 'approved';
  return {
    key: `b${r.id}`, title: `${vs(r)} · 빌드${r.seq ? ` ${r.seq}` : ''}${r.name ? ` (${r.name})` : ''}`, sub: null, date: r.created_at,
    state: STATE_LABEL[r.state] ?? (r.parent_state !== 'approved' ? `상대법 ${STATE_LABEL[r.parent_state] ?? r.parent_state}` : null),
    to: open ? `/champion/${r.target_champion}/counter/${r.counter_champion}?build=${r.id}` : `/admin/builds/${r.id}`,
  };
}

/** 펼친 목록: 최근순 20개씩 [더 보기]. 지워져 이동할 수 없는 항목은 링크 없이 「삭제됨」 */
export default function MemberActivity({ userId, kind, name, id }) {
  const [state, setState] = useState({ rows: [], more: false, loading: true, error: null });
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState(0); // 처음 불러오기 실패 → [다시 시도]
  const label = ACTIVITY_KINDS.find((k) => k.key === kind)?.label ?? kind;

  useEffect(() => {
    let alive = true;
    setState({ rows: [], more: false, loading: true, error: null });
    getMemberActivity(userId, kind, 0).then(
      (d) => alive && setState({ rows: d.rows, more: d.more, loading: false, error: null }),
      (e) => alive && setState({ rows: [], more: false, loading: false, error: e }),
    );
    return () => { alive = false; };
  }, [userId, kind, v]);

  const more = async () => {
    setBusy(true);
    try {
      const d = await getMemberActivity(userId, kind, state.rows.length);
      setState((s) => ({ ...s, rows: [...s.rows, ...d.rows], more: d.more, error: null }));
    } catch (e) {
      setState((s) => ({ ...s, error: e }));
    }
    setBusy(false);
  };

  return (
    <div className="member-activity" id={id} aria-label={`쓴 ${label} 목록`}>
      <h3 className="activity-title">쓴 {label} <small className="hint">(승인 대기·숨김·삭제 포함, 최근순)</small></h3>
      {state.loading && <Loading />}
      {!state.loading && state.rows.length === 0 && !state.error && <p className="hint">없습니다.</p>}
      {state.rows.length > 0 && (
        <ul className="log-list activity-list" aria-label={`쓴 ${label}`}>
          {state.rows.map((r) => {
            const l = activityLine(kind, r, name);
            const title = l.to ? <Link to={l.to} className="op-link">{l.title}</Link> : <span className="gone">{l.title}</span>;
            return (
              <li key={l.key}>
                {l.notice && <><span className="notice-badge">공지</span>{' '}</>}
                {title}
                {l.state && <>{' '}<span className={`act-state${l.to ? '' : ' gone'}`}>{l.state}</span></>}
                {' · '}{fmtDateTime(l.date)}
                {l.sub && <><br /><small className="hint">{l.sub}</small></>}
              </li>
            );
          })}
        </ul>
      )}
      {state.error && !state.loading && <ErrorBox error={state.error} onRetry={state.rows.length ? more : () => setV((n) => n + 1)} />}
      {state.more && (
        <div className="actions">
          <button type="button" className="btn btn-small" onClick={more} disabled={busy}>{busy ? '불러오는 중…' : '더 보기'}</button>
        </div>
      )}
    </div>
  );
}
