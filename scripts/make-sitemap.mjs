// public/sitemap.xml 만들기: 홈 + 챔피언 화면(/champion/이름). 챔피언 목록은 Data Dragon에서 받는다.
// 새 챔피언이 나오면 `npm run sitemap` 한 번 돌리고 커밋한다. (회원·상대법·빌드 상세 주소는 넣지 않는다)
import { writeFileSync } from 'node:fs';
import { SITE_ORIGIN } from '../src/lib/seo.js';

const BASE = 'https://ddragon.leagueoflegends.com';
const json = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); };

const [version] = await json(`${BASE}/api/versions.json`);
const { data } = await json(`${BASE}/cdn/${version}/data/ko_KR/champion.json`);
const ids = Object.keys(data).sort();
const urls = [`${SITE_ORIGIN}/`, ...ids.map((id) => `${SITE_ORIGIN}/champion/${id}`)];
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`;
writeFileSync(new URL('../public/sitemap.xml', import.meta.url), xml);
console.log(`sitemap.xml: ${urls.length}개 (Data Dragon ${version})`);
