---
title: KKIRI Plug Hub Backend
emoji: 🎛️
colorFrom: green
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# KKIRI Plug Hub Backend

Lightweight FastAPI backend for **KKIRI the plug** (Hub overview, daily quiz, release sheet compilation, and Supabase Auth proxy with brute-force lockout).

## Required Hugging Face Space Secrets / Variables

| Key | Description |
| :--- | :--- |
| `KKIRI_CORS_ORIGINS` | Comma-separated allowed origins (e.g. `https://<your-site>.pages.dev,http://localhost:5173,http://127.0.0.1:5173`) |
| `SUPABASE_URL` | Shared KKIRI Supabase project URL |
| `SUPABASE_ANON_KEY` | Shared KKIRI Supabase publishable/anon key |
| `CLOUDFLARE_TURNSTILE_SECRET` | Optional Turnstile secret key (leave unset in local dev) |
| `DAILY_AI_CAP_USD` | Daily AI circuit breaker hard cap in USD (default `1.00`) |
| `BILLING_ENABLED` | Keep `false` for zero-revenue mode |
| `KKIRI_LLM_PROVIDER` | `gemini`, `openai`, or `none` |
| `GEMINI_API_KEY` | Gemini API key (optional, used only when `use_llm=true`) |
