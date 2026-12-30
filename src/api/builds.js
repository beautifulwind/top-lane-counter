// 빌드 접근 계층. 화면 컴포넌트는 이 모듈만 호출한다.
// 권한은 DB가 막는다: 등록은 RLS + 검사 트리거(승인 대기로만), 투표는 vote_build(), 승인·거절·숨기기·다시 공개는 운영자 전용 함수.
import { getBuildLinks } from './links';
import { getSavedInCounter } from './bookmarks';
import { db } from './supabase';
import { invalidateSearchIndex } from './searchIndex';
import { invalidatePopularBuilds } from './homePopular';
import { invalidateChampionCounts } from './championCounts';
import { invalidateBuildCount } from './buildCount';
import { invalidateAllBuilds } from './allBuilds';
import { freshGameData, getItems, getLatestVersion, getRunes, getSummonerSpells } from './ddragon';
import { START_GOLD_MAX, toProposalBuild, toRow } from '../lib/buildContent';
import { cleanTrust, compareTrust } from '../lib/trust';
import { getMyRatingsInCounter, withTrust } from './ratings';
import { toWikiPayload } from '../lib/wikiBuild';
import { DIFFICULTY_BATCH, cleanDifficulty } from '../lib/difficulty';
import { invalidateContentScreens } from '../lib/screenCache';

const PERSON = 'nickname, role, level, main_title, is_guest, influencer, nickname_state'; // 046: 장인 표시·인증 대기·닉네임 변경 예정
const BUILD_FIELDS =
  'id, counter_id, author_id, proposal_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, ' +
  'up_count, down_count, status, created_at, version, edited_at, ' +
  'name, seq, summary, level_notes, lane_cautions, updated_at, ' + // 038: 빌드 = 공략 한 벌
  'skill_sequence, ' + // 065: 스킬 순서 상세 — DB 065를 먼저 실행해야 한다 (칸이 없으면 빌드 읽기가 통째로 실패)
  'difficulty'; // 071: 난이도 별점(0.5~5.0, 비어 있으면 null) — DB 071을 먼저 실행해야 한다 (6-104)
/** 090 신뢰도 칸. 090 전 DB면 withTrust가 빼고 다시 묻는다 (점수 = null → 화면 「-」) */
const TRUST_FIELDS = 'trust_score, trust_count, trust_rank';
const fields = (trust) => (trust ? `${BUILD_FIELDS}, ${TRUST_FIELDS}` : BUILD_FIELDS);
const AUTHOR = `author:profiles!builds_author_id_fkey(${PERSON})`;
const COUNTER = 'counter:counters!builds_counter_id_fkey(id, target_champion, counter_champion, status)';
const REVIEW_FIELDS =
  'approve_note, reject_reason, hide_reason, hidden_at, reviewed_at, original_build, revision_note, revision_requested_at, resubmitted_at';

function friendly(error, fallback) {
  const msg = error?.message ?? '';
  const err = (text) => Object.assign(new Error(text), { code: error?.code ?? null }); // code: TL412(먼저 수정됨) 등을 화면이 구분한다
  if (/row-level security/i.test(msg)) return err('빌드를 등록할 권한이 없습니다. 로그인하고 닉네임을 정했는지 확인해 주세요.');
  if (/permission denied/i.test(msg)) return err('권한이 없습니다. (로그인이 필요하거나 운영자만 할 수 있는 작업입니다)');
  if (/[가-힣]/.test(msg)) return err(msg);
  return err(`${fallback} (${msg})`);
}

/** 빌드 수정이 다른 사람과 겹쳤을 때 DB가 내는 오류 코드 (038 edit_build) */
export const BUILD_CONFLICT = 'TL412';

async function run(query, fallback) {
  const { data, error } = await query;
  if (error) throw friendly(error, fallback);
  return data;
}

/** 빌드 칸을 읽는 요청: make(cols) — 090 칸을 넣어 묻고, 칸이 없으면 빼고 한 번 더 */
const runBuilds = (make, fallback) => run(withTrust((trust) => make(fields(trust))), fallback);

const READ_ONLY_RPC = new Set(['vote_build', 'build_contributors', 'admin_build_revisions', 'build_editor_counts', 'build_difficulties']);

