# KKIRI the plug — 통합 웹서비스 (total_kkiri)

> **KKIRI AI 스튜디오 + 릴리즈·발매 + 커뮤니티를 한 곳에 모은 통합 웹 허브**
> 
> - 🌐 서비스: **https://www.kkiriplug.com/** (https://kkiriplug.com, 구 주소 https://kkiri-plug.pages.dev/)
> - 📦 레포: `kkiri722/total_kkiri` (private, TypeScript 모노레포)
> - 👤 개발: 대윤 (kkiri722, 1인 개발)
> - 📝 작성 기준: 2026-12-11, 최신 커밋 `1b7b81c` (2026-12-11 13:13 KST) 기준. 2026-12-11 개발 노트북 4종·릴리즈 컴파일러 심층 조사 보고서·수익화 청사진 반영해 갱신했다.

---

## 한눈에 보기

**KKIRI the plug**는 인디 뮤지션·래퍼·프로듀서를 위한 통합 웹서비스다. 곡을 만들고, 숫자로 진단하고, 유통 규격에 맞게 다듬고, 발매 서류까지 한 곳에서 끝내는 것이 목표다.

| 영역 | 내용 |
|---|---|
| 홈 | 실시간 음원 차트 TOP 30 (KR / GLOBAL), 최근 스튜디오 분석, 최근 릴리즈 작업, 소식·업데이트, 오늘의 미션 |
| 스튜디오 (5탭) | 1곡 분석 · AI 마스터링 · 타이틀 선정 · 앨범 커버 · 라임 체커 |
| 릴리즈·발매 (6번째 스튜디오) | 4단계 유통 준비 워크스페이스 — 자료 투입 → 확인 → 문서 검수 → 내보내기 |
| 커뮤니티 | 뮤지션 게시판 (DAW / AI / 협업), 피드백·쇼케이스 |
| 마이·고객지원 | 내 작업·분석 기록, 계정·지원 |
| 플레이어 | 전역 플레이어 (차트 미리듣기·스튜디오·마스터링·커뮤니티 음원) |
| 경제 | 데일리 패스 + 출석·미션 조개 (결제 없음, 상한 20개, 30일 FIFO 만료) |

**중요한 구조적 사실:** 이 레포에는 오디오 DSP·ML 모델 코드가 없다. 1곡 분석·마스터링·타이틀·커버·라임의 무거운 연산은 별도 백엔드인 KKIRIAI의 Hugging Face Space(`https://kkiri722-kkiri722-hit-backend.hf.space`)를 호출한다. 이 레포는 허브 UI + 릴리즈 컴파일러(경량 FastAPI) + 경제·커뮤니티·차트다. 자세한 분석 엔진은 [KKIRIAI README](../KKIRIAI/README.md) 참조.

---

## 발전 과정 타임라인

이 레포는 **KKIRIAI 앱(2026-11-18 시작)의 연장선**이다. KKIRIAI v1.5가 2026-12-05 Google Play 프로덕션 심사에 들어간 뒤, 심사 기간 동안 기존 앱을 동결하고 통합 웹서비스를 새로 만들기 위해 2026-12-10에 만든 레포다. 통합 전략 문서는 `KKIRI_PORTFOLIO_ROADMAP.md`(2026-12-10)와 `KKIRI_UNIFIED_ARCHITECTURE_GUIDE.md`(2026-12-10)에 정리돼 있다.

### 이전 이야기 — KKIRIAI (2026-11-18 ~ 12-10)

- **2026-11-18** — KKIRIAI 첫 커밋. 73,975곡 차트 데이터 기반 CatBoost 히트 예측 + LAION-CLAP 오디오 분석 앱 시작
- **2026-11-21** — v1.1 — 20곡 성장 트래킹·히스토리 아카이브, TWA(`com.kkiriai.app`) Play App Signing
- **2026-11-24~28** — v1.2 — 라임 체커 v3.3, 4탭 스튜디오, 조개 경제 업데이트, EN 현지화
- **2026-12-02** — v1.3/v1.4 — Pro DSP Engine B v2, Deep Coach DAW 처방, 16마디 라임, AI 마스터링 스튜디오 출시, 5탭 개편, Play 인앱결제 스캐폴드
- **2026-12-05** — 백엔드 모듈화, 2-라인 동시성 보호막, 4+6 런칭 보너스, Play 과금 릴리스. 같은 날 v1.5.0 프로덕션 심사 제출 (문서상)
- **2026-12-06** — v1.5 — 새소식 개편, 약관 동기화, `PROJECT_MASTER.md` v1.5.0 정리
- **2026-12-07** — 보수적 장르 마스터링, 24-bit WAV, 계정 삭제, Play Billing UI 분기. 같은 날 ~13:00 KST 프로덕션 재제출 (LAUNCH_CHECKLIST 기준)
- **2026-12-09** — 커버 15조개·6분 제한·믹스 체크리스트, MS Store/Edge 과금 UI 숨김
- **2026-12-10** — KKIRIAI 최신 커밋 `caacdc4` (싱글 마스터 커버 생성, AI XMP 메타데이터) — 이후 심사 기간 동결

