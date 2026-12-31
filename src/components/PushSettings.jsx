import { useState } from 'react';
import { disableDevicePush, enableDevicePush, getDevicePush, getPushSettings, savePushSettings } from '../api/push';
import { PUSH_HELP, currentPushSupport } from '../lib/push';
import { useAsync } from '../lib/useAsync';
import { APPROVAL_ENABLED } from '../lib/features';
import { disableAppPush, enableAppPush, getAppPushState } from '../lib/nativePush';
import { ErrorBox, Loading } from './Status';
import SectionHead from './SectionHead';
import { BellIcon } from './Icons';
import { trackEvent } from '../lib/analytics';

/**
 * /me/settings "휴대폰 알림" (037, SPEC 6-24): 이 기기에서 잠금 화면 알림 켜기/끄기 + 받을 알림 종류.
 * - 켜기/끄기는 기기마다 (이 브라우저·이 홈 화면 앱). 종류 설정은 계정 하나에 한 번 (알림을 켠 모든 기기에 적용)
 * - 운영진 알림 칸은 운영자 계정·감독관에게만 보인다. 운영자 모드를 끈 동안에는 설정과 관계없이 운영진 알림이 오지 않는다
 */
export default function PushSettings({ auth }) {
  const support = currentPushSupport();
  const staffAccount = auth.isOperatorAccount || auth.isModerator;
  const influencer = Boolean(auth.profile?.influencer); // 052 새 팔로워 칸은 장인에게만
  return (
    <section className="me-section" aria-labelledby="push-settings">
      <SectionHead icon={BellIcon} id="push-settings">휴대폰 알림</SectionHead>
      <p className="lead">
        {APPROVAL_ENABLED
          ? `켜 두면 ${staffAccount ? '새 제안·문의·오류 신고·새 신고나 ' : ''}내 제안의 처리 결과를 휴대폰 잠금 화면 알림으로 받습니다.`
          : `켜 두면 ${staffAccount ? (auth.isOperatorAccount ? '새 상대법·새 빌드·새 글·새 문의·새 오류 신고·새 신고·새 장인 신청이나 ' : '새 문의·새 오류 신고·새 신고나 ') : ''}숨겨졌던 내 상대법·빌드가 다시 공개된 소식, 내가 만들거나 고친 빌드의 수정 소식, 장인 인증 결과, 팔로우한 장인의 새 빌드, 요청한 상대법에 올라온 빌드, 내 글·댓글에 달린 새 댓글·답글, 새 공지, 내 개인 페이지가 열린 소식을 휴대폰 잠금 화면 알림으로 받습니다.`}
        알림을 누르면 그 내용을 볼 수 있는 화면으로 갑니다.
      </p>
      {support === 'ok' ? <DeviceSwitch userId={auth.user.id} />
        : support === 'app' ? <AppDeviceSwitch userId={auth.user.id} />
          : <p className="hint push-help" role="note">{PUSH_HELP[support]}</p>}
      <PushKinds userId={auth.user.id} influencer={influencer} staffAccount={staffAccount} operatorAccount={auth.isOperatorAccount} operatorOff={auth.isOperatorAccount && !auth.isOperator} />
    </section>
  );
}

function DeviceSwitch({ userId }) {
  const loaded = useAsync(getDevicePush, [userId]);
  const [changed, setChanged] = useState(null); // 켜기/끄기를 누른 뒤의 값 (다시 불러오지 않는다)
  const on = changed ?? loaded.data;
  const { error, loading, retry } = loaded;
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    try {
      if (on) await disableDevicePush();
      else await enableDevicePush(userId);
      setChanged(!on);
    } catch (e) {
      setActionError(e.message);
    }
    setBusy(false);
  };

  if (changed === null && loading) return <Loading />;
  if (changed === null && error) return <ErrorBox error={error} onRetry={retry} />;
  return (
    <>
      <p className="operator-mode-state" role="status">
        이 기기: <strong>{on ? '켜짐' : '꺼짐'}</strong>
      </p>
      <button type="button" className="btn btn-small" onClick={toggle} disabled={busy} aria-pressed={on}>
        {busy ? '바꾸는 중…' : on ? '이 기기에서 알림 끄기' : '이 기기에서 알림 켜기'}
      </button>
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      <small className="hint push-note">로그아웃하면 이 기기의 알림도 꺼집니다. 다른 기기는 그 기기에서 따로 켜 주세요.</small>
    </>
  );
}

