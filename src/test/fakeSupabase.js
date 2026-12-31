// 테스트용 가짜 Supabase. src/api/supabase.js의 db()를 대신한다 (setupTests.js에서 연결).
// 행 모양은 supabase/schema.sql + content.js의 select(관계 포함)가 돌려주는 모양을 따른다.
import { hasReservedMark, mimicsInfluencer } from '../lib/nickname';
import { hostOf, linkProblem } from '../lib/links';
import { compareTrust } from '../lib/trust';
const runes = (keystone) => ({ primaryPath: 8000, keystone, primary: [9111, 9104, 8014], secondaryPath: 8100, secondary: [8143, 8106], shards: [5005, 5008, 5011] });
const QUINN = { id: 1, target_champion: 'Darius', counter_champion: 'Quinn', status: 'approved' };
const QUINN_DOC = {
  summary: '사거리로 일방적인 견제',
  level_notes: { 1: '1렙 내용', 2: '2렙', 3: '3렙', 4: '4렙 추가', 6: '6렙', 9: '9렙', 11: '11렙' },
  lane_cautions: 'E 사거리 주의',
};
const build = (id, author, extra = {}) => ({
  id, counter_id: 1, author, author_id: author ? `u-${id}` : null, proposal_id: null, status: 'approved', runes: runes(8005),
  summoner_spells: ['SummonerFlash', 'SummonerTeleport'], starting_items: ['1055', '2003'],
  core_items: ['6672', '3006', '3031'], max_skill: 'Q', patch: '99.1.1',
  up_count: 0, down_count: 0, created_at: `2026-11-0${id - 100}T00:00:00Z`, counter: QUINN, logs: [],
  trust_count: 0, trust_sum: 0, trust_score: null, trust_rank: null, // 090 신뢰도 (fakeRate·rate_build가 맞춘다)
  approve_note: null, reject_reason: null, hide_reason: null, hidden_at: null, reviewed_at: null, version: 1, edited_at: null,
  // 038: 빌드 = 공략 한 벌. 038 이전으로 예전 문서 내용이 공개 빌드마다 채워진 모양 (이름 없음 → "빌드 N")
  name: null, seq: id - 100, summary: QUINN_DOC.summary, level_notes: { ...QUINN_DOC.level_notes }, lane_cautions: QUINN_DOC.lane_cautions,
  updated_at: `2026-11-0${id - 100}T00:00:00Z`, ...extra,
});
/** 테스트에서 쓰는 빌드 한 줄 (기본: 퀸 매치업에 공개된 빌드) */
export const fakeBuild = (id, author, extra) => build(id, author, extra);

/** 090 전 DB 흉내: 신뢰도 칸 오류 + 빌드 줄에서 신뢰도 칸 자체를 없앤다 (가짜 DB는 select 칸을 거르지 않으므로) */
export function fakeTrustMissing() {
  fakeState.trustMissing = true;
  TABLES.builds.forEach((b) => { delete b.trust_count; delete b.trust_sum; delete b.trust_score; delete b.trust_rank; });
}

/** 090 평가 한 줄 넣기·고치기 + 빌드 집계 칸 맞추기 (DB 트리거·생성 칸 흉내: 화면 점수 = 평균 반올림, 정렬 점수 = (합 + 250) / (수 + 5)) */
export function fakeRate(buildId, userId, score) {
  const old = TABLES.build_ratings.find((r) => r.build_id === buildId && r.user_id === userId);
  const now = new Date().toISOString();
  const before = old ? old.score : null;
  if (old) Object.assign(old, { score, updated_at: now });
  else TABLES.build_ratings.push({ build_id: buildId, user_id: userId, score, created_at: now, updated_at: now });
  const b = TABLES.builds.find((x) => x.id === buildId);
  if (!b) return;
  // 집계 칸에 더한다 (기본 빌드는 평가 줄 없이 집계만 들고 있다 — 트리거처럼 차이만 반영)
  if (before === null) b.trust_count = (b.trust_count ?? 0) + 1;
  b.trust_sum = (b.trust_sum ?? 0) + score - (before ?? 0);
  b.trust_score = b.trust_count > 0 ? Math.round(b.trust_sum / b.trust_count) : null;
  b.trust_rank = b.trust_count > 0 ? Math.round(((b.trust_sum + 250) / (b.trust_count + 5)) * 10000) / 10000 : null;
}

// 090: 기본 빌드에 신뢰도 집계를 넣어 예전 추천순과 같은 순서(102 → 103 → 101 → 105)가 되게 한다 (평가 줄은 없다 — 집계 칸만)
const trust = (count, sum) => ({
  trust_count: count, trust_sum: sum, trust_score: Math.round(sum / count), trust_rank: Math.round(((sum + 250) / (count + 5)) * 10000) / 10000,
});
const INITIAL_BUILDS = () => [
    build(101, null, { patch: '14.1.1', up_count: 1, ...trust(1, 60) }), // 신뢰도 60
    build(102, { nickname: '탑고수', level: 7, main_title: 'solid_heavy' }, { up_count: 5, down_count: 1, ...trust(3, 240) }), // 80
    build(103, { nickname: '칭호없음', level: 3, main_title: null }, { up_count: 2, ...trust(2, 140) }), // 70
    build(104, { nickname: '대기중', level: 1, main_title: null }, { status: 'pending', up_count: 99 }),
    build(105, { nickname: '영자', role: 'admin', level: 0, main_title: null }), // 운영자가 쓴 빌드 (평가 없음 → 「-」)
];

/** 053 칭호 도감 처음 7줄 (migrations/053_title_catalog.sql과 같음). 한정판 줄 모양은 fakeLimitedTitle */
const TITLE_CATALOG = () => [
  ['top_addict', '탑신병자', '처음으로 승인받은 기여 {n}개 또는 탑신병자 커뮤니티 글·댓글·문서 댓글 1개', 10],
  ['tool_hater', '도구혐오자', '상대법 관련 승인 {n}개', 20],
  ['solid_heavy', '단단묵직', '상대법 관련 승인 {n}개', 30],
  ['butcher_owner', '백정주인', '상대법 관련 승인 {n}개', 40],
  ['general', '장군', '공개 중인 내 빌드들의 추천 합계 {n}', 50],
  ['offmeta', '비주류', '비주류 픽 매치업 기여 승인 {n}개', 60],
].map(([key, name, how_to, sort_order]) => ({
  key, name, description: null, how_to, kind: 'activity', equippable: true, starts_at: null, ends_at: null,
  secret: false, hidden: false, sort_order, icon: null, color: null,
})).concat([{
  key: 'influencer', name: '장인', description: null, kind: 'influencer', equippable: false, starts_at: null, ends_at: null,
  how_to: '장인 인증을 받으면 표시됩니다(대표 칭호로는 고를 수 없음). 크리에이터: 채널에 공개된 공식 이메일로 본인 확인 / 프로게이머: 팀 공식 이메일로 본인 확인 / 그랜드마스터 이상: 라이엇 친구 요청과 op.gg 티어로 확인. [마이페이지] 맨 위 [장인 인증]에서 신청합니다.',
  secret: false, hidden: false, sort_order: 100, icon: null, color: null,
}]);
/** 테스트에서 쓰는 한정판 칭호 한 줄 (TABLES.title_catalog.push로 넣는다) */
export const fakeLimitedTitle = (key, extra = {}) => ({
  key, name: key, description: null, how_to: `${key} 얻는 방법`, kind: 'limited', equippable: false, starts_at: null, ends_at: null,
  secret: false, hidden: false, sort_order: 1000, icon: null, color: null, ...extra,
});

export const TABLES = {
  builds: INITIAL_BUILDS(),
  user_restrictions: [], // 068 (resetFake 전 첫 테스트에서도 쓸 수 있게)
  user_warnings: [], // 069
  counters: [
    {
      id: 1, target_champion: 'Darius', counter_champion: 'Quinn', sort_order: 1, status: 'approved',
      matchup_docs: {
        counter_id: 1, summary: QUINN_DOC.summary, level_notes: { ...QUINN_DOC.level_notes },
        lane_cautions: QUINN_DOC.lane_cautions, updated_at: '2026-11-01T09:00:00+00:00', revision_id: 7,
      },
    },
    { id: 2, target_champion: 'Darius', counter_champion: 'Vayne', sort_order: 0, status: 'pending', matchup_docs: null },
  ],
  profiles: [
    { id: 'u-old', nickname: '기존유저', role: 'user', xp: 0, level: 1, main_title: null },
  ],
  // 관계(proposer, editor, approver)는 select가 돌려주는 모양 그대로 넣어 둔다
  edit_proposals: [],
  doc_revisions: [],
  counter_status_log: [],
  counter_deletions: [],
  build_votes: [],
  build_ratings: [], // 090
  notifications: [],
  build_requests: [], build_request_members: [], build_request_reports: [], // 092 (resetFake가 비운다)
  influencer_applications: [], // 046 장인 신청 (influencerRpc가 쓴다)
  ext_links: [], // 047 장인 외부 링크 (linkRpc가 쓴다)
  link_domains: LINK_DOMAINS(), // 047 허용 사이트 9개
  photo_reports: [], // 062 프로필 사진 신고 { id, owner_id, photo_path, reporter_id, reason, detail, status, created_at }
  link_reports: [], // 047 링크 신고 { id, link_id, reporter_id, reason, detail, status, created_at }
  member_follows: [], // 083 { follower_id, member_id, created_at }
  influencer_follows: [], // 050 팔로우 { follower_id, influencer_id, created_at } (followRpc가 쓴다)
  // 014 경험치·칭호 (내 기록만 넣는다 — RLS 흉내는 테스트가 그렇게 넣는 것으로)
  xp_events: [],
  user_titles: [],
  offmeta_champions: [],
  // 053 칭호 도감 (DB에서는 직접 못 읽음 — my_title_book으로만. 테스트가 한정판 줄을 더 넣는다)
  title_catalog: TITLE_CATALOG(),
  // 015 탑신병자 커뮤니티 (author = select가 돌려주는 관계 모양)
  posts: [],
  post_comments: [],
  post_votes: [],
  moderation_log: [], // 처리 기록 (resetFake도 비움)
  nickname_holds: [], // 055 탈퇴한 장인 닉네임 예약 { nickname_key, hold_until } (delete-account 흉내가 넣는다)
  reports: [],
  // 043 오류 신고 (화면은 함수로만 읽고 쓴다)
  wiki_reports: [],
  doc_comments: [],
  // 061 사용자 차단 { blocker_id, blocked_id, created_at } (RLS 흉내: 본인 것만 보이고·넣고·지운다. 고치기 없음)
  user_blocks: [],
  // 066 빌드 저장(북마크) { user_id, build_id, created_at } (RLS 흉내: 본인 줄만 읽음. 넣기·지우기는 save_build/unsave_build로만)
  build_bookmarks: [],
  // 080 내 챔피언 { user_id, champion, created_at } (화면은 set_my_champion·my_champions·my_champion_builds 함수로만)
  user_champions: [],
  // 032 문의하기 (user = select가 붙여 주는 보낸 사람 관계)
  inquiries: [],
  // 017 닉네임 변경 기록 (본인 것만 넣는다)
  nickname_changes: [],
  // 037 웹 푸시: 기기 알림 주소·종류별 설정 (RLS 흉내: 본인 것만 보이고 지워진다)
  push_subscriptions: [],
  push_settings: [],
  // 018 아이템 가격표 (DB 기준 패치만 화면에 쓴다)
  item_prices: [{ id: '1055', gold: 450, patch: '99.1.1' }, { id: '2003', gold: 50, patch: '99.1.1' }],
  xp_levels: [[1, 0], [2, 100], [3, 300], [4, 600], [5, 1000], [6, 1500], [7, 2100], [8, 2800], [9, 3600], [10, 4500]]
    .map(([level, min_xp]) => ({ level, min_xp })),
  xp_rules: [
    ['new_counter', 100], ['doc_edit', 50], ['build', 30], ['vote', 2], ['vote_daily_cap', 40], ['level_step', 1000],
    ['title_top_addict', 1], ['title_tool_hater', 10], ['title_solid_heavy', 25], ['title_butcher_owner', 50],
    ['title_general', 100], ['title_offmeta', 5],
    ['post_edit_minutes', 60], ['comment_edit_minutes', 10], ['edit_grace_minutes', 5], ['nickname_change_days', 30],
    ['starting_gold_max', 500],
    ['media_post_max', 4], ['media_post_gif_max', 1], ['media_comment_max', 1], ['media_photo_max_kb', 600], ['media_gif_max_kb', 3072],
  ].map(([key, value]) => ({ key, value })),
};

/** 테스트에서 쓰는 제안 한 줄 (기본: 기존유저가 보낸 대기 중 문서 수정) */
/** 새 카운터 제안에 담기는 빌드 (DB clean_build 모양) */
export const FAKE_PROPOSAL_BUILD = {
  runes: { primaryPath: 8000, keystone: 8010, primary: [9111, 9104, 8299], secondaryPath: 8400, secondary: [8446, 8444], shards: [5005, 5008, 5011] },
  summoner_spells: ['SummonerFlash', 'SummonerTeleport'], starting_items: ['1055', '2003'], core_items: ['3053', '3047', '6631'],
  max_skill: 'Q', patch: '99.1.1',
};

export function fakeProposal(extra = {}) {
  return {
    build: extra.type === 'new_counter' ? FAKE_PROPOSAL_BUILD : null,
    id: 501, type: 'doc_edit', target_champion: 'Darius', counter_champion: 'Quinn', counter_id: 1,
    content: { summary: '고친 요약', level_notes: { 1: '1렙 내용', 2: '2렙', 3: '3렙', 6: '6렙', 9: '9렙', 11: '11렙' }, lane_cautions: 'E 사거리 주의\n궁 조심' },
    status: 'pending', reject_reason: null, reviewed_at: null, created_at: '2026-11-01T10:00:00Z', base_revision_id: 7,
    revoke_reason: null, revoked_at: null, approve_note: null, revision_note: null, revision_requested_at: null, resubmitted_at: null,
    version: 1, edited_at: null, proposer_id: 'u-old', proposer: { nickname: '기존유저', level: 1, main_title: null }, ...extra,
  };
}

/** 운영자 사진 저장 공간 (023 media_usage) 기본: 아무것도 없음 */
export const EMPTY_USAGE = () => ({
  bytes: 0, files: 0, gif_bytes: 0, gifs: 0, hidden_bytes: 0, recent_bytes: 0, recent_files: 0, trash: 0, orphans: 0, top: [],
  total_mb: 1024, warn_mb: 800, block_mb: 900,
});
// 테스트가 바꾸는 상태. setupTests.js가 테스트마다 초기화한다.
export const fakeState = {
  error: null, session: null, initError: null, oauthCalls: [], linkCalls: [], linkError: null, listeners: new Set(), followsPageCalls: [], // 083
  queryLog: [], inserts: [], insertError: null, pendingCounts: null, pendingCountsAsked: 0, rpcCalls: [], memberCalls: [], memberStats: { total: 0, members: 0, guests: 0, google: 0, kakao: 0, both: 0, new_7d: 0, new_7d_members: 0 }, members: [], memberInfo: {}, memberDetail: {}, memberActivity: {}, deletedWritings: {}, buildRevisions: {}, rpcError: null, rpcErrorCode: null, reviewCalls: [], reviewers: {}, boardError: null,
  functionCalls: [], functionError: null, deleteApple: null, // Edge Function 호출 (017 delete-account, 6-65 Apple 결과)
  anonCalls: [], anonError: null, anonDelay: null, hideCounts: {}, signOutCalls: [], touched: 0, // 비회원 (020)
  uploads: [], removed: [], photoProblem: null, uploadError: null, mediaProblem: null, mediaUsage: EMPTY_USAGE(), // 사진 (023, mediaUsage = media_usage 결과)
  before064: false, // 064(신청 사진) 전 DB 흉내: 내 장인 상태에 photo_ready 없음, 신청 줄에 photo_path 칸 없음
  // 6-172 썸네일: 썸네일(_thumb) 경로는 올렸거나 thumbs에 있을 때만 서명된다(원본은 예전처럼 늘 서명).
  // signFail = 서명 실패할 경로(항목별 오류), signError = 요청 전체 실패, signCalls = createSignedUrls 요청마다 경로 목록
  thumbs: new Set(), signFail: new Set(), signError: null, signCalls: [],
};
const INITIAL_PROFILES = TABLES.profiles.map((p) => ({ ...p }));
const INITIAL_COUNTERS = TABLES.counters.map((c) => structuredClone(c));

export function resetFake() {
  fakeState.error = null;
  fakeState.session = null;
  fakeState.initError = null;
  fakeState.oauthCalls = [];
  fakeState.linkCalls = [];
  fakeState.linkError = null;
  fakeState.listeners.clear();
  TABLES.profiles = INITIAL_PROFILES.map((p) => ({ ...p }));
  TABLES.edit_proposals = [];
  TABLES.doc_revisions = [];
  TABLES.counter_status_log = [];
  TABLES.counter_deletions = [];
  TABLES.build_votes = [];
  TABLES.build_ratings = []; // 090 { build_id, user_id, score, created_at, updated_at }
  fakeState.trustMissing = false; // true = 090 실행 전 DB (신뢰도 칸·평가 표·rate_build 없음)
  TABLES.notifications = [];
  TABLES.build_requests = []; // 092 { id, target, mine, status, created_at, solved_at, solved_build_id, hidden_at, hide_reason }
  TABLES.build_request_members = []; // { request_id, user_id, joined_at }
  TABLES.build_request_reports = []; // { request_id, reporter_id, reason, detail }
  fakeState.requestsOn = false; // false = 요청 함수가 빈 응답(data null) — 기존 시험은 요청 칸이 안 보인다. fakeRequests()로 켠다
  fakeState.requestsMissing = false; // true = 092 실행 전 DB (요청 함수·표·알림 관계 없음 → 없다는 오류)
  fakeState.requestsPushMissing = false; // true = push_settings.requests 칸 없음
  TABLES.influencer_applications = [];
  TABLES.ext_links = [];
  TABLES.link_domains = LINK_DOMAINS();
  TABLES.link_reports = [];
  TABLES.photo_reports = [];
  TABLES.influencer_follows = [];
  TABLES.member_follows = []; // 083
  fakeState.followStatusCalls = [];
  fakeState.searchCalls = [];
  fakeState.directoryCalls = [];
  fakeState.memberPageCalls = [];
  fakeState.memberPagesOpenCalls = []; // 084 member_pages_open이 받은 id 목록들
  fakeState.memberPagesOpenError = null; // 문자열이면 member_pages_open이 그 오류를 돌려줌
  fakeState.noticeQueue = []; // 051 create_notice가 [알림 보내기]를 켜고 올린 공지 id
  fakeState.influencerNextAt = null;
  TABLES.xp_events = [];
  TABLES.user_titles = [];
  TABLES.title_catalog = TITLE_CATALOG();
  TABLES.offmeta_champions = [];
  TABLES.posts = [];
  TABLES.post_comments = [];
  TABLES.post_votes = [];
  TABLES.nickname_holds = [];
  TABLES.reports = [];
  TABLES.wiki_reports = [];
  TABLES.moderation_log = [];
  TABLES.doc_comments = [];
  TABLES.user_blocks = [];
  fakeState.blocksMissing = false; // true = 061 실행 전 DB (차단 표 없음)
  TABLES.build_bookmarks = [];
  fakeState.bookmarksMissing = false; // true = 066 실행 전 DB (저장 표·함수 없음)
  TABLES.user_champions = [];
  fakeState.myChampionsMissing = false; // true = 080 실행 전 DB (내 챔피언 함수 없음)
  fakeState.unselectMissing = false; // true = 081 실행 전 DB (unselect_my_champion만 없음)
  fakeState.unknownChampions = []; // 080 champion_catalog에 없는 것으로 칠 챔피언 id
  fakeState.buildEditsMissing = false; // true = 067 실행 전 DB (push_settings.build_edits 칸 없음)
  fakeState.commentsPushMissing = false; // true = 074 실행 전 DB (push_settings.comments 칸 없음)
  TABLES.nickname_changes = [];
  TABLES.inquiries = [];
  TABLES.push_subscriptions = [];
  TABLES.push_settings = [];
  TABLES.item_prices = [{ id: '1055', gold: 450, patch: '99.1.1' }, { id: '2003', gold: 50, patch: '99.1.1' }];
  TABLES.builds = INITIAL_BUILDS();
  TABLES.counters = INITIAL_COUNTERS.map((c) => structuredClone(c)); // 038: 새 상대법 등록이 counters에 줄을 더한다
  fakeState.functionCalls = [];
  fakeState.functionError = null;
  fakeState.deleteApple = null;
  fakeState.inserts = [];
  fakeState.insertError = null;
  fakeState.rpcCalls = [];
  fakeState.deviceTokens = [];
  fakeState.rpcLog = []; // 불린 DB 함수 이름 전부 (create_build·edit_build 등 rpcCalls에 안 남는 것까지)
  fakeState.difficultyError = null; // set_build_difficulty가 낼 오류 문장 (071 쓰기 실패 흉내)
  fakeState.difficultiesError = null; // build_difficulties가 낼 오류 문장 (071 읽기 실패 흉내)
  fakeState.difficultyReads = []; // build_difficulties로 물은 id 목록들
  fakeState.counterPageCalls = []; // champion_counters_page 인자들
  fakeState.counterPageMissing = false;
  fakeState.counterPageError = null;
  fakeState.allBuildsCalls = []; // all_builds_page 인자들 (+ 부른 사람 me)
  fakeState.allBuildsMissing = false; // 085 전 DB (PGRST202)
  fakeState.allBuildsError = null;
  fakeState.allBuildsDelay = null;
  fakeState.queryLog = [];
  fakeState.contributors = {};
  fakeState.editorCounts = {};
  fakeState.memberCalls = [];
  fakeState.memberStats = { total: 0, members: 0, guests: 0, google: 0, kakao: 0, both: 0, new_7d: 0, new_7d_members: 0 };
  fakeState.members = [];
  fakeState.memberInfo = {};
  fakeState.newMembers = [];
  fakeState.memberDetail = {};
  fakeState.memberActivity = {};
  fakeState.buildRevisions = {};
  fakeState.revertRemoved = 0;
  fakeState.deletedWritings = {};
  fakeState.rpcError = null;
  fakeState.pendingCounts = null;
  fakeState.pendingCountsAsked = 0;
  fakeState.rpcErrorCode = null;
  fakeState.reviewCalls = [];
  fakeState.reviewers = {};
  fakeState.boardError = null;
  fakeState.anonCalls = [];
  fakeState.anonError = null;
  fakeState.anonDelay = null;
  fakeState.hideCounts = {};
  fakeState.signOutCalls = [];
  fakeState.touched = 0;
  fakeState.uploads = [];
  fakeState.uploadError = null;
  fakeState.removed = [];
  fakeState.thumbs = new Set();
  fakeState.signFail = new Set();
  fakeState.signError = null;
  fakeState.signCalls = [];
  fakeState.photoProblem = null;
  fakeState.before064 = false;
  fakeState.mediaProblem = null;
  fakeState.mediaUsage = EMPTY_USAGE();
  fakeState.restriction = null; // 068 내 활동 제한 (my_restriction)
  fakeState.restrictionsMissing = false; // true = 068 실행 전 DB
  fakeState.followCardsMissing = false; // true = 079 실행 전 DB (my_following_cards 없음)
  fakeState.memberFollowsMissing = false; // true = 083 실행 전 DB
  fakeState.followsPageCalls = [];
  fakeState.followCardsCalls = 0;
  TABLES.user_restrictions = [];
  fakeState.warningsMissing = false; // true = 069 실행 전 DB
  TABLES.user_warnings = []; // 069 { id, user_id, memo, created_at, created_by, restriction_id, notice_read_at, acked_at }
}

