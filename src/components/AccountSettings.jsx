import { useState } from 'react';
import { Link } from 'react-router-dom';
import { OPERATOR_NAV, setOperatorNav, useOperatorNav } from '../lib/operatorNav';
import { NICKNAME_MAX, getNicknameRule, nicknameProblem, saveNickname, setOperatorMode } from '../api/auth';
import { useAsync } from '../lib/useAsync';
import { fmtDateTime } from '../lib/format';
import { josaOf } from '../lib/josa';
import { CharCount } from './BoardParts';
import { ErrorBox, Loading } from './Status';
import SectionHead from './SectionHead';
import { BanIcon, PencilIcon, ShieldIcon } from './Icons';
import { displayNickname } from '../lib/nickname';
import PushSettings from './PushSettings';
import DeleteAccount from './DeleteAccount';

/** /me/settings "계정": 운영자 모드(운영자 계정만, 034) · 휴대폰 알림(037) · 닉네임 바꾸기(30일에 한 번) · 차단한 사용자(061) · 회원 탈퇴 (SPEC 6-8) */
export default function AccountSettings({ auth }) {
  return (
    <>
      {auth.isOperatorAccount && <OperatorMode auth={auth} />}
      <PushSettings auth={auth} />
      <NicknameChange auth={auth} />
      <BlockedUsers auth={auth} />
      <DeleteAccount auth={auth} />
    </>
  );
}

/**
 * 운영자 모드 켜기/끄기 (034, SPEC 6-21). 끄면 일반 회원과 같은 화면·같은 처리 길로 동작한다
 * (관리 메뉴·운영진 알림이 안 보이고, 운영자 권한이 필요한 일은 DB가 거부). 이 칸은 모드와 관계없이 항상 보여서
 * 같은 자리에서 다시 켤 수 있다. 바꾸면 프로필을 다시 읽어 화면 전체에 바로 반영한다.
 */
function OperatorMode({ auth }) {
  const on = auth.isOperator;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      auth.setProfile(await setOperatorMode(auth.user.id, !on));
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };

  return (
    <section className="me-section" aria-labelledby="operator-mode">
      <SectionHead icon={ShieldIcon} id="operator-mode">운영자 모드</SectionHead>
      <p className="operator-mode-state" role="status">
        지금 <strong>{on ? '켜짐' : '꺼짐'}</strong>
      </p>
      {on ? (
        <p className="hint">켜져 있으면 관리 메뉴와 운영진 알림이 보이고, 제안·빌드·문의를 운영자로 처리합니다.</p>
      ) : (
        <p className="hint">
          꺼져 있는 동안은 일반 회원과 같은 화면으로 보이고, 제안·문의도 일반 회원처럼 승인 대기로 들어갑니다.
          관리 메뉴와 운영진 알림은 숨겨지고(알림은 다시 켜면 그대로 보입니다), 닉네임의 (운) 표시와 Lv.0은 그대로입니다.
        </p>
      )}
      <button type="button" className={`btn btn-small${on ? '' : ' btn-op'}`} onClick={toggle} disabled={busy} aria-pressed={on}>
        {busy ? '바꾸는 중…' : on ? '운영자 모드 끄기' : '운영자 모드 켜기'}
      </button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {on && <OperatorNickTarget />}
    </section>
  );
}

/**
 * 「닉네임 누르면 이동」 (6-132): 운영자 모드가 켜져 있을 때 글·댓글·빌드의 닉네임을 누르면 어디로 갈지. 이 기기(브라우저·앱)에만 저장하고 서버에는 보내지 않는다.
 * 「공개 페이지」를 골라도 개인 페이지가 열려 있지 않은 회원은 회원 관리 화면으로 간다.
 */
function OperatorNickTarget() {
  const value = useOperatorNav();
  return (
    <fieldset className="operator-nick-target">
      <legend>닉네임 누르면 이동</legend>
      {Object.entries(OPERATOR_NAV).map(([key, label]) => (
        <label key={key} className="radio-line">
          <input type="radio" name="operator-nick-target" value={key} checked={value === key} onChange={() => setOperatorNav(key)} /> {label}
        </label>
      ))}
      <p className="hint">이 기기에서만 적용됩니다. 「공개 페이지」를 골라도 개인 페이지가 열려 있지 않은 회원은 회원 관리 화면으로 이동합니다.</p>
    </fieldset>
  );
}

/**
 * 차단한 사용자 (061, SPEC 6-67): 최근에 차단한 순, 줄마다 닉네임·차단한 날·[차단 해제]. 해제하면 그 사람의 글·댓글이 바로 다시 보인다.
 * 차단은 글·댓글·답글·빌드의 ⋮ [이 사용자 차단]으로 한다. 차단당한 사람에게는 알리지 않는다
 */
