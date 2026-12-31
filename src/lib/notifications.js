// 알림 한 줄 만들기 (SPEC 6-17): 종류마다 아이콘·짧은 제목·둘째 줄·누르면 갈 곳.
// 제안·빌드 알림은 DB에 메모만 저장돼 있어 제목은 여기서 만든다. 게시판·레벨·칭호 알림은 DB 문장이 곧 제목.
import { TYPE_LABEL, fmtDateTime } from './format';
import { matchupTitle } from './josa';
import { TITLES, TITLE_BOARD_PATH } from './titles';
import { fillOperatorId } from './influencer';

// 제안·빌드 알림: 제목, 메모 이름
const DECISION = {
  proposal_approved: { icon: 'check', title: '제안이 승인됐습니다', memo: '승인 메모' },
  proposal_rejected: { icon: 'ban', title: '제안이 거절됐습니다', memo: '거절 사유' },
  build_approved: { icon: 'check', title: '빌드가 공개됐습니다', memo: '승인 메모' },
  build_rejected: { icon: 'ban', title: '빌드가 거절됐습니다', memo: '거절 사유' },
  build_hidden: { icon: 'hidden', title: '운영진이 내 빌드를 숨겼습니다', memo: '숨긴 사유' },
  build_restored: { icon: 'shown', title: '숨겨졌던 내 빌드가 다시 공개됐습니다', memo: '메모' },
  revision_request: { icon: 'flag', title: '재검토 요청을 받았습니다', memo: '운영자 메모' },
  revision_cancelled: { icon: 'flag', title: '재검토 요청이 취소됐습니다', memo: '보낸 내용 그대로 승인 대기 중입니다. 메모' },
  // 034: 숨긴 카운터를 운영자가 [다시 공개] → 그 카운터를 만든 내 제안이 다시 승인됨 (진행 중이던 재검토 요청도 끝남)
  counter_restored: { icon: 'shown', title: '숨겨졌던 내 상대법이 다시 공개됐습니다', memo: '메모' },
};
// 운영진에게 가는 "새로 들어왔습니다" 알림 (033): DB 문장이 곧 제목. 누르면 그 처리 화면으로
const STAFF_NEW = {
  proposal_submitted: { icon: 'flag', to: (n) => (n.proposal_id ? `/admin/proposals/${n.proposal_id}` : '/admin') },
  build_submitted: { icon: 'flag', to: (n) => (n.build_id ? `/admin/builds/${n.build_id}` : '/admin') },
  inquiry_received: { icon: 'comment', to: () => '/admin/inquiries' },
  // 038: 승인 없이 바로 공개된 새 상대법·새 빌드 (운영자만) → 그 상대법 화면, 그 빌드를 고른 채로
  matchup_created: { icon: 'flag', label: '상대법', to: (n) => wikiPath(n) },
  build_created: { icon: 'flag', label: '빌드', to: (n) => wikiPath(n) },
  // 042: 자유게시판 새 글 (운영자만) → 그 글로
  post_created: { icon: 'comment', to: (n) => (n.post_id ? `/board/${n.post_id}` : null) },
  // 043: 상대법·빌드 오류 신고 (운영진, 같은 대상의 첫 신고만) → 신고 화면 "오류 신고" 탭
  error_reported: { icon: 'flag', label: (n) => (n.build_id ? '빌드' : '상대법'), to: () => '/admin/reports?tab=wiki' },
  // 045: 게시판 신고 — 글·댓글·문서 댓글 (운영진, 같은 대상의 처음 신고만) → 신고 화면 "글·댓글 신고" 탭(기본 탭). 문서 댓글만 둘째 줄에 매치업
  // 062: 문장이 "(프로필 사진)"으로 끝나면 신고 화면 "프로필 사진 신고" 탭
  report_received: { icon: 'flag', label: '문서 댓글', to: (n) => reportsPath(n.message) },
};
// 046 장인 인증: DB 문장이 곧 제목(" 사유: …"는 둘째 줄). 운영자 새 신청 → 심사 화면, 신청자 → 신청 화면, 닉네임 바뀜 → 계정 설정.
// 접수·만료 전 알림의 "{운영자 닉네임}"은 lib/influencer.js 상수로 채운다
export const INFLUENCER_NOTICE = {
  influencer_applied: { icon: 'flag', to: '/admin/influencers' },
  influencer_received: { icon: 'flag', to: '/me/influencer' },
  influencer_expiring: { icon: 'bell', to: '/me/influencer' },
  influencer_approved: { icon: 'check', to: '/me/influencer' },
  influencer_rejected: { icon: 'ban', to: '/me/influencer' },
  influencer_expired: { icon: 'ban', to: '/me/influencer' },
  influencer_revoked: { icon: 'ban', to: '/me/influencer' },
  nickname_reset_soon: { icon: 'bell', to: '/me/settings' },
  nickname_reset: { icon: 'bell', to: '/me/settings' },
  link_removed: { icon: 'ban', to: '/me/links' }, // 047·048 외부 링크 삭제 → 링크 관리 (3b)
  profile_photo_removed: { icon: 'ban', to: '/me' }, // 062 운영자가 프로필 사진 삭제 → 마이페이지(사진 다시 올리기)
};

