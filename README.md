# KKIRI the plug

KKIRI AI 스튜디오 + 릴리즈·발매 + 커뮤니티를 한 곳에 모은 통합 웹 허브. 곡을 만들고, 숫자로 진단하고, 유통 규격에 맞게 다듬고, 발매 서류까지 한 곳에서 끝내는 게 목표다.

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=flat-square&logo=supabase&logoColor=white)

## 프로젝트 개요

- **뭐 하는 서비스인가:** 스튜디오 5탭 + 릴리즈 준비 + 커뮤니티 + 차트 + 전역 플레이어를 묶은 웹 허브
- **왜 새로 만들었나:** KKIRIAI 앱 v1.5가 Play 심사(2026-12-05 제출)에 들어간 뒤 앱을 동결하고, 새 개발을 웹에서 이어가려고 만든 레포
- **구조상 한 가지:** 이 레포에는 DSP·ML 코드가 없다. 무거운 연산은 KKIRIAI 백엔드를 호출한다. 여기는 허브 UI + 릴리즈 컴파일러 + 경제·커뮤니티·차트다
- **돈:** 결제 없음. 조개는 출석·미션으로만 얻는다

## 개발 기간 · 팀

| 구분 | 내용 |
|---|---|
| 개발 기간 | 2026-12-10 ~ 2026-12-11 (2일 집중 개발) |
| 커밋 | 29개 |
| 개발 인원 | 1인 개발 (kkiri722) |
| 형태 | 개인 프로젝트, KKIRIAI의 연장선 |

## 링크

| 항목 | 링크 |
|---|---|
| 서비스 | https://www.kkiriplug.com/ |
| KKIRIAI 앱 | https://kkiri-ai.netlify.app/ |
| AI 백엔드 | https://kkiri722-kkiri722-hit-backend.hf.space |
| 레포 | https://github.com/kkiri722/total_kkiri (public) |

## 주요 기능

| 영역 | 설명 |
|---|---|
| 홈 | 실시간 차트 TOP 30 (KR / GLOBAL), 최근 분석·릴리즈, 오늘의 미션 |
| 스튜디오 5탭 | 1곡 분석 · AI 마스터링 · 타이틀 선정 · 앨범 커버 · 라임 체커 |
| 릴리즈·발매 | 4단계 유통 준비 — 자료 투입 → 확인 → 문서 검수 → 내보내기 |
| 커뮤니티 | 뮤지션 게시판 (DAW / AI / 협업), 피드백·쇼케이스 |
| 플레이어 | 전역 플레이어 (차트 미리듣기, 스튜디오, 마스터링, 커뮤니티) |
| 경제 | 데일리 패스 + 출석·미션 조개 (상한 20개, 30일 만료) |

## 기술 스택

| 분류 | 기술 |
|---|---|
| Frontend | React 19, Vite 6, TypeScript 5.8 (strict), Tailwind CSS 4, react-router-dom 7 |
| Frontend 라이브러리 | Supabase JS, wavesurfer.js, @tanstack/react-table, docx-preview, jspdf, jszip |
| Backend | Python 3.11, FastAPI, Uvicorn, Pydantic v2, httpx, RapidFuzz |
| DB / 인증 | Supabase (PostgreSQL + Auth) |
| 차트 데이터 | Apple Music RSS (KR·US Top 50) + iTunes Lookup (30초 미리듣기) |
| 릴리즈 LLM | Gemini (규칙 파서 우선, 조건 충족 시에만 에스컬레이션), OpenAI 폴백 |
| 배포 | Cloudflare Pages (프론트), Hugging Face Spaces (백엔드), GitHub Actions |

## 시스템 아키텍처

```
[브라우저 — React 19 + TypeScript]
        │
        ├──→ [Hub 백엔드 — FastAPI] 릴리즈 컴파일러, 경제, 인증
        ├──→ [KKIRIAI 백엔드 — HF Space] 분석·마스터링·커버·라임
        └──→ [Supabase] user / wallet / history / hub_* / community_*
```

| 구성 요소 | 역할 |
|---|---|
| React 허브 | 홈, 스튜디오, 릴리즈, 커뮤니티, 플레이어 |
| Hub 백엔드 | 릴리즈 컴파일러, 조개·데일리 패스, 커뮤니티 API |
| KKIRIAI 백엔드 | 무거운 ML/DSP 연산 (이 레포 밖) |
| Supabase | 계정, 조개 원장, 커뮤니티 데이터. 기존 테이블은 손대지 않고 `hub_*`·`community_*`로만 추가 |