async function rpc(name, args, fallback) {
  const { data, error } = await db().rpc(name, args);
  if (error) throw friendly(error, fallback);
  if (!READ_ONLY_RPC.has(name) || name === 'vote_build') invalidateContentScreens(); // 6-171: 화면 데이터 기억(챔피언·상대법·/builds)도 — 추천은 추천 수·내 표가 바뀐다
  if (!READ_ONLY_RPC.has(name)) { invalidateSearchIndex(); invalidateBuildCount(); invalidateAllBuilds(); invalidatePopularBuilds(); invalidateChampionCounts(); } // 빌드 등록·수정·숨김 등(새 상대법 포함) → 홈 검색 목록·빌드 수·전체 빌드 목록·홈 인기 빌드·격자 순서 새로 (6-61, 6-78, 6-154, 6-157)
  return data;
}

/**
 * DB 줄 → 화면 빌드. up·down(옛 추천 수)은 화면에 보이지 않지만 옛 앱 호환 데이터라 그대로 실어 둔다.
 * trust = 화면 점수 | null, trustCount = 평가 수(화면에는 안 보임 — 수정 주의 안내 기준만), trust_rank = 정렬 점수 | null
 */
const shape = ({ up_count, down_count, trust_score, trust_count, trust_rank, ...b }) => ({
  ...b, up: up_count, down: down_count,
  trust: cleanTrust(trust_score), trustCount: Number(trust_count ?? 0) || 0, trust_rank: trust_rank ?? null,
});

/** 일찍 시작한 요청이 먼저 실패해도 처리 안 된 거부(unhandled rejection)가 되지 않게 결과를 담아 두고, 원래 순서대로 풀어 본다 */
const settle = (p) => Promise.resolve(p).then((value) => ({ value }), (error) => ({ error }));
const unwrap = (r) => {
  if (r.error) throw r.error;
  return r.value;
};

/**
 * 상대법의 공개된 빌드 (신뢰도순, lib/trust compareTrust). userId를 주면 내 평가(myScore: 0~100 | null, 090)와 저장 여부(saved, 066)도 붙인다.
 * 내 평가·저장 여부는 못 읽어도(090·066 전·오류) 없음으로 — 빌드 화면은 그대로 열린다.
 * 빌드·내 평가·편집자 수·링크는 서로 기다릴 필요가 없어 한 번에 보낸다. 오류는 빌드 쪽만 던진다.
 * 090: 추천은 화면에서 없앴다 — 내 추천(build_votes)은 더 읽지 않는다 (DB·옛 앱 1.5.x는 그대로).
 */
export async function getBuilds(counterRowId, userId = null) {
  const rowsReq = settle(runBuilds(
    (cols) => db().from('builds').select(`${cols}, ${AUTHOR}`).eq('counter_id', counterRowId).eq('status', 'approved'),
    '빌드를 불러오지 못했습니다.',
  ));
  const ratingsReq = getMyRatingsInCounter(userId, counterRowId); // 실패하지 않는다 (빈 값)
  const sideReq = settle(Promise.all([getBuildEditorCounts(counterRowId), getBuildLinks(counterRowId)]));
  const savedReq = getSavedInCounter(userId, counterRowId); // 실패하지 않는다 (빈 Set)
  const rows = unwrap(await rowsReq);
  const [editors, links] = rows.length > 0 ? unwrap(await sideReq) : [{}, {}];
  const [saved, mine] = await Promise.all([savedReq, ratingsReq]);
  return rows
    .map((b) => ({
      ...shape(b), myScore: mine[b.id] ?? null, editors: editors[b.id] ?? 0,
      link: links[b.id] ?? null, // 047: 장인 빌드 링크 (공개된 것만)
      saved: saved.has(b.id), // 066: 내가 저장한 빌드
    }))
    .sort(compareTrust);
}

/** 빌드마다 처음 만든 분을 뺀 기여자 수 {빌드 id: N} (046, 장인 빌드 "이후 N명이 수정했습니다"). 못 읽으면 빈 값 — 라벨만 빠진다 */
async function getBuildEditorCounts(counterRowId) {
  const { data, error } = await db().rpc('build_editor_counts', { p_counter: counterRowId });
  return error ? {} : (data ?? {});
}

/** 빌드 등록 → 승인 대기. patch = 지금 Data Dragon 버전 */
export async function submitBuild(userId, counterRowId, build, patch) {
  await run(
    db().from('builds').insert({ counter_id: counterRowId, author_id: userId, patch, ...toRow(build) }),
    '빌드를 보내지 못했습니다.',
  );
  invalidateContentScreens(); // 6-171
}

