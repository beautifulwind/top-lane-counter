import { displayNickname } from '../lib/nickname';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { saveBuild, unsaveBuild } from '../api/bookmarks';
import { trackEvent } from '../lib/analytics';
import { canWrite, useAuth } from '../lib/auth';
import VoteNotice, { useVoteNotice } from './VoteNotice';
import { GO_DELAY_MS, SAVE_MSG } from '../lib/voteMessages';
import { patchMinor } from '../lib/buildContent';
import BuildAuthorName from './BuildAuthorName';
import SkillSequenceView from './SkillSequenceView';
import { BookmarkIcon } from './Icons';

export function Icon({ entry, size = 32, round = false, fallback = '?', pending = false }) {
  // 6-168: 게임 데이터를 받는 중 — 아이콘과 같은 크기의 빈 자리 (받으면 그 자리에 아이콘이 들어와 줄 높이가 그대로)
  if (pending) return <span className={round ? 'ico round pending' : 'ico pending'} style={{ width: size, height: size }} aria-hidden="true" />;
  if (!entry) {
    return (
      <span className="ico missing" style={{ width: size, height: size }} title="게임 데이터에 없음">
        {fallback}
      </span>
    );
  }
  const img = (name) => (
    <img
      src={entry.icon}
      alt={name}
      title={name}
      width={size}
      height={size}
      className={round ? 'ico round' : 'ico'}
      loading="lazy"
    />
  );
  // 서사 아이템 (028): 아이콘 아래 작은 "서사" 태그로 완성템과 구분 (읽는 이름은 "덤불 조끼 (서사)")
  if (entry.kind === 'epic') {
    return (
      <span className="ico-wrap">
        {img(`${entry.name} (서사)`)}
        <span className="epic-tag" aria-hidden="true">서사</span>
      </span>
    );
  }
  return img(entry.name);
}

/** 작성자 표시: 닉네임만(레벨·칭호 없이, 장인 표시는 보임 — 046) / 작성자가 없으면 탈퇴한 이용자 */
export function BuildAuthor({ build }) {
  return <BuildAuthorName author={build.author} linkTo={build.author_id} rating={build.difficulty} />; // rating = 난이도 별점 (6-104)
}

/**
 * 빌드 카드 (상대법 화면·등록 미리보기·운영자 화면 공용).
 * interactive: [저장] 누르기 (상대법 화면에서만). 090: 추천·비추천 버튼과 숫자는 화면에서 없앴다 — 신뢰도는 목차 옆 막대(TrustBar)에.
 * authorExtra: 작성자 닉네임 옆에 붙일 것 (050: 상대법 화면의 장인 [+] 팔로우 버튼)
 */
export default function BuildCard({ build, items, runes, spells, interactive = false, authorExtra = null, onVoted = null }) {
  const r = build.runes;
  // 6-168: 상대법 화면은 게임 데이터를 본문과 따로 받는다 — 아직이면(null) 아이콘 자리만 잡아 둔다
  const waitRunes = !runes;
  const waitSpells = !spells;
  const waitItems = !items;
  return (
    <article className="build" aria-label={`빌드: ${displayNickname(build.author)}`}>
      <div className="build-head">
        <span className="build-author">
          <BuildAuthor build={build} />
          {authorExtra}
        </span>
        {build.patch && (
          <span className="badge">{`패치 ${patchMinor(build.patch)}`}</span>
        )}
      </div>

      <div className="build-row">
        <span className="label">특성</span>
        <div className="icons">
          <Icon entry={runes?.runes[r.keystone]} pending={waitRunes} size={40} round />
          {r.primary.map((id, i) => <Icon key={i} entry={runes?.runes[id]} pending={waitRunes} size={28} round />)}
          <span className="sep" />
          <Icon entry={runes?.paths[r.secondaryPath]} pending={waitRunes} size={22} round />
          {r.secondary.map((id, i) => <Icon key={i} entry={runes?.runes[id]} pending={waitRunes} size={28} round />)}
          <span className="sep" />
          {r.shards.map((id, i) => <Icon key={i} entry={runes?.shards[id]} pending={waitRunes} size={20} round />)}
        </div>
      </div>

      <div className="build-row">
        <span className="label">주문</span>
        <div className="icons">
          {build.summoner_spells.map((id, i) => <Icon key={i} entry={spells?.[id]} pending={waitSpells} />)}
        </div>
      </div>

      <div className="build-row">
        <span className="label">시작</span>
        <div className="icons">
          {build.starting_items.map((id, i) => <Icon key={i} entry={items?.[id]} pending={waitItems} />)}
        </div>
      </div>

      <div className="build-row">
        <span className="label">템트리</span>
        <div className="icons">
          {build.core_items.map((id, i) => (
            <span key={i} className="step">
              {i > 0 && <span className="arrow">›</span>}
              <Icon entry={items?.[id]} pending={waitItems} />
            </span>
          ))}
        </div>
      </div>

      <div className="build-row">
        <span className="label">스킬</span>
        <div className="skills">
          <span className="skill-group" aria-label={`선마: ${build.max_skill ?? '없음'}`}>
            <small className="muted">선마</small>
            <kbd className="skill-key">{build.max_skill ?? '?'}</kbd>
          </span>
          <SkillSequenceView sequence={build.skill_sequence} />
        </div>
      </div>

      {interactive && <BuildActions build={build} onVoted={onVoted} />}
    </article>
  );
}