## 주요 구현

### 1. 릴리즈 컴파일러

유통사에 낼 서류를 만드는 백엔드. 메모를 넣으면 규칙 파서가 먼저 읽고, 애매할 때만 LLM으로 넘긴다.

방어는 겹겹이 해뒀다. 입력은 sanitizer가 먼저 정리하고, QA 엔진이 반려 사유가 될 항목을 제출 전에 잡아낸다. 값이 애매하면 precision gate가 통과시키지 않고 사람 확인으로 돌린다. 자주 못 본 양식이나 자료가 들어오면 마지막 방어선으로 LLM이 읽어내되, 규칙 파서가 확신하는 값은 LLM이 덮지 못하게 했다.

- OOXML 직접 패치로 DOCX·XLSX 서식을 그대로 유지한다 (openpyxl 재직렬화는 서식이 깨진다)
- DDEX ERN 4.3, 프리셋 6종 (기본값 sony_kr), 39개 QA 규칙
- 내보내기: XLSX / DOCX / CSV / ZIP / DDEX / 로열티 시드 CSV

### 2. 조개·데일리 패스 경제

결제는 없다. 조개는 출석과 미션으로만 얻는다.

| 규칙 | 내용 |
|---|---|
| 상한 | 20개 하드 캡 |
| 만료 | 30일, 먼저 만료되는 로트부터 차감 (FIFO) |
| 데일리 패스 | KST 자정 리셋 |
| 미션 6종 | 출석, 1곡 분석, 라임, 커뮤니티, 릴리즈 검수, 데일리 퀴즈 — 각 +1개, 일 1회 |
| 연속 출석 | 3일 +2개, 7일 +4개 |
| 비용 | 마스터링 추가 2개, Deep Coach 추가 3개, 타이틀 3개, 커버 5개 (1일 1장) |
| 무료 한도 | 1곡 분석 10회/일, 마스터링 1회/일, Deep Coach 1회/일 (최대 3회), 커버 1회/일 |

### 3. 실시간 차트 TOP 30

Apple Music KR·Global Top 50 RSS를 가져와 30개로 자르고, 아트워크를 키우고, iTunes Lookup으로 30초 미리듣기를 붙여 JSON으로 저장한다. GitHub Actions cron이 KST 06:00·18:00에 돌리고, 바뀐 게 있을 때만 커밋한다.

### 4. 커뮤니티 안전장치

- 신고 3건이 쌓이면 DB 트리거가 자동으로 블라인드 처리한다
- 유저 차단, 최초 1회 UGC 동의, 원본 WAV 호스팅 없음
- 스튜디오에서 만든 음원·커버·가사는 브라우저 메모리에서 릴리즈로 넘긴다. 서버에 원본을 올리지 않는다

### 5. 7계층 방어

Tier 0 무제한(릴리즈 검수, 라임, 차트)부터 Tier 2(JWT + Turnstile + 조개 차감 + 일일 서킷브레이커)까지. Gemini 일일 상한은 $1.00, 80%에서 degrade, 100%에서 hard-cut. 로그인 5회 실패 시 600초 잠금. 커버 생성에 실패하면 조개를 바로 환불한다.

## 트러블슈팅

### 1. "300 Cap" 폐기

**문제:** 초안에는 조개 상한이 300개였다. 쌓아두기만 하면 되는 구조라, 어뷰징에도 취약하고 경제 설계 의미도 없었다.
**시도:** 상한을 20개로 낮추고, 30일 만료(FIFO)를 붙였다.
**해결:** `MAX_MISSION_SHELLS = 20`, DB CHECK 제약까지 걸었다. 로트별로 만료일을 관리한다.
**결과:** 조개가 "쌓는 재화"가 아니라 "쓰는 재화"가 됐다. 매일 들어와서 쓰는 구조다.

### 2. openpyxl 재직렬화 서식 유실

**문제:** openpyxl로 유통 서식을 열어서 다시 저장하면 원본 서식이 깨졌다. 유통사는 서식 그대로 받길 원한다.
**시도:** OOXML ZIP을 직접 패치하는 방식을 조사했다. Melon MLB, Apple Music Style Guide, Spotify, RIAK, DDEX ERN 4.3 기준을 정리했다.
**해결:** `ooxml_patcher.py`로 원본 파일을 직접 고치는 컴파일러를 만들었다. 39개 QA 규칙을 붙였다.
**결과:** 서식은 그대로, 내용만 바뀐 문서를 내보낼 수 있게 됐다.

