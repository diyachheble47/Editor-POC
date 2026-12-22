---
title: "React Doctor's memory and cleanup warnings on the editor are mostly false positives"
author: Diyachheble47
date: 2026-12-04
branch: refactor/backend-ai-api
cost: { minutes: 27, tokens: 300434 }
touches:
  - CLAUDE.md
  - backend/AGENTS.md
  - backend/CLAUDE.md
  - frontend/AGENTS.md
  - frontend/CLAUDE.md
---

## Decided
Treat React Doctor output on the frontend as a shortlist to read, not a list to fix. A full scan gave 160 findings; checking the code showed the object-URL, effect-cleanup and listener warnings were already handled.

## Tried and ruled out
Fixing the "no cleanup" and "object URL not revoked" warnings: each already releases its resource.
In the code:
- Model3DViewer.tsx: objectUrlToRevoke is revoked in the effect cleanup.
- mediaExport.ts: openSource returns a release() that revokes the URL; the caller runs it in a finally block.
- GraphBoard.tsx: the effect cleanup calls JXG.JSXGraph.freeBoard(board), which frees its listeners.
- BlockControlsPlugin.tsx: the drag handler's cleanup() removes all four listeners, and end, cancelDrag and Escape all call it.
- drawingShapes.ts: Math.random only seeds Excalidraw shapes, nothing security related.

## Watch out
Still unchecked and worth a look: the media iframe sandbox allows scripts and same-origin together (is the src user-supplied?), exportPdf sets innerHTML from a rendered mermaid SVG (is it sanitized?), and four context providers build their value object every render. The 15 no-ref-current-in-render errors are likely the deliberate "latest value" ref pattern, but were not all read.
Run: cd frontend && npx -y react-doctor@0.9.18 --json --no-score -y