/** 비회원(익명 로그인)으로 들어온 상태. DB 트리거처럼 is_guest 프로필을 만든다 */
export function fakeGuestLogin(id, profile = {}) {
  fakeLogin(id, { is_guest: true, ...profile }, { is_anonymous: true });
}

/**
 * 테스트에서 "구글/카카오 로그인을 마치고 돌아온" 상태 만들기. DB 트리거처럼 프로필도 만든다.
 * user: 세션의 user에 덧붙일 값 (예: 이메일 없는 카카오 유저 { email: '', app_metadata: { provider: 'kakao' } })
 */
export function fakeLogin(id, profile = {}, user = {}) {
  if (!TABLES.profiles.some((p) => p.id === id)) {
    TABLES.profiles.push({ id, nickname: null, role: 'user', xp: 0, level: 1, main_title: null, ...profile });
  }
  fakeState.session = { user: { id, ...user }, access_token: 'fake' };
  fakeState.listeners.forEach((cb) => cb('SIGNED_IN', fakeState.session));
}

const withCounter = (c) => {
  if (!c) return null;
  const k = TABLES.counters.find((x) => x.id === c.counter_id);
  return { ...c, counter: k ? { id: k.id, target_champion: k.target_champion, counter_champion: k.counter_champion, status: k.status } : null };
};
const meNow = () => TABLES.profiles.find((p) => p.id === fakeState.session?.user.id);
const roleNow = () => meNow()?.role;
// 034: DB의 is_admin·is_staff처럼 운영자 모드를 끈 운영자는 운영진이 아니다 (operator_mode가 없으면 켜짐)
const isAdminNow = () => roleNow() === 'admin' && meNow()?.operator_mode !== false;
const isStaffNow = () => isAdminNow() || roleNow() === 'moderator';
const STAFF_NOTICE_KINDS = ['proposal_submitted', 'build_submitted', 'inquiry_received', 'matchup_created', 'build_created', 'error_reported', 'report_received'];
const operatorModeOffNow = () => roleNow() === 'admin' && meNow()?.operator_mode === false;
/** RLS 흉내: 숨긴 글·댓글(숨긴 글의 댓글 포함)은 운영자에게만 */
function visibleRows(table) {
  const rows = TABLES[table] ?? [];
  if (table === 'reports') {
    // 관계 (post, comment) 는 select가 붙여 주는 모양 그대로
    return rows.map((r) => ({
      ...r,
      post: r.post_id != null ? TABLES.posts.find((p) => p.id === r.post_id) ?? null : null,
      comment: r.comment_id != null ? TABLES.post_comments.find((c) => c.id === r.comment_id) ?? null : null,
      doc_comment: r.doc_comment_id != null ? withCounter(TABLES.doc_comments.find((c) => c.id === r.doc_comment_id)) : null,
    }));
  }
  if (table === 'notifications') {
    // select가 붙여 주는 관계 (counter, proposal, build.counter, post) — 테스트가 직접 넣은 값이 있으면 그대로
    const counterOf = (id) => {
      const k = TABLES.counters.find((x) => x.id === id);
      return k ? { target_champion: k.target_champion, counter_champion: k.counter_champion, status: k.status } : null;
    };
    // RLS 흉내 (034): 운영자 모드를 끈 동안 운영진 알림은 안 보인다
    return rows.filter((n) => !(operatorModeOffNow() && STAFF_NOTICE_KINDS.includes(n.kind))).map((n) => {
      const p = n.proposal_id != null ? TABLES.edit_proposals?.find((x) => x.id === n.proposal_id) : null;
      const b = n.build_id != null ? TABLES.builds.find((x) => x.id === n.build_id) : null;
      const post = n.post_id != null ? TABLES.posts.find((x) => x.id === n.post_id && (x.status === 'visible' || isStaffNow())) : null;
      return {
        read_at: null,
        ...n,
        counter: n.counter !== undefined ? n.counter : counterOf(n.counter_id),
        proposal: n.proposal !== undefined ? n.proposal : p ? { type: p.type, target_champion: p.target_champion, counter_champion: p.counter_champion } : null,
        // 050: 공개 빌드(또는 내 빌드)만 작성자를 읽을 수 있다 — 숨겨진 남의 빌드는 RLS처럼 null
        build: n.build !== undefined ? n.build : b && (b.status === 'approved' || b.author_id === fakeState.session?.user.id) ? { author_id: b.author_id, author: b.author ? { nickname: b.author.nickname ?? null, influencer: b.author.influencer ?? null } : null, counter: counterOf(b.counter_id) } : null,
        post: n.post !== undefined ? n.post : post ? { title: post.title } : null,
        // 092: 요청 알림의 챔피언 쌍 (092 전 DB면 run이 관계 오류를 낸다)
        ...(fakeState.requestsMissing ? {} : { request: n.request !== undefined ? n.request : requestOf(n.request_id) }),
      };
    });
  }
  if (table === 'build_votes') return rows.map((v) => ({ ...v, builds: { counter_id: TABLES.builds.find((b) => b.id === v.build_id)?.counter_id ?? null } }));
  // 090 RLS 흉내: 내 평가만. builds!inner(counter_id) 관계를 붙여 준다
  if (table === 'build_ratings') {
    const mine = fakeState.session?.user.id;
    return rows.filter((r) => mine && r.user_id === mine)
      .map((r) => ({ ...r, builds: { counter_id: TABLES.builds.find((b) => b.id === r.build_id)?.counter_id ?? null } }));
  }
  // 066 RLS 흉내: 내 저장만 (비로그인은 권한 없음 → run이 오류). builds!inner(counter_id) 관계를 붙여 준다
  if (table === 'build_bookmarks') {
    const mine = fakeState.session?.user.id;
    return rows.filter((r) => mine && r.user_id === mine)
      .map((r) => ({ ...r, builds: { counter_id: TABLES.builds.find((b) => b.id === r.build_id)?.counter_id ?? null } }));
  }
  if (table === 'doc_comments') {
    const all = rows.map(withCounter);
    // RLS 흉내: 숨긴 댓글·숨긴 카운터의 댓글은 운영자에게만
    return isStaffNow() ? all : all.filter((c) => c.status === 'visible' && c.counter?.status === 'approved');
  }
  if (table === 'moderation_log') return isAdminNow() ? rows : [];
  // 061 RLS 흉내: 내가 차단한 줄만 (blocked = select가 붙여 주는 프로필 관계). 비로그인은 권한 없음 → 빈 목록
  if (table === 'user_blocks') {
    const mine = fakeState.session?.user.id;
    return rows.filter((r) => mine && r.blocker_id === mine).map((r) => ({ ...r, blocked: person(r.blocked_id) }));
  }
  if (table === 'title_catalog') return []; // 053: 직접 못 읽음 (화면은 my_title_book)
  // 038: 챔피언 목록이 counters → builds(요약·추천)를 같이 읽는다 (RLS: 공개 빌드는 누구나)
  if (table === 'counters') return rows.map((c) => ({ ...c, builds: TABLES.builds.filter((b) => b.counter_id === c.id) }));
  if (table === 'push_subscriptions' || table === 'push_settings') return rows.filter((r) => r.user_id === fakeState.session?.user.id);
  if (table === 'inquiries') {
    // 032 RLS 흉내: 본인 것 / 운영자는 전부 / 감독관은 계정·탈퇴(account) 빼고. user = 보낸 사람 관계
    const mine = fakeState.session?.user.id;
    return rows
      .filter((r) => r.user_id === mine || isAdminNow() || (roleNow() === 'moderator' && r.category !== 'account'))
      .map((r) => ({ answer: null, answered_at: null, user: r.user ?? person(r.user_id), ...r }));
  }
  if (isStaffNow()) return rows;
  if (table === 'posts') return rows.filter((p) => p.status === 'visible');
  if (table === 'post_comments') {
    return rows.filter((c) => c.status === 'visible' && TABLES.posts.find((p) => p.id === c.post_id)?.status === 'visible');
  }
  return rows;
}

function query(table) {
  let rows = [...visibleRows(table)];
  let single = false;
  let patch = null;
  let inserted = null;
  let upserted = null;
  let removing = false;
  let countOnly = false; // select(cols, { count: 'exact', head: true }) — 줄 없이 개수만
  const logged = { table, kind: 'query' };
  fakeState.queryLog.push(logged);
  const q = {
    select: (cols, opts) => { logged.select = cols; if (opts?.head) countOnly = true; return q; },
    insert: (values) => { inserted = values; return q; },
    upsert: (values, { onConflict } = {}) => { upserted = { values, key: onConflict }; return q; },
    delete: () => { removing = true; return q; },
    update: (values) => { patch = values; return q; },
    // 'builds.counter_id' 같은 관계 조건 (build_votes → builds!inner)
    eq: (col, v) => { rows = rows.filter((r) => col.split('.').reduce((o, k) => o?.[k], r) === v); return q; },
    is: (col, v) => { rows = rows.filter((r) => (r[col] ?? null) === v); return q; },
    in: (col, vs) => { rows = rows.filter((r) => vs.includes(r[col])); return q; },
    lt: (col, v) => { rows = rows.filter((r) => r[col] < v); return q; },
    ilike: (col, pattern) => {
      const word = pattern.replace(/^%|%$/g, '').replace(/\\([\\%_])/g, '$1').toLowerCase();
      rows = rows.filter((r) => (r[col] ?? '').toLowerCase().includes(word));
      return q;
    },
    order: (col, { ascending = true, nullsFirst } = {}) => {
      (logged.order ??= []).push(col);
      const nullLast = nullsFirst === false;
      rows.sort((a, b) => {
        const x = a[col] ?? null;
        const y = b[col] ?? null;
        if (nullLast && (x === null) !== (y === null)) return x === null ? 1 : -1;
        return (x < y ? -1 : x > y ? 1 : 0) * (ascending ? 1 : -1);
      });
      return q;
    },
    maybeSingle: () => { single = true; return q; },
    limit: (n) => { rows = rows.slice(0, n); return q; },
    range: (from, to) => { rows = rows.slice(from, to + 1); return q; }, // PostgREST range (끝 포함)
    then: (ok, fail) => Promise.resolve(run()).then(ok, fail),
  };
  function run() {
    if (fakeState.error) return { data: null, error: { message: fakeState.error } };
    const me = fakeState.session?.user.id;
    // 090 전 DB 흉내: 신뢰도 칸을 읽거나 그 칸으로 줄 세우면 없는 칸 오류, 평가 표는 없음
    if (fakeState.trustMissing) {
      if (table === 'build_ratings') return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.build_ratings' in the schema cache" } };
      const col = /trust_(score|count|rank|sum)/.exec(`${logged.select ?? ''} ${(logged.order ?? []).join(' ')}`);
      if (col) return { data: null, error: { code: '42703', message: `column builds.${col[0]} does not exist` } };
    }
    if (fakeState.requestsMissing && table === 'notifications' && /build_requests/.test(logged.select ?? '')) {
      return { data: null, error: { code: 'PGRST200', message: "Could not find a relationship between 'notifications' and 'build_requests' in the schema cache" } };
    }
    if (table === 'user_blocks') return runBlocks(me);
    if (table === 'build_bookmarks') {
      if (fakeState.bookmarksMissing) return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.build_bookmarks' in the schema cache" } };
      if (!me) return { data: null, error: { code: '42501', message: 'permission denied for table build_bookmarks' } };
      if (removing || inserted || patch || upserted) return { data: null, error: { code: '42501', message: 'permission denied for table build_bookmarks' } };
    }
    if (removing) {
      // RLS 흉내: 보이는(본인) 줄만 지워진다
      TABLES[table] = TABLES[table].filter((r) => !rows.includes(r));
      return { data: null, error: null };
    }
    if (upserted) {
      const { values, key } = upserted;
      if (table === 'push_settings' && fakeState.buildEditsMissing && 'build_edits' in values) {
        return { data: null, error: { code: 'PGRST204', message: "Could not find the 'build_edits' column of 'push_settings' in the schema cache" } };
      }
      if (table === 'push_settings' && fakeState.requestsPushMissing && 'requests' in values) {
        return { data: null, error: { code: 'PGRST204', message: "Could not find the 'requests' column of 'push_settings' in the schema cache" } };
      }
      if (table === 'push_settings' && fakeState.commentsPushMissing && 'comments' in values) {
        return { data: null, error: { code: 'PGRST204', message: "Could not find the 'comments' column of 'push_settings' in the schema cache" } };
      }
      if (values.user_id !== me) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
      const old = TABLES[table].find((r) => r[key] === values[key]);
      if (old) Object.assign(old, values);
      else TABLES[table].push({ ...values });
      return { data: null, error: null };
    }
    if (inserted && table === 'push_subscriptions') {
      if (inserted.user_id !== me) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
      if (TABLES.push_subscriptions.some((r) => r.endpoint === inserted.endpoint)) {
        return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
      }
      fakeState.inserts.push({ table, values: inserted });
      TABLES.push_subscriptions.push({ id: TABLES.push_subscriptions.length + 1, ...inserted });
      return { data: null, error: null };
    }
    if (inserted) {
      // DB 트리거·RLS가 낸 오류 흉내 (예: '이미 등록된 카운터입니다.')
      if (fakeState.insertError) return { data: null, error: { message: fakeState.insertError } };
      fakeState.inserts.push({ table, values: inserted });
      if (table === 'builds') {
        const me = TABLES.profiles.find((p) => p.id === inserted.author_id);
        TABLES.builds.push(build(900 + TABLES.builds.length, me && { nickname: me.nickname, role: me.role, level: me.level, main_title: me.main_title }, {
          ...inserted, status: 'pending', created_at: new Date().toISOString(),
          counter: TABLES.counters.find((c) => c.id === inserted.counter_id) ?? null,
        }));
        return { data: null, error: null };
      }
      const proposer = TABLES.profiles.find((p) => p.id === inserted.proposer_id);
      TABLES[table].push({
        id: 900 + TABLES[table].length, status: 'pending', reject_reason: null, reviewed_at: null,
        created_at: new Date().toISOString(), base_revision_id: null, counter_id: null, ...inserted,
        proposer: proposer && { nickname: proposer.nickname, role: proposer.role, level: proposer.level, main_title: proposer.main_title },
      });
      return { data: null, error: null };
    }
    if (patch) {
      // RLS 흉내: 내 행만 수정 / DB 제약 흉내: 닉네임 중복(대소문자 무시) 금지
      const me = fakeState.session?.user.id;
      rows = rows.filter((r) => r.id === me);
      // 053·054 트리거 흉내: 대표 칭호는 장착할 수 있고 숨김이 아닌 칭호만 (profiles_main_title_equippable, 054부터 한정판도 칭호마다)
      if (patch.main_title && !TABLES.title_catalog.some((c) => c.key === patch.main_title && c.equippable && !c.hidden)) {
        return { data: null, error: { code: '23514', message: '이 칭호는 대표 칭호로 고를 수 없습니다.' } };
      }
      // DB 제약 흉내: 대표 칭호는 내가 가진 칭호만 (profiles_main_title_owned)
      if (patch.main_title && !TABLES.user_titles.some((t) => t.user_id === me && t.title_key === patch.main_title)) {
        return { data: null, error: { code: '23503', message: 'violates foreign key constraint "profiles_main_title_owned"' } };
      }
      if (patch.nickname && hasReservedMark(patch.nickname)) { // 029 트리거 흉내
        return { data: null, error: { code: '23514', message: '닉네임에는 (운)·(감)을 쓸 수 없습니다.' } };
      }
      if (patch.nickname && mimicsInfluencer(patch.nickname)) { // 046 트리거 흉내
        return { data: null, error: { code: '23514', message: '닉네임에는 [장인]·(장인)을 쓸 수 없고, "장인 "으로 시작할 수 없습니다.' } };
      }
      const cur = TABLES[table].find((r) => r.id === me);
      if (patch.nickname && cur?.nickname && patch.nickname !== cur.nickname) { // 046 keep_nickname 흉내
        if (cur.influencer) return { data: null, error: { code: '42501', message: '인증된 장인은 닉네임을 직접 바꿀 수 없습니다. 바꾸려면 [문의하기]로 운영자에게 알려 주세요.' } };
        if (cur.nickname_state === 'pending') return { data: null, error: { code: '42501', message: '장인 인증 신청을 심사하는 동안에는 닉네임을 바꿀 수 없습니다. 신청을 취소하면 바꿀 수 있습니다.' } };
        if (cur.nickname_state === 'yielding') Object.assign(patch, { nickname_state: null, nickname_reset_at: null });
      }
      // 055 check_nickname_key 흉내: 탈퇴한 장인의 닉네임은 30일 동안 (비슷한 닉네임 포함) 못 씀
      if (patch.nickname && cur?.nickname !== patch.nickname && heldNickname(patch.nickname)) {
        return { data: null, error: { code: '23505', message: '최근 탈퇴한 장인의 닉네임이라 지금은 쓸 수 없습니다. 비슷한 닉네임도 쓸 수 없습니다.' } };
      }
      const nick = patch.nickname?.toLowerCase();
      if (nick && TABLES[table].some((r) => r.id !== me && r.nickname?.toLowerCase() === nick)) {
        return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
      }
      rows.forEach((r) => Object.assign(r, patch));
      rows = rows.map((r) => ({ ...r }));
    }
    if (countOnly) return { data: null, count: rows.length, error: null };
    return { data: single ? rows[0] ?? null : rows, error: null };
  }
  // 061 차단 표 흉내: 표 없음(061 전) · 비로그인 거부 · 남의 이름 거부 · 자기 자신(검사) · 운영자 계정(트리거) · 중복(기본 키) · 고치기 권한 없음.
  // 넣으면 트리거처럼 내가 팔로우하던 그 장인 팔로우를 끊는다
  function runBlocks(me) {
    if (fakeState.blocksMissing) {
      return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.user_blocks' in the schema cache" } };
    }
    if (!me) return { data: null, error: { code: '42501', message: 'permission denied for table user_blocks' } };
    if (patch || upserted) return { data: null, error: { code: '42501', message: 'permission denied for table user_blocks' } };
    if (removing) {
      const gone = new Set(rows.map((r) => `${r.blocker_id}|${r.blocked_id}`));
      TABLES.user_blocks = TABLES.user_blocks.filter((r) => !gone.has(`${r.blocker_id}|${r.blocked_id}`));
      return { data: null, error: null };
    }
    if (inserted) {
      const { blocker_id: from, blocked_id: to } = inserted;
      if (from !== me) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy for table "user_blocks"' } };
      if (from === to) return { data: null, error: { code: '23514', message: 'new row for relation "user_blocks" violates check constraint "user_blocks_not_self"' } };
      if (TABLES.profiles.find((p) => p.id === to)?.role === 'admin') return { data: null, error: { code: '42501', message: '운영자 계정은 차단할 수 없습니다.' } };
      if (TABLES.user_blocks.some((r) => r.blocker_id === from && r.blocked_id === to)) {
        return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "user_blocks_pkey"' } };
      }
      fakeState.inserts.push({ table, values: inserted });
      TABLES.user_blocks.push({ blocker_id: from, blocked_id: to, created_at: new Date().toISOString() });
      TABLES.influencer_follows = TABLES.influencer_follows.filter((f) => !(f.follower_id === from && f.influencer_id === to));
      return { data: null, error: null };
    }
    return { data: single ? rows[0] ?? null : rows, error: null };
  }
  return q;
}

/** 061: 이 사람(blocker)이 저 사람(blocked)을 차단했나 — DB 함수 흉내(글 목록·알림)가 쓴다 */
export const fakeBlocked = (blocker, blocked) => TABLES.user_blocks.some((r) => r.blocker_id === blocker && r.blocked_id === blocked);

