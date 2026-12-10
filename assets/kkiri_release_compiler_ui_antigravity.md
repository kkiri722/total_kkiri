# KKIRI Release Compiler — UI/UX & Frontend Specification (MVP)

> **문서 목적:** Google Antigravity 에이전트가 본 명세서만 읽고 **1페이지 완결형 음원 유통 납품 문서 자동 컴파일러**의 프론트엔드 UI, 상태 관리, 브라우저 Zero-Upload 미디어 검수 모듈을 즉시 구현할 수 있도록 정의합니다.

---

## 1. 제품 한 줄 정의 및 MVP 범위

**"왼쪽에 카톡 메모·가사·음원·커버를 던지고, 오른쪽에 유통사 빈 엑셀을 올리면 → 음원은 서버에 업로드하지 않고 0.1초 만에 규격 검수하고, 빨강·노랑 오류만 5초 만에 확인한 뒤 원본 서식 그대로 채워진 완성 엑셀(또는 웹폼 복붙 카드)을 바로 내려받는 1페이지 유틸리티"**

### ✅ MVP 포함 범위 (In-Scope)
1. **1페이지 좌우 분할 워크스페이스** (로그인·복잡한 대시보드·사이드바 메뉴 없음)
2. **왼쪽 패널 (내 재료함):** 비정형 메모/가사 텍스트 입력 + 원문 출처 하이라이트(Provenance) + 브라우저 자체(Zero-Upload) WAV/커버 규격 검사 + 3대 고위험 게이트(리스 비트·AI 고지·멜론 기존 발매)
3. **오른쪽 패널 (빈 양식 & 5초 검수):** 내장 프리셋 선택 또는 임의 `.xlsx`/`.csv` 업로드 → 실제 시트 형태 미리보기 + 4단계 시각 상태(정상/자동교정/주의/오류) + 1클릭 수정 + 웹 포털 유통사용 1클릭 복사 카드
4. **개별 완성품 다운로드:** ZIP 강제 없이 완성된 파일 개별 다운로드 (ZIP은 보조 버튼)

### ❌ MVP 제외 범위 (Out-of-Scope — 절대 구현하지 말 것)
- 브라우저 온디바이스 OCR (PaddleOCR / Tesseract)
- Rust WASM 기반 LUFS 음압 스트리밍
- 한글(`.hwpx` / `.hwp`) 파일 패치
- 회원가입, 결제, 프로젝트 히스토리 대시보드

---

## 2. 기술 스택 & 디자인 가이드

- **Framework:** React (Vite) + TypeScript
- **Styling:** Tailwind CSS + `lucide-react` 아이콘
- **Design Tone:** 깔끔하고 신뢰감 있는 **모던 스튜디오 유틸리티 톤** (Slate 계열 중립 배경 + 고대비 시트 그리드)
- **Color Coding (검수 상태 전용 — 일관성 엄수):**
  - `PASS` (정상): 기본 셀 배경, 미묘한 초록 체크 (`emerald-500`)
  - `AUTO_FIXED` (자동 교정 완료): 파란 점선 밑줄 (`border-b-2 border-dotted border-blue-500`), 호버 시 `원본 → 교정값` 툴팁 표시
  - `WARN` (주의 / 추론값 / 국내외 충돌): 연노랑 배경 (`bg-amber-50 border-amber-300 text-amber-900`)
  - `ERROR` (반려 확정 오류): 연빨강 배경 (`bg-rose-50 border-rose-400 text-rose-900`)

---

## 3. 전체 화면 와이어프레임 (1-Page Split Layout)

