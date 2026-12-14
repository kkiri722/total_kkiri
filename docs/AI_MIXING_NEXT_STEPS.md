# KKIRI AI 믹싱 진행 현황 & 다음 스텝 가이드

> 다른 컴퓨터에서 `git pull` 후 이 문서를 열면, 현재 **AI 믹싱 상용화 진척도**와 **다음 세션에서 바로 할 작업**을 한눈에 이어갈 수 있습니다.

---

## 1. 현재 진척도 (2026-12-14 기준)

- **전체 완성도:** **약 90%** *(v1 일반 유저 상용 오픈까지 **약 10% · 최종 QA 및 게이트 개방만 남음**)*
- **기준 커밋 / 구조:**
  - 단일 통합 레포 `total_kkiri`: 프론트(`frontend/`), 허브 백엔드(`backend/`), AI 스튜디오 백엔드(`ai_backend/`, `sync-hf-ai-backend.yml`로 Hugging Face Space 자동 배포)까지 한 곳에서 관리.
  - 이전 `kkiriai` 백엔드 최종 기준 커밋 `19d7a81` 소스를 `ai_backend/`로 이관 완료 (`total_kkiri` 1개 레포만 `git pull` / `git push` 하면 됨).
- **현재 공개 상태 (안전 잠금):**
  - **일반 유저:** `frontend/src/features/studio/components/AiMixingComingSoon.jsx` (`frontend/public/assets/gongsakkiri.webp` 공사 중 화면 + `준비중` 배지)만 노출됨.
  - **테스트 방법:** `ADMIN` 계정으로 로그인하거나, 로컬 개발(`vite`) URL 뒤에 `?mix_beta=1`을 붙이면 AI 믹싱 작업실(`AiMixingStudio.jsx`) 사용 가능.

---

## 2. 이미 완료된 작업 (~90%)

1. **Zero-Cost (`$0`) 7단계 M/S 다이나믹 1트랙 보정 엔진 고도화 (`ai_backend/`)**
   - `mix_recipe.py`: **Phase 1 완료** — `polish / balanced / rescue` 3모드 구조 분리(`_MODE_SPEC`), 물리 진단(`_extract_physical_diagnostics_48k`: 시간 중앙값 1/2옥타브 기울기, 로컬 험프, 2–8Hz 보컬 변조 기반 `intentional_warm`, 13–21kHz 손실 압축 스펙트럼 절벽 감지, `sub_25hz_rel_db`), 결함 충돌 잠금 매트릭스, PLR 헤드룸 스케일링(`h_scale`), 적응형 HPF 차수 적용.
   - `mix_dsp_engine.py` & `mastering_engine.py`: 5초 overlap-save 청크 4x True-Peak 리미터(메모리 피크 대폭 절감), 30초 A/B 클립 동일 LUFS 동기화 버그 수정, Side 고역 거침 가드, 고속 비율 디에서, 2트랙→마스터링 직렬 보호 분기(`flow == "2track"`) 추가 및 단위 테스트 13건 통과.
2. **Phase 2: 2트랙(보컬+비트) 전용 Web Worker 48kHz 5초 청크 DSP 엔진 (`frontend/`)**
   - `twoTrackDspCore.js` / `twoTrackDsp.worker.js` / `twoTrackMixEngine.js`: 브라우저 로컬 48kHz 5초 청크 DSP, ITU-R BS.1770-4 K-weighting, 편측 마이크·역위상 자동 교정, 2단계 GCC-PHAT+onset `±200ms` 싱크 추천, 7단계 보컬 체인(Soft Expander, Adaptive HPF/Mud/Room Notch, Freeze Vocal Rider, 1176 FET + LA-2A Opto 2단 컴프, 한국어 `ㅅ/ㅆ/ㅊ` 비율 디에서, Tone Match + ADAA `tanh`, Dark Velvet Noise 덕킹 플레이트 리버브 + 슬랩백), 6밴드 Trackspacer Mid 사이드체인 덕킹.
   - `AiMixingStudio.jsx`: `1트랙 빠른 보정` ↔ `2트랙 AI 믹스 (보컬+비트)` 듀얼 워크플로우, 실시간 진행률, 진단 배지, 1클릭 싱크 추천, `-3.0 dBFS` `mixHandoff` 원클릭 마스터링 연결.