// Edge Function 흉내: delete-account는 탈퇴하면 세션을 끝낸다. 실패는 fakeState.functionError (DB 문구)
const functions = {
  invoke: async (name, { body, method } = {}) => {
    fakeState.functionCalls.push({ name, body, ...(method ? { method } : {}) });
    if (name === 'web-push' && method === 'GET') return { data: { publicKey: 'BFAKE-test-public-key_only' }, error: null };
    if (fakeState.functionError) {
      const message = fakeState.functionError;
      return { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { json: async () => ({ error: message }) } } };
    }
    if (name === 'delete-account') {
      // 6-65: 진짜 함수처럼 Apple 결과를 돌려준다 (fakeState.deleteApple로 바꿀 수 있음)
      const hasApple = (fakeState.session?.user.identities ?? []).some((i) => i.provider === 'apple');
      const apple = fakeState.deleteApple ?? (body?.appleCode && hasApple ? 'revoked' : hasApple ? 'not_revoked' : 'none');
      fakeWithdraw(fakeState.session?.user.id);
      return { data: { ok: true, apple }, error: null };
    }
    return { data: { ok: true }, error: null };
  },
};

// 055 흉내: 닉네임 비교 키 (진짜 nickname_key는 더 많은 비슷한 글자를 묶는다 - 화면 검사에는 공백/대소문자면 충분)
const holdKey = (name) => String(name ?? '').toLowerCase().replace(/[\s_.-]/g, '');
const heldNickname = (name) => TABLES.nickname_holds.some((h) => h.nickname_key === holdKey(name) && new Date(h.hold_until) > new Date());

// 055 탈퇴 흉내 (withdraw_account_unchecked + withdraw_cleanup + on delete 규칙 중 화면에 보이는 것):
// 장인이면 닉네임 30일 예약, 처리 기록의 대상은 "탈퇴한 이용자"(target_id 비움), 추천/비추천은 누른 사람만 비움(수 유지),
// 장인 신청 기록은 식별 칸을 비우고 상태 withdrawn(처리 전/승인), 프로필/팔로우/링크/칭호는 지움
export function fakeWithdraw(userId) {
  const prof = TABLES.profiles.find((p) => p.id === userId);
  if (!prof) return;
  if (prof.influencer && prof.nickname) {
    TABLES.nickname_holds.push({ nickname_key: holdKey(prof.nickname), hold_until: new Date(Date.now() + 30 * 86400000).toISOString() });
  }
  TABLES.moderation_log.forEach((m) => {
    if (m.target_kind === 'user' && m.target_id === userId) Object.assign(m, { target_id: null, target_nickname: '탈퇴한 이용자' });
  });
  TABLES.build_votes.forEach((v) => { if (v.user_id === userId) v.user_id = null; });
  TABLES.post_votes.forEach((v) => { if (v.user_id === userId) v.user_id = null; });
  TABLES.influencer_applications.forEach((a) => {
    if (a.user_id !== userId) return;
    Object.assign(a, {
      user_id: null, status: ['pending', 'approved'].includes(a.status) ? 'withdrawn' : a.status, nickname: null, old_nickname: null,
      nickname_reverted: null, channel_url: null, official_email: null, riot_id: null, opgg_url: null, review_note: null, revoke_note: null,
    });
  });
  TABLES.influencer_follows = TABLES.influencer_follows.filter((f) => f.follower_id !== userId && f.influencer_id !== userId);
  TABLES.user_blocks = TABLES.user_blocks.filter((r) => r.blocker_id !== userId && r.blocked_id !== userId); // 061 프로필 cascade
  TABLES.ext_links = TABLES.ext_links.filter((l) => l.owner_id !== userId);
  TABLES.user_titles = TABLES.user_titles.filter((t) => t.user_id !== userId);
  TABLES.profiles = TABLES.profiles.filter((p) => p.id !== userId);
}

const auth = {
  // 진짜 supabase-js처럼: code 교환 실패는 던지지 않고 { error }로만 돌려준다
  initialize: async () => ({ error: fakeState.initError }),
  getSession: async () => ({ data: { session: fakeState.session }, error: null }),
  onAuthStateChange: (cb) => {
    fakeState.listeners.add(cb);
    return { data: { subscription: { unsubscribe: () => fakeState.listeners.delete(cb) } } };
  },
  signInWithOAuth: async (args) => { fakeState.oauthCalls.push(args); return { data: {}, error: null }; },
  linkIdentity: async (args) => {
    fakeState.linkCalls.push(args);
    return fakeState.linkError ? { data: null, error: { message: fakeState.linkError } } : { data: {}, error: null };
  },
  // 진짜처럼 user.identities를 돌려준다 (fakeLogin의 user 인자로 넣는다)
  getUserIdentities: async () => ({ data: { identities: fakeState.session?.user.identities ?? [] }, error: null }),
  // 비회원 시작 (020). 진짜처럼 is_anonymous 유저 + 트리거가 is_guest 프로필
  signInAnonymously: async (args) => {
    fakeState.anonCalls.push(args);
    if (fakeState.anonDelay) await fakeState.anonDelay; // 느린 네트워크 흉내
    if (fakeState.anonError) return { data: null, error: { message: fakeState.anonError } };
    fakeGuestLogin('guest-1');
    return { data: { session: fakeState.session }, error: null };
  },
  signOut: async (args) => {
    fakeState.signOutCalls.push(args);
    fakeState.session = null;
    fakeState.listeners.forEach((cb) => cb('SIGNED_OUT', null));
    return { error: null };
  },
};

