import { Link } from 'react-router-dom';
import { useRestriction } from '../lib/restriction';
import { LockIcon } from './Icons';

/** 조건 숫자 기본값 — 실제 값은 DB xp_rules (member_page_min_builds · title_builder) */
export const MEMBER_PAGE_MIN_BUILDS = 5;
export const BUILDER_TITLE_BUILDS = 10;

/** 공개 빌드 = 빌드도 상대법도 공개 중 (DB member_page·빌드 설계자와 같은 기준, SPEC 6-108) */
export const publicBuildCount = (builds) => builds.filter((b) => b.status === 'approved' && b.counter?.status === 'approved').length;

/**
 * 마이페이지 진행 안내 (SPEC 6-111): 개인 페이지 공개(5개)와 칭호 「빌드 설계자」(10개)까지의 공개 빌드 수.
 * 수는 마이페이지가 이미 읽은 내 빌드 목록에서 센다(새 요청·새 DB 함수 없음).
 * - 개인 페이지 줄: 장인(장인 페이지가 따로 있음)·비회원·닉네임 없음에게는 없다. 활동 제한 중이면 페이지가 닫혀 있어 링크 대신 안내.
 * - 빌드 설계자 줄: 도감에 그 칭호가 있을 때만. 이미 받았으면(한 번 얻으면 유지) 빌드가 줄어도 「달성했습니다」.
 * 운영자 계정에는 부모가 그리지 않는다.
 * 6-133: 개인 페이지가 아직 열리지 않았으면(공개 빌드 < 기준) 개인 페이지 줄 대신 「잠금 카드」(자물쇠·문구·지금 n/기준·진행 막대·[빌드 쓰러 가기]·세는 기준 안내).
 *        기준 숫자는 xp_rules member_page_min_builds(마이페이지가 이미 읽는 rules, 못 읽으면 5). 열린 뒤(기준 이상)는 예전 그대로 「달성했습니다」 + [내 개인 페이지 보기].
 *        활동 제한·닉네임 없음 등은 빌드 수와 별개라 잠금 카드에서 이유를 따로 말하지 않는다(5개 안내는 어떤 경우에도 사실이다).
 */
export default function MyProgress({ auth, builds, book, rules = {} }) {
  const { restriction } = useRestriction(auth.user.id);
  const { profile } = auth;
  const count = publicBuildCount(builds);
  const pageMin = rules.member_page_min_builds ?? MEMBER_PAGE_MIN_BUILDS;
  const builderMin = rules.title_builder ?? BUILDER_TITLE_BUILDS;
  const builder = book.items.find((t) => t.key === 'builder');
  const showPage = !profile.influencer && !profile.is_guest && !!profile.nickname;
  if (!showPage && !builder) return null;

  const pageDone = count >= pageMin;
  const locked = showPage && !pageDone;
  const builderDone = !!builder?.owned || count >= builderMin;
  const line = (done, min, todo) => (done ? `공개 빌드 ${min}/${min} — 달성했습니다` : `공개 빌드 ${count}/${min} — ${todo}`);

  return (
    <>
    {locked && <PageLock count={count} min={pageMin} />}
    {(builder || (showPage && pageDone)) && (
    <section className="me-section me-card my-progress" aria-label="공개 빌드 진행 안내">
      <ul>
        {showPage && pageDone && (
          <li>
            <span>{line(pageDone, pageMin, `${pageMin}개부터 내 개인 페이지가 공개됩니다`)}</span>
            {pageDone && (restriction
              ? <small className="muted">활동 제한 중에는 개인 페이지가 공개되지 않습니다.</small>
              : <Link to={`/u/${auth.user.id}`} className="btn btn-small">내 개인 페이지 보기</Link>)}
          </li>
        )}
        {builder && (
          <li>
            <span>{line(builderDone, builderMin, `${builderMin}개를 채우면 칭호 「${builder.name ?? '빌드 설계자'}」를 받습니다`)}</span>
          </li>
        )}
      </ul>
    </section>
    )}
    </>
  );
}

/** 6-133 개인 페이지 잠금 카드: 승인된(공개) 빌드만 센다 — 승인 대기·숨김·거절된 빌드와 숨긴 상대법의 빌드는 세지 않는다 */
function PageLock({ count, min }) {
  const now = Math.min(count, min);
  return (
    <section className="me-section me-card page-lock" aria-labelledby="page-lock-title">
      <h2 className="page-lock-title" id="page-lock-title">
        <LockIcon size={20} aria-hidden="true" /> 내 개인 페이지는 빌드 {min}개를 작성하면 열립니다
      </h2>
      <p className="page-lock-count">지금 <strong>{count}/{min}</strong></p>
      <div className="page-lock-bar" role="progressbar" aria-label="개인 페이지 열림까지" aria-valuemin={0} aria-valuemax={min} aria-valuenow={now} aria-valuetext={`${count}/${min}`}>
        <span style={{ width: `${(now / min) * 100}%` }} />
      </div>
      <p className="hint">승인된 빌드만 셉니다. 승인 대기·숨김·거절된 빌드는 세지 않습니다.</p>
      <Link to="/" className="btn btn-small">빌드 쓰러 가기</Link>
    </section>
  );
}
