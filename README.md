# KKIRI the plug

인디 뮤지션이 미발매 데모를 숫자로 진단하고, 음원을 다듬고, 발매 서류까지 혼자 끝내는 무료 웹 워크스페이스.  
6년간 음악을 했던 경험을 바탕으로, 외주 비용과 유통 서류 때문에 막막했던 작업을 한곳에 모았다.

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![CatBoost](https://img.shields.io/badge/CatBoost-FFCC00?style=flat-square&logo=catboost&logoColor=black)
![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=flat-square&logo=supabase&logoColor=white)

## 한눈에 보기

- **서비스 구성:** 홈 · 스튜디오(음향) · 크리에이티브(기획) · 릴리즈·발매 · 커뮤니티 · 마이 **6탭 통합 웹 허브** (`한국어 기본 · 상단 KR | EN 토글 & ?lang=en 글로벌 진입 지원`)
- **단일 통합 레포 (`total_kkiri`, 2026-12-14 완전 통합 · 12-15 경제/UI 정비):** 통합 웹(`www.kkiriplug.com` · Cloudflare Pages `hub`), 단독 스튜디오 TWA 앱(`kkiri-ai.netlify.app` · Netlify `VITE_APP_MODE=studio` · v2.0 4탭), 허브 백엔드(`backend/` → HF Space), AI 스튜디오 백엔드(`ai_backend/` → HF Space) **4개 프로덕션 타깃을 하나의 저장소에서 일괄 관리·배포**한다
- **Zero-Retention · Zero-Upload:** 분석·마스터링 음원은 처리 직후 서버에서 즉시 삭제(`finally`)하며 AI 학습에 쓰지 않고, 릴리즈 검수·커버 에디터는 브라우저 로컬에서 처리한다. 작업 중 실수로 `F5`/`Ctrl+R`·탭 닫기·모바일 pull-to-refresh를 누르면 2중 스마트 새로고침 보호(`WorkGuardContext`)가 원본 무보관 원칙을 안내하며 유실을 막는다
- **수익 정책:** 유료 결제 없음. 웹과 단독 앱 모두 매일 무료 패스 + 출석·미션 조개(`20개 상한 · 30일 FIFO`)로만 운영한다

| 구분 | 내용 |
|---|---|
| 개발 기간 | 2026-11-11 ~ 2026-12-28 (`KKIRIAI` AI 엔진 11/11~ · `total_kkiri` 웹 허브 12/10~) |
| 커밋 | 160개+ (`total_kkiri` 70개+ · `KKIRIAI` 93개+) |
| 개발 인원 | 1인 개발 (`kkiri722`) |
| 메인 웹 / AI 백엔드 | https://www.kkiriplug.com/ · https://kkiri722-kkiri722-hit-backend.hf.space |
| 단독 앱 (TWA 통합) / 레포 | https://kkiri-ai.netlify.app/ (2026-12-14 `total_kkiri` 완전 통합 완료) · [`total_kkiri`](https://github.com/kkiri722/total_kkiri) (통합 메인) · [`KKIRIAI`](https://github.com/kkiri722/KKIRIAI) (레거시 아카이브) |

## 주요 기능

| 영역 | 하는 일 |
|---|---|
| 홈 | 닥터 끼리 히어로 · 1곡 진단 예시 · 스튜디오 4종 퀵패널 · 릴리즈 4단계 · 차트 TOP 10 · `[새소식]` · `KR \| EN` 글로벌 토글 (비한국어 브라우저 전환 안내 · `?lang=en` 직링크) |
| 스튜디오 | `1곡 분석`(차트 점수 · 음향 계측 · Sound Doctor · Deep Coach) · `AI 믹스+보정`(1트랙 보정 · 보컬+비트 2트랙 믹스) · `AI 마스터링`(WAV 24-bit 무손실 단독) |
| 크리에이티브 | `커버 에디터`(내 사진·AI 아트워크 로컬 3000×3000 편집 무료) · `AI 아트워크`(곡 DNA 연동 1장 생성 → 커버 에디터 직결) · `타이틀 선정`(2~5곡 3조개 · 6~10곡 5조개 · 트랙순서 SVG 서사) · `작사 · 라임`(가사·라임 보조) |
| 릴리즈·발매 | 유통사 제출 서류(XLSX·DOCX)·DDEX ZIP·납품 폴더 자동 생성 4단계 도구 (자료 투입 → 확인 → 검수 → 저장) |
| 커뮤니티 | `내 작업실 (Beta)`(맵 7종 · 소품·트로피 36종 · 가구 충돌·올려놓기·1° 미세 회전 · 간판 유튜브/사운드클라우드 링크 · 공개 갤러리 & 하트) · 게시판(`피드백` · `AI` · `협업`, 외부 링크 전용) · 퀴즈(`120문항 3분 퀴즈` · `실시간 차트 6초 퀴즈`) |
| 플레이어 · 경제 | 하단 전역 플레이어 + 웹·단독 앱 통합 일일 무료 패스 · 출석·미션 조개(상한 20개, 30일 FIFO 만료) |

## 기술 스택 & 구조

```text
[통합 웹 — www.kkiriplug.com (Cloudflare Pages, hub)]
[단독 스튜디오 TWA 앱 — kkiri-ai.netlify.app (Netlify, VITE_APP_MODE=studio)]
        ├──→ [Hub 백엔드 — backend/ (HF Space)]        릴리즈 컴파일러, 조개·패스 원장, 퀴즈, 커뮤니티 관리
        ├──→ [AI 백엔드 — ai_backend/ (HF Space)]     CatBoost + LAION-CLAP + librosa DSP + M/S 믹스 보정 + 6단계 마스터링 + 커버·라임
        └──→ [Supabase]                                통합 Auth, hub_*·community_*·chart_reference_tracks 원장
```

- **Frontend:** React 19, Vite 6, TypeScript 5.8 (`strict`), Tailwind CSS 4(`@container` 쿼리), `wavesurfer.js`, 전용 Web Worker 48kHz 5초 청크 DSP 엔진(2트랙 로컬 믹스), `docx-preview`, `jspdf`, `jszip`, GTM/GA4
- **Backend / ML · DSP:** FastAPI, Uvicorn (`2 vCPU / 16GB`), `CatBoostRegressor`, `LAION-CLAP`, `librosa` 48kHz, `scipy`, `soundfile`, `torch`, `cmudict`, `RapidFuzz`
- **AI / Data / 배포:** Gemini Audio·Vision·LLM / OpenAI 폴백, Supabase, Apple Music RSS + iTunes Genre Top Songs RSS(월간 실측 배치), Cloudflare Pages, Netlify, Hugging Face Spaces, GitHub Actions

## 주요 구현

### 1. 1곡 분석 · Sound Doctor · Deep Coach

73,975곡 차트 데이터 기반 **엔진 A(`CatBoostRegressor`, 장르 상위 15% 정확도 77.99%)** 55%와 **엔진 B v4(`scoring_engine.py`, 48kHz Pro DSP 계측 78% + LAION-CLAP 22%)** 45%를 합산해 점수를 낸다. (타이틀 선정은 편곡·대중성 중심 `75:25`)

- **Sound Doctor (`sound_doctor.py`):** 동적 18종 · 지식 뱅크 24종(`doctor_qa_kb.json`)으로 저역 먹먹함·보컬 묻힘·치찰음·True Peak 클리핑·모노 위상을 계측해 1위 유사 히트곡과의 차이 기준으로 처방 (보컬/인스트루멘탈 자동 분기)
- **Deep Coach (`deep_coach.py` · `deep_coach_verifier.py`):** 1곡 분석의 `Sound Doctor` 상위 3개 모듈(`M01~M18`)과 `doctor_qa_kb.json` 근거를 고정 앵커로 직결해 우선순위·실측 모순을 차단하고, 트랙 완성도에 따라 `Fix`(결함 교정) · `Polish`(고득점 미세 튜닝) · `Keep & Shine`(완성곡 EQ 컷 금지 및 `-1.0 dBTP` 출고 가이드) 3모드로 자동 전환한다. `responseSchema` + `thinkingLevel: LOW` 추론 경량화와 `<1ms` 실측 수치 스냅/클램핑 → 오디오 제외 텍스트 1회 패치 → `DOCTOR_KB` 무오류 폴백의 3단 검증 루프를 거치며, 상단 클릭형 타임코드 점프 스트립 · `producer_directing`(수치 너머 청음 디렉팅) · 슬롯별 `audio_cue`(청음 포착 근거)·`ear_check`(모노/A-B 완료 기준) · `핵심 요약` vs 5대 DAW 2~3단계 프로 시그널 체인까지 함께 제공한다 (로그인 시 매일 1회 조개 무관 무료)
- **월간 최신 차트 실측 레퍼런스 v2 (`sync_chart_references.py` · `sync-chart-references.yml`):** 기존 2022~2023 학습 데이터와 하드코딩 스냅샷의 시차 한계를 보완하기 위해 매월 Apple Music RSS + 클래식 iTunes 장르별 Top Songs RSS(17개 피드)에서 최근 24개월 상업곡의 30초 프리뷰를 수집·분석한다. 30초 AAC 프리뷰가 전곡 마스터링 기준(LUFS · True Peak · 16kHz+)을 왜곡하지 않도록 **상대 톤 밸런스(250Hz~14kHz)·보컬-머드 분리도·BPM/에너지 중앙값(70:30 EMA)·512차원 LAION-CLAP 장르 센트로이드**만 Supabase(`chart_reference_tracks`, RLS `service_role` 격리)에 적재하고 ~50KB v2 스냅샷(`monthly_chart_benchmark.json`)으로 집계해 `trend_bonus`(`-2.5~+3.5`)와 Deep Coach 시장 맥락(`latest_chart_reference`)에 반영한다 (표본 15곡 이상 장르에 `YYYY.MM 차트 실측` 미니 배지 표시, GitHub Actions 월간 자동 실행 및 Hugging Face Space 직접 동기화).

### 2. AI 믹스+보정 (듀얼 워크플로우 · 정식 오픈)

1트랙 완성본 보정과 2트랙(보컬+비트) 정밀 믹스를 한 탭에서 선택할 수 있는 이원화 스튜디오다.

- **흐름 A (`1트랙 빠른 보정`):** `1곡 분석(선행 필수) → 1트랙 보정 → AI 마스터링`. `1곡 분석`의 사운드 닥터·CLAP 진단 결과를 그대로 연동해 경로 간 판정 모순을 차단하고 이미 균형 잡힌 상업 완성곡은 불필요한 과보정을 자동 스킵한다. `mix_recipe.py`에서 `원곡 보존(Polish)` / `표준(Balanced)` / `적극 보정(Rescue)` 3모드를 단순 배율이 아닌 구조·프로세서 조건 자체로 분리하고, 물리 진단(따뜻한 어쿠스틱·R&B 톤 보호, 13–21kHz 손실 압축 절벽 감지, 결함 충돌 잠금 매트릭스, PLR 헤드룸 스케일링)을 거쳐 5초 청크 4x True-Peak 리미터, 동일 음량(LUFS-Matched) 30초 A/B, 마스터링 직렬 보호 핸드오프까지 슬림 콘솔(3분할 강도 탭 · 접이식 보정 내역)로 연결한다
- **흐름 B (`2트랙 AI 믹스`):** `분석 없이 바로 · 보컬+비트 → AI 마스터링`. 전용 Web Worker(`twoTrackDspCore.js`)가 48kHz 5초 청크 단위로 전 과정을 브라우저 로컬 처리한다(Zero-Upload · 서버 비용 `0원`). 편측 마이크·역위상 자동 교정, 2단계 GCC-PHAT+onset `±200ms` 싱크 추천, 7단계 보컬 체인(Soft Expander · 적응형 HPF/Room Notch · Freeze Vocal Rider · 1176+LA-2A 2단 컴프 · 한국어 `ㅅ/ㅆ/ㅊ` 비율 디에서 · Tone Match + ADAA `tanh` · Dark Velvet Noise 덕킹 리버브/슬랩백), 보컬 연동 6밴드 Trackspacer Mid 동적 사이드체인 덕킹 후 `-3.0 dBFS` `mixHandoff`(`flow: "2track"`) 보호 모드로 AI 마스터링에 원클릭 연결한다

### 3. AI 마스터링 (6단계 자체 DSP)

`mastering_engine.py`가 외부 API 비용 없이 48kHz 스테레오 파이프라인을 직접 처리하며, 통합 웹에서는 **24-bit 48kHz WAV 무손실 단독**으로 추출한다.

`28Hz/115Hz M/S HPF → 적응형 EQ → 3밴드 Linkwitz-Riley 글루 컴프(140Hz/2.8kHz) → M/S 스테레오 폴리스 → 4x 소프트 클리퍼 → 4x True-Peak 리미터(-1.0 dBTP)` (톤 3종 × 음압 3단계, 30초 A/B 미리듣기)

### 4. 크리에이티브 (커버 에디터 · AI 아트워크 · 타이틀 선정 · 작사 · 라임)

- **커버 에디터 (브라우저 로컬 100% · 로그인 무제한 무료):** 외부 API 호출·서버 업로드 없이 Canvas 2D로 `3000×3000` JPG/PNG 및 `9:16` 스토리 커버를 완성한다. 초기 업로드 시 **`클린 원본`**을 유지해 아티스트가 직접 꾸밀 수 있으며, 원클릭 룩북 6종 · 색보정 6종 · 프레임 에디션 6종(`전면 / 블러 액자 / 갤러리 / 폴라로이드 / 35mm 필름 / 매거진 스플릿`) · 음반 질감 3종 · `드림 글로우`/`RGB 색수차` · 좌우 반전/90° 회전 · 전 화면 자유 드래그 + 중앙 자석 스냅(미리보기 전용 가이드) · 다중 텍스트 레이어(폰트 · 효과 4종 · 기울기) · 벡터 펜 3종 · 벡터 앨범 스티커 8종 · `COV-02` 문구 검사 · 교체/초기화 확인 모달 · 릴리즈 대기열 직결을 지원한다. 실사(`humanEdits`)와 AI 아트워크 편집본(`compositeWithTrainedAlgorithmicMedia`)의 IPTC/XMP 메타데이터를 자동 분기한다
- **AI 아트워크:** 차트 커버 DB(`cover_trends.csv`)의 TF-IDF 장르 시그니처 컬러 + `AI 자동 디렉팅`(`art_style="auto"` 기본 · 5종 화풍 직접 선택 가능 2단 UI) + Gemini 아트 디렉터를 결합해 `gemini-nano-banana-3` 기본 모델(장애 시 `2.1 → 3.1-flash-image → 3.1-flash-lite-image → OpenAI gpt-image-1` 다단계 자동 폴백)로 1장 정밀 생성 후 `3000×3000` · `9:16` PNG 마감(`trainedAlgorithmicMedia` XMP 메타데이터 삽입). 결과 화면의 **`커버 에디터에서 꾸미기 →`** 버튼으로 생성 원본을 다운로드 없이 즉시 에디터로 넘길 수 있으며, 허브(`hub_routes.py`)와 단독 백엔드(`cover.py`)가 시그니처 HEX 컬러 · `jazz` · `1:1` 비율을 동일하게 처리하고 계정별 `analysis_history` 기반 **1곡 분석 선행 필수 게이트**와 **1→3단계 순차 잠금**을 유지한다
- **타이틀 선정:** 후보곡 2~10곡을 동시 2곡 배치(`skip_master_cache=1`)로 비교해 단일 타이틀 점수, 다른 곡 대비 강점, **추천 트랙순서 SVG 에너지 서사**를 제시한다 (2단계 요금: `2~5곡 조개 3개 · 6~10곡 조개 5개`)
- **작사 · 라임 (가사·라임 보조 도구):** 한국어 7대 음운 변동 규칙과 영어 CMU ARPAbet G2P를 결합해 16마디 모음 운율 맵을 시각화하고, 어미 반복(`~했어/~됐어`)을 거르는 Stem-First 규칙으로 빈칸 추천 단어를 제안 (무료)

### 5. 릴리즈·발매 컴파일러

유통 메모·크레딧을 넣으면 **규칙 파서가 먼저 구조화**하고 비정형 항목만 조건부로 LLM에 넘긴다.

- **다중 방어 파이프라인:** `sanitizer`로 입력을 먼저 정리하고 → 39개 규칙의 **QA 엔진**이 반려 사유를 사전 탐지하며 → 애매한 값은 **`precision gate`**가 사람 확인 단계로 넘긴다. 생소한 양식만 마지막 방어선으로 LLM이 보강하되, **규칙 파서가 확신하는 값은 LLM이 덮지 못하게** 차단했다
- **원본 서식 & 규격:** `ooxml_patcher.py` · `docx_compiler.py`로 XML을 직접 패치해 유통사 원본 서식·수식·병합 셀을 보존하며, 6종 프리셋(기본 `sony_kr`) · DDEX ERN 4.3 · Zero-Upload 로컬 음원/커버 검수를 지원한다

### 6. 순환형 무료 경제 · 커뮤니티 · 차트

현재는 초기 실유저 성장 단계로 **유료 결제 없이 100% 무료**로 운영하며, 통합 웹(`www.kkiriplug.com`)과 단독 앱(`kkiri-ai.netlify.app`)이 동일한 Supabase 원장(`HubEconomyProvider`)과 v2.0 4탭 구조를 공유한다.

| 구분 | 구성 및 규칙 |
|---|---|
| **일일 무료 패스** (KST 00:00 리셋) | 1곡 분석 **10회/일**, AI 마스터링 기본 **1회/일**, Deep Coach 로그인 **1회/일** 무료 (`2트랙 브라우저 믹스` · `커버 에디터`(로그인) · 작사·라임 · 마스터링 30초 A/B 무제한 무료, 1트랙 보정 30초 A/B 일 6회 무료) |
| **오늘의 미션 6종** (각 조개 `+1`) | 출석 체크(연속 3일 `+2` · 7일 `+4`), 1곡 기본 분석(`마스터링 무료 +1회`), 라임 체커, 커뮤니티 글·댓글(`마스터링 무료 +1회`), 릴리즈·발매 검수, 오늘의 퀴즈 달성(3분 퀴즈 2문항+ · 실시간 차트 6초 퀴즈 3곡+). *(마스터링 무료는 기본 1 + 미션 보너스 2 = **최대 3회/일** · Deep Coach는 미션 무료 보너스 없음)* |
| **미션 조개 지갑** | **상한 20개 하드 캡 · 지급분별 30일 FIFO 순차 소멸** (만료 임박분 우선 차감) |
| **사용처 (조개 소비)** | 1트랙 보정 24-bit WAV **2**, 마스터링 추가 **2**, Deep Coach 추가 **3**(무료 1회 포함 **일 최대 3회**), 타이틀 선정 **3~5**(2~5곡 3 · 6~10곡 5), AI 아트워크 **5**(**일 최대 1회** · 실패 시 서버 영수증 검증 후 즉시 환불) |
| **보안 · 원가 방어선** | 환불 영수증 검증(`refund` 자가 적립 차단), HMAC-SHA256 1회성 위임 토큰(`X-KKIRI-Hub-Token`) 및 단조 리플레이 가드, `/api/mix/render` 원장 검증, 커버 디렉터 선호출 쿼터 체크, 허브(`$2.00/일`)·AI 백엔드(`$3.00/일`) 이중 USD 서킷 브레이커, 2-라인 동시성 세마포어(빠른 3 / 무거운 2) |

- **향후 BM(수익화) 전환 로드맵:** 지금의 *"일일 무료 패스(체험) + 미션 조개(추가 소비) + 고비용 일일 하드 캡"* 3층 구조는 추후 유료화 시 **유료 전환 지점으로 그대로 확장**되도록 설계했다. (현재 값·무료 혜택 유지)
  1. **Pro 월 구독(헤비/발매 직전 유저 타깃):** Deep Coach(`3회/일`)·앨범 커버(`1회/일`)·1트랙 보정 미리듣기(`6회/일`) **일일 하드 캡 해제**, 마스터링/분석 고한도 및 우선 처리 큐 제공
  2. **유료 조개 팩(단건 결제, 지갑 풀 분리):** 기존 `hub_mission_wallets`(무료 미션 조개 `Cap 20 · 30일 FIFO · 우선 차감`)와 **별도의 무기한 유료 조개 풀**을 분리 신설해 Deep Coach·타이틀 선정·앨범 커버 단건 결제 지원
  3. **원가 연동 단가·공급 레버:** 외부 API 원가가 직접 드는 기능(Deep Coach·커버)과 자체 CPU DSP(마스터링·1트랙 보정) 간 단가 차등 및 무료 보너스 폭을 `hub_economy.py` 상수만으로 조정
- **글로벌 한/영 전환 & 운영 UX:** `LanguageContext`로 한국어 기본값을 유지하되 헤더 `KR | EN` 스위치, 비한국어 브라우저 상단 전환 안내 배너, `?lang=en` 직링크를 제공하고, 허브 임베드 스튜디오까지 영문 전환을 연동했다. Supabase 무중단 컬럼 폴백(`003_hub_ai_mixing_quota.sql`), Apple Music TOP 30 자동 갱신, 신고 3건 자동 블라인드, 직관적 `[새소식]` 버전 팝업, GTM/GA4 계측을 유지한다

---

## 트러블슈팅

### 1. 불균형 분류 착시 해결 → 회귀 모델 전환 & 130k 합성 데이터 폐기

- **문제:** 0등급 비율이 68%에 달해 단순 분류에서는 정확도 착시가 생겼고, 이후 추가한 130k 합성 데이터는 블라인드 R²이 `0.6506`까지 떨어지며 데모곡 점수를 부풀렸다.
- **해결:** `CatBoostRegressor + Optuna` 백분위 회귀 모델로 전환하고, 출처 편향이 확인된 130k 합성 데이터를 전량 폐기해 순수 73,975곡 Anchor v1.0만 유지했다.
- **결과:** 히트 정밀도 `57% → 71.3%`, 장르 상위 15% 정확도 `78.0%`, Anchor R² `0.9803`을 확보했다.

### 2. 듀얼 가중치 개편(75:25 → 55:45), 6kHz 블라인드 검증 & MP3 손실 포맷 보정

- **문제:** 차트 유사도 비중이 크면 지금 곡의 실제 믹싱 완성도를 놓칠 수 있었고, 16kHz 이상이 잘리는 MP3 데모를 WAV와 똑같이 채점하면 사운드 점수가 과하게 깎였다.
- **해결:** 사운드 비중을 45%로 높여 31곡 `6kHz` 로우패스 훼손 테스트로 검증하고, `scoring_engine.py`에 `is_lossy_filename()` 기준을 분리해 `[새소식]`으로 사전 안내했다.
- **결과:** 6kHz 훼손 시 엔진 A(`-1.3점`)는 구조를 방어한 반면 엔진 B(`-24.9점`)만 음질 저하를 정확히 잡아냈고, 백엔드 테스트 32/32를 통과했다.

### 3. 1곡 분석 웜 22초 지연 규명 및 중복 DSP·CLAP 최적화 + 로딩 바 UX

- **문제:** 로컬 테스트와 달리 실제 웹(HF Space `2-vCPU`) 호출 시 웜 상태에서도 약 22초가 걸렸으며, 프론트 로딩 바가 6.6초 만에 `100%`가 된 뒤 멈춘 것처럼 보였다.
- **해결:** `pro_dsp.py` 48kHz STFT 1회 공유, `main.py` 클리핑 없는 곡의 엔진 A 중복 45초 HPSS·beat_track 제거, 23문장 CLAP 텍스트 캐싱을 적용하고, 로딩 UI를 **최대 95% 점근 곡선 + 단조 `STEP 01→04` + `경과 X초`**로 바꿨다.
- **결과:** 로컬 `extract_full_audio_features` 웜 호출이 `3.60s → 2.41~2.60s`로 단축됐고, 사용자가 `100%` 멈춤 오해 없이 실제 진행 상태를 신뢰할 수 있게 됐다.

### 4. 유통사 엑셀 서식 유실(OOXML 패치) & `batch-zip` 런타임 버그 사전 적발

- **문제:** `openpyxl`로 유통사 엑셀을 재저장하면 서식과 수식이 깨졌고, EP 샘플 E2E 검증 중 `POST /api/export/batch-zip`에서 `NameError: name 'request' is not defined` 500 오류가 발견됐다.
- **해결:** `ooxml_patcher.py` · `docx_compiler.py`로 ZIP 내부 XML만 직접 패치하고, `routes.py` `export_batch_zip` 시그니처에 `request: Request`와 분기 들여쓰기를 바로 수정했다.
- **결과:** 유통사 원본 양식을 100% 보존한 채 `batch-zip` 포함 릴리즈 전 엔드포인트 `200 OK`(3.7~149.4ms) 동작을 검증했다.

### 5. 미발매 음원 유출 차단(Zero-Upload · Zero-Retention) & 2-라인 동시성 방어

- **문제:** 미발매 음원 서버 보관 부담이 컸고, 동시 접속 시 무거운 DSP 요청과 마스터링 캐시 경로(`NameError` 500)가 서버 장애로 이어졌다.
- **해결:** 릴리즈 검수는 브라우저 로컬(Zero-Upload), AI 음원은 처리 후 `finally` 즉시 삭제 + 브라우저 메모리 핸드오프로 분리하고, 빠른 3 / 무거운 2 세마포어(초과 시 503) 및 캐시 프리뷰 경로를 복구했다.
- **결과:** 서버 디스크에 원본 음원이 남지 않으면서도 2-vCPU 환경에서 OOM 없이 안정적으로 동시 요청을 방어한다.

### 6. 무과금 순환 경제 · Supabase 영속화 & 다곡/API 비용 통제

- **문제:** 초기 300 Cap과 컨테이너 로컬 SQLite 구조에서는 재시작 시 조개가 초기화됐고, 무료 환경에서 Deep Coach·다곡 타이틀 선정이 서버/API 비용 부담으로 이어졌다.
- **해결:** `20 Cap · 30일 FIFO` + `Supabase` 영구 원장으로 전환해 5-way 병렬 preload를 적용했고, Gemini 일일 서킷 브레이커(`$2.00`), Deep Coach 로그인 1회 무료, 타이틀 5조개 + `skip_master_cache=1` 동시 2곡 배치를 적용했다.
- **결과:** 서버 재배포 시에도 원장이 유실되지 않으며, 1인 운영자가 감당 가능한 원가 안에서 무료 순환 생태계를 유지하고 있다.

### 7. 배포 직후 구버전 청크 404 및 `.jsx` 런타임 오류 방어

- **문제:** 새 배포 직후 열려 있던 탭에서 지연 청크 404가 발생했고, `.jsx` 미정의 식별자/TDZ 오류가 빌드에서 걸러지지 않았다.
- **해결:** `check-jsx-safety.mjs`를 `npm run build` 게이트에 넣고, 탭별 `ErrorBoundary` 격리 및 `vite:preloadError` 1회 자동 새로고침 복구를 연결했다.
- **결과:** 치명적 JS 오류를 빌드 단계에서 차단하고, 배포 직후 캐시 충돌도 사용자 개입 없이 자동 복구한다.

### 8. 1트랙·2트랙 AI 믹스 물리적 한계 · 음질 훼손 & 4x 리미터 메모리 피크 해결

- **문제:** 1트랙에 단순 강도 배율을 곱하면 어두운 감성의 R&B·어쿠스틱 원곡까지 먹먹함으로 오진해 톤을 망쳤고, 2트랙에서 비트 `2.4kHz`를 고정 깎으면 보컬 없는 인트로까지 텅 비어 들렸다. 여기에 4x 오버샘플링 리미터의 전곡 일괄 할당은 긴 곡에서 큰 RAM 피크를 유발했고, 30초 A/B 프리뷰가 전곡 기준 LUFS로 보정돼 클립 자체 음량이 미세하게 어긋나는 문제도 있었다.
- **해결:** `AI 믹스+보정`을 **1트랙 보정**(`mix_recipe.py` 3모드 구조 분리 · 물리 기반 `intentional_warm`·MP3 절벽 보호 · 결함 충돌 잠금 · PLR 헤드룸 스케일링 · 5초 청크 4x 리미터 · 클립 기준 LUFS 동기화)과 **2트랙 AI 믹스**(전용 Web Worker 48kHz 5초 청크 DSP · 7단계 보컬 체인 · 보컬 트리거 6밴드 Trackspacer Mid 사이드체인 덕킹 · `-3.0 dBFS` `mixHandoff` 마스터링 보호 분기)로 고도화했다.
- **결과:** AI 음원은 원곡 톤과 헤드룸을 지키며 선명도만 다듬고, 인디 보컬+비트 녹음본도 서버 비용 `0원` · 메인 스레드 프리징 없이 상용 수준 믹싱 → 마스터링까지 한 흐름으로 연결한다.

### 9. 확대/축소 반응형 붕괴 · 홈 카드 높이 불균형 & 앨범 커버 무설정 우회 차단

- **문제:** 홈 화면이 좌측 사이드바(`220px`) 너비를 무시한 뷰포트 기준(`lg:`)으로 배치돼 브라우저 125~150% 확대 시 히어로 제목이 4줄로 꺾이고 버튼이 세로로 밀렸다. 또 좌측 컬럼에 카드 2개를 세로로 쌓자 우측 `TOP 10` 차트 아래 빈 여백이 길게 남았고, 앨범 커버 위자드는 `1→4` 탭을 바로 눌러 곡 분석 없이 건너뛸 수 있었으며, 로그아웃 후 계정 전환 시 `localStorage`의 이전 분석 곡이 남는 문제도 있었다.
- **해결:** 홈 화면을 Tailwind v4 `@container` 컨테이너 쿼리 + `clamp()` 유동 타이포 + `break-keep` + 3열 스튜디오 퀵 스트립으로 재구성해 좌우 1:1 높이를 맞췄다. 아울러 로그아웃 시 로컬 히스토리를 정리하고 계정별 Supabase `analysis_history`를 엄격히 동기화해, `AlbumCoverStudio`에 **1곡 분석 선행 필수 게이트**와 **`maxUnlockedStep` 순차 잠금**을 적용했다.
- **결과:** 어떤 배율·화면 폭에서도 히어로와 차트 균형이 흐트러지지 않으며, 모든 앨범 커버는 실제 분석된 곡의 장르·분위기 DNA를 거쳐 차근차근 제작된다.

### 10. 단일 레포 완전 통합(2026-12-14) — TWA 무중단 이관 · Play 결제 헤더 방어 & 번들 분리

- **문제:** 통합 웹(`total_kkiri`)과 단독 앱(`KKIRIAI`) 레포가 분리돼 있어 스튜디오 기능 개선 시 양쪽에 이중 반영해야 했고, 성급히 연결하면 `.well-known/assetlinks.json` 누락으로 Android TWA 주소창이 노출되거나 `_headers`의 `Permissions-Policy: payment=()` 정책 때문에 Google Play 인앱결제가 막힐 위험이 있었다.
- **해결:** 기존 `KKIRIAI`의 `assetlinks.json` · `icon-maskable-512.png` · 네트워크 우선 `sw.js`(구버전 캐시 자동 정리)를 `frontend/public/`으로 이관하고, `_headers`에 `Strict-Transport-Security` 추가 및 `payment=()` 제한을 해제했다. 루트 `netlify.toml`에는 `VITE_APP_MODE=studio`와 `frontend/` 변경 시에만 배포하는 `ignore` 규칙을 설정했으며, `App.tsx`에서는 `HubShell`을 `lazyWithRetry`로 분리하고 `studio` 모드에 `<BrowserRouter>`·`<StudioPipelineProvider>`를 연결했다.
- **결과:** 초기 `index` 번들이 `94.45 kB → 46.56 kB`로 절반 가까이 가벼워졌으며, `kkiri-ai.netlify.app/.well-known/assetlinks.json` `200 OK` 및 HSTS/결제 헤더까지 확인해 **2026-12-14 기준 웹·TWA 앱·백엔드 4종을 `total_kkiri` 1개 레포로 완전 통합**했다.

### 11. AI 믹스+보정 정식 오픈 — 1트랙 서버 동시성 방어 · 4단계 사전 진단 & 스튜디오 콘솔·플레이어 동기화

- **문제:** 1트랙 풀트랙 렌더링이 HF Space `2-vCPU`를 15~30초 점유해 동시 접속 시 30초 프리뷰까지 막힐 위험이 있었고, 이미 마스터링된 음원을 올려도 무리하게 DSP를 돌리거나 `GlobalPlayerContext` 키 불일치(`currentTrack` vs `current`)로 중앙 플레이어바가 `0:00`에 멈추는 문제가 있었다. 또한 `1곡 분석` 후 탭 전환 시 방금 분석한 곡이 이어지지 않고 한글 파일명 `truncate` 하단 받침이 잘려 보였다.
- **해결:** 백엔드에 `dsp_preview` 전용 레인 분리 · `preview_id` 레시피 캐시 · 60초 대기열 · 4단계 `mix_readiness` 사전 진단 조기 반환(완성본 DSP 생략) · `KkiriBusyBanner` 503 안내를 적용하고, 1트랙 풀트랙은 미션 조개 2개로 남발을 제어하는 대신 2트랙 브라우저 로컬 믹스를 무제한 무료로 전면 배치했다. 프론트엔드는 `current` 동기화 복구 후 중복 시크바를 없애고 28바 실시간 파형 모니터(`StudioAbPlayer`) · `4:8` 좌우 스튜디오 콘솔 · `latestAnalyzedTrack` 타임스탬프 가드 탭 자동 연동 · `1곡 분석` 다음 단계 3카드 분리 · 한글 파일명 `leading-[1.55] py-0.5`까지 일괄 정비했다.
- **결과:** 서버 과부하 위험을 차단하면서 2트랙 로컬 믹스로 트래픽을 자연스럽게 분산시켰고, `1곡 분석 → AI 믹스+보정 → AI 마스터링` 전 구간이 일관된 콘솔 UX와 실시간 글로벌 플레이어 동기화로 연결된다.

### 12. 웹·단독 앱 무료 경제 통일, 단독 앱 v2.0 4탭 정리 & 글로벌 한/영 진입 UX (2026-12-15)

- **문제:** 통합 직후 단독 앱(`kkiri-ai.netlify.app`)은 `HubEconomyProvider` 미연결로 구 `user_wallets` 잔액(예: 470개)과 예전 런칭 보너스·결제/환불 문구가 남아 있었고, 웹 허브(`kkiriplug.com`)는 한국어 전용이라 해외 뮤지션 유입 시 언어 전환 경로가 없었다. 또 `[새소식]` 모달에 DSP·콘솔 전문 용어가 많아 한눈에 이해하기 어려웠고, 영문 전환 시 카드 라벨 폭 초과로 2줄 꺾임·모바일 헤더 넘침 위험이 있었다.
- **해결:** `App.tsx`의 `studio` 모드를 `<AuthProvider>` + `<HubEconomyProvider>`로 감싸 스튜디오 6개 모듈(`useUnifiedEconomy`)·CORS(`main.py`)·위임 가드(`runtime.py`)까지 웹과 동일 원장으로 통일하고, 단독 앱을 핵심 4탭(`1곡 분석 · 사운드 보정 · 마스터링 · 라임`)으로 슬림화하며 구 런칭·환불·결제 복구 코드/문구를 모두 정리했다. 이어 `LanguageContext`를 도입해 **한국어 기본값은 유지**한 채 헤더 `KR | EN` 토글, 비한국어 브라우저 상단 안내 리본, `?lang=en` 직링크를 배치하고, 홈·새소식·인증·미션·플레이어·허브 임베드 스튜디오 5탭에 동적 라벨 폭(`68px→88px`)과 `whitespace-nowrap` 줄바꿈 방어 레이아웃을 적용했다.
- **결과:** 웹과 단독 앱 어디서든 동일한 무료 패스·미션 조개(`N/20`)로 동작하며, 해외 방문자도 깨짐 없는 1줄 헤더와 직관적 영문 UI로 스튜디오·차트 기능을 바로 체험할 수 있게 됐다.

### 13. 1곡 분석 ↔ 1트랙 보정 사전 진단 모순 해결 (저점수·공기감/리드 결함 트랙 오판)

- **문제:** 실전 록 데모(`사운드 완성도 55점`, `초고역 Air 3.2% 부족`, `리드 악기 존재감 보강 필요`, `True Peak +0.33 dBTP`)를 `1곡 분석` 직후 `1트랙 빠른 보정`으로 넘겼을 때, 정작 사전 진단이 `"믹싱 밸런스가 이미 매우 깔끔해요"`(`clean_mix_needs_master`, `skipped_dsp=True`)로 판정하며 DSP 보정을 건너뛰는 신뢰성 모순이 발생했다. 원인은 `mix_recipe.py`의 `core_mix_need_db` 합산식이 보컬·중저역 지표만 계산하고 인스트루멘탈 리드/킥(`inst_lead_gain_db`·`inst_kick_boost_db`) 및 초고역 공기감(`air_gain_db`·`silk_gain_db`) 보정값을 누락한 데다, 연동된 `analysis_payload`의 `engine_b_score`(사운드 점수)와 AI 사운드 닥터 처방(`feedback`)을 전혀 참조하지 않았기 때문이다.
- **해결:** `mix_recipe.py`에서 1곡 분석 `engine_b_score`와 믹스 영역 사운드 닥터 처방(공기감·보컬/리드 존재감·먹먹함·거침·치찰음·위상·트랜지언트·클리핑 — 순수 음압/편곡 항목 제외)을 직접 파싱해 실제 DSP 최소 개입 바닥(`silk_gain_db`·`air_gain_db`·`inst_lead_gain_db`·`vp_mid_boost_db`)과 `detected_issues`에 반영했다. 또한 `core_mix_need_db`에 인스트루멘탈·에어/실크·스테레오 폭·트랜지언트 보정값을 모두 포함하고, 사운드 점수 68점 미만 또는 믹스 보완 처방 존재 시 `core_mix_need_db >= 1.35` 일관성 가드를 적용해 오판을 차단했다.
- **결과:** 동일 조건 회귀 테스트(`test_linked_low_sound_score_and_doctor_warnings_never_skip_dsp`) 포함 22개 AI 믹싱/경제 단위 테스트를 모두 통과했고, `1곡 분석`이 보완을 지적한 트랙은 `1트랙 빠른 보정`에서 일관되게 실제 보정과 30초 A/B 비교가 실행되도록 바로잡았다.

### 14. 3장르 실전 음원 청감·계측 교차 검증 기반 마스터링 DSP 미세 튜닝 (과압착 · Side 이중 누적 해소)

- **문제:** 실제 웹 파이프라인(`1트랙 표준 보정 → AI 마스터링 균형`)으로 뽑은 3장르(팝록 발라드 · K-Pop · 힙합) 실전 음원을 LUFS 동일 음량 매칭 청음과 대역 계측으로 교차 비교한 결과, 1트랙 보정 엔진(`mix_recipe.py` / `mix_dsp_engine.py`)은 클리핑(`+0.28~+0.90 dBTP`)·치찰음·보컬 포켓·Do-No-Harm 판정이 정확했으나 마스터링 단계(`mastering_engine.py`)에서 3가지 공통 과개입이 발견됐다. ① `standard` 타깃 `-9.5 LUFS` + `soft_clip_thresh 0.76` 조합으로 후렴 크레스트와 PSR이 과하게 눌렸고, ② `mix_handoff`에서 `air_side_db`가 0으로 잠긴 손실 음원이나 이미 좁은 스테레오 보완이 끝난 트랙에도 Stage 4(`420Hz+` Side 쉘프 최대 `+0.8 dB`)가 덧씌워져 보컬 센터 집중도(`center_vocal_focus_db`)가 `0.62~1.30 dB` 하락했으며, ③ Stage 3 멀티밴드 High 밴드(`2.8kHz+`)의 낮은 Threshold(`+1.0 dB`)·빠른 Attack(`10ms`)으로 밝은 K-Pop/힙합 후렴의 `5k~16kHz` Mid가 약 `-1.0 dB` 둔해졌다.
- **해결:** `mastering_engine.py`에서 범용 3종 완만화를 적용했다. ① `standard` 목표 음압을 `-10.0 LUFS`(고LRA 곡 `-10.5 LUFS`)로 조정하고 `soft_clip_thresh 0.82`·`max_drive_bump 0.45`로 후렴 숨통을 확보했으며, ② `mix_handoff` 시 `air_side_db >= 0.30 dB`이면 마스터링 Side 확장을 `0 dB` 바이패스(미적용 시 상한 `0.35 dB` · 시작 주파수 `650Hz`로 상향)해 보컬 중역대 Side 간섭을 차단했다. ③ 멀티밴드 High 밴드 Threshold(`+2.0 dB`)·Attack(`14ms`)·Makeup(`0.55`)을 완화해 치찰음 피크만 정리하면서 고역 윤기를 보존하도록 수정했다.
- **결과:** 3곡 재계측 결과 모든 트랙이 `-1.02 dBTP`(클립 0샘플)를 유지한 채 후렴 크레스트(`+0.51~+1.25 dB`)와 PSR이 회복됐고, 센터 보컬 집중도 손실도 대폭 해소됐다(팝록 발라드 `8.04 → 8.41 dB` 역전). 동일 조건 `Engine B` 사운드 완성도 재평가에서도 원곡 대비 **팝록 `+10.7점`(`31.8→42.5`), K-Pop `+12.6점`(`74.8→87.4`), 힙합 `+27.1점`(`60.6→87.7`)** 상승을 확인했으며, 관련 회귀 테스트(`pytest` 34개)를 모두 통과했다.

### 15. 정밀 코칭 · 1트랙 보정 · 마스터링 공용 8회 IP 한도 충돌 및 ADMIN 우회 누락 해결 (2026-12-15)

- **문제:** `ADMIN 무제한` 표시가 뜬 관리자 계정을 포함해 실전 테스트 2~3곡 만에 풀버전 마스터링 화면에서 *"시간당 정밀 코칭 요청 한도(8회)를 초과했습니다"* 오류가 조기 발생했다. 원인을 추적한 결과 `routers/studio.py`의 3개 엔드포인트(`/api/deep-coach`, `/api/mix/render`, `/api/master-full`)가 Gemini 유료 API 방어용인 `DEEP_COACH_GUARD.check_quota()`(IP당 시간당 8회) 카운터 하나를 공유해 1곡당 최대 3회씩 동시 차감되고 있었으며, 조개 체크와 달리 `user_is_admin` 우회 분기도 빠져 있었다.
- **해결:** `deep_coach.py`의 `SupabaseShellGuard.check_quota()`에 `bucket` 파라미터를 도입해 **Gemini 청음 코칭(`deep_coach`: 시간당 20회 / 일일 400회)** 과 **순수 CPU DSP 렌더링(`audio_render`: 시간당 40회 / 일일 800회)** 한도·에러 메시지를 완전히 분리하고, `routers/studio.py` 3개 라우트 모두 관리자(`is_admin_email`)일 때 IP 시간당 한도를 우회(동시 실행 중복 방지 락은 유지)하도록 수정했다.
- **결과:** `test_audio_limits.py`에 버킷 독립성·429 분리 메시지·ADMIN 우회 단위 테스트를 추가해 검증을 마쳤으며, 한 명의 유저가 코칭·믹싱·마스터링을 반복 테스트하거나 다수 유저가 유입돼도 서로의 쿼터를 갉아먹지 않게 됐다.

### 16. 커뮤니티 글·댓글 수정/삭제, 안전 클릭 링크, UGC·RLS 보안 하드닝 & `[관리자]` 식별·보호 (2026-12-16)

- **문제:** 커뮤니티 게시판에 글 수정 및 댓글 수정/삭제 기능이 없었고 본문·댓글 내 URL을 클릭해 이동할 수 없었다. 또한 이를 단순히 열면 Supabase RLS `UPDATE` 특성상 클라이언트가 `edited_at` 삭제(`(수정됨)` 위조)·블라인드 셀프 해제·`studio_score` 조작을 시도하거나, 본문/댓글에 피싱(`user@evil.com`)·사설 IP 링크 및 주민번호·휴대폰 번호가 노출될 위험이 있었으며, 댓글 신고/블라인드와 관리자(`[관리자]`) 식별·신고/차단 보호도 비어 있었다.
- **해결:** ① `CommunityView.tsx`에 게시글 수정, 댓글 인라인 수정/삭제, `(수정됨)` 배지, React 기반 안전 링크 파서(`communitySafety.ts` `splitTextWithLinks` — `javascript:`/`data:`/`@` 스푸핑/사설 IP 차단 + 신뢰 음악·공식 도메인 외 이동 시 경고 모달), 주민번호·휴대폰 번호 등록 차단, 댓글 신고 및 차단 유저 댓글 숨김을 구현하고 `hub_routes.py`에 관리자 댓글 삭제(`DELETE /api/hub/community/comments/{comment_id}`)를 추가했다. ② Supabase 마이그레이션 `004`·`005`·`006`으로 댓글 RLS, 서버 강제 `edited_at` 및 보호 컬럼 불변 `BEFORE UPDATE` 트리거, 댓글 3건 자동 블라인드, 그리고 `auth.users` 이메일 기반 서버 자동 스탬핑 `is_admin_author`(`436dus@gmail.com` → 모든 방문자에게 `[관리자]` 표시, 사칭·신고·차단 DB 원천 차단)를 적용했다.
- **결과:** `communitySafety.test.ts` 단위 테스트(링크 파싱·피싱/IP 차단·개인정보 차단·수정 감지) 포함 프론트엔드 25개 테스트(`npm run check`)와 프로덕션 빌드(`npm run build`)를 모두 통과했고, 편의성과 UGC 법적·DB 보안 무결성을 동시에 확보했다.

### 17. 동적 진단 엔진·지식 뱅크 정합성 정비 및 스튜디오 3단계 파이프라인 이탈·무한 로딩 해결 (2026-12-17)

- **문제:** 동적 진단 엔진(`sound_doctor.py`)은 `M01`~`M18` 18종을 생성하는데 정적 지식 뱅크(`doctor_qa_kb.json`)에는 `M16`~`M18`이 비어 있었고, `60~71.9점` 밸런스 트랙이 `both_low`(데모 스케치) 플레이북으로 오분류되거나 `-0.09~0.00 dBTP` 구간에서 `"0dBTP 초과"` 모순 문구, `dBFS` 단위 오기, `genre_benchmarks` LUFS 괴리, 한·영(`localizeCoachingEn.js`) 음압 기준 불일치가 공존했다. 또한 스튜디오 실동선에서는 `1곡 분석` 직후 `2. AI 믹스+보정`으로 이동 시 취소된 마스터링 예열 상태가 `'loading'`에 고착돼 `3. AI 마스터링` 진입 시 무한 로딩에 걸릴 수 있었고, 보정·마스터링 파일명 접미사(`_KKIRI_POLISH_*` 등) 때문에 `앨범 커버` 매칭이 어긋나거나 마스터링 `Standard` 완료본(`-10.0 LUFS`)이 재분석에서 다시 `음압 미달(M08)` 경고를 받는 문제가 확인됐다.
- **해결:** ① `doctor_qa_kb.json`에 `M16`~`M18`과 `balanced_growth` 플레이북을 추가하고 `dBFS → LUFS` 단위·장르 타겟(`GENRE_LUFS_TARGETS`)·`_format_kb_tree()` 비변이 템플릿 치환·영문 `integrated_lufs` 연동을 한 번에 맞췄으며, `M16` 문구를 `tp_db > 0.0`과 `-1.0 dBTP 안전 실링 초과`로 분리했다. ② `AiStudioRoot.jsx`의 `cancelMasterPrewarm()`/`AbortError` 시 `'idle'` 즉시 복구 + `2000ms` 탭 가드 예열 및 `MasteringStudio.jsx`의 `masterPreviewId` 캐시 시딩으로 무한 로딩·중복 업로드를 차단했고, `originalFileName` 전달과 `AlbumCoverStudio.jsx` `stripKkiriExportSuffix()`로 보정·마스터링 파일의 커버 DNA·제목 매칭을 보장했다. ③ `X-KKIRI-Hub-Consumed: 1` 명시 헤더 및 `main.py` CORS 허용으로 도메인 무관 패스 이중 차감을 원천 봉쇄하고, 마스터링 `Standard` UI 라벨(`-10.0 LUFS`)과 `sound_doctor.py` `M08` 가믹스 임계치(`-2.5 LU`)를 통일하는 한편, `SingleAnalyzer.jsx`의 Deep Coach 카드 설명을 1순위 결함과 동적으로 연결해 전환 흐름을 매끄럽게 다듬었다.
- **결과:** 신규 회귀 테스트(`test_sound_doctor_kb_parity_and_bugfixes`, `localizeCoachingEn.test.js`) 포함 AI 백엔드 14/14(`test_analysis_commercial_validity.py` · `test_mastering.py`)와 프론트엔드 27/27(`npm run check`) 및 프로덕션 빌드(`npm run build`)를 모두 오류 없이 통과했다.

### 18. 1곡 분석(Sound Doctor) ↔ Deep Coach 진단 불일치·완성곡 과보정 차단 및 초경량 3단 수치 검증 루프 (2026-12-18)

- **문제:** `1곡 분석`은 이미 `sound_doctor.py`(M01~M18)와 `doctor_qa_kb.json`(24종)으로 우선순위·심각도·DAW 프리셋을 산출하지만, 프론트엔드가 Deep Coach 호출 시 이를 전달하지 않아 Gemini Audio가 매번 결함 3개를 단독 재추론하면서 1차·2차 진단 우선순위가 어긋나는 문제가 있었다. 특히 `CHART READY` 완성곡(및 마스터링 완료본)까지 억지로 단점 3개와 EQ 컷을 지어내는 과보정 위험이 컸다. 그렇다고 무거운 외부 그래프 프레임워크나 36초 오디오 전체 재생성 루프를 단순 도입하면 동기 HTTP 타임아웃(25~50초+)과 멀티모달 API 원가 2배 폭증이 발생하는 구조적 딜레마가 있었다.
- **설계 판단 & 해결:** 외부 패키지·메모리 추가(`0개`/`0MB`) 없이 정확도와 응답 속도를 동시에 잡기 위해 **"추론 다이어트 + 결정론적 검증 우선 + 오디오 제외 부분 패치"** 아키텍처(`deep_coach_verifier.py`)를 채택했다. ① `SingleAnalyzer.jsx`가 `sound_doctor_json` 요약과 `final_score`를 옵션 필드로 전달하고, 미전달 구버전 클라이언트는 서버가 `<2ms` 내에 자동 복원한다. ② 트랙 상태에 따라 `fix` · `polish`(76점+/tip 전용 `±0.5~1.8dB`) · `keep_and_shine`(완성곡 정적 EQ 컷 금지 · 1% 후렴 오토메이션 · `-1.0 dBTP` WAV 출고 가이드 + `MIX_BOTTLENECK` 태그 차단) 3모드로 프롬프트와 UI 라벨/공유 카드를 자동 전환한다. ③ `generationConfig`에 `_RESPONSE_SCHEMA` 정식 연결·`thinkingLevel: LOW`·`maxOutputTokens: 4096`(HTTP 400 호환 폴백 포함)을 적용해 기본 추론 지연을 단축했다. ④ 응답 직후 **1단 `<1ms` 결정론적 실측 스냅·안전 EQ 클램핑**(스포티파이 `-14 LUFS` 노멀라이제이션·목표 음압 오탐 분리) → **2단 부호 역전 등 모순 시에만 오디오 제외(Text-Only) 1회 마이크로 패치** → **3단 `DOCTOR_KB` 0ms 무오류 폴백**의 3단 검증 파이프라인을 연결했다.
- **결과:** 의존성과 메모리 부담 없이 기본 추론 지연을 낮추면서도 1곡 분석 ↔ Deep Coach 간 진단·수치·톤 일관성을 확보했고, 신규 테스트(`test_deep_coach_verification.py` 5건 및 `test_pipeline_contracts.py` 모듈 커버리지 계약 포함) 기준 AI 백엔드 37/37(`test_deep_coach_verification.py` · `test_pipeline_contracts.py` · `test_analysis_commercial_validity.py` · `test_audio_limits.py` · `test_hub_economy.py`)과 프론트엔드 30/30(`npm run check`) 및 프로덕션 빌드(`npm run build`)를 모두 오류 없이 통과했다.

### 19. 전구간(스튜디오·릴리즈·크리에이티브·경제) 이음새 단절·모순 감사 및 Phase 1~3 일괄 해결 (2026-12-18)

- **문제:** 각 개별 탭 단위로는 정상 동작하던 파이프라인에서도 탭·플랫폼 간 경계면을 교차 점검하자 복합 단절이 확인됐다. ① **스튜디오:** 보정 후 `mastering` 재전송 시 앞구간 기준 48kHz 물리 진단을 재사용하면서 풀트랙 LUFS와 어긋날 수 있었고, 브라우저 2트랙 믹스(`twoTrackDspCore.js`)·모바일 한계(4분 30초 초과 시 80MB 업로드 제한 방어를 위한 16-bit 폴백) 안내 및 마스터링 완료 후 중복 CTA 정리가 필요했다. ② **릴리즈:** `_KKIRI_*` 접미사가 붙은 보정/마스터 파일의 음원-트랙 자동 매칭, `handleQuickMetaChange` 이후 Step 2 `cellOverrides` 잔존, Safari/Firefox/모바일 환경 ZIP/CSV 폴백, PNG `iTXt`/JPEG XMP AI 생성 표지 자동 탐지 일관성이 불완전했다. ③ **크리에이티브·경제:** 비로그인 게스트→로그인 히스토리 병합 및 마이페이지 Supabase 삭제 동기화, 앨범 커버 `directTrack`·`jazz`/`rock` 장르 패리티, `ai_backend/hub_economy.py`의 `ai_mixing` 및 `newly_completed`/`shells_awarded` 누락이 있었다.
- **해결:** Phase 1~3로 나눠 경계면을 일괄 정비했다. ① **Phase 1(스튜디오):** 48kHz 물리 진단·풀트랙 LUFS 재앵커링(`mix_recipe.py` · `mix_dsp_engine.py`), 2트랙 Web Worker 실제 24-bit PCM WAV 출력 + `4분 30초(270s)` 초과/16-bit 폴백 시에만 조건부 고지 배지·토스트 노출(`AiMixingStudio.jsx`), `MasteringStudio.jsx` 불필요 `릴리즈로 보내기 →` CTA 제거, `SingleAnalyzer.jsx` 한·영 불일치 배너를 정리했다. ② **Phase 2(릴리즈):** `_KKIRI_*` 접미사 제거·`\b` 단어 경계 보존·3패스 유사도 매칭(`folderScanner.ts` · `releaseHelpers.ts`), `cellOverrides` 무효화·`docx_compiler.py` 빈 문자열 패치·`SheetCellPreview.track_index`, `JSZip(STORE)`/`.csv` 폴백, PNG `iTXt`/JPEG XMP AI 자동 감지를 연결했다. ③ **Phase 3(크리에이티브·경제):** `studioHistorySync.ts` 기반 게스트→로그인/마이페이지 클라우드 동기화, `AlbumCoverStudio.jsx` `directTrack` 잠금 해제 및 장르 패리티, `hub_economy.py` `ai_mixing` 및 미션 보상 패리티를 맞췄다.
- **결과:** 스튜디오→마스터링→커버/릴리즈→마이페이지·경제 원장 간 이음새 단절이 해소됐고, 단독 앱(`kkiri-ai.netlify.app`)까지 동일 파이프라인으로 동기화됐다.

### 20. Deep Coach "모순 제거 후 얕아짐" 역설 해결 및 허브·단독 앨범 커버 이중 경로 동기화 (`nano-banana-3` 승격) (2026-12-18)

- **문제:** ① Deep Coach는 #18의 1:1 앵커링·초보자용 단순화 제약(*"세부 노브 나열 금지"*) 적용 후 사운드 닥터와 모순은 사라졌지만, 첫 화면에 사운드 닥터와 같은 제목 3개가 반복되고 `구간 노트`·`3축 청음`이 뒷탭에 숨어 *"유료(조개 3개) 코칭 치고 깊이가 얕아졌다"*는 체감 한계가 생겼다. ② 앨범 커버 스튜디오에서는 `19,000곡` 차트 색감 통계와 아트 스타일의 그라데이션 색 막대가 UI상 중복처럼 보였고, 실제 `kkiriplug.com` 허브가 호출하는 `backend/app/api/hub_routes.py`(`/api/hub/generate-cover-single`)가 `ai_backend/routers/cover.py`와 갈라져 있어 `auto` 화풍 · `jazz` 장르 · `19,000곡` HEX 시그니처 컬러 · `1:1` 비율 지정 · AI XMP 메타데이터 삽입이 누락된 상태였다.
- **해결:** ① **Deep Coach 프로듀서 심층화 (모순 0% 유지):** `_RESPONSE_SCHEMA`와 `deep_coach.py`에 `producer_directing`(수치 너머 청음 디렉팅)·슬롯별 `audio_cue`(가사/악기 청음 근거)·`ear_check`(모노/A-B 완료 기준)를 추가하고, `plugin_and_knob`(`핵심 요약` 2단계)과 `daw_plugins`(5대 DAW 2~3단계 Bus/Dynamic EQ/Comp GR/Clipper→Limiter 시그널 체인)를 분리했다. `deep_coach_verifier.py`는 `_NON_EQ_DB_CONTEXT_RE`에 `Soft Clipper`/`Drive`/`Makeup`/`Send` 등을 보강해 프로 체인 수치를 오클램프하지 않으면서도 실측 스냅·극성 교정과 구형 페이로드 하위 호환을 그대로 유지하며, `SingleAnalyzer.jsx` 첫 화면에 클릭형 타임코드 스트립과 `producer_directing` 카드를 전면 배치했다. ② **앨범 커버 `AI 자동 디렉팅` & 허브 경로 완전 동기화:** `AlbumCoverStudio.jsx`의 그라데이션 막대와 강제 장르 추천을 제거하고 `art_style="auto"`(`AI 자동 디렉팅`) 기본값 + 이모지 없는 깔끔한 2단 화풍 UI로 개편했다. 동시에 `hub_routes.py`와 `cover.py` 양쪽 모두 `auto` 모드·`jazz`·`signature_colors` HEX 전달·`aspectRatio: "1:1"`·`trainedAlgorithmicMedia` XMP JPEG 경량화를 통일하고, 기본 이미지 모델을 1K 단가가 동일한 **`gemini-nano-banana-3`** 로 승격(`nano-banana-2.1 → 3.1-flash-image → 3.1-flash-lite-image → OpenAI gpt-image-1` 자동 폴백)했다.
- **결과:** Ruff 린트(`All checks passed!`), 릴리즈·허브 백엔드 `139 passed / 24 skipped`, AI 백엔드 `89 passed`, 프론트엔드 `npm run check` (`tsc -b` · `check:jsx` 0 오류 · Vitest `9 files / 38 passed`) 및 `npm run build` (`1,887` 모듈)가 모두 통과했다.

### 21. Deep Coach 분석 직후 간헐 502·본문 초 표기 정렬 및 1트랙 보정 상업곡 과보정·경로 모순 해결 (2026-12-18)

- **문제:** ① `1곡 분석` 직후 Deep Coach 호출 시 Uvicorn `async def` 엔드포인트 내부의 동기 블로킹(Gemini HTTP·ffmpeg·Supabase)과 2초 뒤 백그라운드 `masterPrewarm` 경합, `maxOutputTokens: 4096` 응답 잘림이 겹쳐 간헐 `HTTP 502`가 발생했고, 타임코드 버튼(`▶ 2:16`)과 달리 본문 텍스트는 36초 하이라이트 클립 기준 초(`24초 부근`)로 남아 전곡 시점과 어긋났다. ② `1트랙 빠른 보정`에서는 상업 완성곡(예: ATEEZ 'BAD', 사운드 92.5점)의 `제안(tip)` 설명 문장 속 단어(`보컬`·`먹먹함`·`어택`·`펀치`)와 MP3 손실 인코딩 `M16_TRUE_PEAK_CLIP`이 결함으로 오인되어 불필요한 보정이 걸렸고, `1곡 분석` 경유 vs 직접 업로드 간 진단 데이터가 달라 같은 곡의 판정이 엇갈렸다.
- **해결:** ① **Deep Coach 502 및 전곡 초 표기 정합성:** `ai_backend/routers/studio.py`의 동기 호출을 `asyncio.to_thread`로 오프로드하고, `SingleAnalyzer.jsx`가 Deep Coach 시작 전 `onCancelPrewarm`으로 백그라운드 프리워밍을 취소하며, `hub_economy.py`·프론트엔드에 일시적 `500/502/503/504` 1회 자동 재시도를 추가했다. `deep_coach.py`는 `maxOutputTokens`를 `8192`로 상향(잘림 시 1회 재시도 포함)하고, `clip_to_song_time_map`과 결정론적 `_rewrite_clip_relative_timestamps()`로 본문 클립 상대 초를 전곡 `M:SS`로 보정했다. ② **1트랙 보정 상업곡 보호·분석 선행 게이트·콘솔 슬림화:** `mix_recipe.py`가 `warning`/`critical` 등급의 믹스 카테고리(`cat_str`)만 결함으로 수집하고 `tip`/`good`·자유 문장(`txt_str`)·`M07~M16` 비믹스 모듈을 제외하도록 수정했으며, 고음압 완성곡(`sound_score >= 74` 또는 무결함 `>= 70`)의 스킵 임계치를 `2.0~2.2 dB`로 `mix_recipe.py`·`mix_dsp_engine.py` 양쪽에 동기화했다. `AiMixingStudio.jsx`는 `1트랙 빠른 보정`을 `1곡 분석` 선행 필수 흐름으로 통일(`2트랙 AI 믹스`는 분석 없이 무제한 무료 유지)하고, 보정 범위 안내를 상단 1줄 서브타이틀로 올려 3분할 강도 탭과 접이식 `적용된 보정 내역` 토글로 콘솔을 슬림화했다.
- **결과:** 상업 완성곡 회귀 테스트(`test_commercial_master_with_tip_only_and_mp3_true_peak_skips_dsp`)를 포함해 Ruff(`All checks passed!`), AI 백엔드 `92 passed`, 프론트엔드 `npm run check`(`38 passed`) 및 `npm run build`(`1,887` 모듈)가 모두 통과했다.

### 22. 경제 구조 정밀 점검 — Deep Coach 표기·로그인 `0/20` 깜빡임·환불/위임 헤더 보안 보강 (2026-12-19)

- **문제:** ① `README.md`(`f302f23`)에 Deep Coach 미션 무료 +1회 보너스가 있는 것처럼 잘못 기재됐고, `DailyMissionsModal`에서 무료 1회 소진 후 `일 2/3회`가 추가 무료처럼 오해될 여지가 있었다. ② 로그인 직후 `GET /api/hub/economy` 응답 전까지 상단 헤더·모달·마이페이지가 `0/20`으로 깜빡였다. ③ 보안 점검에서 `/api/hub/passes/refund`가 직전 차감 영수증 없이 클라이언트가 보낸 `shells_spent`를 그대로 환불할 수 있는 취약점, `X-KKIRI-Hub-Consumed: 1` 위임 헤더 스푸핑 및 재사용 가능성, `/api/mix/render` 원장 검증 누락, `cover.py`의 Gemini 디렉터 선호출 쿼터 누수, `ai_backend` 내 USD 서킷 브레이커 부재가 확인됐다.
- **해결:** ① **문서·UX 정리 (경제 값 변경 없음):** `README.md`의 Deep Coach 보너스 오기를 바로잡고 향후 BM 로드맵을 명시했으며, `DailyMissionsModal.tsx`에서 무료 소진 후 라벨을 깔끔한 `Deep Coach (추가 3조개)` / `일 N / 3회`로 정리했다. `HubEconomyContext.tsx`에 계정별 `sessionStorage` 스냅샷 캐시를 추가하고 미응답 시 `HubShell.tsx` · `AiStudioRoot.jsx` · `DailyMissionsModal.tsx` · `MyPageView.tsx`가 `0/20` 대신 `--/20`을 표시하도록 수정했다. ② **보안·원가 방어선 강화:** `backend`·`ai_backend` 양쪽 `hub_economy.py`에 차감 영수증(`_refundable_consumes`, 15분 TTL) 검증과 `issue_delegation_token`(HMAC-SHA256 1회성 토큰)을 도입하고, `ai_backend`에도 `mix_used` 컬럼 패리티(미마이그레이션 폴백 포함)를 맞췄다. `runtime.py`에 `verify_delegation_token`·`authorize_delegated_hub_use`(신뢰 Origin 필수 + 단조 리플레이 가드)·`AI_SPEND_BREAKER`(`$3.00/일`)를 추가해 `/api/predict`·`/api/deep-coach`·`/api/master-full`·`/api/mix/render`·`/api/generate-cover`에 연결하고, `cover.py`는 쿼터·예산 체크를 Gemini 디렉터 호출 **이전**으로 이동했다. 프론트엔드는 차감 응답의 `X-KKIRI-Hub-Token`을 함께 전달한다(`SingleAnalyzer.jsx` · `MasteringStudio.jsx` · `AiMixingStudio.jsx`).
- **결과:** 신규 회귀 테스트를 포함해 Ruff(`All checks passed!`), 허브 백엔드 `141 passed / 24 skipped`, AI 백엔드 `96 passed`, 프론트엔드 `npm run check`(`38 passed`) 및 `npm run build`(`1,887` 모듈)가 모두 통과했다.

### 23. Zero-Retention 2중 새로고침 보호, 크리에이티브 4탭 개편 & 커버 에디터 고도화 (2026-12-20)

- **문제:** ① Zero-Retention(서버 무보관) 구조 특성상 업로드한 음원·사진·릴리즈 서류가 브라우저 메모리에만 있어 `F5`·`Ctrl+R`·상단 `↻`·모바일 당겨서 새로고침 한 번에 작업물이 즉시 증발하는 취약점이 있었으나 `beforeunload` 가드가 전혀 없었다. ② 크리에이티브 탭에서 실사 기반 편집 수요와 AI 이미지 생성을 분리할 필요가 있었고, 초기 `커버 에디터`는 메인 텍스트 이동 범위 제한(`±0.35/±0.45`), 업로드 직후 원치 않는 자동 보정 적용, `90° 회전`/`구도 초기화` 아이콘 혼동 및 전체 초기화 확인 부재 등 UX 개선점이 있었다.
- **해결:** ① **Zero-Retention 2중 스마트 새로고침 보호 (`WorkGuardContext.tsx`):** `F5`/`Ctrl+R`/`Cmd+R` 입력 시 브라우저 기본 동작을 막고 `Zero-Retention · 원본 서버 무보관 보호` 커스텀 모달을 표시하며(AI 분석·렌더링 중에는 경고 강도 자동 승격), 마우스 `↻`·탭 닫기는 표준 `beforeunload`로 2중 방어하고 `overscroll-behavior-y: contain`으로 모바일 pull-to-refresh를 차단했다. 스튜디오·크리에이티브·릴리즈·파이프라인 **9개 작업 공간**의 실제 작업 상태만 스마트 감지(샘플·유휴 통과)하고, Google OAuth 리다이렉트 시에는 `suppressWorkGuardFor()`로 오탐을 방지했다. ② **크리에이티브 4탭 분리 & 커버 에디터 고도화:** `커버 에디터`(로컬 무료)·`AI 아트워크`(결과 직결 핸드오프)·`타이틀 선정`(2~5곡 3조개 · 6~10곡 5조개)·`작사 · 라임`으로 재편하고, `PhotoCoverEditor.tsx`/`photoCoverEngine.ts`에 전 화면 자유 드래그(`±0.88`)+중앙 자석 스냅(미리보기 전용 가이드), 데스크톱 `50:50` 균형 레이아웃(`440px`), `클린 원본` 기본값, 벡터 스티커 8종, 프레임 6종(`폴라로이드`/`35mm 필름`/`매거진 스플릿` 추가), 좌우 반전·`90°` 회전·`Focus` 구도 초기화, `드림 글로우`/`RGB 색수차`, 텍스트 효과 4종·기울기, 교체/초기화 확인 모달을 반영했다. 함께 릴리즈 기본 `.xlsx` OOXML 표준 재구축·템플릿 혼입 차단 및 Deep Coach/1트랙 보정/마이페이지 UI 정비를 완료했다.
- **결과:** 신규 단위 테스트(`WorkGuardContext.test.tsx` 6건 · `photoCoverEngine.test.ts` 5건 추가) 포함 프론트엔드 **`12 files / 63 passed`**, `tsc -b` · `check:jsx`(**0 errors**) · `vite build`(**1,891 modules**) 모두 통과했다.

### 24. 내 작업실(Beta) 구축·고도화 및 Cloudflare Pages SPA 404·서비스 워커 충돌 해결 (2026-12-21 ~ 2026-12-22)

- **문제:** ① 배포 직후 루트 `404.html`·`_redirects` 혼용으로 Cloudflare Pages 기본 SPA 폴백이 꺼져 `/studio` 등 직접 접속 시 `404`가 뜨고, 빈 캐시 `sw.js`의 `fetch` 가로채기가 리다이렉트 시 `TypeError: Failed to convert value to 'Response'`를 유발했다. ② 커뮤니티 `내 작업실(Beta)`에서는 끼리 캐릭터가 가구를 뚫고 들어가거나, 소품을 책상 위에 올릴 수 없고, `90°` 고정 회전·불균등 가격·간판 외부 링크 부재 등 완성도 보강이 필요했다.
- **해결:** ① 루트 `404.html`·`_redirects`를 제거하고 하위 경로 전용 `assets/404.html`·`audio/404.html`로 분리(`netlify.toml` 동기화), `sw.js` `v5` `fetch` 가로채기 제거 및 `_headers` `must-revalidate` 적용으로 SPA 라우팅과 캐시 안정성을 복구했다. ② `내 작업실(Beta)` 2.5D Canvas 엔진을 고도화해 타원형 가구 충돌·우회, 1단 소품 올려놓기(`parentUid`), `1°` 미세 회전 슬라이더·`Q/E` 단축키, YouTube/SoundCloud 허용목록 간판 링크(DB 무변경 `kkiri_pos` JSON 저장 + 외부 이동 확인 모달), 신규 맵 3종(`서울 루프탑` · `홍대 지하 합주실` · 무료 `눈 내리는 겨울 밤` + 초경량 창문 클리핑 눈 효과)과 무료 시즌·책상·소품 12종(총 맵 7종 · 소품·트로피 36종), 평탄화 가격(유료 맵 4 · 소형 1 · 중대형 2조개)을 반영했다.
- **결과:** 프론트엔드 `npm run check`(`14 files / 79 passed`), `npm run build`(`tsc -b`, `check:jsx`, `vite build`), 허브 백엔드 `test_studio_room.py`(`8 passed`) 모두 통과.

### 25. 2022~2023 학습 데이터 시차 해소 및 월간 최신 차트 실측 레퍼런스 v2 파이프라인 구축 (2026-12-28)

- **문제:** 2022~2023 학습 데이터와 하드코딩된 `monthly_chart_benchmark.json`만으로는 최신 상업 차트의 장르별 상대 톤 밸런스·템포·음향 트렌드 시차를 메우기 어려웠다. 그렇다고 30초 AAC 프리뷰로 전곡 마스터링 기준(LUFS · True Peak · 16kHz+)을 덮어쓰면 오히려 음압·고역 판정이 왜곡될 위험이 있었고, Apple RSS v2 장르 엔드포인트 404 및 iTunes Search 구곡 편향으로 9개 장르의 최신 표본을 고르게 확보하기도 불안정했다.
- **해결:** ① `009_chart_reference_tracks.sql`로 `public.chart_reference_tracks` 원장 테이블(2중 중복 방지 `apple_track_id` + `canonical_key`, RLS `service_role` 격리, 부분 인덱스)을 추가했다. ② `scripts/sync_chart_references.py`에 클래식 iTunes 장르별 Top Songs RSS 17개 피드(`enclosure` 30초 프리뷰 직접 추출), 요청 간격 제한·지수 백오프·서킷브레이커, 24개월·캐럴/노이즈 필터, 신형 `sb_secret_...` 및 레거시 JWT 호환, 지연 로드 LAION-CLAP 512차원 임베딩 추출, `min_samples=15`·70:30 EMA·`loudness` 불변 보호 가드를 구현했다. ③ `scoring_engine.py`·`main.py`·`runtime.py`·`deep_coach.py`·`SingleAnalyzer.jsx`를 연결해 기존 CLAP 임베딩 재사용(추가 추론 지연 `0ms`) 기반 `trend_bonus`(`-2.5~+3.5`), `reference_version >= 2` 시 레거시 덮어쓰기 차단, Deep Coach 시장 맥락(`latest_chart_reference`) 격리 주입, `YYYY.MM 차트 실측` 미니 배지를 반영하고 `.github/workflows/sync-chart-references.yml`(수동 시드 + 월간 자동 갱신 + Hugging Face AI Space 직접 업로드)로 자동화했다.
- **결과:** 신규 회귀 테스트 10종 포함 백엔드 `30 passed`, 프론트엔드 `npm run build` 0 오류를 확인했고, 실시간 드라이런에서 404/429 오류 없이 9개 전 장르 18~30곡(총 243곡) 유효 표본 확보를 검증했다.

---

## 로컬 실행 방법

```bash
git clone https://github.com/kkiri722/total_kkiri.git
cd total_kkiri

cd backend && uvicorn app.main:app --reload --port 8000
cd frontend && npm install && npm run dev              # http://127.0.0.1:5173 (통합 웹 hub 모드)
# 단독 스튜디오 앱 미리보기 (PowerShell): $env:VITE_APP_MODE='studio'; npm run dev
```

`.env` 파일은 포함되지 않으므로 `backend/.env.example`을 참고해 Supabase·CORS·LLM 키를 설정해야 한다.

## 앞으로의 계획

1. **`AI 믹스+보정` 실전 청감 기반 프리셋 고도화 & 커뮤니티 `[??? Next]` 후속 기능:** 정식 오픈된 1·2트랙 믹스 실전 피드백 기반 프리셋·음향 밸런스 보정 및 후속 기능 공개
2. **스튜디오 × 릴리즈 고도화:** 버전 비교(수정 전 vs 수정 후 리포트), 신규 유통사 양식 확장, 음원/커버 규격 원클릭 교정 안정화
3. **커뮤니티 & 자생 운영:** 트랙 쇼케이스·협업 보드 활성화, 비사업자 무료 원칙 유지 + 필요 시 BYOK/후원 기반 지속 운영 모델 검토
4. **글로벌 영문 2차 확장:** 해외 유저 유입 추이에 맞춰 `AI 믹스+보정` 세부 컨트롤, 마이페이지, 커뮤니티, 릴리즈 워크스페이스까지 순차 영문화 확장

---

> 상세 커밋 타임라인, 설계 보고서, 수익화 청사진은 [`docs/DEVELOPMENT_NOTES.md`](docs/DEVELOPMENT_NOTES.md)에서 확인할 수 있습니다.