// 운영자 전용 DB 함수 호출 기록. 오류는 fakeState.rpcError로 흉내 낸다 (예: '운영자만 할 수 있습니다.')
async function rpc(name, args) {
  (fakeState.rpcLog ??= []).push(name);
  if (name === 'set_build_difficulty') {
    // 071: 로그인 + 닉네임 → 작성자 본인만(숨긴 빌드도) → null 또는 0.5~5.0의 0.5 단위. difficulty 칸만 바꾼다 (version·updated_at·수정 기록·알림 그대로)
    fakeState.rpcCalls.push({ name, args });
    const uid = fakeState.session?.user?.id;
    if (!uid) return { data: null, error: { code: '42501', message: '로그인이 필요합니다.' } };
    if (fakeState.difficultyError) return { data: null, error: { code: 'P0001', message: fakeState.difficultyError } };
    const b = TABLES.builds.find((x) => x.id === args.p_build);
    if (!b || b.author_id !== uid) return { data: null, error: { code: '42501', message: '내가 만든 빌드에만 난이도를 정할 수 있습니다.' } };
    const d = args.p_difficulty;
    if (d != null && !(Number(d) >= 0.5 && Number(d) <= 5 && Math.round(Number(d) * 2) === Number(d) * 2)) {
      return { data: null, error: { code: '22023', message: '난이도는 0.5부터 5.0까지 0.5 단위로 골라 주세요.' } };
    }
    b.difficulty = d ?? null;
    return { data: { build_id: b.id, difficulty: b.difficulty }, error: null };
  }
  if (name === 'build_difficulties') {
    // 071: 읽을 수 있는 빌드의 별점만 { id: 별점 } (비어 있는 것은 키 없음, 한 번에 200개까지). 공개 빌드 + 내 빌드
    (fakeState.difficultyReads ??= []).push([...args.p_ids]);
    if (fakeState.difficultiesError) return { data: null, error: { code: 'P0001', message: fakeState.difficultiesError } };
    if (args.p_ids.length > 200) return { data: null, error: { code: '22023', message: '별점은 한 번에 200개까지 불러올 수 있습니다.' } };
    const uid = fakeState.session?.user?.id;
    const out = {};
    for (const id of args.p_ids) {
      const b = TABLES.builds.find((x) => x.id === id);
      if (b && b.difficulty != null && (b.status === 'approved' || b.author_id === uid)) out[id] = b.difficulty;
    }
    return { data: out, error: null };
  }
  if (name === 'my_restriction') {
    // 068: 띠가 로그인 확인 뒤 알아서 부르는 것이라 queryLog·rpcCalls에는 넣지 않는다 (요청 수 검사에 영향 없게).
    // fakeState.restriction = { id, reason, ends_at } 또는 null, fakeState.restrictionsMissing = 068 전 DB
    if (fakeState.restrictionsMissing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.my_restriction without parameters in the schema cache' } };
    const r = fakeState.restriction;
    return { data: r ? { ...r, message: `활동이 제한된 상태입니다. ${r.ends_at}에 풀립니다. 사유: ${r.reason}` } : null, error: null };
  }
  if (name === 'my_warnings') {
    // 069: 안내 상자가 알아서 부르는 것이라 queryLog·rpcCalls에는 넣지 않는다
    if (fakeState.warningsMissing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.my_warnings without parameters in the schema cache' } };
    const me = fakeState.session?.user?.id;
    return {
      data: TABLES.user_warnings.filter((w) => w.user_id === me && !w.acked_at).sort((a, b) => a.id - b.id)
        .map(({ id, memo, created_at }) => ({ id, memo, created_at })),
      error: null,
    };
  }
  if (name === 'champion_counters_page') {
    // 082: 공개 상대법을 sort_order → id 순, p_counters 필터, 쪽. 맨 앞 빌드는 화면 규칙(withTopBuild)과 같게, 차단한 사람 빌드 제외.
    // 챔피언 화면이 알아서 부르는 것이라 rpcCalls·queryLog에는 넣지 않고 counterPageCalls에 남긴다.
    // fakeState.counterPageMissing = 082 전 DB, counterPageError = 그 밖의 실패
    (fakeState.counterPageCalls ??= []).push(structuredClone(args));
    if (fakeState.counterPageMissing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.champion_counters_page in the schema cache' } };
    if (fakeState.counterPageError) return { data: null, error: { code: 'P0001', message: fakeState.counterPageError } };
    if (fakeState.error) return { data: null, error: { message: fakeState.error } };
    const me = fakeState.session?.user?.id;
    const blocked = new Set(TABLES.user_blocks.filter((k) => k.blocker_id === me).map((k) => k.blocked_id));
    const all = TABLES.counters.filter((c) => c.target_champion === args.p_champion && c.status === 'approved')
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id).map((c, i) => ({ c, rank: i + 1 }));
    const hit = args.p_counters == null ? all : all.filter((x) => args.p_counters.includes(x.c.counter_champion));
    const size = args.p_size ?? 20;
    const pg = Math.max(1, args.p_page ?? 1);
    return {
      data: structuredClone({
        total: hit.length, page: pg, size,
        items: hit.slice((pg - 1) * size, pg * size).map(({ c, rank }) => {
          const doc = Array.isArray(c.matchup_docs) ? c.matchup_docs[0] : c.matchup_docs;
          const inf = (b) => !!(Array.isArray(b.author) ? b.author[0] : b.author)?.influencer;
          const top = TABLES.builds.filter((b) => b.counter_id === c.id && b.status === 'approved' && !blocked.has(b.author_id))
            .sort(compareTrust)[0] ?? null; // 090: 신뢰도순 (장인 먼저 없음)
          return {
            id: c.id, counter_champion: c.counter_champion, rank, summary: top?.summary || doc?.summary || '',
            top_build_id: top?.id ?? null, top_influencer: !!top && inf(top),
          };
        }),
      }),
      error: null,
    };
  }
  if (name === 'all_builds_page') {
    // 085: 공개 빌드(빌드·상대법 approved)를 추천순(장인 → 추천 → 최신 → id) 또는 최신순(최신 → id)으로 쪽 나누기.
    // 차단한 사람 빌드는 빼고 hidden에 센다. 너무 큰 쪽은 마지막 쪽. author는 장인일 때만, author_id는 없음.
    // /builds가 알아서 부르는 것이라 rpcCalls·queryLog에는 넣지 않고 allBuildsCalls에 남긴다.
    // fakeState.allBuildsMissing = 085 전 DB, allBuildsError = 그 밖의 실패
    const me = fakeState.session?.user?.id ?? null;
    (fakeState.allBuildsCalls ??= []).push({ ...structuredClone(args), me });
    if (fakeState.allBuildsDelay) await fakeState.allBuildsDelay; // 느린 응답 흉내 (받는 동안 화면)
    if (fakeState.allBuildsMissing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.all_builds_page(p_page, p_size, p_sort) in the schema cache' } };
    if (fakeState.allBuildsError) return { data: null, error: { code: 'P0001', message: fakeState.allBuildsError } };
    if (fakeState.error) return { data: null, error: { message: fakeState.error } };
    const blocked = new Set(TABLES.user_blocks.filter((k) => k.blocker_id === me).map((k) => k.blocked_id));
    const au = (b) => (Array.isArray(b.author) ? b.author[0] : b.author) ?? null;
    const counterOf = (b) => (Array.isArray(b.counter) ? b.counter[0] : b.counter) ?? TABLES.counters.find((c) => c.id === b.counter_id);
    const pub = TABLES.builds.filter((b) => b.status === 'approved' && counterOf(b)?.status === 'approved');
    const shown = pub.filter((b) => !(b.author_id && blocked.has(b.author_id)));
    const rec = args.p_sort !== 'recent';
    const t = (b) => Date.parse(b.created_at) || 0;
    // 091: 추천순 = 장인 빌드 먼저 → 신뢰도순(정렬 점수 → 평가 없음은 뒤 → 최신 → id) / 최신순 — 장인 먼저 없음
    const inf = (b) => (au(b)?.influencer ? 1 : 0);
    shown.sort((a, b) => (rec ? inf(b) - inf(a) || compareTrust(a, b) : 0) || t(b) - t(a) || b.id - a.id);
    const size = Math.min(Math.max(args.p_size ?? 20, 1), 100);
    const pages = Math.max(1, Math.ceil(shown.length / size));
    const pg = Math.min(Math.max(args.p_page ?? 1, 1), pages);
    return {
      data: structuredClone({
        total: pub.length, hidden: pub.length - shown.length, page: pg, pages, size,
        items: shown.slice((pg - 1) * size, pg * size).map((b) => {
          const a = au(b);
          const c = counterOf(b);
          return {
            id: b.id, name: b.name ?? null, seq: b.seq ?? null, max_skill: b.max_skill ?? null, up: b.up_count ?? 0, difficulty: b.difficulty ?? null,
            ...(fakeState.trustMissing ? {} : { trust: b.trust_score ?? null }),
            created_at: b.created_at, target: c.target_champion, mine: c.counter_champion,
            author: a?.influencer ? { influencer: a.influencer, nickname: a.nickname ?? null, photo_path: a.photo_path ?? null } : null,
          };
        }),
      }),
      error: null,
    };
  }
  fakeState.queryLog.push({ table: name, kind: 'rpc' });
  if (name === 'register_device_push_token' || name === 'unregister_device_push_token') {
    // 072: (platform, token) 한 줄, 다른 계정이 등록하면 소유자가 바뀐다. 본인 것만 지운다
    const me = fakeState.session?.user?.id;
    if (!me) return { data: null, error: { code: '42501', message: '로그인이 필요합니다.' } };
    fakeState.rpcCalls.push({ name, args });
    if (fakeState.rpcError) return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode } };
    const rows = (fakeState.deviceTokens ??= []);
    if (name === 'unregister_device_push_token') {
      const i = rows.findIndex((r) => r.token === args.p_token && r.user_id === me);
      if (i < 0) return { data: false, error: null };
      rows.splice(i, 1);
      return { data: true, error: null };
    }
    const old = rows.find((r) => r.platform === args.p_platform && r.token === args.p_token);
    if (old) Object.assign(old, { user_id: me, app_version: args.p_app_version });
    else rows.push({ user_id: me, platform: args.p_platform, token: args.p_token, app_version: args.p_app_version });
    return { data: { platform: args.p_platform, devices: rows.filter((r) => r.user_id === me).length }, error: null };
  }
  if (['warn_user', 'ack_warning', 'admin_member_warnings'].includes(name)) {
    if (fakeState.warningsMissing) return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name} in the schema cache` } };
    const rows = TABLES.user_warnings;
    if (name === 'ack_warning') {
      fakeState.rpcCalls.push({ name, args });
      if (fakeState.rpcError) return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode } };
      const w = rows.find((x) => x.id === args.p_id && x.user_id === fakeState.session?.user?.id);
      if (!w) return { data: null, error: { message: '경고를 찾지 못했습니다.', code: 'P0002' } };
      if (!w.acked_at) Object.assign(w, { acked_at: new Date().toISOString(), notice_read_at: w.notice_read_at ?? new Date().toISOString() });
      return { data: { id: w.id, acked_at: w.acked_at }, error: null };
    }
    if (!isAdminNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
    if (name === 'admin_member_warnings') {
      return {
        data: rows.filter((w) => w.user_id === args.p_user).sort((a, b) => b.id - a.id).map((w) => ({
          ...w, state: w.acked_at ? 'acked' : w.notice_read_at ? 'read' : 'unread',
        })),
        error: null,
      };
    }
    fakeState.rpcCalls.push({ name, args });
    if (fakeState.rpcError) return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode } };
    const target = TABLES.profiles.find((x) => x.id === args.p_user);
    if (target?.role === 'admin') return { data: null, error: { message: '운영자에게는 경고를 보낼 수 없습니다.', code: '42501' } };
    const active = TABLES.user_restrictions.find((r) => r.user_id === args.p_user && !r.lifted_at && Date.parse(r.ends_at) > Date.now());
    const id = rows.length + 1;
    rows.push({ id, user_id: args.p_user, memo: args.p_memo, created_at: new Date().toISOString(), created_by: '운영자', restriction_id: active?.id ?? null, notice_read_at: null, acked_at: null });
    return { data: { id, restriction_id: active?.id ?? null }, error: null };
  }
  if (['restrict_user', 'lift_restriction', 'admin_member_restrictions'].includes(name)) {
    if (fakeState.restrictionsMissing) return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name} in the schema cache` } };
    if (!isAdminNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
    if (name !== 'admin_member_restrictions') fakeState.rpcCalls.push({ name, args });
    if (fakeState.rpcError && name !== 'admin_member_restrictions') return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode } };
    const rows = TABLES.user_restrictions;
    if (name === 'admin_member_restrictions') {
      const now = Date.now();
      return {
        data: rows.filter((r) => r.user_id === args.p_user).sort((a, b) => b.id - a.id).map((r) => ({
          ...r, state: r.lifted_at ? 'lifted' : Date.parse(r.ends_at) <= now ? 'ended' : 'active',
        })),
        error: null,
      };
    }
    if (name === 'restrict_user') {
      const target = TABLES.profiles.find((x) => x.id === args.p_user);
      if (target?.role === 'moderator') return { data: null, error: { message: '감독관에게는 활동 제한을 걸 수 없습니다. 먼저 감독관에서 해제해 주세요.', code: '42501' } };
      if (rows.some((r) => r.user_id === args.p_user && !r.lifted_at && Date.parse(r.ends_at) > Date.now())) {
        return { data: null, error: { message: '이미 활동 제한 중입니다. 기간을 바꾸려면 먼저 해제한 뒤 다시 걸어 주세요.', code: 'TL409' } };
      }
      const id = rows.length + 1;
      const ends = new Date(Date.now() + args.p_days * 86400000).toISOString();
      rows.push({ id, user_id: args.p_user, reason: args.p_reason, days: args.p_days, starts_at: new Date().toISOString(), ends_at: ends, created_by: '운영자', lifted_at: null, lifted_by: null, lift_note: null });
      return { data: { id, ends_at: ends }, error: null };
    }
    const row = rows.find((r) => r.id === args.p_id);
    Object.assign(row, { lifted_at: new Date().toISOString(), lifted_by: '운영자', lift_note: args.p_note });
    return { data: null, error: null };
  }
  if (name === 'hide_counts') {
    // 운영자 신고 목록이 알아서 부르는 것이라 rpcCalls에는 넣지 않는다. fakeState.hideCounts = { 작성자id: 횟수 }
    if (!isStaffNow()) return { data: null, error: { message: '운영진만 할 수 있습니다.', code: '42501' } };
    return { data: { days: 90, counts: Object.fromEntries(args.p_users.map((u) => [u, fakeState.hideCounts[u] ?? 0])) }, error: null };
  }
  if (name === 'open_reports_for_moderator') {
    // 030: 신고자는 빼고, 감독관이 처리할 수 있는 것만 (테스트는 reports 표 그대로 넣는다)
    if (!isStaffNow()) return { data: null, error: { message: '운영진만 할 수 있습니다.', code: '42501' } };
    fakeState.moderatorReportsAsked = true;
    return { data: visibleRows('reports').filter((r) => r.status === 'open').map((r) => ({ ...r, reporter_id: null, reporter: null })), error: null };
  }
  if (['start_proposal_review', 'end_proposal_review', 'proposal_reviewers'].includes(name)) {
    // 031 "검토 중" 표시: 화면이 알아서 부르는 것이라 rpcCalls에는 넣지 않고 reviewCalls에 남긴다.
    // fakeState.reviewers = { 제안id: [{ nickname, role, started_at }] } (나 말고 검토 중인 사람)
    if (!isStaffNow()) return { data: null, error: { message: '운영진만 할 수 있습니다.', code: '42501' } };
    fakeState.reviewCalls.push({ name, args });
    if (name === 'start_proposal_review') return { data: fakeState.reviewers[args.p_id] ?? [], error: null };
    if (name === 'proposal_reviewers') {
      return { data: Object.fromEntries(args.p_ids.filter((id) => fakeState.reviewers[id]?.length).map((id) => [String(id), fakeState.reviewers[id]])), error: null };
    }
    return { data: null, error: null };
  }
  if (name === 'admin_pending_counts') {
    // 033: 메뉴가 열릴 때 알아서 부르는 것이라 rpcCalls에는 넣지 않는다. fakeState.pendingCounts = { proposals, builds, inquiries } (없으면 0)
    if (!isStaffNow()) return { data: null, error: { message: '운영진만 할 수 있습니다.', code: '42501' } };
    fakeState.pendingCountsAsked += 1;
    if (fakeState.pendingCounts === 'error') return { data: null, error: { message: 'function admin_pending_counts() does not exist', code: '42883' } };
    return { data: { proposals: 0, builds: 0, inquiries: 0, wiki_reports: 0, influencers: 0, ...fakeState.pendingCounts }, error: null };
  }
  if (['admin_member_stats', 'admin_search_members', 'admin_member_info', 'admin_member_list', 'admin_member_detail', 'admin_deleted_writings', 'admin_new_members', 'admin_member_activity'].includes(name)) {
    // 036: 운영자 전용 (감독관·일반 회원·운영자 모드 끈 운영자는 거부). 화면이 알아서 부르는 것이라 rpcCalls에는 넣지 않는다.
    // fakeState.memberStats = 숫자들, fakeState.members = 프로필 줄들 (검색은 부분 일치, 최대 10명), fakeState.memberInfo = { id: 정보 }
    if (!isAdminNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
    fakeState.memberCalls.push({ name, args });
    if (name === 'admin_member_stats') return { data: fakeState.memberStats, error: null };
    if (name === 'admin_search_members') {
      const q = args.p_query.trim().toLowerCase();
      return { data: fakeState.members.filter((m) => m.nickname.toLowerCase().includes(q)).slice(0, 10), error: null };
    }
    if (name === 'admin_member_list') {
      // 042: 최근 가입 순 (fakeState.members 순서가 아니라 created_at), 닉네임 부분 일치, 역할 거르기, 쪽 나누기
      const q = (args.p_query ?? '').trim().toLowerCase();
      const source = fakeState.members.length ? fakeState.members
        : TABLES.profiles.filter((m) => m.nickname).map((m) => ({ ...m, is_guest: !!m.is_guest, created_at: m.created_at ?? '2026-01-01T00:00:00Z' }));
      const roleOk = (m) => !args.p_role || (args.p_role === 'general' ? m.role === 'user' && !m.is_guest : m.role === args.p_role); // 087: general = 일반 회원만
      const all = source.filter((m) => m.nickname.toLowerCase().includes(q) && roleOk(m))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const size = Math.min(args.p_size ?? 20, 50);
      const page = args.p_page ?? 1;
      return { data: { total: all.length, page, size, members: all.slice((page - 1) * size, page * size) }, error: null };
    }
    if (name === 'admin_new_members') {
      // 046: fakeState.newMembers = 신규 가입자 줄들 (DB처럼 최근 가입 순으로 돌려준다)
      const all = [...(fakeState.newMembers ?? [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const size = Math.min(args.p_size ?? 20, 50);
      const page = args.p_page ?? 1;
      return { data: { total: all.length, hours: args.p_hours ?? 24, page, size, members: all.slice((page - 1) * size, page * size) }, error: null };
    }
    if (name === 'admin_member_detail') {
      // 테스트가 넣은 값이 없으면 프로필 표에서 간단히 만든다 (감독관 지정 뒤 다시 읽으면 바뀐 등급이 보인다)
      const p = TABLES.profiles.find((x) => x.id === args.p_user);
      if (!fakeState.memberDetail[args.p_user] && p) {
        return { data: { info: { providers: ['google'], titles: [], posts: 0, comments: 0, matchups: 0, builds: 0, xp: 0, created_at: '2026-11-01T00:00:00Z', is_guest: false, ...p }, posts: [], comments: [], edited_builds: [], moderation: [] }, error: null };
      }
      const d = fakeState.memberDetail[args.p_user];
      if (!d) return { data: null, error: { message: '회원을 찾지 못했습니다.', code: 'P0002' } };
      return { data: d, error: null };
    }
    if (name === 'admin_member_activity') {
      // 089: fakeState.memberActivity = { 회원 id: { posts: [...], comments: [...], matchups: [...], builds: [...] } } (최신순으로 넣는다), 20개씩
      if (fakeState.memberActivity === 'missing') return { data: null, error: { message: 'Could not find the function public.admin_member_activity', code: 'PGRST202' } };
      const all = fakeState.memberActivity?.[args.p_user]?.[args.p_kind] ?? [];
      const off = args.p_offset ?? 0;
      const lim = args.p_limit ?? 20;
      return { data: { rows: all.slice(off, off + lim), more: all.length > off + lim }, error: null };
    }
    if (name === 'admin_deleted_writings') {
      return { data: fakeState.deletedWritings[args.p_user] ?? { keep_days: 365, posts: [], comments: [], doc_comments: [] }, error: null };
    }
    return { data: fakeState.memberInfo[args.p_user], error: null };
  }
  if (name === 'media_upload_problem') return { data: fakeState.mediaProblem, error: null }; // 화면이 알아서 묻는 것
  if (name === 'media_usage') {
    if (!isAdminNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
    return { data: fakeState.mediaUsage, error: null };
  }
  if (name === 'touch_last_seen') {
    fakeState.touched += 1; // 화면이 알아서 부르는 것이라 rpcCalls에는 넣지 않는다
    return { data: null, error: null };
  }
  if (name === 'admin_build_revisions') {
    // 043 운영자 빌드 수정 기록: fakeState.buildRevisions = { 빌드id: { build, revisions } } (화면이 알아서 부르는 것이라 rpcCalls에 넣지 않는다)
    if (!isAdminNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
    const d = fakeState.buildRevisions[args.p_build];
    if (!d) return { data: null, error: { message: '빌드를 찾지 못했습니다.', code: 'P0002' } };
    const lim = args.p_limit ?? 20;
    const rest = [...d.revisions].sort((a, b) => b.id - a.id).filter((r) => args.p_before == null || r.id < args.p_before);
    return { data: structuredClone({ build: d.build, revisions: rest.slice(0, lim), has_more: rest.length > lim, keep_days: 365 }), error: null };
  }
  // 043: 목록은 화면이 알아서 부르는 것이라 rpcCalls에 넣지 않는다 (보내기·처리만 남긴다)
  if (['report_wiki', 'staff_wiki_reports', 'handle_wiki_report'].includes(name)) return wikiReportRpc(name, args);
  if (INFLUENCER_RPCS.includes(name)) return influencerRpc(name, args);
  if (LINK_RPCS.includes(name)) return linkRpc(name, args);
  if (PHOTO_RPCS.includes(name)) return photoRpc(name, args);
  if (FOLLOW_RPCS.includes(name)) return followRpc(name, args);
  if (TITLE_RPCS.includes(name)) return titleRpc(name, args);
  if (REQUEST_RPCS.includes(name)) return requestRpc(name, args);
  fakeState.rpcCalls.push({ name, args });
  if (fakeState.rpcError) return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode ?? '42501' } };
  if (name === 'mark_all_notifications_read') {
    // DB 함수처럼 내 것 중 p_upto 번호까지 한 번에, 처리한 시각을 돌려준다 (운영자 모드를 끈 동안 운영진 알림은 그대로, 034)
    const me = fakeState.session?.user.id;
    const t = new Date().toISOString();
    TABLES.notifications
      .filter((n) => n.user_id === me && !n.read_at && n.id <= args.p_upto && !(operatorModeOffNow() && STAFF_NOTICE_KINDS.includes(n.kind)))
      .forEach((n) => { n.read_at = t; });
    return { data: t, error: null };
  }
  if (name === 'mark_notifications_read') {
    // DB 함수처럼 내 것만 읽음 처리
    const me = fakeState.session?.user.id;
    const mine = TABLES.notifications.filter((n) => args.p_ids.includes(n.id) && n.user_id === me && !n.read_at);
    mine.forEach((n) => { n.read_at = new Date().toISOString(); });
    return { data: mine.length, error: null };
  }
  if (name === 'revert_build') {
    // 043 되돌리기: 운영자만, 본 버전이 다르면 TL412, 지금과 같으면 거부. 되돌린 기록을 맨 앞에 더하고 버전 +1
    if (!isAdminNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
    const d = fakeState.buildRevisions[args.p_build];
    if (args.p_version !== d.build.version) return { data: null, error: { message: '다른 분이 먼저 수정했습니다. 최신 내용을 확인해 주세요.', code: 'TL412' } };
    const rv = d.revisions.find((r) => r.id === args.p_revision);
    if (JSON.stringify(rv.after) === JSON.stringify(d.build.current)) return { data: null, error: { message: '지금 내용과 같습니다.', code: '23514' } };
    const me = meNow();
    const version = d.build.version + 1;
    d.revisions.push({
      id: Math.max(...d.revisions.map((r) => r.id)) + 1, kind: 'revert', version, revert_of: rv.id, created_at: new Date().toISOString(),
      editor: { id: me.id, nickname: me.nickname, role: me.role, is_guest: false, level: me.level, main_title: me.main_title }, before: d.build.current, after: rv.after,
    });
    Object.assign(d.build, { version, current: rv.after });
    return { data: { version, removed_contributors: fakeState.revertRemoved ?? 0 }, error: null };
  }
  if (name === 'set_operator_mode') {
    // 034: 운영자 본인만 (모드를 꺼도 role은 그대로라 다시 켤 수 있다)
    const me = meNow();
    if (me?.role !== 'admin') return { data: null, error: { message: '운영자 계정만 운영자 모드를 바꿀 수 있습니다.', code: '42501' } };
    me.operator_mode = args.p_on;
    return { data: args.p_on, error: null };
  }
  if (name === 'set_moderator') {
    if (!isAdminNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
    const u = TABLES.profiles.find((x) => x.id === args.p_user);
    u.role = args.p_on ? 'moderator' : 'user';
    TABLES.moderation_log.unshift({
      id: TABLES.moderation_log.length + 1, actor_nickname: '영자', actor_role: 'admin', action: args.p_on ? 'grant_moderator' : 'revoke_moderator',
      target_kind: 'user', target_id: u.id, target_nickname: u.nickname, note: args.p_note, created_at: new Date().toISOString(),
    });
    return { data: null, error: null };
  }
  if (name === 'set_item_prices') {
    if (!args.p_kinds) return { data: null, error: { message: '아이템 종류가 없습니다.', code: '23514' } };
    TABLES.item_prices = Object.entries(args.p_prices).map(([id, gold]) => ({ id, gold, kind: args.p_kinds[id], patch: args.p_patch }));
    return { data: TABLES.item_prices.length, error: null };
  }
  if (name === 'add_offmeta') {
    TABLES.offmeta_champions.push({ champion_id: args.p_champion, created_at: new Date().toISOString() });
    return { data: null, error: null };
  }
  if (name === 'remove_offmeta') {
    TABLES.offmeta_champions = TABLES.offmeta_champions.filter((o) => o.champion_id !== args.p_champion);
    return { data: null, error: null };
  }
  if (name === 'create_inquiry') {
    // DB 검사(하루 3건·글자 수)는 inquiry_test.sql에서 — 여기서는 화면 흐름만. 오류는 fakeState.rpcError
    const id = 1000 + TABLES.inquiries.length;
    TABLES.inquiries.push({ id, user_id: fakeState.session.user.id, category: args.p_category, body: args.p_body.trim(), created_at: new Date().toISOString() });
    return { data: id, error: null };
  }
  if (name === 'delete_my_inquiry') {
    TABLES.inquiries = TABLES.inquiries.filter((r) => !(r.id === args.p_id && r.user_id === fakeState.session?.user.id));
    return { data: null, error: null };
  }
  if (name === 'answer_inquiry' || name === 'set_inquiry_category') {
    const row = TABLES.inquiries.find((r) => r.id === args.p_id);
    if (!isStaffNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
    if (name === 'set_inquiry_category' && !isAdminNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
    if (name === 'answer_inquiry') {
      if (row.answer) return { data: null, error: { message: '이미 다른 분이 처리했습니다.', code: 'TL409' } };
      if (row.category === 'account' && !isAdminNow()) return { data: null, error: { message: '"계정·탈퇴" 문의는 운영자만 답변할 수 있습니다.', code: '42501' } };
      Object.assign(row, { answer: args.p_answer, answered_at: new Date().toISOString() });
    } else {
      row.category = args.p_category;
    }
    return { data: null, error: null };
  }
  const board = boardRpc(name, args);
  if (board) return board;
  const wiki = wikiRpc(name, args);
  if (wiki) return wiki;
  // 080 내 챔피언: DB 함수처럼 (로그인만 - 비회원 가능, 활동 제한이면 거부, 없는 챔피언 거부, 10개 한도 TL413, 중복 등록·없는 것 해제는 그대로 성공)
  if (['set_my_champion', 'unselect_my_champion', 'my_champions', 'my_champion_builds'].includes(name)) {
    fakeState.rpcCalls.push({ name, args });
    // 081 전 DB: unselect_my_champion만 없음 (fakeState.unselectMissing)
    if (name === 'unselect_my_champion' && (fakeState.myChampionsMissing || fakeState.unselectMissing)) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.unselect_my_champion in the schema cache' } };
    if (fakeState.myChampionsMissing) return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name} in the schema cache` } };
    const me = fakeState.session?.user.id;
    if (!me) return { data: null, error: { code: '42501', message: '로그인해 주세요.' } };
    const mineRows = () => TABLES.user_champions.filter((r) => r.user_id === me)
      .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)) || x.champion.localeCompare(y.champion));
    if (name === 'unselect_my_champion') { // 081: 해제만, 활동 제한 검사 없음(허용 목록)
      const c = args.p_champion;
      if (!/^[A-Za-z]{1,30}$/.test(c ?? '')) return { data: null, error: { code: '22023', message: '없는 챔피언입니다. 다시 골라 주세요.' } };
      TABLES.user_champions = TABLES.user_champions.filter((r) => !(r.user_id === me && r.champion === c));
      return { data: { champion: c, selected: false, count: mineRows().length, limit: 10 }, error: null };
    }
    if (name === 'set_my_champion') {
      if (fakeState.restriction) return { data: null, error: { code: 'TL423', message: fakeState.restriction.message ?? '활동이 제한된 상태입니다.' } };
      const c = args.p_champion;
      if (!/^[A-Za-z]{1,30}$/.test(c ?? '') || (fakeState.unknownChampions ?? []).includes(c)) return { data: null, error: { code: '22023', message: '없는 챔피언입니다. 다시 골라 주세요.' } };
      const has = mineRows().some((r) => r.champion === c);
      if (!args.p_selected) TABLES.user_champions = TABLES.user_champions.filter((r) => !(r.user_id === me && r.champion === c));
      else if (!has) {
        if (mineRows().length >= 10) return { data: null, error: { code: 'TL413', message: '최대 10개까지 선택할 수 있습니다. 하나를 해제한 뒤 선택해 주세요.' } };
        TABLES.user_champions.push({ user_id: me, champion: c, created_at: new Date(Date.now() + TABLES.user_champions.length).toISOString() });
      }
      return { data: { champion: c, selected: !!args.p_selected, count: mineRows().length, limit: 10 }, error: null };
    }
    if (name === 'my_champions') return { data: { limit: 10, items: mineRows().map((r) => r.champion) }, error: null };
    // my_champion_builds: 공개(빌드·상대법 approved) · 내 챔피언 쪽 · 차단한 사람 제외, /builds 추천순(장인 → 추천 → 최신 → id), 20개씩
    const mine = new Set(mineRows().filter((r) => args.p_champion == null || r.champion === args.p_champion).map((r) => r.champion));
    const counterOf = (b) => b.counter ?? (TABLES.counters ?? []).find((k) => k.id === b.counter_id);
    const authorOf = (b) => (Array.isArray(b.author) ? b.author[0] : b.author) ?? null;
    const pub = TABLES.builds.filter((b) => b.status === 'approved' && counterOf(b)?.status === 'approved' && mine.has(counterOf(b).counter_champion));
    const blockedIds = new Set(TABLES.user_blocks.filter((k) => k.blocker_id === me).map((k) => k.blocked_id));
    const shown = pub.filter((b) => !blockedIds.has(b.author_id)).sort(compareTrust); // 090 신뢰도순
    const pg = Math.max(1, Number(args.p_page) || 1);
    return {
      data: structuredClone({
        total: shown.length, blocked: pub.length - shown.length, page: pg, size: 20,
        items: shown.slice((pg - 1) * 20, pg * 20).map((b) => {
          const a = authorOf(b);
          const c = counterOf(b);
          return {
            id: b.id, name: b.name ?? null, seq: b.seq ?? null, max_skill: b.max_skill ?? null, up: b.up_count ?? 0, created_at: b.created_at ?? null,
            ...(fakeState.trustMissing ? {} : { trust: b.trust_score ?? null }),
            author_id: b.author_id ?? null, author: a ? { influencer: a.influencer ?? null, nickname: a.nickname ?? null, photo_path: a.photo_path ?? null } : null,
            target: c.target_champion, mine: c.counter_champion,
          };
        }),
      }),
      error: null,
    };
  }
  // 066 빌드 저장: DB 함수처럼 (로그인 → 닉네임 → 공개 빌드 → 500개 한도, 이미 저장했으면 그대로)
  if (['save_build', 'unsave_build', 'my_saved_builds'].includes(name)) {
    fakeState.rpcCalls.push({ name, args });
    if (fakeState.bookmarksMissing) return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name} in the schema cache` } };
    const me = fakeState.session?.user.id;
    if (!me) return { data: null, error: { code: '42501', message: '로그인이 필요합니다.' } };
    const mineRows = () => TABLES.build_bookmarks.filter((r) => r.user_id === me);
    if (name === 'unsave_build') {
      TABLES.build_bookmarks = TABLES.build_bookmarks.filter((r) => !(r.user_id === me && r.build_id === args.p_build));
      return { data: { saved: false, count: mineRows().length }, error: null };
    }
    if (name === 'my_saved_builds') {
      const all = mineRows().slice().sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)) || y.build_id - x.build_id);
      const items = all.map((r) => {
        const b = TABLES.builds.find((x) => x.id === r.build_id);
        const c = b && (b.counter ?? (TABLES.counters ?? []).find((k) => k.id === b.counter_id));
        if (!b || b.status !== 'approved' || c?.status !== 'approved') return null;
        const author = Array.isArray(b.author) ? b.author[0] : b.author;
        return {
          id: b.id, name: b.name ?? null, seq: b.seq ?? null, max_skill: b.max_skill ?? null, up: b.up_count ?? 0, created_at: b.created_at ?? null,
          ...(fakeState.trustMissing ? {} : { trust: b.trust_score ?? null }),
          author_id: b.author_id ?? null, influencer: author?.influencer ?? null, target: c.target_champion, mine: c.counter_champion, saved_at: r.created_at,
        };
      }).filter(Boolean);
      return { data: { total: all.length, hidden: all.length - items.length, limit: 500, items }, error: null };
    }
    if (!TABLES.profiles.find((p) => p.id === me)?.nickname) return { data: null, error: { code: '42501', message: '닉네임을 정한 뒤에 저장할 수 있습니다.' } };
    const b = TABLES.builds.find((x) => x.id === args.p_build);
    const c = b && (b.counter ?? (TABLES.counters ?? []).find((k) => k.id === b.counter_id));
    if (!b || b.status !== 'approved' || c?.status !== 'approved') return { data: null, error: { code: '23514', message: '공개된 빌드만 저장할 수 있습니다.' } };
    if (mineRows().some((r) => r.build_id === b.id)) return { data: { saved: true, count: mineRows().length }, error: null };
    if (mineRows().length >= 500) return { data: null, error: { code: '23514', message: '저장은 500개까지 할 수 있습니다. 안 보는 빌드를 해제해 주세요.' } };
    TABLES.build_bookmarks.push({ user_id: me, build_id: b.id, created_at: new Date(Date.now() + TABLES.build_bookmarks.length).toISOString() });
    return { data: { saved: true, count: mineRows().length }, error: null };
  }
  if (name === 'rate_build') {
    // 090 rate_build 흉내: 로그인 → 비회원 → 닉네임 → 0~100 → 공개 빌드 → 내 빌드 아님. 한 사람 한 빌드 한 줄(다시 매기면 고침)
    if (fakeState.trustMissing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.rate_build(p_build_id, p_score) in the schema cache' } };
    if (fakeState.rpcError) return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode } };
    const me = fakeState.session?.user.id;
    if (!me) return { data: null, error: { code: '42501', message: '로그인이 필요합니다.' } };
    const p = TABLES.profiles.find((x) => x.id === me);
    if (p?.is_guest) return { data: null, error: { code: '42501', message: '비회원은 평가할 수 없습니다. 구글·카카오를 연결하면 할 수 있습니다.' } };
    if (!p?.nickname) return { data: null, error: { code: '42501', message: '닉네임을 정한 뒤에 평가할 수 있습니다.' } };
    const score = args.p_score;
    if (!Number.isInteger(score) || score < 0 || score > 100) return { data: null, error: { code: '23514', message: '평가 점수는 0~100 사이여야 합니다.' } };
    const b = TABLES.builds.find((x) => x.id === args.p_build_id);
    const c = b && (b.counter ?? TABLES.counters.find((k) => k.id === b.counter_id));
    if (!b || b.status !== 'approved' || c?.status !== 'approved') return { data: null, error: { code: '23514', message: '공개된 빌드에만 평가할 수 있습니다.' } };
    if (b.author_id === me) return { data: null, error: { code: '23514', message: '내 빌드는 평가할 수 없습니다.' } };
    fakeRate(b.id, me, score);
    return { data: { trust: b.trust_score, mine: score }, error: null };
  }
  if (name === 'vote_build') {
    // DB 함수처럼: 한 사람 한 표, null = 취소, 추천 수 다시 세기
    const me = fakeState.session?.user.id;
    const b = TABLES.builds.find((x) => x.id === args.p_build_id);
    const old = TABLES.build_votes.find((v) => v.build_id === b.id && v.user_id === me);
    if (old) b[old.value === 1 ? 'up_count' : 'down_count'] -= 1;
    TABLES.build_votes = TABLES.build_votes.filter((v) => v !== old);
    if (args.p_value != null) {
      TABLES.build_votes.push({ build_id: b.id, user_id: me, value: args.p_value });
      b[args.p_value === 1 ? 'up_count' : 'down_count'] += 1;
    }
    return { data: { up: b.up_count, down: b.down_count, mine: args.p_value }, error: null };
  }
  return { data: null, error: null };
}

