// 위키 콘텐츠 접근 계층. 화면 컴포넌트는 이 모듈만 호출한다.
// 2단계: Supabase에서 읽는다. 공개 여부(승인된 것만)는 RLS가 보장하고, 여기서도 한 번 더 거른다.
import { db } from './supabase';
import { compareTrust } from '../lib/trust';
import { withTrust } from './ratings';

async function run(query) {
  const { data, error } = await query;
  if (error) throw new Error(`위키 데이터를 불러오지 못했습니다. (${error.message})`);
  return data;
}

/** 090 신뢰도 칸을 넣어 묻고, 090 전 DB(칸 없음)면 빼고 한 번 더 — make(trustCols: '' | ', trust_score, trust_rank') */
async function runTrust(make) {
  const { data, error } = await withTrust((trust) => make(trust ? ', trust_score, trust_rank' : ''));
  if (error) throw new Error(`위키 데이터를 불러오지 못했습니다. (${error.message})`);
  return data;
}

// 1:1 관계(matchup_docs)는 객체로 오지만, 혹시 배열로 와도 처리
const one = (v) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const day = (ts) => (ts ? String(ts).slice(0, 10) : null);

// 맨 앞 빌드 (090, 신뢰도순): 공개된 빌드 중 정렬 점수(trust_rank) 높은 순 → 평가 없는 빌드는 뒤 → 최신 (lib/trust compareTrust).
// 장인 빌드를 먼저 고르던 규칙(038)은 없앴다. 090 전 DB면 점수가 없어 최신 빌드.
// 061: blocked = 내가 차단한 사람 id 모음 → 그 사람이 처음 만든 빌드는 맨 앞 빌드(요약)로 쓰지 않는다
export function topBuild(builds, blocked = null) {
  const open = (builds ?? [])
    .filter((b) => b.status === 'approved' && !(blocked && b.author_id != null && blocked.has(b.author_id)));
  return open.sort(compareTrust)[0] ?? null;
}

/** 공개 상대법 줄과 함께 읽는 빌드 칸 (맨 앞 빌드 고르기·요약) — 090 칸은 runTrust가 붙인다 */
export const COUNTER_BUILD_COLS = (trust) =>
  `builds(id, author_id, summary, status, created_at${trust}, author:profiles!builds_author_id_fkey(influencer))`;

/** 이 챔피언을 이기는 카운터 목록 (운영자가 정한 순서) */
export async function getCountersFor(targetId) {
  const rows = await runTrust((trust) =>
    db()
      .from('counters')
      .select(`id, target_champion, counter_champion, sort_order, matchup_docs(summary), ${COUNTER_BUILD_COLS(trust)}`)
      .eq('target_champion', targetId)
      .eq('status', 'approved')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true }),
  );
  // 한 줄 요약 = 맨 앞 빌드(신뢰도순, 090)의 요약 (038). 빌드에 요약이 없으면 예전 문서 요약
  // 061: 차단한 사람이 있으면 화면이 withTopBuild(c, blocked)로 다시 고른다 (builds·docSummary를 그대로 넘겨 둔다)
  return rows.map(({ matchup_docs, builds, ...c }) => withTopBuild({ ...c, builds, docSummary: one(matchup_docs)?.summary || '' }));
}

/** 카운터 한 줄의 요약·맨 앞 빌드 (blocked = 내가 차단한 사람 — 그 사람의 빌드는 건너뛴다) */
export function withTopBuild(c, blocked = null) {
  const top = topBuild(c.builds, blocked);
  // topBuildId: 챔피언 화면 링크가 ?build=로 이 빌드를 먼저 보여 준다 / topInfluencer: 맨 앞 빌드가 장인 빌드면 (챔피언 화면의 "장인 빌드" 칩)
  // 6-77: 그 빌드의 요약이 비어 있어도 칩을 붙인다 (상대법 화면 빌드 탭과 같은 조건 — 작성자가 지금 장인인가)
  return { ...c, summary: top?.summary || c.docSummary || '', topBuildId: top?.id ?? null, topInfluencer: !!one(top?.author)?.influencer };
}

export const COUNTER_PAGE_SIZE = 20;

/**
 * 챔피언 화면 상대법 한 쪽 (082 champion_counters_page, 6-127). counters = 상대 챔피언 id 목록(null = 전체, [] = 0개).
 * 돌려주는 값: { total, page, size, items: [{ id, counter_champion, rank, summary, top_build_id, top_influencer }] }
 * 실패하면(082 전 DB 포함) 던진다 → 화면이 getCountersFor로 되돌아간다. 숨김·차단 규칙은 DB 함수가 지킨다.
 */
export async function getCountersPage(targetId, { counters = null, page = 1 } = {}) {
  const data = await run(db().rpc('champion_counters_page', {
    p_champion: targetId, p_counters: counters, p_page: page, p_size: COUNTER_PAGE_SIZE,
  }));
  if (!data || !Array.isArray(data.items) || !Number.isFinite(Number(data.total))) throw new Error('상대법 목록 응답이 이상합니다.');
  return { ...data, total: Number(data.total) };
}

/**
 * 예전 방식: getCountersFor로 받은 줄을 화면 안에서 거르고 나눠 getCountersPage와 같은 모양으로.
 * known = 화면에 그릴 수 있는 챔피언(Data Dragon) → 순위는 그 안에서. matched = 검색에 맞은 id 목록 (null = 전체)
 */
export function pageCounters(rows, { known, blocked = null, matched = null, page = 1 }) {
  const all = rows.filter((c) => known[c.counter_champion]).map((c, i) => ({ c, rank: i + 1 }));
  const want = matched && new Set(matched);
  const hit = want ? all.filter((x) => want.has(x.c.counter_champion)) : all;
  const pages = Math.max(1, Math.ceil(hit.length / COUNTER_PAGE_SIZE));
  const at = Math.min(Math.max(1, page), pages);
  return {
    total: hit.length,
    page: at,
    size: COUNTER_PAGE_SIZE,
    items: hit.slice((at - 1) * COUNTER_PAGE_SIZE, at * COUNTER_PAGE_SIZE).map(({ c, rank }) => {
      const top = blocked?.size > 0 ? withTopBuild(c, blocked) : c;
      return {
        id: c.id, counter_champion: c.counter_champion, rank, summary: top.summary, top_build_id: top.topBuildId, top_influencer: top.topInfluencer,
      };
    }),
  };
}

/** 매치업 문서 (없으면 null) */
export async function getMatchup(targetId, counterId) {
  const row = await run(
    db()
      .from('counters')
      .select('id, target_champion, counter_champion, sort_order, matchup_docs(counter_id, summary, level_notes, lane_cautions, updated_at, revision_id)')
      .eq('target_champion', targetId)
      .eq('counter_champion', counterId)
      .eq('status', 'approved')
      .maybeSingle(),
  );
  if (!row) return null;
  const { matchup_docs, ...counter } = row;
  const doc = one(matchup_docs);
  return { counter, doc: doc && { ...doc, updated_at: day(doc.updated_at) } };
}

// 빌드는 src/api/builds.js
