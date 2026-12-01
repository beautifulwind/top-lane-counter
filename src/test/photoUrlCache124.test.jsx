// 6-124 프로필 사진 서명 주소: 같은 때 것은 한 번에, 만료 10분 전까지 다시 쓰기, 바꿈·삭제·로그아웃이면 버리기, lazy
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProfilePhoto from '../components/ProfilePhoto';
import {
  SIGN_REFRESH_MARGIN_MS, clearProfilePhotoUrls, deleteMyProfilePhoto, forgetProfilePhotoUrl,
  peekProfilePhotoUrl, profilePhotoUrl, removeProfilePhoto,
} from '../api/profilePhoto';
import { AuthProvider } from '../lib/auth';
import { signOut } from '../api/auth';
import { db } from '../api/supabase';
import { TABLES, fakeLogin } from './fakeSupabase';

const HOUR = 60 * 60 * 1000;
let calls; // 서명 요청마다 [경로…]
let fail;
let serial;
beforeEach(() => {
  calls = [];
  fail = false;
  serial = 0;
  const real = db().storage.from;
  vi.spyOn(db().storage, 'from').mockImplementation((bucket) => ({
    ...real(bucket),
    createSignedUrls: async (paths) => {
      calls.push([...paths]);
      serial += 1;
      if (fail) return { data: null, error: { message: 'boom' } };
      return { data: paths.map((path) => ({ path, signedUrl: `https://fake.storage/${path}?t=${serial}`, error: null })), error: null };
    },
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('서명 주소', () => {
  test('같은 때 부른 것은 한 번에 서명하고, 같은 경로는 한 번만 묻는다', async () => {
    const got = await Promise.all(['a/1', 'b/1', 'a/1'].map(profilePhotoUrl));
    expect(calls).toEqual([['a/1', 'b/1']]);
    expect(got[0]).toBe(got[2]);
    expect(await profilePhotoUrl('a/1')).toBe(got[0]);
    expect(peekProfilePhotoUrl('a/1')).toBe(got[0]);
    expect(calls).toHaveLength(1);
  });

  test('만료 10분 전까지는 다시 쓰고, 그 뒤에는 새로 서명한다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const first = await profilePhotoUrl('a/1');
    vi.setSystemTime(Date.now() + HOUR - SIGN_REFRESH_MARGIN_MS - 1000);
    expect(await profilePhotoUrl('a/1')).toBe(first);
    vi.setSystemTime(Date.now() + 2000);
    expect(peekProfilePhotoUrl('a/1')).toBeNull();
    expect(await profilePhotoUrl('a/1')).not.toBe(first);
    expect(calls).toHaveLength(2);
  });

  test('실패는 기억하지 않는다', async () => {
    fail = true;
    expect(await profilePhotoUrl('a/1')).toBeNull();
    fail = false;
    expect(await profilePhotoUrl('a/1')).toContain('a/1');
    expect(calls).toHaveLength(2);
  });

  test('받는 중에 버린 경로는 담아 두지 않는다', async () => {
    const waiting = profilePhotoUrl('a/1');
    forgetProfilePhotoUrl('a/1');
    await waiting;
    expect(peekProfilePhotoUrl('a/1')).toBeNull();
  });

  test('내 사진 삭제는 그 경로를, 운영자 삭제는 그 사람 것을, 비우기는 전부 버린다', async () => {
    await Promise.all(['u1/old', 'u2/a', 'u3/a'].map(profilePhotoUrl));
    fakeLogin('u1', { nickname: '장인', influencer: 'creator', photo_path: 'u1/old' });
    await deleteMyProfilePhoto('u1/old');
    expect(peekProfilePhotoUrl('u1/old')).toBeNull();
    expect(peekProfilePhotoUrl('u2/a')).not.toBeNull();
    fakeLogin('u-op', { nickname: '영자', role: 'admin' });
    TABLES.profiles.push({ id: 'u2', nickname: '다른장인', role: 'user', influencer: 'creator', photo_path: 'u2/a' });
    await removeProfilePhoto('u2', '사유');
    expect(peekProfilePhotoUrl('u2/a')).toBeNull();
    expect(peekProfilePhotoUrl('u3/a')).not.toBeNull();
    clearProfilePhotoUrls();
    expect(peekProfilePhotoUrl('u3/a')).toBeNull();
  });

  test('로그아웃하면 받아 둔 주소를 버린다', async () => {
    fakeLogin('u-old');
    render(<AuthProvider><ProfilePhoto path="x/1" alt="사진" /></AuthProvider>);
    await screen.findByRole('img', { name: '사진' });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); // 로그인 확인
    expect(peekProfilePhotoUrl('x/1')).not.toBeNull();
    await act(async () => { await signOut(); });
    await waitFor(() => expect(peekProfilePhotoUrl('x/1')).toBeNull());
  });
});

describe('ProfilePhoto', () => {
  test('lazy로 그리고, 여러 장은 한 번에 서명하며, 다시 그리면 바로 보인다', async () => {
    const two = (
      <>
        <ProfilePhoto path="a/1" alt="가" />
        <ProfilePhoto path="b/1" alt="나" />
      </>
    );
    const view = render(two);
    expect(await screen.findByRole('img', { name: '가' })).toHaveAttribute('loading', 'lazy');
    expect(calls).toEqual([['a/1', 'b/1']]);
    view.unmount();
    render(two);
    expect(screen.getByRole('img', { name: '가' })).toBeDefined(); // 기다림 없이
    expect(calls).toHaveLength(1);
  });

  test('화면을 오래 켜 두면 만료 전에 새 주소로 바꾼다', async () => {
    vi.useFakeTimers();
    render(<ProfilePhoto path="a/1" alt="가" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const first = screen.getByRole('img').getAttribute('src');
    await act(async () => { await vi.advanceTimersByTimeAsync(HOUR - SIGN_REFRESH_MARGIN_MS + 100); });
    expect(screen.getByRole('img').getAttribute('src')).not.toBe(first);
    expect(calls).toHaveLength(2);
  });

  test('그림을 못 불러오면 한 번만 새 주소로, 또 실패하면 fallback', async () => {
    render(<ProfilePhoto path="a/1" alt="가" fallback={<span>없음</span>} />);
    const first = (await screen.findByRole('img')).getAttribute('src');
    fireEvent.error(screen.getByRole('img'));
    await waitFor(() => expect(screen.getByRole('img').getAttribute('src')).not.toBe(first));
    fireEvent.error(screen.getByRole('img'));
    expect(await screen.findByText('없음')).toBeDefined();
    expect(calls).toHaveLength(2);
  });
});
