# KKIRI 통합 웹(`KKIRI the plug`) & 단독 앱(`KKIRI AI`) 통합·분리 관리 가이드

> **기준일:** 2026-12-10  
> **저장소:** `https://github.com/kkiri722/total_kkiri` (`Private` · 단일 통합 모노레포)  
> **목적:** 1인 개발자가 같은 코드를 두 번 수정하지 않으면서도, **통합 웹서비스(`KKIRI the plug`)**와 **단독 앱(`KKIRI AI` TWA/웹)**을 안전하게 분리 배포·운영하기 위한 아키텍처 기준서입니다.

---

## 1. 시기별 저장소 운영 원칙 (이중 작업 방지)

| 시기 | `kkiri722/KKIRIAI` (구 레포) | `kkiri722/kkirianr` (구 레포) | `kkiri722/total_kkiri` (메인 레포) |
| :--- | :--- | :--- | :--- |
| **Phase A: Google Play v1.5.0 심사 기간** *(현재)* | **완전 Freeze (수정/푸시 금지)** *(심사·라이브 보호)* | 보관(Archive) | **모든 신규 개발은 여기 1곳에서만 진행** |
| **Phase B: Play 심사 종료 직후** *(최종)* | 보관(Archive) | 보관(Archive) | **단일 통합 레포 (Single Source of Truth)** |

- **현재(Phase A) 절대 규칙:** `KKIRIAI` 레포, `kkiri-ai.netlify.app`, `KKIRI722/kkiri722-hit-backend.hf.space`, Play Console 제출 번들은 건드리지 않습니다.

---

## 2. 단일 레포 + 이중 배포 구조 (Phase B 전환 목표)

코드는 `total_kkiri` **1개 레포**에서만 관리하고, **프론트엔드는 환경변수 1줄로 2개 앱을 동시 운영**, **백엔드는 무거운 ML/오디오 연산과 경량 허브/유통 연산을 물리적으로 분리**합니다.

```text
total_kkiri/  (단일 GitHub 레포)
├── frontend/                  ──▶ 1개 코드베이스로 2개 배포 지원
│   ├── VITE_APP_MODE=hub      ──▶ KKIRI the plug 통합웹 (Cloudflare Pages)
│   │                              홈 · 스튜디오 · 릴리즈 · 커뮤니티 · 마이페이지
│   └── VITE_APP_MODE=standalone-ai  (Phase B 도입 예정)
│                              ──▶ KKIRI AI 단독 앱 / TWA (사이드바·릴리즈 제외 순수 스튜디오)
│
├── backend/                   ──▶ 경량 Hub + Plug FastAPI (Render / Workers)
│                                  릴리즈 컴파일 · 3분 데일리 퀴즈 · 출석/조개 · 7계층 API 방어
│
├── backend-ai/ (Phase B 이관) ──▶ 무거운 ML/DSP FastAPI (기존 HF Spaces 유지)
│                                  .github/workflows/sync-hf.yml로 backend-ai/** 변경 시만 자동 동기화
│                                  ⚠️ 2026.07~ 신규 Docker Space 유료화: 기존 Space 절대 삭제/재생성 금지
│
└── supabase/migrations/       ──▶ 멱등 확장 SQL (라이브 KKIRIAI 테이블 무파손)
```

---

## 3. 프론트엔드 충돌 방지 & 독립 수정 규칙

1. **Tailwind CSS v4 + 레거시 CSS 완전 격리**
   - 전역 리셋(`*`, `html`, `body`, `#root`)은 `frontend/src/styles/index.css`의 `@layer base` 한 곳에만 둡니다.
   - `KKIRIAI`의 기존 CSS(`frontend/src/styles/ai-legacy.css`)는 unlayered 전역 리셋을 제거하고 `.kkiri-ai-scope { ... }` 내부로 스코프 격리해 Tailwind v4 유틸리티(`p-*`, `m-*`)와 절대 충돌하지 않습니다.
2. **TypeScript / JSX 점진 공존**
   - `tsconfig.app.json`에서 `"allowJs": true`, `"checkJs": false`, `"strict": true`를 유지해 `features/studio/`(JS/JSX)와 `features/release/`, `home/`, `community/`, `mypage/`(Strict TSX)가 에러 없이 공존합니다.
