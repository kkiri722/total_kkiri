# KKIRI AI 믹싱 진행 현황 & 다음 스텝 가이드

> 다른 컴퓨터에서 `git pull` 후 이 문서를 열면, 현재 **AI 믹싱 상용화 진척도**와 **다음 세션에서 바로 할 작업**을 한눈에 이어갈 수 있습니다.

---

## 1. 현재 진척도 (2026-12-13 기준)

- **전체 완성도:** **약 70~75%** *(v1 일반 유저 상용 오픈까지 **약 25~30% 남음**)*
- **기준 커밋 / 구조:**
  - 단일 통합 레포 `total_kkiri`: 프론트(`frontend/`), 허브 백엔드(`backend/`), AI 스튜디오 백엔드(`ai_backend/`, `sync-hf-ai-backend.yml`로 Hugging Face Space 자동 배포)까지 한 곳에서 관리.
  - 이전 `kkiriai` 백엔드 최종 기준 커밋 `19d7a81` 소스를 `ai_backend/`로 이관 완료 (`total_kkiri` 1개 레포만 `git pull` / `git push` 하면 됨).
- **현재 공개 상태 (안전 잠금):**
  - **일반 유저:** `frontend/src/features/studio/components/AiMixingComingSoon.jsx` (`frontend/public/assets/gongsakkiri.webp` 공사 중 화면 + `준비중` 배지)만 노출됨.
  - **테스트 방법:** `ADMIN` 계정으로 로그인하거나, 로컬 개발(`vite`) URL 뒤에 `?mix_beta=1`을 붙이면 AI 믹싱 작업실(`AiMixingStudio.jsx`) 사용 가능.

---

## 2. 이미 완료된 작업 (~70~75%)

1. **Zero-Cost (`$0`) 7단계 M/S 다이나믹 믹싱 엔진 구축 (`ai_backend/`)**
   - `mix_recipe.py`: 1곡 분석(`/api/predict`) 결과 또는 스탠드얼론 빠른 계측(`quick_analyze_for_mixing`)을 안전 범위 내의 화이트박스 M/S 다이나믹 레시피로 결정론적 변환.
   - `mix_dsp_engine.py`: 5초 청크 스트리밍(`NumPy/SciPy` BSD/MIT 전용, GPL 오염 없음) · Parallel Constant-0dB-Peak Dynamic EQ · Mid 트리거 Side 보컬 포켓 덕킹 · 고속 벨 디에서 · 희소 4x Sinc `-1.0 dBTP` 트루피크 리미터 · 24-bit WAV / MP3 320k 출력.
2. **1곡 분석 → AI 믹싱 → AI 마스터링 직렬 보호 핸드오프**
   - `mastering_engine.py`가 믹싱 단계의 `realized_spectral_deltas_db`와 `realized_dynamics` 메타데이터(`mix_handoff`)를 받아 1~4단계(HPF, EQ, 3밴드 멀티밴드 컴프, 스테레오 폴리시)를 자동 감쇠·바이패스해 중복 압축 방지.
3. **API & 관리자 베타 UI 연결**
   - `ai_backend/routers/studio.py`: `POST /api/mix/recipe`, `POST /api/mix/preview` (`master_preview_id` 캐시 재사용), `POST /api/mix/render` (Zero-Retention `finally: os.remove`).
   - `frontend/src/features/studio/`: `SingleAnalyzer.jsx`(관리자 전용 믹싱 이동 버튼) → `AiMixingStudio.jsx`(동일 LUFS A/B 플레이어, 강도 3단계, Delta 카드) → `MasteringStudio.jsx`(직렬 보호 배지).
4. **1차 DSP 튜닝 & 58케이스 벤치마크 검증**
   - 어쿠스틱/로파이 따뜻함 보호(`sparse_warm_factor`), 좁은 로파이 스테레오 공간감 보완(`narrow_width_db`), 정상 프로 믹스 Do-No-Harm 기준선 재보정, 전 트랙 `-1.0 dBTP` 이하 엄수.
   - MUSDB18 스튜디오 스템 16곡×3시나리오 + 실전 10곡(총 58케이스) 비교 및 `ai_backend` 단위 테스트 `37 passed` 확인.
5. **기타 허브/운영 보강**
   - 일일 AI 서킷 브레이커 기본 한도 `$1.00 → $2.00` 상향 (`backend/app/core/security.py`).
   - *(체크)* Hugging Face Hub Space Secrets에 `DAILY_AI_CAP_USD=1.00`이 수동 입력돼 있다면 `2.00`으로 함께 업데이트할 것.

---

## 3. v1 일반 유저 오픈까지 남은 4단계 (~25~30%)

