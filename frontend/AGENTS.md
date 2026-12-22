<!-- module-docs:start -->
# frontend

The Vite + React 19 app: a Lexical block editor with STEM blocks, the app shell, local asset storage and the client for the backend's document and AI APIs. It does not hold server state beyond what the storage layer syncs.

## Entry points
- `src/main.tsx`: mounts `App`, loads `dev/perfStats` (`tnbStats()` in the console)
- `src/App.tsx`: app root
- `src/editor/EditorArea.tsx`: the Lexical editor and its plugins
- `src/editor/streamIntoEditor.ts`: applies streamed AI output to the editor
- `src/editor/aiStreamBuilder.ts`: `$createNodeFromAiBlock`, `createAiStreamBuilder`
- `src/storage/api.ts`: `streamAiDocument`, `generateAiBlock`, `saveServerSegment`, `streamServerDocument`

## Key files
- `src/editor/nodeRegistry.ts`: `CORE_NODES`, `registerNode`; `src/editor/blockRegistry.ts`: block list; one folder per block under the nodes folder (see `src/editor/nodes/CUSTOM_NODE_GUIDE.md`)
- `src/editor/plugins/`: editor plugins (save, slash menu helpers, block controls, generate line)
- `src/editor/ai/`: AI block helpers (`generateBlock.ts`, `editContext.ts`, `sourceFiles.ts`); `followStream.ts` keeps the page scrolled to the text while the agent writes (pauses when the user scrolls up)
- `src/editor/assetStore.ts`, `src/storage/assetCleanup.ts`: IndexedDB assets (`idb-asset:<id>` references)
- `src/storage/documentStore.ts`: local documents; `src/components/AppLayout.tsx`: app shell (agent panel in `src/components/AgentPanel.tsx`)

## Depends on / used by
- Uses: Lexical, Vite dev server on :5173, backend on :8000 (`src/storage/api.ts`)

## Rules and gotchas
- Images and 3D models are stored in IndexedDB; the document keeps only a reference
- The editor must not lag or grow in RAM over time; mind listeners and node count in new plugins
- The right panel (`src/components/RightPanel.tsx`) shows one tool at a time: agent, then math/chemistry, then 3D properties; opening a math or 3D panel closes the agent
- Add a new block by following `src/editor/nodes/CUSTOM_NODE_GUIDE.md`

## Testing
- `cd frontend && npx tsc -b && npx vitest run`; lint with `npx oxlint src`. Tests sit next to the source as `*.test.ts`.

_Last verified at commit `8836859` on 2026-12-04._
<!-- module-docs:end -->