```text
+---------------------------------------------------------------------------------------------------+
| [TOP BAR]  KKIRI Release Compiler   |  🔒 음원·커버 서버 업로드 0바이트   | 타깃: [국내] [글로벌] [동시] |
+-------------------------------------+-------------------------------------------------------------+
| [LEFT PANEL: 내 재료함 (38%)]         | [RIGHT PANEL: 유통사 양식 & 5초 검수 (62%)]                   |
|                                     |                                                             |
| 1. 카톡·메모장 텍스트 붙여넣기          | [탭]  📄 엑셀/CSV 미리보기   |   📋 웹 포털 복붙 카드           |
| +---------------------------------+ |                                                             |
| | 1번 트랙 밤산책 (피처링 지민)      | | [양식 선택/업로드 바]                                        |
| | 작사 나, 작곡 김철수              | |  프리셋: [소니 국내] [소니 해외] [표준]  |  [+ 빈 엑셀 올리기]  |
| | (오른쪽 셀 클릭 시 여기 형광펜!)   | |                                                             |
| +---------------------------------+ | [5초 트리아지 바]                                             |
|  미매핑 텍스트 배지: [3월 15일 발매]   |  🔴 오류 2   🟡 주의 3   🔵 자동교정 4   🟢 정상 42            |
|                                     |  [x] 오류·주의만 보기   |  단축키: Tab(다음) / Enter(승인)      |
| 2. 미발매 음원·커버 (로컬 0-업로드)    |                                                             |
| +---------------------------------+ | +---------------------------------------------------------+ |
| | 🎵 WAV/FLAC · 🖼️ 커버 드래그앤드롭 | | | [Sheet1: 릴리즈 양식]                                    | |
| +---------------------------------+ | | +------------+------------------+---------------------+ | |
|  ✅ 01_밤산책.wav (44.1kHz/24bit)   | | | | 앨범명      | 밤산책            | [파란밑줄: 공백제거]   | | |
|  ❌ cover.jpg (CMYK 감지 -> 변환)   | | | | 아티스트명  | 🔴 바끼리 / BAKKIRI| [1클릭 통일 버튼]     | | |
|                                     | | | | ISRC       | 🔴 안내문구 잔존   | [1클릭 비우기]        | | |
| 3. 필수 사고방지 체크 (3-Gate)        | | | | 피처링     | 🟡 (feat. 지민)   | [글로벌 분리 안내]    | | |
|  [ ] 리스 비트/샘플 사용 (CID 해제)   | | | +------------+------------------+---------------------+ | |
|  [ ] AI 활용 여부: [미사용/일부/전체] | | | (셀 클릭 시: 수정 팝오버 + 왼쪽 메모 원문 자동 스크롤/하이라이트)| |
|  [ ] 기존 멜론 발매 이력 있음 (URL)   | | +---------------------------------------------------------+ |
+-------------------------------------+-------------------------------------------------------------+
| [BOTTOM STICKY EXPORT BAR]  검수 상태: 🔴 오류 2건 해결 필요  |  [국내 엑셀 받기] [해외 엑셀 받기] [ZIP] |
+---------------------------------------------------------------------------------------------------+
```

---

## 4. 핵심 영역별 상세 UI & 인터랙션 명세

### 4.1 상단 바 (Top Header Bar)
- **Zero-Upload 신뢰 배지:** `🔒 음원·커버 서버 업로드 0바이트 (브라우저 로컬 검수)` 고정 표시. 클릭 시 "WAV와 이미지는 브라우저 안에서 헤더만 검사하며 외부 서버로 전송되지 않습니다" 툴팁 제공.
- **타깃 플랫폼 세그먼트 컨트롤:** `국내 전용 (멜론·국내유통)` / `글로벌 전용 (Apple·Spotify)` / `국내+글로벌 동시`.
  - 선택값에 따라 QA 룰이 즉시 반응(예: 동시 유통 시 `feat.` 제목 표기 충돌 경고 활성화).

### 4.2 왼쪽 패널: 내 재료함 (Left Input Drawer)
1. **비정형 메모 & 가사 입력기 (`RawMemoEditor`)**
   - 일반 `<textarea>` 대신, 검수 모드 전환 시 **특정 문자열 범위(`char_start` ~ `char_end`)에 형광펜 하이라이트**를 띄우고 자동 스크롤할 수 있는 오버레이/하이라이트 뷰 지원.
   - **[샘플 메모 채우기]** 버튼 제공 (유저가 빈 화면에서 1초 만에 테스트해 볼 수 있도록 카톡 스타일 예시 텍스트 주입).
   - **미매핑 텍스트 배지:** 메모에 적혀 있으나 오른쪽 양식 어느 칸에도 들어가지 않은 핵심 정보(예: 발매 희망일, SNS 링크)를 하단에 회색 칩으로 표시해 누락 불안 제거.