/**
 * [저장] (066): 누르면 저장, 다시 누르면 해제(나만 봄). 로그인·닉네임이 필요하면 안내를 먼저 보여 주고 잠깐(GO_DELAY_MS) 뒤에 그 화면으로 보낸다(6-79 방식).
 * 비회원·내 빌드도 저장할 수 있다. 운영자 [빌드 숨기기]는 ⋮ 메뉴 (Matchup).
 * 090: 추천·비추천 버튼은 없앴다 (DB vote_build·추천 표는 옛 앱 1.5.x 호환으로 그대로). 평가는 막대 아래 TrustRate.
 */
function BuildActions({ build, onVoted }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [saved, setSaved] = useState(!!build.saved);
  const [saving, setSaving] = useState(false);
  const [notice, showNotice, clearNotice] = useVoteNotice();
  const [announce, setAnnounce] = useState('');
  const going = useRef(null);
  useEffect(() => {
    return () => clearTimeout(going.current);
  }, []);
  const signedIn = auth.status === 'signedIn';
  const own = signedIn && build.author_id === auth.user.id;
  const closed = !!build.status && build.status !== 'approved'; // 공개 중이 아닌 빌드(서버가 거절) — 상대법 화면에는 원래 안 나온다

  const goAfterNotice = (text, to) => {
    showNotice({ kind: 'info', text });
    if (going.current) return; // 이미 이동하는 중
    going.current = setTimeout(() => navigate(to, { state: { steps: 1, from: location.pathname + '#builds' } }), GO_DELAY_MS);
  };

  const toggleSave = async () => {
    if (saving || going.current) return undefined;
    if (!signedIn) return goAfterNotice(`${SAVE_MSG.login} 로그인 화면으로 이동합니다.`, '/login');
    if (!canWrite(auth)) return goAfterNotice(`${SAVE_MSG.nickname} 닉네임 정하기로 이동합니다.`, '/welcome');
    if (closed && !saved) return showNotice({ kind: 'info', text: SAVE_MSG.notPublic });
    setSaving(true);
    clearNotice();
    try {
      const next = saved ? await unsaveBuild(build.id) : await saveBuild(build.id);
      setSaved(!!next?.saved);
      trackEvent(next?.saved ? 'build_save' : 'build_unsave', {}); // 6-136
      setAnnounce(next?.saved ? SAVE_MSG.saved : SAVE_MSG.unsaved);
      onVoted?.(build.id, { saved: !!next?.saved }); // 다른 빌드를 봤다가 돌아와도 그대로
    } catch (e) {
      showNotice({ kind: 'error', text: e.message });
    } finally {
      setSaving(false);
    }
    return undefined;
  };

  return (
    <>
      <div className="votes">
        <button
          type="button"
          className={saved ? 'vote bookmark on' : 'vote bookmark'}
          aria-pressed={saved}
          aria-label="빌드 저장"
          onClick={toggleSave}
          disabled={saving}
          data-write={!saved || undefined} /* 068: 저장은 막고 해제는 그대로 */
        >
          <BookmarkIcon filled={saved} /> <span className="bookmark-text" aria-hidden="true">{saved ? '저장됨' : '저장'}</span>
        </button>
        {own && <span className="own-badge">내 빌드</span>}
      </div>
      <span className="sr-only" role="status">{announce}</span>
      <VoteNotice notice={notice} />
    </>
  );
}
