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
| 개발 기간 | 2026-11-11 ~ 2027-01-02 (`KKIRIAI` AI 엔진 11/11~ · `total_kkiri` 웹 허브 12/10~) |
| 개발 인원 | 1인 개발 (`kkiri722`) |
| 메인 웹 / AI 백엔드 | https://www.kkiriplug.com/ · https://kkiri722-kkiri722-hit-backend.hf.space |
| 단독 앱 (TWA 통합) / 레포 | https://kkiri-ai.netlify.app/ · [`total_kkiri`](https://github.com/kkiri722/total_kkiri) (통합 메인) · [`KKIRIAI`](https://github.com/kkiri722/KKIRIAI) (레거시 아카이브) |

---

## 왜 범용 웹 AI(Web Gemini · ChatGPT) 대신 KKIRI인가?

> *"그냥 MP3를 웹 제미나이·ChatGPT에 올려서 평가받으면 안 되나요?"* 에 대한 구조적 차이 정리

| 비교 항목 | 범용 웹 AI 채팅 (MP3 업로드) | KKIRI the plug |
|---|---|---|
| **물리적 계측 정확도** | 저샘플레이트 모노 토큰으로 압축 청음 → `LUFS`, `4x True Peak`, `M/S 위상`, `16kHz+ Air` **정확 계측 불가 (수치 추측)** | **`48kHz` 스테레오 ITU-R/AES 실측 DSP (`pro_dsp.py`)** + LLM 출력 수치 강제 스냅 검증(`deep_coach_verifier.py`) |
| **평가 일관성 & 기준선** | 모델·프롬프트·시점마다 점수·피드백이 달라지고 아첨 편향 존재 | 동일 음원에 **100% 동일한 계측 점수** + **9개 장르 상업 사운드 기준선** |
| **조언 → 실행 완결성** | 텍스트 조언으로 종료 (DAW·플러그인 없으면 실행 불가) | 진단 직후 **1트랙 보정 · 2트랙 로컬 믹스 → 6단계 `24-bit WAV` 마스터링 + 동일 음량 A/B 청음** 즉시 완료 |
| **미발매 음원 보안** | 무료 소비자 채팅 보관·외부 유출·모델 학습 우려 | 서버 음원 **`finally` 즉시 파기(Zero-Retention)** · 2트랙 믹스·커버 에디터·릴리즈 검수 **무업로드 로컬 처리** |
| **유통사 납품 직결** | 유통 양식·DDEX·커버 규격 작업 불가 | **OOXML 서식 보존 엑셀/워드 패치**, `3000×3000` XMP 커버, **DDEX ERN 4.3 ZIP** 원스톱 패키징 |
| **정직한 한계** | 열린 다회차 창작 상담(가사 개사·코드 진행 토론)은 범용 채팅이 더 유연 | KKIRI는 **정형화된 음향·발매 진단 & 실제 오디오/문서 실행**에 집중 (Deep Coach 멀티모달 청음은 전곡 최대 4분 경량 오디오) |

---

## 주요 기능

| 영역 | 하는 일 |
|---|---|
| 홈 | 3D 끼리 매니저 히어로 (3포즈 14초 전환 · 클릭 즉시 챗봇 열기) · 2트랙 보정 전후 실제 A/B 청음 · 크리에이티브 4종 · AI 아트워크 부채꼴 쇼케이스 · 릴리즈 4단계 · `[새소식]` · `KR \| EN` 글로벌 토글 |
| 스튜디오 | `1곡 분석`(발매 완성도 **`RELEASE SCORE`** · 비로그인 3초 샘플 리포트 체험 `KR/EN` · DAW 트랜스포트 파형·5대역 스펙트럼 미터 · Sound Doctor · `오디오 DNA`(48kHz 정밀 계측 · 플랫폼별 재생 음압 비교 · 6대 사운드 성향) · Deep Coach `전곡 정밀 청취 최대 4분`) · `AI 믹스+보정`(1트랙 보정 · 보컬+비트 2트랙 로컬 믹스 `5종 사운드 프리셋 · 프리셋별 라이브 사운드 프로파일 · 7단계 48kHz DSP`) · `AI 마스터링`(24-bit 48kHz WAV 단독) |
| 크리에이티브 | `커버 에디터`(로컬 `3000×3000` · 비로그인 샘플 체험 / 업로드·저장 무료 로그인, 조개 0개) · `AI 아트워크`(2단계 쇼케이스 + 구도·프롬프트 강도 조절 워크벤치 · 곡 DNA 연동 1장 → 에디터 직결) · `타이틀 선정`(장르 적응형 훅 · 4축 공정 비교 `구조 38% · 훅 22% · 트렌드 15% · 사운드 25%` · 발매 목적 3모드 · 랜덤 블라인드 15초 A/B · AI A&R 브리핑 · 2~5곡 3조개 · 6~10곡 5조개) · `작사 · 라임`(한·영 음운 분석 · 2단계 문맥 라임 추천) |
| 릴리즈·발매 | 유통사 제출 서류(XLSX·DOCX)·DDEX ZIP·납품 폴더 자동 생성 4단계 도구 (샘플 폴더 1클릭 체험 · 자료 투입 → 확인 → 엑셀 배율·전체화면 검수 & 저장 전 미정리 항목 점검 가드 → 저장) |
| 커뮤니티 | `내 작업실`(맵 7종 · 소품·트로피 36종 · 간판 링크 · 공개 갤러리 & 하트) · 게시판(`피드백` · `AI` · `협업`) · 퀴즈(`120문항 3분 퀴즈`) |
| 마이 · 고객지원 | 내 계정 · 작업 기록 · 조개/패스 현황 · **`끼리 매니저`**(정식 출시 · 하이브리드 RAG + D-Day 역산/플레이북 안내 챗봇 · 중앙 모달) |

