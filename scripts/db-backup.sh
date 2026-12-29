#!/usr/bin/env bash
# 운영 DB 백업 (읽기 전용 덤프) — SPEC 6-197, 사용법·복원은 docs/backup-restore.md
#
#   SUPABASE_DB_URL='postgresql://…' bash scripts/db-backup.sh     (또는 Codespaces 비밀 값으로 넣어 두고 bash scripts/db-backup.sh)
#
# 만드는 것: backups/YYYY-MM-DD.sql.gz (같은 날 두 번이면 YYYY-MM-DD-HHMMSS.sql.gz), 권한 600, backups/는 .gitignore
# 담는 것(순서대로, 새 Supabase 프로젝트에 그대로 복원되게):
#   1. auth.users · auth.identities 데이터만 (회원 계정 — public 표들이 auth.users를 참조하므로 먼저)
#   2. public 스키마 전체 (구조 + 데이터 + RLS 정책 + 권한, 소유자 제외)
#   3. auth 표에 걸린 우리 트리거(on_auth_user_created 등) 다시 만드는 SQL — public 덤프에는 안 들어가서 따로 적는다
#   4. Storage 버킷 설정 줄 + storage.objects 권한 정책 (023·062·064에서 만든 것, public 덤프에 안 들어감)
#   5. pg_cron 작업 목록(주석, 복원 뒤 다시 등록용)
# 안 담는 것: auth의 세션·리프레시 토큰 등(민감·복원 불필요), Storage 파일(이미지), Vault 비밀 값, Supabase가 관리하는 다른 스키마
#
# 비밀 값: 접속 문자열은 환경변수 SUPABASE_DB_URL에서만 읽는다. 화면·로그·파일·명령줄 인자에 쓰지 않는다
#   (도커에는 PGPASSWORD 등을 "이름만" 넘겨 환경으로 전달 — ps에 보이지 않음).
# 운영 DB에는 읽기만: pg_dump는 READ ONLY 트랜잭션으로 읽고, 요약 조회도 BEGIN READ ONLY 안에서만 한다.
set -euo pipefail
umask 077

PROJECT_REF="hpwkidwtxojlsexglvjp"
IMAGE="${PG_DUMP_IMAGE:-postgres:17-alpine}"   # pg_dump는 서버보다 같거나 새 버전이어야 한다 (Supabase가 18로 올리면 postgres:18-alpine)
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${DB_BACKUP_DIR:-$ROOT/backups}"

usage() {
  cat <<'EOF'
사용법: bash scripts/db-backup.sh

환경변수 SUPABASE_DB_URL 에 운영 DB 접속 문자열이 있어야 합니다 (값은 화면·파일에 남지 않습니다).
  - Supabase 대시보드 → 프로젝트 → 상단 [Connect] → "Session pooler" 의 URI (포트 5432)
    예: postgresql://postgres.<프로젝트ID>:[비밀번호]@aws-0-<지역>.pooler.supabase.com:5432/postgres
    (Direct connection 주소는 IPv6 전용이라 Codespaces에서 안 될 수 있고, Transaction pooler(6543)는 pg_dump에 맞지 않습니다)
  - Codespaces 비밀 값으로 저장: GitHub → Settings → Codespaces → Secrets → New secret
    이름 SUPABASE_DB_URL, 값 = 위 URI, Repository access = 이 저장소 → 코드스페이스를 다시 시작(Rebuild 아님, Stop 후 Start)
  - 한 번만 쓰려면(기록 안 남게): read -rs SUPABASE_DB_URL && export SUPABASE_DB_URL && bash scripts/db-backup.sh
자세한 내용: docs/backup-restore.md
EOF
}

if [ -z "${SUPABASE_DB_URL:-}" ]; then
  echo "SUPABASE_DB_URL 이 없습니다. 백업하지 않고 끝냅니다." >&2
  usage >&2
  exit 2
fi

