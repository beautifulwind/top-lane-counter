// public/sitemap.xml 갱신 (`npm run sitemap`). 배포 때는 빌드가 dist/sitemap.xml을 새로 만들고(vite.config.js liveSitemap),
// 이 파일은 빌드가 상대법을 못 받았을 때 대신 나간다. 가끔 돌려 커밋하면 된다.
import { writeFileSync } from 'node:fs';
import { loadEnv } from 'vite';
import { makeSitemap } from './sitemap.mjs';

const env = loadEnv('production', process.cwd(), 'VITE_');
const { xml, champions, matchups, thin } = await makeSitemap({ url: env.VITE_SUPABASE_URL, key: env.VITE_SUPABASE_PUBLISHABLE_KEY });
writeFileSync(new URL('../public/sitemap.xml', import.meta.url), xml);
console.log(`sitemap.xml: 홈 1 + 챔피언 ${champions}(기준 미달로 뺀 ${thin}) + 상대법 ${matchups} = ${1 + champions + matchups}개`);