/** 신고 알림이 갈 신고 화면 탭 (062: 프로필 사진 신고는 ?tab=photos). web-push와 같은 규칙 */
export const PHOTO_REPORT_MESSAGE = '(프로필 사진)';
export const reportsPath = (message) => (String(message ?? '').includes(PHOTO_REPORT_MESSAGE) ? '/admin/reports?tab=photos' : '/admin/reports');
// 050 팔로우한 장인의 새 빌드: DB 문장 "팔로우한 장인 {닉네임}의 새 빌드가 (N개 )올라왔습니다."에서 닉네임·개수를 읽어 제목을 만든다.
// web-push(supabase/functions/web-push/index.ts followedBuildTitle)와 같은 규칙 — 테스트가 둘을 맞춰 본다
export const FOLLOWED_BUILD_MESSAGE = /^팔로우한 장인 (.+)의 새 빌드가 (?:(\d+)개 )?올라왔습니다\.?$/;
/** 돌려주는 값: { nickname, count, title } (문장 모양이 다르면 nickname null, 제목은 DB 문장 그대로) */
export function followedBuildTitle(message) {
  const m = FOLLOWED_BUILD_MESSAGE.exec(String(message ?? '').trim());
  if (!m) return { nickname: null, count: 1, title: message || '팔로우한 장인의 새 빌드가 올라왔습니다' };
  const count = m[2] ? Number(m[2]) : 1;
  return {
    nickname: m[1], count,
    title: count > 1 ? `${m[1]} 님의 새 빌드가 ${count}개 올라왔습니다` : `${m[1]} 님이 새 빌드를 올렸습니다`,
  };
}

// 051 공지: DB 문장 "새 공지가 올라왔습니다. 「공지 제목(20자까지)」". 제목은 고정, 둘째 줄은 지금 공지 제목(못 읽으면 문장 속 제목).
// 052 장인 새 팔로워(하루 묶음): DB 문장 "오늘 새 팔로워 N명이 생겼습니다."가 곧 제목, 누르면 내 장인 페이지의 팔로워 목록.
// web-push(supabase/functions/web-push/index.ts)와 같은 제목·주소 — 테스트가 둘을 맞춰 본다
export const NOTICE_TITLE = '새 공지가 올라왔습니다';
export const NEW_FOLLOWERS_PATH = '/me/followers';
// 083 member_page_opened: 내 개인 페이지로 (/me/page → /u/내 id). 휴대폰 알림(web-push)도 같은 주소
export const MY_PAGE_PATH = '/me/page';
// 092(6-203) 상대법 요청: 완료 제목은 web-push(describePush)와 같다 — 테스트가 둘을 맞춰 본다. 합류 알림은 내 요청 탭으로
export const REQUEST_SOLVED_TITLE = '요청한 상대법에 빌드가 올라왔어요';
export const REQUEST_MINE_PATH = '/requests?tab=mine';
/** 공지 알림 문장에서 「」 안의 공지 제목 (없으면 null) */
export function noticeSubject(message) {
  const m = /「(.*)」\s*$/.exec(String(message ?? '').trim());
  return m ? m[1] : null;
}

const wikiPath = (n) => {
  const c = n.counter ?? n.build?.counter;
  if (!c) return null;
  return `/champion/${c.target_champion}/counter/${c.counter_champion}${n.build_id ? `?build=${n.build_id}` : ''}`;
};
// 게시판·문서 댓글 알림: 아이콘 ("… 메모: …"는 메모를 둘째 줄로)
const BOARD_ICON = {
  post_comment: 'comment', doc_comment: 'comment',
  post_hidden: 'hidden', comment_hidden: 'hidden', doc_comment_hidden: 'hidden',
  post_restored: 'shown', comment_restored: 'shown', doc_comment_restored: 'shown',
  // 040: 운영진 삭제 (지운 글은 열 수 없어 링크 없음, 댓글은 그 글·문서로)
  post_deleted: 'ban', comment_deleted: 'ban', doc_comment_deleted: 'ban',
  // 058 답글: 글의 답글은 그 글로, 059 문서 댓글의 답글(post_id 없음)은 그 문서의 댓글 칸으로 (058의 빌드 댓글 알림은 060에서 없앰)
  comment_reply: 'reply', // 6-196: 답글은 댓글과 다른 아이콘
};

