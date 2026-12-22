# KKIRI Workspace Agent Rules

## 1. Git 푸시 시 단독 모바일 앱 배포 여부 확인 (필수)
- 이 저장소의 `origin/main`에 `git push`를 완료했을 때(특히 `frontend/` 변경이 포함된 경우), 단독 모바일 앱(`kkiri-ai.netlify.app`, `VITE_APP_MODE=studio`)은 Netlify 무료 플랜 빌드 크레딧 절약을 위해 **자동 빌드가 꺼져(수동 배포)** 있다.
- 따라서 어떤 컴퓨터·세션에서 작업하든 `git push`를 마친 뒤에는 반드시 응답 끝에 아래 질문을 포함해 사용자에게 물어볼 것:
  > **"단독 앱(`kkiri-ai.netlify.app`)도 이번에 수동 배포(트리거/푸시)할까요?"**

## 2. 공통 안전 규칙
- `.env` 파일(`frontend/.env`, `backend/.env`, `ai_backend/.env`)은 절대 수정·출력·스테이징·커밋하지 말 것.
- 사용자가 명시적으로 요청하기 전에는 `git commit` 또는 `git push`를 임의로 실행하지 말 것.

## 3. Supabase MCP 조회 전용 안전 규칙 (필수)
- Supabase MCP(`supabase_mcp`)는 **`KKIRI-HITSONG`(`jinythhqgbrklnbabklx`)** 프로젝트만 대상으로 사용한다. 계정의 다른 프로젝트는 조회·수정하지 말 것.
- 기본 허용 범위는 **읽기 전용 조회(`SELECT`, 스키마·테이블 확인, 로그 조회, `get_advisors` 보안/성능 점검)**로 한정한다.
- 사용자의 명시적 승인 없이 `INSERT` · `UPDATE` · `DELETE` · `DROP` · `ALTER` · `apply_migration` 등 **DB 쓰기·삭제·DDL 작업을 절대 자동 실행하지 말 것.** 스키마 변경이 필요하면 `supabase/migrations/*.sql` 파일로 작성해 사용자가 Supabase SQL Editor에서 직접 확인 후 실행하도록 안내한다.