// ---------------- 038 상대법 = 빌드 묶음 (위키) ----------------
// DB 함수처럼: 바로 공개, 남의 빌드 수정은 정식 회원만, 버전이 다르면 TL412. fakeState.contributors = { 빌드id: [기여자] }
const BUILD_KEYS = ['runes', 'summoner_spells', 'starting_items', 'core_items', 'max_skill', 'patch', 'name', 'summary', 'level_notes', 'lane_cautions', 'skill_sequence'];
// 065: 수정 때 skill_sequence 키가 아예 없으면(옛 앱) 원래 값 그대로 — DB edit_build와 같음
const pickBuild = (p, old = null) => Object.fromEntries(BUILD_KEYS.map((k) => [k, k === 'skill_sequence' && old && !(k in p) ? old[k] ?? null : p[k] ?? null]));
function newWikiBuild(counterId, payload) {
  const mine = meNow();
  const seq = Math.max(0, ...TABLES.builds.filter((b) => b.counter_id === counterId).map((b) => b.seq ?? 0)) + 1;
  const id = 900 + TABLES.builds.length;
  const k = TABLES.counters.find((c) => c.id === counterId);
  TABLES.builds.push(build(101, mine && { nickname: mine.nickname, role: mine.role, level: mine.level, main_title: mine.main_title, is_guest: !!mine.is_guest }, {
    ...pickBuild(payload), id, counter_id: counterId, author_id: mine?.id ?? null, seq, status: 'approved',
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    counter: k ? { id: k.id, target_champion: k.target_champion, counter_champion: k.counter_champion, status: k.status } : null,
  }));
  return id;
}
function wikiRpc(name, args) {
  if (name === 'create_matchup') {
    if (args.p_target === args.p_mine) return fail('같은 챔피언끼리는 상대법을 만들 수 없습니다.');
    const old = TABLES.counters.find((c) => c.target_champion === args.p_target && c.counter_champion === args.p_mine);
    if (old?.status === 'approved') return { data: null, error: { message: '이미 있는 상대법입니다. 그 상대법에 새 빌드를 더해 주세요.', code: '23505' } };
    const id = 500 + TABLES.counters.length;
    const b = args.p_build;
    TABLES.counters.push({
      id, target_champion: args.p_target, counter_champion: args.p_mine, sort_order: 99, status: 'approved',
      matchup_docs: { counter_id: id, summary: b.summary, level_notes: b.level_notes, lane_cautions: b.lane_cautions, updated_at: new Date().toISOString(), revision_id: null },
    });
    return ok({ counter_id: id, build_id: newWikiBuild(id, b) });
  }
  if (name === 'create_build') {
    if (!TABLES.counters.some((c) => c.id === args.p_counter && c.status === 'approved')) return fail('빌드를 등록할 상대법을 찾지 못했습니다.');
    return ok(newWikiBuild(args.p_counter, args.p_build));
  }
  if (name === 'edit_build') {
    const b = TABLES.builds.find((x) => x.id === args.p_id);
    if (!b || b.status !== 'approved') return fail('공개된 빌드만 수정할 수 있습니다.');
    if (meNow()?.is_guest && b.author_id !== me()) {
      return { data: null, error: { code: '42501', message: '다른 분의 빌드는 구글·카카오로 로그인한 회원만 수정할 수 있습니다. 비회원은 새 빌드를 등록하거나 내 빌드를 수정할 수 있습니다.' } };
    }
    if (args.p_version !== b.version) return { data: null, error: { code: 'TL412', message: '다른 분이 먼저 수정했습니다. 최신 내용을 확인해 주세요.' } };
    Object.assign(b, pickBuild(args.p_build, b), { version: b.version + 1, updated_at: new Date().toISOString() });
    return ok(b.version);
  }
  if (name === 'build_editor_counts') { // 046: fakeState.editorCounts = { 빌드id: N } (없으면 0)
    return ok(fakeState.editorCounts ?? {});
  }
  if (name === 'build_contributors') {
    const b = TABLES.builds.find((x) => x.id === args.p_build);
    const listed = fakeState.contributors?.[args.p_build];
    if (listed) return ok(listed);
    return ok(b?.author ? [{ user_id: b.author_id, level: 1, main_title: null, is_guest: false, role: 'user', ...b.author, is_origin: true }] : []);
  }
  return null;
}

const me = () => fakeState.session?.user.id;
const person = (id) => {
  const p = TABLES.profiles.find((x) => x.id === id);
  return p ? { nickname: p.nickname, role: p.role, level: p.level, main_title: p.main_title } : null;
};
const fail = (message) => ({ data: null, error: { message } });
const ok = (data = null) => ({ data, error: null });

/** 테스트에서 쓰는 글 한 줄 (기본: 기존유저가 쓴 보이는 글) */
export function fakePost(id, extra = {}) {
  return {
    id, author_id: 'u-old', author: { nickname: '기존유저', level: 1, main_title: null }, title: `글 ${id}`, body: `본문 ${id}`,
    status: 'visible', hidden_note: null, hidden_at: null, edited_at: null, deleted_at: null, comment_count: 0, up_count: 0,
    created_at: `2026-11-01T0${id % 10}:00:00Z`, media: [], ...extra,
  };
}
/** 테스트에서 쓰는 문서 댓글 한 줄 (기본: 퀸 매치업, 기존유저) */
export function fakeDocComment(id, extra = {}) {
  return {
    id, counter_id: 1, parent_id: null, author_id: 'u-old', author: { nickname: '기존유저', level: 1, main_title: null }, body: `문서 댓글 ${id}`,
    status: 'visible', hidden_note: null, hidden_at: null, edited_at: null, edit_grace_until: null,
    created_at: new Date().toISOString(), ...extra,
  };
}
export function fakeComment(id, postId, extra = {}) {
  return {
    id, post_id: postId, parent_id: null, author_id: 'u-old', author: { nickname: '기존유저', level: 1, main_title: null }, body: `댓글 ${id}`,
    status: 'visible', hidden_note: null, hidden_at: null, edited_at: null, created_at: `2026-11-01T1${id % 10}:00:00Z`, media: [],
    ...extra,
  };
}

/** 붙인 사진 경로 → 붙은 사진 줄 (올린 파일의 형식·크기를 쓴다) */
/**
 * 043 오류 신고: DB 함수와 같은 규칙만 흉내 낸다 — 정식 회원만, 같은 대상 처리 전 중복 막기, 운영진만 목록·처리,
 * 감독관은 자기 신고 처리 불가, 처리하면 신고자에게 error_report_handled 알림. 신고자는 운영자에게만 보인다.
 * 테스트가 TABLES.wiki_reports에 줄을 직접 넣을 때는 counter_id·build_id·reason·status·reporter_id·created_at만 있으면 된다.
 */
function wikiReportRpc(name, args) {
  const now = new Date().toISOString();
  if (name !== 'staff_wiki_reports') fakeState.rpcCalls.push({ name, args });
  if (name !== 'staff_wiki_reports' && fakeState.rpcError) return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode ?? '42501' } };
  if (name === 'report_wiki') {
    const p = meNow();
    if (!p) return fail('로그인이 필요합니다.');
    if (p.is_guest) return fail('오류 신고는 구글·카카오로 로그인한 회원만 할 수 있습니다.');
    const dup = TABLES.wiki_reports.some((r) => r.status === 'open' && r.reporter_id === p.id
      && r.counter_id === args.p_counter && (r.build_id ?? null) === (args.p_build ?? null));
    if (dup) return fail('이미 신고한 내용입니다. 운영진이 확인할 때까지 기다려 주세요.');
    const id = 900 + TABLES.wiki_reports.length;
    TABLES.wiki_reports.push({
      id, counter_id: args.p_counter, build_id: args.p_build ?? null, reporter_id: p.id, reason: args.p_reason, memo: args.p_memo ?? null,
      status: 'open', created_at: now, handled_by: null, handled_at: null, handled_note: null,
    });
    return ok(id);
  }
  if (!isStaffNow()) return fail('운영진만 할 수 있습니다.');
  const op = isAdminNow();
  const sameTarget = (a, b) => a.counter_id === b.counter_id && (a.build_id ?? null) === (b.build_id ?? null);
  if (name === 'staff_wiki_reports') {
    const open = args.p_status === 'open';
    const rows = TABLES.wiki_reports.filter((r) => (r.status === 'open') === open)
      .sort((a, b) => (open ? String(a.created_at).localeCompare(String(b.created_at)) : String(b.handled_at).localeCompare(String(a.handled_at))));
    const size = Math.min(args.p_size ?? 20, 50);
    const page = args.p_page ?? 1;
    const reports = rows.slice((page - 1) * size, page * size).map((r) => {
      const k = TABLES.counters.find((c) => c.id === r.counter_id) ?? {};
      const b = r.build_id ? TABLES.builds.find((x) => x.id === r.build_id) ?? {} : {};
      const prof = (id) => TABLES.profiles.find((x) => x.id === id);
      const h = prof(r.handled_by);
      const rp = prof(r.reporter_id);
      return {
        ...r, target_champion: k.target_champion, counter_champion: k.counter_champion, counter_status: k.status,
        build_seq: b.seq ?? null, build_name: b.name ?? null, build_status: b.status ?? null,
        handler: r.status === 'open' ? null : h ? { id: h.id, nickname: h.nickname, role: h.role, withdrawn: false } : { withdrawn: true },
        reporter: !op ? null : rp ? { id: rp.id, nickname: rp.nickname, role: rp.role, is_guest: !!rp.is_guest, withdrawn: false } : { withdrawn: true },
        mine: r.reporter_id === me(),
        same_open: TABLES.wiki_reports.filter((o) => o.status === 'open' && sameTarget(o, r)).length,
      };
    });
    return ok({ total: rows.length, page, size, reports });
  }
  // handle_wiki_report
  const r = TABLES.wiki_reports.find((x) => x.id === args.p_id);
  if (!r || r.status !== 'open') return fail('이미 처리된 신고입니다.');
  if (!op && r.reporter_id === me()) return fail('내가 낸 신고는 다른 운영진이 처리해야 합니다.');
  if (!args.p_note?.trim()) return fail('처리 메모를 적어 주세요.');
  const targets = args.p_same_target ? TABLES.wiki_reports.filter((x) => x.status === 'open' && sameTarget(x, r)) : [r];
  targets.forEach((x) => {
    Object.assign(x, { status: args.p_status, handled_by: me(), handled_at: now, handled_note: args.p_note });
    if (x.reporter_id) {
      TABLES.notifications.push({
        id: 5000 + TABLES.notifications.length, user_id: x.reporter_id, kind: 'error_report_handled', created_at: now, read_at: null,
        message: args.p_status === 'resolved' ? '보내 주신 오류 신고를 처리했습니다. 고맙습니다.' : '보내 주신 오류 신고를 검토했지만 고칠 내용이 없어 기각했습니다.',
        counter_id: x.counter_id, build_id: x.build_id, proposal_id: null, post_id: null,
      });
    }
  });
  return ok(targets.length);
}

function mediaRows(paths = []) {
  return (paths ?? []).map((path, position) => {
    const up = fakeState.uploads.find((u) => u.path === path);
    return { path, mime: up?.mime ?? 'image/webp', size: up?.size ?? 1000, position };
  });
}

/** 게시판 DB 함수 흉내 (015). 권한·간격 같은 검사는 DB 검사(board_test.sql)에서 하고, 여기서는 화면 흐름만 */
function boardRpc(name, args) {
  const post = (id) => TABLES.posts.find((p) => p.id === id);
  const comment = (id) => TABLES.post_comments.find((c) => c.id === id);
  const recount = (pid) => {
    const p = post(pid);
    if (p) p.comment_count = TABLES.post_comments.filter((c) => c.post_id === pid && c.status === 'visible').length;
  };
  switch (name) {
    case 'board_page': {
      const q = (args.p_q ?? '').toLowerCase();
      // 061: 내가 차단한 사람의 글은 빠진다 (차단 표가 없으면 그대로)
      let rows = visibleRows('posts').filter((p) => fakeState.blocksMissing || !fakeBlocked(me(), p.author_id));
      if (q) rows = rows.filter((p) => !p.deleted_at && (p.title.toLowerCase().includes(q) || p.body.toLowerCase().includes(q)));
      rows = [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));
      const from = (args.p_page - 1) * args.p_size;
      const row = (p) => ({
        id: p.id, title: p.title, status: p.status, deleted: p.deleted_at != null, comment_count: p.comment_count,
        up_count: p.up_count, created_at: p.created_at, edited_at: p.edited_at, author: p.author, media_count: p.media?.length ?? 0,
        is_notice: Boolean(p.is_notice),
      });
      // 051: 1쪽(검색 없음)에는 최근 공지 3개를 따로 (숨긴 공지는 RLS대로 운영진만)
      const notices = args.p_page === 1 && !q ? rows.filter((p) => p.is_notice && !p.deleted_at).slice(0, 3).map(row) : [];
      return ok({ total: rows.length, size: args.p_size, rows: rows.slice(from, from + args.p_size).map(row), notices });
    }
    case 'create_notice': {
      // 051: 운영자(운영자 모드 켜짐)만. 알림 대기 줄 대신 fakeState.noticeQueue에 남긴다
      if (!isAdminNow()) return fail('운영자만 할 수 있습니다.');
      const id = 700 + TABLES.posts.length;
      TABLES.posts.push(fakePost(id, {
        author_id: me(), author: person(me()), title: args.p_title.trim(), body: args.p_body.trim(), created_at: new Date().toISOString(),
        media: mediaRows(args.p_media), is_notice: true,
      }));
      if (args.p_notify !== false) fakeState.noticeQueue = [...(fakeState.noticeQueue ?? []), id];
      return ok(id);
    }
    case 'create_post': {
      if (fakeState.boardError) return fail(fakeState.boardError);
      const id = 700 + TABLES.posts.length;
      TABLES.posts.push(fakePost(id, {
        author_id: me(), author: person(me()), title: args.p_title.trim(), body: args.p_body.trim(), created_at: new Date().toISOString(),
        media: mediaRows(args.p_media),
      }));
      return ok(id);
    }
    case 'begin_edit': {
      if (fakeState.boardError) return fail(fakeState.boardError);
      return ok(new Date(Date.now() + 5 * 60_000).toISOString());
    }
    case 'create_doc_comment': {
      if (fakeState.boardError) return fail(fakeState.boardError);
      // 059: 답글은 정식 회원만, 같은 문서의 최상위 댓글에만 (최상위 댓글은 비회원도)
      if (args.p_parent != null && meNow()?.is_guest) return fail('비회원은 답글을 달 수 없습니다.');
      const parent = args.p_parent != null ? TABLES.doc_comments.find((c) => c.id === args.p_parent) : null;
      if (args.p_parent != null && (!parent || parent.counter_id !== args.p_counter || parent.parent_id != null)) return fail('답글을 달 수 없는 댓글입니다.');
      const id = 900 + TABLES.doc_comments.length;
      TABLES.doc_comments.push(fakeDocComment(id, {
        counter_id: args.p_counter, author_id: me(), author: person(me()), body: args.p_body.trim(), parent_id: args.p_parent ?? null,
      }));
      return ok(id);
    }
    case 'edit_doc_comment':
      if (fakeState.boardError) return fail(fakeState.boardError);
      Object.assign(TABLES.doc_comments.find((c) => c.id === args.p_id), { body: args.p_body.trim(), edited_at: new Date().toISOString() });
      return ok();
    case 'staff_delete_doc_comment':
      if (!isStaffNow()) return fail('운영진만 할 수 있습니다.');
    // eslint-disable-next-line no-fallthrough -- 지우는 방법은 같다
    case 'delete_my_doc_comment':
      TABLES.doc_comments = TABLES.doc_comments.filter((c) => c.id !== args.p_id);
      return ok();
    case 'report_doc_comment':
      TABLES.reports.push({
        id: 600 + TABLES.reports.length, reporter_id: me(), post_id: null, comment_id: null, doc_comment_id: args.p_id,
        reason: args.p_reason, detail: args.p_detail, status: 'open', created_at: new Date().toISOString(), reporter: person(me()),
      });
      return ok();
    case 'hide_doc_comment':
    case 'restore_doc_comment': {
      const row = TABLES.doc_comments.find((c) => c.id === args.p_id);
      if (name === 'hide_doc_comment') {
        Object.assign(row, { status: 'hidden', hidden_note: args.p_note, hidden_at: new Date().toISOString() });
        TABLES.reports.filter((r) => r.doc_comment_id === row.id && r.status === 'open').forEach((r) => { r.status = 'resolved'; });
      } else {
        Object.assign(row, { status: 'visible', hidden_note: null, hidden_at: null });
      }
      return ok();
    }
    case 'edit_post':
      Object.assign(post(args.p_id), { title: args.p_title.trim(), body: args.p_body.trim(), edited_at: new Date().toISOString() });
      if (args.p_media != null) post(args.p_id).media = mediaRows(args.p_media);
      return ok();
    case 'delete_my_post':
    case 'staff_delete_post': {
      // 040: 지운 글은 달린 댓글과 함께 아무에게도 안 보인다 (DB엔 1년 보관 — 여기선 목록에서 뺀다)
      if (name === 'staff_delete_post' && !isStaffNow()) return fail('운영진만 할 수 있습니다.');
      const p = post(args.p_id);
      TABLES.posts = TABLES.posts.filter((x) => x !== p);
      TABLES.post_comments = TABLES.post_comments.filter((c) => c.post_id !== p.id);
      return ok(name === 'delete_my_post' ? 'hard' : null);
    }
    case 'vote_post': {
      const p = post(args.p_id);
      const old = TABLES.post_votes.find((v) => v.post_id === p.id && v.user_id === me());
      if (old) TABLES.post_votes = TABLES.post_votes.filter((v) => v !== old);
      else TABLES.post_votes.push({ post_id: p.id, user_id: me() });
      p.up_count = TABLES.post_votes.filter((v) => v.post_id === p.id).length;
      return ok({ up: p.up_count, mine: !old });
    }
    case 'create_comment': {
      if (fakeState.boardError) return fail(fakeState.boardError);
      if (meNow()?.is_guest) return fail('비회원은 댓글을 달 수 없습니다.'); // 058
      const parent = args.p_parent != null ? comment(args.p_parent) : null;
      if (args.p_parent != null && (!parent || parent.post_id !== args.p_post || parent.parent_id != null)) return fail('답글을 달 수 없는 댓글입니다.');
      const id = 800 + TABLES.post_comments.length;
      TABLES.post_comments.push(fakeComment(id, args.p_post, {
        author_id: me(), author: person(me()), body: args.p_body.trim(), created_at: new Date().toISOString(),
        media: mediaRows(args.p_media), parent_id: args.p_parent ?? null,
      }));
      recount(args.p_post);
      // 058·061 notify_new_comment 흉내: 답글은 부모 댓글 작성자, 댓글은 글 주인에게 (나 자신·나를 차단한 사람에게는 없음)
      const to = parent ? parent.author_id : post(args.p_post)?.author_id;
      if (to && to !== me() && !fakeBlocked(to, me())) {
        TABLES.notifications.push({
          id: 7500 + TABLES.notifications.length, user_id: to, kind: parent ? 'comment_reply' : 'post_comment', read_at: null,
          created_at: new Date().toISOString(), post_id: args.p_post, counter_id: null, build_id: null, proposal_id: null,
          message: parent ? `「${post(args.p_post)?.title}」에 쓴 내 댓글에 새 답글이 달렸습니다.` : `내 글 「${post(args.p_post)?.title}」에 새 댓글이 달렸습니다.`,
        });
      }
      return ok(id);
    }
    case 'edit_comment':
      if (fakeState.boardError) return fail(fakeState.boardError);
      Object.assign(comment(args.p_id), { body: args.p_body.trim(), edited_at: new Date().toISOString() });
      if (args.p_media != null) comment(args.p_id).media = mediaRows(args.p_media);
      return ok();
    case 'staff_delete_comment':
      if (!isStaffNow()) return fail('운영진만 할 수 있습니다.');
    // eslint-disable-next-line no-fallthrough -- 지우는 방법은 같다
    case 'delete_my_comment': {
      const c = comment(args.p_id);
      TABLES.post_comments = TABLES.post_comments.filter((x) => x !== c);
      recount(c.post_id);
      return ok();
    }
    case 'report_post':
    case 'report_comment': {
      const key = name === 'report_post' ? 'post_id' : 'comment_id';
      if (TABLES.reports.some((r) => r.reporter_id === me() && r[key] === args.p_id)) {
        return fail(name === 'report_post' ? '이미 신고한 글입니다.' : '이미 신고한 댓글입니다.');
      }
      TABLES.reports.push({
        id: 600 + TABLES.reports.length, reporter_id: me(), post_id: null, comment_id: null, [key]: args.p_id,
        reason: args.p_reason, detail: args.p_detail, status: 'open', created_at: new Date().toISOString(), reporter: person(me()),
      });
      return ok();
    }
    case 'hide_post':
    case 'hide_comment':
    case 'restore_post':
    case 'restore_comment': {
      const row = name.endsWith('post') ? post(args.p_id) : comment(args.p_id);
      if (name.startsWith('hide')) {
        Object.assign(row, { status: 'hidden', hidden_note: args.p_note, hidden_at: new Date().toISOString() });
        const key = name.endsWith('post') ? 'post_id' : 'comment_id';
        TABLES.reports.filter((r) => r[key] === row.id && r.status === 'open').forEach((r) => { r.status = 'resolved'; });
      } else {
        Object.assign(row, { status: 'visible', hidden_note: null, hidden_at: null });
      }
      if (!name.endsWith('post')) recount(row.post_id);
      return ok();
    }
    case 'dismiss_reports': {
      const open = TABLES.reports.filter((r) => r.status === 'open'
        && ((args.p_post != null && r.post_id === args.p_post) || (args.p_comment != null && r.comment_id === args.p_comment)
          || (args.p_doc_comment != null && r.doc_comment_id === args.p_doc_comment)));
      open.forEach((r) => { r.status = 'dismissed'; });
      return ok(open.length);
    }
    default:
      return null;
  }
}

