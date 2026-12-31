import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { REPORT_DETAIL_MAX, REPORT_REASONS, cancelRequest, getRequestFor, reportRequest, requestBuild } from '../api/requests';
import { canWrite, isGuest, useAuth } from '../lib/auth';
import { trackEvent } from '../lib/analytics';
import { authState } from '../lib/writeGate';
import { toLoginState } from '../lib/historyNav';
import { REQ_TEXT, requestMeta, requestPairPath, solvedPath, waitingText } from '../lib/requests';
import { XIcon } from './Icons';

// 상대법 요청 (SPEC 6-203) 화면 조각: 쌍 하나의 요청 상태(빈 상대법·아직 없는 상대법), 요청 줄(홈·/requests), 신고 시트.
// 092 전 DB(함수 없음)·읽기 오류면 상태가 null → 버튼·줄을 그리지 않는다 (api/requests.js).

/** 로그인 전이면 로그인 화면(돌아올 주소 포함)으로 보내고 true */
function useLoginGate() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  return useCallback(() => {
    if (auth.status === 'signedIn') return false;
    navigate('/login', { state: toLoginState(`${location.pathname}${location.search}`) });
    return true;
  }, [auth.status, navigate, location.pathname, location.search]);
}

/** 정식 회원·닉네임이 아니면 화면에 보일 이유 (DB도 같은 이유로 막는다) */
function blockedWhy(auth) {
  if (isGuest(auth)) return REQ_TEXT.guest;
  if (!canWrite(auth)) return REQ_TEXT.nickname;
  return null;
}

/**
 * 한 쌍(상대·내 챔피언)의 요청 상태와 요청·취소 (빌드 0개 상대법, /matchup/missing).
 * 돌려주는 값: { info, busy, error, request(), cancel() } — info null = 그리지 않음(092 전·오류·불러오는 중)
 */
