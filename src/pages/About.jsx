import { Link } from 'react-router-dom';
import LegalFill from '../components/LegalFill';
import { LEGAL, SITE_NAME, SITE_TAGLINE } from '../lib/legal';
import { INFO_PAGES } from '../lib/infoPages';
import { seoProps } from '../lib/seoText';
import { BOARD_NAME } from '../lib/siteNames';

/**
 * 서비스 소개 (/about, SPEC 6-207) — 사이트가 직접 쓴 글. 로그인 없이 열리고, 원본 HTML에도 같은 글이 들어간다(빌드 때 미리 그림).
 * 기능 설명은 지금 있는 기능만 적는다. 운영자 정보는 개인정보처리방침 제12조에 공개된 범위(사이트 운영자 · 문의하기 · 운영자 이메일)만.
 */
export default function About() {
  const page = INFO_PAGES.about;
  return (
    <article className="legal info-page">
      <h1 className="doc-title" {...seoProps(page)}>{page.heading}</h1>
      <p className="lead">
        {SITE_NAME}는 리그 오브 레전드(롤) 탑 라인의 상대법을 모은 무료 위키입니다. 탑에서 자주 만나는 챔피언을 상대로 어떤 챔피언을 고르고,
        어떤 룬과 아이템으로 시작해, 레벨마다 어떻게 딜교환을 하면 되는지를 매치업마다 정리합니다.
        사이트 부제 &ldquo;{SITE_TAGLINE}&rdquo;처럼, 라인전에서 바로 쓸 수 있는 정보를 모으는 데 집중합니다.
      </p>

      <section>
        <h2>무엇을 볼 수 있습니까</h2>
        <ul>
          <li><strong>챔피언별 상대법 모음:</strong> 홈에서 라인에서 만난 상대 챔피언을 고르면, 그 챔피언을 상대하기 좋은 챔피언 목록이 나옵니다. 목록의 순서는 운영자가 정합니다.</li>
          <li><strong>매치업별 빌드:</strong> 한 매치업에 여러 빌드가 있을 수 있습니다. 빌드마다 룬, 소환사 주문, 시작 아이템, 핵심 템트리, 먼저 마스터할 스킬(선마)과 스킬 순서, 한 줄 결론, 레벨별 딜교법, 특이사항이 들어 있습니다.</li>
          <li><strong>전체 빌드 목록:</strong> 공개된 빌드를 한곳에 모아 추천순(장인 빌드 먼저, 그다음 신뢰도순)이나 최신순으로 볼 수 있습니다.</li>
          <li><strong>장인:</strong> 운영자가 확인한 크리에이터, 그랜드마스터 이상 이용자, 프로게이머의 목록과 그들이 쓴 빌드를 볼 수 있습니다.</li>
          <li><strong>{BOARD_NAME}:</strong> 탑 라인 이야기와 질문을 나누는 게시판입니다. 운영자 공지도 이곳에 올라옵니다.</li>
        </ul>
      </section>

      <section>
        <h2>어떻게 씁니까</h2>
        <ol>
          <li>홈의 &ldquo;챔피언별 롤 상대법 모음&rdquo;에서 라인에서 만난 상대 챔피언을 고릅니다.</li>
          <li>그 챔피언의 상대법 목록에서 내가 플레이할 챔피언을 고릅니다. 목록마다 한 줄 요약이 붙어 있어 고르기 전에 핵심을 볼 수 있습니다.</li>
          <li>매치업 화면에서 빌드를 골라 룬·아이템·스킬과 레벨별 딜교법을 읽습니다. 빌드가 여러 개면 위쪽 탭으로 바꿔 볼 수 있습니다.</li>
          <li>로그인하면 마음에 드는 빌드를 저장하고, 빌드를 평가하고, 직접 빌드를 쓰거나 고칠 수 있습니다. 찾는 매치업에 빌드가 없으면 다른 고수에게 요청할 수도 있습니다.</li>
        </ol>
        <p>자세한 방법은 <Link to="/guide">이용 가이드</Link>에 순서대로 정리했습니다.</p>
      </section>

      <section>
        <h2>빌드는 누가 쓰고 어떻게 평가됩니까</h2>
        <ul>
          <li>상대법과 빌드는 이용자들이 직접 씁니다. 등록하면 운영자 승인 없이 바로 공개됩니다.</li>
          <li>위키처럼, 공개된 빌드는 다른 이용자도 고칠 수 있습니다. 누가 고쳤는지는 빌드의 [수정 기록]에서 볼 수 있고, 잘못된 수정은 운영자가 되돌릴 수 있습니다.</li>
          <li>빌드마다 0점부터 100점까지의 <strong>신뢰도</strong>가 있습니다. 신뢰도는 구글·카카오·Apple로 로그인한 이용자들이 매긴 점수의 평균이며, 자기 빌드는 평가할 수 없습니다. 누가 몇 점을 매겼는지는 공개하지 않습니다.</li>
          <li>운영자가 확인한 장인이 처음 만든 빌드에는 &ldquo;장인 빌드&rdquo; 표시가 붙습니다.</li>
          <li>내용이 틀렸거나 훼손된 빌드는 ⋮ 메뉴의 &ldquo;오류 신고&rdquo;로 알릴 수 있고, 운영진(운영자와 운영자가 지정한 감독관)이 확인해 고치거나 숨깁니다. 장난·조작으로 보이는 평가는 점수 계산에서 뺄 수 있습니다.</li>
        </ul>
      </section>

      <section>
        <h2>누가 운영합니까</h2>
        <ul>
          <li>운영: 사이트 운영자 (개인정보 보호책임자도 사이트 운영자입니다)</li>
          <li>연락처: 운영자 이메일 <LegalFill value={LEGAL.contactEmail} label="운영자 이메일" email />, 또는 로그인한 뒤 ☰ 메뉴의 [문의하기]</li>
        </ul>
        <p>
          {SITE_NAME}는 무료로 운영합니다. 이 사이트는 Riot Games가 보증하거나 후원하지 않으며, 게임 이름과 그림 등은 Riot Games의 자산입니다(맨 아래 고지 참고).
          문의 방법은 <Link to="/contact">문의 안내</Link>, 개인정보를 다루는 방법은 <Link to="/privacy">개인정보처리방침</Link>, 이용 조건은 <Link to="/terms">이용약관</Link>에 있습니다.
        </p>
      </section>
    </article>
  );
}