### 이 레포 — total_kkiri (2026-12-10 ~ , 21개 커밋, 2일 집중 개발)

- **2026-12-10 17:43** `54dc16f` — **첫 커밋** — KKIRI the plug 통합 웹 허브 초기화 (Steps 1–3)
- **2026-12-10 17:54** `3f84e31` — 통합 아키텍처·레포 관리 가이드 문서 추가
- **2026-12-10 17:58** `0b45844` — 조개 아이콘을 커스텀 KKIRI 조개 SVG로 교체
- **2026-12-10 19:52** `b3aca39` — 스튜디오 패리티 인증 보안, Cloudflare/HF 배포 설정
- **2026-12-10 20:31** `0b2436a` — CI: 바이너리 템플릿 때문에 HF Space 업로드 방식 수정
- **2026-12-10 22:21** `a3be6fb` — 홈 TOP 30 차트, 글로벌 플레이어, 커뮤니티 라운지, 마이페이지 대개편
- **2026-12-10 23:12** `a64e878` — 모바일 UX 개선, 스튜디오 핸드오프, 계정 삭제, 커뮤니티 안전장치
- **2026-12-10 23:20~23:32** `1bb30bb` `fb0b0d1` `2c34526` — 로그인 버튼 중복 제거, 기능 가이드 개편, 탈퇴 버튼 정리 등 UI 다듬기
- **2026-12-11 07:21~07:24** `820e220` `612ea36` — 모바일 브랜드 줄바꿈 방지, 커뮤니티를 토픽 태그 통합 게시판으로 단순화
- **2026-12-11 09:50** `2eba012` — 하이브리드 릴리즈 LLM 에스컬레이션, 스튜디오 폴더탭 허브 UI 통일
- **2026-12-11 10:40** `463f728` — 스튜디오 오디오 재생을 GlobalPlayer로 통합, 홈/커뮤니티 UI 정리
- **2026-12-11 11:09** `8a20590` — **데일리 패스, 미션(20개 상한·FIFO 30일 만료), 관리자 바이패스, 법률 문서 업데이트**
- **2026-12-11 11:19** `94758a7` — JSX 런타임 안전 게이트, ErrorBoundary 격리, 탭 lazy 로딩, 벤더 청크 분리
- **2026-12-11 11:45** `8463203` — `kkiriplug.com` canonical/OG 메타데이터, CORS 기본값 설정
- **2026-12-11 12:19** `9bd5ded` — 기본 표시 이름 KKIRI, 퀴즈를 커뮤니티로 이동, 홈/커뮤니티 UI 다듬기
- **2026-12-11 12:51** `fd43098` — 허브 경제·조개 로트를 Supabase PostgreSQL에 영속화 (재시작 후에도 유지)
- **2026-12-11 13:13** `1b7b81c` — **최신 커밋** — 즉시 로딩 상태, DB 쿼리 캐시, 릴리즈 단계 lazy 로딩, 관리자 게시글 삭제 확인

---

## 아키텍처

```
┌─────────────────────────────────────────────────────────────────┐
│  KKIRI the plug (https://www.kkiriplug.com)                     │
│  Cloudflare Pages — React 19 + Vite + TypeScript (프론트)        │
├──────────┬──────────────────────┬───────────────────────────────┤
│ Hub 백엔드 │ AI 스튜디오 백엔드    │ Supabase (PostgreSQL+Auth)   │
│ FastAPI   │ KKIRIAI HF Space     │ user/wallet/history/         │
│ (HF Space)│ (무거운 ML/DSP)      │ hub_*/community_* 테이블      │
│ 릴리즈 컴파일러│ 분석·마스터링·커버·라임 │                               │
└──────────┴──────────────────────┴───────────────────────────────┘
```