export function BlockedUsers({ auth }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const rows = auth.blocks ?? [];

  const unblock = async (row) => {
    setBusy(row.blocked_id);
    setError(null);
    setDone(null);
    try {
      await auth.unblock(row.blocked_id);
      setDone(`${displayNickname(row.blocked)} 님의 차단을 해제했습니다.`);
    } catch (e) {
      setError(e.message);
    }
    setBusy(null);
  };

  return (
    <section className="me-section" aria-labelledby="blocked-users" id="blocks">
      <SectionHead icon={BanIcon} id="blocked-users">차단한 사용자</SectionHead>
      <p className="hint">
        차단한 사용자의 글·댓글·빌드는 내 화면에서 보이지 않고, 그 사용자가 일으킨 새 알림도 오지 않습니다. 상대에게는 차단 사실이 알려지지 않습니다.
        글·댓글·빌드의 ⋮ 메뉴에서 [이 사용자 차단]을 누르면 차단됩니다.
      </p>
      {!auth.blocksReady ? (
        <Loading />
      ) : rows.length === 0 ? (
        <p className="empty">차단한 사용자가 없습니다.</p>
      ) : (
        <ul className="link-list blocked-list" aria-label="차단한 사용자 목록">
          {rows.map((r) => (
            <li key={r.blocked_id} className="blocked-row">
              <span>
                <strong>{displayNickname(r.blocked)}</strong>{' '}
                {r.created_at && <small className="muted">{fmtDateTime(r.created_at)} 차단</small>}
              </span>
              <button
                type="button" className="btn btn-small" onClick={() => unblock(r)} disabled={busy !== null}
                aria-label={`${displayNickname(r.blocked)} 차단 해제`}
              >
                {busy === r.blocked_id ? '해제하는 중…' : '차단 해제'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {done && <p className="notice" role="status">{done}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}

/** 6-161: 닉네임 없는 정식 회원도 계정 설정에 들어온다 → 바꾸기 대신 [닉네임 정하기] (처음 정하는 것은 변경 주기와 무관) */
function NicknameChange({ auth }) {
  if (!auth.profile.nickname) {
    return (
      <section className="me-section" aria-labelledby="nickname-change">
        <SectionHead icon={PencilIcon} id="nickname-change">닉네임</SectionHead>
        <p className="lead">아직 닉네임을 정하지 않았습니다. 닉네임을 정하면 글과 추천을 남길 수 있습니다.</p>
        <Link to="/welcome" state={{ from: '/me/settings' }} className="btn btn-small">닉네임 정하기</Link>
      </section>
    );
  }
  return <NicknameChangeForm auth={auth} />;
}

function NicknameChangeForm({ auth }) {
  const { data: rule, error, loading, retry } = useAsync(() => getNicknameRule(auth.user.id), [auth.user.id]);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const [done, setDone] = useState(null);
  const current = auth.profile.nickname;
  // 046: 장인은 직접 못 바꾸고(운영자가 바꿈), 인증 대기 중에도 못 바꾼다. 닉네임 변경 예정이면 30일 제한 없이 바로 바꾼다
  const { influencer, nickname_state: state, nickname_reset_at: resetAt } = auth.profile;
  const yielding = state === 'yielding';
  const blocked = influencer
    ? '인증된 장인은 닉네임을 직접 바꿀 수 없습니다. 바꾸려면 [문의하기]로 운영자에게 알려 주세요.'
    : state === 'pending'
      ? '장인 인증 신청을 심사하는 동안에는 닉네임을 바꿀 수 없습니다. 신청을 취소하면 바꿀 수 있습니다.'
      : null;
  const locked = !!blocked || (!yielding && rule?.next && Date.parse(rule.next) > Date.now());

  const close = () => {
    setOpen(false);
    setFormError(null);
  };
  const save = async (e) => {
    e.preventDefault();
    const problem = nicknameProblem(value) ?? (value.trim() === current ? '지금 닉네임과 같습니다.' : null);
    if (problem) return setFormError(problem);
    setBusy(true);
    setFormError(null);
    try {
      const profile = await saveNickname(auth.user.id, value);
      auth.setProfile(profile);
      setOpen(false);
      setDone(`닉네임을 "${profile.nickname}"${josaOf(profile.nickname, '으로/로')} 바꿨습니다.`);
      retry();
    } catch (err) {
      setFormError(err.message); // 쓴 닉네임은 칸에 그대로
    }
    setBusy(false);
  };

  return (
    <section className="me-section" aria-labelledby="nickname-change">
      <SectionHead icon={PencilIcon} id="nickname-change">닉네임 바꾸기</SectionHead>
      {done && <p className="notice" role="status">{done}</p>}
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={retry} />}
      {rule && (
        <>
          <p className="lead">
            지금 닉네임: <strong>{current}</strong>. 닉네임은 {rule.days}일에 한 번 바꿀 수 있습니다.
            {!blocked && !yielding && locked && <> 다음에는 <strong>{fmtDateTime(rule.next)}</strong>부터 바꿀 수 있습니다.</>}
          </p>
          {blocked && <p className="hint">{blocked}</p>}
          {yielding && (
            <p className="warn" role="note">
              장인 인증을 받은 분과 같은 닉네임이라 {resetAt ? <><strong>{fmtDateTime(resetAt)}</strong>에</> : '곧'} 임시 닉네임으로 바뀝니다.
              그 전에 새 닉네임을 정해 주세요. 지금은 {rule.days}일 제한 없이 바로 바꿀 수 있습니다.
            </p>
          )}
          {!open && !locked && (
            <button type="button" className="btn btn-small" onClick={() => { setValue(current); setOpen(true); setDone(null); }}>
              닉네임 바꾸기
            </button>
          )}
          {open && (
            <form className="nick-form" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && !busy && close()}>
              <label htmlFor="new-nickname">새 닉네임</label>
              {/* eslint-disable-next-line jsx-a11y/no-autofocus -- [닉네임 바꾸기]를 눌러 연 칸이라 바로 쓰게 한다 */}
              <input id="new-nickname" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" autoFocus />
              <CharCount value={value.trim()} max={NICKNAME_MAX} />
              <small className="hint">저장하면 {rule.days}일 동안 다시 바꿀 수 없습니다.</small>
              {formError && <p className="form-error" role="alert">{formError}</p>}
              <div className="note-form-actions">
                <button type="submit" className="btn btn-small" data-write disabled={busy}>{busy ? '저장하는 중…' : '고친 내용 저장'}</button>
                <button type="button" className="btn btn-small" onClick={close} disabled={busy}>취소</button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
