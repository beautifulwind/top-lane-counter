// 챔피언 요약본 만들기 (SPEC 6-168): npm run champions
// Riot Data Dragon의 최신 버전과 한국어 champion.json을 받아 화면에 필요한 칸만 src/data/championSnapshot.json에 쓴다.
// 첫 방문 화면은 이 요약본으로 바로 그리고, Data Dragon 확인은 뒤에서 한다(src/api/ddragon.js).
// 새 챔피언이 나오면 이 명령 한 줄로 다시 만들고 커밋한다 (안 해도 화면은 Data Dragon 확인 뒤 새 챔피언을 더한다).
//
// 모양: { version, champions: [[id, 이름, 칭호, 태그 목록, 그림 파일 이름(id.png와 다를 때만)], ...] } — 이름(가나다) 순
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = 'https://ddragon.leagueoflegends.com';
const OUT = join(import.meta.dirname, '..', 'src', 'data', 'championSnapshot.json');

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

const version = (await getJson(`${BASE}/api/versions.json`))[0];
if (!/^\d+(\.\d+)+$/.test(version ?? '')) throw new Error(`버전 목록이 이상합니다: ${version}`);
const { data } = await getJson(`${BASE}/cdn/${version}/data/ko_KR/champion.json`);
const list = Object.values(data ?? {});
if (list.length === 0) throw new Error('champion.json에 챔피언이 없습니다.');

const champions = list
  .map((c) => {
    if (typeof c.id !== 'string' || typeof c.name !== 'string' || typeof c.image?.full !== 'string') throw new Error(`챔피언 모양이 이상합니다: ${c.id}`);
    const row = [c.id, c.name, c.title ?? '', c.tags ?? []];
    if (c.image.full !== `${c.id}.png`) row.push(c.image.full);
    return row;
  })
  .sort((a, b) => a[1].localeCompare(b[1], 'ko'));

// 한 줄에 챔피언 하나 — 다음에 다시 만들 때 바뀐 줄만 diff에 보인다
const body = champions.map((r) => `    ${JSON.stringify(r)}`).join(',\n');
writeFileSync(OUT, `{\n  "version": ${JSON.stringify(version)},\n  "champions": [\n${body}\n  ]\n}\n`);
console.log(`챔피언 요약본: Data Dragon ${version}, ${champions.length}명 → ${OUT}`);
