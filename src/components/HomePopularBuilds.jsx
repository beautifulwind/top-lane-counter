import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getPopularBuilds } from '../api/homePopular';
import { getChampionMapWith } from '../api/ddragon';
import { isBlocked, useAuth } from '../lib/auth';
import { trackEvent } from '../lib/analytics';
import { HOME_POPULAR_COUNT } from '../lib/homeLayout';
import { isInfluencerBuild } from '../lib/wikiBuild';
import { InfluencerBuildTag } from './BuildTitle';
import { ChevronIcon, TrendingUpIcon } from './Icons';

/** 챔피언 아이콘 — 원형 40px (6-158 시안 A). InfluencerBuildCard 모듈을 가져오면 장인 카드 부품(외부 링크·닉네임·칭호)이 첫 로딩에 딸려 와서 따로 둔다 */
function ChampIcon({ champ }) {
  if (!champ?.icon) return <span className="ico missing home-pop-ico" />;
  return <img className="ico home-pop-ico" src={champ.icon} alt="" width={40} height={40} loading="lazy" />;
}

export const POPULAR_TITLE = '라인전 100프로 보장 빌드 top3';

/**
 * 홈 「라인전 100프로 보장 빌드 top3」 (SPEC 6-157, 제목 6-160, 카드 모양 6-158 시안 A): 공개 빌드 중 추천 많은 순 HOME_POPULAR_COUNT개(내가 차단한 사람 빌드 제외, 061).
 * 카드 = 겹친 원형 챔피언 아이콘 2개 + 「내 챔피언 vs 상대」(흰 글자) + 장인 빌드면 같은 줄 오른쪽 기존 빨간 「장인 빌드」 배지(BuildTitle의 InfluencerBuildTag, 6-160) + 한 줄 결론(builds.summary, 있으면) + 오른쪽 ›.
 * 왼쪽 색 띠 없음, 장인 빌드 이름은 넣지 않는다, 추천 수는 보이지 않는다. 카드 전체가 링크 하나(44px 이상).
 * li에는 .build-card(.is-influencer)를 그대로 둔다 → GA 자동 측정(matchup_open·build_open card_kind)이 그대로 잡힌다(모양은 .home-pop-list에서 덮어씀).
 * 카드 클릭의 cta_click은 data-ga-click이 아니라 onClick으로 보낸다(data-ga-click을 붙이면 자동 측정이 빠진다 — analytics onDocClick).
 * 6-158: /builds로 가는 「전체 보기 ›」·「빌드 N개 모두 보기 →」는 없앴다(제목 줄 링크·알약과 같은 곳이라 중복).
 * 첫 화면을 막지 않는다: 받는 동안은 같은 높이 빈 자리만, 실패하거나 보여 줄 빌드가 없으면 섹션 전체를 조용히 숨긴다.
 */
export default function HomePopularBuilds() {
  const auth = useAuth();
  const [state, setState] = useState({ status: 'loading', items: [], champs: {} });
  useEffect(() => {
    let alive = true;
    // 6-168: 챔피언 지도는 요약본으로 바로 — 빌드의 챔피언이 요약본에 없을 때(새 챔피언)만 Data Dragon 확인을 기다린다
    getPopularBuilds().then(async (items) => {
      const champs = await getChampionMapWith(items.flatMap((b) => [b.target, b.mine])).catch(() => ({}));
      return [items, champs];
    }).then(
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
      </div>
      <ul className="build-cards home-pop-list" aria-labelledby="home-pop-title">
        {items.map((b, i) => (
          <li key={b.id} className={isInfluencerBuild(b) ? 'build-card is-influencer' : 'build-card'}>
            <Link
              className="home-pop-card"
              to={`/champion/${b.target}/counter/${b.mine}?build=${b.id}`}
              onClick={() => trackEvent('cta_click', { // 6-169: 순위·쌍(화면의 「내 챔피언 vs 상대」 한글 이름)·가는 경로(쿼리 없이)
                cta: 'home_popular_card', card_rank: i + 1, matchup_pair: `${name(b.mine)}_${name(b.target)}`, destination: `/champion/${b.target}/counter/${b.mine}`,
              })}
            >
              <span className="home-pop-champs" aria-hidden="true">
                <ChampIcon champ={state.champs[b.mine]} />
                <ChampIcon champ={state.champs[b.target]} />
              </span>
              <span className="home-pop-text">
                <span className="home-pop-top">
                  <strong className="home-pop-matchup">{`${name(b.mine)} vs ${name(b.target)}`}</strong>
                  {isInfluencerBuild(b) && <InfluencerBuildTag />}
                </span>
                {b.summary && <span className="home-pop-summary">{b.summary}</span>}
              </span>
              <ChevronIcon size={18} className="home-pop-go" /* Icons의 Line이 aria-hidden */ />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