/** 6-196: 댓글 알림(comment_id 있음, 089)은 그 댓글 자리(#comment-번호)로, 없으면(089 전 알림) 댓글 칸(#comments)으로 */
export const commentHash = (n) => (n.comment_id ? `#comment-${n.comment_id}` : '#comments');

// 067 빌드 수정 알림: DB 문장(supabase/migrations/067 build_edit_message)으로 누구 몫인지 안다
export function buildEditAudience(message) {
  const m = String(message ?? '');
  if (m.includes('회원님이 참여한 빌드')) return 'contributor';
  if (m.includes('회원님의 빌드')) return 'author';
  return 'staff';
}
/** "…빌드를 수정했습니다." → "…빌드(가렌 vs 다리우스)를 수정했습니다." (상대법을 모르면 문장 그대로) */
export function buildEditTitle(message, vs) {
  const m = String(message ?? '빌드가 수정됐습니다.').replace(/\.$/, '').replace(/\. \((\d+번 수정)\)$/, ' ($1)');
  return vs ? m.replace('빌드를', `빌드(${vs})를`) : m;
}

/**
 * 칭호 알림 문장("칭호 '장군'을 얻었습니다…")에서 칭호 한 줄. 도감(my_title_book의 items)에서 이름으로 찾고(한정판 포함),
 * 도감을 못 읽었거나 이름이 가려진 칭호(비밀)면 예전 고정 목록(TITLES)으로. 못 찾으면 null
 */
const titleIn = (message, book = []) => {
  const found = book.find((t) => t.name && message?.includes(`'${t.name}'`));
  if (found) return found;
  const k = Object.keys(TITLES).find((key) => message?.includes(`'${TITLES[key]}'`));
  return k ? { key: k, kind: 'activity', icon: null, color: null } : null;
};

/** 문의 답변 알림 문장("\"오류 신고\" 문의에 답변이…")에서 분류 이름 */
const inquiryCategoryIn = (message) => {
  const m = /^"([^"]+)" 문의/.exec(message ?? '');
  return m ? `분류: ${m[1]}` : null;
};

/**
 * n = getNotifications()의 한 줄, name = 챔피언 id → 이름, titleBook = 칭호 도감 줄들(없으면 []).
 * 돌려주는 값: { icon, title, subject(매치업 등, 없으면 null), detail(메모 등), to(없으면 null), titleKey·titleItem(칭호 훈장, 도감 줄) }
 */
