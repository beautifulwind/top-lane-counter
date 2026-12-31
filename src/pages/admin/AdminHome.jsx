import { WITHDRAWN_USER, displayNickname } from '../../lib/nickname';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { getChampionMap } from '../../api/ddragon';
import {
  approveBuild, cancelBuildRevision, getBuildGame, getHiddenBuilds, getPendingBuilds, getRevisionBuilds, rejectBuild, requestBuildRevision, restoreBuild,
} from '../../api/builds';
import { buildReviewFlags, quickBuildBlock } from '../../lib/buildContent';
import BuildCard, { BuildAuthor } from '../../components/BuildCard';
import {
  approveProposal, cancelProposalRevision, getDeletions, getHiddenCounters, getPendingProposals, getRevisionProposals, rejectProposal,
  requestProposalRevision, requestRevision, restoreCounter,
} from '../../api/proposals';
import { useAsync } from '../../lib/useAsync';
import { getOpenReports } from '../../api/board';
import { getPendingCounts } from '../../api/moderation';
import { ADMIN_TABS, ADMIN_TARGETS } from '../../lib/adminView';
import AdminTabs, { TabPanel, useTabParam } from '../../components/AdminTabs';
import LimitedList from '../../components/LimitedList';
import { BUILD_STATUS_LABEL, TYPE_LABEL, fmtDateTime } from '../../lib/format';
import { ErrorBox, Loading } from '../../components/Status';
import { RequireStaff } from '../../components/RequireOperator';
import { useAuth } from '../../lib/auth';
import { isStaffPerson } from '../../lib/nickname';
import UserName from '../../components/UserName';
import NoteForm from '../../components/NoteForm';
import { EditedBadge, useAuthorChanged } from '../../components/AuthorChanged';
import { useAlreadyHandled } from '../../components/AlreadyHandled';
import { ReviewersWarning } from '../../components/ReviewPresence';
import OffmetaPicks from '../../components/OffmetaPicks';
import BoardAdmin from '../../components/BoardAdmin';
import InquiryAdmin from '../../components/InquiryAdmin';
import ItemPrices from '../../components/ItemPrices';
import MediaUsage from '../../components/MediaUsage';
import { matchupTitle } from '../../lib/josa';
import SectionHead from '../../components/SectionHead';
import { InfluencerLink } from '../../components/InfluencerAdmin';
import LinkDomainAdmin from '../../components/LinkDomainAdmin';
import RequestAdmin from '../../components/RequestAdmin';
import { APPROVAL_ENABLED } from '../../lib/features';
import {
  ClockIcon, CoinsIcon, DiceIcon, EyeOffIcon, HelpIcon, ImageIcon, LayersIcon, MessageIcon, SendIcon, ShieldIcon, TrashIcon, UsersIcon, SparklesIcon, LinkIcon,
} from '../../components/Icons';

/**
 * 운영자 페이지: 승인 대기·재검토 기다리는 중·숨긴 카운터·빌드 승인 대기·숨긴 빌드를 목록에서 바로 처리
 * (메모 입력이 확인 단계), 자유게시판 신고·숨긴 글, 비주류 픽 목록, 삭제 기록. 승인 대기 줄은 [승인] [재검토 요청] [거절] — 고쳐서 승인은 [자세히]에서
 */
export default function AdminHome() {
  return (
    <RequireStaff>
      <AdminBody />
    </RequireStaff>
  );
}

/** 운영자는 전체, 감독관은 허용된 구역만 (그 밖의 데이터는 불러오지도 않는다) */
function AdminBody() {
  const { isOperator } = useAuth();
  return isOperator ? <PendingList /> : <ModeratorHome />;
}

