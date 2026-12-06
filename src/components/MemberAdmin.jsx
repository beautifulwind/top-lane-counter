import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getAllNewMembers, getMemberList, getMemberStats } from '../api/moderation';
import { getInfluencerList } from '../api/influencer';
import { INFLUENCER_KINDS } from '../lib/nickname';
import { InfluencerName } from './UserName';
import { fmtDateTime } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { ErrorBox, Loading } from './Status';
import { ModerationLog, ROLE_LABEL } from './ModeratorAdmin';
import UserName from './UserName';

const PAGE_SIZE = 20;
/** 087: 운영진(운영자·감독관)·비회원을 뺀 「일반 회원」만 — admin_member_list의 역할 값 */
export const GENERAL_ROLE = 'general';
const STAFF_ROLES = ['admin', 'moderator'];
/** 087을 실행한 DB인가: 통계에 새 값(general_members)이 있으면. 087 전 DB면 「빼고 보기」를 보여 주지 않는다(옛 DB는 'general'을 거부) */
export const hasMemberFilters = (stats) => !!stats && stats.general_members !== undefined && stats.general_members !== null;
const PROVIDER_LABEL = { google: '구글', kakao: '카카오' };
const NEW_HOURS = 24;
// 신규 가입자 정렬 (정렬은 이 목록에서만 — 전체 회원은 검색으로만 본다)
const SORTS = {
  newest: { label: '최근 가입 순', cmp: (a, b) => String(b.created_at).localeCompare(String(a.created_at)) },
  oldest: { label: '오래된 가입 순', cmp: (a, b) => String(a.created_at).localeCompare(String(b.created_at)) },
  nickname: { label: '닉네임 순', cmp: (a, b) => (a.nickname ?? '\uFFFF').localeCompare(b.nickname ?? '\uFFFF', 'ko') },
};

/**
 * 운영자: 회원 관리 (042 → 046 정리, /admin/members, SPEC 6-33 2c).
 * 기본 화면 = 가입자 수 + 닉네임 검색창 + [감독관 목록 보기]·[장인 목록 보기](050) + 신규 가입자(24시간) 목록. 처리 기록은 맨 아래 접힌 칸.
 * 전체 회원은 검색으로만 본다(부분 일치, 20명씩, 검색어가 비면 결과 없음 — admin_member_list). 감독관 목록 = admin_member_list 역할 거르기.
 * 줄을 누르면 회원 정보(/admin/members/:id)로 가서 감독관 지정·해제, 장인 해제·닉네임 바꾸기를 한다. 이메일·로그인 ID는 DB가 돌려주지 않는다.
 * 6-159(087): 가입자 수에 「일반 회원(운영진·비회원 제외)·운영진·닉네임 정하기 전」 줄, 검색에 「운영진·비회원 빼고 보기」(DB에서 거름),
 * 신규 가입자에 「운영진 빼고 보기」(화면에서 거름 — 이 목록은 원래 비회원 제외). 처음에는 모두 꺼져 있다(예전과 같은 목록). 계정 데이터는 바꾸지 않는다.
 */
export default function MemberAdmin() {
  const [params] = useSearchParams();
  const stats = useAsync(getMemberStats, []);
  const filters = hasMemberFilters(stats.data);
  return (
    <>
      <MemberStats {...stats} />
      <p className="hint">
        회원을 누르면 회원 정보에서 감독관 지정·해제, 장인 직접 지정·인증 해제, 닉네임 바꾸기를 합니다. 감독관은 화면에 운영자와 똑같이 (운)으로 보입니다.
        이메일·로그인 ID는 볼 수 없습니다.
      </p>
      <MemberSearch filters={filters} />
      <StaffLists startModerators={params.get('role') === 'moderator'} />
      <NewMembers />
      <ModerationLog />
    </>
  );
}

/** 회원 한 줄 (회원 정보로 가는 링크 + 등급·가입일) */
function MemberRow({ m, extra = null }) {
  const name = m.nickname ?? '(닉네임 정하기 전)';
  return (
    <li className="proposal-row" aria-label={name}>
      <div className="proposal-meta">
        <Link to={`/admin/members/${m.id}`} className="op-link" aria-label={`${name} 회원 정보`}>
          {m.level !== undefined && m.nickname ? <UserName profile={m} /> : name}
        </Link>
        {' '}<small className="hint">{ROLE_LABEL[m.role] ?? m.role}{m.is_guest ? ' · 비회원' : ''} · 가입 {fmtDateTime(m.created_at)}{extra}</small>
      </div>
    </li>
  );
}