// Storage 흉내 (023 board-media): 올린 파일은 fakeState.uploads, 실패는 fakeState.uploadError. 서명 주소는 가짜 주소
const storage = {
  from: (bucket) => ({
    upload: async (path, blob, opts) => {
      if (fakeState.uploadError) return { data: null, error: { message: fakeState.uploadError } };
      fakeState.uploads.push({ bucket, path, mime: opts?.contentType, size: blob?.size ?? 0 });
      return { data: { path }, error: null };
    },
    // 062 프로필 사진: 한 장 서명 / 내 파일 지우기 (지운 경로는 fakeState.removed)
    createSignedUrl: async (path) => ({ data: { signedUrl: `https://fake.storage/${bucket}/${path}?token=t` }, error: null }),
    remove: async (paths) => {
      fakeState.removed.push(...paths.map((path) => ({ bucket, path })));
      return { data: paths.map((name) => ({ name })), error: null };
    },
    createSignedUrls: async (paths) => {
      fakeState.signCalls.push([...paths]);
      if (fakeState.signError) return { data: null, error: { message: fakeState.signError } };
      const exists = (path) => !/_thumb\.(webp|jpg)$/.test(path) || fakeState.thumbs.has(path)
        || fakeState.uploads.some((u) => u.bucket === bucket && u.path === path);
      return {
        data: paths.map((path) => (exists(path) && !fakeState.signFail.has(path)
          ? { path, signedUrl: `https://fake.storage/${bucket}/${path}?token=t`, error: null }
          : { path, signedUrl: null, error: 'Either the object does not exist or you do not have access to it' })),
        error: null,
      };
    },
  }),
};

export function db() {
  return { from: query, auth, rpc, functions, storage };
}

// ---------------- 046 장인 인증 ----------------
// DB 함수처럼 흐름만 흉내 낸다 (규칙 자체는 supabase/tests/influencer_test.sql). 목록·내 상태는 화면이 알아서 부르므로 rpcCalls에 넣지 않는다.
// fakeState.influencerNextAt = 다시 신청할 수 있는 때 (없으면 null), 오류는 fakeState.rpcError
const INFLUENCER_RPCS = ['my_influencer_status', 'apply_influencer', 'cancel_influencer_application', 'admin_influencer_applications',
  'approve_influencer', 'reject_influencer', 'extend_influencer_application', 'revoke_influencer', 'admin_set_nickname',
  'grant_influencer']; // 049
const KIND_LABEL = { creator: '크리에이터', pro: '프로게이머', grandmaster: '그랜드마스터 이상' };
function influencerRpc(name, args) {
  const listing = name === 'my_influencer_status' || name === 'admin_influencer_applications';
  if (!listing) fakeState.rpcCalls.push({ name, args });
  if (fakeState.rpcError) return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode ?? '42501' } };
  const meRow = meNow();
  const apps = TABLES.influencer_applications;
  const prof = (id) => TABLES.profiles.find((p) => p.id === id);
  const notify = (userId, kind, message) => TABLES.notifications.push({
    id: 7000 + TABLES.notifications.length, user_id: userId, kind, message, created_at: new Date().toISOString(), read_at: null,
  });
  // 064 전 DB면 신청 줄에 photo_path 칸이 없다
  const appOut = (x) => { const c = structuredClone(x); if (fakeState.before064) delete c.photo_path; else c.photo_path ??= null; return c; };
  if (name === 'my_influencer_status') {
    if (!meRow) return { data: null, error: { message: '로그인해 주세요.', code: '42501' } };
    const last = [...apps].reverse().find((a) => a.user_id === meRow.id) ?? null;
    return ok({
      influencer: meRow.influencer ?? null, influencer_at: meRow.influencer_at ?? null, nickname_state: meRow.nickname_state ?? null,
      nickname_reset_at: meRow.nickname_reset_at ?? null, is_guest: !!meRow.is_guest, next_apply_at: fakeState.influencerNextAt,
      application: last && appOut(last),
      ...(fakeState.before064 ? {} : { photo_ready: true }), // 064
    });
  }
  if (name === 'apply_influencer') {
    const id = apps.length + 1;
    const now = Date.now();
    apps.push({
      id, user_id: meRow.id, kind: args.p_kind, nickname: args.p_nickname, old_nickname: meRow.nickname, channel_url: args.p_channel_url,
      official_email: args.p_email, riot_id: args.p_riot_id, opgg_url: args.p_opgg_url, status: 'pending',
      created_at: new Date(now).toISOString(), expires_at: new Date(now + 14 * 86400000).toISOString(), extended_count: 0,
      ended_at: null, review_note: null, retry_now: false, nickname_reverted: null, revoked_at: null, revoke_note: null, photo_path: null,
    });
    Object.assign(meRow, { nickname: args.p_nickname, nickname_state: 'pending' });
    notify(meRow.id, 'influencer_received', args.p_kind === 'grandmaster'
      ? '신청이 접수됐습니다. 14일 안에 운영자 계정 {운영자 닉네임}으로 친구 요청을 보내 주세요. 요청이 도착하면 이 닉네임의 주인이 맞는지 확인합니다. 수락은 하지 않습니다.'
      : '신청이 접수됐습니다. 적어 주신 공식 이메일로 확인 메일을 보냅니다. 14일 안에 "본인입니다"라고 회신해 주세요.');
    return ok(id);
  }
  const a = apps.find((x) => x.id === args.p_id);
  // 064: 신청이 끝나면 신청 사진 칸을 비운다 (DB는 파일을 대기열로)
  const end = (status, extra = {}) => Object.assign(a, { status, ended_at: new Date().toISOString(), official_email: null, riot_id: null, photo_path: null, ...extra });
  if (name === 'cancel_influencer_application') {
    end('cancelled');
    Object.assign(prof(a.user_id), { nickname_state: null });
    return ok(null);
  }
  if (!isAdminNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
  if (name === 'admin_influencer_applications') {
    const want = (x) => (x.status === 'pending') === (args.p_status === 'pending');
    const rows = apps.filter(want).map((x) => {
      const u = prof(x.user_id);
      const o = u && TABLES.profiles.find((p) => p.id !== u.id && p.nickname && p.nickname.toLowerCase() === u.nickname?.toLowerCase());
      return {
        ...appOut(x), kind_label: KIND_LABEL[x.kind], reviewer: x.reviewer ?? null, recent_rejections: 0,
        user: u ? { id: u.id, nickname: u.nickname, role: u.role, level: u.level, main_title: u.main_title ?? null, is_guest: !!u.is_guest,
          influencer: u.influencer ?? null, nickname_state: u.nickname_state ?? null } : null,
        overlap: x.status === 'pending' && o ? { id: o.id, nickname: o.nickname, role: o.role } : null,
      };
    });
    const size = args.p_size ?? 20;
    const page = args.p_page ?? 1;
    return ok({ total: rows.length, page, size, items: rows.slice((page - 1) * size, page * size) });
  }
  if (name === 'approve_influencer') {
    // 064: 4개 인자면 운영자가 본 사진과 지금 신청 사진이 같아야 한다. 옛 2개 인자는 신청 사진이 있으면 거부
    const photo = a.photo_path ?? null;
    const aware = 'p_photo_path' in args;
    if (!aware && photo) return { data: null, error: { message: '신청 사진을 확인해야 승인할 수 있습니다. 화면을 새로고침해 주세요.', code: 'TL409' } };
    if (aware && (args.p_photo_path ?? null) !== photo) {
      return { data: null, error: { message: '신청자가 프로필 사진을 바꿨습니다. 새로고침한 뒤 사진을 다시 확인하고 승인해 주세요.', code: 'TL409' } };
    }
    const take = aware && args.p_with_photo && photo;
    end('approved', { review_note: args.p_note, reviewer: meRow.nickname });
    Object.assign(prof(a.user_id), { influencer: a.kind, influencer_at: new Date().toISOString(), nickname_state: null },
      take ? { photo_path: photo } : {});
    notify(a.user_id, 'influencer_approved', `장인 인증이 완료됐습니다. 이제 닉네임 앞에 "장인" 표시가 붙습니다.${
      take ? ' 신청 때 고른 프로필 사진도 등록됐습니다.' : photo ? ' 프로필 사진은 운영 원칙에 따라 등록하지 않았습니다.' : ''}`);
    return ok(null);
  }
  if (name === 'reject_influencer') {
    const u = prof(a.user_id);
    const back = args.p_revert_nickname ? a.old_nickname : null;
    end('rejected', { review_note: args.p_note, retry_now: !!args.p_retry_now, nickname_reverted: back, reviewer: meRow.nickname });
    Object.assign(u, { nickname_state: null }, back ? { nickname: back } : {});
    return ok(null);
  }
  if (name === 'extend_influencer_application') {
    a.expires_at = new Date(Date.parse(a.expires_at) + 7 * 86400000).toISOString();
    a.extended_count += 1;
    return ok(a.expires_at);
  }
  if (name === 'grant_influencer') {
    // 049: 지정 줄(direct)을 승인 상태로 만들고 장인 표시. 거부 규칙은 DB 검사(direct_grant_test)와 같은 문구로 몇 가지만
    const u = prof(args.p_user);
    if (!u) return { data: null, error: { message: '회원을 찾지 못했습니다.', code: 'P0002' } };
    if (u.is_guest) return { data: null, error: { message: '장인은 구글·카카오로 로그인한 정식 회원만 지정할 수 있습니다. 비회원은 지정할 수 없습니다.', code: '23514' } };
    if (u.influencer) return { data: null, error: { message: '이미 인증된 장인입니다.', code: '23514' } };
    if (u.nickname_state === 'pending') {
      return { data: null, error: { message: '장인 인증 신청을 심사 중인 회원입니다. 운영자 페이지 [장인 인증] 심사 화면에서 그 신청을 승인해 주세요.', code: '23514' } };
    }
    const now = new Date().toISOString();
    const id = apps.length + 1;
    apps.push({
      id, user_id: u.id, kind: args.p_kind, nickname: u.nickname, old_nickname: null, channel_url: null, official_email: null, riot_id: null,
      opgg_url: null, status: 'approved', created_at: now, expires_at: now, extended_count: 0, ended_at: now, review_note: args.p_note,
      retry_now: false, nickname_reverted: null, revoked_at: null, revoke_note: null, direct: true, reviewer: meRow.nickname,
    });
    Object.assign(u, { influencer: args.p_kind, influencer_at: now });
    notify(u.id, 'influencer_approved', '장인 인증이 완료됐습니다. 이제 닉네임 앞에 "장인" 표시가 붙습니다.');
    return ok(id);
  }
  if (name === 'revoke_influencer') {
    Object.assign(prof(args.p_user), { influencer: null, influencer_at: null });
    apps.filter((x) => x.user_id === args.p_user && x.status === 'approved')
      .forEach((x) => Object.assign(x, { status: 'revoked', revoked_at: new Date().toISOString(), revoke_note: args.p_note }));
    return ok(null);
  }
  if (name === 'admin_set_nickname') {
    Object.assign(prof(args.p_user), { nickname: args.p_nickname });
    return ok(null);
  }
  return null;
}

// ---------------- 062 장인 프로필 사진 ----------------
// 흐름만 흉내 낸다 (규칙 자체는 supabase/tests/profile_photo_test.sql). 읽기(올리기 검사·운영자 목록)는 rpcCalls에 넣지 않는다.
const PHOTO_RPCS = ['profile_photo_upload_problem', 'set_profile_photo', 'clear_profile_photo', 'report_profile_photo',
  'admin_profile_photo_reports', 'dismiss_profile_photo_reports', 'remove_profile_photo',
  'set_application_photo', 'clear_application_photo']; // 064 신청 사진
function photoRpc(name, args) {
  const reading = ['profile_photo_upload_problem', 'admin_profile_photo_reports'].includes(name);
  if (!reading) fakeState.rpcCalls.push({ name, args });
  if (fakeState.rpcError && !reading) return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode ?? '42501' } };
  const denied = (message) => ({ data: null, error: { message, code: '42501' } });
  const fail = (message, code = '23514') => ({ data: null, error: { message, code } });
  const prof = (id) => TABLES.profiles.find((p) => p.id === id);
  const person = (id) => { const p = prof(id); return p ? { id: p.id, nickname: p.nickname, influencer: p.influencer ?? null, nickname_state: null, role: p.role } : null; };
  const me = meNow();
  const closeOpen = (path, status) => TABLES.photo_reports.filter((r) => r.photo_path === path && r.status === 'open').forEach((r) => { r.status = status; });
  if (name === 'profile_photo_upload_problem') return ok(fakeState.photoProblem);
  if (!me) return denied('로그인이 필요합니다.');
  if (name === 'set_profile_photo') {
    if (!me.influencer) return denied('인증된 장인만 프로필 사진을 올릴 수 있습니다.');
    if (!String(args.p_path).startsWith(`${me.id}/`)) return fail('사진을 다시 골라 주세요.', '22023');
    if (me.photo_path && me.photo_path !== args.p_path) closeOpen(me.photo_path, 'dismissed');
    me.photo_path = args.p_path;
    return ok(null);
  }
  if (name === 'set_application_photo' || name === 'clear_application_photo') {
    // 064: 내 심사 중 신청에 사진 붙이기·비우기
    const app = TABLES.influencer_applications.find((x) => x.user_id === me.id && x.status === 'pending');
    if (!app) return fail('심사 중인 장인 인증 신청이 없습니다.', 'P0002');
    if (name === 'clear_application_photo') { app.photo_path = null; return ok(null); }
    if (!String(args.p_path).startsWith(`${me.id}/`)) return fail('사진을 다시 골라 주세요.', '22023');
    app.photo_path = args.p_path;
    return ok(null);
  }
  if (name === 'clear_profile_photo') {
    if (me.photo_path) closeOpen(me.photo_path, 'dismissed');
    me.photo_path = null;
    return ok(null);
  }
  if (name === 'report_profile_photo') {
    if (me.is_guest) return denied('비회원은 신고할 수 없습니다. 구글/카카오를 연결하면 할 수 있습니다.');
    if (args.p_user === me.id) return fail('내 사진은 신고할 수 없습니다.');
    const owner = prof(args.p_user);
    if (!owner?.influencer || !owner.photo_path) return fail('신고할 수 없는 사진입니다. 이미 바뀌었거나 지워졌을 수 있습니다.', 'P0002');
    if (TABLES.photo_reports.some((r) => r.reporter_id === me.id && r.photo_path === owner.photo_path)) return fail('이미 신고한 사진입니다.', '23505');
    TABLES.photo_reports.push({ id: 9100 + TABLES.photo_reports.length, owner_id: owner.id, photo_path: owner.photo_path, reporter_id: me.id,
      reason: args.p_reason, detail: args.p_detail, status: 'open', created_at: new Date().toISOString() });
    return ok(null);
  }
  if (!isAdminNow()) return denied(operatorModeOffNow() ? '운영자 모드를 켜야 할 수 있습니다.' : '운영자만 할 수 있습니다.');
  if (name === 'admin_profile_photo_reports') {
    const open = TABLES.photo_reports.filter((r) => r.status === 'open');
    const paths = [...new Set(open.map((r) => r.photo_path))];
    return ok(structuredClone({
      total: paths.length, page: 1, size: args.p_size ?? 20,
      photos: paths.slice(0, args.p_size ?? 20).map((path) => {
        const rs = open.filter((r) => r.photo_path === path);
        return { photo_path: path, current: prof(rs[0].owner_id)?.photo_path === path, owner: person(rs[0].owner_id),
          reports: rs.map((r) => ({ ...r, reporter: person(r.reporter_id) })) };
      }),
    }));
  }
  const target = prof(args.p_user);
  if (name === 'dismiss_profile_photo_reports') {
    const open = TABLES.photo_reports.filter((r) => r.photo_path === target?.photo_path && r.status === 'open');
    if (!open.length) return fail('처리할 신고가 없습니다.', 'P0002');
    open.forEach((r) => { r.status = 'dismissed'; });
    return ok(open.length);
  }
  if (name === 'remove_profile_photo') {
    if (!String(args.p_note ?? '').trim()) return fail('삭제 사유를 적어 주세요. (500자 이하)', '22023');
    if (!target?.photo_path) return fail('지울 프로필 사진이 없습니다. 이미 바뀌었거나 지워졌을 수 있습니다.', 'P0002');
    closeOpen(target.photo_path, 'resolved');
    target.photo_path = null;
    TABLES.notifications.push({ id: 8500 + TABLES.notifications.length, user_id: target.id, kind: 'profile_photo_removed', read_at: null,
      message: `프로필 사진이 운영 원칙에 따라 삭제됐습니다. 사유: ${args.p_note}`, created_at: new Date().toISOString() });
    return ok(null);
  }
  return null;
}

// ---------------- 047 장인 외부 링크 + 공개 프로필 ----------------
// 흐름만 흉내 낸다 (규칙 자체는 supabase/tests/influencer_links_test.sql). 읽기(내 링크·공개 프로필·빌드 링크)는 rpcCalls에 넣지 않는다.
function LINK_DOMAINS() {
  return [
    ['afreecatv.com', '아프리카TV (숲 예전 주소)'], ['chzzk.naver.com', '치지직'], ['instagram.com', '인스타그램'], ['sooplive.co.kr', '숲'],
    ['twitch.tv', '트위치'], ['twitter.com', 'X (트위터 예전 주소)'], ['x.com', 'X'], ['youtu.be', '유튜브 (짧은 주소)'], ['youtube.com', '유튜브'],
  ].map(([domain, label]) => ({ domain, label }));
}
const LINK_RPCS = ['my_links', 'set_profile_links', 'set_build_link', 'public_profile', 'member_page', 'member_pages_open', 'build_links',
  'report_link', 'remove_link', 'admin_link_reports', 'dismiss_link_reports', 'admin_add_link_domain', 'admin_remove_link_domain']; // 뒤 6개: 3b
