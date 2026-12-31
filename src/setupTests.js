// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom';

import { afterEach, beforeEach, vi } from 'vitest';
import { resetFake } from './test/fakeSupabase';
import { resetTitleInfo } from './lib/titles';
import { invalidateSearchIndex } from './api/searchIndex';
import { resetAllBuildsForTest } from './api/allBuilds';
import { resetTrustForTest } from './api/ratings';
import { resetRequestsForTest } from './api/requests';
import { resetNotificationJoinForTest } from './api/notifications';
import { invalidatePopularBuilds } from './api/homePopular';
import { invalidateChampionCounts } from './api/championCounts';
import { resetRestrictionForTest } from './lib/restriction';
import { resetWarningsForTest } from './lib/warning';
import { clearProfilePhotoUrls } from './api/profilePhoto';
import { clearMemberPages } from './lib/memberPages';
import { OPERATOR_NAV_KEY, setOperatorNav } from './lib/operatorNav';
import { setChampionSnapshotForTest } from './api/ddragon';
import { clearScreenCache } from './lib/screenCache'; // 6-171: 화면 데이터 기억을 테스트마다 비운다

// 테스트는 진짜 Supabase 대신 가짜 데이터를 쓴다
vi.mock('./api/supabase', () => import('./test/fakeSupabase'));
// 6-168: 테스트는 가짜 Data Dragon(fakeDdragon)의 챔피언으로 검사하므로 앱 파일의 챔피언 요약본은 끈다 (= 요약본이 없는 빌드).
// 요약본이 있을 때의 동작은 championSnapshot168.test.jsx가 테스트용 요약본을 넣어 검사한다.
beforeEach(() => { setChampionSnapshotForTest(null); });
afterEach(() => { resetFake(); resetTitleInfo(); clearScreenCache(); invalidateSearchIndex(); resetAllBuildsForTest(); resetTrustForTest(); resetRequestsForTest(); resetNotificationJoinForTest(); invalidatePopularBuilds(); invalidateChampionCounts(); resetRestrictionForTest(); resetWarningsForTest(); clearProfilePhotoUrls(); clearMemberPages(); if (typeof window !== 'undefined') { setOperatorNav('admin'); window.localStorage.removeItem(OPERATOR_NAV_KEY); } });