## 기술 스택 & 구조

```text
[통합 웹 — www.kkiriplug.com (Cloudflare Pages, hub)]
[단독 스튜디오 TWA 앱 — kkiri-ai.netlify.app (Netlify, VITE_APP_MODE=studio)]
        ├──→ [Hub 백엔드 — backend/ (HF Space)]        릴리즈 컴파일러, 조개·패스 원장, 퀴즈, 커뮤니티 관리, 타이틀 AI A&R 브리핑, 끼리 매니저
        ├──→ [AI 백엔드 — ai_backend/ (HF Space)]     48kHz Pro DSP + LAION-CLAP + CatBoost + 믹스·마스터링 + 커버·라임
        └──→ [Supabase]                                통합 Auth, hub_*·community_*·chart_reference_tracks 원장
```

- **Frontend:** React 19, Vite 6, TypeScript 5.8 (`strict`), Tailwind CSS 4(`@container`), `wavesurfer.js`, Web Worker 48kHz 5초 청크 DSP 엔진, `docx-preview`, `jspdf`, `jszip`, GTM/GA4
- **Backend / ML · DSP:** FastAPI, Uvicorn (`2 vCPU / 16GB`), `librosa` 48kHz, `scipy`, `soundfile`, `LAION-CLAP`, `CatBoostRegressor`, `torch`, `cmudict`, `RapidFuzz`
- **AI / Data / 배포:** Gemini API(선택 기능 전용: Deep Coach·커버 디렉팅·비정형 메모 보조·타이틀 AI A&R 브리핑·끼리 매니저) / OpenAI·Anthropic 폴백, Supabase, Resend (Custom SMTP), Cloudflare Pages, Netlify, Hugging Face Spaces, GitHub Actions

---

## 주요 구현

### 1. 1곡 분석 · Sound Doctor · Deep Coach (`RELEASE SCORE`)

> **외부 LLM 경계:** 기본 `1곡 분석 · 1/2트랙 믹스 · 6단계 마스터링 · 작사·라임 · 릴리즈 규칙 파서`는 **외부 LLM 호출 `0% ($0)`** 자체 DSP/규칙 엔진으로 동작한다. Gemini API는 `Deep Coach` · `AI 아트워크 디렉팅` · `비정형 메모 보조` · `타이틀 AI A&R 브리핑` · `끼리 매니저`에만 선택 연동한다.

단일곡 **`RELEASE SCORE` (발매 완성도 점수)** 는 **우뇌 70% + 좌뇌 30% + 장르별 상업 사운드 기준선 보정(`-2.5~+3.5점`)** 으로 산출한다. *(타이틀 선정은 4축 공정 비교 `구조 38% · 훅 22% · 트렌드 15% · 사운드 25%` 및 장르 적응형 훅 점수 기반으로 발매 목적 3모드 지원)*