- **단일 레포, 이중 배포(계획):** `VITE_APP_MODE=hub` → KKIRI the plug 통합웹, `VITE_APP_MODE=standalone-ai` → KKIRI AI 단독 앱·TWA. 후자는 Phase B 도입 예정으로, 현재 코드에는 hub 모드만 있다 (아키텍처 가이드 기준).
- **백엔드 분리:** 무거운 ML/DSP는 기존 KKIRIAI 백엔드를 그대로 쓰고, 이 레포의 백엔드는 릴리즈 컴파일러 + 허브 경제·인증 등 경량 API만 담당한다.
- **Supabase 공유:** KKIRI AI와 the plug가 같은 `user_id`·조개 잔액·분석 기록을 공유한다. 기존 KKIRIAI 테이블(`user_wallets` 등)은 손대지 않고, 신규 테이블은 `hub_*`·`community_*`로 분리하는 Additive Only 원칙 (마이그레이션 `supabase/migrations/001`·`002`).
- **배포:** 프론트 Cloudflare Pages (`kkiri-plug.pages.dev`, 커스텀 도메인 `kkiriplug.com` / `www.kkiriplug.com`), 백엔드 Hugging Face Space (`.github/workflows/sync-hf-backend.yml`이 `backend/**` 변경 시 자동 동기화). 로컬 개발 시 프론트 dev 서버(5173)가 `/api`·`/health`를 백엔드(8000)로 프록시한다.

### 기술 스택 (파일에서 확인된 것만)

| 영역 | 스택 |
|---|---|
| 프론트 | React 19.1 + React DOM, Vite 6.3.2, TypeScript 5.8.3 (strict, `allowJs: true`), react-router-dom 7.6, Tailwind CSS 4.1.4 |
| 프론트 라이브러리 | Supabase JS 2.119, wavesurfer.js 8.0.5 (분석 파형), @tanstack/react-table 8.21, docx-preview, jspdf, jszip, html2canvas, qrcode, lucide-react, sonner, cmdk |
| 폰트 | Pretendard (CDN) + Google Fonts (Caveat, JetBrains Mono, Noto Sans/Serif KR, Playfair Display) — `frontend/index.html` 확인 |
| 백엔드 | Python 3.11-slim (Docker, 포트 7860), FastAPI (≥0.115), Uvicorn, Pydantic v2, httpx, rapidfuzz (버전은 하한만 표기, 고정 버전 없음) |
| DB/인증 | Supabase (PostgreSQL + Auth). Google 로그인 2경로 (GSI `signInWithIdToken` + `signInWithOAuth`), 이메일 로그인·회원가입 |
| 차트 데이터 | Apple Music RSS (KR·US Top 50) + iTunes Lookup API (30초 미리듣기) |
| 릴리즈 LLM | Gemini (기본 `gemini-4-hydrogen`, 폴백 `gemini-flash-lite-latest`·`gemini-flash-latest`), OpenAI 폴백 `gpt-4o-mini`. 규칙 파서 우선, 조건 충족 시에만 LLM 에스컬레이션 |
| 커버 이미지 | Gemini 이미지 모델 (기본 `gemini-3.1-flash-image`, 폴백 `gemini-2.5-flash-image` 등), 건당 $0.045 서킷브레이커 기록 |
| 테스트 | 프론트 Vitest, 백엔드 pytest (테스트 파일 18개), `tsc -b && check-jsx && test` |

### 디렉토리 구조 (2단계)

