// SPEC 6-144: Android 15 edge-to-edge — 설정이 유지되고, 가장자리에 붙는 고정 요소가 안전 영역(env(safe-area-inset-*))을 쓴다
import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(p, 'utf8');
const css = read('src/index.css');
const rule = (selector) => {
  const m = css.match(new RegExp(`(^|\\n)${selector.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`));
  return m ? m[2] : null;
};

test('Android: targetSdk·compileSdk 35 이상 (Android 15 edge-to-edge 대상)', () => {
  const v = read('android/variables.gradle');
  expect(Number(v.match(/targetSdkVersion = (\d+)/)[1])).toBeGreaterThanOrEqual(35);
  expect(Number(v.match(/compileSdkVersion = (\d+)/)[1])).toBeGreaterThanOrEqual(35);
});

test('Capacitor SystemBars가 인셋을 css로 처리하고, 화면은 viewport-fit=cover', () => {
  const cfg = JSON.parse(read('capacitor.config.json'));
  expect(cfg.plugins.SystemBars.insetsHandling).toBe('css');
  expect(cfg.plugins.SystemBars.initialViewportFitValueHint).toBe('cover');
  expect(read('index.html')).toContain('viewport-fit=cover');
});

test('상단 바: sticky 맨 위에 붙고 위 안전 영역만큼 키가 늘어난다', () => {
  const top = rule('.topbar');
  expect(top).toMatch(/position: sticky; top: 0/);
  expect(top).toMatch(/padding-top: env\(safe-area-inset-top\)/);
  expect(top).toMatch(/height: calc\(56px \+ env\(safe-area-inset-top\)\)/);
});

test('아래·옆에 붙는 fixed 요소(제한 알림 토스트·새 버전 안내)는 아래·좌우 안전 영역을 쓴다', () => {
  for (const sel of ['.restriction-toast', '.update-banner']) {
    const r = rule(sel);
    expect(r, sel).toMatch(/bottom: calc\([^;]*env\(safe-area-inset-bottom/);
    expect(r, sel).toMatch(/left: calc\([^;]*env\(safe-area-inset-left/);
    expect(r, sel).toMatch(/right: calc\([^;]*env\(safe-area-inset-right/);
  }
});

test('메뉴 패널·검색 패널·모달은 안전 영역을 쓴다', () => {
  expect(rule('.menu-panel')).toMatch(/env\(safe-area-inset-top\)[^;]*env\(safe-area-inset-right\)[^;]*env\(safe-area-inset-bottom\)/);
  expect(rule('.top-search-panel')).toMatch(/top: calc\(56px \+ env\(safe-area-inset-top\)\)/);
  expect(css).toMatch(/\.media-viewer \{[^}]*env\(safe-area-inset-top\)/);
});
