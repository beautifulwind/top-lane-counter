// SPEC 6-173: /go 기기별 스토어 이동 링크 (6-174: App Store 주소에 pt) (public/go.html의 스크립트를 그대로 실행해 확인)
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const HTML = readFileSync('public/go.html', 'utf8');
const SCRIPT = HTML.match(/<script id="go-script">([\s\S]*?)<\/script>/)[1];
const BODY = HTML.match(/<body>([\s\S]*?)<script/)[1];

const IOS_BASE = 'https://apps.apple.com/app/id6835358085';
const PT = '129801766';
const IOS = `${IOS_BASE}?pt=${PT}&mt=8`; // campaign 없을 때 (6-174)
const iosCt = (ct) => `${IOS_BASE}?pt=${PT}&ct=${ct}&mt=8`;
const ANDROID = 'https://play.google.com/store/apps/details?id=com.topsinbyeongja.app';
const WEB = 'https://topsinbyeongja.com/';

const UA = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 340.0.0.22.109 (iPhone15,3; iOS 17_5; ko_KR; ko; scale=3.00; 1290x2796; 624218787)',
  ipadOS: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidInstagram: 'Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 Instagram 340.0.0.22.109 Android (34/14; 480dpi; 1080x2340; samsung; SM-S918N; dm3q; qcom; ko_KR; 624218803)',
  pc: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

/** 페이지 스크립트를 가짜 window로 실행 → 이동한 주소와 버튼 주소 */
function run(ua, search = '', touch = 0) {
  document.body.innerHTML = BODY;
  const replaced = [];
  const win = {
    navigator: ua === undefined ? {} : { userAgent: ua, maxTouchPoints: touch },
    location: { search, replace: (u) => replaced.push(u) },
    document,
  };
  new Function('window', SCRIPT)(win);
  expect(replaced).toHaveLength(1);
  const href = (id) => document.getElementById(id).getAttribute('href');
  return { to: replaced[0], ios: href('go-ios'), android: href('go-android'), web: href('go-web') };
}

