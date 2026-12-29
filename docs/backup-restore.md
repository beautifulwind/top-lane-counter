# 운영 DB 백업과 복원 (SPEC 6-197)

무료 요금제에는 Supabase 자동 백업이 없습니다. **일주일에 한 번** 아래 「1. 백업하기」를 직접 돌려 주세요.
백업 파일에는 **회원 개인정보(이메일, 로그인 계정 정보, 글·댓글)** 가 들어 있습니다. 저장소에 올리거나 채팅·메신저로 보내지 마세요.
(`backups/` 폴더와 `*.sql.gz` 파일은 `.gitignore`로 막혀 있어 커밋되지 않습니다.)

---

## 0. 처음 한 번만: 접속 주소를 비밀 값으로 저장

백업 스크립트는 운영 DB 접속 주소(비밀번호 포함)를 **환경변수 `SUPABASE_DB_URL`에서만** 읽습니다. 이 주소는 코드, 설정 파일, 채팅 어디에도 적지 마세요.

### 0-1. 접속 주소 찾기
1. https://supabase.com/dashboard 에 들어가 운영 프로젝트(`hpwkidwtxojlsexglvjp`)를 엽니다.
2. 화면 위쪽 **[Connect]** 버튼을 누릅니다.
3. **Session pooler** 칸의 URI를 복사합니다. 모양은 이렇습니다(포트 **5432**):
   `postgresql://postgres.hpwkidwtxojlsexglvjp:[YOUR-PASSWORD]@aws-0-<지역>.pooler.supabase.com:5432/postgres`
   - `[YOUR-PASSWORD]` 자리에 DB 비밀번호를 넣습니다(대괄호도 지움). 비밀번호를 모르면 대시보드 **Project Settings → Database → Reset database password**로 새로 정할 수 있습니다. 단, 그 비밀번호를 쓰는 다른 곳이 있으면 같이 바꿔야 합니다.
   - 비밀번호에 `@ : / ? #` 같은 글자가 있으면 URL 인코딩해야 합니다(예: `@` → `%40`). 영문·숫자로만 된 비밀번호가 편합니다.
   - **Direct connection** 주소는 IPv6 전용이라 Codespaces에서 연결되지 않을 수 있습니다. **Transaction pooler(6543)** 는 백업에 맞지 않아 스크립트가 거부합니다.

### 0-2. 방법 A (추천): Codespaces 비밀 값으로 저장
1. GitHub 오른쪽 위 프로필 사진 → **Settings** → 왼쪽 **Codespaces**.
2. **Codespaces secrets** → **New secret**.
3. Name: `SUPABASE_DB_URL`, Value: 0-1에서 만든 주소, **Repository access**: `beautifulwind/top-lane-counter`만 선택 → **Add secret**.
4. 이미 열린 코드스페이스는 새 비밀 값을 모릅니다. 코드스페이스를 **Stop** 했다가 다시 **Start** 하세요(github.com/codespaces 목록의 「…」 메뉴). 화면에 "reload" 알림이 뜨면 그걸 눌러도 됩니다.
5. 터미널에서 확인합니다. 값은 출력하지 말고 있는지만 봅니다: `[ -n "$SUPABASE_DB_URL" ] && echo 있음`

> 알아 둘 점: Codespaces 비밀 값은 그 코드스페이스 안의 모든 프로그램이 환경변수로 볼 수 있습니다(터미널, 확장 기능, AI 도구 포함). 그게 싫으면 방법 B를 쓰세요.

### 0-2. 방법 B: 돌릴 때마다 손으로 넣기 (기록 안 남음)
```bash
read -rs SUPABASE_DB_URL && export SUPABASE_DB_URL   # 붙여넣고 Enter (화면에 안 보임)
bash scripts/db-backup.sh
unset SUPABASE_DB_URL
```
`SUPABASE_DB_URL='postgresql://…' bash scripts/db-backup.sh`처럼 한 줄로 쓰면 비밀번호가 터미널 기록(history)에 남으니 쓰지 마세요.

---

## 1. 백업하기 (주 1회)

```bash
bash scripts/db-backup.sh
```

- 결과 파일: `backups/2026-12-29.sql.gz`처럼 그날 날짜 이름입니다(같은 날 또 돌리면 `-시분초`가 붙음). 파일 권한은 본인만 읽기(600)입니다.
- 끝나면 이런 요약이 나옵니다. **public 표 행 수가 평소와 비슷한지** 눈으로 봐 주세요(예: `public.profiles`가 0이면 이상한 것).
  ```
  표별 행 수 (69개 표, 합계 …줄)
    auth.identities   …
    auth.users        …
    public.posts      …
  파일: backups/2026-12-29.sql.gz (… , 권한 600)
  Storage(이미지 파일, 이 백업에 안 들어감) 현황 — 읽기만:
    board-media      공개=f  파일 …개  … MB
    profile-photos   공개=f  파일 …개  … MB
  ```
