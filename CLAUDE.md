# Project: Teacher Notebook editor (POC)

## What this is
A block editor for teachers with STEM blocks (equations, graphs, geometry, circuits, molecules, 3D, code, tables…) and AI document generation streamed in from a FastAPI backend.

## Stack
- Frontend (`frontend/`): React 19, Lexical, Vite 8, TypeScript, vitest, oxlint
- Backend (`backend/`): FastAPI + SQLite, SSE streaming, WeasyPrint PDF export
- AI: every call goes through the LiteLLM proxy (`openai` client), model fixed in `backend/app/services/litellm_client.py`
- Files: images and 3D models live in browser IndexedDB; the document stores only an `idb-asset:<id>` reference

## Commands
- Frontend install / dev: `cd frontend && npm install && npm run dev` (http://localhost:5173)
- Backend install: `cd backend && python -m venv .venv && .venv/bin/pip install -r requirements.txt`
- Backend run: `cd backend && .venv/bin/uvicorn app.main:app --port 8000 --reload` (docs at /docs)
- Frontend test: `cd frontend && npx tsc -b && npx vitest run`
- Frontend lint: `cd frontend && npx oxlint src`
- Backend test: `cd backend && .venv/bin/python -m pytest -q`
- Build: `cd frontend && npm run build`

## Structure
- `frontend/src/editor/` — Lexical setup, block `nodes/`, `plugins/`, `ai/` and streaming into the editor (`streamIntoEditor.ts`, `aiStreamBuilder.ts`), export (`exportHtml.ts`, `exportPdf.ts`)
- `frontend/src/components/` — app shell (top bar, sidebars, agent panel)
- `frontend/src/storage/` — document store and API client; `context/` — React contexts
- `backend/app/routers/` — HTTP routes (`ai`, `documents`, `export`); `services/` — generation, parsing, storage, LLM client; `prompts/` — prompt text; `utils/` — db, schemas, SSE, logging
- `backend/tests/` — pytest suites; `backend/data/` — SQLite db, assets, logs (runtime)
- Root `*.md` files (`STREAMING.md`, `TASKS.md`, …) are design notes; `STREAMING.md` explains how documents stream in

## Conventions
- Branch/commit/PR: use the team `branch-naming`, `commit-message`, `pr-message` skills
- Tests: vitest next to the source (`*.test.ts`); pytest in `backend/tests/`
- Performance: the editor must not lag or grow in RAM over time; keep that in mind for new plugins and nodes

## Gotchas / setup notes
- `backend/.env` needs `LITELLM_BASE_URL` and `LITELLM_API_KEY` (copy `.env.example`); never read or commit it
- Logs never contain titles, prompts, document text or keys, only sizes, counts, ids and timings; keep it that way
- Only the Gemini model in `litellm_client.py` is ever called; don't add other models

## Pointers
- `README.md`, `backend/README.md` (API, logging settings), `STREAMING.md`

<!-- module-docs-index:start -->
## Module docs
- `frontend/`: Vite + React + Lexical block editor and API client
- `backend/`: FastAPI service for documents, AI streaming and PDF export
<!-- module-docs-index:end -->

<!-- team-skills:start -->
## Team skills

Skills come from the 47Billion team skills repo: Claude Code loads them as `47billion-skills` plugins (named `<team>:<skill>`, e.g. `core:commit-message`), other agents from `.agents/skills/` or `.github/skills/`.

Load and follow the listed skill **right before** the action, however the user phrased it ("commit kardo", "PR bana do", "push kar do", "ship it") and also when you take the action yourself as part of a bigger task. Use these instead of your built-in commit, pull request, review or `/init` conventions. Don't skip a skill because the task looks small.

| Right before you… | Use skill |
|---|---|
| create a branch (`git checkout -b`, `git switch -c`) or start a ticket | `core:branch-naming` |
| edit `.env` / config files or add an API key, and before any `git commit` | `core:secret-prevention` |
| run `git commit` | `core:commit-message` |
| run `git push` | `core:pre-push-checklist` |
| run `gh pr create` / open a merge request | `core:code-self-review` (runs the `core:code-reviewer` and `core:security-reviewer` subagents), then `core:pr-message` |
| change React code in `frontend/src` | `developer:vercel-react-best-practices` |
| add or change a FastAPI route, Pydantic model or dependency in `backend/app` | `developer:fastapi-best-practices` |
| create or refresh `CLAUDE.md` (instead of `/init`) | `core:project-context` |
| finish a change to code in a module that has its own `AGENTS.md` doc (`frontend/`, `backend/`): update that doc in the same change | `core:module-docs` |
| use a library, framework or SDK API you aren't sure is current | the `context7` MCP tools, before writing the code |

When a request could mean more than one skill:

| Request | Use |
|---|---|
| "review my changes" | `core:code-self-review` for your own diff before a PR |
| "scan this" | `developer:react-doctor` for React health |

Subagents don't read this file. When you delegate work that commits, pushes, opens a PR or writes tests, name the skill in the subagent's prompt.

If a listed skill isn't available: in Claude Code, accept the plugin prompt or run `/plugin`. Other agents: run `skills-setup` from the team skills repo.

Run yourself: `/core:standup-status`, `/core:setup-check`.
<!-- team-skills:end -->
