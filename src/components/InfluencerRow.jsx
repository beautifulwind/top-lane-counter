import { Link } from 'react-router-dom';
import ProfilePhoto from './ProfilePhoto';
import { TitleBadge } from './UserName';

export const CLOSED_PAGE_TEXT = '지금은 개인 페이지가 닫혀 있습니다.';

/**
 * 장인 카드 한 줄 (장인 목록 /influencers와 팔로우 목록 /lists·/following이 같이 쓴다, SPEC 6-93·6-115·6-130).
 * [사진(없으면 첫 글자 원) · 닉네임 · 「인증」 · 작은 글씨 한 줄] 전체가 /u/:id 링크, 오른쪽에 children(팔로우 버튼 등 — 링크 밖이라 눌러도 이동하지 않음).
 * p = { id, nickname, photo_path?, build_count? }. kind = 장인 유형 이름(있으면 작은 글씨 맨 앞). followerCount = 지금 보여 줄 팔로워 수.
 * build_count가 없으면(079 전 DB의 my_following) 「빌드 N」을 빼고 보여 준다.
 * member: 일반 회원(083) - 작은 표시가 「회원」, 대표 칭호(titleKey). closed: 개인 페이지가 닫힘 - 링크 없이 안내 한 줄.
 */
export default function InfluencerRow({ p, kind = null, followerCount, children = null, member = false, closed = false }) {
  const meta = closed ? CLOSED_PAGE_TEXT : [
    kind,
    p.build_count == null ? null : `빌드 ${Number(p.build_count).toLocaleString()}`,
    `팔로워 ${Number(followerCount ?? p.follower_count ?? 0).toLocaleString()}`,
  ].filter(Boolean).join(' · ');
  const body = (
    <>
      <span className="inf-row-avatar" aria-hidden="true">
        <ProfilePhoto small
          path={p.photo_path} alt="" className="inf-row-photo"
          fallback={<span className="inf-row-initial">{Array.from(p.nickname ?? '?')[0]}</span>}
        />
      </span>
      <span className="inf-row-text">
        <span className="inf-row-name">
          {member && <TitleBadge titleKey={p.main_title} />}
          <span className="user-nick">{p.nickname}</span>
          <span className={member ? 'inf-tag member-tag' : 'inf-tag'}>{member ? '회원' : '인증'}</span>
        </span>
        <small className="muted">{meta}</small>
      </span>
    </>
  );
  return (
    <li className={member ? 'inf-row member' : 'inf-row'}>
      {closed ? <div className="inf-row-main">{body}</div> : <Link to={`/u/${p.id}`} className="inf-row-main">{body}</Link>}
      {children && <div className="inf-row-follow">{children}</div>}
    </li>
  );
}