| 진화 단계 | 비중 (좌:우) | 핵심 변경 | 전환 계기 (검증으로 발견한 문제) |
|---|---|---|---|
| **Stage 0** | `100 : 0` | Spotify 인기도 `CatBoostRegressor` 단독 | 0등급 68% 분류 착시 · 13만 합성 데이터 편향 폐기 · 잔잔한 곡 저평가(장르 편향) |
| **Stage 1** | `75 : 25` | `LAION-CLAP` 멀티모달 최초 결합 | 분위기·질감 보조는 됐으나 몇 dB를 줄일지 정량 처방 근거 부재 |
| **Stage 2** | `55 : 45` | `48kHz Pro DSP` + Sound Doctor 추가 | 31곡 6kHz 테스트로 뼈대 vs 음질 분리 검증, 그러나 `GroupKFold` 재감사에서 좌뇌 누수·MIR 인기도 천장(`R² 0.45~0.55`) 확인 |
| **Stage 3 (현재)** | **`30 : 70`** | **`RELEASE SCORE` + 장르별 상업 기준선 + 하드 클리핑 3중 계측** | 히트 확률 착시 폐기, 직접 계측하는 사운드 완성도 중심으로 전환 (`최대 1.56×` 훼손 변별) |

- **우뇌 70% (`scoring_engine.py` · `pro_dsp.py`):**
  - `48kHz` ITU-R/AES 물리 DSP 계측 **78% (총점 기여 `54.6%`)** — 통합 LUFS, LRA, 4x True Peak, **포맷 무관 하드 클리핑 샘플 비율(`0.1%` 초과 비례 감점 · 상한 `14.5점`)**, M/S 스테레오 폭·120Hz 위상, 보컬-머드 분리도, 핑크노이즈 틸트
  - `LAION-CLAP` 멀티모달 모델 **22% (총점 기여 `15.4%`)** — **오디오와 텍스트 설명의 짝(Audio-Text Contrastive)을 학습한 모델**로, 프롬프트 유사도를 통해 장르·6대 믹싱 결함을 제로샷 진단
- **좌뇌 30% (`CatBoostRegressor`):** 정제된 **Spotify 음원 인기도 데이터** 기반 곡 구조·장르 경향성 참고 지표. *(실서비스 배포본 `best_catboost_regressor.cbm`은 초기 정제본 `73,975곡` 학습본이며, 사후 독립 재검증은 `(track_name, artists)` 중복 등을 재정제한 `N=75,026곡` 기준 별도 수행)* 동일 **`CatBoostRegressor` 5-Fold `GroupKFold`** 재검증 기준 장르 평균 `R² 0.4574 → 0.4783`(**`ΔR² +0.0208`**), Top15% `PR-AUC 0.198`(랜덤 `0.165`), `Spearman ρ 0.124`. *(상세 검증 수치·한계 및 LightGBM 교차 비교·발표 Q&A: [`docs/MODEL_VALIDATION_AND_QA.md`](docs/MODEL_VALIDATION_AND_QA.md))*
- **장르별 상업 음향 기준선:** 9개 장르의 상업 음원 기준선(상대 톤 밸런스 `250Hz~14kHz` · 보컬-머드 분리도 · BPM/에너지 중앙값 · CLAP 임베딩)을 내부 DB에 주기적으로 반영해 `trend_bonus`와 Deep Coach 시장 맥락 판단에 활용한다. 전곡 마스터링 기준(`LUFS` · True Peak `-1.0 dBTP` · `16kHz+`)은 고정 유지한다.
- **Sound Doctor (`sound_doctor.py`):** 동적 18종(`M01~M18`) · 지식 뱅크 24종(`doctor_qa_kb.json`)으로 실측 기반 1차 처방 제시 (보컬/인스트루멘탈 자동 분기)
- **Deep Coach (`deep_coach.py` · `deep_coach_verifier.py`):** **`22.05kHz 56kbps` 경량 전곡 오디오(최대 4분)** 정밀 청취와 Sound Doctor 상위 3개 모듈 앵커를 결합해 `Fix` · `Polish` · `Keep & Shine` 3모드로 자동 전환한다. UI를 **2탭(`구간 노트` | `3축 정밀 청음`)**으로 단순화해 각 구간 노트 카드에 **섹션 라벨 · 실측 배지 · 범용 1~2단계 처방 · 귀로 확인 기준**을 통합하고, `<8초` 타임스탬프 중복 제거 가드와 `<1ms` Stage 1 실측 수치 스냅/클램핑 검증을 적용한다 (로그인 시 일 1회 무료).
- **캐시 기반 3초 샘플 리포트 체험 (`sample-theme-report.json`):** 비로그인 방문자도 서버 호출·비용 `0원`으로 `1차 음향 수치 계측`(AI 사운드 닥터)과 `2차 AI 전곡 직접 청취`(Deep Coach 한·영 리포트 포함)를 3초 만에 즉시 체험할 수 있으며, `WorkGuard`·퍼널·자동 믹스 연동에서 실제 사용자 음원과 완전히 격리된다.

### 2. AI 믹스+보정 & 6단계 AI 마스터링

