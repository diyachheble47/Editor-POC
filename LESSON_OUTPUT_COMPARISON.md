# Lesson Builder, Lesson Plan and Workbook: 7Seers vs Editor POC

Date: 2026-11-24
Compared: `/home/diya-chheble/Experiment/7Seers-Frontend` (branch `Fix/TpoBug`, read only) against this Editor POC (`feat/ai-agent-stem-blocks`).

> **Limit of this review:** the 7Seers backend (`ai-tools/v1/generate-*`) is not in the frontend repo. So I cannot see the schema the server asks the model for. This comparison covers what the 7Seers frontend sends, receives, displays and saves. If you can share the backend prompt or a sample response, I can compare the JSON itself.

---

## 1. Short answer

| | 7Seers | Editor POC |
|---|---|---|
| What the AI returns | One **Markdown text** stream | One **typed JSON object per line** (JSON Lines), 20+ block types |
| What is stored | One Markdown string in `resource[0].content` | A Lexical JSON tree per segment, in a `{ version, state }` envelope |
| Visuals and interactivity | Headings, lists, tables, code, bold | Charts, graphs, circuits, molecules, geometry, flowcharts, quizzes, tabs, callouts, equations, safe HTML widgets |
| Checking the AI output | None visible on the client | Every line is cleaned and checked before it reaches the editor |
| Saving | Whole document, last write wins | Autosave with a revision number; a stale save gets a 409 conflict |
| Portability | Very high (Markdown opens anywhere) | Low (our own JSON; HTML export only, no Markdown) |

**Verdict:** the Editor POC is better for the content teachers need: diagrams, quizzes, structure, and safe editing. The 7Seers approach is better for portability and simplicity. The best path is to **keep our typed JSON as the source of truth and add a Markdown export**, so the content can go into 7Seers as well.

---

## 2. How 7Seers does it (frontend view)

**Create menu.** "Lesson Plan", "Lesson Builder" and "Workbook Generation" are listed in `src/modules/course3.0/course/constant.jsx:122-124`.

**Form payloads.** `src/modules/tools/common/ModalForm/helper.jsx:4-25`:
- Lesson plan: `topic, grade_level, duration, special_requirements, tab_id`
- Lesson builder: `topic, grade_level, lesson_description, tab_id`
- Workbook: `topic, grade_level, question_difficulty, lesson_description, additional_instruction, tab_id`

**Request.** `POST ai-tools/v1/generate-lesson-plan` (and the other two) in `src/modules/tools/services/api.jsx`.

**Stream.** `src/modules/tools/hooks/useStreamingAPI.jsx` opens an `EventSource` keyed by `tab_id`. Each event is `{ text, name, path, course_id }`. The `text` pieces are joined into one string. The stream ends on `"COMPLETED"` or `"FAILED"`.

**Display.** `src/modules/tools/common/Editor/index.jsx` writes the streamed text into a Tiptap editor with `tiptap-markdown`. So the Markdown is parsed into rich text as it types.

**Save.** `src/modules/tools/common/Header/index.jsx:74-83` sends a `PUT data/v1/course/content/{id}` with:

```json
{
  "id": "...",
  "resource": [{ "content": "<the whole Markdown string>" }],
  "path": {},
  "course_id": "...",
  "name": "..."
}
```

**Load.** `src/modules/tools/pages/ToolsWrapper/index.jsx:22-25` reads `resource[0].text || resource[0].content`.

**What the Markdown would look like** (illustrative only, not a real sample):

```markdown
# Photosynthesis

## 1. Introduction
Plants use light to make glucose.

| Stage | Minutes |
|---|---|
| Warm-up | 5 |
```

---

## 3. How the Editor POC does it

**Generation.** `POST /ai/generate` streams Server-Sent Events (`backend/app/routers/ai.py:76`). The kinds are `workbook`, `lesson_plan` and `lesson` (`backend/app/ai_prompts.py:129-160`). The UI names match 7Seers: "Create a Workbook / Lesson Builder / Lesson Plan" in `src/editor/AgentFlyout.tsx`.

**Output contract.** `backend/app/ai_prompts.py` (`BLOCK_FORMAT`) asks for one JSON object per line. Examples:

```json
{"type":"heading","level":1,"text":"Photosynthesis"}
{"type":"section","text":"1. Introduction"}
{"type":"table","rows":[["Stage","Minutes"],["Warm-up","5"]]}
{"type":"quiz","questions":[{"q":"What gas do plants take in?","options":["O2","CO2"],"answer":1,"why":"..."}]}
{"type":"graph","functions":["x^2"],"points":[[1,1],[2,4]],"connect":false}
```