```
total_kkiri/
├── .github/workflows/   sync-hf-backend.yml, update-live-charts.yml
├── KKIRI_PORTFOLIO_ROADMAP.md / KKIRI_UNIFIED_ARCHITECTURE_GUIDE.md
├── 비사업자 뮤지션 플랫폼 운영 전략.md / 비사업자 웹 수익화·조개 운영 전략.docx
├── frontend/            kkiri-the-plug-web 1.0.0
│   ├── index.html, vite.config.ts, package.json
│   ├── public/          _headers, _redirects, privacy/terms/delete-account.html,
│   │                    manifest.json, icon-192/512.png, data/live-charts.json, assets/
│   └── src/
│       ├── features/    home/ community/ mypage/ release/ studio/
│       ├── shared/      auth/ economy/ player/ pipeline/ layout/ components/
│       └── styles/      index.css, tokens.css, ai-legacy.css
├── backend/             FastAPI (app_version "0.1.0")
│   ├── app/             main.py, config.py
│   │   ├── api/         routes.py, hub_routes.py, auth_routes.py
│   │   ├── compiler/    docx_compiler, ooxml_patcher/reader, ddex_ern43, presets,
│   │   │                template_classifier, char_ngram_matcher, layout_mapper,
│   │   │                romanizer, royalty_seed, web_portal_cards, preview
│   │   ├── core/        hub_economy.py (1,396줄), security.py
│   │   ├── parser/      rule_parser.py, llm_adapter.py, sanitizer.py
│   │   ├── qa/          engine.py, precision_gate.py
│   │   ├── schemas/     release.py, sheet.py, qa.py
│   │   └── dictionaries/ rules_data.py, synonyms.py
│   ├── templates/       sony_kr(기본값), sony_global, mipi_bulk, riak_mims,
│   │                    global_orchard, standard_release (xlsx 프리셋 6종)
│   └── tests/           18개 파일
├── supabase/migrations/ 001_hub_extension_schema.sql, 002_hub_missions_and_shells.sql
├── scripts/             fetch_live_charts.py
└── assets/              유통사·프로모션 DB 엑셀, 유통 문서 자동화 연구 자료 등
```

---

## 기능별 구현 방식

### 스튜디오 5탭 — `frontend/src/features/studio/AiStudioRoot.jsx`

5개 탭(`single`·`master`·`title`·`cover`·`rhyme`)을 lazy 로딩으로 전환한다. 공통 API 베이스는 외부 HF 백엔드(`VITE_AI_API_BASE_URL` 또는 기본값 `https://kkiri722-kkiri722-hit-backend.hf.space`). **이 레포 안에는 DSP/ML 모델 코드가 없다** — 아래 "무엇을 하는지"는 프론트·허브 코드에서 확인된 범위이며, 분석 엔진 실체는 KKIRIAI 백엔드다.

| 기능 | 하는 일 | 핵심 파일 · 확인된 구현 |
|---|---|---|
| 1곡 분석 | 음원을 올리면 차트 경쟁력 점수, LUFS·True Peak(dBTP) 미터링, 보컬 포켓, 하이라이트·숏폼 킬링파트, Deep Coach 처방을 보여준다. 파일 상한 25MB(에러 문구 기준), 최대 6분. | `components/SingleAnalyzer.jsx`(157KB, 가장 큼). `POST {AI_BASE}/api/predict`(FormData), `POST /api/deep-coach`, `POST /api/analysis-reward`. wavesurfer.js 파형, `predictCache.js`·`historyGrowth.js`(버전 성장 비교) |
| AI 마스터링 | 톤 3종(밸런스·펀치·선명) × 음압 3단계, 30초 하이라이트 A/B 미리듣기, -1.0 dBTP 리미팅, MP3/WAV 풀버전 저장. | `components/MasteringStudio.jsx`. `POST /api/master-preview`(30초 클립), `POST /api/master-full`. 데일리 무료 1회 + 미션 보너스, 추가 시 조개 2개(데일리 패스 경로) — 파일 자체 비용 MP3 3개/WAV 5개와 별개 경로로, 합산 방식은 미확인 |
| 타이틀 선정 | 최대 10곡을 한 번에 비교해 타이틀을 고른다. | `components/TitleSelector.jsx`. `POST /api/verify-title-shells` → `POST /api/predict`(다중 비교) → `POST /api/consume-title-shells`. 조개 3개 |
| 앨범 커버 | 3000×3000 PNG + 1080×1920(9:16) 내보내기. 5개 스타일(y2k_chrome, analog_film, emotional_anime, minimal_typo, dark_cyberpunk). | `components/AlbumCoverStudio.jsx`. `POST /api/hub/generate-cover-single`(통합웹 경유, Gemini 이미지 모델) 또는 `POST {AI_BASE}/api/generate-cover`. `GET /api/cover-trends-stats`. PNG에 IPTC/XMP `Iptc4xmpExt:DigitalSourceType = trainedAlgorithmicMedia` 자동 삽입(AI 생성 식별). 조개 5개, 1일 1장 상한 |
| 라임 체커 | 한·영 음운 라임 분석, 막힌 줄에 붙는 라임 단어 추천. 미션 설명상 "무제한" 실행. | `components/RhymeChecker.jsx`. `POST /api/analyze-rhyme`(AI 백엔드 경유) |
| 트렌드 분석 | 차트 트렌드 조회. | `components/TrendAnalyzer.jsx`. `GET {AI_BASE}/api/chart-trends`, 실패 시 내장 DB로 폴백(주석 기재) |