- **`1트랙 빠른 보정` (`mix_recipe.py` · `mix_dsp_engine.py`):** `1곡 분석` 선행 결과를 연동해 `원곡 보존(Polish)` / `표준(Balanced)` / `적극 보정(Rescue)` 3모드를 구조적으로 분리하고, 48kHz 물리 계측(어두운 톤 보호 · 13–21kHz 손실 절벽 감지 · 결함 충돌 잠금 · PLR 스케일링) 기반 M/S 다이나믹 보정 + LUFS 매칭 30초 A/B를 제공한다.
- **`2트랙 AI 믹스` (`twoTrackDspCore.js`):** 전용 Web Worker가 **5종 사운드 캐릭터 프리셋**(`보컬 선명 · 단단한 펀치 · 몽환 공간감 · 따뜻한 질감 · 드라이 밀착`)과 **7단계 48kHz 로컬 DSP 파이프라인**(싱크·소프트 게이트 → 방 공명 노치/260Hz 머드 컷 → 보컬 라이더·FET/Opto → 한국어 비율 디에서 → 톤 매칭·ADAA 14% → 덕킹 플레이트 리버브·75/105ms 슬랩백 딜레이 → 6밴드 Trackspacer·120Hz SC 글루)으로 5초 청크 단위 보컬+비트 믹싱을 브라우저 로컬에서 무제한 무료 처리한다(Zero-Upload · 서버 비용 `0원`).
- **`AI 마스터링` (`mastering_engine.py`):** `28Hz/115Hz M/S HPF → 적응형 EQ → 3밴드 Linkwitz-Riley 글루 컴프 → M/S 스테레오 폴리스 → 4x 소프트 클리퍼 → 4x True-Peak 리미터(-1.0 dBTP)` (Soft `-11.5` / Standard `-10.0` / Loud `-8.2 LUFS`, 24-bit 48kHz WAV 단독).

### 3. 크리에이티브 · 릴리즈 컴파일러 · 끼리 매니저 · 무료 순환 경제

