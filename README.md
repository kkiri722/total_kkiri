# KKIRI the plug

아티스트·창작자가 미발매 데모를 **48kHz 물리 수치로 진단**하고, **직접 다듬어 24-bit WAV로 추출**하고, **유통사 발매 서류까지 혼자 끝내는** 무료 웹 워크스페이스.  
약 6~7년간 음악을 했던 경험을 바탕으로, 외주 비용과 유통 서류 때문에 막막했던 작업을 한곳에 모았다.

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![CatBoost](https://img.shields.io/badge/CatBoost-FFCC00?style=flat-square&logo=catboost&logoColor=black)
![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=flat-square&logo=supabase&logoColor=white)

## 한눈에 보기

- **서비스 구성:** 홈 · 스튜디오(음향) · 크리에이티브(기획) · 릴리즈·발매 · 커뮤니티 · 마이 **6탭 통합 웹 허브** (`한국어 기본 · 상단 KR | EN 토글 & ?lang=en 글로벌 진입 지원`)
- **단일 통합 레포 (`total_kkiri`):** 통합 웹(`www.kkiriplug.com` · Cloudflare Pages `hub`), 단독 스튜디오 TWA 앱(`kkiri-ai.netlify.app` · Netlify `VITE_APP_MODE=studio` · v2.0 4탭 · 수동 배포), 허브 백엔드(`backend/` → HF Space), AI 스튜디오 백엔드(`ai_backend/` → HF Space) **4개 프로덕션 타깃을 일괄 관리·배포**한다
- **Zero-Retention · Zero-Upload:** 분석·마스터링 음원은 처리 직후 서버에서 즉시 삭제(`finally`)하며 AI 학습에 쓰지 않고, 2트랙 믹스·커버 에디터·릴리즈 검수는 브라우저 로컬에서 처리한다. 작업 중 실수 새로고침·탭 닫기는 2중 보호(`WorkGuardContext`)로 막는다
- **수익 정책:** 유료 결제 없음. 웹과 단독 앱 모두 매일 무료 패스 + 출석·미션 조개(`20개 상한 · 30일 FIFO`)로만 운영한다

| 구분 | 내용 |
|---|---|
| 개발 기간 | 2026-11-11 ~ 2026-12-28 (`KKIRIAI` AI 엔진 11/11~ · `total_kkiri` 웹 허브 12/10~) |
| 개발 인원 | 1인 개발 (`kkiri722`) |
| 메인 웹 / AI 백엔드 | https://www.kkiriplug.com/ · https://kkiri722-kkiri722-hit-backend.hf.space |
| 단독 앱 (TWA 통합) / 레포 | https://kkiri-ai.netlify.app/ · [`total_kkiri`](https://github.com/kkiri722/total_kkiri) (통합 메인) · [`KKIRIAI`](https://github.com/kkiri722/KKIRIAI) (레거시 아카이브) |

---

## 왜 범용 웹 AI(Web Gemini · ChatGPT) 대신 KKIRI인가?

> *"그냥 MP3를 웹 제미나이·ChatGPT에 올려서 평가받으면 안 되나요?"* 에 대한 구조적 차이 정리

| 비교 항목 | 범용 웹 AI 채팅 (MP3 업로드) | KKIRI the plug |
|---|---|---|
| **물리적 계측 정확도** | 저샘플레이트 모노 토큰으로 압축 청음 → `LUFS`, `4x True Peak`, `M/S 위상`, `16kHz+ Air` **정확 계측 불가 (수치 추측)** | **`48kHz` 스테레오 ITU-R/AES 실측 DSP (`pro_dsp.py`)** + LLM 출력 수치 강제 스냅 검증(`deep_coach_verifier.py`) |
| **평가 일관성 & 기준선** | 모델·프롬프트·시점마다 점수·피드백이 달라지고 아첨 편향 존재 | 동일 음원에 **100% 동일한 계측 점수** + **9개 장르 최근 24개월 상업곡 월간 실측 표본(2026-12 초기 적재 기준 243곡)** 기준선 |
| **조언 → 실행 완결성** | 텍스트 조언으로 종료 (DAW·플러그인 없으면 실행 불가) | 진단 직후 **1트랙 보정 · 2트랙 로컬 믹스 → 6단계 `24-bit WAV` 마스터링 + 동일 음량 A/B 청음** 즉시 완료 |
| **미발매 음원 보안** | 무료 소비자 채팅 보관·외부 유출·모델 학습 우려 | 서버 음원 **`finally` 즉시 파기(Zero-Retention)** · 2트랙 믹스·커버 에디터·릴리즈 검수 **무업로드 로컬 처리** |
| **유통사 납품 직결** | 유통 양식·DDEX·커버 규격 작업 불가 | **OOXML 서식 보존 엑셀/워드 패치**, `3000×3000` XMP 커버, **DDEX ERN 4.3 ZIP** 원스톱 패키징 |
| **정직한 한계** | 열린 다회차 창작 상담(가사 개사·코드 진행 토론)은 범용 채팅이 더 유연 | KKIRI는 **정형화된 음향·발매 진단 & 실제 오디오/문서 실행**에 집중 (Deep Coach 멀티모달 청음은 전곡 최대 4분 경량 오디오) |

---

## 주요 기능

| 영역 | 하는 일 |
|---|---|
| 홈 | 닥터 끼리 히어로 · 2트랙 보정 전후 실제 A/B 청음 · 스튜디오 4종 퀵패널 · 릴리즈 4단계 · 차트 TOP 10 · `[새소식]` · `KR \| EN` 글로벌 토글 |
| 스튜디오 | `1곡 분석`(발매 완성도 **`RELEASE SCORE`** · 48kHz 음향 계측 · Sound Doctor · Deep Coach `전곡 정밀 청취 최대 4분`) · `AI 믹스+보정`(1트랙 보정 · 보컬+비트 2트랙 로컬 믹스) · `AI 마스터링`(24-bit 48kHz WAV 단독) |
| 크리에이티브 | `커버 에디터`(로컬 `3000×3000` · 비로그인 샘플 체험 / 업로드·저장 무료 로그인, 조개 0개) · `AI 아트워크`(곡 DNA 연동 1장 → 에디터 직결) · `타이틀 선정`(2~5곡 3조개 · 6~10곡 5조개) · `작사 · 라임`(한·영 라임 보조) |
| 릴리즈·발매 | 유통사 제출 서류(XLSX·DOCX)·DDEX ZIP·납품 폴더 자동 생성 4단계 도구 (자료 투입 → 확인 → 검수 → 저장) |
| 커뮤니티 | `내 작업실`(맵 7종 · 소품·트로피 36종 · 간판 링크 · 공개 갤러리 & 하트) · 게시판(`피드백` · `AI` · `협업`) · 퀴즈(`120문항 3분 퀴즈` · `실시간 차트 6초 퀴즈`) |
| 마이 · 고객지원 | 내 계정 · 작업 기록 · 조개/패스 현황 · **`끼리 매니저 (Beta)`**(하이브리드 RAG 안내 챗봇) |

## 기술 스택 & 구조

```text
[통합 웹 — www.kkiriplug.com (Cloudflare Pages, hub)]
[단독 스튜디오 TWA 앱 — kkiri-ai.netlify.app (Netlify, VITE_APP_MODE=studio)]
        ├──→ [Hub 백엔드 — backend/ (HF Space)]        릴리즈 컴파일러, 조개·패스 원장, 퀴즈, 커뮤니티 관리, 끼리 매니저
        ├──→ [AI 백엔드 — ai_backend/ (HF Space)]     48kHz Pro DSP + LAION-CLAP + CatBoost + 믹스·마스터링 + 커버·라임
        └──→ [Supabase]                                통합 Auth, hub_*·community_*·chart_reference_tracks 원장
```

- **Frontend:** React 19, Vite 6, TypeScript 5.8 (`strict`), Tailwind CSS 4(`@container`), `wavesurfer.js`, Web Worker 48kHz 5초 청크 DSP 엔진, `docx-preview`, `jspdf`, `jszip`, GTM/GA4
- **Backend / ML · DSP:** FastAPI, Uvicorn (`2 vCPU / 16GB`), `librosa` 48kHz, `scipy`, `soundfile`, `LAION-CLAP`, `CatBoostRegressor`, `torch`, `cmudict`, `RapidFuzz`
- **AI / Data / 배포:** Gemini API(선택 기능 전용: Deep Coach·커버 디렉팅·비정형 메모 보조·끼리 매니저) / OpenAI 폴백, Supabase, Apple Music RSS + iTunes Genre Top Songs RSS(월간 실측 배치), Cloudflare Pages, Netlify, Hugging Face Spaces, GitHub Actions

---

## 주요 구현

### 1. 1곡 분석 · Sound Doctor · Deep Coach (`RELEASE SCORE`)

> **외부 LLM 경계:** 기본 `1곡 분석 · 1/2트랙 믹스 · 6단계 마스터링 · 작사·라임 · 릴리즈 규칙 파서`는 **외부 LLM 호출 `0% ($0)`** 자체 DSP/규칙 엔진으로 동작한다. Gemini API는 `Deep Coach` · `AI 아트워크 디렉팅` · `비정형 메모 보조` · `끼리 매니저`에만 선택 연동한다.

단일곡 **`RELEASE SCORE` (발매 완성도 점수)** 는 **우뇌 70% + 좌뇌 30% + 월간 차트 실측 v2 보정(`-2.5~+3.5점`)** 으로 산출한다. *(타이틀 선정은 다곡 편곡·대중성 비교 중심 `55:45`)*

- **우뇌 70% (`scoring_engine.py` · `pro_dsp.py`):**
  - `48kHz` ITU-R/AES 물리 DSP 계측 **78% (총점 기여 `54.6%`)** — 통합 LUFS, LRA, 4x True Peak, **포맷 무관 하드 클리핑 샘플 비율(`0.1%` 초과 비례 감점 · 상한 `14.5점`)**, M/S 스테레오 폭·120Hz 위상, 보컬-머드 분리도, 핑크노이즈 틸트
  - `LAION-CLAP` 멀티모달 모델 **22% (총점 기여 `15.4%`)** — **오디오와 텍스트 설명의 짝(Audio-Text Contrastive)을 학습한 모델**로, 프롬프트 유사도를 통해 장르·6대 믹싱 결함을 제로샷 진단
- **좌뇌 30% (`CatBoostRegressor`):** 정제된 **Spotify 음원 인기도 데이터** 기반 곡 구조·장르 경향성 참고 지표. *(실서비스 배포본 `best_catboost_regressor.cbm`은 초기 정제본 `73,975곡` 학습본이며, 사후 독립 재검증은 `(track_name, artists)` 중복 등을 재정제한 `N=75,026곡` 기준 별도 수행)* 동일 **`CatBoostRegressor` 5-Fold `GroupKFold`** 재검증 기준 장르 평균 `R² 0.4574 → 0.4783`(**`ΔR² +0.0208`**), Top15% `PR-AUC 0.198`(랜덤 `0.165`), `Spearman ρ 0.124`. *(상세 검증 수치·한계 및 LightGBM 교차 비교·발표 Q&A: [`docs/MODEL_VALIDATION_AND_QA.md`](docs/MODEL_VALIDATION_AND_QA.md))*
- **월간 최신 차트 실측 레퍼런스 v2 (`sync_chart_references.py` · `sync-chart-references.yml`):** 매월 Apple Music RSS + 클래식 iTunes 장르별 Top Songs RSS(17개 피드)에서 **최근 24개월 상업곡 월간 실측 표본(2026-12 초기 적재 기준 9개 장르 243곡, 장르당 18~30곡 · 512차원 CLAP 임베딩 100% 포함)** 의 30초 프리뷰를 수집·분석한다. 전곡 마스터링 기준(`LUFS` · True Peak `-1.0 dBTP` · `16kHz+`)은 절대 덮어쓰지 않고 **상대 톤 밸런스(250Hz~14kHz)·보컬-머드 분리도·BPM/에너지 중앙값(70:30 EMA)·512차원 CLAP 센트로이드**만 Supabase(`chart_reference_tracks`, RLS `service_role` 격리)에 적재해 `trend_bonus`와 Deep Coach 시장 맥락에 내부 반영한다(FAQ 안내).
- **Sound Doctor (`sound_doctor.py`):** 동적 18종(`M01~M18`) · 지식 뱅크 24종(`doctor_qa_kb.json`)으로 실측 기반 1차 처방 제시 (보컬/인스트루멘탈 자동 분기)
- **Deep Coach (`deep_coach.py` · `deep_coach_verifier.py`):** **`22.05kHz 56kbps` 경량 전곡 오디오(최대 4분)** 정밀 청취와 Sound Doctor 상위 3개 모듈 앵커를 결합해 `Fix` · `Polish` · `Keep & Shine` 3모드로 자동 전환한다. UI를 **2탭(`구간 노트` | `3축 정밀 청음`)**으로 단순화해 각 구간 노트 카드에 **섹션 라벨 · 실측 배지 · 범용 1~2단계 처방 · 귀로 확인 기준**을 통합하고, `<8초` 타임스탬프 중복 제거 가드와 `<1ms` Stage 1 실측 수치 스냅/클램핑 검증을 적용한다 (로그인 시 일 1회 무료).

### 2. AI 믹스+보정 & 6단계 AI 마스터링

- **`1트랙 빠른 보정` (`mix_recipe.py` · `mix_dsp_engine.py`):** `1곡 분석` 선행 결과를 연동해 `원곡 보존(Polish)` / `표준(Balanced)` / `적극 보정(Rescue)` 3모드를 구조적으로 분리하고, 48kHz 물리 계측(어두운 톤 보호 · 13–21kHz 손실 절벽 감지 · 결함 충돌 잠금 · PLR 스케일링) 기반 M/S 다이나믹 보정 + LUFS 매칭 30초 A/B를 제공한다.
- **`2트랙 AI 믹스` (`twoTrackDspCore.js`):** 전용 Web Worker가 48kHz 5초 청크 단위로 보컬+비트 믹싱을 브라우저 로컬에서 무제한 무료 처리한다(Zero-Upload · 서버 비용 `0원`).
- **`AI 마스터링` (`mastering_engine.py`):** `28Hz/115Hz M/S HPF → 적응형 EQ → 3밴드 Linkwitz-Riley 글루 컴프 → M/S 스테레오 폴리스 → 4x 소프트 클리퍼 → 4x True-Peak 리미터(-1.0 dBTP)` (Soft `-11.5` / Standard `-10.0` / Loud `-8.2 LUFS`, 24-bit 48kHz WAV 단독).

### 3. 크리에이티브 · 릴리즈 컴파일러 · 무료 순환 경제

- **커버 에디터 (로컬 무업로드 · 조개 0개 무제한):** 비로그인 1클릭 끼리 루프탑 샘플 커버 체험 지원, 내 사진 업로드 및 `3000×3000` JPG/PNG · `9:16` 스토리 커버 저장은 무료 로그인 후 무제한 이용. 룩북 6종 · 프레임 6종 · 고급 설정 아코디언 · IPTC/XMP 자동 분기.
- **AI 아트워크 · 타이틀 선정 · 작사·라임:** `gemini-nano-banana-3` 기본 모델(다단계 자동 폴백) · 2~10곡 SVG 에너지 서사 비교 · 한국어 7대 음운 변동 + CMU ARPAbet 라임 맵.
- **릴리즈·발매 컴파일러:** `sanitizer` → 규칙 파서 → 39규칙 QA → `precision gate` 다중 방어선, `ooxml_patcher.py` · `docx_compiler.py` XML 직접 패치로 유통사 원본 서식·수식 보존, DDEX ERN 4.3 ZIP · 로컬 음원/커버 규격 검수.
- **순환형 무료 경제 (유료 결제 없음):** 일일 무료 패스(1곡 분석 `10회`, 마스터링 `1~3회`, Deep Coach `1회`, 2트랙 믹스·커버 에디터·라임·마스터링 A/B 무제한) + 미션 조개(`20개 상한 · 30일 FIFO`). HMAC-SHA256 1회성 위임 토큰, 환불 영수증 검증, 이중 USD 일일 서킷 브레이커, 프록시 안전 IP 추출로 어뷰징과 원가를 방어한다.

---

## 대표 트러블슈팅 (Top 4)

### 1. 좌뇌 ML 누수·지표 오용 정직 재검증(`CatBoost GroupKFold`), `70:30` 개편 & 하드 클리핑 전용 페널티

- **문제:** 초기 문서의 `Anchor R² 0.9803`은 분할 혼선으로 재현이 안 됐고, 불균형 데이터(`pos_rate 0.165`)에서 `"상위 15% 정확도 78%"`는 전부 `0`만 찍는 기준(`83.5%`)보다 낮았다. 또한 원석 게이트 하한이 `65.0`으로 고정돼 거친 데모가 부풀려졌고, 하드 클리핑 음원은 True Peak만으로는 LUFS 상승분을 상쇄하지 못했다.
- **해결:** `scripts/evaluate_model_honest_cv.py`를 배포 모델과 동일한 **`CatBoostRegressor`** 기본으로 교체해 아티스트 분리 `GroupKFold(N=75,026)`를 재실행하고 `Precision/Recall/F1/PR-AUC/Spearman ρ`로 전면 교체했다. 단일곡 점수 비중을 **`우뇌 70% : 좌뇌 30%` (`RELEASE SCORE`)** 로 역전하고 원석 게이트 하한을 `5.0`으로 수정했으며, `pro_dsp.py`에 3중 하드 클리핑 샘플 비율 계측(`±1.0` 레일 · 스케일 불변 플랫톱 · MP3 고역 리플 완화 플래토) 및 포맷 무관 감점(`0.1%` 초과 비례 · 상한 `14.5점`, MP3 TP 관용과 분리)을 도입했다.
- **결과:** 기존 `55:45` 대비 음질 훼손 하락폭이 `6kHz` 로우패스 `-5.8점 → -8.5점`, 저음압 데모(`-16 LUFS`) `-18.2점 → -28.3점`, **`+6dB` 하드 클리핑 `-14.7점 → -22.9점` (`LUFS 맞춤: -7.9점`)** 으로 최대 **`1.56배` 더 선명하게** 변별되며, `tanh` 소프트 리밋·정상 MP3 오버슈트는 오탐 `0점`으로 분리된다.

### 2. 1·2트랙 AI 믹스 물리 한계 극복 & 3장르 실전 청음 기반 6단계 마스터링 튜닝

- **문제:** 1트랙 단순 배율은 어두운 R&B·어쿠스틱 원곡 톤을 훼손하고 상업 완성곡의 `제안(tip)` 문구까지 결함으로 오진했으며, 3장르 실전 음원 교차 검증에서 마스터링 Side 이중 누적과 과압착이 발견됐다.
- **해결:** `mix_recipe.py`를 3모드 구조 분리 · `intentional_warm`/MP3 절벽 보호 · `warning/critical` 믹스 모듈 필터링으로 고도화하고, `mastering_engine.py`는 `standard -10.0 LUFS` · `soft_clip_thresh 0.82` · `mix_handoff` 시 Side 확장 바이패스로 미세 튜닝했다.
- **결과:** 3장르 모두 `-1.02 dBTP`(클립 0샘플)를 유지한 채 크레스트·보컬 센터 집중도가 회복됐고, 동일 조건 사운드 완성도가 팝록 `+10.7`, K-Pop `+12.6`, 힙합 `+27.1점` 상승했다.

### 3. Deep Coach 전곡 정밀 청취 전환(비용·속도 동시 개선), 3단 수치 검증 & 월간 차트 실측 v2

- **문제:** 36초 하이라이트 청음은 긴 반복 후렴에 타임코드 4개가 몰리고(`2:36` 중복) 5종 DAW JSON이 출력 토큰의 ~45%를 차지했으며, 단순 전곡 확장(`[B]`)은 시간 `+10.1초`·비용 `+63%`(`27.10s / 81.28원`)가 급증했다. 또한 Sound Doctor 우선순위 이탈·완성곡 과보정 위험과 `sections` 폴백 `KeyError: 'energy'`, 구형 Spotify 기준선 시차가 있었다.
- **해결:** `encode_full_track_mp3_bytes`(`0:00~240s`, `22.05kHz 56kbps`)로 전환하고 중복되던 5종 DAW 탭/JSON을 제거해 `timecode_notes` 카드에 **`섹션 라벨 · 실측 배지 · 범용 처방 · 귀로 확인`**을 통합했다. `<8초` 중복 제거 가드, Stage 1 수치 스냅/클램핑 확장, `KeyError` 수정 및 `SingleAnalyzer` 번들 분리(`reportCardCanvas` 지연 로드)를 함께 적용하고, `sync_chart_references.py` + GitHub Actions로 매월 17개 iTunes 장르 RSS(2026-12 초기 적재 243곡, 512차원 CLAP 100%)의 **상대 밸런스만** 격리 수집했다.
- **결과:** Deep Coach가 36초(`16.96s / 49.84원`) 대비 **`16.50s / 49.28원` (`-0.46초 · -0.56원`)** 으로 더 빠르고 저렴해지면서 **최대 4분 전곡 정밀 청취**를 달성했고, `SingleAnalyzer` 청크는 **`102.38 kB → 88.15 kB` (`-13.9%`)** 로 경량화됐다.

### 4. Zero-Retention · Zero-Upload, 유통사 OOXML 서식 보존 & 무료 순환 경제 방어선

- **문제:** 미발매 음원 유출 부담, `openpyxl` 재저장 시 유통사 엑셀 서식·수식 파손, 컨테이너 재시작 시 조개 초기화, `X-Forwarded-For` 선두 위조를 통한 레이트 리밋 우회 위험이 있었다.
- **해결:** 음원 즉시 파기(`finally`) + 브라우저 로컬 처리 + `WorkGuardContext` 2중 새로고침 보호, `ooxml_patcher.py`/`docx_compiler.py` XML 직접 패치, Supabase 원장(`20 Cap · 30일 FIFO`) + HMAC 위임 토큰 + USD 서킷 브레이커 + **양쪽 백엔드(`backend` · `ai_backend`) `X-Real-IP` 무조건 신뢰 제거, 공식 Cloudflare Edge IPv4/IPv6 CIDR 자동 인식(`_CLOUDFLARE_EDGE_NETS`) 및 `XFF` 우측 첫 공용 IP 추출** 을 적용했다.
- **결과:** 원본 음원 무보관 · 원본 엑셀 서식 100% 보존 · 재배포 시 원장 무유실 · 백엔드/프론트엔드 자동 테스트 통과를 유지하고 있다.

> 전체 25개 엔지니어링 트러블슈팅 아카이브는 [`docs/TROUBLESHOOTING_ARCHIVE.md`](docs/TROUBLESHOOTING_ARCHIVE.md), 모델 재검증 리포트 및 발표 Q&A 5문항은 [`docs/MODEL_VALIDATION_AND_QA.md`](docs/MODEL_VALIDATION_AND_QA.md)에서 확인할 수 있습니다.

---

## 로컬 실행 방법 (3 터미널)

```bash
git clone https://github.com/kkiri722/total_kkiri.git
cd total_kkiri

# 1) Hub 백엔드 (릴리즈·경제·커뮤니티·챗봇) — http://127.0.0.1:8000
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# 2) AI 스튜디오 백엔드 (분석·믹스·마스터링·커버·라임) — http://127.0.0.1:8001 (ffmpeg 필요)
cd ai_backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8001

# 3) 프론트엔드 — http://127.0.0.1:5173 (통합 웹 hub 모드)
cd frontend
npm install && npm run dev
# 단독 스튜디오 앱 미리보기 (PowerShell): $env:VITE_APP_MODE='studio'; npm run dev
```

`.env` 파일은 저장소에 포함되지 않습니다. `backend/.env` · `ai_backend/.env` · `frontend/.env`에 Supabase URL/키, 허용 CORS, `VITE_API_BASE_URL`, `VITE_AI_API_URL`, 선택 AI 기능용 `GEMINI_API_KEY`를 각 환경에 맞게 설정해 주세요.

## 앞으로의 계획

1. **실전 음원 검증 확대:** 실전 상업 마스터 vs 미믹싱 데모 음원 검증셋 확충 및 장르별 톤 코리도 정교화
2. **`SingleAnalyzer.jsx` 점진 모듈화:** `reportCardCanvas` 지연 로드 분리 완료(`102.38 → 88.15 kB`), 후속 핵심 UI 섹션(`DeepCoach`, `SoundDoctor`, `AudioDna`) 안전 분리
3. **글로벌 영문 2차 확장:** `AI 믹스+보정` 세부 컨트롤, 마이페이지, 커뮤니티, 릴리즈 워크스페이스 영문화 확장

---

> 상세 개발 타임라인과 설계 노트는 [`docs/DEVELOPMENT_NOTES.md`](docs/DEVELOPMENT_NOTES.md)에서 확인할 수 있습니다.