**Sanitising.** `backend/app/ai_blocks.py` (`sanitize_block`, line 172) runs on every line:
- Unknown block types are dropped.
- Length caps: 200 blocks, 2000 characters of text, tables at most 20×8, graphs in the range -10 to 10.
- Circuit wires must join real part ids.
- Molecules must be valid SMILES.
- HTML widgets that need the network are rejected (`_UNSAFE_HTML`).

**Relevance filter.** `backend/app/relevance.py` drops a circuit, molecule or geometry block when the topic never mentions it.

**Storage.** `backend/app/routers/documents.py:121-160` saves each segment's Lexical state as-is, with `baseRevision`. A stale save gets a conflict error (`check_revision`). Each save bumps the document revision.

**AI edit.** `EDIT_SYSTEM` in `ai_prompts.py` returns `{"type":"keep","ref":N}` for blocks that should not change. Only the changed blocks are rewritten.

---

## 4. Side-by-side

| Criterion | 7Seers | Editor POC | Better |
|---|---|---|---|
| Richness of content | Text, lists, tables, code | 20+ block types including charts, circuits, molecules, quizzes, widgets | **Ours** |
| Validation of AI output | None visible in the frontend | Per-line sanitiser, relevance filter, size caps | **Ours** |
| Simplicity | Very simple, one string | Typed schema, many node types to maintain | **7Seers** |
| Portability and export | Markdown works everywhere | HTML and print only; no Markdown | **7Seers** |
| Editing with AI | Not in this repo | Keep-by-reference edits, only changed blocks rewritten | **Ours** |
| Save safety | Whole-document PUT, last write wins | Revision check, 409 on stale save | **Ours** |
| Partial or failed generation | Stream error marks the job complete | Errors surfaced as SSE `error` events | **Ours** (see below) |
| Integration with course/LMS | Yes: course, module, section, publish | No: local, single user, stub owner | **7Seers** |
| Model choice | Their backend (unknown) | Gemini only | Tie / unknown |
| Test coverage | Not visible in this repo | `backend/tests/test_ai.py` (29 tests) | **Ours** |

---

## 5. Problems I found in 7Seers (from reading the code)

Ordered by impact. Items 1 and 4 are the important ones.

1. **Saving an untouched document may send empty content.** Confidence: high from the code, not yet seen in a browser.
   - `ToolsWrapper/index.jsx:12` starts `saveData` as `[]`.
   - `setSaveData` is only called on editor updates and during typewriter streaming (`common/Editor/index.jsx:64`, `:159`).
   - When a saved item is opened (no `TAB_ID`), `common/Editor/index.jsx:~99` calls `setContent`. In Tiptap 2, `setContent` defaults to `emitUpdate = false` (`node_modules/@tiptap/core/dist/index.js:2505`), so `setSaveData` is not called.
   - `Header/index.jsx:151` (Save) and `:143` (Publish) send `resource: [{ content: saveData }]`.
   - Result: open a saved lesson, change nothing, click Save or Publish. The request body is `content: []`. Whether the backend overwrites the lesson with that is not visible here.
   - **How to check (you run it):** open a saved lesson in the browser, do not type, click Save, and inspect the `PUT` body in DevTools.

2. **A stream error is treated as a finished lesson.** `hooks/useStreamingAPI.jsx`: `onerror` sets `isStreamingComplete = true` and closes the stream, but shows no error. A half-written lesson looks complete and can be saved or published.

3. **One shared debounce timer.** `common/Editor/helper.jsx:499-` keeps a single `timeoutRef` for every caller. `useEditorCanvas.jsx:30` uses the same helper. Any call cancels the others. Impact is small today because only one editor is active per page.

4. **Dead file with a hard-coded dev URL.** `src/modules/tools/Editors/EditorWrapper.js:120` opens `http://localhost:8000/stream`. Nothing imports it. Delete it so nobody copies it.

5. **Inconsistent `resource` shape.** `CourseData/index.jsx:37` says the backend returns `resource` as a string, an array or an object. `ToolsWrapper` reads `text || content`. Normalise it in one function.

---

## 6. Weaknesses in the Editor POC (honest list)