describe('/go 기기별 이동 (SPEC 6-173)', () => {
  test.each([
    ['iPhone Safari', UA.iphoneSafari, 0, IOS],
    ['iPhone Instagram 인앱', UA.iphoneInstagram, 0, IOS],
    ['iPadOS(Mac처럼 보이는 UA + 터치)', UA.ipadOS, 5, IOS],
    ['Android Chrome', UA.androidChrome, 0, ANDROID],
    ['Android Instagram 인앱', UA.androidInstagram, 0, ANDROID],
    ['PC', UA.pc, 0, WEB],
    ['Mac 사파리(터치 없음)', UA.ipadOS, 0, WEB],
    ['UA 빈 문자열', '', 0, WEB],
    ['UA 없음', undefined, 0, WEB],
  ])('%s → 기본 주소', (_, ua, touch, dest) => {
    expect(run(ua, '', touch).to).toBe(dest);
  });

  test('utm 없으면 버튼도 기본 주소 그대로', () => {
    expect(run(UA.pc)).toEqual({ to: WEB, ios: IOS, android: ANDROID, web: WEB });
  });

  test('utm 전달: Play referrer(URL 인코딩)·Apple ct+mt=8·사이트 홈 utm', () => {
    const q = '?utm_source=ig&utm_medium=paid&utm_campaign=winter_launch-1.2&utm_content=reel_a';
    const utm = 'utm_source=ig&utm_medium=paid&utm_campaign=winter_launch-1.2&utm_content=reel_a';
    const r = run(UA.androidInstagram, q);
    expect(r.to).toBe(`${ANDROID}&referrer=utm_source%3Dig%26utm_medium%3Dpaid%26utm_campaign%3Dwinter_launch-1.2%26utm_content%3Dreel_a`);
    expect(r.android).toBe(r.to);
    expect(r.ios).toBe(iosCt('winter_launch-1.2'));
    expect(r.web).toBe(`${WEB}?${utm}`);
    expect(run(UA.iphoneSafari, q).to).toBe(iosCt('winter_launch-1.2'));
    expect(run(UA.pc, q).to).toBe(`${WEB}?${utm}`);
  });

  test('순서는 항상 source·medium·campaign·content, 일부만 있으면 있는 것만', () => {
    const r = run(UA.androidChrome, '?utm_campaign=c1&utm_source=ig');
    expect(r.to).toBe(`${ANDROID}&referrer=${encodeURIComponent('utm_source=ig&utm_campaign=c1')}`);
    expect(r.web).toBe(`${WEB}?utm_source=ig&utm_campaign=c1`);
    expect(r.ios).toBe(iosCt('c1'));
    // campaign이 없으면 Apple은 ct 없이 pt·mt만
    expect(run(UA.iphoneSafari, '?utm_source=ig&utm_medium=paid').to).toBe(IOS);
  });

  test('Apple ct는 최대 40자', () => {
    const long = 'a'.repeat(60);
    expect(run(UA.iphoneSafari, `?utm_campaign=${long}`).to).toBe(iosCt('a'.repeat(40)));
  });

  test('허용되지 않는 문자·100자 넘는 값·빈 값은 버린다', () => {
    const bad = [
      'utm_source=ig%26next%3Dhttps%3A%2F%2Fevil.example', // & = : /
      'utm_medium=%3Cscript%3E',
      'utm_campaign=광고',
      'utm_campaign=has%20space',
      'utm_campaign=a+b',
      `utm_content=${'x'.repeat(101)}`,
      'utm_source=',
      'utm_medium=%E0%A4%A', // 잘못된 인코딩
    ].join('&');
    expect(run(UA.pc, `?${bad}`)).toEqual({ to: WEB, ios: IOS, android: ANDROID, web: WEB });
    // 100자는 통과
    const ok100 = 'x'.repeat(100);
    expect(run(UA.pc, `?utm_content=${ok100}`).to).toBe(`${WEB}?utm_content=${ok100}`);
    // 같은 이름이 여러 번이면 처음 것만
    expect(run(UA.pc, '?utm_source=ig&utm_source=fb').to).toBe(`${WEB}?utm_source=ig`);
  });

  test('열린 리디렉션 없음: next·url·redirect 등 다른 매개변수는 무시, 목적지는 세 주소 중 하나', () => {
    const q = '?next=https://evil.example&url=//evil.example&redirect=javascript:alert(1)&to=https%3A%2F%2Fevil.example&utm_source=ig';
    for (const ua of Object.values(UA)) {
      for (const touch of [0, 5]) {
        const r = run(ua, q, touch);
        for (const u of [r.to, r.ios, r.android, r.web]) {
          expect(u).not.toMatch(/evil|javascript/);
          expect([IOS_BASE, ANDROID, WEB].some((base) => u === base || u.startsWith(base.includes('?') ? `${base}&` : `${base}?`))).toBe(true);
        }
      }
    }
  });

  test('App Store 주소에는 항상 pt=129801766 (SPEC 6-174)', () => {
    const r = run(UA.iphoneSafari, '?utm_source=ig&utm_medium=paid&utm_campaign=winter_launch');
    expect(r.to).toBe(`${IOS_BASE}?pt=129801766&ct=winter_launch&mt=8`);
    expect(r.ios).toBe(r.to);
    const u = new URL(r.to);
    expect(u.searchParams.get('pt')).toBe('129801766');
    expect(u.searchParams.get('ct')).toBe('winter_launch');
    expect(u.searchParams.get('mt')).toBe('8');
    // campaign 없음·값이 걸러짐 → pt·mt만
    expect(run(UA.iphoneSafari).to).toBe(`${IOS_BASE}?pt=129801766&mt=8`);
    expect(run(UA.iphoneSafari, '?utm_campaign=광고').to).toBe(`${IOS_BASE}?pt=129801766&mt=8`);
    // pt를 주소로 바꿔 넣을 수 없다
    expect(run(UA.iphoneSafari, '?pt=999&utm_campaign=c1').to).toBe(iosCt('c1'));
    // 스크립트 없이 보이는 버튼에도 pt
    document.body.innerHTML = BODY;
    expect(document.getElementById('go-ios').getAttribute('href')).toContain('pt=129801766');
    // Android·PC 주소에는 pt 없음
    for (const ua of [UA.androidChrome, UA.pc]) {
      const o = run(ua, '?utm_campaign=winter_launch');
      expect(o.to).not.toContain('pt=');
      expect(o.android).not.toContain('pt=');
      expect(o.web).not.toContain('pt=');
    }
  });

  test('페이지: noindex, 분석 코드 없음, 앱 이름·설명·안내·버튼 3개가 스크립트 없이도 보인다', () => {
    expect(HTML).toMatch(/<meta name="robots" content="noindex/);
    expect(HTML).not.toMatch(/gtag|googletagmanager|google-analytics|fbq|connect\.facebook/);
    expect(BODY).toContain('<h1>탑신병자</h1>');
    expect(BODY).toContain('참여형 위키입니다.');
    expect(BODY).toContain('스토어로 이동합니다. 이동하지 않으면 아래 버튼을 눌러 주세요.');
    document.body.innerHTML = BODY; // 스크립트 실행 전 = 자바스크립트가 꺼진 상태
    expect(document.getElementById('go-ios').textContent).toBe('App Store에서 열기');
    expect(document.getElementById('go-ios').getAttribute('href')).toBe(IOS);
    expect(document.getElementById('go-android').textContent).toBe('Google Play에서 열기');
    expect(document.getElementById('go-android').getAttribute('href')).toBe(ANDROID);
    expect(document.getElementById('go-web').textContent).toBe('사이트에서 보기');
    expect(document.getElementById('go-web').getAttribute('href')).toBe(WEB);
    // 외부 스크립트·다른 사이트 리소스를 불러오지 않는다
    expect(HTML).not.toMatch(/<script[^>]+src=/);
  });
});