### 3. 미발매 음원 유출 우려

**문제:** 릴리즈 준비 과정에서 음원·가사를 서버에 올리는 건, 미발매 곡을 다루는 서비스에서 가장 조심해야 할 부분이었다.
**시도:** 브라우저 평면과 서버 평면을 나눴다. 브라우저에서는 바이너리 헤더 파서, WASM ebur128, 온디바이스 OCR로 처리한다.
**해결:** 스튜디오 결과물은 브라우저 메모리에서 릴리즈로 바로 넘긴다. 서버 전송 없음.
**결과:** 원본은 사용자 기기 밖으로 나가지 않는다. 서버는 문서만 만든다.

### 4. 비사업자 수익화 — 결제 없이 굴리기

**문제:** 사업자 등록을 할 수 없는 상태라 결제를 받을 수 없는데, API 비용은 계속 나가고 어뷰징도 막아야 했다.
**시도:** 3트랙 하이브리드를 설계했다. 무료 경량 체험 + 보상형 광고·오퍼월 기반 조개 자가조달 + BYOK(본인 키 입력).
**해결:** 조개 1개 = 1원 기준, 조개당 허용 API 원가 상한 0.70원. 일일 무료 지갑과 적립 지갑을 분리했다. Gemini 2027-01-01 요금 2배 인상도 반영했다.
**결과:** 아직 계획 단계라 구현은 안 했다. 방향만 정해두고, 지금은 출석·미션 경제로만 굴린다.

### 5. 스튜디오 → 릴리즈 핸드오프

**문제:** 스튜디오에서 만든 마스터링 음원과 커버를 릴리즈 단계로 넘길 때, 중간 서버를 거치면 원본이 서버에 남는다.
**시도:** `StudioPipelineContext`로 브라우저 메모리에서 직접 넘기는 방식을 택했다.
**해결:** 서버 전송 없이 1단계로 바로 들어간다.
**결과:** 핸드오프는 되는데 원본은 기기에만 남는다.

### 6. 심사 중 동결, 개발은 멈출 수 없어서

**문제:** KKIRIAI v1.5가 Play 심사(2026-12-05 제출)에 들어가면서 앱 레포를 건드릴 수 없게 됐다. 그렇다고 개발을 멈출 수는 없었다.
**시도:** 통합 웹서비스를 별도 레포(total_kkiri)로 분리했다. 기존 테이블은 손대지 않고 `hub_*`·`community_*`로만 추가하는 Additive Only 원칙을 세웠다.
**해결:** 2일 만에 21개 커밋으로 허브, 스튜디오, 릴리즈, 커뮤니티, 경제를 올렸다.
**결과:** 심사 결과와 상관없이 웹 개발은 계속된다. 통과하면 스토어 자산 유지, 리젝이면 웹 중심으로 전환한다.

## 로컬 실행 방법

```bash
git clone https://github.com/kkiri722/total_kkiri.git
cd total_kkiri

# 백엔드
cd backend
uvicorn app.main:app --reload --port 8000

# 프론트엔드 (별도 터미널)
cd frontend
npm install
npm run dev   # http://127.0.0.1:5173, /api·/health를 8000으로 프록시
```

`.env`는 레포에 없다. `backend/.env.example`을 복사해서 Supabase URL·키를 채워야 한다.

## 로드맵

- **Phase A (진행 중):** Play v1.5.0 심사 기간. 새 개발은 이 레포에서만
- **Phase B (심사 종료 직후):** 단일 통합 레포로 전환. `VITE_APP_MODE=standalone-ai` 이중 배포, AI 백엔드 이관
- **홈 대시보드 고도화:** TREND LAB 차트 브리핑, 내 작업·발매 현황, 커뮤니티 핫 피드백
- **커뮤니티 쇼케이스 보드:** 점수 카드 + 30초 하이라이트 공유, 협업·크레딧 매칭

## 개발 과정 상세

숫자 뒤에 있는 과정 — 커밋별 변경, 설계 보고서, 수익화 청사진은 [`docs/DEVELOPMENT_NOTES.md`](docs/DEVELOPMENT_NOTES.md)에 따로 정리해뒀다. README는 훑어보는 용도, 이 문서는 깊게 보는 용도다.
