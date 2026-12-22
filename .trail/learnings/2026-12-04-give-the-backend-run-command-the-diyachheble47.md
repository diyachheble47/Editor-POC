---
title: Give the backend run command; the user starts it
author: Diyachheble47
date: 2026-12-04
standing: true
---

## Decided
The user keeps asking for the backend command and often runs it themselves.
FastAPI backend: from `backend/`, run `.venv/bin/uvicorn app.main:app --reload --port 8000`. The frontend is `npm run dev` on 5173.
When the user says to stop the backend, stop it and free port 8000. Don't restart it behind their back.

## Watch out
After prompt or Python changes, the user must restart the backend. Say so in the reply.

_Told to Claude in 2 past sessions here, most recently on Nov 23._