/** 앱(iOS·Android, P-3): 이 기기 알림 켜기/끄기 — 웹의 DeviceSwitch와 같은 모양. 토큰은 lib/nativePush가 DB 함수로 등록·해제 */
function AppDeviceSwitch({ userId }) {
  const loaded = useAsync(() => getAppPushState(userId), [userId]);
  const [changed, setChanged] = useState(null);
  const on = changed ?? loaded.data?.on;
  const denied = changed === null && loaded.data?.permission === 'denied';
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    try {
      if (on) await disableAppPush(userId);
      else await enableAppPush(userId);
      setChanged(!on);
    } catch (e) {
      setActionError(e.message);
    }
    setBusy(false);
  };

  if (changed === null && loaded.loading) return <Loading />;
  if (changed === null && loaded.error) return <ErrorBox error={loaded.error} onRetry={loaded.retry} />;
  return (
    <>
      <p className="operator-mode-state" role="status">
        이 기기: <strong>{on ? '켜짐' : '꺼짐'}</strong>
      </p>
      {denied && !on && <p className="hint push-help" role="note">{PUSH_HELP.app}</p>}
      <button type="button" className="btn btn-small" onClick={toggle} disabled={busy} aria-pressed={!!on}>
        {busy ? '바꾸는 중…' : on ? '이 기기에서 알림 끄기' : '이 기기에서 알림 켜기'}
      </button>
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      <small className="hint push-note">로그아웃하면 이 기기의 알림도 꺼집니다. 다른 기기는 그 기기에서 따로 켜 주세요.</small>
    </>
  );
}

