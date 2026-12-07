# Music Gathering · 프로그램 신청 사이트

포스터 카드 목록 → 카드 클릭 → 신청폼. 관리자 페이지(`/admin`)에서 프로그램, 신청자, 운영진 소개, 상단 메뉴를 관리합니다.

- 서버: Node.js + Express (Vercel에 그대로 배포)
- 데이터: Supabase (Postgres 테이블 + 이미지 저장소)

---

## 1. Supabase 준비 (5분)

1. https://supabase.com 에서 GitHub로 가입 → **New project**
   - Name: `music-gathering`, Region: **Northeast Asia (Seoul)**, DB 비밀번호는 따로 적어 두기
2. 프로젝트가 만들어지면 왼쪽 메뉴 **SQL Editor** → **New query**
3. 이 저장소의 [`supabase/schema.sql`](supabase/schema.sql) 내용을 전부 붙여넣고 **Run**
   - 테이블 3개(programs, applications, settings), 신청 처리 함수, 이미지 저장소(`uploads` 버킷), 샘플 프로그램 4개가 만들어져요.
4. **Project Settings → API Keys**(또는 **Data API**)에서 두 값을 확인해 두세요.
   - **Project URL** (예: `https://abcd1234.supabase.co`)
   - **service_role** 키 (secret). 이 키는 절대 공개하거나 채팅에 붙여넣지 마세요.

## 2. Vercel 배포 (5분)

1. https://vercel.com 에서 GitHub로 가입 → **Add New → Project**
2. `Music-Gathering` 저장소 **Import** (안 보이면 *Adjust GitHub App Permissions*에서 저장소 허용)
3. Framework는 자동으로 **Express**로 잡혀요. 그대로 두고 **Environment Variables**에 4개 입력:

| 이름 | 값 |
| --- | --- |
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service_role 키 |
| `SESSION_SECRET` | 아무 긴 랜덤 문자열 (예: 비밀번호 생성기로 40자) |
| `ADMIN_PASSWORD` | 관리자 첫 비밀번호 |

4. **Deploy** → 끝나면 `https://music-gathering-xxx.vercel.app` 주소가 생겨요.
   - 신청 페이지: `/`  ·  운영진 소개: `/about`  ·  관리자: `/admin`
5. 관리자에 `ADMIN_PASSWORD`로 로그인한 뒤 **사이트 설정 → 비밀번호 변경**에서 바꿔 두세요. (바꾼 뒤에는 새 비밀번호가 Supabase에 저장되어 쓰여요.)

이후로는 GitHub `main`에 push할 때마다 Vercel이 자동으로 다시 배포해요.
환경변수를 나중에 바꿨다면 Vercel **Deployments → Redeploy**를 한 번 눌러 주세요.

## 3. 내 PC에서 실행 (선택)

Node.js 22 이상 필요.

```bash
npm install
copy .env.example .env      # Mac/Linux: cp .env.example .env
# .env 파일을 열어 Supabase 값과 비밀번호 입력
npm start
```

→ http://localhost:3000 (같은 Supabase 데이터를 사용해요)

## 관리자 페이지에서 할 수 있는 것

- **프로그램**: 추가·수정·삭제, 포스터 이미지(4MB 이하, 없으면 배경색 + 제목으로 자동 포스터), 정원, 추가 질문 1개, 신청 받기/마감 버튼, 목록 노출/숨김
- **신청자**: 목록 보기, 삭제, 엑셀(CSV) 다운로드 (한글 안 깨짐). 정원은 동시에 신청해도 넘치지 않게 DB에서 확인해요.
- **운영진 소개** (`/about`): 사진 + 제목 + 설명 + 버튼 블록을 추가·순서 변경·삭제
- **사이트 설정**: 로고 문구, 제목, 안내 문구, 상단 메뉴(운영진 소개 / 프로그램 소개 → 메인 목록 / Instagram / Youtube 링크, 보이기·숨기기, 추가 메뉴), 비밀번호 변경

## 파일 구조

```
server.js             서버 + API (Express, Supabase 사용)
vercel.json           Vercel 주소 설정 (/about, /admin 등)
supabase/schema.sql   Supabase에 한 번 실행할 SQL
public/               화면 (index 목록, program 신청폼, page 운영진 소개, admin 관리자)
.env.example          로컬 실행용 환경변수 예시
```

## 보안 메모

- Supabase 테이블은 RLS가 켜져 있고 정책이 없어서, 브라우저에서 직접은 접근할 수 없고 서버(service_role 키)만 읽고 쓸 수 있어요.
- `.env` 파일과 service_role 키는 GitHub에 올리지 마세요 (`.gitignore`에 포함됨).