function Pager({ page, pages, setPage }) {
  if (pages <= 1) return null;
  return (
    <nav className="row-actions" aria-label="쪽 이동">
      <button type="button" className="btn btn-small" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
      <span className="hint">{page} / {pages}쪽</span>
      <button type="button" className="btn btn-small" disabled={page >= pages} onClick={() => setPage(page + 1)}>다음</button>
    </nav>
  );
}

/** 닉네임 부분 일치 검색 (전체 회원은 여기서만). 검색어가 비면 부르지 않고 결과도 없다 */
function MemberSearch({ filters }) {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [hint, setHint] = useState(null);
  const [onlyGeneral, setOnlyGeneral] = useState(false);
  const general = filters && onlyGeneral;
  const { data, error, loading, retry } = useAsync(
    () => (query ? getMemberList({ query, role: general ? GENERAL_ROLE : null, page, size: PAGE_SIZE }) : Promise.resolve(null)),
    [query, page, general],
  );
  const search = (e) => {
    e.preventDefault();
    const q = input.trim();
    setHint(q ? null : '닉네임을 한 글자 이상 적어 주세요.');
    setQuery(q);
    setPage(1);
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  return (
    <section className="section" aria-label="회원 검색">
      <form className="row-actions" onSubmit={search}>
        <label htmlFor="member-search" className="sr-only">닉네임으로 회원 검색</label>
        <input id="member-search" type="search" value={input} placeholder="닉네임으로 회원 검색 (일부만 적어도 됨)" maxLength={20} onChange={(e) => setInput(e.target.value)} />
        <button type="submit" className="btn btn-small btn-op">검색</button>
      </form>
      {filters && (
        <label className="check-row">
          <input type="checkbox" checked={onlyGeneral} onChange={(e) => { setOnlyGeneral(e.target.checked); setPage(1); }} />
          운영진·비회원 빼고 보기
        </label>
      )}
      {hint && <p className="hint" role="status">{hint}</p>}
      {query && loading && !data && <Loading />}
      {error && <ErrorBox error={error} onRetry={retry} />}
      {query && data && (
        <>
          <p className="hint">「{query}」 검색 결과 {data.total}명 · 최근 가입 순{general ? ' · 운영진·비회원 제외' : ''}</p>
          {data.members.length === 0 ? (
            <p className="empty">찾은 회원이 없습니다.</p>
          ) : (
            <ul className="proposal-list" aria-label="검색 결과">
              {data.members.map((m) => <MemberRow key={m.id} m={m} />)}
            </ul>
          )}
          <Pager page={page} pages={pages} setPage={setPage} />
        </>
      )}
    </section>
  );
}

/** [감독관 목록 보기]: admin_member_list의 역할 거르기(moderator). 예전 /admin/moderators 주소는 열린 채로 온다 */
/** [감독관 목록 보기]·[장인 목록 보기] (050) 버튼을 한 줄에 나란히, 목록은 그 아래에 */
function StaffLists({ startModerators }) {
  const [mods, setMods] = useState(startModerators);
  const [infs, setInfs] = useState(false);
  useEffect(() => { if (startModerators) setMods(true); }, [startModerators]);
  return (
    <section className="section" aria-label="감독관·장인">
      <div className="row-actions">
        <button type="button" className="btn btn-small btn-op" aria-expanded={mods} onClick={() => setMods((v) => !v)}>
          {mods ? '감독관 목록 닫기' : '감독관 목록 보기'}
        </button>
        <button type="button" className="btn btn-small btn-op" aria-expanded={infs} onClick={() => setInfs((v) => !v)}>
          {infs ? '장인 목록 닫기' : '장인 목록 보기'}
        </button>
      </div>
      {mods && <ModeratorList />}
      {infs && <InfluencerList />}
    </section>
  );
}

function ModeratorList() {
  const [page, setPage] = useState(1);
  const { data, error, loading, retry } = useAsync(
    () => getMemberList({ role: 'moderator', page, size: PAGE_SIZE }),
    [page],
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  return (
    <div aria-label="감독관">
      {loading && !data && <Loading />}
      {error && <ErrorBox error={error} onRetry={retry} />}
      {data && (
        <>
          <p className="hint">감독관 {data.total}명</p>
          {data.members.length === 0 ? (
            <p className="empty">감독관이 없습니다.</p>
          ) : (
            <ul className="proposal-list" aria-label="감독관 목록">
              {data.members.map((m) => <MemberRow key={m.id} m={m} />)}
            </ul>
          )}
          <Pager page={page} pages={pages} setPage={setPage} />
        </>
      )}
    </div>
  );
}

/**
 * [장인 목록 보기] (050): admin_influencer_list — 최근 인증 순 20명씩. 줄 = 닉네임(장인 표시) · 유형 · 직접 지정/신청 승인 · 인증일 · 팔로워 수.
 * 줄을 누르면 회원 정보(/admin/members/:id)에서 인증 해제·닉네임 바꾸기. 운영자 모드를 끄면 이 화면 자체가 안내만 보여 준다(RequireOperator).
 */
function InfluencerList() {
  const [page, setPage] = useState(1);
  const { data, error, loading, retry } = useAsync(
    () => getInfluencerList(page, PAGE_SIZE),
    [page],
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  return (
    <div aria-label="장인">
      {loading && !data && <Loading />}
      {error && <ErrorBox error={error} onRetry={retry} />}
      {data && (
        <>
          <p className="hint">인증된 장인 {data.total}명 · 최근 인증 순</p>
          {data.items.length === 0 ? (
            <p className="empty">인증된 장인이 없습니다.</p>
          ) : (
            <ul className="proposal-list" aria-label="장인 목록">
              {data.items.map((m) => (
                <li key={m.id} className="proposal-row" aria-label={m.nickname ?? '(닉네임 없음)'}>
                  <div className="proposal-meta">
                    <Link to={`/admin/members/${m.id}`} className="op-link" aria-label={`${m.nickname} 회원 정보`}>
                      <InfluencerName profile={m} />
                    </Link>
                    {' '}
                    <small className="hint">
                      {m.kind_label ?? INFLUENCER_KINDS[m.influencer] ?? m.influencer} · {m.direct ? '직접 지정' : '신청 승인'}
                      {' · '}인증 {fmtDateTime(m.influencer_at).slice(0, 10)} · 팔로워 {Number(m.follower_count ?? 0).toLocaleString()}명
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Pager page={page} pages={pages} setPage={setPage} />
        </>
      )}
    </div>
  );
}

/** 신규 가입자 (24시간, 정식 회원만 — admin_new_members). 정렬은 이 목록에서만, 20명씩 */
function NewMembers() {
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [noStaff, setNoStaff] = useState(false);
  const { data, error, loading, retry } = useAsync(() => getAllNewMembers(NEW_HOURS), []);
  const rows = data ? data.members.filter((m) => !noStaff || !STAFF_ROLES.includes(m.role)) : [];
  const sorted = [...rows].sort(SORTS[sort].cmp);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const shown = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const providers = (m) => (m.providers ?? []).map((p) => PROVIDER_LABEL[p] ?? p).join('·') || '알 수 없음';
  return (
    <section className="section" aria-labelledby="new-members">
      <h2 className="section-title" id="new-members">신규 가입자 ({NEW_HOURS}시간)</h2>
      <div className="row-actions">
        <label htmlFor="new-members-sort">정렬</label>
        <select id="new-members-sort" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
          {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
        </select>
        {data && <span className="count-badge">{noStaff ? rows.length : data.total}명</span>}
        <label className="check-row">
          <input type="checkbox" checked={noStaff} onChange={(e) => { setNoStaff(e.target.checked); setPage(1); }} />
          운영진 빼고 보기
        </label>
      </div>
      {loading && !data && <Loading />}
      {error && <ErrorBox error={error} onRetry={retry} />}
      {data && (shown.length === 0 ? (
        <p className="empty">최근 {NEW_HOURS}시간 동안 가입한 {noStaff ? '일반' : '정식'} 회원이 없습니다.</p>
      ) : (
        <ul className="proposal-list" aria-label="신규 가입자 목록">
          {shown.map((m) => <MemberRow key={m.id} m={m} extra={` · ${providers(m)}`} />)}
        </ul>
      ))}
      <Pager page={page} pages={pages} setPage={setPage} />
    </section>
  );
}

function MemberStats({ data, error, loading, retry }) {
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={retry} />;
  if (!data) return null;
  return (
    <ul className="log-list" aria-label="가입자 수">
      <li>총 가입자 {data.total}명 (정식 회원 {data.members}명 · 비회원 {data.guests}명)</li>
      <li>가입 방식: 구글 {data.google}명 · 카카오 {data.kakao}명 (둘 다 연결한 회원 {data.both}명은 양쪽에 포함)</li>
      <li>최근 7일 신규 가입 {data.new_7d}명 (정식 회원 {data.new_7d_members}명{hasMemberFilters(data) ? ` · 일반 회원 ${data.new_7d_general}명` : ''})</li>
      {hasMemberFilters(data) && (
        <>
          <li>일반 회원 {data.general_members}명 (운영자·감독관·비회원 제외) · 운영진 {data.staff}명</li>
          <li>닉네임 정하기 전 {data.no_nickname}명 (정식 회원 {data.no_nickname_members}명)</li>
        </>
      )}
    </ul>
  );
}
