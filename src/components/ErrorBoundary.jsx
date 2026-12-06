import { Component } from 'react';
import { trackEvent } from '../lib/analytics';
import { isChunkError, refreshPage } from '../lib/chunkRecovery';
import { hasWaitingWorker } from '../lib/sw';

/**
 * 화면을 그리다 오류가 나도 빈 화면 대신 안내 문구를 보여준다.
 * Layout에서 페이지 경로를 key로 주어, 다른 페이지로 이동하면 자동으로 초기화된다.
 * 6-162: 화면 파일(조각)을 못 받은 오류는 같은 탭에서 다시 그려도 또 실패하므로 [새로고침]만 보인다.
 * [새로고침]·[다시 시도]는 기다리는 새 서비스 워커가 있으면 교체하면서 새로고침한다(lib/chunkRecovery.js refreshPage).
 */
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    trackEvent('load_error_view', {}); // 6-136: 화면 오류 안내가 떴다는 사실만
    console.error('[화면 오류]', error, info?.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunk = isChunkError(error);
    // 기다리는 새 워커가 있으면 같은 화면을 다시 그리지 않고 새 버전으로 바꾼다
    const retry = () => (hasWaitingWorker() ? refreshPage() : this.setState({ error: null }));
    return (
      <div className="status status-error" role="alert">
        <p>{chunk ? '화면 파일을 받지 못했습니다.' : '화면을 표시하는 중에 문제가 생겼습니다.'}</p>
        {chunk ? <small>새 버전이 배포되었거나 연결이 불안정할 수 있습니다. [새로고침]을 눌러 주세요.</small> : <small>{String(error.message ?? error)}</small>}
        <div className="actions center">
          {!chunk && (
            <button type="button" className="btn" onClick={retry}>
              다시 시도
            </button>
          )}
          <button type="button" className="btn" onClick={() => refreshPage()}>
            새로고침
          </button>
        </div>
      </div>
    );
  }
}
