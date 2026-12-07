# 프로그램 신청 사이트 (gathering)

포스터 카드 목록 → 카드 클릭 → 신청폼. 관리자 페이지에서 프로그램과 신청자를 관리합니다.
Node.js + Express + 내장 SQLite(node:sqlite)만 사용해서 가볍게 만들었습니다.

## 실행 방법

1. Node.js **22.13 이상** 설치 (https://nodejs.org 에서 LTS 버전)
2. 이 폴더에서:

```bash
npm install
npm start
```

3. 브라우저에서 열기
   - 신청 페이지: http://localhost:3000
   - 관리자 페이지: http://localhost:3000/admin
   - 초기 관리자 비밀번호: `admin1234` → 로그인 후 **사이트 설정 > 비밀번호 변경**에서 꼭 바꿔 주세요.

처음 실행할 때 비밀번호를 정하려면: `ADMIN_PASSWORD=원하는비번 npm start`
(Windows PowerShell: `$env:ADMIN_PASSWORD="원하는비번"; npm start`)
포트 변경: `PORT=8080 npm start`

## 관리자 페이지에서 할 수 있는 것

- **프로그램 추가/수정/삭제**: 제목, 한 줄 소개, 일시, 장소, 정원, 포스터 이미지(없으면 배경색+제목으로 자동 포스터), 상세 설명, 추가 질문 1개
- **신청 받기/마감**: 목록의 `받는 중 / 마감` 버튼 한 번 클릭. 정원이 차면 자동으로 "정원마감"
- **목록 노출/숨김**
- **신청자 보기**, 개별 삭제, **엑셀(CSV) 다운로드** (한글 깨짐 없음)
- **운영진 소개**: `/about` 페이지 내용을 블록(사진 + 제목 + 설명 + 버튼) 단위로 추가·순서 변경·삭제
- **사이트 설정**: 좌상단 로고 문구, 페이지 제목, 안내 문구
  - 상단 메뉴: 운영진 소개(/about) / 프로그램 소개(메인 목록 /) / Instagram / Youtube 이름 바꾸기, 보이기·숨기기
  - Instagram, Youtube 주소 입력 → 메뉴를 누르면 해당 주소가 새 창으로 열림
  - 추가 메뉴(이름 + 링크)
- **비밀번호 변경**

## 파일 구조

```
server.js          서버 + API + DB
public/index.html  목록(포스터 그리드)
public/program.html 상세 + 신청폼
public/page.html   운영진 소개
public/admin.html  관리자
public/style.css, common.js
data/app.db        데이터 (자동 생성, 백업은 이 파일만 복사)
uploads/           업로드한 포스터 이미지
```

## 배포 메모

- 데이터가 파일(`data/`, `uploads/`)에 저장되므로 디스크가 유지되는 서버(VPS, Railway/Render의 볼륨 등)에 올리세요.
- 인터넷에 공개할 때는 HTTPS 뒤에서 실행하세요.
- 처음 실행 시 샘플 프로그램 4개가 들어 있습니다. 관리자 페이지에서 지우면 됩니다.