2. **Zero-Upload 미디어 드롭존 (`LocalMediaChecker`)**
   - WAV/FLAC 오디오와 JPG/PNG 커버 이미지를 드래그앤드롭.
   - **중요 구현 규칙:** 서버로 업로드하지 않고 **클라이언트 브라우저 JS(`File.slice` + `DataView`)**로 바이너리 헤더만 직접 파싱하여 0.1초 만에 결과 배지 출력.
   - **WAV 검사 항목:** 포맷(PCM 1 / Float 3), 채널(2ch 스테레오 필수), 샘플레이트(`>= 44100Hz`), 비트뎁스(`16` 또는 `24bit`), 재생시간(`MM:SS`).
     - *주의:* `AudioContext.decodeAudioData()` 사용 금지 (자동 리샘플링되어 원본 규격 판별 불가). 반드시 RIFF `fmt ` 청크 순회 파싱 구현.
   - **커버 검사 항목:** 가로×세로 해상도(`>= 3000px`, 1:1 정사각형), 색공간(JPEG `SOF`/`APP14` 마커로 `CMYK` 여부 판별, PNG `IHDR` 확인), 파일 용량(`<= 10MB`).
     - CMYK 감지 시 `[브라우저에서 sRGB JPG로 즉시 변환]` 버튼 제공 (Canvas 로컬 재인코딩).
3. **3대 사고방지 필수 게이트 (`RiskGatePanel`)**
   - 정산·반려 사고가 가장 잦은 3가지만 콤팩트한 토글/라디오로 고정 배치:
     1. **리스 비트 / 비독점 샘플 사용 여부:** `예` 선택 시 → YouTube Content ID / Meta Rights Manager 강제 `N` 경고 배지 표시.
     2. **생성형 AI 활용 여부 (오디오/작곡/커버):** `미사용` / `일부 보조` / `전체 생성` 선택 (전체 생성 시 국내 멜론 차단·KOMCA 정산 불가 경고).
     3. **기존 멜론 발매 이력:** `있음` 선택 시 → 멜론 아티스트 페이지 URL 입력칸 노출(앨범/곡 URL 입력 시 경고).

### 4.3 오른쪽 패널: 유통사 양식 & 5초 검수 (Right Review Workspace)
- **초기 상태 (양식 미선택 시):**
  - 중앙에 2가지 선택 카드 표시:
    1. **검증된 내장 양식 바로 쓰기:** `[소니뮤직 국내]` `[소니뮤직 해외]` `[표준 릴리즈 시트]`
    2. **내 유통사 빈 양식 올리기:** `.xlsx` / `.csv` 드롭존
  - **[분석 및 자동 채우기 실행]** 메인 CTA 버튼.
- **검수 상태 — 탭 1: `📄 엑셀/CSV 미리보기` (`SheetReviewGrid`)**
  - **5초 트리아지 바:** `[🔴 오류 N]` `[🟡 주의 N]` `[🔵 자동교정 N]` `[🟢 정상 N]` 필터 버튼.
  - **키보드 원탭 검수:**
    - `Tab`: 다음 `ERROR` 또는 `WARN` 셀로 포커스 이동.
    - `Enter`: 해당 셀의 AI 수정 제안 즉시 승인.
  - **실제 시트 그리드 렌더링:**
    - 병합 셀(`colSpan`/`rowSpan`), 시트 탭 전환, 드롭다운 셀 표시.
    - 셀 클릭 시:
      1. **왼쪽 메모 패널**에서 해당 값의 출처(`source_quote`, `char_start..char_end`) 자동 하이라이트.
      2. **인라인 수정 팝오버** 표시: 평문 오류 사유 + `[1클릭 수정 적용]` 버튼 + 직접 타이핑 입력칸 + (동일 오류 다수 시) `[전체 N개 셀 일괄 적용]` 버튼.
  - **헤더 재매핑:** 임의 양식에서 컬럼 매핑이 빗나간 경우, 컬럼 헤더 클릭 시 표준 키 드롭다운으로 1클릭 재매핑 가능.
- **검수 상태 — 탭 2: `📋 웹 포털 복붙 카드` (`WebPortalCopyCards`)**
  - 엑셀 대신 웹 폼으로 접수하는 유통사(포크라노스, 사운드리퍼블리카, 오로라, DistroKid 등)용 화면.
  - 항목별(앨범명, 아티스트명, 트랙별 크레딧, 정리된 가사, `-Credit-` 블록, 앨범 소개글) **[1클릭 복사]** 버튼 + 글자 수 카운터(예: 포크라노스 `0 / 1,000자`).

### 4.4 하단 고정 출력 바 (Sticky Export Bar)
- **출고 게이트:** `ERROR`가 1건 이상 남아있으면 다운로드 버튼에 경고 표시(강제 차단은 피하되 "오류 N건이 남아있습니다. 그래도 받으시겠습니까?" 확인 모달 제공).
- **개별 완성품 다운로드 우선:**
  - `[완성된 엑셀 다운로드 (.xlsx)]` (주 버튼)
  - `[해외용 영문 엑셀 받기]` (동시 유통 시)
  - `[크레딧·가사 텍스트 복사]`
  - `[전체 묶음 ZIP 받기]` (보조 버튼)

