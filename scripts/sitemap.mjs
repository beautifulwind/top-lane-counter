// sitemap.xml 내용 (SPEC 6-179): 홈 + 공개 상대법이 MIN_COUNTERS_FOR_INDEX개 이상인 챔피언 화면(6-209) + 공개 상대법 화면. 주소는 canonical과 같다(?build= 없음).
// 빌드할 때(vite.config.js의 liveSitemap)와 `npm run sitemap`(public/sitemap.xml 갱신)이 같이 쓴다.
// 비로그인도 읽는 공개 줄만 읽는다(anon 키 + RLS). 쓰기는 하지 않는다.
import { MIN_COUNTERS_FOR_INDEX, canonicalUrl } from '../src/lib/seoText.js';
import { GUIDE_PATHS } from '../src/data/guides.js';

export const PAGE = 1000; // Supabase 한 번 응답 상한
const ID = /^[A-Za-z0-9]+$/; // 챔피언 id (Data Dragon)

/** 공개 상대법 [{ target_champion, counter_champion }]. 실패하거나 하나도 없으면 던진다(빈 사이트맵을 내보내지 않게) */
export async function fetchMatchups({ url, key, fetch: get = fetch, timeout = 10000 }) {
  if (!url || !key) throw new Error('VITE_SUPABASE_URL·VITE_SUPABASE_PUBLISHABLE_KEY가 없습니다');
  const all = [];
  for (let offset = 0; ; offset += PAGE) {
    const res = await get(
      `${url}/rest/v1/counters?select=target_champion,counter_champion&status=eq.approved&order=id.asc&limit=${PAGE}&offset=${offset}`,
      { headers: { apikey: key }, signal: AbortSignal.timeout(timeout) },
    );
    if (!res.ok) throw new Error(`상대법 목록 응답 ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error('상대법 목록 응답이 이상합니다');
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  if (all.length === 0) throw new Error('공개 상대법이 0개입니다');
  return all;
}

/** 6-207 사이트가 직접 쓴 정보 페이지 (홈 다음에 넣는다) */
export const INFO_PATHS = ['/about', '/guide', '/contact'];
/** 6-208 가이드 글 (/guide/slug, 정보 페이지 다음에 넣는다) */
export { GUIDE_PATHS };

export function buildSitemap(rows) {
  const pairs = rows.filter((r) => ID.test(r.target_champion) && ID.test(r.counter_champion));
  // 6-209: 챔피언 화면은 공개 상대법이 MIN_COUNTERS_FOR_INDEX개 이상일 때만 (미달이면 화면이 noindex — src/prerender/html.js와 같은 상수). 상대법 화면은 그대로 모두 넣는다
  const count = new Map();
  for (const r of pairs) count.set(r.target_champion, (count.get(r.target_champion) ?? 0) + 1);
  const all = [...count.keys()].sort();
  const champions = all.filter((id) => count.get(id) >= MIN_COUNTERS_FOR_INDEX).map((id) => `/champion/${id}`);
  const matchups = [...new Set(pairs.map((r) => `/champion/${r.target_champion}/counter/${r.counter_champion}`))].sort();
  const lines = ['/', ...INFO_PATHS, ...GUIDE_PATHS, ...champions, ...matchups].map((p) => `  <url><loc>${canonicalUrl(p)}</loc></url>`);
  return {
    xml: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lines.join('\n')}\n</urlset>\n`,
    champions: champions.length,
    thin: all.length - champions.length, // 기준 미달로 뺀 챔피언 수
    matchups: matchups.length,
  };
}

export const makeSitemap = async (opts) => buildSitemap(await fetchMatchups(opts));
