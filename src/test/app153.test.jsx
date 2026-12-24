// SPEC 6-190: 앱 1.5.3 — 홈 FAQ는 앱(isNativeApp)에서만 숨긴다. 웹 화면의 FAQ와 원본 HTML의 FAQ·FAQPage JSON-LD는 그대로.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import * as nativeLib from '../lib/native';
import { homePage } from '../prerender/html';
import { HOME_FAQ, HOME_FAQ_TITLE, HOME_HUB_TITLE } from '../lib/seoText';
import { fakeFetch } from './fakeDdragon';

beforeEach(() => {
  window.matchMedia = undefined;
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  localStorage.clear(); sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const start = () => render(<MemoryRouter initialEntries={['/']}><AppRoutes /></MemoryRouter>);
const faqItems = (root) => [...root.querySelectorAll('.faq-item')].map((e) => [e.querySelector('dt').textContent, e.querySelector('dd').textContent]);

test('웹: 홈 맨 아래 FAQ 4개가 지금과 같이 보인다', async () => {
  const { container } = start();
  const faq = await screen.findByRole('region', { name: HOME_FAQ_TITLE });
  expect(faqItems(faq)).toEqual(HOME_FAQ);
  expect([...container.querySelectorAll('main section')].at(-1)).toBe(faq);
});

test('앱: FAQ만 없고, 허브와 「많이 찾는 상대법」은 그대로 보인다', async () => {
  vi.spyOn(nativeLib, 'isNativeApp').mockReturnValue(true);
  const { container } = start();
  await screen.findByRole('heading', { name: HOME_HUB_TITLE });
  const popular = await screen.findByRole('region', { name: '많이 찾는 상대법' });
  await waitFor(() => expect(popular.querySelectorAll('a.hub-link').length).toBeGreaterThan(0));
  expect(screen.queryByRole('region', { name: HOME_FAQ_TITLE })).toBeNull();
  expect(container.querySelector('.home-faq, .faq-list')).toBeNull();
});

test('원본 HTML(웹 검색용): FAQ 본문과 FAQPage JSON-LD 그대로', () => {
  const champs = new Map([['Darius', { id: 'Darius', name: '다리우스' }], ['Quinn', { id: 'Quinn', name: '퀸' }]]);
  const page = homePage([['Darius', 1]], champs, [{ target: 'Darius', mine: 'Quinn' }]);
  const main = new DOMParser().parseFromString(`<main>${page.body}</main>`, 'text/html').querySelector('main');
  expect(faqItems(main)).toEqual(HOME_FAQ);
  const faqLd = page.jsonLd['@graph'].find((g) => g['@type'] === 'FAQPage');
  expect(faqLd.mainEntity.map((q) => [q.name, q.acceptedAnswer.text])).toEqual(HOME_FAQ);
});

test('FAQ 숨김은 Home 화면 한 곳만 (원본 HTML 만들기는 앱 여부를 보지 않는다)', () => {
  expect(readFileSync('src/pages/Home.jsx', 'utf8')).toContain('faq: isNativeApp() ? null : <HomeFaq key="faq" />');
  for (const f of ['src/prerender/html.js', 'src/prerender/handler.js', 'src/components/HomeFaq.jsx']) {
    expect(readFileSync(f, 'utf8')).not.toMatch(/isNativeApp/);
  }
});