- **커버 에디터 (로컬 무업로드 · 조개 0개 무제한):** 비로그인 1클릭 끼리 루프탑 샘플 커버 체험 지원, 내 사진 업로드 및 `3000×3000` JPG/PNG · `9:16` 스토리 커버 저장은 무료 로그인 후 무제한 이용. 룩북 6종 · 프레임 6종 · 고급 설정 아코디언 · IPTC/XMP 자동 분기. **AI 생성 커버 수동 업로드 및 릴리즈 규격 자동 보정 시에도 `trainedAlgorithmicMedia` XMP 메타를 자동 보존**한다(인공지능기본법 대응).
- **AI 아트워크 · 타이틀 선정 · 작사·라임:** **`16,004곡` 실제 앨범 색채 TF-IDF 시그니처 팔레트** → Gemini 색채·무드 디렉팅 → `gemini-nano-banana-3` 생성(2단계 쇼케이스 · 구도 5종 · 프롬프트 반영 강도 3단 · 다단계 자동 폴백) · 2~10곡 타이틀 선정(4축 공정 비교 `구조 38% · 훅 22% · 트렌드 15% · 사운드 25%` · 장르 적응형 훅 점수 · 발매 목적 3모드 · 랜덤 블라인드 15초 A/B & 내 귀 투표 · 트랙순서 조정 · Zero-Retention AI A&R 브리핑) · **한·영 음운 분석 + 2-Stage 문맥 리랭킹 라임 추천**(한국어 7대 음운 변동 + CMU ARPAbet으로 약한 마디를 짚고, 사전 후보를 벌스 문맥에 가상 대입해 예상 밀착도·박자 균형 개선폭 순으로 재정렬 · 블라인드 순위 검증 `Spearman ρ 0.7143 → 0.8407` · 외부 LLM `0%` 무제한 무료).
- **끼리 매니저 (정식 출시 · 하이브리드 RAG 챗봇):** 홈 히어로 3D 마스코트(3포즈 14초 크로스페이드) 및 좌측 하단 메뉴에서 중앙 모달로 진입. 기본 가이드·실시간 패스/조개 조회는 횟수 미차감, D-Day 발매 역산·6대 상황별 플레이북·후속 대화 연결은 Gemini LLM(`일 10회 무료`)으로 처리하며 읽기 전용·대화 원문 서버 미보관(자정 자동 정리)·프롬프트 인젝션/범위 밖 차단 적용. **`history` 개인정보 마스킹·XML 이스케이프·숫자 오염 차단, 환불/심사통과/저작권 보장 금지 출력 가드레일, 존댓말 오탐 해소 및 반려·저작권·미션 오류 정밀 안내**를 적용한다.
- **릴리즈·발매 컴파일러:** `sanitizer` → 규칙 파서 → 39규칙 QA → `precision gate` 다중 방어선, `ooxml_patcher.py` · `docx_compiler.py` XML 직접 패치로 유통사 원본 서식·수식 보존, **OOXML 전체 엔트리 스트리밍 압축 해제 한도(`단일 15MB · 누적 35MB`) 및 정산 CSV 수식 인젝션 방어**, 보관함 수동 셀 수정값·리스크 게이트 영속 복원, DDEX ERN 4.3 ZIP · 로컬 음원/커버 규격 검수.
- **순환형 무료 경제 & 저비용 아키텍처 (월 `$12~$14` · 고정 `$9` + API `$3~$5`):** 유료 결제 없이 일일 무료 패스(1곡 분석 `10회`, 비로그인 1곡 분석 `IP당 일 3회 제한`, 마스터링 `1~3회`, Deep Coach `1회`, 1트랙 비교 `6회`, 2트랙 믹스·커버 에디터·라임·마스터링 A/B 무제한) + 미션 조개(`20개 상한 · 30일 FIFO`)로 운영한다. 기본 코어 5종은 외부 LLM `0%` 자체 엔진으로 처리하고 선택 연동 5종만 Gemini API를 호출하며, **비로그인 메모 AI 일 5회 제한, 위임 완료 스탬프 기반 사후 환불 차단·기존 만료일 보존, `Origin` 스푸핑 차단, 실비용 기반 USD 서킷 브레이커, 미션 서버 검증, 작업실 64-stripe 락·구매 실패 보상 환불·공개 방 UGC 필터**, 월 `$9` 단일 워커 제한형 스레드 풀(`max_workers=4`)·`MAX_CONCURRENT_MASTER_FULL=1` OOM 방어, `visitedTabs` 지연 마운트·`JSZip` 동적 로드·게시판 지연 조회, **Zero-PII 퍼널 계측(`trackFunnel`: 기능별 `start/success/fail/abandon`, 커스텀 파라미터 0개)** 으로 원가와 어뷰징을 통제한다.
- **실서비스 이메일 인증 보안:** `Resend Custom SMTP`(`kkiriplug.com` · `noreply@kkiriplug.com` · 한국어 다크 카드 템플릿), `Confirm email` 필수, **회원가입 필수 동의 체크박스(`만 14세 이상 · 이용약관 · 개인정보 수집·이용 및 국외 이전`, `2027-01-02-v1`), 개인정보보호법 제28조의8 국외 이전 표·탈퇴 예외 투명 고지**, 프론트+Supabase 이중 비밀번호 정책(`8~128자 · 영문+숫자 · 취약 비번 46종 차단`, 기존 6자 로그인 호환), `비밀번호 찾기/재설정`(`PASSWORD_RECOVERY` 자동 모달) · 인증 메일 60초 재발송, 5회 실패 10분 잠금(잠금 키 해시화), 탈퇴 시 로컬 캐시·대화 기록 일괄 정리 및 한국어 오류 안내(`localizeAuthError`)를 통합 허브·단독 앱 공통 적용한다.

---

## 핵심 트러블슈팅 (Top 6)

### 1. [ML · 오디오 신뢰성] 좌뇌 ML 데이터 누수 정직 재검증(`CatBoost GroupKFold`), `70:30` 개편 & 하드 클리핑 역전 버그 해결

- **문제:** 0등급 68% 불균형 분류 착시와 130k 합성 데이터 편향(블라인드 R² `0.6506`)을 폐기한 뒤에도, 초기 문서의 `Anchor R² 0.9803`·불균형 `Accuracy 78%`(전부 0 예측 `83.5%` 미만) 오용, 원석 게이트 하한 `65.0` 고정 부풀림, 하드 클리핑 음원이 True Peak 감점을 LUFS 상승으로 상쇄해 오히려 점수가 오르는 역전 버그가 확인됐다.
- **해결:** `scripts/evaluate_model_honest_cv.py`를 배포본 동일 `CatBoostRegressor` 기본으로 교체해 아티스트 분리 `GroupKFold(N=75,026)`와 `Precision/Recall/F1/PR-AUC/Spearman ρ`를 공개하고, 단일곡 비중을 **`우뇌 70% : 좌뇌 30%` (`RELEASE SCORE`)**·원석 게이트 하한 `5.0`으로 전환했다. 이어 `pro_dsp.py`에 3중 하드 클리핑 샘플 비율 계측(`±1.0` 레일 · 스케일 불변 플랫톱 · MP3 9탭 플래토)과 포맷 무관 감점(`0.1%` 초과 비례 · 상한 `14.5점`, MP3 TP 관용 분리)을 도입했다.
- **결과:** 기존 `55:45` 대비 음질 훼손 변별력이 `6kHz` 로우패스 `-5.8 → -8.5점`, 저음압 데모(`-16 LUFS`) `-18.2 → -28.3점`, **`+6dB` 하드 클리핑 `-14.7 → -22.9점` (`LUFS 맞춤 -7.9점`)** 으로 최대 **`1.56배`** 선명해졌고, `tanh` 소프트 리밋·정상 MP3 오버슈트는 오탐 `0점`으로 분리된다.