// ---------------- 상대법 = 빌드 묶음, 승인 없이 바로 공개 (038) ----------------
// v = 입력 값 (wikiBuild.emptyWikiBuild 모양), patch = 지금 Data Dragon 버전

/** 새 상대법 + 첫 빌드. 돌려주는 값: { counter_id, build_id } */
export const createMatchup = (target, mine, v, patch) =>
  rpc('create_matchup', { p_target: target, p_mine: mine, p_build: toWikiPayload(v, patch) }, '상대법을 등록하지 못했습니다.');

/** 상대법에 새 빌드. 돌려주는 값: 새 빌드 id */
export const createBuild = (counterRowId, v, patch) =>
  rpc('create_build', { p_counter: counterRowId, p_build: toWikiPayload(v, patch) }, '빌드를 등록하지 못했습니다.');

/** 빌드 수정 (위키). version = 고치기 시작할 때의 버전 → 다른 사람이 먼저 고쳤으면 BUILD_CONFLICT. 돌려주는 값: 새 버전 */
export const editBuild = (b, v, patch) =>
  rpc('edit_build', { p_id: b.id, p_version: b.version, p_build: toWikiPayload(v, patch) }, '빌드를 수정하지 못했습니다.');

/**
 * 난이도 별점 저장 (071 set_build_difficulty): 내 빌드만(숨긴 빌드도 됨), value = 0.5 단위 0.5~5.0 | null(비우기).
 * difficulty 칸만 바꾼다 — 수정 기록·빌드 수정 알림·푸시는 생기지 않는다 (빌드 내용을 고치는 editBuild와 따로 부른다).
 * 돌려주는 값: { build_id, difficulty }
 */
export async function setBuildDifficulty(buildId, value) {
  const v = cleanDifficulty(value);
  if (value != null && v == null) throw new Error('난이도는 0.5부터 5.0까지 0.5 단위로 골라 주세요.');
  return rpc('set_build_difficulty', { p_build: buildId, p_difficulty: v }, '난이도를 저장하지 못했습니다.');
}

/**
 * 새 빌드를 등록한 직후 난이도 별점 저장 (create_build·create_matchup은 그대로 두고 id를 받은 뒤 따로 부른다 — 한 트랜잭션은 아님).
 * 별점이 없으면 부르지 않는다. 저장에 실패해도 던지지 않고 false (등록은 이미 성공했으므로 화면이 안내만 한다). 저장했거나 필요 없으면 true
 */