### 릴리즈·발매 — 4단계 유통 준비 워크스페이스

곡을 만든 뒤 유통사에 제출하기 전 서류를 준비하는 기능이다. 스튜디오에서 만든 마스터링 음원·3000×3000 커버·가사를 **브라우저 메모리에서** 릴리즈 1단계로 넘겨준다(서버 전송 없음 — `StudioPipelineContext.tsx`).

| 단계 | 하는 일 | 핵심 파일 |
|---|---|---|
| 1단계 자료 투입 | 유통 자료(메모·파일)를 드롭한다. 샘플·홈은 1단계로 통합됨 (커밋 `2eb45b1`) | `features/release/components/Step1DropAll.tsx` |
| 2단계 확인 | 자료·양식을 확인한다 | `Step2ConfirmWorkspace.tsx` |
| 3단계 문서 검수 | 컴파일된 문서를 검수한다 | `Step3ResultWorkspace.tsx` |
| 4단계 내보내기 | XLSX/DOCX/CSV/ZIP/DDEX(ERN 4.3)/로열티 시드 CSV로 내보낸다 | `Step4ExportWorkspace.tsx` |

- **백엔드 API** (`backend/app/api/routes.py`): `GET /api/presets`, `POST /api/parse-memo`, `POST /api/validate`, `POST /api/classify-templates`, `POST /api/inspect-template`, `POST /api/compile-sheet`, `POST /api/web-portal-cards`, `POST /api/export/{xlsx,docx,csv,zip,batch-zip,ddex-zip,royalty-seed-csv}`.
- **컴파일러** (`backend/app/compiler/`): OOXML 패치(`ooxml_patcher.py`), DOCX 컴파일(`docx_compiler.py`), DDEX ERN 4.3(`ddex_ern43.py`), 템플릿 분류(`template_classifier.py`, RapidFuzz 문자 n-gram 매처 포함), 로마자 변환(`romanizer.py`), 로열티 시드(`royalty_seed.py`), 웹 포털 복사 카드(`web_portal_cards.py`).
- **파서** (`backend/app/parser/`): 규칙 파서 우선(`rule_parser.py`, `dictionaries/rules_data.py`·`synonyms.py`), 조건 충족 시 LLM 에스컬레이션(`llm_adapter.py`). QA는 `app/qa/engine.py`·`precision_gate.py`.
- **프리셋 6종** (`backend/templates/`): 기본값 `sony_kr`, 그 외 `sony_global`·`mipi_bulk`·`riak_mims`·`global_orchard`·`standard_release`.
- **AI 유통 컴플라이언스:** YouTube AI 선언 문구 복사 + Content ID·Meta Rights Manager 비활성화 가드 (`features/release/utils/aiDisclosure.ts`, 파일 존재 확인. 문구 전문은 미검증).
- **설계 근거 (심층 조사 보고서, 2026-12-11 반영):** 릴리즈 컴파일러의 규칙 체계는 '음원 유통 납품 문서 자동 컴파일러 설계 및 실무 규격 심층 조사 보고서'에 기반한다 — 멜론 MLB·Apple Music Style Guide·Spotify·RIAK·DDEX ERN 4.3 기준, 국내·글로벌 39개 QA 규칙, 원본 서식 보존 OOXML/HWPX 직접 패치(openpyxl 재직렬화 우회), 미발매 음원 Zero-Upload 브라우저 평면(바이너리 헤더 파서 + WASM ebur128 + 온디바이스 OCR) + 서버 컴파일러 평면 분리. AI 고지는 DDEX ERN·Apple Transparency Tags 기준, 리스 비트·비독점 샘플이 있으면 Content ID·Meta Rights Manager 신청을 강제 해제하는 가드가 설계에 포함돼 있다.

### 실시간 차트 TOP 30 — `scripts/fetch_live_charts.py`

