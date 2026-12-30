// 상대법의 빌드 = 공략 한 벌 (038): 빌드 이름(선택) + 한 줄 요약 + 룬·주문·아이템·선마(+ 스킬 순서 상세, 065) + 레벨별 딜교법 + 특이사항.
// DB clean_wiki_build(= clean_build + clean_doc_content + 이름 + 스킬 순서)와 같은 규칙을 화면에서 먼저 알려 준다. DB가 한 번 더 막는다.
import { buildProblem, buildToForm, emptyBuild, sameBuild, toRow } from './buildContent';
import { REQUIRED_LEVELS, cleanDoc, docProblem, sameDoc } from './docContent';
import { seqPayload, seqProblem, toSeq } from './skillSequence';
import { compareTrust } from './trust';

/** 빌드 이름 최대 글자 수 (DB builds_name_len: 1~20자, 비우면 "빌드 N") */
export const BUILD_NAME_MAX = 20;

const docForm = (b) => {
  const notes = {};
  for (const [lv, t] of Object.entries(b?.level_notes ?? {})) notes[Number(lv)] = t ?? '';
  for (const lv of REQUIRED_LEVELS) notes[lv] ??= '';
  return { summary: b?.summary ?? '', level_notes: notes, lane_cautions: b?.lane_cautions ?? '' };
};

/** 빈 빌드 (새 상대법·새 빌드 시작값) */
export const emptyWikiBuild = () => ({ ...emptyBuild(), skill_sequence: '', name: '', ...docForm(null) });

/** 저장된 빌드 → 입력 값 ([빌드 수정], [지금 빌드 내용 가져오기]) */
export const wikiBuildToForm = (b) => ({ ...buildToForm(b), skill_sequence: toSeq(b?.skill_sequence), name: b?.name ?? '', ...docForm(b) });

/** 고쳐야 할 점 (없으면 null). 화면 순서대로: 이름 → 한 줄 요약 → 빌드 → 스킬 순서 → 딜교법·특이사항. champion = 플레이할 챔피언 id */
export function wikiBuildProblem(v, game, champion = null) {
  const name = String(v.name ?? '').trim();
  if ([...name].length > BUILD_NAME_MAX) return `빌드 이름은 ${BUILD_NAME_MAX}자 이하로 적어 주세요.`;
  const doc = docProblem(v);
  if (doc === '한 줄 요약을 적어 주세요.' || doc?.startsWith('한 줄 요약은')) return doc;
  return buildProblem(v, game) ?? seqProblem(v.skill_sequence, champion) ?? doc;
}

/**
 * DB에 보내는 모양 (create_matchup·create_build·edit_build의 p_build).
 * skill_sequence는 늘 보낸다 — 비었으면 null로 "지움"을 알린다 (옛 앱은 이 키를 안 보내서 DB가 원래 순서를 그대로 둔다)
 */
export function toWikiPayload(v, patch) {
  const name = String(v.name ?? '').trim();
  return { ...toRow(v), skill_sequence: seqPayload(v.skill_sequence), patch, name: name || null, ...cleanDoc(v) };
}

/** 이름·빌드·스킬 순서·글이 모두 같은가 ([빌드 수정]에서 바뀐 것이 없으면 막는다) */
export const sameWikiBuild = (a, b) =>
  String(a.name ?? '').trim() === String(b.name ?? '').trim() && sameBuild(a, b)
  && (a.skill_sequence || '') === (b.skill_sequence || '') && sameDoc(a, b);

/** 탭·제목에 보일 빌드 이름: 이름이 없으면 "빌드 N" (N = 상대법 안 번호) */
export const buildLabel = (b, index = 0) => b.name || `빌드 ${b.seq ?? index + 1}`;

/** 장인 빌드 (046): 처음 만든 분(작성자)이 지금 인증된 장인이면. 해제·탈퇴하면 author가 바뀌어 저절로 사라진다 */
export const isInfluencerBuild = (b) => !!b?.author?.influencer;

/**
 * /builds 「추천순」 (091, 085 전 DB 방식에서도 같은 기준): 장인 빌드 묶음이 먼저 → 각 묶음 안은 신뢰도순
 * (정렬 점수 높은 순 → 평가 없는 빌드는 뒤 → 최신 → id, lib/trust compareTrust). 서버 091 all_builds_page와 같은 기준.
 * /builds에서만 쓴다 — 상대법 빌드 탭·챔피언 대표 빌드·내 챔피언·장인 페이지는 compareTrust 그대로(장인 먼저 없음).
 */
export const compareAllBuilds = (a, b) => Number(isInfluencerBuild(b)) - Number(isInfluencerBuild(a)) || compareTrust(a, b);

/** 전체 빌드 목록 「최신순」 (6-97): 만든 때 최신 먼저, 같으면 id 큰 것 먼저. 장인 빌드를 따로 앞세우지 않는다 */
export function compareRecentBuilds(a, b) {
  return String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')) || b.id - a.id;
}

/** 글자로 쓰는 빌드 이름 (안내 문장·읽는 이름): 장인 빌드면 "장인 빌드 이름"(이름이 없으면 "장인 빌드") */
export const buildTitleText = (b, index = 0) =>
  (isInfluencerBuild(b) ? (b.name ? `장인 빌드 ${b.name}` : '장인 빌드') : buildLabel(b, index));
