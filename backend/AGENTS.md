<!-- module-docs:start -->
# backend

FastAPI service for the editor: stores documents in SQLite, streams AI-generated documents and blocks over SSE (all LLM calls via the LiteLLM proxy), and exports PDF. It does not render the editor or hold the Lexical state logic.

## Entry points
- `app/main.py`: `app`, `lifespan`, `log_requests`; mounts the three routers and CORS for the Vite dev origins and private-LAN addresses
- `app/routers/ai.py`: `status`, `generate_document`, `generate_block`, `chat` (`/ai/*`, SSE)
- `app/routers/documents.py`: `list_documents`, `get_segment`, `save_segment`, `stream_document`, `get_ai_chat` (`/documents/*`)
- `app/routers/export.py`: `export_pdf` (`POST /export/pdf`)

## Key files
- `app/services/litellm_client.py`: `litellm_text_stream`, `is_configured`; the only place the model is named
- `app/services/document_store.py`: document and segment persistence, `check_revision`, `stream_events`
- `app/services/document_generation.py`, `block_generation.py`, `widget_generation.py`: AI generation flows
- `app/services/block_parser.py`: parses model output into blocks
- `app/prompts/documents.py`: prompt text per flow (also `blocks.py`, `edit.py`, `widgets.py`, and example snippets under `app/prompts/examples`)
- `app/utils/db.py`: `init_db`, `get_conn`; also `app/utils/sse.py` (SSE framing) and `app/utils/logger.py` (logging setup)
- `README.md`: API, logging settings

## Depends on / used by
- Uses: SQLite at `data/notebook.db`, LiteLLM proxy, WeasyPrint
- Used by: `frontend/src/storage/api.ts`

## Rules and gotchas
- Needs `backend/.env` with `LITELLM_BASE_URL` and `LITELLM_API_KEY`; routes under `/ai` fail when it is missing
- Only the model set in `litellm_client.py` is ever called
- Logs carry sizes, counts, ids and timings only, never titles, prompts, document text or keys
- Generation quality lives in the prompts (`app/prompts/documents.py` QUALITY bar, `blocks.py`): level, depth, worked examples, and an interactive `html` or `3D` block per lesson (at most 2); `app/services/relevance.py` still drops off-topic circuit, molecule and geometry blocks
- Saves use a revision check (`check_revision`) to reject stale writes

## Testing
- `cd backend && .venv/bin/python -m pytest -q`. Tests live in `tests/`.

_Last verified at commit `8836859` on 2026-12-04._
<!-- module-docs:end -->