### 2. [성능 · 자원 최적화] 2-vCPU 1곡 분석 22초 병목 규명, 4x 리미터 메모리 피크 제거 & 프론트 번들 경량화

- **문제:** HF Space(`2-vCPU`) 실서비스에서 웜 상태 분석이 ~22초 걸리고 로딩 바가 6.6초 만에 `100%`에 도달해 멈춘 것처럼 보였으며, 4x 오버샘플링 리미터의 전곡 일괄 할당은 긴 곡에서 RAM 피크를 유발했다. 또한 통합 웹·단독 앱 합병 직후 초기 `index` 번들과 `SingleAnalyzer` 청크가 비대해졌다.
- **해결:** `pro_dsp.py` 48kHz STFT 1회 공유, `main.py` 중복 45초 HPSS·`beat_track` 제거, 23문장 CLAP 텍스트 캐싱, 5초 청크 단위 4x 리미터 및 점근형 로딩 UI(`최대 95%` + `STEP 01→04`)를 적용했다. 프론트엔드는 `HubShell`·`reportCardCanvas` 지연 로드 분리와 `check-jsx-safety.mjs` 빌드 게이트 + `vite:preloadError` 자동 복구를 연결했다.
- **결과:** 로컬 웜 분석이 **`3.60s → 2.41~2.60s`** 로 단축되고 2-vCPU OOM 없이 안정 처리되며, 초기 `index` 번들은 **`94.45 kB → 46.56 kB (-51%)`**, `SingleAnalyzer` 청크는 **`102.38 kB → 88.15 kB (-13.9%)`** 로 줄었다.

### 3. [오디오 DSP · 청감 검증] 1곡 분석 ↔ 1트랙 보정 진단 모순, 상업곡 과보정 차단 & 3장르 실전 마스터링 튜닝

- **문제:** 1곡 분석이 `사운드 55점`(Air 부족·클리핑)으로 진단한 록 데모를 1트랙 보정이 `"이미 깔끔해요"`로 건너뛰는 모순(`core_mix_need_db`에 인스트루멘탈·Air 항목 누락)과, 반대로 상업 완성곡의 `tip` 문구·MP3 True Peak를 결함으로 오인해 과보정하는 문제가 발생했다. 3장르 실전 청음 교차 검증에서는 마스터링 Side 이중 누적과 후렴 과압착도 발견됐다.
- **해결:** `mix_recipe.py`가 `warning/critical` 믹스 모듈만 파싱하도록 필터링하고 사운드 점수 `<68점` 일관성 가드·`intentional_warm`/MP3 절벽 보호를 추가했다. 2트랙 믹스는 전용 Web Worker 48kHz 5초 청크 + 보컬 트리거 6밴드 Trackspacer 덕킹으로 전환했고, `mastering_engine.py`는 `standard -10.0 LUFS` · `soft_clip_thresh 0.82` · `mix_handoff` 시 Side 확장 바이패스로 튜닝했다.
- **결과:** 3장르 실전 음원 모두 **`-1.02 dBTP`(클립 0샘플)** 를 유지하며 후렴 크레스트(`+0.51~+1.25 dB`)와 보컬 센터 집중도가 회복됐고, 동일 조건 사운드 완성도가 팝록 **`+10.7`**, K-Pop **`+12.6`**, 힙합 **`+27.1점`** 상승했다.

### 4. [LLM 엔지니어링 · 비용/지연] Deep Coach 간헐 502 장애·시간 표기 불일치 해결 및 36초 → 최대 4분 전곡 청취