function PushKinds({ userId, influencer, staffAccount, operatorAccount, operatorOff }) {
  const loaded = useAsync(() => getPushSettings(userId), [userId]);
  const [saved, setData] = useState(null); // 바꾼 뒤의 값
  const settings = saved ?? loaded.data;
  const { error, loading, retry } = loaded;
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const change = async (key, value) => {
    if (busy) return;
    const before = settings;
    const next = { ...settings, [key]: value };
    trackEvent('setting_toggle', { setting: `push_${key}`, setting_value: value }); // 6-136: 설정 이름과 켬/끔만
    setData(next);
    setBusy(true);
    setSaveError(null);
    try {
      setData(await savePushSettings(userId, next));
    } catch (e) {
      setData(before);
      setSaveError(e.message);
    }
    setBusy(false);
  };

  if (!saved && loading) return <Loading />;
  if (!saved && error) return <ErrorBox error={error} onRetry={retry} />;
  return (
    <fieldset className="push-kinds" disabled={busy}>
      <legend>받을 알림 (알림을 켠 모든 기기에 적용)</legend>
      {staffAccount && (
        <label className="check-row">
          <input type="checkbox" checked={settings.staff_new} onChange={(e) => change('staff_new', e.target.checked)} />
          <span>
            {/* 받는 사람은 DB가 정한다: 새 상대법·새 빌드(038)·새 글(042)·새 장인 신청(046)은 운영자만, 새 문의(033)·새 오류 신고(043)·새 신고(045)는 감독관도 */}
            {APPROVAL_ENABLED
              ? '운영진 알림: 새 제안·새 빌드·새 글·새 문의·새 오류 신고·새 신고·새 장인 신청'
              : operatorAccount ? '운영진 알림: 새 상대법·새 빌드·새 글·새 문의·새 오류 신고·새 신고·새 장인 신청' : '운영진 알림: 새 문의·새 오류 신고·새 신고'}
            {operatorOff && <small className="hint">운영자 모드를 끈 동안에는 오지 않습니다.</small>}
          </span>
        </label>
      )}
      <label className="check-row">
        <input type="checkbox" checked={settings.my_results} onChange={(e) => change('my_results', e.target.checked)} />
        {/* DB 칸 이름은 그대로 my_results. 승인 제도를 끈 뒤에도 "다시 공개" 알림(counter_restored·build_restored)은 이 설정을 따른다 */}
        <span>{APPROVAL_ENABLED ? '내 제안 결과: 승인·거절·재검토 요청·다시 공개' : '내 상대법·빌드 다시 공개: 숨겨졌던 것이 다시 공개됐을 때'} · 장인 인증 결과·닉네임 안내</span>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={settings.follow_builds !== false} onChange={(e) => change('follow_builds', e.target.checked)} />
        {/* 050: 푸시 묶음 follow_builds. 같은 장인은 3시간에 한 번만 울린다(그 사이 새 빌드는 알림 목록에서 "N개"로 묶임) */}
        <span>
          팔로우한 장인의 새 빌드
          <small className="hint">같은 장인의 새 빌드는 3시간에 한 번만 알려 줍니다.</small>
        </span>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={settings.build_edits !== false} onChange={(e) => change('build_edits', e.target.checked)} />
        {/* 067: 푸시 묶음 build_edits (기본 켜짐). 끄면 DB가 알림 자체를 만들지 않는다 (알림 목록에도 안 쌓임) */}
        <span>
          {operatorAccount ? '빌드 수정: 누가 빌드를 고치거나 되돌렸을 때 (운영자는 모든 빌드)' : '빌드 수정: 내가 만들거나 고친 빌드를 다른 사람이 고쳤을 때'}
          <small className="hint">같은 사람이 10분 안에 또 고치면 한 알림으로 묶습니다. 끄면 알림 목록에도 쌓이지 않습니다.</small>
        </span>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={settings.comments !== false} onChange={(e) => change('comments', e.target.checked)} />
        {/* 074: 푸시 묶음 comments (기본 켜짐). 끄면 휴대폰 알림만 안 오고 알림 목록에는 그대로 쌓인다. 안 읽은 알림에 더 달린 댓글은 「N개」로 합쳐져 다시 울리지 않는다 */}
        <span>
          댓글: 내 글·내가 제안한 상대법에 댓글이, 내 댓글에 답글이 달렸을 때
          <small className="hint">확인하지 않은 댓글 알림이 있는 동안에는 다시 울리지 않습니다. 꺼 두어도 알림 목록에는 쌓입니다.</small>
        </span>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={settings.notice !== false} onChange={(e) => change('notice', e.target.checked)} />
        {/* 051: 푸시 묶음 notice (기본 켜짐). 운영자가 [알림 보내기]를 켜고 올린 공지, 083: 내 개인 페이지가 열렸다는 알림 */}
        <span>
          공지: 운영자가 새 공지를 올렸을 때, 내 개인 페이지가 열렸을 때
          <small className="hint">꺼 두어도 알림 목록에는 쌓입니다.</small>
        </span>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={settings.requests !== false} onChange={(e) => change('requests', e.target.checked)} />
        {/* 092(6-203): 푸시 묶음 requests (기본 켜짐). 「N명이 기다려요」 합류 알림은 휴대폰 알림이 없다. 092 전 DB에서는 저장되지 않는다(칸 없음) */}
        <span>
          요청한 상대법
          <small className="hint">요청한 상대법에 빌드가 올라오면 알려 드려요. 꺼 두어도 알림 목록에는 쌓입니다.</small>
        </span>
      </label>
      {influencer && (
        <label className="check-row">
          <input type="checkbox" checked={settings.new_followers === true} onChange={(e) => change('new_followers', e.target.checked)} />
          {/* 052: 푸시 묶음 new_followers (기본 꺼짐). 알림 목록에는 켜고 끄기와 관계없이 쌓인다 */}
          <span>
            새 팔로워
            <small className="hint">하루에 한 번(낮 12시) 그날 새로 생긴 팔로워 수만 알려 줍니다. 꺼 두어도 알림 목록에는 쌓입니다.</small>
          </span>
        </label>
      )}
      {saveError && <p className="form-error" role="alert">{saveError}</p>}
    </fieldset>
  );
}