- Apple Music KR·Global 각 Top 50 RSS를 가져와 상위 30개로 절삭하고, 아트워크를 100px→300px로 키우고, iTunes Lookup으로 30초 `preview_url`을 보충해 `frontend/public/data/live-charts.json`에 저장한다 (`source: "Apple Music Top 30"`, `updated_at` KST).
- **자동 갱신:** `.github/workflows/update-live-charts.yml`, cron `0 9,21 * * *`(UTC) = KST 06:00·18:00, 변경 시에만 커밋·푸시한다. (워크플로 커밋 메시지는 "Top 10"이라 적혀 있으나 스크립트는 30곡을 저장한다 — 메시지 오기로 보인다.)
- 홈(`HomeDashboard.tsx`)은 이 JSON을 fetch해 KR/GLOBAL TOP 30 토글 표시, 미리듣기는 GlobalPlayer 큐로 재생한다. 스냅샷 확인값(2026-12-10 22:19 KST 기준): KR 30곡·Global 30곡, 미리듣기 URL KR 30/30·Global 30/30.

### 글로벌 플레이어 — `shared/player/`

- `GlobalPlayerContext.tsx` + `GlobalPlayerBar.tsx`: 단일 `HTMLAudioElement`(`preload: metadata`, 기본 볼륨 0.8), 소스 타입 `chart | studio | mastering | release | community`, 큐·이전/다음·시크·볼륨·진행률 제공. 커밋 `463f728`에서 스튜디오 재생을 여기로 통합했다. 스튜디오 내부 파형 재생은 별도로 wavesurfer.js를 쓴다.

### 커뮤니티 — `features/community/CommunityView.tsx`

- 카테고리 3개: `DAW`(피드백) / `AI` / `COLLAB`(협업). Supabase 직접 조회: `community_posts`(컬럼 `category, title, summary, embed_url, studio_score, lufs_value, status`), `community_comments`, `community_reports`, `community_user_blocks`.
- **안전장치(코드 확인):** 신고 3건 누적 시 DB 트리거 자동 블라인드(`supabase/migrations/001`의 `trg_auto_hide_reported_post`), 유저 차단, 최초 1회 UGC 동의 테이블 `hub_community_agreements`, 원본 WAV 호스팅 없음(문서상 원칙). 관리자 게시글 삭제 `DELETE /api/hub/community/posts/{post_id}`.
- **데일리 퀴즈:** `GET /api/hub/daily-quiz`, `POST /api/hub/daily-quiz/submit` — 2문항 이상 정답 시 미션 완료 처리.

### 인증 — `shared/auth/AuthContext.tsx` + `supabaseClient.ts`

- Supabase Auth 세션(`getSession`, `onAuthStateChange`), Google 로그인 2경로(GSI `signInWithIdToken` + `signInWithOAuth`), 이메일 로그인·회원가입·세션 복원, 로그아웃.
- 백엔드 검증: `app/core/security.py`의 `verify_supabase_access_token`(Supabase `/auth/v1/user` 조회, 60초 인메모리 캐시). Hub 경로는 `_require_hub_user`로 JWT 필수(401 반환).

---

## 조개·데일리 패스 경제 (최신 규칙 — 코드 확정값)

출처: `backend/app/core/hub_economy.py`(1,396줄, docstring "cap 20, FIFO 30d lot expiry"), `supabase/migrations/002_hub_missions_and_shells.sql`, `frontend/src/shared/economy/HubEconomyContext.tsx`, `backend/app/api/hub_routes.py`. **구 문서에 나오는 "300 Cap"은 폐기된 수치다. README에는 쓰지 않는다.**