- **문제:** Uvicorn `async def` 내부의 동기 블로킹(Gemini HTTP·ffmpeg)과 2초 뒤 `masterPrewarm` 경합·`maxOutputTokens: 4096` 잘림이 겹쳐 간헐 `HTTP 502`가 발생했고, 36초 하이라이트 청음은 긴 후렴에 타임코드가 몰리며 5종 DAW JSON이 출력 토큰의 ~45%를 차지했다. 단순 전곡 확장 시에는 지연 `+10.1초`·비용 `+63%`(`27.10s / 81.28원`)가 급증했다.
- **해결:** 동기 호출을 `asyncio.to_thread`로 오프로드하고 Deep Coach 진입 시 프리워밍 취소·`maxOutputTokens: 8192`·전곡 `M:SS` 타임스탬프 보정을 적용했다. 이어 `22.05kHz 56kbps` 경량 전곡 인코딩(`0:00~240s`)으로 전환하면서 중복 5종 DAW JSON을 제거해 구간 노트 카드에 `섹션 라벨·실측 배지·범용 처방·귀로 확인`을 통합하고, `<8초` 중복 가드와 `deep_coach_verifier.py` 3단 수치 검증(`<1ms` 스냅 → Text-Only 패치 → KB 폴백)을 연결했다.
- **결과:** 36초(`16.96s / 49.84원`) 대비 **`16.50s / 49.28원` (`-0.46초 · -0.56원`)** 으로 더 빠르고 저렴하게 **최대 4분 전곡 정밀 청취**를 달성했고, Sound Doctor 우선순위 이탈·완성곡 과보정·`sections` 폴백 `KeyError`를 원천 차단했다.

### 5. [파일 컴파일 · 데이터 보호] 유통사 엑셀 서식 파손(OOXML 직접 패치), `batch-zip` 500 적발 & Zero-Retention 2중 보호

- **문제:** `openpyxl`로 유통사 엑셀을 재저장하면 원본 서식·수식·병합셀이 파손됐고, EP E2E 검증 중 `POST /api/export/batch-zip`의 `NameError: name 'request' is not defined` 500 오류가 적발됐다. 또한 Zero-Retention(서버 무보관) 구조에서는 `F5`/`Ctrl+R`/모바일 당겨서 새로고침 한 번에 작업물이 즉시 증발하는 UX 취약점이 있었다.
- **해결:** `ooxml_patcher.py`·`docx_compiler.py`로 ZIP 내부 XML만 직접 패치해 원본 서식을 보존하고, `routes.py` `export_batch_zip` 시그니처와 들여쓰기를 수정했다. 프론트엔드는 9개 작업 공간의 실제 작업 상태를 감지하는 `WorkGuardContext` 2중 새로고침 보호(단축키 커스텀 모달 + `beforeunload` + `overscroll-behavior-y: contain`)를 구축하고, 백엔드는 빠른 3 / 무거운 2 세마포어와 처리 직후 `finally` 파기를 분리했다.
- **결과:** 유통사 원본 엑셀 서식 **100% 보존** · `batch-zip` 포함 릴리즈 전 엔드포인트 **`200 OK` (`3.7~149.4ms`)** · 실수 새로고침 작업 유실 차단 및 서버 원본 음원 무보관을 동시에 달성했다.

### 6. [보안 · 경제 원장 · 배포 인프라] 환불/위임/IP 스푸핑 방어, 쿼터 충돌 분리 & Cloudflare Pages SPA 404·SW 충돌 복구

- **문제:** 컨테이너 재시작 시 로컬 조개가 초기화됐고, 무영수증 환불(`/api/hub/passes/refund`)·`X-KKIRI-Hub-Consumed` 헤더 스푸핑·`X-Real-IP`/`XFF` 우회 위험, Deep Coach와 마스터링의 IP 시간당 8회 한도 공용 충돌, 배포 직후 루트 `404.html`/`_redirects` 혼용으로 인한 SPA `404` 및 `sw.js` `fetch` 가로채기 `TypeError`가 확인됐다.
- **해결:** `Supabase` 영구 원장(`20 Cap · 30일 FIFO`) + 15분 TTL 차감 영수증 검증 + HMAC-SHA256 1회성 위임 토큰 + `$2/$3` 일일 서킷 브레이커를 도입하고, IP 버킷을 `deep_coach`(20/h)와 `audio_render`(40/h)로 분리했다. 양쪽 백엔드(`backend`·`ai_backend`)에서 `X-Real-IP` 무조건 신뢰를 제거하고 공식 Cloudflare Edge CIDR(`_CLOUDFLARE_EDGE_NETS`) 및 `XFF` 우측 첫 공용 IP 추출을 적용했으며, Vite 해시 번들 `/chunks/*` 분리(`immutable` 1년 캐시) + `chunks/`·`assets/`·`audio/`·`data/` 하위 경로별 `404.html`(`no-store`)로 SPA 폴백 오캐시를 원천 차단하고 `sw.js v5` `fetch` 제거·TWA `assetlinks.json` 이관으로 배포 라우팅을 복구했다.
- **결과:** 재배포 원장 무유실, 보안·어뷰징 회귀 테스트 전량 통과, `kkiriplug.com` SPA 직접 접속 및 `kkiri-ai.netlify.app/.well-known/assetlinks.json` **`200 OK`** 무중단 통합을 유지하고 있다.