---

## 5. 프론트엔드 핵심 TypeScript 데이터 계약 (Interfaces)

Antigravity는 아래 타입을 `src/types/release.ts`에 정의하고, 백엔드 연동 전에는 Mock 데이터를 이용해 전체 5초 검수 UX가 100% 동작하도록 구현합니다.

```ts
export type TargetMarket = 'KR' | 'GLOBAL' | 'BOTH';
export type CellSeverity = 'PASS' | 'AUTO_FIXED' | 'WARN' | 'ERROR';
export type ExtractionMode = 'EXPLICIT' | 'INFERRED' | 'MISSING';

export interface ExtractedField<T = string> {
  value: T;
  original_value?: T;          // AUTO_FIXED 시 호버 비교용
  source_quote?: string;       // 왼쪽 메모 원문 발췌
  char_start?: number;         // 원문 하이라이트 시작 인덱스
  char_end?: number;           // 원문 하이라이트 끝 인덱스
  mode: ExtractionMode;
  confidence: number;          // 0.0 ~ 1.0
}

export interface QAIssue {
  rule_id: string;             // 예: "ART-03", "FEA-01", "COD-01", "RGT-01"
  severity: 'ERROR' | 'WARN';
  cell_ref?: string;           // 예: "B4", "E10"
  field_key: string;           // 예: "tracks[0].isrc"
  message: string;             // 사용자용 평문 설명
  suggestion_value?: string;   // 1클릭 수정 제안값
  can_apply_all?: boolean;     // 일괄 적용 가능 여부
}

export interface LocalMediaQAReport {
  audio_files: Array<{
    filename: string;
    sample_rate: number;       // 예: 44100
    bit_depth: number;         // 예: 24
    channels: number;          // 예: 2
    format_tag: number;        // 1=PCM, 3=Float
    duration_sec: number;
    status: 'PASS' | 'WARN' | 'ERROR';
    issues: string[];
  }>;
  cover_art?: {
    filename: string;
    width: number;
    height: number;
    color_mode: 'RGB' | 'CMYK' | 'GRAYSCALE' | 'UNKNOWN';
    file_size_mb: number;
    status: 'PASS' | 'WARN' | 'ERROR';
    issues: string[];
  };
}

export interface SheetCellPreview {
  ref: string;                 // "A1", "B4"
  row: number;
  col: number;
  value: string;
  original_value?: string;
  row_span?: number;
  col_span?: number;
  is_header?: boolean;
  mapped_key?: string;         // 표준 JSON 키 (헤더 재매핑용)
  severity: CellSeverity;
  issue?: QAIssue;
  provenance?: { char_start: number; char_end: number };
}
```

---

## 6. Antigravity 단계별 구현 지시 (Build Order)

1. **Step 1 — 레이아웃 & 상태 뼈대:** `TopBar`, `LeftPanel`, `RightPanel`, `BottomExportBar` 1페이지 분할 레이아웃 및 Tailwind 스타일링 구현.
2. **Step 2 — Zero-Upload 로컬 미디어 파서 (`src/utils/localMediaParser.ts`):**
   - `File.slice` + `DataView`로 WAV RIFF `fmt ` 청크 순회 파서 구현 (`JUNK`/`bext` 청크 스킵 포함).
   - JPEG `SOF`/`APP14` 마커 및 PNG `IHDR` 파서로 해상도·CMYK 판별 구현 + Canvas 기반 sRGB JPG 로컬 변환기 구현.
3. **Step 3 — 5초 검수 그리드 & 원문 하이라이트 연동:**
   - 소니뮤직 국내/해외 실물 양식 구조 기반의 풍부한 Mock 데이터(의도적인 오류 3건, 주의 2건, 자동교정 3건 포함) 작성.
   - 오른쪽 셀 클릭 ↔ 왼쪽 메모 `char_start..char_end` 하이라이트 연동, `Tab`/`Enter` 단축키 검수, 1클릭 수정 및 일괄 적용 구현.
4. **Step 4 — 웹 포털 복붙 카드 & API 연동 슬롯:**
   - `WebPortalCopyCards` 컴포넌트(1클릭 복사 + 글자 수 카운터) 구현.
   - 백엔드(FastAPI) 연동용 API 클라이언트(`POST /api/parse-memo`, `POST /api/compile-sheet`) 인터페이스 분리.