# 접속 문자열 → PG* 환경변수 (비밀번호는 출력하지 않는다). 프로젝트 ID가 다르면 멈춘다(엉뚱한 DB 방지)
parsed="$(python3 - <<'PY'
import os, sys, shlex
from urllib.parse import urlsplit, unquote
u = urlsplit(os.environ["SUPABASE_DB_URL"].strip())
if u.scheme not in ("postgres", "postgresql") or not u.hostname or not u.username:
    print("ERR 접속 문자열 형식이 아닙니다 (postgresql://사용자:비밀번호@호스트:포트/DB)"); sys.exit(0)
port = u.port or 5432
vals = {
    "PGHOST": u.hostname, "PGPORT": str(port), "PGUSER": unquote(u.username),
    "PGPASSWORD": unquote(u.password or ""), "PGDATABASE": (u.path.lstrip("/") or "postgres"),
}
for k, v in vals.items():
    print(f"export {k}={shlex.quote(v)}")
PY
)"
case "$parsed" in ERR*) echo "${parsed#ERR }. 백업하지 않고 끝냅니다." >&2; exit 2 ;; esac
eval "$parsed"
unset parsed
export PGSSLMODE="${PGSSLMODE:-require}" PGAPPNAME="db-backup-readonly" PGCONNECT_TIMEOUT=15
if [ "${DB_BACKUP_SKIP_REF_CHECK:-}" != "1" ]; then   # 로컬 시험용으로만 끈다 (SPEC 6-197)
  case "$PGUSER@$PGHOST" in
    *"$PROJECT_REF"*) ;;
    *) echo "접속 문자열이 운영 프로젝트($PROJECT_REF)가 아닙니다 (호스트 $PGHOST). 백업하지 않고 끝냅니다." >&2; exit 2 ;;
  esac
  if [ "$PGPORT" = "6543" ]; then
    echo "포트 6543(Transaction pooler)은 pg_dump에 맞지 않습니다. Session pooler(5432) 주소를 써 주세요. 백업하지 않고 끝냅니다." >&2; exit 2
  fi
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "docker가 없습니다 (pg_dump를 도커 이미지 $IMAGE 로 돌립니다). 백업하지 않고 끝냅니다." >&2
  exit 3
fi

run() {  # 도커 안에서 실행. 접속 정보는 환경변수 이름만 넘긴다(값은 명령줄에 안 나옴)
  docker run --rm -i --network host \
    -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE -e PGAPPNAME -e PGCONNECT_TIMEOUT \
    "$IMAGE" "$@"
}
ro_query() {  # 읽기 전용 트랜잭션 안에서만 조회. 탭으로 나뉜 줄을 돌려준다
  run psql -X -q -At -F $'\t' -v ON_ERROR_STOP=1 -c "begin transaction read only; set local search_path = ''; $1; commit;"
}

portable() {  # 복원이 걸리지 않게: pg_dump 17의 transaction_timeout 줄은 Postgres 16 이하에 복원할 때 오류라 뺀다 (뜻 없는 기본값 0)
  # 새 Supabase 프로젝트에는 public 스키마가 이미 있으므로 CREATE SCHEMA public 은 IF NOT EXISTS 로
  sed -e '/^SET transaction_timeout = 0;$/d' -e 's/^CREATE SCHEMA public;$/CREATE SCHEMA IF NOT EXISTS public;/'
}

mkdir -p "$OUT_DIR"
chmod 700 "$OUT_DIR"
stamp="$(date +%F)"
out="$OUT_DIR/$stamp.sql.gz"
[ -e "$out" ] && out="$OUT_DIR/$stamp-$(date +%H%M%S).sql.gz"
tmp="$out.part"
trap 'rm -f "$tmp"' EXIT

echo "백업 시작: $PGHOST (DB $PGDATABASE, 읽기 전용) → $out"
server="$(ro_query "show server_version")"
echo "서버 Postgres $server · pg_dump $(run pg_dump --version | awk '{print $3}')"

