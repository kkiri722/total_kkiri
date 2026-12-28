-- =====================================================================
-- 009_chart_reference_tracks.sql
-- KKIRI-HITSONG (jinythhqgbrklnbabklx) 최신 차트 실측 레퍼런스 원장 테이블
--
-- 실행 안내 (중요):
--   - 이 파일은 AGENTS.md 규칙에 따라 에이전트가 자동 실행하지 않습니다.
--   - 내용을 직접 확인한 뒤 Supabase SQL Editor에서 1회 복사·실행하세요.
--   - 전체가 BEGIN ... COMMIT 트랜잭션으로 묶여 있어 오류 시 자동 롤백됩니다.
--   - 재실행 가능한(Idempotent) 형태입니다.
--
-- 설계 원칙:
--   - Apple Music 30초 프리뷰(AAC) 실측의 "상대 밸런스 + CLAP 음색 벡터 + 템포/에너지"만 저장
--   - 전체 곡 True Peak / 16kHz+ 절대치 / 마스터링 LUFS 기준값은 절대 덮어쓰지 않음
--   - 2중 중복 차단: apple_track_id UNIQUE + canonical_key UNIQUE
--   - 보안: service_role 전용 (anon, authenticated 직접 접근 전면 차단)
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.chart_reference_tracks (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- 1차 중복 차단: 동일 Apple Music 트랙 재등장 시 오디오 분석 스킵
  apple_track_id TEXT NOT NULL UNIQUE,
  -- 2차 중복 차단: 싱글/정규 재발매 및 KR/US 동시 진입 중복 방지 (norm_artist::norm_title)
  canonical_key TEXT NOT NULL UNIQUE,

  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  genre TEXT NOT NULL CHECK (
    genre IN ('k-pop', 'pop', 'hip-hop', 'r-n-b', 'rock', 'edm', 'indie', 'acoustic', 'jazz')
  ),
  raw_genre TEXT,
  market TEXT NOT NULL DEFAULT 'kr',
  release_date DATE,
  preview_url TEXT,

  peak_rank SMALLINT CHECK (peak_rank IS NULL OR peak_rank >= 1),
  seen_months INTEGER NOT NULL DEFAULT 1 CHECK (seen_months >= 1),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,

  -- 30초 프리뷰 상대 밸런스 & 구조 지표 (마스터링 절대 기준 대체 불가)
  bpm DOUBLE PRECISION,
  energy DOUBLE PRECISION,
  danceability DOUBLE PRECISION,
  valence DOUBLE PRECISION,
  vocal_to_mud_db DOUBLE PRECISION,
  -- 감사/참고 전용 (절대 전체 곡 LUFS 목표로 사용하지 않음)
  preview_lufs DOUBLE PRECISION,
  -- 상대 핑크노이즈 톤 밸런스 (sub_20_80_db, low_mid_250_500_db, hi_mid_2000_6000_db, air_6000_14000_db)
  tonal_balance_pink JSONB,
  -- 512차원 L2 정규화 CLAP 음색 임베딩 (장르별 중심 벡터 계산용)
  clap_embedding REAL[],

  analyzed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 클라이언트 직접 조회·수정 차단 (백엔드/수집 스크립트의 service_role 전용)
ALTER TABLE public.chart_reference_tracks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.chart_reference_tracks FROM anon, authenticated;

-- 월간 집계 & 비활성 정리용 인덱스
CREATE INDEX IF NOT EXISTS idx_chart_ref_genre_active_release
  ON public.chart_reference_tracks (genre, release_date DESC)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_chart_ref_last_seen
  ON public.chart_reference_tracks (last_seen_at DESC);

-- updated_at 자동 갱신 트리거
CREATE OR REPLACE FUNCTION public.fn_touch_chart_ref_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_chart_ref_updated_at ON public.chart_reference_tracks;
CREATE TRIGGER trg_touch_chart_ref_updated_at
  BEFORE UPDATE ON public.chart_reference_tracks
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_touch_chart_ref_updated_at();

REVOKE EXECUTE ON FUNCTION public.fn_touch_chart_ref_updated_at() FROM PUBLIC, anon, authenticated;

COMMIT;