export async function saveDifficultyAfterCreate(buildId, value) {
  if (value == null) return true;
  try {
    await setBuildDifficulty(buildId, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * 빌드 id 목록의 난이도 별점 (071 build_difficulties): { 빌드 id: 별점 } — 비어 있거나 볼 수 없는 빌드는 키 없음.
 * 한 번에 200개까지라 나눠 부른다. 호출이 실패해도 던지지 않는다 (별점만 비고 화면은 그대로) — 실패한 id는 failed로 알려 준다.
 * 돌려주는 값: { values, failed: [id…] }
 */
export async function getBuildDifficulties(ids) {
  const list = [...new Set((ids ?? []).filter((id) => Number.isInteger(id)))];
  const values = {};
  const failed = [];
  const chunks = [];
  for (let i = 0; i < list.length; i += DIFFICULTY_BATCH) chunks.push(list.slice(i, i + DIFFICULTY_BATCH));
  await Promise.all(chunks.map(async (chunk) => {
    try {
      const { data, error } = await db().rpc('build_difficulties', { p_ids: chunk });
      if (error) throw error;
      for (const [id, v] of Object.entries(data ?? {})) {
        const n = cleanDifficulty(v);
        if (n != null) values[Number(id)] = n;
      }
    } catch {
      failed.push(...chunk);
    }
  }));
  return { values, failed };
}

/** 기여자 (시초 먼저, 그다음 최근 수정 순): [{ user_id, nickname, role, is_guest, level, main_title, is_origin }] */
export async function getBuildContributors(buildId) {
  return (await rpc('build_contributors', { p_build: buildId }, '기여자 목록을 불러오지 못했습니다.')) ?? [];
}

/** 추천(1)·비추천(-1)·취소(null). 돌려주는 값: { up, down, mine }. 090부터 화면에는 버튼이 없다(옛 앱 1.5.x 호환으로만 남김) */
export const voteBuild = (buildId, value) =>
  rpc('vote_build', { p_build_id: buildId, p_value: value }, '투표하지 못했습니다.');

/** 내 빌드 (최근 순, 모든 상태). RLS가 내 것만 돌려준다. counter: 숨긴 카운터면 null */
export async function getMyBuilds(userId) {
  const rows = await runBuilds(
    (cols) => db().from('builds').select(`${cols}, ${REVIEW_FIELDS}, ${COUNTER}`)
      .eq('author_id', userId).order('created_at', { ascending: false }),
    '내 빌드를 불러오지 못했습니다.',
  );
  return rows.map(shape);
}

/** 내 빌드 하나 ([이 빌드로 다시 쓰기], [고쳐서 다시 제출]) */
export async function getMyBuild(userId, id) {
  const row = await runBuilds(
    (cols) => db().from('builds').select(`${cols}, ${REVIEW_FIELDS}, ${COUNTER}`).eq('author_id', userId).eq('id', id).maybeSingle(),
    '빌드를 불러오지 못했습니다.',
  );
  return row && shape(row);
}

// ---------------- 운영자 ----------------

const LOGS = `logs:build_status_log(id, action, reason, created_at, actor:profiles!build_status_log_actor_fkey(${PERSON}))`;

/** 같은 카운터에 공개된 다른 빌드 (똑같은 빌드인지 비교용) */
async function approvedByCounter(counterIds) {
  if (counterIds.length === 0) return [];
  return run(
    db().from('builds').select(BUILD_FIELDS).eq('status', 'approved').in('counter_id', counterIds),
    '공개된 빌드를 확인하지 못했습니다.',
  );
}

const newestFirst = (logs) => [...(logs ?? [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

/** 승인 대기 빌드 (오래된 순) + 같은 카운터의 공개 빌드 (approved) */
export async function getPendingBuilds() {
  const pending = await run(
    db().from('builds').select(`${BUILD_FIELDS}, ${AUTHOR}, ${COUNTER}`).eq('status', 'pending').order('created_at', { ascending: true }),
    '빌드 승인 대기 목록을 불러오지 못했습니다.',
  );
  const approved = await approvedByCounter([...new Set(pending.map((b) => b.counter_id))]);
  return { pending: pending.map(shape), approved: approved.map(shape) };
}

/** 숨긴 빌드 (최근 숨긴 순) + 기록 */
export async function getHiddenBuilds() {
  const rows = await runBuilds(
    (cols) => db().from('builds').select(`${cols}, ${REVIEW_FIELDS}, ${AUTHOR}, ${COUNTER}`).eq('status', 'hidden')
      .order('hidden_at', { ascending: false }),
    '숨긴 빌드를 불러오지 못했습니다.',
  );
  return rows.map(shape);
}

/** 빌드 하나 (운영자 [자세히]) + 처리 기록 + 같은 카운터의 공개 빌드 */
export async function getBuildForReview(id) {
  const row = await run(
    db().from('builds').select(`${BUILD_FIELDS}, ${REVIEW_FIELDS}, ${AUTHOR}, ${COUNTER}, ${LOGS}`).eq('id', id).maybeSingle(),
    '빌드를 불러오지 못했습니다.',
  );
  if (!row) return null;
  const approved = await approvedByCounter([row.counter_id]);
  return { build: { ...shape(row), logs: newestFirst(row.logs) }, approved: approved.map(shape) };
}

/** 재검토를 요청하고 작성자가 고쳐 내기를 기다리는 빌드 */
export async function getRevisionBuilds() {
  const rows = await run(
    db().from('builds').select(`${BUILD_FIELDS}, ${REVIEW_FIELDS}, ${AUTHOR}, ${COUNTER}`).eq('status', 'revision_requested')
      .order('revision_requested_at', { ascending: true }),
    '재검토 기다리는 빌드를 불러오지 못했습니다.',
  );
  return rows.map(shape);
}

/**
 * 승인: 메모 필수. edited = 운영자가 고친 빌드(등록 화면 값 모양) | null(그대로), patch = 지금 Data Dragon 버전
 */
export const approveBuild = (b, note, edited = null, patch = null) =>
  rpc('approve_build', {
    p_id: b.id, p_note: note, p_build: edited ? toProposalBuild(edited, patch) : null, p_version: b.version,
  }, '승인하지 못했습니다.');
/** 거절: 승인 대기·재검토 기다리는 중인 빌드 */
export const rejectBuild = (b, reason) =>
  rpc('reject_build', { p_id: b.id, p_reason: reason, p_version: b.version }, '거절하지 못했습니다.');
export const requestBuildRevision = (b, note) =>
  rpc('request_build_revision', { p_id: b.id, p_note: note, p_version: b.version }, '재검토를 요청하지 못했습니다.');
export const cancelBuildRevision = (id, note) => rpc('cancel_build_revision', { p_id: id, p_note: note }, '요청을 취소하지 못했습니다.');
/** 승인 대기 중인 내 빌드 고치기 (지금 패치로, 순서는 그대로). 본인만 */
export const editMyBuild = (id, build, patch) =>
  rpc('edit_my_build', { p_id: id, p_build: toProposalBuild(build, patch) }, '고치지 못했습니다.');
/** 재검토 요청 받은 내 빌드를 고쳐서 다시 제출 (지금 패치로) → 승인 대기. 본인만 */
export const resubmitBuild = (id, build, patch) =>
  rpc('resubmit_build', { p_id: id, p_build: toProposalBuild(build, patch) }, '다시 보내지 못했습니다.');
export const hideBuild = (id, reason) => rpc('hide_build', { p_id: id, p_reason: reason }, '숨기지 못했습니다.');
export const restoreBuild = (id, note) => rpc('restore_build', { p_id: id, p_note: note }, '다시 공개하지 못했습니다.');

/**
 * 운영자: 빌드 수정 기록 자세히 (043, 최근 순). before = 이 기록 번호보다 앞의 것 (더 보기)
 * 돌려주는 값: { build: { id, counter_id, seq, name, status, version, is_first, target_champion, counter_champion, counter_status, author, current },
 *   revisions: [{ id, kind(create·edit·migrate·revert), version, created_at, revert_of, editor, before, after }], has_more, keep_days }
 */
export const getBuildRevisions = (id, before = null, limit = 20) =>
  rpc('admin_build_revisions', { p_build: id, p_before: before, p_limit: limit }, '수정 기록을 불러오지 못했습니다.');
/** 운영자: 그 수정 기록의 "후" 내용으로 되돌리기 (메모 필수). version = 화면이 본 빌드 버전 (다르면 TL412). 돌려주는 값: { version, removed_contributors } */
export const revertBuild = (id, revisionId, version, note) =>
  rpc('revert_build', { p_build: id, p_revision: revisionId, p_version: version, p_note: note }, '되돌리지 못했습니다.');

// ---------------- 시작 아이템 합계 상한·아이템 가격표 (018) ----------------

/** 시작 아이템 합계 상한 (xp_rules.starting_gold_max, 없으면 500) */
export async function getStartGoldMax() {
  const row = await run(
    db().from('xp_rules').select('value').eq('key', 'starting_gold_max').maybeSingle(),
    '빌드 규칙을 불러오지 못했습니다.',
  );
  return row?.value ?? START_GOLD_MAX;
}

/** 빌드 입력·검토 화면이 쓰는 게임 데이터 + 시작템 합계 상한 */
export async function getBuildGame() {
  // 6-125: 저장된 게임 데이터를 쓰는 중이면 최신 패치 확인을 기다린 뒤 (옛 아이템·패치 번호로 등록하지 않게). DB 요청은 기다리지 않고 함께
  const [[items, runes, spells, latest], startGoldMax] = await Promise.all([
    freshGameData().then(() => Promise.all([getItems(), getRunes(), getSummonerSpells(), getLatestVersion()])),
    getStartGoldMax(),
  ]);
  return { items, runes, spells, latest, startGoldMax };
}

/** DB 아이템 가격표 상태: 기준 패치와 아이템 수 (비어 있으면 patch = null) */
export async function getItemPriceInfo() {
  const rows = await run(db().from('item_prices').select('patch').limit(1), '아이템 가격표를 불러오지 못했습니다.');
  return { patch: rows?.[0]?.patch ?? null };
}

/** 운영자: DB 가격표를 지금 패치의 상점 아이템 가격·종류로 통째로 바꾼다. 바뀐 아이템 수를 돌려준다 */
export async function updateItemPrices(items, patch) {
  const shop = Object.values(items).filter((it) => it.shop);
  const prices = Object.fromEntries(shop.map((it) => [it.id, it.gold]));
  const kinds = Object.fromEntries(shop.map((it) => [it.id, it.kind])); // 028: 핵심 템트리 검사용 종류
  return rpc('set_item_prices', { p_patch: patch, p_prices: prices, p_kinds: kinds }, '아이템 가격표를 갱신하지 못했습니다.');
}