- 운영 DB에는 **읽기만** 합니다. pg_dump는 읽기 전용 트랜잭션으로 읽고, 요약 조회도 읽기 전용 트랜잭션 안에서만 합니다.
- 필요한 것: docker. pg_dump는 도커 이미지 `postgres:17-alpine`으로 돌아가며 처음에 한 번 내려받습니다. 운영 DB가 나중에 Postgres 18이 되면 `PG_DUMP_IMAGE=postgres:18-alpine bash scripts/db-backup.sh`로 돌립니다.
- 끝나는 코드: 0 성공 · 2 접속 주소 없음/형식 틀림/운영 프로젝트 아님/6543 포트 · 3 docker 없음 · 그 밖은 pg_dump 오류. 실패하면 `.part` 임시 파일은 지워집니다.

### 백업 파일 보관
- 코드스페이스를 지우면 `backups/`도 같이 사라집니다. VS Code 왼쪽 탐색기에서 파일을 오른쪽 클릭 → **Download…** 로 내 컴퓨터(가능하면 암호가 걸린 폴더나 외장 저장소)에 옮겨 두세요.
- 4~8주치만 남기고 오래된 것은 지우는 걸 권합니다. 개인정보는 필요한 만큼만 보관해야 합니다.

### 백업에 들어가는 것 / 안 들어가는 것
| 들어감 | 안 들어감 |
|---|---|
| public 스키마 전체: 표 구조, 데이터, 함수, 트리거, RLS 정책, 권한 | Storage **파일**(글 사진, 프로필 사진): DB가 아니라 파일 저장소에 있음 |
| auth.users, auth.identities **데이터**(회원 계정, 로그인 연결) | auth의 세션·리프레시 토큰·MFA 등: 민감하고 복원할 필요 없음(복원하면 모두 다시 로그인) |
| auth.users에 걸린 우리 트리거(가입 때 프로필 자동 생성 등) | Supabase Auth **설정**(카카오·구글 로그인 키, 리디렉션 주소), Edge Functions와 그 비밀 값 |
| Storage 버킷 설정과 `storage.objects` 권한 정책 | Vault 비밀 값(`push_function_url`, `push_webhook_secret`) |
| pg_cron 작업 목록(**주석**으로만, 자동 등록 안 됨) | 그 밖의 Supabase 관리 스키마 |

---

## 2. 새 테스트 프로젝트에 복원해 보기 (연습, 안전)

백업이 진짜로 쓸 수 있는지 가끔(예: 한 달에 한 번) 확인해 보세요. **운영 프로젝트는 전혀 건드리지 않습니다.**

### 2-1. 테스트 프로젝트 만들기
1. Supabase 대시보드 → **New project**. 무료 요금제는 프로젝트를 2개까지 만들 수 있습니다.
2. 이름: `tlc-restore-test` 등. Region은 운영과 같게 둡니다. **Database Password**는 새로 정하고 메모해 둡니다(운영과 다른 비밀번호).
3. 만들어질 때까지 1~2분 기다립니다.
4. **Project Settings → Infrastructure**에서 Postgres 버전을 봅니다. 운영과 같거나 높아야 합니다(새 프로젝트는 보통 더 높음).

### 2-2. 필요한 확장 기능 켜기
테스트 프로젝트 → **Database → Extensions** 에서 다음 두 개를 켭니다(검색창에 이름 입력 → 스위치).
- `pg_cron`: 정리 작업용
- `pg_net`: 휴대폰 알림 호출용. 켜기만 하고 Vault 비밀 값은 넣지 않으면 실제 알림은 나가지 않습니다.

### 2-3. 테스트 프로젝트 접속 주소 넣기
0-1과 같은 방법으로 **테스트 프로젝트의** Session pooler 주소를 복사합니다. 운영 주소와 헷갈리지 않게 **다른 이름**을 씁니다.
```bash
read -rs RESTORE_DB_URL && export RESTORE_DB_URL     # 테스트 프로젝트 주소 붙여넣고 Enter
case "$RESTORE_DB_URL" in *hpwkidwtxojlsexglvjp*) echo "!! 운영 주소입니다. 멈추세요"; unset RESTORE_DB_URL ;; *) echo "테스트 주소 확인" ;; esac
```
"운영 주소입니다"가 나오면 여기서 멈추고 주소를 다시 확인하세요.

