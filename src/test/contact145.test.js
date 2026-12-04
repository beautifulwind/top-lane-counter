import { describe, expect, test } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CONTACT_EMAIL } from '../lib/contact';
import { LEGAL } from '../lib/legal';

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  if (statSync(p).isDirectory()) return f === 'test' ? [] : walk(p);
  return /\.(jsx?|html|css)$/.test(f) ? [p] : [];
});
const files = [...walk('src'), 'index.html'];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/g;

describe('연락처 이메일 통일 (6-145)', () => {
  test('상수는 contact@topsinbyeongja.com', () => {
    expect(CONTACT_EMAIL).toBe('contact@topsinbyeongja.com');
  });

  test('이용자 화면 코드(소스)에는 이메일 주소가 legal.js·contact.js 밖에 없다', () => {
    const found = [];
    for (const f of files) {
      const hits = readFileSync(f, 'utf8').match(EMAIL) ?? [];
      if (hits.length) found.push([f.replace(/\\/g, '/'), hits]);
    }
    const outside = found.filter(([f]) => !/src\/lib\/(legal|contact)\.js$/.test(f));
    expect(outside).toEqual([]);
  });

  test('옛 개인 주소는 방침·약관 값(legal.js)에만 남아 있다 — 광고 개정 때 따로 바꾼다', () => {
    const old = LEGAL.contactEmail;
    expect(old).not.toBe(CONTACT_EMAIL);
    for (const f of files) {
      if (/src\/lib\/legal\.js$/.test(f.replace(/\\/g, '/'))) continue;
      expect(readFileSync(f, 'utf8')).not.toContain(old);
    }
  });

  test('mailto 링크는 LegalFill(방침·약관)에서만 만든다', () => {
    const users = files.filter((f) => readFileSync(f, 'utf8').includes('mailto:')).map((f) => f.replace(/\\/g, '/'));
    expect(users).toEqual(['src/components/LegalFill.jsx']);
  });
});
