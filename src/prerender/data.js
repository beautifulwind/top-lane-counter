// 원본 HTML에 넣을 데이터 (SPEC 6-181). 공개 읽기용 키만 쓴다 — 비로그인 방문자가 보는 것과 같은 줄만 온다(RLS).
// 조회 결과만 엣지에 10분 저장한다. 완성된 HTML은 저장하지 않는다 — 배포 뒤 없어진 파일을 가리켜 화면이 깨질 수 있다.
import SNAPSHOT from '../data/championSnapshot.json';
import { POPULAR_MATCHUP_FETCH, pickPopularMatchups } from '../lib/popularMatchups.js';

export const TTL_SECONDS = 600;
export const TIMEOUT_MS = 1500;
export const PAUSE_MS = 30 * 1000; // 조회가 실패하면 이 동안은 기다리지 않고 바로 본문 없이 보낸다 (장애 때 모든 방문이 느려지지 않게)
export const LIST_SIZE = 20; // 챔피언 화면 한 쪽 (api/content.js COUNTER_PAGE_SIZE와 같다)

const DDRAGON = 'https://ddragon.leagueoflegends.com';
const KNOWN = new Map(SNAPSHOT.champions.map(([id, name, title]) => [id, { id, name, title }]));
export const iconUrl = (id) => `${DDRAGON}/cdn/${SNAPSHOT.version}/img/champion/${id}.png`;

const pausedUntil = { db: 0, ddragon: 0 };
export const resetPause = () => { pausedUntil.db = 0; pausedUntil.ddragon = 0; };

export function dataSource({ env, origin, waitUntil, fetch: get = fetch, caches: store = globalThis.caches }) {
  // soft: 400(잘못된 요청 — 090 전 DB에 없는 칸 등)은 쉬지 않고 badRequest 오류로 던진다 → 부른 쪽이 예전 칸으로 다시 묻는다
  async function json(source, url, init, soft = false) {
    if (Date.now() < pausedUntil[source]) throw new Error(`${source} 잠시 쉬는 중`);
    let res;
    try {
      res = await get(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      pausedUntil[source] = Date.now() + PAUSE_MS;
      throw e;
    }
    if (soft && res.status === 400) throw Object.assign(new Error(`${source} 응답 400`), { badRequest: true });
    try {
      if (!res.ok) throw new Error(`${source} 응답 ${res.status}`);
      return await res.json();
    } catch (e) {
      pausedUntil[source] = Date.now() + PAUSE_MS;
      throw e;
    }
  }

  /** 저장된 값이 있으면 그것, 없으면 받아서 저장 (저장소가 안 되면 그냥 받는다). 실패한 결과는 저장하지 않는다 */
  async function cached(key, load) {
    const url = `${origin}/__prerender/v1/${key}`;
    const cache = await store?.open('prerender').catch(() => null);
    const hit = await cache?.match(url).catch(() => null);
    if (hit) return (await hit.json()).value;
    const value = await load();
    if (cache) {
      waitUntil(cache.put(url, new Response(JSON.stringify({ value }), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${TTL_SECONDS}` },
      })).catch(() => {}));
    }
    return value;
  }

  const db = (path, body, soft = false) => {
    const base = env.VITE_SUPABASE_URL;
    const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!base || !key) throw new Error('Supabase 환경 변수가 없습니다');
    return json('db', `${base}/rest/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }, soft);
  };

  // 090 신뢰도 칸: 먼저 넣어 묻고, 090 전 DB(400 — 없는 칸)면 이번 실행 동안은 빼고 묻는다
  let trustOk = true;
  const withTrust = async (make) => {
    if (trustOk) {
      try {
        return await db(make(true), undefined, true);
      } catch (e) {
        if (!e.badRequest) throw e;
        trustOk = false;
      }
    }
    return db(make(false));
  };

  const latest = () => cached('champions', async () => {
    const [version] = await json('ddragon', `${DDRAGON}/api/versions.json`);
    const { data } = await json('ddragon', `${DDRAGON}/cdn/${version}/data/ko_KR/champion.json`);
    return Object.values(data).map((c) => [c.id, c.name, c.title]);
  });

  return {
    /**
     * 챔피언들 Map(id → { id, name, title }). 요약본에 없는 id(새 챔피언일 수 있음)만 Data Dragon에서 확인한다.
     * 그래도 없으면 빠진다 = 없는 챔피언. 확인하지 못하면 던진다 → 없다고 단정하지 않는다.
     */
    async champions(ids) {
      const out = new Map(ids.filter((id) => KNOWN.has(id)).map((id) => [id, KNOWN.get(id)]));
      const unknown = ids.filter((id) => !KNOWN.has(id) && /^[A-Za-z0-9]{1,30}$/.test(id));
      if (unknown.length > 0) {
        const fresh = new Map((await latest()).map(([id, name, title]) => [id, { id, name, title }]));
        for (const id of unknown) if (fresh.has(id)) out.set(id, fresh.get(id));
      }
      return out;
    },
    /** 챔피언별 공개 상대법 수 [[id, 수]] */
    counts: () => cached('counts', async () => {
      const counts = new Map();
      for (const { target_champion: id } of await db('counters?select=target_champion&status=eq.approved&limit=1000')) counts.set(id, (counts.get(id) ?? 0) + 1);
      return [...counts];
    }),
    /** 홈 「많이 찾는 상대법」 [{ target, mine }] — 화면(api/homePopular.js getPopularMatchups)과 같은 조회·순서 (6-186, 090 신뢰도순) */
    popularMatchups: () => cached('popular-matchups', async () => {
      const rows = await withTrust((trust) => 'builds?select=id,counter:counters!builds_counter_id_fkey!inner(target_champion,counter_champion,status)'
        + `&status=eq.approved&counter.status=eq.approved&order=${trust ? 'trust_rank.desc.nullslast,' : ''}created_at.desc,id.desc&limit=${POPULAR_MATCHUP_FETCH}`);
      if (!Array.isArray(rows)) throw new Error('많이 찾는 상대법 응답이 이상합니다');
      return pickPopularMatchups(rows.map((b) => b.counter).filter((c) => c?.status === 'approved'));
    }),
    /** 챔피언 화면 첫 쪽 — 화면과 같은 함수(082) */
    counters: (id) => cached(`champion/${id}`, async () => {
      const data = await db('rpc/champion_counters_page', { p_champion: id, p_counters: null, p_page: 1, p_size: LIST_SIZE });
      if (!Array.isArray(data?.items) || !Number.isFinite(Number(data.total))) throw new Error('상대법 목록 응답이 이상합니다');
      return { total: Number(data.total), items: data.items };
    }),
    /** 공개 상대법 한 건과 공개 빌드들. 등록되지 않았으면 null */
    matchup: (target, mine) => cached(`matchup/${target}/${mine}`, async () => {
      // 090: 빌드 순서는 신뢰도순(html.js pickBuild) — 추천 수는 읽지 않는다
      const rows = await withTrust((trust) => 'counters?select=id,matchup_docs(summary,level_notes,lane_cautions),'
        + `builds(id,name,seq,summary,level_notes,lane_cautions,created_at${trust ? ',trust_score,trust_rank' : ''},author:profiles!builds_author_id_fkey(influencer))`
        + `&target_champion=eq.${target}&counter_champion=eq.${mine}&status=eq.approved&builds.status=eq.approved&limit=1`);
      if (!Array.isArray(rows)) throw new Error('상대법 응답이 이상합니다');
      return rows[0] ?? null;
    }),
  };
}