### 2-4. 복원 실행
```bash
gunzip -c backups/2026-12-29.sql.gz \
  | docker run --rm -i -e RESTORE_DB_URL postgres:17-alpine \
      sh -c 'psql "$RESTORE_DB_URL" -v ON_ERROR_STOP=1 --single-transaction -q -o /dev/null'
echo "끝 코드: $?"
```
- 파일 이름은 복원할 백업으로 바꿉니다.
- `--single-transaction` 덕분에 중간에 오류가 나면 **아무것도 들어가지 않은 상태로** 되돌아갑니다. 오류 내용을 확인하고 다시 하면 됩니다.
- 끝 코드가 `0`이면 성공입니다. 몇 분 걸릴 수 있습니다.
- 오류가 날 때:
  - `relation "…" already exists`: 테스트 프로젝트가 비어 있지 않습니다. 새 프로젝트를 만들거나(가장 쉬움) 그 프로젝트를 지우고 다시 만드세요.
  - `column "…" of relation "users" does not exist`: Supabase Auth 버전 차이입니다. 드물게 생기며, 이때는 오류 메시지와 함께 물어봐 주세요.
  - `unrecognized configuration parameter`: 테스트 프로젝트 Postgres가 너무 낮은 버전입니다(2-1의 4).

### 2-5. 복원 확인
테스트 프로젝트 대시보드 → **SQL Editor**에서 실행합니다.
```sql
select 'profiles' as 표, count(*) from public.profiles
union all select 'posts', count(*) from public.posts
union all select 'counters', count(*) from public.counters
union all select 'builds', count(*) from public.builds
union all select 'auth.users', count(*) from auth.users;
```
백업할 때 화면에 나온 「표별 행 수」와 같으면 성공입니다. **Table Editor**에서 표를 열어 데이터가 보이는지도 봅니다.
**Storage**에는 버킷 두 개(`board-media`, `profile-photos`)가 생기지만 비어 있습니다. 사진 파일은 백업에 없기 때문입니다.

### 2-6. 끝나면 테스트 프로젝트 지우기
테스트 프로젝트에도 회원 개인정보가 들어 있습니다. 확인이 끝나면 **Project Settings → General → Delete project**로 지우세요.
```bash
unset RESTORE_DB_URL
```
- pg_cron 작업은 일부러 등록하지 않았습니다(백업 파일 끝에 주석으로만 있음). 테스트 프로젝트에서 알림·정리 작업이 돌 필요는 없습니다.
- 테스트 프로젝트에서 로그인까지 해 보려면 Auth 설정(카카오·구글 키, Site URL)을 따로 넣어야 합니다. 연습 목적이면 하지 않아도 됩니다.

---

## 3. ⚠️ 운영 DB에 직접 복원하기: 정말 필요할 때만

> **경고, 꼭 읽으세요.**
> - 운영 DB에 복원하면 **백업한 시점 이후의 모든 변경(새 회원, 글, 댓글, 추천)이 사라집니다.** 되돌릴 수 없습니다.
> - 복원하려면 지금 운영 DB의 public 스키마를 **지워야** 합니다. 명령 하나만 틀려도 서비스 전체가 멈춥니다.
> - 데이터가 일부 망가진 정도라면 전체 복원보다 **테스트 프로젝트에 복원한 뒤 필요한 줄만 골라 옮기는 것**이 훨씬 안전합니다. 먼저 이 방법을 고려하세요.
> - 혼자 하지 말고, 이 문서와 상황을 보여 주며 한 단계씩 같이 확인하면서 진행하세요.

꼭 전체를 되돌려야 할 때의 순서입니다.
1. **지금 상태를 먼저 백업합니다**: `bash scripts/db-backup.sh`. 복원이 잘못돼도 여기로 돌아올 수 있습니다.
2. 사이트에 점검 공지를 띄우고, 그동안 글쓰기가 일어나지 않게 합니다.
3. 2장 순서대로 테스트 프로젝트에 복원해 보고, 그 백업이 정상인지 먼저 확인합니다.
4. 운영 대시보드 SQL Editor에서 기존 데이터를 지웁니다(**되돌릴 수 없음**):
   `drop schema public cascade;` 그리고 `delete from auth.users;` (identities도 같이 지워짐)
5. 2-4의 명령을 **운영 주소**로 실행합니다(`RESTORE_DB_URL`에 운영 Session pooler 주소). 2-3의 운영 주소 확인 줄은 이때만 건너뜁니다.
6. 백업 파일 끝의 `-- cron:` 주석을 보고 `select cron.schedule('이름', '주기', $$명령$$);`로 정리 작업을 다시 등록합니다. 기존 작업이 남아 있으면 `select jobname from cron.job;`으로 먼저 확인합니다.
7. Vault 비밀 값, Auth 설정, Edge Functions는 운영 프로젝트에 그대로 남아 있으니 따로 할 일이 없습니다. 사이트와 앱에서 로그인, 글 목록, 알림을 확인한 뒤 점검 공지를 내립니다.
