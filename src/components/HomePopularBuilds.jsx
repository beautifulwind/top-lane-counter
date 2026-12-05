import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getPopularBuilds } from '../api/homePopular';
import { getChampionMap } from '../api/ddragon';
import { isBlocked, useAuth } from '../lib/auth';
import { trackEvent } from '../lib/analytics';
import { HOME_POPULAR_COUNT } from '../lib/homeLayout';
import { isInfluencerBuild } from '../lib/wikiBuild';
import BuildTitle from './BuildTitle';
import { ArrowRightIcon, ChevronIcon, TrendingUpIcon } from './Icons';

/** 챔피언 아이콘 — InfluencerBuildCard의 ChampIcon과 같은 모양. 그 모듈을 가져오면 장인 카드 부품(외부 링크·닉네임·칭호)이 첫 로딩에 딸려 와서 따로 둔다 */
function ChampIcon({ champ }) {
  if (!champ?.icon) return <span className="ico missing inf-champ" />;
  return <img className="ico inf-champ" src={champ.icon} alt="" width={36} height={36} loading="lazy" />;
}

export const POPULAR_TITLE = '현재 가장 인기 있는 빌드';
const fmt = (n) => n.toLocaleString('ko-KR');

/**
 * 홈 「현재 가장 인기 있는 빌드」 (SPEC 6-157): 공개 빌드 중 추천 많은 순 HOME_POPULAR_COUNT개(내가 차단한 사람 빌드 제외, 061).
 * 카드 = 챔피언 아이콘 2개 + "내 챔피언 vs 상대" + (장인 빌드면 장인 배지·이름) + 한 줄 결론(builds.summary, 있으면). 추천 수는 보이지 않는다.
 * 카드 모양은 /builds의 왼쪽 강조선 카드(.build-card)와 같다 → GA 자동 측정(matchup_open·build_open card_kind)도 그대로 잡힌다.
 * 카드 클릭의 cta_click은 data-ga-click이 아니라 onClick으로 보낸다(data-ga-click을 붙이면 자동 측정이 빠진다 — analytics onDocClick).
 * 제목 오른쪽 「전체 보기 >」, 목록 끝 「빌드 N개 모두 보기 →」(N = 홈 알약과 같은 공개 빌드 수, 모르면 숫자 없이)는 /builds로.
 * 첫 화면을 막지 않는다: 받는 동안은 같은 높이 빈 자리만, 실패하거나 보여 줄 빌드가 없으면 섹션 전체를 조용히 숨긴다.
 */
export default function HomePopularBuilds({ total = 0 }) {
  const auth = useAuth();
  const [state, setState] = useState({ status: 'loading', items: [], champs: {} });
  useEffect(() => {
    let alive = true;
    Promise.all([getPopularBuilds(), getChampionMap().catch(() => ({}))]).then(
      ([items, champs]) => alive && setState({ status: 'ok', items, champs }),
      () => alive && setState({ status: 'hidden', items: [], champs: {} }),
    );
    return () => { alive = false; };
  }, []);

  if (state.status === 'hidden') return null;
  if (state.status === 'loading') {
    return (
      <section className="section home-pop" aria-hidden="true">
        <div className="section-head"><span className="home-pop-hold-head" /></div>
        <div className="home-pop-hold" />
      </section>
    );
  }
  const items = state.items.filter((b) => !isBlocked(auth, b.author_id)).slice(0, HOME_POPULAR_COUNT);
  if (items.length === 0) return null;
  const name = (id) => state.champs[id]?.name ?? id;

  return (
    <section className="section home-pop" aria-labelledby="home-pop-title">
      <div className="section-head home-pop-head">
        <h2 className="section-title" id="home-pop-title"><TrendingUpIcon size={22} className="title-icon" /> {POPULAR_TITLE}</h2>
        <Link to="/builds" className="home-pop-all" data-ga-click="cta_click" data-ga-cta="home_popular_all">
          전체 보기<ChevronIcon size={16} />
        </Link>
      </div>
      <ul className="build-cards home-pop-list" aria-labelledby="home-pop-title">
        {items.map((b) => (
          <li key={b.id} className={isInfluencerBuild(b) ? 'build-card is-influencer' : 'build-card'}>
            <Link
              className="build-card-link inf-build-card home-pop-card"
              to={`/champion/${b.target}/counter/${b.mine}?build=${b.id}`}
              onClick={() => trackEvent('cta_click', { cta: 'home_popular_card' })}
            >
              <span className="inf-build-champs" aria-hidden="true">
                <ChampIcon champ={state.champs[b.mine]} />
                <span className="vs">vs</span>
                <ChampIcon champ={state.champs[b.target]} />
              </span>
              <span className="inf-build-text">
                <strong className="inf-build-matchup">{`${name(b.mine)} vs ${name(b.target)}`}</strong>
                {isInfluencerBuild(b) && <span className="inf-build-name"><BuildTitle build={b} /></span>}
                {b.summary && <span className="home-pop-summary">{b.summary}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/builds" className="home-pop-more" data-ga-click="cta_click" data-ga-cta="home_popular_more">
        {total > 0 ? `빌드 ${fmt(total)}개 모두 보기` : '빌드 모두 보기'}<ArrowRightIcon size={18} />
      </Link>
    </section>
  );
}