### [P0 · ~12%] 1. 모드 성격 분리 + 실전 AI 노래 2차 청감 튜닝 *(가장 중요)*
- **배경:** 이미 어느 정도 믹스된 **Suno/Udio AI 노래·어쿠스틱**과 **보컬이 묻힌 생 데모**는 필요한 보정 성격이 다름. 단순 배율(`0.65× / 1.00× / 1.30×`)만으로는 *"어두운 감성의 원곡을 AI가 먹먹함으로 착각하는 문제"*를 완전히 막기 어려움.
- **할 일:**
  1. `mix_recipe.py`의 3가지 모드를 **성격 자체로 분리**:
     - **`원곡 보존 (Polish)`:** 이미 꽤 잘 나온 AI 노래·어쿠스틱·감성 곡용 (원래 톤 밸런스는 최대한 유지하면서 거친 공진·치찰음·저역 퍼짐·좁은 스테레오만 정리)
     - **`표준 (Balanced)`:** 일반 데모·준완성 믹스용
     - **`적극 보정 (Rescue)`:** 보컬이 심하게 묻히고 뭉개진 생 데모용
  2. **결함 간섭 차단:** 치찰음·고역 거침(`harsh`)이 주 결함일 때는 불필요한 중저역 컷/보컬 부스트를 잠가 원곡 톤 훼손 최소화.
  3. **실전 튜닝팩 검증:** 직접 생성한 장르별 AI 노래 10~15곡(어쿠스틱, 발라드, K-Pop, 힙합, 로파이, 록, EDM) + `auraloss`(Apache-2.0) 지각 손실 지표로 최종 튜닝.
  4. **특수 엣지 케이스 체크:** 원곡이 이미 고밀도(-10 LUFS 부근)인 힙합 트랙에 `narrow_width_db`가 들어갈 때 리미터 과구동으로 음압이 `0.5 LU` 이상 떨어지지 않도록 출력 게이트 보완.

### [P1 · ~7%] 2. 홈 화면 다이어트 & 쉬운 결과 UX
- 홈 화면 첫인상 정리:
  - 히어로 좌측 2×2 요약 칩 제거(우측 예시 리포트 카드와 내용 중복 해소)
  - 가운데 4칸 `오늘 무료로 할 수 있는 것` 띠 및 하단 `릴리즈 서류 자동화` 중복 배치 슬림화
- AI 믹싱 화면의 처방 요약·Delta 카드 문구를 엔지니어 용어(dB, Hz, LRA) 중심에서 **대중 뮤지션이 직관적으로 체감하는 쉬운 한글 문구**로 다듬기.

### [P1 · ~6%] 3. 무료 패스 / 조개 경제 정책 연동
- 일반 유저 오픈 시 과금·순환 규칙 확정 (예: 1일 N회 무료 + 추가 이용 시 조개 소모, 또는 Deep Coach와 연계).
- `backend/app/core/hub_economy.py` · 프론트 조개 잔액/미션과 연결.

### [P2 · ~5%] 4. 운영 부하 점검 · 실전 QA · 정식 오픈
- 풀트랙(`bypass_output_limiter=False` + `after_meter`) 렌더 시 피크 RAM(`~600~750 MB`) 경량화 여지 점검 (`Semaphore(2)` 동시성 안전 확인).
- PC Chrome / 모바일 Safari / 인앱 브라우저에서 30초 A/B 재생 및 `24-bit WAV` 다운로드 최종 QA.
- `frontend/src/features/studio/AiStudioRoot.jsx`의 `isAiMixingBetaUnlocked` 게이트를 일반 유저에게 개방 + `[KKIRI 새소식]`(`hubUpdatesData.ts`) 공지 등록.

> *(참고)* 브라우저 내장 실시간 `0ms` A/B 프리뷰(`AudioWorkletProcessor`)는 서버 1초 프리뷰로 v1을 안정적으로 오픈한 뒤 **Phase 2 고도화**로 진행해도 충분합니다.

---

## 4. 다른 컴퓨터에서 이어서 작업할 때

1. 루트(`total_kkiri`)에서 최신화 1번만 실행:
   - `git pull` *(프론트 `frontend/`, 허브 `backend/`, AI 백엔드 `ai_backend/` 모두 통합 관리됨)*
2. AI 에이전트에게 바로 이렇게 요청하세요:
   - *"docs/AI_MIXING_NEXT_STEPS.md 읽고 P0 3모드 분리 + 2차 튜닝부터 진행하자"* 또는
   - *"docs/AI_MIXING_NEXT_STEPS.md 읽고 홈 화면 다이어트부터 진행하자"*
3. **작업 시 주의사항:**
   - `frontend/public/assets/`에 새 이미지 추가 시 루트 `.gitignore`의 `assets/` 규칙 때문에 `git add -f` 필요.
   - `ai_backend/**` 수정 후 `total_kkiri`에 푸시하면 `.github/workflows/sync-hf-ai-backend.yml`이 Hugging Face Space(`KKIRI722/kkiri722-hit-backend`)로 자동 배포합니다 (`total_kkiri` GitHub Secrets에 `HF_TOKEN` 등록 필수).