3. **변경 영향 범위 분리 (`VITE_APP_MODE` 도입 후 기준)**
   - **스튜디오 공통 수정**(`features/studio/**`): 1번 수정 → 통합웹 + 단독 앱 **동시 반영**.
   - **통합웹 전용 수정**(`features/home/**`, `features/release/**`, `features/community/**`, `shared/layout/HubShell.tsx`): 단독 앱 영향 `0%`.
   - **단독 앱 전용 수정**(`standalone-ai` 엔트리 / TWA `assetlinks` · `playBilling`): 통합웹 영향 `0%`.
4. **백엔드 URL 환경변수 분리**
   - `VITE_API_BASE_URL`: 통합 Hub/Release 경량 백엔드 (`total_kkiri/backend`)
   - `VITE_AI_API_BASE_URL`: 무거운 AI/DSP/커버 백엔드 (`hf.space` 또는 로컬 AI 서버)

---

## 4. 통합 로그인(Supabase) & 데이터 안전 원칙

- **단일 Supabase 프로젝트 공유:** `KKIRI AI`와 `KKIRI the plug`는 동일한 `user_id`, 조개 잔액(`user_wallets`), 분석 기록(`analysis_history`)을 공유합니다.
- **기존 테이블 무변경 (Additive Only):** `user_wallets`, `attendance_logs`, `analysis_history`, `shell_purchases`, `shell_usage_logs`, `launch_bonus_claims`의 스키마·기존 RPC는 수정하지 않습니다.
- **신규 테이블 분리 & 탈퇴 파기:** `supabase/migrations/001_hub_extension_schema.sql`의 모든 신규 테이블(`hub_*`, `community_*`)은 `CREATE TABLE IF NOT EXISTS` 멱등 SQL과 `ON DELETE CASCADE`로 작성해 회원 탈퇴 정책 및 라이브 앱 호환성을 보장합니다.
- **Redirect URL 추가 규칙:** Supabase Auth 및 Google Cloud OAuth 설정에서 기존 `https://kkiri-ai.netlify.app/**`는 절대 삭제하지 말고, 통합웹 로컬/프로덕션 도메인만 **추가**합니다.
- **양방향 로그인/로그아웃 확인 팝업:** 스튜디오 내부 또는 통합웹 상단바에서 로그인/로그아웃 시 양쪽 계정이 함께 연동됨을 안내하는 확인 모달을 거쳐 사용자 혼선을 방지합니다.

---

## 5. 스튜디오 ↔ 릴리즈 파이프라인 & 비사업자 컴플라이언스

- **원클릭 로컬 핸드오프 (`StudioPipelineContext`):** 마스터링 완성 음원(`MasteringStudio`), 3000×3000 PNG 커버(`AlbumCoverStudio`), 가사(`RhymeChecker`)를 외부 서버 전송 없이 브라우저 메모리에서 `릴리즈 · 발매` 1단계로 즉시 전달합니다.
- **비사업자 매출 0원 운영:** `VITE_BILLING_ENABLED=false` 기본값으로 결제·광고·후원 UI를 숨기며, 무료 일일 패스(KST 자정 소멸) + 출석·활동 조개(`300 Cap`) + Zero-API 3분 워밍업 퀴즈로 리텐션을 유지합니다.
- **인공지능기본법 & UGC 안전장치:**
  - 생성형 AI 고지 및 `Iptc4xmpExt:DigitalSourceType = trainedAlgorithmicMedia` XMP 메타데이터 주입은 **앨범 커버 스튜디오**에만 배치합니다.
  - 릴리즈 단계에서 AI 트랙 체크 시 **YouTube AI 선언 문구 복사 + CID/Meta RM 비활성화 가드**를 제공합니다.
  - 커뮤니티는 `[DAW]` / `[AI]` / `[협업]` 보드를 분리하고, 원본 WAV 제로 호스팅 · 최초 1회 UGC 동의 · 즉시 신고(3건 자동 블라인드 트리거) · 유저 차단을 기본 탑재합니다.

---

## 6. 다른 PC에서 바로 개발 이어하기

현재 저장소에는 `.env`나 비밀키가 포함되어 있지 않으므로, 새 PC에서 아래 명령어만으로 동일한 개발 환경을 바로 구동할 수 있습니다.

```powershell
git clone https://github.com/kkiri722/total_kkiri.git
cd total_kkiri

# 1) 경량 Hub + Release 백엔드
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# 2) 새 터미널: 통합 프론트엔드
cd ..\frontend
npm install
npm run dev
```

*(커뮤니티 실저장 테스트 전, Supabase SQL Editor에서 `supabase/migrations/001_hub_extension_schema.sql` 1회 실행 필요)*