3. **P1 완료: 홈 화면 다이어트 · 대중 친화적 결과 UX · `ai_mixing` 조개/패스 경제 연동**
   - `HomeDashboard.tsx`: 히어로 좌측 2×2 중복 칩 및 중간 4카드 띠 제거, 좌측 5컬럼에 스튜디오 3종 퀵패널 + 슬림 릴리즈 4단계 + 우측 TOP 10 차트 2단 구성으로 압축.
   - `AiMixingStudio.jsx`: 원곡 톤/압축 고역 보호 배지, 쉬운 한글 A/B 판정 카드, 일일 패스/조개 상태 배너 추가.
   - `backend/app/core/hub_economy.py` & `HubEconomyContext.tsx`: `ai_mixing` 정책 연동(30초 A/B 및 2트랙 로컬 WAV 무료 / 1트랙 풀트랙 서버 렌더 일 1회 무료 + 추가 2조개, 실패 시 즉시 환불, `ADMIN` 무제한).
   - *(선택 SQL)* `supabase/migrations/003_hub_ai_mixing_quota.sql`: `hub_daily_passes.mix_used` 컬럼 추가 마이그레이션(미실행 상태에서도 `_SupabaseRestRepo`가 자동 폴백해 라이브 장애 없이 동작함).
4. **기존 1차 벤치마크 & 허브 운영 보강**
   - MUSDB18 스튜디오 스템 16곡×3시나리오 + 실전 10곡(총 58케이스) 벤치마크 완료.
   - 일일 AI 서킷 브레이커 기본 한도 `$1.00 → $2.00` 상향 (`backend/app/core/security.py`).

---

## 3. v1 일반 유저 오픈까지 남은 최종 단계 (~10%)

- **완료됨 (이전 P0 / P1):**
  - `[완료]` **P0** 3모드 성격 분리 + 물리 기반 진단 + 결함 충돌 잠금 + 청크 4x 리미터 (`ai_backend/`)
  - `[완료]` **Phase 2** 전용 Web Worker 48kHz 5초 청크 2트랙 AI 믹스 엔진 (`frontend/`)
  - `[완료]` **P1** 홈 화면 다이어트 + 쉬운 한글 결과 UX + `ai_mixing` 패스/조개 경제 연동

### [P2 · ~10%] 최종 운영 부하 점검 · 실전 QA · 정식 오픈
- 실전 음원(Suno/Udio AI곡·어쿠스틱·보컬+비트 2트랙) 청감 최종 확인 및 Hugging Face `Semaphore(2)` 동시성/RAM 부하 점검.
- PC Chrome / 모바일 Safari / 인앱 브라우저에서 30초 A/B 재생, Web Worker 렌더링, `24-bit WAV` 다운로드 최종 QA.
- Supabase SQL Editor에서 [`supabase/migrations/003_hub_ai_mixing_quota.sql`](../supabase/migrations/003_hub_ai_mixing_quota.sql) 1회 실행 후 영속 카운터 확인.
- `frontend/src/features/studio/AiStudioRoot.jsx`의 `isAiMixingBetaUnlocked` 게이트를 일반 유저에게 개방 + `[KKIRI 새소식]`(`hubUpdatesData.ts`) 공지 등록.

---

## 4. 다른 컴퓨터에서 이어서 작업할 때

1. 루트(`total_kkiri`)에서 최신화 1번만 실행:
   - `git pull` *(프론트 `frontend/`, 허브 `backend/`, AI 백엔드 `ai_backend/` 모두 통합 관리됨)*
2. AI 에이전트에게 바로 이렇게 요청하세요:
   - *"docs/AI_MIXING_NEXT_STEPS.md 읽고 P2 실전 QA 및 일반 유저 오픈 진행하자"*
3. **작업 시 주의사항:**
   - `frontend/public/assets/`에 새 이미지 추가 시 루트 `.gitignore`의 `assets/` 규칙 때문에 `git add -f` 필요.
   - `ai_backend/**` 수정 후 `total_kkiri`에 푸시하면 `.github/workflows/sync-hf-ai-backend.yml`이 Hugging Face Space(`KKIRI722/kkiri722-hit-backend`)로 자동 배포합니다 (`total_kkiri` GitHub Secrets에 `HF_TOKEN` 등록 필수).