{
  printf -- '-- 탑신병자 운영 DB 백업 %s (서버 Postgres %s). 복원: docs/backup-restore.md\n' "$(date -u +%FT%TZ)" "$server"
  printf -- '-- 1) auth.users · auth.identities 데이터 (회원 계정). 세션·토큰 표는 넣지 않음\n'
  run pg_dump --data-only --no-owner --no-privileges --table=auth.users --table=auth.identities | portable
  printf -- '\n-- 2) public 스키마 전체 (구조 + 데이터 + RLS 정책 + 권한, 소유자 제외)\n'
  run pg_dump --schema=public --no-owner | portable
  printf -- '\n-- 3) auth 표에 걸린 우리 트리거 (public 덤프에 안 들어감 — 복원 뒤 회원가입 시 프로필 자동 생성 등에 필요)\n'
  ro_query "select pg_get_triggerdef(t.oid) || ';' from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace where n.nspname = 'auth' and not t.tgisinternal and pn.nspname = 'public' order by t.tgname" \
    | sed -e 's/^CREATE TRIGGER /CREATE OR REPLACE TRIGGER /'
  printf -- '\n-- 4) Storage 버킷 설정(storage.buckets 줄)과 storage.objects 권한 정책 — 파일(이미지) 자체는 없음\n'
  run pg_dump --data-only --no-owner --no-privileges --table=storage.buckets | portable
  ro_query "select format('DROP POLICY IF EXISTS %I ON storage.objects; CREATE POLICY %I ON storage.objects AS %s FOR %s TO %s%s%s;', policyname, policyname, permissive, cmd, array_to_string(roles, ', '), coalesce(' USING (' || qual || ')', ''), coalesce(' WITH CHECK (' || with_check || ')', '')) from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects' order by policyname"
  printf -- '\n-- 5) pg_cron 작업 (참고용 주석 — 복원한 프로젝트에서 필요하면 select cron.schedule(이름, 주기, 명령) 으로 다시 등록)\n'
  ro_query "select jobname, schedule, replace(command, E'\n', ' ') from cron.job order by jobname" 2>/dev/null | sed -e 's/^/-- cron: /' || printf -- '-- (pg_cron 목록을 읽지 못함)\n'
} | gzip -9 > "$tmp"

# 정상 백업 확인: 크기 + 표별 행 수 (파일에서 COPY 줄 수를 센다 — DB에 다시 묻지 않음)
python3 - "$tmp" <<'PY'
import gzip, re, sys
counts, cur, n = {}, None, 0
start = re.compile(r'^COPY ([\w."]+) ')
with gzip.open(sys.argv[1], 'rt', encoding='utf-8', errors='replace') as f:
    for line in f:
        if cur is None:
            m = start.match(line)
            if m: cur, n = m.group(1).replace('"', ''), 0
        elif line.rstrip('\n') == '\\.':
            counts[cur] = n; cur = None
        else:
            n += 1
if not any(k.startswith('public.') for k in counts):
    print('!! public 표 데이터가 하나도 없습니다 — 백업이 잘못됐을 수 있습니다'); sys.exit(1)
w = max(len(k) for k in counts)
print(f"표별 행 수 ({len(counts)}개 표, 합계 {sum(counts.values()):,}줄)")
for k in sorted(counts):
    print(f"  {k:<{w}}  {counts[k]:>8,}")
PY
mv "$tmp" "$out"
chmod 600 "$out"
trap - EXIT
echo "파일: $out ($(du -h "$out" | cut -f1), 권한 $(stat -c %a "$out"))"

echo "Storage(이미지 파일, 이 백업에 안 들어감) 현황 — 읽기만:"
ro_query "select b.id, b.public, count(o.id), coalesce(sum((o.metadata->>'size')::bigint), 0) from storage.buckets b left join storage.objects o on o.bucket_id = b.id group by b.id, b.public order by b.id" \
  | awk -F'\t' '{ printf "  %-16s 공개=%s  파일 %s개  %.1f MB\n", $1, $2, $3, $4/1048576 }' || echo "  (Storage 현황을 읽지 못함)"
echo "끝. 백업 파일에는 회원 개인정보가 있습니다 — 저장소에 올리거나 공유하지 마세요."