- **결제 없음:** `BILLING_ENABLED=false` 기본값. 조개는 출석·미션으로만 얻는다 (구매 경로 코드상 없음).
- **조개 상한 20개 하드 캡** (`MAX_MISSION_SHELLS = 20`, DB CHECK `tokens >= 0 AND tokens <= 20`).
- **30일 FIFO 만료** (`SHELL_EXPIRE_DAYS = 30`): 로트별(`hub_mission_shell_lots`: `amount, remaining, source, earned_at, expires_at`)로 가장 먼저 만료되는 것부터 차감·소멸. 만료일은 획득일 +30일 KST 자정.
- **데일리 패스 KST 자정 만료:** `hub_daily_passes`는 `(user_id, pass_date)` 기준(KST 날짜), 사용량은 다음날 0시(KST)에 리셋. 코드 내 문구: "내일 0시(KST)에 리셋됩니다."
- **미션 6종, 각 +1조개 (일 1회, 멱등):** 출석 체크(`attendance`), 1곡 분석 완료(`single_analysis`, 마스터링 +1 보너스 추가), 라임 1회(`rhyme_checker`), 커뮤니티 활동(`community_activity`, 마스터링 +1 보너스 추가), 릴리즈 검수 1회(`release_compile`), 데일리 퀴즈(`daily_quiz`, 2문항 이상 정답).
- **연속 출석 보너스:** 3일 +2개, 7일 +4개 (7일 이후 1일로 순환 — 코드상 `(prev_streak % 7) + 1`).
- **데일리 무료 한도:** 1곡 기본 분석 10회/일, 마스터링 무료 1회/일(+미션 보너스), Deep Coach 무료 1회/일·최대 3회/일, AI 커버 1회/일.
- **조개 비용:** 마스터링 추가 2개, Deep Coach 추가 3개, 타이틀 선정 3개, AI 커버 5개(커버는 1일 1장 상한). 마스터링 파일 자체 비용(MP3 3개/WAV 5개)은 별개 경로로, 합산 방식은 미확인.
- **관리자 바이패스:** 관리자 이메일 기본값 `436dus@gmail.com`(`HUB_ADMIN_EMAILS` 환경변수로 변경 가능), 관리자 계정은 차감 없이 처리.
- **저장소:** Supabase PostgreSQL(PostgREST, `SUPABASE_SERVICE_ROLE_KEY` 설정 시) 우선, 없으면 SQLite 로컬 폴백. 커밋 `fd43098`에서 Supabase 영속화됨.
- **테이블:** `hub_mission_wallets`, `hub_mission_shell_lots`, `hub_daily_missions`, `hub_daily_passes`, `hub_attendance_streaks`.

> 참고: KKIRIAI 앱 v1.5는 출시 당시 유료 조개 모델이었다(웰컴 4개 + 첫 1곡 분석 6개 = 총 10개, Play 인앱결제 SKU 4종). 통합 서비스에서는 위 출석·미션 기반 무료 크레딧으로 전환했다. 자세한 v1.5 모델은 [KKIRIAI README](../KKIRIAI/README.md) 참조.

---

## 보안 / Zero-Retention

- **7계층 방어** (`app/core/security.py`, `/api/hub/defense-status`): Tier 0 무제한(릴리즈 로컬 검수·라임·차트·커버 후가공), Tier 1 일일 패스·동시성 큐(1곡 분석·마스터링), Tier 2 JWT + Turnstile + 조개 차감 + 일일 서킷브레이커(Gemini). 서킷브레이커 기본 상한 `DAILY_AI_CAP_USD=1.00`(80% degrade, 100% hard-cut). 로그인 브루트포스 락아웃 5회 실패 시 600초, 1인 1동시락(in-flight lock), 커버 생성 실패 시 조개 즉시 환불(`refund_feature`).
- **보안 헤더:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` 등 (`backend/app/main.py`).
- **Zero-Retention 원칙:** 스튜디오에서 만든 음원·커버·가사는 브라우저 메모리에서 릴리즈로 핸드오프하고 서버에 원본을 호스팅하지 않는다. 업로드 오디오는 AI 백엔드에서 처리 직후 즉시 삭제한다 (KKIRIAI 백엔드 `finally: os.remove(temp_path)` 코드 확인).
- **AI 투명성:** 커버 PNG에 AI 생성 식별 XMP 메타데이터 자동 삽입, 릴리즈 단계 YouTube AI 선언 문구 복사 + CID/Meta RM 비활성화 가드, 커뮤니티 [DAW]/[AI]/[협업] 보드 분리, 신고 3건 자동 블라인드.

---

## 링크

- 서비스: https://www.kkiriplug.com/ · https://kkiriplug.com · https://kkiri-plug.pages.dev/
- KKIRIAI 앱(단독): https://kkiri-ai.netlify.app/ · [KKIRIAI README](../KKIRIAI/README.md)
- AI 스튜디오 백엔드: https://kkiri722-kkiri722-hit-backend.hf.space
- 레포: https://github.com/kkiri722/total_kkiri (private)

---

## 로컬 실행 방법

아키텍처 가이드(`KKIRI_UNIFIED_ARCHITECTURE_GUIDE.md`) 기준. 비밀키(`.env`)는 레포에 포함돼 있지 않으므로, `backend/.env.example`을 복사해 Supabase URL·키 등을 채워야 한다.

```bash
git clone https://github.com/kkiri722/total_kkiri.git
cd total_kkiri

# 백엔드 (FastAPI)
cd backend
uvicorn app.main:app --reload --port 8000

