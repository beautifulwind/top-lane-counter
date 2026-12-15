// SPEC 6-180: 하루 한 번 자동 배포 — 코드가 그대로면 서비스 워커 번호도 그대로, 훅 주소는 시크릿에만
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { contentBuildId, swBuildId } from '../../vite.config.js';

function build(files) {
  const root = mkdtempSync(join(tmpdir(), 'build-'));
  mkdirSync(join(root, 'assets'));
  const all = { 'sw.js': "const BUILD_ID = '__BUILD_ID__';", 'index.html': '<p>', 'assets/a.js': '1', 'sitemap.xml': 'x', ...files };
  for (const [f, text] of Object.entries(all)) writeFileSync(join(root, f), text);
  return root;
}
const id = (files) => contentBuildId(build(files));

test('빌드 번호: 같은 내용·사이트맵만 다르면 그대로, 화면 파일이나 sw.js가 바뀌면 달라진다', () => {
  expect(id({})).toBe(id({}));
  expect(id({ 'sitemap.xml': '새 상대법' })).toBe(id({}));
  expect(id({ 'assets/a.js': '2' })).not.toBe(id({}));
  expect(id({ 'index.html': '<b>' })).not.toBe(id({}));
  expect(id({ 'sw.js': "/* 고침 */ '__BUILD_ID__'" })).not.toBe(id({}));
});

test('sw.js의 __BUILD_ID__ 자리에 그 번호가 들어간다', () => {
  const root = build({});
  const want = contentBuildId(root);
  const plugin = swBuildId();
  plugin.configResolved({ root, build: { outDir: '.' } });
  plugin.closeBundle();
  expect(readFileSync(join(root, 'sw.js'), 'utf8')).toBe(`const BUILD_ID = '${want}';`);
});

test('자동 배포: 한국 시간 새벽 하루 한 번 + 수동 실행, 훅 주소는 시크릿으로만', () => {
  const yml = readFileSync('.github/workflows/daily-deploy.yml', 'utf8');
  expect(yml).toContain("cron: '17 19 * * *'");
  expect(yml).toContain('workflow_dispatch:');
  expect(yml).toContain('secrets.CLOUDFLARE_DEPLOY_HOOK_URL');
  expect(yml).not.toMatch(/https?:/);
});
