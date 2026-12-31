import { Link } from 'react-router-dom';
import LegalFill from '../components/LegalFill';
import { LEGAL, SITE_NAME } from '../lib/legal';
import { INFO_PAGES } from '../lib/infoPages';
import { seoProps } from '../lib/seoText';
import { INQUIRY_CATEGORIES, INQUIRY_DAILY_MAX, INQUIRY_MAX, INQUIRY_MIN } from '../api/inquiries';

/**
 * 문의 안내 (/contact, SPEC 6-207) — 로그인 없이 보인다. 원본 HTML에도 같은 글이 들어간다(빌드 때 미리 그림).
 * 연락처는 개인정보처리방침 제12조에 이미 공개된 것(사이트 [문의하기] · 운영자 이메일)만 쓴다. 새 개인정보를 넣지 않는다.
 */
export default function Contact() {
  const page = INFO_PAGES.contact;
  const mail = <LegalFill value={LEGAL.contactEmail} label="운영자 이메일" email />;
  return (
    <article className="legal info-page">
      <h1 className="doc-title" {...seoProps(page)}>{page.heading}</h1>
      <p className="lead">
        {SITE_NAME} 운영자에게 연락하는 방법은 두 가지입니다. 로그인하지 않았거나 로그인이 안 될 때는 이메일로,
        로그인했다면 사이트의 [문의하기]로 보내 주세요. [문의하기]로 보내면 답변을 사이트 알림으로 받을 수 있습니다.
      </p>

      <section>
        <h2>이메일로 문의하기 (로그인 없이)</h2>
        <p>운영자 이메일: {mail}</p>
        <p>빠르게 확인할 수 있도록 다음 내용을 함께 적어 주세요.</p>
        <ul>
          <li>문제가 생긴 화면의 주소(예: 상대법 화면 주소)와 무엇이 잘못됐는지</li>
          <li>계정 문제라면 어떤 방법(구글·카카오·Apple·비회원)으로 로그인하는지와 사이트 닉네임</li>
          <li>앱에서 생긴 문제라면 iOS·Android 중 어느 쪽인지</li>
        </ul>
        <p>비밀번호, 주민등록번호, 전화번호 같은 정보는 적지 말아 주세요. 보내 주신 내용은 문의에 답하는 데에만 쓰며, 다루는 방법은 <Link to="/privacy">개인정보처리방침</Link>에 있습니다.</p>
      </section>

      <section>
        <h2>로그인한 뒤 [문의하기]로 보내기</h2>
        <ol>
          <li>로그인한 뒤 화면 위쪽 ☰ 메뉴에서 [문의하기]를 누릅니다. 비회원으로 시작한 분도 쓸 수 있습니다.</li>
          <li>분류({Object.values(INQUIRY_CATEGORIES).join(', ')})를 고르고 내용을 {INQUIRY_MIN}~{INQUIRY_MAX}자로 적어 보냅니다.</li>
          <li>운영진이 답변하면 [알림]으로 알려 드리고, [문의하기] 화면에서 답변을 볼 수 있습니다.</li>
        </ol>
        <p>
          문의 내용과 답변은 보낸 분과 운영진(운영자와 운영자가 지정한 감독관)만 봅니다. &ldquo;계정·탈퇴&rdquo;와 &ldquo;이의 제기&rdquo; 분류는 운영자만 봅니다.
          문의는 하루 {INQUIRY_DAILY_MAX}건까지 보낼 수 있습니다.
        </p>
        <p>
          활동 제한이나 경고를 받았는데 납득하기 어렵다면 &ldquo;이의 제기&rdquo; 분류로 사정을 적어 주세요. 운영자가 다시 확인해 결과를 답변으로 알려 드립니다.
          새 기능이나 고쳤으면 하는 점은 &ldquo;건의&rdquo;로 보내 주시면 사이트를 고칠 때 참고합니다.
        </p>
      </section>

      <section>
        <h2>문의 전에 직접 할 수 있는 것</h2>
        <ul>
          <li><strong>빌드·상대법 내용이 틀렸을 때:</strong> 빌드 화면의 ⋮ 메뉴에서 &ldquo;오류 신고&rdquo;를 보내거나, 공개된 빌드라면 직접 고칠 수 있습니다.</li>
          <li><strong>커뮤니티 글·댓글이 문제일 때:</strong> 그 글이나 댓글의 신고 버튼으로 알려 주세요. 신고한 분이 누구인지는 글쓴이에게 알리지 않습니다.</li>
          <li><strong>장인 인증을 받고 싶을 때:</strong> 로그인한 뒤 마이페이지에서 장인 인증을 신청할 수 있습니다.</li>
          <li><strong>탈퇴하고 싶을 때:</strong> [마이페이지] → [계정 설정]에서 직접 탈퇴할 수 있습니다.</li>
          <li><strong>개인정보·이용 조건이 궁금할 때:</strong> <Link to="/privacy">개인정보처리방침</Link>과 <Link to="/terms">이용약관</Link>을 확인해 주세요.</li>
          <li><strong>사용 방법이 궁금할 때:</strong> <Link to="/guide">이용 가이드</Link>에 상대법 찾기부터 빌드 쓰기까지 정리했습니다.</li>
        </ul>
      </section>

      <section>
        <h2>운영자</h2>
        <p>
          {SITE_NAME}는 사이트 운영자가 운영하며, 개인정보 보호책임자도 사이트 운영자입니다. 연락처는 위의 이메일과 [문의하기]입니다.
          서비스 소개는 <Link to="/about">탑신병자 소개</Link>에 있습니다.
        </p>
      </section>
    </article>
  );
}