function linkRpc(name, args) {
  const reading = ['my_links', 'public_profile', 'member_page', 'member_pages_open', 'build_links', 'admin_link_reports'].includes(name);
  if (!reading) fakeState.rpcCalls.push({ name, args });
  if (fakeState.rpcError && !reading) return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode ?? '42501' } };
  const links = TABLES.ext_links;
  const domains = TABLES.link_domains;
  const allowed = (host) => domains.some((d) => host === d.domain || host.endsWith(`.${d.domain}`));
  const prof = (id) => TABLES.profiles.find((p) => p.id === id);
  const buildOf = (id) => TABLES.builds.find((b) => b.id === id);
  const visible = (l) => !!prof(l.owner_id)?.influencer && allowed(l.host)
    && (l.build_id == null || (buildOf(l.build_id)?.status === 'approved' && buildOf(l.build_id)?.author_id === l.owner_id));
  const shape = (l) => ({ id: l.id, url: l.url, host: l.host, build_id: l.build_id, sort: l.sort });
  const parse = (u) => {
    const problem = linkProblem(u, domains);
    if (problem) throw problem;
    const host = hostOf(u);
    return { url: `https://${host}${u.trim().slice(8 + host.length)}`, host };
  };
  const nextId = () => 900 + links.length + Math.floor(Math.random() * 1e6);
  const meRow = meNow();
  try {
    if (name === 'member_pages_open') {
      // 084: 받은 id 중 개인 페이지가 열린 회원의 id만 (member_page와 같은 기준). 100개 넘으면 오류. 부른 기록은 memberPagesOpenCalls
      fakeState.memberPagesOpenCalls = [...(fakeState.memberPagesOpenCalls ?? []), args.p_users];
      if (fakeState.memberPagesOpenError) return { data: null, error: { message: fakeState.memberPagesOpenError, code: '57014' } };
      if ((args.p_users ?? []).length > 100) return { data: null, error: { message: '한 번에 100명까지만 확인할 수 있습니다.', code: '22023' } };
      const need = TABLES.xp_rules.find((r) => r.key === 'member_page_min_builds')?.value ?? 5;
      const open = (id) => {
        const p = prof(id);
        if (!p || !p.nickname || p.influencer || p.role === 'admin' || p.is_guest) return false;
        if (TABLES.user_restrictions.some((r) => r.user_id === p.id && !r.lifted_at && Date.parse(r.ends_at) > Date.now())) return false;
        return TABLES.builds.filter((b) => b.author_id === p.id && b.status === 'approved' && (b.counter?.status ?? 'approved') === 'approved').length >= need;
      };
      return ok([...new Set((args.p_users ?? []).filter((id) => typeof id === 'string'))].filter(open));
    }
    if (name === 'member_page') {
      // 075: 일반 사용자 개인 페이지. 기준에 안 맞으면 모두 null (장인·운영자·비회원·닉네임 없음·정지 중·공개 빌드 5개 미만·없는 id)
      fakeState.memberPageCalls = [...(fakeState.memberPageCalls ?? []), args];
      const p = prof(args.p_user);
      if (!p || !p.nickname || p.influencer || p.role === 'admin' || p.is_guest) return ok(null);
      if (TABLES.user_restrictions.some((r) => r.user_id === p.id && !r.lifted_at && Date.parse(r.ends_at) > Date.now())) return ok(null);
      const all = TABLES.builds.filter((b) => b.author_id === p.id && b.status === 'approved' && (b.counter?.status ?? 'approved') === 'approved')
        .sort((a, b) => String(b.updated_at ?? b.created_at).localeCompare(String(a.updated_at ?? a.created_at)) || b.id - a.id);
      if (all.length < (TABLES.xp_rules.find((r) => r.key === 'member_page_min_builds')?.value ?? 5)) return ok(null);
      const grp = { activity: 1, limited: 3 };
      const titles = TABLES.title_catalog
        .filter((c) => c.kind !== 'influencer' && !c.hidden && (!c.secret || p.main_title === c.key)
          && TABLES.user_titles.some((t) => t.user_id === p.id && t.title_key === c.key))
        .sort((a, b) => grp[a.kind] - grp[b.kind] || a.sort_order - b.sort_order).map((c) => c.key);
      const page = Math.max(1, args.p_page ?? 1);
      return ok(structuredClone({
        member: { id: p.id, nickname: p.nickname, photo_path: p.photo_path ?? null, main_title: p.main_title ?? null, titles },
        total: all.length, page, size: 20,
        items: all.slice((page - 1) * 20, page * 20).map((b) => ({
          id: b.id, counter_id: b.counter_id, seq: b.seq, name: b.name, patch: b.patch, summary: b.summary,
          target_champion: b.counter.target_champion, counter_champion: b.counter.counter_champion, up_count: b.up_count, down_count: b.down_count,
          created_at: b.created_at, updated_at: b.updated_at ?? b.created_at, editor_count: 0,
          author: { id: p.id, nickname: p.nickname, influencer: null }, link: null,
        })),
      }));
    }
    if (name === 'public_profile') {
      const p = prof(args.p_user);
      if (!p || !p.influencer || !p.nickname) return ok(null);
      const builds = TABLES.builds.filter((b) => b.author_id === p.id && b.status === 'approved')
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return ok(structuredClone({
        id: p.id, nickname: p.nickname, influencer: p.influencer, photo_path: p.photo_path ?? null,
        links: links.filter((l) => l.owner_id === p.id && l.build_id == null && visible(l)).sort((a, b) => a.sort - b.sort).map(shape),
        build_count: builds.length,
        builds: builds.slice(0, 10).map((b) => {
          const l = links.find((x) => x.build_id === b.id && visible(x));
          return { id: b.id, counter_id: b.counter_id, seq: b.seq, name: b.name, patch: b.patch, target_champion: b.counter.target_champion,
            counter_champion: b.counter.counter_champion, created_at: b.created_at, link: l ? shape(l) : null };
        }),
      }));
    }
    if (name === 'build_links') {
      return ok(Object.fromEntries(links.filter((l) => l.build_id != null && buildOf(l.build_id)?.counter_id === args.p_counter && visible(l))
        .map((l) => [String(l.build_id), shape(l)])));
    }
    if (!meRow) return { data: null, error: { message: '로그인이 필요해요.', code: '42501' } };
    if (name === 'my_links') {
      return ok(structuredClone({
        influencer: meRow.influencer ?? null, max: 5,
        profile: links.filter((l) => l.owner_id === meRow.id && l.build_id == null).sort((a, b) => a.sort - b.sort).map((l) => ({ ...shape(l), visible: visible(l) })),
        builds: links.filter((l) => l.owner_id === meRow.id && l.build_id != null).map((l) => {
          const b = buildOf(l.build_id);
          return { ...shape(l), visible: visible(l), counter_id: b.counter_id, seq: b.seq, name: b.name,
            target_champion: b.counter.target_champion, counter_champion: b.counter.counter_champion };
        }),
        domains,
      }));
    }
    // ---- 3b: 신고(정식 회원) / 삭제(운영자 전부, 감독관은 일반 장인 링크만 — 048) / 운영자 전용 ----
    const denied = (message) => ({ data: null, error: { message, code: '42501' } });
    const linkOf = (id) => TABLES.ext_links.find((l) => l.id === id);
    if (name === 'report_link') {
      if (meRow.is_guest) return denied('비회원은 신고할 수 없습니다. 구글/카카오를 연결하면 할 수 있습니다.');
      const l = linkOf(args.p_link);
      if (!l || !visible(l)) throw '신고할 수 없는 링크입니다.';
      if (l.owner_id === meRow.id) throw '내 링크는 신고할 수 없습니다.';
      if (args.p_reason === 'other' && !args.p_detail) throw '기타 이유를 적어 주세요.';
      if (TABLES.link_reports.some((r) => r.link_id === l.id && r.reporter_id === meRow.id)) throw '이미 신고한 링크입니다.';
      TABLES.link_reports.push({ id: 7000 + TABLES.link_reports.length, link_id: l.id, reporter_id: meRow.id, reason: args.p_reason,
        detail: args.p_detail, status: 'open', created_at: new Date().toISOString() });
      return ok(null);
    }
    if (name === 'remove_link') {
      if (!isStaffNow()) return denied(operatorModeOffNow() ? '운영자 모드를 켜야 할 수 있습니다.' : '운영자만 할 수 있습니다.');
      const l = linkOf(args.p_link);
      if (!l) throw '링크를 찾지 못했습니다. 이미 지워졌을 수 있습니다.';
      if (!isAdminNow() && (prof(l.owner_id)?.role !== 'user' || l.owner_id === meRow.id)) return denied('운영진이 올린 링크는 운영자만 삭제할 수 있습니다.');
      if (!String(args.p_note ?? '').trim()) throw '삭제 사유를 적어 주세요. (500자 이하)';
      TABLES.ext_links = TABLES.ext_links.filter((x) => x.id !== l.id);
      TABLES.link_reports = TABLES.link_reports.filter((r) => r.link_id !== l.id);
      TABLES.notifications.push({ id: 8000 + TABLES.notifications.length, user_id: l.owner_id, kind: 'link_removed', read_at: null,
        message: `${l.build_id == null ? '프로필에' : '빌드에'} 올린 링크가 운영 원칙에 따라 삭제됐습니다. 사유: ${args.p_note}`, created_at: new Date().toISOString() });
      return ok(null);
    }
    if (['admin_link_reports', 'dismiss_link_reports', 'admin_add_link_domain', 'admin_remove_link_domain'].includes(name) && !isAdminNow()) {
      return denied('운영자만 할 수 있습니다.');
    }
    if (name === 'admin_link_reports') {
      const open = TABLES.link_reports.filter((r) => r.status === 'open');
      const ids = [...new Set(open.map((r) => r.link_id))];
      const person = (id) => { const p = prof(id); return p ? { id: p.id, nickname: p.nickname, influencer: p.influencer ?? null, nickname_state: null, role: p.role } : null; };
      return ok(structuredClone({
        total: ids.length, page: 1, size: args.p_size ?? 20,
        links: ids.slice(0, args.p_size ?? 20).map((id) => {
          const l = linkOf(id);
          const b = l.build_id != null ? buildOf(l.build_id) : null;
          return { ...shape(l), visible: visible(l), owner: person(l.owner_id),
            build: b ? { id: b.id, counter_id: b.counter_id, seq: b.seq, name: b.name, status: b.status, target_champion: b.counter.target_champion, counter_champion: b.counter.counter_champion } : null,
            reports: open.filter((r) => r.link_id === id).map((r) => ({ ...r, reporter: person(r.reporter_id) })) };
        }),
      }));
    }
    if (name === 'dismiss_link_reports') {
      const open = TABLES.link_reports.filter((r) => r.link_id === args.p_link && r.status === 'open');
      if (open.length === 0) throw '처리할 신고가 없습니다.';
      open.forEach((r) => { r.status = 'dismissed'; });
      return ok(open.length);
    }
    if (name === 'admin_add_link_domain') {
      const dom = String(args.p_domain).toLowerCase().trim().replace(/^https?:\/\//, '').replace(/\/+$/, '').replace(/^www\./, '');
      if (!String(args.p_label ?? '').trim()) throw '사이트 이름을 적어 주세요. (40자 이하)';
      if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/.test(dom)) throw '도메인 모양이 올바르지 않습니다. (예: youtube.com)';
      if (domains.some((d) => d.domain === dom)) throw '이미 허용된 사이트입니다.';
      TABLES.link_domains = [...domains, { domain: dom, label: args.p_label.trim() }].sort((a, b) => a.domain.localeCompare(b.domain));
      return ok(dom);
    }
    if (name === 'admin_remove_link_domain') {
      if (!String(args.p_note ?? '').trim()) throw '빼는 사유를 적어 주세요. (500자 이하)';
      if (!domains.some((d) => d.domain === args.p_domain)) throw '허용 목록에 없는 사이트입니다.';
      const before = links.filter(visible).length;
      TABLES.link_domains = domains.filter((d) => d.domain !== args.p_domain);
      const stillAllowed = (host) => TABLES.link_domains.some((d) => host === d.domain || host.endsWith(`.${d.domain}`));
      return ok(before - links.filter((l) => visible(l) && stillAllowed(l.host)).length);
    }
    if (!meRow.influencer) return { data: null, error: { message: '인증된 장인만 링크를 올릴 수 있습니다.', code: '42501' } };
    if (name === 'set_profile_links') {
      const parsed = args.p_urls.filter((u) => u.trim()).map(parse);
      if (parsed.length > 5) throw '프로필 링크는 5개까지 올릴 수 있습니다.';
      if (new Set(parsed.map((x) => x.url)).size < parsed.length) throw '같은 주소를 두 번 올릴 수 없습니다.';
      const kept = links.filter((l) => !(l.owner_id === meRow.id && l.build_id == null && !parsed.some((x) => x.url === l.url)));
      parsed.forEach((x, i) => {
        const old = kept.find((l) => l.owner_id === meRow.id && l.build_id == null && l.url === x.url);
        if (old) old.sort = i;
        else kept.push({ id: nextId(), owner_id: meRow.id, build_id: null, url: x.url, host: x.host, sort: i });
      });
      TABLES.ext_links = kept;
      return ok(kept.filter((l) => l.owner_id === meRow.id && l.build_id == null).sort((a, b) => a.sort - b.sort).map(shape));
    }
    if (name === 'set_build_link') {
      const b = buildOf(args.p_build);
      if (!b) throw '빌드를 찾지 못했습니다.';
      if (b.author_id !== meRow.id) return { data: null, error: { message: '내가 처음 만든 빌드에만 링크를 달 수 있습니다.', code: '42501' } };
      TABLES.ext_links = links.filter((l) => l.build_id !== b.id);
      if (!args.p_url) return ok(null);
      const x = parse(args.p_url);
      const row = { id: nextId(), owner_id: meRow.id, build_id: b.id, url: x.url, host: x.host, sort: 0 };
      TABLES.ext_links.push(row);
      return ok(shape(row));
    }
  } catch (message) {
    return { data: null, error: { message: String(message), code: '23514' } };
  }
  return null;
}

// ---- 053 칭호 도감 (SPEC 6-39): DB 함수와 같은 규칙만 흉내 낸다 ----
const TITLE_RPCS = ['my_title_book', 'grant_title', 'revoke_title', 'public_title_info'];
const josa = (word, a, b) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? a : b;
};
function titleRpc(name, args) {
  const meRow = meNow();
  const err = (message, code) => ({ data: null, error: { message, code } });
  if (name === 'public_title_info') {
    // 054: 비로그인도. 활동 + 한정판, 숨김 빼고, 비밀은 누군가 대표로 단 것만. 앱이 켜질 때 알아서 부르므로 rpcCalls에는 넣지 않는다
    const grp = { activity: 1, limited: 3 };
    return ok(structuredClone(TABLES.title_catalog
      .filter((c) => c.kind !== 'influencer' && !c.hidden && (!c.secret || TABLES.profiles.some((p) => p.main_title === c.key)))
      .sort((a, b) => grp[a.kind] - grp[b.kind] || a.sort_order - b.sort_order || a.key.localeCompare(b.key))
      .map((c) => ({ key: c.key, kind: c.kind, name: c.name, icon: c.icon, color: c.color }))));
  }
  if (name === 'my_title_book') {
    // 화면이 알아서 부르는 것이라 rpcCalls에는 넣지 않는다
    if (!meRow) return err('로그인이 필요합니다.', '42501');
    const rule = (key) => TABLES.xp_rules.find((r) => r.key === `title_${key}`)?.value;
    const now = Date.now();
    const grp = { activity: 1, influencer: 2, limited: 3 };
    const items = TABLES.title_catalog.filter((c) => !c.hidden)
      .sort((a, b) => grp[a.kind] - grp[b.kind] || a.sort_order - b.sort_order || a.key.localeCompare(b.key))
      .map((c) => {
        const row = TABLES.user_titles.find((t) => t.user_id === meRow.id && t.title_key === c.key);
        const owned = c.kind === 'influencer' ? !!meRow.influencer : !!row;
        const shown = !c.secret || owned;
        let period = null;
        if (c.kind === 'limited') {
          if (c.starts_at && Date.parse(c.starts_at) > now) period = 'upcoming';
          else if (c.ends_at && Date.parse(c.ends_at) <= now) period = 'ended';
          else period = 'open';
        }
        return {
          key: c.key, kind: c.kind, equippable: c.equippable, secret: c.secret,
          name: shown ? c.name : null, description: shown ? c.description : null,
          how_to: shown ? c.how_to.replace('{n}', String(rule(c.key) ?? '?')) : null,
          icon: shown ? c.icon : null, color: c.color, starts_at: c.starts_at, ends_at: c.ends_at, period, owned,
          earned_at: c.kind === 'influencer' ? (meRow.influencer_at ?? null) : (row?.earned_at ?? null),
        };
      });
    return ok(structuredClone({
      influencer: meRow.influencer ?? null, influencer_at: meRow.influencer_at ?? null, main_title: meRow.main_title ?? null, items,
    }));
  }
  fakeState.rpcCalls.push({ name, args });
  if (fakeState.rpcError) return err(fakeState.rpcError, fakeState.rpcErrorCode ?? '42501');
  if (!isAdminNow()) return err('운영자만 할 수 있어요.', '42501');
  const granting = name === 'grant_title';
  const note = (args.p_note ?? '').trim();
  if (!note || note.length > 500) return err(granting ? '지급 메모를 적어 주세요. (500자 이하)' : '회수 사유를 적어 주세요. (500자 이하)', '22023');
  const c = TABLES.title_catalog.find((x) => x.key === args.p_key);
  if (!c) return err('칭호를 찾지 못했습니다.', 'P0002');
  if (c.kind !== 'limited') {
    return err(granting ? '한정판 칭호만 직접 줄 수 있습니다. (활동 칭호는 조건을 채우면 저절로 받고, 장인 칭호는 장인 인증으로 표시됩니다)'
      : '한정판 칭호만 직접 회수할 수 있습니다. (활동 칭호는 조건이 깨지면 저절로 회수됩니다)', '23514');
  }
  const u = TABLES.profiles.find((p) => p.id === args.p_user);
  if (!u) return err('회원을 찾지 못했습니다.', 'P0002');
  const has = TABLES.user_titles.some((t) => t.user_id === u.id && t.title_key === c.key);
  if (granting) {
    if (u.role === 'admin') return err('운영자 계정에는 칭호를 줄 수 없습니다.', '23514');
    if (has) return err('이미 가진 칭호입니다.', '23505');
    TABLES.user_titles.push({ user_id: u.id, title_key: c.key, earned_at: new Date().toISOString() });
  } else {
    if (!has) return err('이 회원은 그 칭호를 가지고 있지 않습니다.', 'P0002');
    TABLES.user_titles = TABLES.user_titles.filter((t) => !(t.user_id === u.id && t.title_key === c.key));
    if (u.main_title === c.key) u.main_title = null; // 외래 키 profiles_main_title_owned (on delete set null) 흉내
  }
  TABLES.notifications.push({
    id: 7000 + TABLES.notifications.length, user_id: u.id, kind: granting ? 'title_earned' : 'title_revoked', read_at: null,
    message: granting ? `칭호 '${c.name}'${josa(c.name, '을', '를')} 얻었습니다. [마이페이지] 칭호 칸에서 볼 수 있습니다.`
      : `칭호 '${c.name}'${josa(c.name, '이', '가')} 회수됐습니다. 사유: ${note}`,
    created_at: new Date().toISOString(),
  });
  TABLES.moderation_log.unshift({
    id: TABLES.moderation_log.length + 1, actor_nickname: meRow.nickname, actor_role: 'admin', action: name,
    target_kind: 'user', target_id: u.id, target_nickname: u.nickname, note: `${c.name} · ${note}`, created_at: new Date().toISOString(),
  });
  return ok(null);
}

// ---- 050 장인 팔로우 (SPEC 6-36): DB 함수와 같은 규칙만 흉내 낸다 ----
const FOLLOW_RPCS = ['follow_influencer', 'unfollow_influencer', 'follow_status', 'influencer_builds', 'influencer_followers', 'influencer_follower_count',
  'search_influencers', 'influencer_directory', 'followed_builds', 'my_following', 'my_following_cards', 'admin_influencer_list',
  'follow_member', 'unfollow_member', 'member_follow_state', 'my_follows_page'];