/** 감독관: 새 카운터 승인 대기, 자유게시판·댓글(신고·숨긴 글), 숨긴 빌드(043: 처리할 수 있는 것만), 문의 */
function ModeratorHome() {
  const { user } = useAuth();
  const location = useLocation();
  const [done, setDone] = useState(location.state?.done ?? null);
  const { data, error, loading, retry } = useAsync(async () => {
    if (!APPROVAL_ENABLED) return { champs: {}, pending: [], game: null }; // 승인 제도를 끄면 감독관이 처리할 승인 대기도 없다
    const game = await getBuildGame();
    const [champs, pending] = await Promise.all([getChampionMap(), getPendingProposals(game)]);
    // RLS가 본인 제안도 돌려주므로, 처리할 수 있는 것(다른 회원의 새 카운터 제안)만 남긴다
    const reviewable = pending.filter((p) => p.type === 'new_counter' && p.counter_id == null && p.proposer_id !== user.id && !isStaffPerson(p.proposer));
    return { champs, pending: reviewable, game };
  }, []);
  const name = (id) => data.champs[id]?.name ?? id;
  const finished = (message) => {
    setDone(message);
    retry();
  };
  return (
    <article>
      <h1 className="doc-title page-title"><ShieldIcon size={26} className="title-icon op" /> 운영자 페이지</h1>
      {done && <p className="notice" role="status">{done}</p>}
      {APPROVAL_ENABLED && <section className="section">
        <SectionHead icon={SendIcon} count={data?.pending.length}>새 카운터 승인 대기</SectionHead>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={retry} />}
        {data && data.pending.length === 0 && <p className="empty">대기 중인 새 카운터 제안이 없습니다.</p>}
        {data && data.pending.length > 0 && (
          <ul className="proposal-list">
            {data.pending.map((p) => (
              <PendingRow key={p.id} proposal={p} name={name} game={data.game} onDone={finished} onReload={retry} />
            ))}
          </ul>
        )}
      </section>}
      <section className="section">
        <SectionHead icon={MessageIcon}>탑신병자 커뮤니티·댓글</SectionHead>
        <BoardAdmin />
      </section>
      <ModeratorHiddenBuilds onDone={(message) => setDone(message)} />
      <section className="section">
        <SectionHead icon={HelpIcon}>문의</SectionHead>
        <InquiryAdmin />
      </section>
    </article>
  );
}

/**
 * 감독관의 숨긴 빌드 (043): 읽기 정책이 처리할 수 있는 것(공개 상대법, 일반 회원·탈퇴한 분이 처음 만든 빌드)만 돌려준다.
 * 누가 숨겼는지는 감독관이 볼 수 없어 [다시 공개]는 늘 보이고, 운영자가 숨긴 것이면 DB가 이유를 알려 준다.
 */
