// SPEC 6-141: 애드센스 소유권 확인용 메타 태그만 넣는다 — 광고 스크립트(adsbygoogle.js)는 넣지 않는다
import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8');
const META = '    <meta name="google-adsense-account" content="ca-pub-5980165987555852" />';

test('index.html에 애드센스 소유권 확인 메타 태그가 정확히 한 줄 있다(들여쓰기 4칸)', () => {
  expect(html.split('\n').filter((l) => l.includes('google-adsense-account'))).toEqual([META]);
});

test('광고 스크립트는 들어 있지 않다', () => {
  expect(html).not.toMatch(/adsbygoogle/i);
  expect(html).not.toMatch(/pagead2\.googlesyndication/i);
});
