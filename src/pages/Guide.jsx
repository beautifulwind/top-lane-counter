import { Link } from 'react-router-dom';
import { INFO_PAGES } from '../lib/infoPages';
import { seoProps } from '../lib/seoText';
import { TRUST_CRITERIA, TRUST_MARKS } from '../lib/trust';
import { ITEM_LIMITS } from '../lib/buildContent';
import { REQUIRED_LEVELS } from '../lib/docContent';
import { DIFFICULTY_MAX, DIFFICULTY_MIN } from '../lib/difficulty';
import { BOOKMARK_LIMIT } from '../api/bookmarks';
import { GUIDES, guideIntro, guidePath } from '../data/guides';

/**
 * 이용 가이드 (/guide, SPEC 6-207) — 사이트가 직접 쓴 글. 숫자(필수 레벨·아이템 개수·별점·눈금 이름·평가 기준)는 화면이 쓰는 값을 그대로 읽는다.
 * 원본 HTML에도 같은 글이 들어간다(빌드 때 미리 그림). 지금 있는 기능만 적는다.
 */
export default function Guide() {
  const page = INFO_PAGES.guide;
  const levels = REQUIRED_LEVELS.join('·');
  return (
    <article className="legal info-page">
      <h1 className="doc-title" {...seoProps(page)}>{page.heading}</h1>
      <p className="lead">
        탑신병자를 처음 쓰는 분을 위해 상대법을 찾는 방법부터 빌드를 읽고, 평가하고, 직접 쓰는 방법까지 순서대로 정리했습니다.
        상대법을 찾고 읽는 것은 로그인 없이 할 수 있습니다.
      </p>

      <section>
        <h2>1. 상대법 찾기</h2>
        <ol>
          <li>홈의 &ldquo;챔피언별 롤 상대법 모음&rdquo;에서 라인에서 만난 <strong>상대 챔피언</strong>을 누릅니다.</li>
          <li>그 챔피언의 상대법 목록이 나옵니다. 줄마다 내가 플레이할 챔피언과 한 줄 요약이 있습니다. 장인이 쓴 빌드가 있는 줄에는 &ldquo;장인 빌드&rdquo; 표시가 붙습니다.</li>
          <li>플레이할 챔피언을 누르면 그 매치업의 빌드 화면으로 갑니다.</li>
        </ol>
        <p>홈의 &ldquo;많이 찾는 상대법&rdquo;과 <Link to="/builds">전체 빌드</Link> 목록에서도 바로 들어갈 수 있습니다.</p>
      </section>

      <section>
        <h2>2. 빌드 읽는 법</h2>
        <p>매치업 화면 맨 위에는 내가 플레이할 챔피언과 상대 챔피언이 나란히 보입니다. 빌드가 여러 개면 탭으로 바꿔 볼 수 있습니다. 빌드 하나에는 다음 내용이 들어 있습니다.</p>
        <ul>
          <li><strong>한 줄 결론:</strong> 이 매치업에서 가장 중요한 한 가지입니다.</li>
          <li><strong>룬:</strong> 주 경로와 핵심 룬, 보조 경로, 능력치 파편입니다.</li>
          <li><strong>소환사 주문:</strong> 두 가지를 고릅니다(강타는 고를 수 없습니다).</li>
          <li><strong>시작 아이템:</strong> {ITEM_LIMITS.starting[0]}~{ITEM_LIMITS.starting[1]}개, 합계 500골드까지입니다.</li>
          <li><strong>핵심 템트리:</strong> 이 상대에게 맞춘 아이템 순서로 {ITEM_LIMITS.core[0]}~{ITEM_LIMITS.core[1]}개입니다.</li>
          <li><strong>스킬:</strong> 먼저 마스터할 스킬(선마)과, 적었다면 레벨별 스킬 순서입니다.</li>
          <li><strong>레벨별 딜교법:</strong> {levels}레벨은 꼭 적게 되어 있고, 그 밖의 레벨은 작성자가 더할 수 있습니다. 언제 싸우고 언제 빠질지가 여기에 있습니다.</li>
          <li><strong>특이사항:</strong> 라인전에서 조심할 점입니다.</li>
          <li><strong>난이도:</strong> 작성자가 고른 별점({DIFFICULTY_MIN}~{DIFFICULTY_MAX}점)으로, 이 빌드를 플레이하기 어려운 정도입니다. 적지 않은 빌드도 있습니다.</li>
        </ul>
      </section>

      <section>
        <h2>3. 신뢰도 막대의 뜻</h2>
        <p>
          빌드마다 0점부터 100점까지의 신뢰도 막대가 있습니다. 점수는 구글·카카오·Apple로 로그인한 이용자들이 매긴 점수의 <strong>평균</strong>입니다.
          아직 아무도 평가하지 않은 빌드는 점수 대신 &ldquo;-&rdquo;가 보입니다. 막대의 눈금 이름은 다음과 같습니다.
        </p>
        <ul>
          {TRUST_MARKS.map((m) => <li key={m.at}><strong>{m.at}점:</strong> {m.label}</li>)}
        </ul>
        <p>평가할 때 참고하는 기준입니다. 기준은 참고용이며, 점수는 이용자 평가의 평균입니다.</p>
        <ul>
          {TRUST_CRITERIA.map(([name, text]) => <li key={name}><strong>{name}:</strong> {text}</li>)}
        </ul>
        <p>전체 빌드 목록의 추천순과 매치업 화면의 빌드 순서는 이 신뢰도를 기준으로 정해집니다(전체 빌드 추천순은 장인 빌드를 먼저 보여 줍니다).</p>
      </section>

      <section>
        <h2>4. 빌드 평가하기</h2>
        <ul>
          <li>빌드 화면의 신뢰도 막대 아래에서 0~100점으로 평가합니다. 구글·카카오·Apple 회원이고 닉네임을 정했다면 평가할 수 있습니다. 비회원은 평가할 수 없습니다.</li>
          <li>한 빌드에 점수는 하나입니다. 다시 매기면 점수가 고쳐집니다. 내 빌드는 평가할 수 없습니다.</li>
          <li>누가 몇 점을 매겼는지는 다른 이용자와 빌드 작성자에게 공개하지 않습니다. 내 평가는 나만 봅니다.</li>
        </ul>
      </section>

      <section>
        <h2>5. 빌드 쓰기와 고치기</h2>
        <ol>
          <li>로그인합니다. 구글·카카오로 로그인할 수 있고(iOS 앱에서는 Apple도), [비회원으로 시작하기]로 바로 쓸 수도 있습니다. 처음에는 닉네임을 정합니다.</li>
          <li>매치업 화면에서 [+ 새 빌드]를 누르거나, 아직 없는 매치업이면 새 상대법으로 등록합니다.</li>
          <li>룬·주문·아이템·선마를 고르고, 한 줄 결론과 {levels}레벨 딜교법을 적습니다. 등록하면 바로 모두에게 공개됩니다.</li>
        </ol>
        <p>
          공개된 빌드는 위키처럼 고칠 수 있습니다(다른 이용자의 빌드는 구글·카카오·Apple 회원만). 고친 사람은 [수정 기록]에 남습니다.
          새 상대법·빌드 등록과 빌드 수정은 너무 잦지 않도록 일정한 간격을 두고 할 수 있습니다.
        </p>
      </section>

      <section>
        <h2>6. 빌드가 없을 때: 상대법 요청</h2>
        <ul>
          <li>빌드가 없는 매치업에서는 [다른 고수에게 요청하기]를 누를 수 있습니다. 이미 다른 분이 요청했다면 [나도 필요해요]로 함께 기다릴 수 있습니다.</li>
          <li>같은 매치업의 요청은 하나로 합쳐지고, 기다리는 사람 수만 보입니다. 누가 요청했는지는 공개하지 않습니다.</li>
          <li>빌드가 올라오면 요청한 분께 알림으로 알려 드립니다. 요청은 빌드가 올라오기 전까지 취소할 수 있습니다.</li>
          <li>요청은 구글·카카오·Apple 회원이 닉네임을 정한 뒤에 할 수 있습니다.</li>
        </ul>
      </section>

      <section>
        <h2>7. 저장·알림·신고</h2>
        <ul>
          <li><strong>저장:</strong> 마음에 드는 빌드는 [저장]해 두고 [내 목록 보기]에서 모아 볼 수 있습니다({BOOKMARK_LIMIT}개까지).</li>
          <li><strong>알림:</strong> 빌드가 고쳐지거나 댓글이 달리거나, 팔로우한 장인이 새 빌드를 올리면 알림으로 알려 드립니다. 휴대폰 알림은 [계정 설정]에서 종류별로 끌 수 있습니다.</li>
          <li><strong>오류 신고:</strong> 빌드나 상대법 내용이 틀렸다면 ⋮ 메뉴의 &ldquo;오류 신고&rdquo;로 알려 주세요(구글·카카오·Apple 회원). 운영진이 확인해 결과를 [알림]으로 알려 드립니다.</li>
          <li><strong>문의:</strong> 그 밖의 문의는 <Link to="/contact">문의 안내</Link>를 봐 주세요.</li>
        </ul>
      </section>

      <section>
        <h2>가이드 글</h2>
        <p>탑 라인 라인전을 잘 풀기 위한 기본기를 글로 정리했습니다.</p>
        <ul>
          {GUIDES.map((g) => (
            <li key={g.slug}><Link to={guidePath(g.slug)}>{g.title}</Link> — {guideIntro(g)}</li>
          ))}
        </ul>
      </section>
    </article>
  );
}