# 프론트엔드 (별도 터미널)
cd frontend
npm install
npm run dev   # http://127.0.0.1:5173, /api·/health를 8000으로 프록시
```

- 유용한 스크립트: `npm run build` (`tsc -b && check-jsx && vite build`), `npm run check` (`tsc -b && check-jsx && test`).
- 주의: 2026년 7월 이후 신규 Hugging Face Space는 유료화됐다 — 기존 Space를 절대 삭제·재생성하지 말 것 (가이드 기준).

---

## 로드맵 / 다음 단계

- **Phase A (진행 중):** Play v1.5.0 심사 기간 — KKIRIAI 레포 동결, 모든 신규 개발은 이 레포에서만. 심사 결과 확인 후 분기한다 (통과 시 스토어 자산 유지 + 무료·출석제 운영 / 리젝 시 인앱결제 완전 제거 및 웹 중심 전환).
- **Phase B (심사 종료 직후):** `total_kkiri` 단일 통합 레포로 전환. `VITE_APP_MODE=standalone-ai` 이중 배포, AI 백엔드(`backend-ai/`) 이관.
- **홈 대시보드 고도화:** KKIRI TREND LAB 차트 브리핑, 내 작업·발매 현황, 커뮤니티 핫 피드백, 6대 스튜디오 진입.
- **커뮤니티 쇼케이스 보드:** 점수 카드 + 30초 하이라이트 공유, 협업·크레딧 매칭.
- **유지비 목표:** 월 0원~최저 (무료 티어 조합 — 문서상 계획).
- **수익화 청사진 (계획 문서, 미구현 — 2026-12-11 반영):** 비사업자 운영 청사진 기준 3트랙 하이브리드 — 무료 경량 체험 + 보상형 광고·오퍼월 기반 조개 자가조달 + BYOK(본인 키 입력). 조개 1개 = 1원 기준, 조개당 허용 API 원가 상한 0.70원 설계, 이중 지갑(일일 무료 소멸형 + 적립 이월형) 분리. Gemini 2027-01-01 요금 2배 인상 대비. 애드센스 일반 배너에 조개 보상을 연결하는 방식은 정책 위반이라 제외하고, 웹 오퍼월(BitLabs·CPX) + GAM 웹 보상형 + AdMob(앱) 순으로 단계적 도입하는 설계다.

---

## 미확인 사항

- 1곡 분석의 DSP·ML 실체(CatBoost, Sound Doctor, 히트 점수 산식, 학습 데이터)는 이 레포에 코드가 없고 외부 HF 백엔드 코드를 직접 조사하지는 않았다. 다만 설계·학습 과정은 대윤의 개발 노트북 4종(2026-11-11~11-18, Drive 히트송판별기/자료들)에 문서화돼 있고, KKIRIAI README '개발 노트북' 절에 정리했다. 라이브 백엔드 코드와의 일치 여부는 미확인이다.
- 정확한 의존성 고정 버전: `requirements.txt`는 하한(`>=`)만, `package.json`은 `^` 범위만 있다. lockfile의 실제 설치 버전은 미확인.
- 배포 실운영 상태(Cloudflare Pages·HF Space·Supabase 가동 여부, 트래픽·사용자 수)는 코드만으로 미확인.
- 문서 2건(`비사업자 웹 수익화·조개 운영 전략.docx`, `assets/음원 유통 문서 자동화 연구.docx`)은 2026-12-11 대윤이 텍스트본으로 제공해 반영했다 (릴리즈 컴파일러 심층 조사 보고서 → 릴리즈 절 '설계 근거', 수익화·조개 운영 청사진 → 로드맵 '수익화 청사진'). `비사업자 뮤지션 플랫폼 운영 전략.md`(817KB)는 첫머리만 확인했다.
- 구 문서 수치(로드맵 "조개 상한 예: 20~30개", 아키텍처 가이드 "300 Cap", 호스팅 계획 Netlify/Render)는 최신 코드와 다르거나 계획 단계라 수치로 쓰지 않았다. 최신 코드는 20 Cap이다.
- 마스터링 MP3 3개/WAV 5개와 데일리 패스 마스터링 추가 2개의 합산·우선순위는 코드 경로가 달라 정확한 과금 합계는 미확인.
- 커버 "15,824곡 DB 실측" TF-IDF 컬러 기본값의 원본 데이터 출처·수집 시점은 코드 주석만 있고 검증 불가하다.
