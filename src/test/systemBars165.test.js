// SPEC 6-165: 시스템 막대(상태 표시줄·내비게이션 막대) 아이콘을 밝은색으로 고정 + Android 창 바탕을 앱 바탕색으로
import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(p, 'utf8');
const cfg = JSON.parse(read('capacitor.config.json'));
const bg = /--bg:\s*(#[0-9a-fA-F]{6})/.exec(read('src/styles/tokens.css'))[1].toLowerCase();

test('capacitor.config: SystemBars style = DARK (기기 라이트 모드에서도 어두운 앱 위에 밝은 아이콘)', () => {
  expect(cfg.plugins.SystemBars.style).toBe('DARK');
  // 6-144 설정은 그대로
  expect(cfg.plugins.SystemBars.insetsHandling).toBe('css');
  expect(cfg.plugins.SystemBars.initialViewportFitValueHint).toBe('cover');
});

test('"DARK"의 뜻: 어두운 배경용 = 밝은 아이콘 (설치된 Capacitor 코드로 확인 — 업그레이드로 뜻이 바뀌면 실패)', () => {
  // 타입 문서: Dark = "Light system bar content on a dark background"
  const types = read('node_modules/@capacitor/core/types/core-plugins.d.ts');
  expect(types).toMatch(/Light system bar content on a dark background\.[\s\S]*?Dark = "DARK"/);
  // Android: 상태 표시줄·내비게이션 막대 둘 다 setAppearanceLight…(false) = 밝은 아이콘
  const android = read('node_modules/@capacitor/android/capacitor/src/main/java/com/getcapacitor/plugin/SystemBars.java');
  expect(android).toMatch(/getConfig\(\)\.getString\("style", STYLE_DEFAULT\)/);
  expect(android).toContain('setAppearanceLightStatusBars(!style.equals(STYLE_DARK))');
  expect(android).toContain('setAppearanceLightNavigationBars(!style.equals(STYLE_DARK))');
  // iOS: 같은 설정을 읽어 DARK → .lightContent (흰 글자)
  const ios = read('node_modules/@capacitor/ios/Capacitor/Capacitor/Plugins/SystemBars.swift');
  expect(ios).toMatch(/getConfig\(\)\.getString\("style", "DEFAULT"\)/);
  expect(ios).toMatch(/case \.dark:\s*newStyle = \.lightContent/);
});

test('Android 창 바탕 = 앱 바탕색(tokens.css --bg) = WebView 바탕 = 스플래시 바탕', () => {
  const styles = read('android/app/src/main/res/values/styles.xml');
  const colors = read('android/app/src/main/res/values/colors.xml');
  const main = /<style name="AppTheme\.NoActionBar"[\s\S]*?<\/style>/.exec(styles)[0];
  expect(main).toContain('<item name="android:windowBackground">@color/app_background</item>');
  expect(/<color name="app_background">(#[0-9a-fA-F]{6})<\/color>/.exec(colors)[1].toLowerCase()).toBe(bg);
  expect(cfg.backgroundColor.toLowerCase()).toBe(bg);
  // 스플래시 테마는 따로 (바꾸지 않음)
  const launch = /<style name="AppTheme\.NoActionBarLaunch"[\s\S]*?<\/style>/.exec(styles)[0];
  expect(launch).not.toContain('windowBackground"');
  expect(/windowSplashScreenBackground">(#[0-9a-fA-F]{6})</.exec(launch)[1].toLowerCase()).toBe(bg);
  // XML 주석 안에 "--"가 있으면 리소스 빌드가 실패한다
  for (const xml of [styles, colors]) {
    for (const c of xml.match(/<!--([\s\S]*?)-->/g) ?? []) expect(c.slice(4, -3)).not.toContain('--');
  }
});
