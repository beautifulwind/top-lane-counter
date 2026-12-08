import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { trackEvent } from '../lib/analytics';
import { NEW_HOST, hideFor14Days, isHidden, isOldDomain, newDomainUrl } from '../lib/oldDomain';

/**
 * 옛 주소(top-lane-counter.pages.dev)에서만 맨 위에 보이는 이전 안내 띠 (SPEC 6-163). 강제 이동 없음.
 * 판별이 동기라 처음 그릴 때부터 정해져 화면을 밀지 않는다. [닫기] = 14일 숨김(localStorage tlc.oldDomainBanner).
 */
export default function OldDomainBanner() {
  const { pathname, search } = useLocation();
  const [closed, setClosed] = useState(false);
  if (closed || !isOldDomain() || isHidden()) return null;
  return (
    <div className="old-domain-band" role="status">
      <div className="old-domain-text">
        <strong>탑신병자가 새 주소로 이전했습니다.</strong>
        <small>{NEW_HOST}에서 계속 이용할 수 있습니다. 이동하면 로그인을 다시 해야 합니다.</small>
      </div>
      <div className="old-domain-actions">
        <a className="btn btn-primary btn-small" href={newDomainUrl(pathname, search)} onClick={() => trackEvent('cta_click', { cta: 'old_domain_move', destination: pathname })}>새 주소로 이동</a>
        <button
          type="button"
          className="old-domain-close"
          aria-label="닫기"
          onClick={() => { trackEvent('cta_click', { cta: 'old_domain_close' }); hideFor14Days(); setClosed(true); }}
        >
          ×
        </button>
      </div>
    </div>
  );
}