export function usePairRequest(target, mine, screen) {
  const auth = useAuth();
  const gate = useLoginGate();
  const userId = auth.user?.id ?? null;
  const ready = auth.status !== 'loading';
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!ready) return undefined;
    let live = true;
    setInfo(null);
    getRequestFor(target, mine).then((r) => { if (live) setInfo(r); });
    return () => { live = false; };
  }, [target, mine, userId, ready]);

  const ga = { my_champion: mine, enemy_champion: target, screen };
  const request = async () => {
    trackEvent('request_click', { ...ga, auth_state: authState(auth) });
    if (gate()) return;
    const why = blockedWhy(auth);
    if (why) { setError(why); return; }
    setBusy(true);
    setError(null);
    try {
      const r = await requestBuild(target, mine);
      setInfo((prev) => ({ ...prev, request: { ...(prev?.request ?? {}), id: r.requestId, waiting: r.waiting, joined: true } }));
      trackEvent('request_done', { ...ga, result: r.created ? 'created' : 'joined' });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    const id = info?.request?.id;
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      const r = await cancelRequest(id);
      setInfo((prev) => ({ ...prev, request: r.removed ? null : { ...prev.request, waiting: r.waiting, joined: false } }));
      trackEvent('request_done', { ...ga, result: 'cancel' });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return { info, busy, error, request, cancel };
}

/** 요청할 수 있는 상태인가 (빌드 있음·숨긴 상대법·숨긴 요청이면 버튼 없음) */
export const canShowRequest = (info) => !!info && info.canRequest;

/**
 * 요청 버튼 (아직 안 누름): 아무도 안 했으면 [다른 고수에게 요청하기], 다른 사람이 했으면 [나도 필요해요 · N명이 기다려요].
 * 이미 눌렀으면 그리지 않는다 (호출한 쪽이 「요청했어요」 문장 + [요청 취소]를 그린다).
 */
export function PairRequestButton({ pair }) {
  const { info, busy, request } = pair;
  if (!canShowRequest(info) || info.request?.joined) return null;
  const others = info.request?.waiting > 0;
  return (
    <button type="button" className="btn req-ask" onClick={request} disabled={busy}>
      {others ? `${REQ_TEXT.join} · ${waitingText(info.request.waiting)}` : REQ_TEXT.ask}
    </button>
  );
}

/** 요청 뒤 작은 [요청 취소] 링크 모양 버튼 */
export function PairCancel({ pair }) {
  const { info, busy, cancel } = pair;
  if (!canShowRequest(info) || !info.request?.joined) return null;
  return <button type="button" className="req-cancel" onClick={cancel} disabled={busy}>{REQ_TEXT.cancel}</button>;
}

/** 오류 한 줄 (비회원·닉네임·DB 사유) */
export function PairError({ pair }) {
  return pair.error ? <p className="form-error req-error" role="alert">{pair.error}</p> : null;
}

/**
 * 요청 줄의 오른쪽 버튼 3상태: [나도 필요해요] / 「요청함 ✓」(누르면 「요청을 취소할까요?」) / 비로그인은 로그인 화면으로.
 * onChange(next) = 바뀐 줄 (취소로 요청이 지워졌으면 null)
 */
function JoinButton({ item, onChange, screen }) {
  const auth = useAuth();
  const gate = useLoginGate();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState(null);
  const ga = { my_champion: item.mine, enemy_champion: item.target, screen };
  const join = async () => {
    trackEvent('request_click', { ...ga, auth_state: authState(auth) });
    if (gate()) return;
    const why = blockedWhy(auth);
    if (why) { setError(why); return; }
    setBusy(true);
    setError(null);
    try {
      const r = await requestBuild(item.target, item.mine);
      onChange({ ...item, joined: true, waiting: r.waiting });
      trackEvent('request_done', { ...ga, result: 'joined' });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await cancelRequest(item.id);
      setAsking(false);
      onChange(r.removed ? null : { ...item, joined: false, waiting: r.waiting });
      trackEvent('request_done', { ...ga, result: 'cancel' });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="req-side">
      {asking ? (
        <div className="req-confirm" role="group" aria-label={REQ_TEXT.confirmCancel}>
          <span className="req-confirm-q">{REQ_TEXT.confirmCancel}</span>
          <button type="button" className="btn btn-small" onClick={cancel} disabled={busy}>{REQ_TEXT.confirmYes}</button>
          <button type="button" className="btn btn-small" onClick={() => setAsking(false)} disabled={busy}>{REQ_TEXT.confirmNo}</button>
        </div>
      ) : item.joined ? (
        <button type="button" className="btn btn-small req-joined" onClick={() => setAsking(true)} disabled={busy}>{REQ_TEXT.joined}</button>
      ) : (
        <button type="button" className="btn btn-small req-join" onClick={join} disabled={busy}>{REQ_TEXT.join}</button>
      )}
      {error && <p className="form-error req-error" role="alert">{error}</p>}
    </div>
  );
}

function Portrait({ champ }) {
  return champ?.icon ? <img className="req-ico" src={champ.icon} alt="" width={32} height={32} loading="lazy" /> : <span className="req-ico missing" />;
}

/**
 * 요청 줄: [내 챔피언][상대] 「가렌 vs 다리우스」 / 「3명이 기다려요 · 12월 3일 요청」 + 오른쪽 버튼.
 * byId = 챔피언 id → { name, icon }. 모르는 챔피언이 낀 줄은 그리지 않는다 (DB는 이름 형식만 검사, Q12).
 * 완료된 줄(내 요청 탭)은 「빌드가 올라왔어요 · 보러 가기 ›」. onReport가 있으면 끝에 「⋯」(신고).
 */
export function RequestRow({ item, byId, onChange, onReport, screen }) {
  const m = byId[item.mine];
  const t = byId[item.target];
  if (!m || !t) return null;
  const done = item.status === 'done';
  const title = `${m.name} vs ${t.name}`;
  return (
    <li className={['req-row', done && 'is-done', !done && onReport && 'has-menu'].filter(Boolean).join(' ')}>
      <Link to={done ? solvedPath(item) : requestPairPath(item.target, item.mine)} className="req-main">
        <span className="req-champs" aria-hidden="true"><Portrait champ={m} /><Portrait champ={t} /></span>
        <span className="req-text">
          <strong className="req-pair">{title}</strong>
          <span className="req-meta">{done ? <><span className="req-dot" aria-hidden="true" />{REQ_TEXT.solved} ›</> : requestMeta(item)}</span>
        </span>
      </Link>
      {!done && <JoinButton item={item} onChange={onChange} screen={screen} />}
      {!done && onReport && !item.joined && (
        <button type="button" className="icon-btn req-more" aria-label={`${title} 요청 신고`} onClick={() => onReport(item)}><span aria-hidden="true">⋯</span></button>
      )}
    </li>
  );
}

/** 「⋯」 → 신고 시트: 이유 3개(기타는 글칸) + [신고하기] [취소]. 로그인 전이면 로그인 화면으로 */
export function ReportSheet({ item, title, onClose, onDone }) {
  const auth = useAuth();
  const gate = useLoginGate();
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const panel = useRef(null);
  useEffect(() => {
    const back = document.activeElement;
    panel.current?.querySelector('input')?.focus();
    return () => back?.focus?.();
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    if (gate()) return;
    if (isGuest(auth)) { setError('구글·카카오를 연결하면 신고할 수 있습니다.'); return; }
    if (!reason) { setError('신고 이유를 골라 주세요.'); return; }
    setBusy(true);
    setError(null);
    try {
      await reportRequest(item.id, reason, reason === 'other' ? detail : null);
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const onKeyDown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className="dialog-backdrop sheet req-sheet-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form ref={panel} className="dialog-panel req-sheet" role="dialog" aria-modal="true" aria-labelledby="req-report-title" onSubmit={submit} onKeyDown={onKeyDown}>
        <div className="pick-head">
          <h2 id="req-report-title" className="dialog-title">{REQ_TEXT.reportTitle}</h2>
          <button type="button" className="icon-btn" aria-label="요청 신고 닫기" onClick={onClose}><XIcon /></button>
        </div>
        <p className="hint">{title}</p>
        <fieldset className="req-reasons" disabled={busy}>
          <legend className="sr-only">신고 이유</legend>
          {REPORT_REASONS.map((r) => (
            <label key={r.key} className="check-row">
              <input type="radio" name="req-reason" value={r.key} checked={reason === r.key} onChange={() => setReason(r.key)} />
              <span>{r.label}</span>
            </label>
          ))}
          {reason === 'other' && (
            <textarea
              aria-label="기타 신고 이유" className="req-detail" rows={3} maxLength={REPORT_DETAIL_MAX} value={detail}
              onChange={(e) => setDetail(e.target.value)} placeholder="이유를 적어 주세요 (200자까지)"
            />
          )}
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="row-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>{REQ_TEXT.report}</button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>취소</button>
        </div>
      </form>
    </div>
  );
}