function ModeratorHiddenBuilds({ onDone }) {
  const { data, error, loading, retry } = useAsync(async () => {
    const [champs, hidden, game] = await Promise.all([getChampionMap(), getHiddenBuilds(), getBuildGame()]);
    return { champs, hidden, game };
  }, []);
  const name = (id) => data.champs[id]?.name ?? id;
  return (
    <section className="section">
      <SectionHead icon={EyeOffIcon} count={data?.hidden.length}>숨긴 빌드</SectionHead>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={retry} />}
      {data && data.hidden.length === 0 && <p className="empty">숨긴 빌드가 없습니다.</p>}
      {data && data.hidden.length > 0 && (
        <>
          <p className="hint">감독관은 감독관이 숨긴 빌드만 다시 공개할 수 있습니다.</p>
          <ul className="proposal-list">
            {data.hidden.map((b) => (
              <HiddenBuildRow key={b.id} build={b} game={data.game} name={name} moderator onDone={(m) => { onDone(m); retry(); }} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function PendingList() {
  const location = useLocation();
  const [done, setDone] = useState(location.state?.done ?? null);
  const [tab, setTab] = useTabParam(ADMIN_TABS);
  const [target, setTarget] = useState(null);
  /** 요약 카드: 탭을 바꾼 뒤(구역이 그려진 다음) 그 구역으로 스크롤 */
  const go = ({ tab: to, id }) => { setTab(to); setTarget({ id, at: Date.now() }); };
  useEffect(() => {
    if (target) document.getElementById(target.id)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [target]);
  const { data, error, loading, retry } = useAsync(async () => {
    const game = await getBuildGame();
    // 승인 제도를 끄면(lib/features.js) 승인 대기·재검토 목록은 불러오지도 않는다
    const none = { pending: [], approved: [] };
    const [champs, pending, hidden, deletions, builds, hiddenBuilds, revisionProposals, revisionBuilds] = await Promise.all([
      getChampionMap(), APPROVAL_ENABLED ? getPendingProposals(game) : [], getHiddenCounters(), getDeletions(),
      APPROVAL_ENABLED ? getPendingBuilds() : none, getHiddenBuilds(),
      APPROVAL_ENABLED ? getRevisionProposals() : [], APPROVAL_ENABLED ? getRevisionBuilds() : [],
    ]);
    const pendingBuilds = builds.pending.map((b) => ({
      ...b, block: quickBuildBlock(buildReviewFlags(b, game, builds.approved), b, game.latest),
    }));
    const waiting = [
      ...revisionProposals.map((p) => ({ kind: 'proposal', item: p, at: p.revision_requested_at })),
      ...revisionBuilds.map((b) => ({ kind: 'build', item: b, at: b.revision_requested_at })),
    ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    return { champs, pending, hidden, deletions, pendingBuilds, hiddenBuilds, waiting, game };
  }, []);
  const name = (id) => data.champs[id]?.name ?? id;
  /** 줄에서 처리를 마치면: 안내를 띄우고 목록을 다시 불러온다 */
  const finished = (message) => {
    setDone(message);
    retry();
  };

  return (
    <article>
      <h1 className="doc-title page-title"><ShieldIcon size={26} className="title-icon op" /> 운영자 페이지</h1>
      {done && <p className="notice" role="status">{done}</p>}
      <details className="admin-info">
        <summary>안내 ⓘ</summary>
        {APPROVAL_ENABLED ? (
          <p className="hint">상대법 순서 변경은 각 챔피언 문서의 [순서 변경], 문서 되돌리기는 매치업 문서의 [수정 기록]에서 합니다.</p>
        ) : (
          <p className="hint">
            승인 제도는 꺼져 있습니다. 새 상대법·새 빌드는 바로 공개되고 [알림]으로 옵니다. 상대법·빌드 숨기기는 상대법 화면의 ⋮ 메뉴,
            상대법 순서 변경은 각 챔피언 문서의 [순서 변경]에서 합니다.
          </p>
        )}
      </details>

      <TodoCards onGo={go} />
      <AdminTabs tabs={ADMIN_TABS} active={tab} onChange={setTab} label="운영자 페이지 탭" />

      {!APPROVAL_ENABLED && loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={retry} />}

      <TabPanel tabKey="content" active={tab}>
        {/* 090: 운영자 일괄 평가 — 처음에는 거의 모든 빌드가 「-」라 미리 채우는 데 쓴다 (운영자 화면이라 이 탭은 운영자만 본다) */}
        <section className="section" id="admin-rate">
          <SectionHead icon={LayersIcon}>빌드 신뢰도 평가</SectionHead>
          <p className="hint">아직 평가하지 않은 공개 빌드를 한 화면에서 평가합니다. 운영자의 평가도 회원과 같은 한 표입니다.</p>
          <div className="row-actions">
            <Link to="/admin/rate" className="btn btn-small btn-op">일괄 평가 열기</Link>
          </div>
        </section>
        {/* 6-203: 상대법 요청 관리 (092 전 DB면 그리지 않음) */}
        <RequestAdmin champs={data?.champs} />
        {APPROVAL_ENABLED && <section className="section">
          <SectionHead icon={SendIcon} count={data?.pending.length}>승인 대기</SectionHead>
          {loading && <Loading />}
          {data && (
            <LimitedList
              items={data.pending} empty="없음"
              renderItem={(p) => <PendingRow key={p.id} proposal={p} name={name} game={data.game} onDone={finished} onReload={retry} />}
            />
          )}
        </section>}

        {data && APPROVAL_ENABLED && (
          <section className="section">
            <SectionHead icon={ClockIcon} count={data.waiting.length}>재검토 기다리는 중</SectionHead>
            {data.waiting.length > 0 && <p className="hint">제안자가 고쳐서 다시 내면 승인 대기로 돌아옵니다. [요청 취소]는 원래 내용 그대로 승인 대기로 되돌립니다.</p>}
            <LimitedList
              items={data.waiting}
              renderItem={(w) => <WaitingRow key={`${w.kind}-${w.item.id}`} kind={w.kind} item={w.item} name={name} game={data.game} onDone={finished} />}
            />
          </section>
        )}

        {data && (
          <section className="section" id="admin-hidden-counters">
            <SectionHead icon={EyeOffIcon} count={data.hidden.length}>숨긴 상대법</SectionHead>
            <LimitedList
              items={data.hidden}
              renderItem={(c) => <HiddenRow key={c.id} counter={c} name={name} onDone={finished} />}
            />
          </section>
        )}

        {data && APPROVAL_ENABLED && (
          <section className="section">
            <SectionHead icon={LayersIcon} count={data.pendingBuilds.length}>빌드 승인 대기</SectionHead>
            <LimitedList
              items={data.pendingBuilds}
              renderItem={(b) => <PendingBuildRow key={b.id} build={b} game={data.game} name={name} onDone={finished} onReload={retry} />}
            />
          </section>
        )}

        {data && (
          <section className="section" id="admin-hidden-builds">
            <SectionHead icon={EyeOffIcon} count={data.hiddenBuilds.length}>숨긴 빌드</SectionHead>
            <LimitedList
              items={data.hiddenBuilds}
              renderItem={(b) => <HiddenBuildRow key={b.id} build={b} game={data.game} name={name} onDone={finished} />}
            />
          </section>
        )}

        <section className="section" id="admin-reports">
          <SectionHead icon={MessageIcon}>탑신병자 커뮤니티·댓글</SectionHead>
          <BoardAdmin />
        </section>

        {data && (
          <section className="section">
            <SectionHead icon={TrashIcon} count={data.deletions.length}>삭제 기록</SectionHead>
            <LimitedList
              items={data.deletions}
              renderItem={(d) => (
                <li key={d.id} className="proposal-row">
                  <div className="proposal-main">{matchupTitle(name(d.counter_champion), name(d.target_champion))}</div>
                  <div className="proposal-meta">
                    <span>{fmtDateTime(d.deleted_at)}</span>
                    <span>삭제: {d.deleter ? <UserName profile={d.deleter} /> : '—'}</span>
                    <span>원래 제안자: {d.proposer ? <UserName profile={d.proposer} memberId={d.proposer_id} /> : '없음(초기 데이터)'}</span>
                  </div>
                  <p className="reject-reason">사유: {d.reason}</p>
                  <small className="hint">
                    지운 것: 제안 {d.proposals_count} · 수정 기록 {d.revisions_count} · 빌드 {d.builds_count} · 빌드 추천 {d.votes_count} · 댓글 {d.comments_count ?? 0}
                  </small>
                </li>
              )}
            />
          </section>
        )}
      </TabPanel>

      <TabPanel tabKey="members" active={tab}>
        <section className="section" id="admin-members">
          <SectionHead icon={UsersIcon}>회원 관리</SectionHead>
          <p className="hint">가입자 수, 신규 가입자(24시간), 닉네임 검색, 감독관 목록, 처리 기록. 회원을 누르면 감독관 지정·해제, 장인 직접 지정·인증 해제, 닉네임 바꾸기를 합니다.</p>
          <div className="row-actions">
            <Link to="/admin/members" className="btn btn-small btn-op">회원 관리 열기</Link>
          </div>
        </section>

        <section className="section" id="admin-influencer">
          <SectionHead icon={SparklesIcon}>장인 인증</SectionHead>
          <InfluencerLink />
        </section>

        <section className="section">
          <SectionHead icon={LinkIcon}>장인 링크 허용 사이트</SectionHead>
          <LinkDomainAdmin />
        </section>

        <section className="section" id="admin-inquiries">
          <SectionHead icon={HelpIcon}>문의</SectionHead>
          <InquiryAdmin />
        </section>
      </TabPanel>

      <TabPanel tabKey="settings" active={tab}>
        {data && (
          <section className="section">
            <SectionHead icon={CoinsIcon}>아이템 가격표</SectionHead>
            <ItemPrices game={data.game} />
          </section>
        )}

        <section className="section">
          <SectionHead icon={DiceIcon}>비주류 픽</SectionHead>
          <OffmetaPicks />
        </section>

        <section className="section">
          <SectionHead icon={ImageIcon}>사진 저장 공간</SectionHead>
          <MediaUsage />
        </section>
      </TabPanel>
    </article>
  );
}

/**
 * 맨 위 「처리할 일」 요약 카드 3개: 처리할 신고(게시판+오류+링크+사진), 답변 대기 문의, 처리할 장인 신청. 0건이어도 보인다.
 * 누르면 그 탭으로 바꾸고 해당 구역으로 스크롤한다. 건수를 못 불러오면 「—」(카드는 그대로 눌린다).
 */
function TodoCards({ onGo }) {
  const auth = useAuth();
  const { data } = useAsync(async () => {
    const [counts, reports] = await Promise.all([getPendingCounts(true), getOpenReports(auth.isModerator).catch(() => null)]);
    const parts = [reports?.length, counts?.wiki_reports, counts?.link_reports, counts?.photo_reports];
    const reportTotal = reports == null && counts == null ? null : parts.reduce((s, n) => s + (Number(n) || 0), 0);
    return { reports: reportTotal, inquiries: counts?.inquiries ?? null, influencers: counts?.influencers ?? null };
  }, []);
  const cards = [
    { key: 'reports', label: '처리할 신고', hint: '게시판·오류·링크·사진', n: data?.reports },
    { key: 'inquiries', label: '답변 대기 문의', hint: '답변을 기다리는 문의', n: data?.inquiries },
    { key: 'influencers', label: '처리할 장인 신청', hint: '장인 인증 신청', n: data?.influencers },
  ];
  return (
    <section className="todo-cards" aria-label="처리할 일">
      {cards.map((c) => (
        <button key={c.key} type="button" className={c.n > 0 ? 'todo-card has' : 'todo-card'} onClick={() => onGo(ADMIN_TARGETS[c.key])} aria-label={`${c.label} ${c.n ?? '—'}건`}>
          <span className="todo-n">{c.n ?? '—'}<small>건</small></span>
          <span className="todo-label">{c.label}</span>
          <small className="todo-hint">{c.hint}</small>
        </button>
      ))}
    </section>
  );
}

const ACTION_LABEL = {
  hide: '숨김', restore: '다시 공개', revision_request: '재검토 요청', resubmit: '다시 보냄', reject: '다시 낸 제안 거절',
};

/** 숨긴 카운터의 원래 제안 상태 → 운영자에게 보여 줄 문구 */
function originState(origin) {
  if (!origin) return { text: '제안 없이 생긴 상대법 (재검토 요청 불가)', canRequest: false, waiting: false };
  if (origin.status === 'revision_requested') return { text: '재검토 요청 중 (제안자 수정 대기)', canRequest: false, waiting: false };
  if (origin.status === 'pending') return { text: '다시 보냄 (승인 대기 목록에 있음)', canRequest: false, waiting: true };
  if (origin.status === 'rejected') return { text: '다시 낸 제안을 거절함 (재검토 다시 요청 가능)', canRequest: true, waiting: false };
  return { text: null, canRequest: origin.status === 'revoked', waiting: false };
}

/**
 * 승인 대기 한 줄: [승인] [재검토 요청] [거절]은 그 자리에 메모 입력창, 내용은 [자세히].
 * 줄의 [승인]은 그대로 승인 — 고쳐서 승인하려면 [내용 고치기]로 [자세히]의 편집기를 연다.
 */
function PendingRow({ proposal: p, name, game, onDone, onReload }) {
  const [open, setOpen] = useState(null); // 'approve' | 'revision' | 'reject' | null
  const { guard, notice } = useAuthorChanged(onReload);
  const handled = useAlreadyHandled(onDone); // 다른 운영진이 먼저 처리했으면 안내 + 목록 새로고침
  const title = `${matchupTitle(name(p.counter_champion), name(p.target_champion))}`;
  const label = p.resubmitted ? '재검토 후 다시 낸 제안' : TYPE_LABEL[p.type];
  const toggle = (kind) => setOpen(open === kind ? null : kind);

  return (
    <li className="proposal-row" aria-label={`[${label}] ${title}`}>
      <div className="proposal-main">
        <span className="proposal-type">{label}</span> {title}
      </div>
      <div className="proposal-meta">
        {p.proposer ? <UserName profile={p.proposer} /> : <span>{WITHDRAWN_USER}</span>}
        <span>{fmtDateTime(p.created_at)}</span>
        <EditedBadge row={p} />
      </div>
      {notice}
      <ReviewersWarning reviewers={p.reviewers} />
      {p.block && <p className="block-reason">{p.block} 내용을 [자세히]에서 확인해 주세요.</p>}
      {p.type === 'new_counter' && p.build && (
        <details className="build-summary">
          <summary>{p.resubmitted ? '고친 빌드 보기' : '함께 공개될 첫 빌드 보기'}</summary>
          <BuildCard build={{ ...p.build, author: p.proposer }} {...game} />
        </details>
      )}
      <div className="row-actions">
        <button type="button" className="btn btn-small btn-op" onClick={() => toggle('approve')} disabled={!!p.block} aria-expanded={open === 'approve'}>
          승인
        </button>
        <button type="button" className="btn btn-small btn-op" onClick={() => toggle('revision')} aria-expanded={open === 'revision'}>
          재검토 요청
        </button>
        <button type="button" className="btn btn-small btn-op" onClick={() => toggle('reject')} aria-expanded={open === 'reject'}>
          거절
        </button>
        <Link to={`/admin/proposals/${p.id}`} className="btn btn-small btn-op">자세히</Link>
      </div>
      {open === 'approve' && (
        <NoteForm
          id={`approve-note-${p.id}`}
          label="승인 메모 (필수, 제안자에게 보입니다)"
          hint={p.resubmitted ? '승인하면 고친 내용으로 다시 공개됩니다 (목록 맨 뒤).' : '제안 그대로 승인합니다.'}
          confirmLabel="승인 확정"
          busyLabel="승인 중…"
          onCancel={() => setOpen(null)}
          onSubmit={guard(handled(async (note) => {
            await approveProposal(p, note);
            onDone(`${p.resubmitted ? '승인하고 다시 공개' : '승인'}했습니다: [${label}] ${title}`);
          }))}
        >
          <Link to={`/admin/proposals/${p.id}?approve=1`} className="edit-link op-link">내용 고치기 (고쳐서 승인)</Link>
        </NoteForm>
      )}
      {open === 'revision' && (
        <NoteForm
          id={`revision-p-${p.id}`}
          label="재검토 요청 메모 (필수, 제안자에게 보입니다)"
          hint="제안자가 [마이페이지]에서 고쳐서 다시 내면 승인 대기로 돌아옵니다."
          confirmLabel="재검토 요청 확정"
          busyLabel="보내는 중…"
          onCancel={() => setOpen(null)}
          onSubmit={guard(handled(async (note) => {
            await requestProposalRevision(p, note);
            onDone(`재검토를 요청했습니다: [${label}] ${title}`);
          }))}
        />
      )}
      {open === 'reject' && (
        <NoteForm
          id={`reject-note-${p.id}`}
          label="거절 사유 (필수, 제안자에게 보입니다)"
          confirmLabel="거절 확정"
          busyLabel="거절 중…"
          onCancel={() => setOpen(null)}
          onSubmit={guard(handled(async (reason) => {
            await rejectProposal(p, reason);
            onDone(`거절했습니다: [${label}] ${title}`);
          }))}
        />
      )}
    </li>
  );
}

/** 숨긴 카운터 한 줄: [재검토 요청] [다시 공개]는 그 자리에 메모 입력창 */
function HiddenRow({ counter: c, name, onDone }) {
  const [open, setOpen] = useState(null); // 'revision' | 'restore' | null
  const title = `${matchupTitle(name(c.counter_champion), name(c.target_champion))}`;
  const lastHide = c.logs.find((l) => l.action === 'hide');
  const state = originState(c.origin);
  const path = `${c.target_champion}/${c.counter_champion}`;
  const toggle = (kind) => setOpen(open === kind ? null : kind);

  return (
    <li className="proposal-row" aria-label={title}>
      <div className="proposal-main">{title}</div>
      {lastHide && (
        <div className="proposal-meta">
          <span>숨긴 날 {fmtDateTime(lastHide.created_at)}</span>
          <span>사유: {lastHide.reason}</span>
        </div>
      )}
      {c.origin?.proposer && (
        <div className="proposal-meta">
          <span>제안자: <UserName profile={c.origin.proposer} memberId={c.origin.proposer_id} /></span>
        </div>
      )}
      {state.text && (
        <p className="hidden-state">
          {state.waiting ? <Link to={`/admin/proposals/${c.origin.id}`}>{state.text}</Link> : state.text}
        </p>
      )}

      <div className="row-actions">
        <button
          type="button"
          className="btn btn-small btn-op"
          onClick={() => toggle('revision')}
          disabled={!state.canRequest}
          aria-expanded={open === 'revision'}
        >
          재검토 요청
        </button>
        <button type="button" className="btn btn-small btn-op" onClick={() => toggle('restore')} disabled={state.waiting} aria-expanded={open === 'restore'}>
          다시 공개
        </button>
        <Link to={`/admin/preview/${path}`} className="btn btn-small btn-op">미리보기</Link>
        {state.waiting ? (
          <button type="button" className="btn btn-small" disabled title="다시 낸 제안부터 승인하거나 거절해 주세요">완전 삭제</button>
        ) : (
          <Link to={`/admin/delete/${path}`} className="btn btn-small btn-danger">완전 삭제</Link>
        )}
      </div>
      {state.waiting && <p className="hint">다시 낸 제안이 승인 대기 중이라 다시 공개·삭제는 잠겨 있습니다. 그 제안부터 처리해 주세요.</p>}

      {open === 'revision' && (
        <NoteForm
          id={`revision-note-${c.id}`}
          label="재검토 요청 메모 (필수, 제안자에게 보입니다)"
          confirmLabel="재검토 요청 확정"
          busyLabel="보내는 중…"
          onCancel={() => setOpen(null)}
          onSubmit={async (note) => {
            await requestRevision(c.id, note);
            onDone(`재검토를 요청했습니다: ${title}`);
          }}
        />
      )}
      {open === 'restore' && (
        <NoteForm
          id={`restore-note-${c.id}`}
          label="다시 공개 메모 (필수)"
          hint={`상대법 목록 맨 뒤로 들어갑니다.${c.origin?.status === 'revision_requested' ? ' 보낸 재검토 요청은 취소됩니다.' : ''}`}
          confirmLabel="다시 공개 확정"
          busyLabel="공개하는 중…"
          onCancel={() => setOpen(null)}
          onSubmit={async (note) => {
            await restoreCounter(c.id, note);
            onDone(`다시 공개했습니다: ${title}`);
          }}
        />
      )}

      <details>
        <summary>숨김·공개 기록 {c.logs.length}개</summary>
        <ul className="log-list">
          {c.logs.map((l) => (
            <li key={l.id}>
              {fmtDateTime(l.created_at)} · {ACTION_LABEL[l.action]} · {l.actor ? <UserName profile={l.actor} /> : '—'}
              {l.reason && <> · {l.reason}</>}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

/** 빌드의 매치업 제목 (숨긴 카운터도 운영자는 읽는다) */
function buildTitle(build, name) {
  const c = build.counter;
  return c ? `${matchupTitle(name(c.counter_champion), name(c.target_champion))}` : '(알 수 없는 매치업)';
}

/** 빌드 승인 대기 한 줄: [승인] [재검토 요청] [거절]은 그 자리에 메모 입력창. 위험하면 [승인]을 잠그고 [자세히]로 */
function PendingBuildRow({ build: b, game, name, onDone, onReload }) {
  const [open, setOpen] = useState(null); // 'approve' | 'revision' | 'reject' | null
  const { guard, notice } = useAuthorChanged(onReload, '작성자');
  const title = buildTitle(b, name);
  const toggle = (kind) => setOpen(open === kind ? null : kind);
  const who = displayNickname(b.author);

  return (
    <li className="proposal-row" aria-label={`[빌드] ${title}`}>
      <div className="proposal-main">
        <span className="proposal-type">빌드</span> {title}
      </div>
      <div className="proposal-meta">
        <BuildAuthor build={b} />
        <span>{fmtDateTime(b.created_at)}</span>
        <EditedBadge row={b} who="작성자" />
      </div>
      {notice}
      {b.block && <p className="block-reason">{b.block} 내용을 [자세히]에서 확인해 주세요.</p>}
      <details className="build-summary">
        <summary>빌드 보기</summary>
        <BuildCard build={b} {...game} />
      </details>
      <div className="row-actions">
        <button type="button" className="btn btn-small btn-op" onClick={() => toggle('approve')} disabled={!!b.block} aria-expanded={open === 'approve'}>
          승인
        </button>
        <button type="button" className="btn btn-small btn-op" onClick={() => toggle('revision')} aria-expanded={open === 'revision'} disabled={b.counter?.status !== 'approved'}>
          재검토 요청
        </button>
        <button type="button" className="btn btn-small btn-op" onClick={() => toggle('reject')} aria-expanded={open === 'reject'}>
          거절
        </button>
        <Link to={`/admin/builds/${b.id}`} className="btn btn-small btn-op">자세히</Link>
      </div>
      {open === 'approve' && (
        <NoteForm
          id={`approve-build-${b.id}`}
          label="승인 메모 (필수, 작성자에게 보입니다)"
          hint="빌드 그대로 승인합니다."
          confirmLabel="승인 확정"
          busyLabel="승인 중…"
          onCancel={() => setOpen(null)}
          onSubmit={guard(async (note) => {
            await approveBuild(b, note);
            onDone(`빌드를 승인했습니다: ${title} (${who})`);
          })}
        >
          <Link to={`/admin/builds/${b.id}?approve=1`} className="edit-link op-link">내용 고치기 (고쳐서 승인)</Link>
        </NoteForm>
      )}
      {open === 'revision' && (
        <NoteForm
          id={`revision-build-${b.id}`}
          label="재검토 요청 메모 (필수, 작성자에게 보입니다)"
          hint="작성자가 [마이페이지]에서 고쳐서 다시 내면 승인 대기로 돌아옵니다."
          confirmLabel="재검토 요청 확정"
          busyLabel="보내는 중…"
          onCancel={() => setOpen(null)}
          onSubmit={guard(async (note) => {
            await requestBuildRevision(b, note);
            onDone(`빌드 재검토를 요청했습니다: ${title} (${who})`);
          })}
        />
      )}
      {open === 'reject' && (
        <NoteForm
          id={`reject-build-${b.id}`}
          label="거절 사유 (필수, 작성자에게 보입니다)"
          confirmLabel="거절 확정"
          busyLabel="거절 중…"
          onCancel={() => setOpen(null)}
          onSubmit={guard(async (reason) => {
            await rejectBuild(b, reason);
            onDone(`빌드를 거절했습니다: ${title} (${who})`);
          })}
        />
      )}
    </li>
  );
}

/** 숨긴 빌드 한 줄: [다시 공개]는 그 자리에 메모 입력창 */
function HiddenBuildRow({ build: b, game, name, onDone, moderator = false }) {
  const [open, setOpen] = useState(false);
  const title = buildTitle(b, name);
  const counterHidden = b.counter?.status !== 'approved';
  const who = displayNickname(b.author);

  return (
    <li className="proposal-row" aria-label={`[숨긴 빌드] ${title}`}>
      <div className="proposal-main">
        <span className="proposal-type">빌드</span> {title}
      </div>
      <div className="proposal-meta">
        <BuildAuthor build={b} />
        {b.hidden_at && <span>숨긴 날 {fmtDateTime(b.hidden_at)}</span>}
      </div>
      <p className="reject-reason">사유: {b.hide_reason}</p>
      {counterHidden && <p className="hint">상대법이 숨겨져 있어서, 다시 공개해도 상대법을 공개하기 전까지는 안 보입니다.</p>}
      <details className="build-summary">
        <summary>빌드 보기</summary>
        <BuildCard build={b} {...game} />
      </details>
      <div className="row-actions">
        <button type="button" className="btn btn-small btn-op" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          다시 공개
        </button>
        {!moderator && <Link to={`/admin/builds/${b.id}`} className="btn btn-small btn-op">자세히</Link>}
        {!moderator && <Link to={`/admin/builds/${b.id}/history`} className="btn btn-small btn-op">수정 기록</Link>}
      </div>
      {open && (
        <NoteForm
          id={`restore-build-${b.id}`}
          label="다시 공개 메모 (필수, 작성자에게 보입니다)"
          confirmLabel="다시 공개 확정"
          busyLabel="공개하는 중…"
          onCancel={() => setOpen(false)}
          onSubmit={async (note) => {
            await restoreBuild(b.id, note);
            onDone(`빌드를 다시 공개했습니다: ${title} (${who})`);
          }}
        />
      )}
    </li>
  );
}

/** 재검토 기다리는 중 한 줄 (제안·빌드): [요청 취소] [거절]은 그 자리에 메모 입력창 */
function WaitingRow({ kind, item, name, game, onDone }) {
  const [open, setOpen] = useState(null); // 'cancel' | 'reject' | null
  const isBuild = kind === 'build';
  const title = isBuild ? buildTitle(item, name) : `${matchupTitle(name(item.counter_champion), name(item.target_champion))}`;
  const label = isBuild ? '빌드' : TYPE_LABEL[item.type];
  const who = isBuild ? displayNickname(item.author) : displayNickname(item.proposer);
  const detail = isBuild ? `/admin/builds/${item.id}` : `/admin/proposals/${item.id}`;
  const handled = useAlreadyHandled(onDone);
  const toggle = (k) => setOpen(open === k ? null : k);
  const what = `[${label}] ${title} (${who})`;

  return (
    <li className="proposal-row revision_requested" aria-label={`[재검토 중 ${label}] ${title}`}>
      <div className="proposal-main">
        <span className="proposal-type">{label}</span> {title}
      </div>
      <div className="proposal-meta">
        {isBuild ? <BuildAuthor build={item} /> : item.proposer ? <UserName profile={item.proposer} /> : <span>{WITHDRAWN_USER}</span>}
        <span className="status-badge revision_requested">{BUILD_STATUS_LABEL.revision_requested}</span>
        <span>요청한 날 {fmtDateTime(item.revision_requested_at)}</span>
      </div>
      <p className="hidden-state">보낸 메모: {item.revision_note}</p>
      {isBuild && (
        <details className="build-summary">
          <summary>빌드 보기</summary>
          <BuildCard build={item} {...game} />
        </details>
      )}
      <div className="row-actions">
        <button type="button" className="btn btn-small btn-op" onClick={() => toggle('cancel')} aria-expanded={open === 'cancel'}>요청 취소</button>
        <button type="button" className="btn btn-small btn-op" onClick={() => toggle('reject')} aria-expanded={open === 'reject'}>거절</button>
        <Link to={detail} className="btn btn-small btn-op">자세히</Link>
      </div>
      {open === 'cancel' && (
        <NoteForm
          id={`cancel-${kind}-${item.id}`}
          label={`요청 취소 메모 (필수, ${isBuild ? '작성자' : '제안자'}에게 보입니다)`}
          hint="원래 내용 그대로 승인 대기로 돌아갑니다."
          confirmLabel="요청 취소 확정"
          busyLabel="취소하는 중…"
          onCancel={() => setOpen(null)}
          onSubmit={handled(async (note) => {
            await (isBuild ? cancelBuildRevision(item.id, note) : cancelProposalRevision(item.id, note));
            onDone(`재검토 요청을 취소했습니다: ${what}`);
          })}
        />
      )}
      {open === 'reject' && (
        <NoteForm
          id={`reject-${kind}-${item.id}`}
          label={`거절 사유 (필수, ${isBuild ? '작성자' : '제안자'}에게 보입니다)`}
          confirmLabel="거절 확정"
          busyLabel="거절 중…"
          onCancel={() => setOpen(null)}
          onSubmit={handled(async (reason) => {
            await (isBuild ? rejectBuild(item, reason) : rejectProposal(item, reason));
            onDone(`거절했습니다: ${what}`);
          })}
        />
      )}
    </li>
  );
}
