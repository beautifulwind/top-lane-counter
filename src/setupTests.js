// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom';

import { afterEach, vi } from 'vitest';
import { resetFake } from './test/fakeSupabase';
import { resetTitleInfo } from './lib/titles';
import { invalidateSearchIndex } from './api/searchIndex';
import { resetAllBuildsForTest } from './api/allBuilds';
import { invalidatePopularBuilds } from './api/homePopular';
import { invalidateChampionCounts } from './api/championCounts';
import { resetPulse } from './components/BuildCountBadge';
import { resetRestrictionForTest } from './lib/restriction';
import { resetWarningsForTest } from './lib/warning';
import { clearProfilePhotoUrls } from './api/profilePhoto';
import { clearMemberPages } from './lib/memberPages';
import { OPERATOR_NAV_KEY, setOperatorNav } from './lib/operatorNav';

// 테스트는 진짜 Supabase 대신 가짜 데이터를 쓴다
vi.mock('./api/supabase', () => import('./test/fakeSupabase'));
afterEach(() => { resetFake(); resetTitleInfo(); invalidateSearchIndex(); resetAllBuildsForTest(); invalidatePopularBuilds(); invalidateChampionCounts(); resetPulse(); resetRestrictionForTest(); resetWarningsForTest(); clearProfilePhotoUrls(); clearMemberPages(); if (typeof window !== 'undefined') { setOperatorNav('admin'); window.localStorage.removeItem(OPERATOR_NAV_KEY); } });
