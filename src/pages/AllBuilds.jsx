import { TrackView } from '../lib/analytics';
import { Link, useSearchParams } from 'react-router-dom';
import { getAllPublicBuilds } from '../api/allBuilds';
import { getChampionMap } from '../api/ddragon';
import { isBlocked, useAuth } from '../lib/auth';
import { useAsync } from '../lib/useAsync';
import { ErrorBox, Loading } from '../components/Status';
import BuildRow from '../components/BuildRow';
import Pagination, { usePaging } from '../components/Pagination';
import { LayersIcon } from '../components/Icons';
import { compareRecentBuilds } from '../lib/wikiBuild';

/** 정렬 칩 (6-97): 추천순(기본 — 장인 빌드 먼저 → 추천 많은 순 → 최신순) / 최신순(?sort=recent). 잘못된 값은 추천순 */
/** 제목 아래 소개 (6-148) */
export const BUILDS_INTRO = '챔피언별 상대법에 회원과 장인이 올린 빌드를 모았습니다. 직접 써 본 빌드가 있으면 공유해 주세요.';

const SORTS = [{ key: 'recommended', label: '추천순' }, { key: 'recent', label: '최신순' }];

/**
 * 전체 빌드 목록 /builds (SPEC 6-81) — 첫 화면 "지금까지 N개의 빌드" 배지를 누르면 온다. 누구나(비로그인·닉네임 없음도) 본다.
 * 정렬: 장인 빌드 먼저 → 추천 많은 순 → 같으면 최신순 (compareAllBuilds). 20개씩 쪽 번호(이전 · 1 2 3 … · 다음, 6-87) — 쪽은 주소(?page=2)에 남겨
 * 상대법에 갔다가 뒤로 와도 그대로. 내가 차단한 사람의 빌드는 숨기고(061) 몇 개 숨겼는지 알려 준다.
 * 6-97: 「추천순」·「최신순」 칩 — 선택은 주소 ?sort=recent에 남고(추천순은 주소에 없음), 칩을 바꾸면 1쪽으로. 장인 빌드 카드에는 장인 닉네임·프로필 사진.
 * 줄 = 왼쪽 강조선 카드(장인 빌드 주황·일반 회색): 챔피언 아이콘 2개 + "내 챔피언 vs 상대" + 빌드 이름(장인 빌드 뱃지) + 선마 + 추천 수, 누르면 그 상대법의 그 빌드로.
 * 제목 아래 안내 문장은 없었다(6-87) → 6-148에서 짧은 소개 한 줄과 [빌드 쓰기]를 더했다. 스크린리더용 이름은 목록의 aria-label.
 */
export default function AllBuilds() {
  const auth = useAuth();
  const { data, error, loading, retry } = useAsync(async () => {
    const [rows, champs] = await Promise.all([getAllPublicBuilds(), getChampionMap().catch(() => ({}))]);
    return { rows, champs };
  }, []);
  const [params, setParams] = useSearchParams();
  const sort = params.get('sort') === 'recent' ? 'recent' : 'recommended';
  const pickSort = (key) => {
    const next = new URLSearchParams(params);
    next.delete('page'); // 칩을 바꾸면 1쪽으로
    if (key === 'recent') next.set('sort', 'recent');
    else next.delete('sort');
    setParams(next, { replace: true });
  };
  const rows = sort === 'recent' && data ? [...data.rows].sort(compareRecentBuilds) : (data?.rows ?? []);
  const visible = rows.filter((b) => !isBlocked(auth, b.author_id));
  const pg = usePaging(visible.length);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={retry} />;

  const hidden = data.rows.length - visible.length;
  const shown = visible.slice(pg.start, pg.end);

  return (
    <article>
      <h1 className="doc-title page-title"><LayersIcon size={26} className="title-icon" /> 전체 빌드</h1>
      {/* 6-148: 짧은 소개 + [빌드 쓰기] (상대법을 고르는 화면으로 — 이미 있는 상대법이면 그곳에 새 빌드를 더하도록 안내한다) */}
      <div className="builds-intro">
        <p className="lead">{BUILDS_INTRO}</p>
        <Link to="/matchup/new" className="btn btn-primary btn-small" data-write data-ga-click="cta_click" data-ga-cta="builds_write">빌드 쓰기</Link>
      </div>
      <div className="sort-chips" role="group" aria-label="정렬">
        {SORTS.map((o) => (
          <button
            key={o.key} type="button" className={sort === o.key ? 'btn btn-small on' : 'btn btn-small'}
            aria-pressed={sort === o.key} onClick={() => pickSort(o.key)} data-ga-click="filter_change" data-ga-filter={o.key}
          >{o.label}</button>
        ))}
      </div>
      {hidden > 0 && <p className="hint" role="note">{`차단한 사용자의 빌드 ${hidden}개는 숨겼습니다.`}</p>}

      {visible.length === 0 ? (
        <p className="empty"><TrackView name="empty_result_view" params={{ kind: 'builds' }} />{data.rows.length === 0 ? '아직 공개된 빌드가 없습니다.' : '보여 줄 빌드가 없습니다.'}</p>
      ) : (
        <ul className="build-cards all-builds" ref={pg.listRef} aria-label={`공개된 빌드 ${data.rows.length.toLocaleString('ko-KR')}개`}>
          {shown.map((b) => <BuildRow key={b.id} b={b} champs={data.champs} />)}
        </ul>
      )}

      <Pagination {...pg} />
    </article>
  );
}
