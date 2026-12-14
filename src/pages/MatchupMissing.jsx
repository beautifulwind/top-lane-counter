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

/**
 * 「아직 상대법이 없습니다」 안내: /matchup/missing?target=상대&mine=내 챔피언 (SPEC 6-177). 로그인 전에도 본다.
 * [작성하러 가기] → 새 상대법 등록(조합이 채워진 채). 로그인 전이면 그 화면의 기존 로그인 벽이 돌아올 주소(쿼리 포함)를 챙긴다.
 * 들어와 보니 상대법이 이미 있으면 그 상대법으로 바꿔 보낸다.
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

  const t = data.champs[target];
  const m = data.champs[mine];
  return (
    <article>
      <nav className="crumbs"><Link to="/">홈</Link> › <Link to={`/champion/${target}`}>{t.name}</Link> › {m.name}</nav>
      <h1 className="doc-title">{m.name} vs {t.name}</h1>
      <div className="notice" role="status">
        <p>아직 상대법이 없습니다. 작성하러 가기를 누르면 두 챔피언이 채워진 작성 화면으로 이동합니다.</p>
        <div className="row-actions">
          <Link to={`/matchup/new?target=${target}&mine=${mine}`} className="btn btn-primary" onClick={() => trackEvent('popular_write_click', { my_champion: mine, enemy_champion: target })}>
            작성하러 가기
          </Link>
        </div>
      </div>
    </article>
  );
}
