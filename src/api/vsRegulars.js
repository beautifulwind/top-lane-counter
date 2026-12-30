// 「내 챔피언 vs 상대」 공개 상대법 확인 (SPEC 6-177). 비로그인도 읽을 수 있다 (RLS가 공개 줄만). DB 변경 없음.
import { db } from './supabase';
import { withTrust } from './ratings';
import { COUNTER_BUILD_COLS } from './content';

/** 내 챔피언(mine)으로 targets를 상대하는 공개 상대법 줄들 (없는 상대는 빠진다) */
export async function getVsMatchups(mine, targets) {
  // 090: 맨 앞 빌드는 신뢰도순(withTopBuild) — 점수 칸이 없는 DB면 빼고 다시 묻는다
  const { data, error } = await withTrust((trust) => db()
    .from('counters')
    .select(`id, target_champion, counter_champion, matchup_docs(summary), ${COUNTER_BUILD_COLS(trust ? ', trust_score, trust_rank' : '')}`)
    .eq('counter_champion', mine)
    .eq('status', 'approved')
    .in('target_champion', targets));
  if (error) throw new Error(`상대법을 확인하지 못했습니다. (${error.message})`);
  return (data ?? []).map(({ matchup_docs, ...c }) => ({
    ...c, docSummary: (Array.isArray(matchup_docs) ? matchup_docs[0] : matchup_docs)?.summary || '',
  }));
}