1. **No Markdown or other portable export.** There is an HTML export (`src/editor/exportHtml.ts`) and a print path. Teachers who want the lesson in 7Seers cannot move it.
2. **Block counts are only a prompt request.** The prompt asks for 70–100 blocks. No code checks the count, so a short output is accepted silently.
3. **Dropped blocks are invisible to the teacher.** `routers/ai.py:118-123` logs "dropped off-topic" at `info` level only. The teacher never learns that a diagram was removed.
4. **Lock-in to our JSON.** Our format is tied to our node types. Moving it elsewhere needs a converter.
5. **Single local owner, no auth, SQLite.** Fine for a POC. Not for shared use.
6. **Large node library.** Each new block type needs a sanitiser rule, a node, a renderer, CSS and export support. Maintenance cost grows with each one.

---

## 7. Recommended improvements

### For the Editor POC (in priority order)

1. **Add Markdown export and import.** Map each block to Markdown with a fallback:
   - chart or graph → a table of the values, or a fenced Mermaid block
   - quiz → numbered questions with an answer key
   - circuit or molecule → a text description, plus an image if one is rendered
   This makes the content usable in 7Seers' `resource[0].content`.
2. **Check the block count.** If a workbook or lesson comes back under its target, run one continuation call or tell the teacher the output was short.
3. **Tell the teacher what was dropped.** Show a small note, for example "2 diagrams were skipped as off-topic", instead of logging silently.
4. **Store teacher metadata as fields.** Grade, duration and subject should be stored on the lesson plan, not only in the prompt. They are needed for search, export headers and the 7Seers mapping.
5. **Add a text alternative for each visual.** A short description for every chart, graph, circuit and molecule helps screen readers and printed copies.
6. **Add golden tests.** Save a few real model outputs as JSON-Lines fixtures and test `sanitize_block` against them, so prompt changes do not break parsing.
7. **Check `schemaVersion` on load.** The database has the field. Make the loader read it and migrate older documents.

### For 7Seers (things the frontend could adopt from this comparison)

1. **Fix the empty-save risk** (section 5, item 1). Initialise `saveData` from the loaded content, or call `setSaveData` after `setContent`.
2. **Show a real error state** when the stream fails, and block publish for partial output.
3. **Delete `Editors/EditorWrapper.js`.**
4. **Make the debounce per instance**, not a shared singleton.
5. **Normalise `resource` in one place.**
6. **Consider structured blocks for workbook answer keys and quizzes.** Plain Markdown makes it hard for students to check answers or for the app to score them.

---

## 8. What I did not check

- The 7Seers backend prompts and response schema (not in the repo).
- The live 7Seers app. Section 5 item 1 needs a browser check by you.
- Whether the 7Seers backend overwrites content when it receives `content: []`.
- Anything in the 7Seers `presentation-v2` path, which is separate from these three tools.






####If your backend sends data in Markdown (md), you can load it directly into Lexical using the $convertFromMarkdownString() helper function from the @lexical/markdown package.

How to Load Backend Markdown into Lexical

1. Install the Markdown Package. Make sure you have @lexical/markdown installed in your project.bash
npm install @lexical/markdown
Use code with caution.
2. Initialize via editorState or a Plugin. If you already have the Markdown string when the editor mounts, you can pass a function to editorState in your initialConfig. If the data arrives asynchronously from an API, run the conversion inside editor.update().javascript
import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $convertFromMarkdownString, TRANSFORMERS } from '@lexical/markdown';

function LoadMarkdownPlugin({ markdownFromBackend }) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    if (!markdownFromBackend) return;

    editor.update(() => {
      $convertFromMarkdownString(markdownFromBackend, TRANSFORMERS);
    });
  }, [editor, markdownFromBackend]);

  return null;
}
Use code with caution.

Important Things to Keep in Mind

• Register Required Nodes. Lexical will throw an error or ignore formatting if the matching nodes are not registered in your initialConfig.nodes array. For standard Markdown, make sure to include HeadingNode, QuoteNode, ListNode, ListItemNode, CodeNode, and LinkNode.
• Saving Changes Back to Markdown. When the user edits the content and you want to send Markdown back to your API, call $convertToMarkdownString(TRANSFORMERS) inside an OnChangePlugin or on form submit.
• Handling Unsupported Syntax. Built-in TRANSFORMERS cover standard elements like headings, bold, italics, lists, quotes, code blocks, and links. If your backend sends tables or images, you will need to add custom transformers to the array.
Does your backend Markdown include tables, images, or custom tags, or just basic formatting? Let me know and I can share the exact node and transformer setup for it.
