import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { getChampionMapWith } from '../api/ddragon';
import { getVsMatchups } from '../api/vsRegulars';
import { withTopBuild } from '../api/content';
import { useAuth } from '../lib/auth';
import { trackEvent } from '../lib/analytics';
import { matchupPath } from '../lib/vsRegulars';
import { useAsync } from '../lib/useAsync';
import { ErrorBox, Loading } from '../components/Status';
import { PairCancel, PairError, PairRequestButton, canShowRequest, usePairRequest } from '../components/RequestParts';
import { REQ_TEXT, waitingText } from '../lib/requests';

/**
 * 「아직 상대법이 없습니다」 안내: /matchup/missing?target=상대&mine=내 챔피언 (SPEC 6-177). 로그인 전에도 본다.
 * [작성하러 가기] → 새 상대법 등록(조합이 채워진 채). 로그인 전이면 그 화면의 기존 로그인 벽이 돌아올 주소(쿼리 포함)를 챙긴다.
 * 들어와 보니 상대법이 이미 있으면 그 상대법으로 바꿔 보낸다.
 * 6-203: [상대법 작성하기] 옆에 [다른 고수에게 요청하기](이미 누가 요청했으면 [나도 필요해요 · N명이 기다려요]).
 * 요청 뒤에는 상자 문장이 「요청했어요. 빌드가 올라오면 알려 드릴게요. (N명이 기다려요)」 + 작은 [요청 취소].
 * 092 전 DB·숨긴 상대법·숨긴 요청이면 요청 버튼을 그리지 않는다 (예전 화면 그대로).
 */
export default function MatchupMissing() {
  const [params] = useSearchParams();
  const target = params.get('target');
  const mine = params.get('mine');
  if (!target || !mine || target === mine) return <Navigate to="/" replace />;
  return <Missing key={`${target}/${mine}`} target={target} mine={mine} />;
}

function Missing({ target, mine }) {
  const auth = useAuth();
  const { data, error, loading, retry } = useAsync(async () => {
    const [champs, rows] = await Promise.all([getChampionMapWith([target, mine]), getVsMatchups(mine, [target])]);
    return { champs, row: rows[0] ?? null };
  }, []);
  const [sent, setSent] = useState(false);
  const known = !!data?.champs[target] && !!data?.champs[mine];
  useEffect(() => {
    if (sent || !known) return;
    setSent(true);
    trackEvent(data.row ? 'popular_matchup_open' : 'popular_matchup_missing', { my_champion: mine, enemy_champion: target });
  }, [sent, known, data, mine, target]);

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={retry} />;
  if (!known) return <Navigate to="/" replace />;
  if (data.row) {
    if (!sent) return <Loading />; // 측정을 보낸 뒤 이동
    return <Navigate to={matchupPath(target, mine, withTopBuild(data.row, auth.blocked).topBuildId)} replace />;
  }

  return <MissingView target={target} mine={mine} t={data.champs[target]} m={data.champs[mine]} />;
}

function MissingView({ target, mine, t, m }) {
  const pair = usePairRequest(target, mine);
  const joined = canShowRequest(pair.info) && pair.info.request?.joined;
  return (
    <article>
      <nav className="crumbs"><Link to="/">홈</Link> › <Link to={`/champion/${target}`}>{t.name}</Link> › {m.name}</nav>
      <h1 className="doc-title">{m.name} vs {t.name}</h1>
      <div className="notice" role="status">
        {joined ? (
          <p className="req-done-text">{REQ_TEXT.done} ({waitingText(pair.info.request.waiting)})</p>
        ) : (
          <p>아직 상대법이 없습니다. 상대법 작성하기를 누르면 두 챔피언이 채워진 작성 화면으로 이동합니다.</p>
        )}
        <div className="row-actions req-actions">
          <Link to={`/matchup/new?target=${target}&mine=${mine}`} className="btn btn-primary" onClick={() => trackEvent('popular_write_click', { my_champion: mine, enemy_champion: target })}>
            {REQ_TEXT.write}
          </Link>
          <PairRequestButton pair={pair} />
        </div>
        {joined && <div className="req-cancel-row"><PairCancel pair={pair} /></div>}
        <PairError pair={pair} />
      </div>
    </article>
  );
}
