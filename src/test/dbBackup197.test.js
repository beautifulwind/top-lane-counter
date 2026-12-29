// @vitest-environment node
// 6-197 운영 DB 백업 스크립트: 비밀 값(SUPABASE_DB_URL)이 없거나 잘못되면 DB에 붙지 않고 안전하게 끝나는지,
// 비밀번호가 화면에 나오지 않는지, 백업 폴더가 커밋되지 않는지만 본다 (실제 덤프는 로컬 시험 DB로 손으로 확인 — SPEC 6-197)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';

const SCRIPT = join(process.cwd(), 'scripts/db-backup.sh');
const PW = 'Sekret-PW-9xQ!';
let dir;

function run(extra) {
  dir = mkdtempSync(join(tmpdir(), 'dbbk-'));
  const out = join(dir, 'backups');
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, DB_BACKUP_DIR: out, ...extra };
  const r = spawnSync('bash', [SCRIPT], { env, encoding: 'utf8', timeout: 20000 });
  return { ...r, text: `${r.stdout}${r.stderr}`, made: existsSync(out) };
}

afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = null; });

test('비밀 값이 없으면 사용법(Codespaces 비밀 값 안내 포함)만 보여 주고 코드 2로 끝난다 — 폴더도 만들지 않음', () => {
  for (const extra of [{}, { SUPABASE_DB_URL: '' }]) {
    const r = run(extra);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('SUPABASE_DB_URL 이 없습니다');
    expect(r.stderr).toContain('Codespaces');
    expect(r.made).toBe(false);
  }
});

test('형식이 틀리거나 다른 프로젝트·6543 포트면 멈추고, 비밀번호·접속 문자열을 출력하지 않는다', () => {
  const cases = [
    'not-a-url',
    `postgresql://postgres.otherproject:${PW}@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres`,
    `postgresql://postgres.hpwkidwtxojlsexglvjp:${PW}@aws-0-ap-northeast-2.pooler.supabase.com:6543/postgres`,
  ];
  for (const url of cases) {
    const r = run({ SUPABASE_DB_URL: url });
    expect(r.status).toBe(2);
    expect(r.text).not.toContain(PW);
    expect(r.text).not.toContain(url);
    expect(r.text).toContain('백업하지 않고 끝냅니다');
    expect(r.made).toBe(false);
  }
});

test('backups/ 폴더와 .sql.gz는 .gitignore로 막혀 있고, 스크립트에 비밀 값이 적혀 있지 않다', () => {
  const ignore = readFileSync(join(process.cwd(), '.gitignore'), 'utf8').split('\n');
  expect(ignore).toContain('/backups/');
  expect(ignore).toContain('*.sql.gz');
  const src = readFileSync(SCRIPT, 'utf8');
  expect(src).not.toMatch(/postgres(ql)?:\/\/[A-Za-z0-9._-]+:[A-Za-z0-9!#$%^&*()_+=~.-]+@/); // 예시는 [비밀번호]·한글 자리표시만
  expect(src).not.toMatch(/set -x/);
});