function followRpc(name, args) {
  const writing = ['follow_influencer', 'unfollow_influencer', 'follow_member', 'unfollow_member'].includes(name);
  if (writing) fakeState.rpcCalls.push({ name, args });
  if (name === 'follow_status') fakeState.followStatusCalls.push(args.p_users);
  if (fakeState.rpcError && writing) return { data: null, error: { message: fakeState.rpcError, code: fakeState.rpcErrorCode ?? '42501' } };
  const prof = (id) => TABLES.profiles.find((p) => p.id === id);
  const isInf = (id) => !!prof(id)?.influencer;
  const count = (id) => TABLES.influencer_follows.filter((f) => f.influencer_id === id).length;
  const meRow = meNow();
  const recent = (a, b) => String(b.updated_at ?? b.created_at).localeCompare(String(a.updated_at ?? a.created_at)) || b.id - a.id;
  const card = (b) => {
    const p = prof(b.author_id);
    const l = TABLES.ext_links.find((x) => x.build_id === b.id);
    return {
      id: b.id, counter_id: b.counter_id, seq: b.seq, name: b.name, patch: b.patch, summary: b.summary,
      target_champion: b.counter.target_champion, counter_champion: b.counter.counter_champion, up_count: b.up_count, down_count: b.down_count,
      ...(fakeState.trustMissing ? {} : { trust: b.trust_score ?? null, trust_rank: b.trust_rank ?? null }),
      created_at: b.created_at, updated_at: b.updated_at ?? b.created_at, editor_count: 0,
      author: p ? { id: p.id, nickname: p.nickname, influencer: p.influencer ?? null } : null,
      link: l ? { id: l.id, url: l.url, host: l.host, build_id: l.build_id, sort: l.sort } : null,
    };
  };
  const pageOf = (all, page) => all.slice((Math.max(1, page ?? 1) - 1) * 20, Math.max(1, page ?? 1) * 20);
  if (name === 'admin_influencer_list') {
    fakeState.memberCalls.push({ name, args });
    if (!isAdminNow()) return { data: null, error: { message: '운영자만 할 수 있습니다.', code: '42501' } };
    const LABEL = { creator: '크리에이터', pro: '프로게이머', grandmaster: '그랜드마스터 이상' };
    const all = TABLES.profiles.filter((p) => p.influencer)
      .sort((a, b) => String(b.influencer_at ?? '').localeCompare(String(a.influencer_at ?? '')) || String(a.id).localeCompare(String(b.id)));
    const size = Math.min(Math.max(args.p_size ?? 20, 1), 50);
    const page = Math.max(1, args.p_page ?? 1);
    return ok(structuredClone({
      total: all.length, page, size,
      items: all.slice((page - 1) * size, page * size).map((p) => ({
        id: p.id, nickname: p.nickname, influencer: p.influencer, kind_label: LABEL[p.influencer] ?? p.influencer,
        direct: TABLES.influencer_applications.some((a) => a.user_id === p.id && a.status === 'approved' && a.direct),
        influencer_at: p.influencer_at ?? null, follower_count: count(p.id),
      })),
    }));
  }
  if (name === 'search_influencers') {
    fakeState.searchCalls = [...(fakeState.searchCalls ?? []), args.p_query];
    const q = String(args.p_query ?? '').trim();
    if (!q) return { data: null, error: { message: '검색어를 한 글자 이상 적어 주세요.', code: '22023' } };
    const all = TABLES.profiles.filter((p) => p.influencer && p.nickname && p.nickname.toLowerCase().includes(q.toLowerCase()))
      .map((p) => ({ id: p.id, nickname: p.nickname, influencer: p.influencer, follower_count: count(p.id), build_count: 0, exact: p.nickname.toLowerCase() === q.toLowerCase() }))
      .sort((a, b) => b.exact - a.exact || b.follower_count - a.follower_count || a.nickname.localeCompare(b.nickname));
    return ok({ total: all.length, page: args.p_page ?? 1, size: 20, items: pageOf(all, args.p_page).map(({ exact, ...x }) => x) });
  }
  if (name === 'influencer_directory') {
    // 070·078: 공개 장인 목록 — 검색(선택)·정렬(사진 있는 장인 먼저 → followers|recent)·쪽·크기(1~50). 개수는 search_influencers와 같은 기준(공개 빌드·공개 상대법), 최근 활동 = 공개 빌드의 최근 updated_at
    fakeState.directoryCalls = [...(fakeState.directoryCalls ?? []), args];
    const q = String(args.p_query ?? '').trim();
    if (q.length > 20) return { data: null, error: { message: '검색어는 20자 이하로 적어 주세요.', code: '22023' } };
    const srt = args.p_sort === 'recent' ? 'recent' : 'followers';
    const pg = Math.max(1, args.p_page ?? 1);
    const sz = Math.min(Math.max(args.p_size ?? 10, 1), 50);
    const all = TABLES.profiles.filter((p) => p.influencer && p.nickname && (!q || p.nickname.toLowerCase().includes(q.toLowerCase()))).map((p) => {
      const pub = TABLES.builds.filter((b) => b.author_id === p.id && b.status === 'approved' && b.counter?.status !== 'hidden');
      const at = pub.map((b) => String(b.updated_at ?? b.created_at)).sort().at(-1) ?? null;
      return { id: p.id, nickname: p.nickname, influencer: p.influencer, photo_path: p.photo_path ?? null, follower_count: count(p.id), build_count: pub.length, last_activity_at: at };
    });
    const byRecent = (a, b) => (a.last_activity_at && b.last_activity_at ? b.last_activity_at.localeCompare(a.last_activity_at) : (a.last_activity_at ? -1 : b.last_activity_at ? 1 : 0));
    const byFollowers = (a, b) => b.follower_count - a.follower_count;
    const byPhoto = (a, b) => Number(!!b.photo_path?.trim()) - Number(!!a.photo_path?.trim()); // 078: 사진 있는 장인 먼저 (두 정렬 모두)
    all.sort((a, b) => byPhoto(a, b) || (srt === 'followers' ? byFollowers(a, b) || byRecent(a, b) : byRecent(a, b) || byFollowers(a, b))
      || a.nickname.localeCompare(b.nickname) || String(a.id).localeCompare(String(b.id)));
    return ok({ total: all.length, page: pg, size: sz, sort: srt, items: all.slice((pg - 1) * sz, pg * sz) });
  }
  if (name === 'influencer_builds' || name === 'influencer_follower_count') {
    const p = prof(args.p_user);
    if (!p || !p.influencer || !p.nickname) return ok(null);
    if (name === 'influencer_follower_count') return ok(count(p.id));
    const all = TABLES.builds.filter((b) => b.author_id === p.id && b.status === 'approved')
      .sort((a, b) => String(b.updated_at ?? b.created_at).localeCompare(String(a.updated_at ?? a.created_at)) || b.id - a.id);
    const page = Math.max(1, args.p_page ?? 1);
    return ok(structuredClone({
      influencer: { id: p.id, nickname: p.nickname, influencer: p.influencer }, follower_count: count(p.id), total: all.length, page, size: 20,
      items: all.slice((page - 1) * 20, page * 20).map((b) => ({
        id: b.id, counter_id: b.counter_id, seq: b.seq, name: b.name, patch: b.patch, summary: b.summary,
        target_champion: b.counter.target_champion, counter_champion: b.counter.counter_champion, up_count: b.up_count, down_count: b.down_count,
        ...(fakeState.trustMissing ? {} : { trust: b.trust_score ?? null, trust_rank: b.trust_rank ?? null }), // 090 follow_build_card
        created_at: b.created_at, updated_at: b.updated_at ?? b.created_at, editor_count: 0,
        author: { id: p.id, nickname: p.nickname, influencer: p.influencer },
        link: (() => { const l = TABLES.ext_links.find((x) => x.build_id === b.id); return l ? { id: l.id, url: l.url, host: l.host, build_id: l.build_id, sort: l.sort } : null; })(),
      })),
    }));
  }
  // 083 회원 팔로우: 흐름만 (규칙 자체는 supabase/tests/member_follows_test.sql)
  const restrictedNow = (id) => TABLES.user_restrictions.some((r) => r.user_id === id && !r.lifted_at && Date.parse(r.ends_at) > Date.now());
  const publicCount = (id) => TABLES.builds.filter((b) => b.author_id === id && b.status === 'approved' && (b.counter?.status ?? 'approved') === 'approved').length;
  const pageOpen = (id) => {
    const p = prof(id);
    return !!p && !!p.nickname && !p.influencer && p.role !== 'admin' && !p.is_guest && !restrictedNow(id) && publicCount(id) >= 5;
  };
  const memberCount = (id) => TABLES.member_follows.filter((f) => f.member_id === id).length;
  if (['follow_member', 'unfollow_member', 'member_follow_state', 'my_follows_page'].includes(name) && fakeState.memberFollowsMissing) {
    return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name} in the schema cache` } };
  }
  if (name === 'member_follow_state') {
    if (!pageOpen(args.p_user)) return ok(null);
    return ok({ follower_count: memberCount(args.p_user), following: TABLES.member_follows.some((f) => f.follower_id === meRow?.id && f.member_id === args.p_user) });
  }
  if (!meRow) return { data: null, error: { message: 'permission denied for function ' + name, code: '42501' } };
  if (name === 'follow_member') {
    if (fakeState.restriction) return { data: null, error: { code: 'TL423', message: '활동이 제한된 상태입니다.' } };
    if (!pageOpen(args.p_user)) return { data: null, error: { message: '개인 페이지가 열린 회원만 팔로우할 수 있습니다.', code: 'P0002' } };
    if (args.p_user === meRow.id) return { data: null, error: { message: '나 자신은 팔로우할 수 없습니다.', code: '23514' } };
    if (!TABLES.member_follows.some((f) => f.follower_id === meRow.id && f.member_id === args.p_user)) {
      TABLES.member_follows.push({ follower_id: meRow.id, member_id: args.p_user, created_at: new Date().toISOString() });
    }
    return ok({ following: true, follower_count: memberCount(args.p_user) });
  }
  if (name === 'unfollow_member') {
    TABLES.member_follows = TABLES.member_follows.filter((f) => !(f.follower_id === meRow.id && f.member_id === args.p_user));
    return ok({ following: false, follower_count: memberCount(args.p_user) });
  }
  if (name === 'my_follows_page') {
    fakeState.followsPageCalls.push(args.p_page);
    if (meRow.is_guest) return { data: null, error: { message: '비회원은 팔로우한 사람 목록을 볼 수 없습니다.', code: '42501' } };
    const all = [
      ...TABLES.influencer_follows.filter((f) => f.follower_id === meRow.id && isInf(f.influencer_id))
        .map((f) => ({ id: f.influencer_id, at: f.created_at, kind: 'influencer' })),
      ...TABLES.member_follows.filter((f) => f.follower_id === meRow.id && !isInf(f.member_id))
        .map((f) => ({ id: f.member_id, at: f.created_at, kind: 'member' })),
    ].filter((x) => prof(x.id)?.nickname && !restrictedNow(x.id))
      .sort((a, b) => String(b.at).localeCompare(String(a.at)) || String(a.id).localeCompare(String(b.id)));
    return ok(structuredClone({
      total: all.length, page: Math.max(1, args.p_page ?? 1), size: 20,
      items: pageOf(all, args.p_page).map((x) => {
        const u = prof(x.id);
        const open = x.kind === 'influencer' || pageOpen(x.id);
        return {
          id: x.id, kind: x.kind, nickname: u.nickname, photo_path: u.photo_path ?? null, influencer: u.influencer ?? null,
          main_title: u.main_title ?? null, page_open: open,
          follower_count: !open ? null : x.kind === 'influencer' ? count(x.id) : memberCount(x.id),
          build_count: !open ? null : publicCount(x.id),
        };
      }),
    }));
  }
  if (name === 'follow_status') {
    return ok(Object.fromEntries([...new Set(args.p_users ?? [])].map((u) => [u, isInf(u) && TABLES.influencer_follows.some((f) => f.follower_id === meRow.id && f.influencer_id === u)])));
  }
  if (name === 'influencer_followers') {
    // 063: 게스트 거부, 장인 본인·운영자(모드 켜짐)만, 장인 본인이 볼 때만 장인과 차단 관계인 팔로워를 빼고 센다(운영자는 전부), 날짜 없음
    if (meRow.is_guest) return { data: null, error: { message: '비회원은 팔로워 목록을 볼 수 없습니다. 마이페이지에서 구글·카카오를 연결해 주세요.', code: '42501' } };
    if (args.p_user !== meRow.id && !isAdminNow()) return { data: null, error: { message: '팔로워 목록은 장인 본인만 볼 수 있습니다.', code: '42501' } };
    if (!isInf(args.p_user)) return { data: null, error: { message: '인증된 장인을 찾지 못했습니다.', code: 'P0002' } };
    const blockedPair = (a, b) => TABLES.user_blocks.some((r) => (r.blocker_id === a && r.blocked_id === b) || (r.blocker_id === b && r.blocked_id === a));
    const own = args.p_user === meRow.id;
    const all = TABLES.influencer_follows.filter((f) => f.influencer_id === args.p_user && !(own && blockedPair(f.follower_id, args.p_user)))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const page = Math.max(1, args.p_page ?? 1);
    return ok(structuredClone({
      follower_count: all.length, total: all.length, page, size: 20,
      items: all.slice((page - 1) * 20, page * 20).map((f) => {
        const u = prof(f.follower_id);
        return { id: f.follower_id, nickname: u?.nickname ?? null, influencer: u?.influencer ?? null, nickname_state: u?.nickname_state ?? null };
      }),
    }));
  }
  if (name === 'followed_builds') {
    const mine = TABLES.influencer_follows.filter((f) => f.follower_id === meRow.id && isInf(f.influencer_id)).map((f) => f.influencer_id);
    const all = TABLES.builds.filter((b) => mine.includes(b.author_id) && b.status === 'approved').sort(recent);
    return ok(structuredClone({ total: all.length, page: args.p_page ?? 1, size: 20, items: pageOf(all, args.p_page).map(card) }));
  }
  // 079: 내가 팔로우한 장인 카드 — my_following과 같은 순서·20개씩 + 사진·공개 빌드 수, 인증 없음·닉네임 없음·정지 중인 장인은 뺀다
  if (name === 'my_following_cards') {
    fakeState.followCardsCalls = (fakeState.followCardsCalls ?? 0) + 1;
    if (fakeState.followCardsMissing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.my_following_cards(p_page) in the schema cache' } };
    if (meRow.is_guest) return { data: null, error: { message: '비회원은 팔로우한 장인 목록을 볼 수 없습니다. 마이페이지에서 구글·카카오를 연결해 주세요.', code: '42501' } };
    const now = new Date().toISOString();
    const restricted = (id) => TABLES.user_restrictions.some((r) => r.user_id === id && !r.lifted_at && String(r.ends_at) > now);
    const all = TABLES.influencer_follows.filter((f) => f.follower_id === meRow.id)
      .filter((f) => { const u = prof(f.influencer_id); return u?.influencer && u.nickname && !restricted(u.id); })
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(a.influencer_id).localeCompare(String(b.influencer_id)));
    const builds = (id) => TABLES.builds.filter((b) => b.author_id === id && b.status === 'approved' && (b.counter?.status ?? 'approved') === 'approved').length;
    return ok(structuredClone({
      total: all.length, page: Math.max(1, args.p_page ?? 1), size: 20,
      items: pageOf(all, args.p_page).map((f) => {
        const u = prof(f.influencer_id);
        return { id: u.id, nickname: u.nickname, influencer: u.influencer, photo_path: u.photo_path ?? null, follower_count: count(u.id), build_count: builds(u.id) };
      }),
    }));
  }
  if (name === 'my_following') {
    if (meRow.is_guest) return { data: null, error: { message: '비회원은 팔로우한 장인 목록을 볼 수 없습니다. 마이페이지에서 구글·카카오를 연결해 주세요.', code: '42501' } };
    const all = TABLES.influencer_follows.filter((f) => f.follower_id === meRow.id)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return ok(structuredClone({
      total: all.length, page: args.p_page ?? 1, size: 20,
      items: pageOf(all, args.p_page).map((f) => {
        const u = prof(f.influencer_id);
        return { id: f.influencer_id, nickname: u?.nickname ?? null, influencer: u?.influencer ?? null, follower_count: count(f.influencer_id) };
      }),
    }));
  }
  if (name === 'follow_influencer') {
    if (!isInf(args.p_user)) return { data: null, error: { message: '인증된 장인만 팔로우할 수 있습니다.', code: 'P0002' } };
    if (args.p_user === meRow.id) return { data: null, error: { message: '나 자신은 팔로우할 수 없습니다.', code: '23514' } };
    if (!TABLES.influencer_follows.some((f) => f.follower_id === meRow.id && f.influencer_id === args.p_user)) {
      TABLES.influencer_follows.push({ follower_id: meRow.id, influencer_id: args.p_user, created_at: new Date().toISOString() });
    }
    return ok({ following: true, follower_count: count(args.p_user) });
  }
  if (name === 'unfollow_influencer') {
    TABLES.influencer_follows = TABLES.influencer_follows.filter((f) => !(f.follower_id === meRow.id && f.influencer_id === args.p_user));
    return ok({ following: false, follower_count: count(args.p_user) });
  }
  return null;
}

// ---------------- 092 상대법 요청 (SPEC 6-203) ----------------
// 흐름만 흉내 낸다 (규칙 자체는 supabase/tests/build_requests_test.sql). 읽기(목록·한 쌍 상태·운영자 목록)는 화면이 알아서 부르므로 rpcCalls에 넣지 않는다.
const REQUEST_RPCS = ['build_requests_page', 'build_request_for', 'request_build', 'cancel_build_request', 'report_build_request',
  'admin_build_requests', 'hide_build_request', 'restore_build_request', 'delete_build_request'];
const REQUEST_READS = ['build_requests_page', 'build_request_for', 'admin_build_requests'];
function requestOf(id) {
  const r = id != null ? TABLES.build_requests.find((x) => x.id === id) : null;
  return r ? { target_champion: r.target, counter_champion: r.mine, status: r.status } : null;
}
/** 요청 기능 켜기 + 요청 줄 넣기. rows = [{ id, target, mine, status?, created_at?, members?: [user id], reports?: [{ reporter_id, reason }] }] */
export function fakeRequests(rows = []) {
  fakeState.requestsOn = true;
  for (const r of rows) {
    TABLES.build_requests.push({
      status: 'open', created_at: `2026-12-${String(r.day ?? 3).padStart(2, '0')}T03:00:00Z`, solved_at: null, solved_build_id: null, hidden_at: null, hide_reason: null,
      ...r, members: undefined, reports: undefined,
    });
    (r.members ?? []).forEach((u, i) => TABLES.build_request_members.push({ request_id: r.id, user_id: u, joined_at: `2026-12-03T0${i}:00:00Z` }));
    (r.reports ?? []).forEach((x) => TABLES.build_request_reports.push({ request_id: r.id, detail: null, ...x }));
  }
}
/** 092 실행 전 DB */
export function fakeRequestsMissing() {
  fakeState.requestsOn = true;
  fakeState.requestsMissing = true;
}
function requestRpc(name, args) {
  if (!REQUEST_READS.includes(name)) fakeState.rpcCalls.push({ name, args });
  else (fakeState.requestReads ??= []).push({ name, args });
  if (fakeState.requestsMissing) return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name} in the schema cache` } };
  if (!fakeState.requestsOn) return { data: null, error: null }; // 요청 기능을 켜지 않은 시험: 빈 응답 → 화면은 요청 칸을 그리지 않는다
  if (fakeState.requestError) return { data: null, error: { message: fakeState.requestError, code: 'P0001' } };
  const uid = fakeState.session?.user.id ?? null;
  const prof = TABLES.profiles.find((p) => p.id === uid);
  const members = (id) => TABLES.build_request_members.filter((m) => m.request_id === id);
  const reports = (id) => TABLES.build_request_reports.filter((x) => x.request_id === id);
  const fold = 3;
  const publicBuilds = (t, m) => {
    const c = TABLES.counters.find((k) => k.target_champion === t && k.counter_champion === m && k.status === 'approved');
    return c ? TABLES.builds.filter((b) => b.counter_id === c.id && b.status === 'approved').length : 0;
  };
  const counterOf = (t, m) => TABLES.counters.find((k) => k.target_champion === t && k.counter_champion === m);
  const item = (q) => ({
    id: q.id, target: q.target, mine: q.mine, status: q.status, created_at: q.created_at, solved_at: q.solved_at, build_id: q.solved_build_id,
    waiting: members(q.id).length, joined: !!uid && members(q.id).some((m) => m.user_id === uid),
  });
  const fail = (code, message) => ({ data: null, error: { code, message } });
  if (name === 'build_requests_page') {
    const mine = args.p_scope === 'mine';
    if (mine && !uid) return { data: { total: 0, offset: 0, items: [], has_more: false }, error: null };
    let list = TABLES.build_requests.filter((q) => (mine
      ? ['open', 'done'].includes(q.status) && members(q.id).some((m) => m.user_id === uid)
      : q.status === 'open' && reports(q.id).length < fold));
    list = list.sort((a, b) => (mine && a.status !== b.status ? (a.status === 'open' ? -1 : 1)
      : a.status === 'done' && mine ? String(b.solved_at).localeCompare(String(a.solved_at)) : String(a.created_at).localeCompare(String(b.created_at)) || a.id - b.id));
    const off = args.p_offset ?? 0;
    const lim = args.p_limit ?? 5;
    return { data: { total: list.length, offset: off, items: list.slice(off, off + lim).map(item), has_more: off + lim < list.length }, error: null };
  }
  if (name === 'build_request_for') {
    const t = args.p_target;
    const m = args.p_mine;
    const n = publicBuilds(t, m);
    const c = counterOf(t, m);
    const r = TABLES.build_requests.find((q) => q.target === t && q.mine === m && ['open', 'hidden'].includes(q.status));
    const why = n >= 1 ? 'has_builds' : c && c.status !== 'approved' ? 'hidden_matchup' : r?.status === 'hidden' ? 'hidden_request' : null;
    return {
      data: {
        public_builds: n, counter_id: c?.status === 'approved' ? c.id : null, can_request: why === null, blocked: why,
        request: r?.status === 'open' ? { id: r.id, created_at: r.created_at, waiting: members(r.id).length, joined: !!uid && members(r.id).some((x) => x.user_id === uid) } : null,
      },
      error: null,
    };
  }
  if (name === 'request_build') {
    if (!uid) return fail('42501', '로그인이 필요합니다.');
    if (prof?.is_guest) return fail('42501', '비회원은 요청할 수 없습니다. 구글·카카오를 연결하면 요청할 수 있습니다.');
    if (!prof?.nickname) return fail('42501', '닉네임을 정한 뒤에 요청할 수 있습니다.');
    const t = args.p_target;
    const m = args.p_mine;
    if (publicBuilds(t, m) >= 1) return fail('23514', '이미 공개된 빌드가 있는 상대법입니다. 그 빌드를 먼저 확인해 주세요.');
    let r = TABLES.build_requests.find((q) => q.target === t && q.mine === m && ['open', 'hidden'].includes(q.status));
    if (r?.status === 'hidden') return fail('23514', '운영진이 숨긴 요청이라 요청할 수 없습니다.');
    let created = false;
    if (!r) {
      r = { id: 9000 + TABLES.build_requests.length, target: t, mine: m, status: 'open', created_at: new Date().toISOString(), solved_at: null, solved_build_id: null };
      TABLES.build_requests.push(r);
      created = true;
    }
    const already = members(r.id).some((x) => x.user_id === uid);
    if (!already) TABLES.build_request_members.push({ request_id: r.id, user_id: uid, joined_at: new Date().toISOString() });
    return { data: { request_id: r.id, created, already, joined: true, waiting: members(r.id).length }, error: null };
  }
  if (name === 'cancel_build_request') {
    if (!uid) return fail('42501', '로그인이 필요합니다.');
    const r = TABLES.build_requests.find((q) => q.id === args.p_request);
    if (!r || r.status === 'done') return fail('P0002', '취소할 수 있는 요청이 아닙니다. (이미 빌드가 올라왔거나 지워진 요청)');
    if (!members(r.id).some((x) => x.user_id === uid)) return fail('P0002', '내가 요청한 상대법이 아닙니다.');
    TABLES.build_request_members = TABLES.build_request_members.filter((x) => !(x.request_id === r.id && x.user_id === uid));
    const removed = r.status === 'open' && members(r.id).length === 0;
    if (removed) TABLES.build_requests = TABLES.build_requests.filter((q) => q !== r);
    return { data: { request_id: r.id, waiting: members(r.id).length, removed }, error: null };
  }
  if (name === 'report_build_request') {
    if (!uid || !prof?.nickname) return fail('42501', '로그인이 필요합니다.');
    if (prof.is_guest) return fail('42501', '비회원은 신고할 수 없습니다. 구글·카카오를 연결하면 신고할 수 있습니다.');
    if (!['troll', 'spam', 'other'].includes(args.p_reason)) return fail('22023', '신고 이유를 골라 주세요.');
    if (args.p_reason === 'other' && !args.p_detail) return fail('22023', '기타 이유를 적어 주세요.');
    if (members(args.p_request).some((x) => x.user_id === uid)) return fail('23514', '내가 요청한 상대법은 신고할 수 없습니다. 필요 없으면 요청을 취소해 주세요.');
    if (reports(args.p_request).some((x) => x.reporter_id === uid)) return fail('23505', '이미 신고한 요청입니다.');
    TABLES.build_request_reports.push({ request_id: args.p_request, reporter_id: uid, reason: args.p_reason, detail: args.p_detail ?? null });
    return { data: null, error: null };
  }
  // 운영자
  if (prof?.role !== 'admin') return fail('42501', '운영자만 할 수 있습니다.');
  if (name === 'admin_build_requests') {
    const f = args.p_filter ?? 'open';
    const list = TABLES.build_requests.filter((q) => (f === 'all' ? true : f === 'reported' ? q.status === 'open' && reports(q.id).length > 0 : q.status === f));
    const off = args.p_offset ?? 0;
    const lim = args.p_limit ?? 20;
    const items = list.slice(off, off + lim).map((q) => {
      const first = [...members(q.id)].sort((a, b) => String(a.joined_at).localeCompare(String(b.joined_at)))[0];
      const fp = first ? TABLES.profiles.find((p) => p.id === first.user_id) : null;
      const reasons = {};
      reports(q.id).forEach((x) => { reasons[x.reason] = (reasons[x.reason] ?? 0) + 1; });
      return {
        ...item(q), hidden_at: q.hidden_at ?? null, hide_reason: q.hide_reason ?? null, rewardable: false,
        reports: reports(q.id).length, report_reasons: reports(q.id).length ? reasons : null,
        first: first ? { id: first.user_id, nickname: fp?.nickname ?? null } : null,
      };
    });
    return { data: { total: list.length, offset: off, items, has_more: off + lim < list.length, fold }, error: null };
  }
  const r = TABLES.build_requests.find((q) => q.id === args.p_request);
  if (name === 'hide_build_request') {
    if (!r || r.status !== 'open') return fail('P0002', '숨길 수 있는 요청이 아닙니다. (기다리는 요청만)');
    Object.assign(r, { status: 'hidden', hidden_at: new Date().toISOString(), hide_reason: args.p_reason });
    return { data: null, error: null };
  }
  if (name === 'restore_build_request') {
    if (!r || r.status === 'done') return fail('P0002', '다시 보이게 할 수 있는 요청이 아닙니다.');
    TABLES.build_request_reports = TABLES.build_request_reports.filter((x) => x.request_id !== r.id);
    Object.assign(r, { status: 'open', hidden_at: null, hide_reason: null });
    return { data: null, error: null };
  }
  if (name === 'delete_build_request') {
    if (!r) return fail('P0002', '요청을 찾지 못했습니다. (이미 지워졌을 수 있습니다)');
    TABLES.build_requests = TABLES.build_requests.filter((q) => q !== r);
    TABLES.build_request_members = TABLES.build_request_members.filter((x) => x.request_id !== r.id);
    return { data: null, error: null };
  }
  return { data: null, error: null };
}