> 전체 엔지니어링 트러블슈팅 아카이브는 [`docs/TROUBLESHOOTING_ARCHIVE.md`](docs/TROUBLESHOOTING_ARCHIVE.md), 모델 재검증 리포트 및 발표 Q&A 5문항은 [`docs/MODEL_VALIDATION_AND_QA.md`](docs/MODEL_VALIDATION_AND_QA.md)에서 확인할 수 있습니다.

---

## 검증 · 테스트 현황

| 영역 | 명령 / 스위트 | 결과 | 검증 범위 |
|---|---|---|---|
| **Hub 백엔드** | `pytest backend/tests` | **`237 passed`** *(24 skipped)* | 릴리즈 OOXML/DDEX 컴파일러, ZIP/CSV 보안, 경제 원장, 작업실, 커뮤니티, 타이틀 AI A&R 브리핑, 끼리 매니저 가드레일·플레이북·KB 동기화, IP 스푸핑 방어 |
| **AI 스튜디오 백엔드** | `pytest ai_backend` | **`129 passed`** | `30:70` 점수 · 장르 적응형 타이틀 스코어링 · 하드 클리핑 7종 · 상업 기준선 보정 · 1/2트랙 믹스 · 마스터링 · Deep Coach 검증 · Zero-Retention · 보안 |
| **프론트엔드** | `npm --prefix frontend run check` & `test:e2e` | **`122 passed`** *(21개 파일)* · E2E **`6 passed`** | TypeScript `strict`(`tsc -b`), `check:jsx` 0 오류, Vitest, `dist`/`dist-studio` 듀얼 빌드 및 Playwright E2E 스모크 게이트 |
| **CI/CD 자동화** | GitHub Actions | **자동 게이트 운영** | 백엔드 테스트 통과 시에만 HF Space 배포 |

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

## 현재 한계 & 앞으로의 방향성

### 현재 인정하는 2가지 한계
1. **웹 HF Space(`2-vCPU`) 체감 지연 (~22초):** 로컬 웜 분석은 `2.41s`까지 최적화했으나 무료·저가 CPU 서버 한계로 웹 분석 시 체감 대기 시간이 남아 있다.
2. **초기 유입·리텐션 검증 단계:** 기능 완성도 대비 실사용자 모수가 아직 작아 체험 → 재방문 루프의 실측 데이터를 더 축적해야 한다.

### 단계별 성장 & 기술 로드맵
1. **STEP 1 · 실사용자 검증:** 초기 실유저 `100명` 확보 및 체험 → 재방문 데이터 축적, 실전 상업 마스터 vs 미믹싱 데모 검증셋 확충
2. **STEP 2 · 서버 티어 전환:** 유입 임계치 돌파 시 고성능 서버로 전환해 웹 분석 응답을 `~22초 → 3초대`로 단축
3. **STEP 3 · 좌뇌 30% 전면 업그레이드 구상 *(차후 검토 · 미구현)*:** 억지 인기도 예측을 넘어 곡 자체의 음악적 완성도를 정량화하는 방향으로 교체 검토
   - **1순위 `Chordonomicon`:** 67.9만 곡 화성·코드 진행 확률표(경량 JSON · 우뇌 음향 계측과 0% 중복 · Deep Coach 화성 근거 확장)
   - **2순위 `Meta Audiobox Aesthetics`:** 실서비스 배포 가능 모델 중 음질(`PQ`)을 제외하고 즐거움(`CE`)·구성(`PC`) 축만 반영
4. **코드·글로벌 지속 개선:** `SingleAnalyzer.jsx` 점진 모듈화(`reportCardCanvas` 지연 로드 완료 → `DeepCoach`·`SoundDoctor`·`AudioDna` 순차 분리) 및 글로벌 영문 2차 확장(`AI 믹스+보정` 세부 컨트롤·마이페이지·커뮤니티·릴리즈)

---

> 상세 개발 타임라인과 설계 노트는 [`docs/DEVELOPMENT_NOTES.md`](docs/DEVELOPMENT_NOTES.md)에서 확인할 수 있습니다.