export function describeNotification(n, name = (id) => id, titleBook = []) {
  const matchup = (c) => (c ? matchupTitle(name(c.counter_champion), name(c.target_champion)) : null);
  const d = DECISION[n.kind];
  if (d) {
    const own = n.proposal_id ? n.proposal : n.build?.counter;
    const label = n.proposal_id ? (TYPE_LABEL[n.proposal?.type] ?? '제안') : '빌드';
    return {
      icon: d.icon,
      title: d.title,
      subject: own ? `[${label}] ${matchup(own)}` : null,
      detail: n.message ? `${d.memo}: ${n.message}` : null,
      to: n.proposal_id ? `/me/proposals/${n.proposal_id}` : n.build_id ? `/me/builds/${n.build_id}` : null,
    };
  }
  const s = STAFF_NEW[n.kind];
  if (s) {
    const own = n.proposal_id ? n.proposal : (n.build?.counter ?? n.counter);
    const label = (typeof s.label === 'function' ? s.label(n) : s.label) ?? (n.proposal_id ? (TYPE_LABEL[n.proposal?.type] ?? '제안') : '빌드');
    // 1-E: 운영자가 받는 새 상대법·새 빌드 알림은 올린 사람이 장인이면 「장인」 배지 + 「장인 빌드 · 닉네임」 (닉네임을 모르면 예전 문구 그대로)
    const author = n.kind === 'matchup_created' || n.kind === 'build_created' ? n.build?.author : null;
    const influencer = author?.influencer && author?.nickname ? author.nickname : null;
    return {
      icon: s.icon,
      title: influencer ? `장인 빌드 · ${influencer}` : n.message,
      badge: influencer ? '장인' : null,
      subject: own ? `[${label}] ${matchup(own)}` : null,
      detail: null,
      to: s.to(n),
    };
  }
  if (n.kind === 'level_up' || n.kind === 'level_down') return { icon: 'level', title: n.message, to: '/me' };
  if (n.kind === 'title_earned' || n.kind === 'title_revoked') {
    const t = titleIn(n.message, titleBook);
    return { icon: 'medal', title: n.message, to: TITLE_BOARD_PATH, titleKey: t?.key ?? null, titleItem: t };
  }
  if (n.kind === 'inquiry_answered') return { icon: 'comment', title: '문의에 답변이 도착했습니다', subject: null, detail: inquiryCategoryIn(n.message), to: '/inquiries' };
  if (n.kind === 'error_report_handled') {
    // 043: 내가 보낸 오류 신고의 처리 결과 (휴대폰 알림 없음). 숨긴 상대법은 열 수 없어 링크 없음
    const c = n.counter ?? n.build?.counter;
    return {
      icon: n.message?.includes('기각') ? 'ban' : 'check',
      title: n.message,
      subject: c ? `[${n.build_id ? '빌드' : '상대법'}] ${matchup(c)}` : null,
      detail: null,
      to: !n.counter || n.counter.status === 'approved' ? wikiPath(n) : null,
    };
  }
  if (n.kind === 'moderator_granted' || n.kind === 'moderator_revoked') {
    const [title, memo] = (n.message ?? '').split(' 메모: ');
    return { icon: 'flag', title, subject: null, detail: memo ? `메모: ${memo}` : null, to: n.kind === 'moderator_granted' ? '/admin' : null };
  }
  if (BOARD_ICON[n.kind]) {
    const [title, memo] = (n.message ?? '').split(' 메모: ');
    const toComment = n.kind === 'post_comment' || n.kind === 'doc_comment' || n.kind === 'comment_reply';
    const docLink = n.counter?.status === 'approved'
      ? `/champion/${n.counter.target_champion}/counter/${n.counter.counter_champion}${toComment ? commentHash(n) : '#comments'}` : null;
    const postLink = n.post_id && n.kind !== 'post_hidden' && n.kind !== 'post_deleted'
      ? `/board/${n.post_id}${toComment ? commentHash(n) : ''}` : null; // 숨긴·지운 글은 열 수 없다
    const onDoc = n.kind.startsWith('doc_comment') || (n.kind === 'comment_reply' && n.post_id == null);
    const counter = n.counter ?? n.build?.counter ?? null;
    return {
      icon: BOARD_ICON[n.kind],
      title,
      subject: counter ? matchup(counter) : null,
      detail: memo ? `메모: ${memo}` : null,
      to: onDoc ? docLink : postLink,
    };
  }
  if (n.kind === 'followed_build_created') {
    // 050: 누르면 그 장인 페이지(빌드의 작성자). 빌드가 숨겨져 작성자를 모르면 공개 중인 상대법으로, 그것도 아니면 링크 없음
    const c = n.build?.counter ?? n.counter;
    const author = n.build?.author_id ?? null;
    return {
      icon: 'build',
      title: followedBuildTitle(n.message).title,
      subject: c ? `[빌드] ${matchup(c)}` : null,
      detail: null,
      to: author ? `/u/${author}` : n.counter?.status === 'approved' ? wikiPath(n) : null,
    };
  }
  if (n.kind === 'notice_posted') {
    // 051: 숨겨지거나 지워진 공지는 글을 읽지 못하므로(RLS) 이동 없음
    const subject = n.post?.title ?? noticeSubject(n.message);
    return { icon: 'bell', title: NOTICE_TITLE, subject: subject ? `「${subject}」` : null, detail: null, to: n.post && n.post_id ? `/board/${n.post_id}` : null };
  }
  if (n.kind === 'new_followers') {
    return { icon: 'users', title: String(n.message ?? '오늘 새 팔로워가 생겼습니다').replace(/\.$/, ''), subject: null, detail: null, to: NEW_FOLLOWERS_PATH };
  }
  if (n.kind === 'member_page_opened') {
    return { icon: 'users', title: n.message ?? '개인 페이지가 생성됐습니다.', subject: null, detail: null, to: MY_PAGE_PATH };
  }
  if (n.kind === 'build_edited') {
    // 067: 빌드 수정·되돌리기. 운영자 몫("○○님이 △△님의 빌드를…")은 수정 기록 화면으로, 작성자·기여자 몫("회원님의"·"회원님이 참여한")은 그 빌드의 상대법 화면으로
    const c = n.build?.counter ?? n.counter;
    const vs = c ? `${name(c.counter_champion)} vs ${name(c.target_champion)}` : null;
    const staff = buildEditAudience(n.message) === 'staff';
    return {
      icon: 'build',
      title: buildEditTitle(n.message, vs),
      subject: null,
      detail: null,
      to: staff ? (n.build_id ? `/admin/builds/${n.build_id}/history` : null) : n.counter?.status === 'approved' || n.build ? wikiPath(n) : null,
    };
  }
  if (n.kind === 'post_voted') {
    // 089: 내 글 추천 (같은 사람은 한 번만, 안 읽은 동안 「N명」으로 묶임). 숨겨지거나 지워진 글은 RLS가 post를 빼서 링크 없음
    return { icon: 'thumb', title: String(n.message ?? '내 글을 누가 추천했습니다.').replace(/\.$/, ''), subject: null, detail: null, to: n.post && n.post_id ? `/board/${n.post_id}` : null };
  }
  if (n.kind === 'build_voted') {
    // 089: 내 빌드 추천 → 그 빌드의 상대법 화면(?build=). 숨긴 빌드는 RLS가 빼서 링크 없음
    const c = n.build?.counter;
    return {
      icon: 'thumb', title: String(n.message ?? '내 빌드를 누가 추천했습니다.').replace(/\.$/, ''),
      subject: c ? `[빌드] ${matchup(c)}` : null, detail: null, to: n.build ? wikiPath(n) : null,
    };
  }
  if (n.kind === 'member_followed') {
    // 089: 개인 페이지가 열린 회원을 누가 팔로우 (누구인지는 적지 않는다) → 내 개인 페이지
    return { icon: 'follow', title: String(n.message ?? '새 팔로워가 생겼습니다.').replace(/\.$/, ''), subject: null, detail: null, to: MY_PAGE_PATH };
  }
  if (n.kind === 'request_solved') {
    // 092(6-203): 요청한 상대법에 빌드가 올라옴 → 그 빌드(?build=). 빌드가 숨겨졌으면 공개 중인 상대법, 상대법도 숨겨졌으면 링크 없음
    const c = n.request ?? n.build?.counter ?? n.counter;
    return {
      icon: 'build', title: REQUEST_SOLVED_TITLE,
      subject: c ? `[요청] ${name(c.counter_champion)} vs ${name(c.target_champion)}` : null, detail: null,
      to: n.build ? wikiPath(n) : n.counter?.status === 'approved' ? wikiPath({ ...n, build_id: null }) : null,
    };
  }
  if (n.kind === 'request_joined') {
    // 092: 내가 요청한 상대법을 N명이 기다림 (안 읽은 동안 DB가 숫자만 고침, 휴대폰 알림 없음) → 내 요청 탭
    const c = n.request;
    return {
      icon: 'users', title: String(n.message ?? '내가 요청한 상대법을 기다리는 분이 늘었습니다.').replace(/\.$/, ''),
      subject: c ? `${name(c.counter_champion)} vs ${name(c.target_champion)}` : null, detail: null, to: REQUEST_MINE_PATH,
    };
  }
  if (n.kind === 'warning_received') {
    // 069: 운영자 경고. 알림에는 내용이 없다 — 내용은 화면 위 안내 상자에서 본인만 본다. 누를 곳 없음
    return { icon: 'alert', title: '운영자 경고를 받았습니다', subject: null, detail: '내용은 화면 위 안내 상자에서 확인해 주세요.', to: null };
  }
  const inf = INFLUENCER_NOTICE[n.kind];
  if (inf) {
    const [title, reason] = fillOperatorId(n.message).split(' 사유: ');
    return { icon: inf.icon, title, subject: null, detail: reason ? `사유: ${reason}` : null, to: inf.to };
  }
  return { icon: 'bell', title: n.message ?? '알림', to: null }; // 모르는 종류 (새 종류가 생겼을 때)
}

/** 알림 시각: 1분 안 "방금 전", 1시간 안 "N분 전", 하루 안 "N시간 전", 그보다 오래되면 날짜 */
export function noticeTime(ts, now = Date.now()) {
  const t = new Date(ts).getTime();
  const min = Math.floor((now - t) / 60000);
  if (min < 1) return '방금 전';
  if (min < 60) return `${min}분 전`;
  if (min < 60 * 24) return `${Math.floor(min / 60)}시간 전`;
  return fmtDateTime(ts).slice(0, 10);
}
