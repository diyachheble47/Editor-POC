# 7Seers-Frontend vs hamara editor: analysis

Repo dekha gaya: `/home/diya-chheble/Experiment/7Seers-Frontend` (commit `0bb74d44`).
Is file mein **sirf analysis** hai. Hamare editor mein kuch badla ya hataya nahi gaya.

Jo cheez code mein dikhi wo "confirmed" hai. Jo sirf backend se pata chalegi wo
**"backend se confirm karna hai"** likhi hai. Maine un par guess nahi kiya.

---

## 0. Sabse badi baat (ek line mein)

> 7Seers lesson plan / lesson builder / workbook ko **Markdown text** ki tarah save karta hai
> (`resource[0].content`). Hamara editor **Lexical JSON** save karta hai.
> Hamare 20+ rich blocks (quiz, tabs, circuit, graph...) Markdown mein nahi aa sakte.
> Isliye "unke jaisa save" ka matlab hai: **dono banao, Markdown bhi aur apna JSON bhi**.

---

## 1. 7Seers mein ye teen cheezein kaise kaam karti hain

Teeno ek hi "tools" module ke andar hain: `src/modules/tools/`.
Teeno ke liye **ek hi editor aur ek hi save/publish code** hai. Sirf `modalPath` badalta hai.

| | Lesson Plan | Lesson Builder | Workbook |
|---|---|---|---|
| Menu ka naam | "Lesson Plan Generation" | "Lesson Builder" | "Workbook Generation" |
| Content `type` | `lesson-plan` | `lesson-builder` | `workbook` |
| Route | `/tools/lesson-plan/:id` | `/tools/lesson-builder/:id` | `/tools/workbook/:id` |
| Generate API | `POST ai-tools/v1/generate-lesson-plan` | `POST ai-tools/v1/generate-lesson-builder` | `POST ai-tools/v1/generate-workbook` |

Menu mein aur tools bhi hain jo hamare paas nahi hain: Assignment, Question Paper, Bloom's Taxonomy
(`generate-blooms-taxonomy`) aur 5E lesson plan. Is analysis mein sirf upar ke teen hain.

### 1.1 Generate karte waqt kya bhejte hain

Form (`tools/common/ModalForm`) se ye payload banta hai. Har payload ke saath teen cheezein
aur jaati hain: `course_id`, `id` (naya UUID), `path`.

```jsonc
// Lesson Plan
{ "topic": "...", "grade_level": "...", "duration": "30 min|40 min|1 hour",
  "special_requirements": "...", "tab_id": "abc123" }

// Lesson Builder
{ "topic": "...", "grade_level": "...", "lesson_description": "...", "tab_id": "abc123" }

// Workbook
{ "topic": "...", "grade_level": "...", "question_difficulty": "Easy|Medium|Hard",
  "lesson_description": "...", "additional_instruction": "...", "tab_id": "abc123" }
```

Form ke fields: `Subject` -> `topic`, `Grade/Class` (dropdown: Intermediate / Graduate /
Post-Graduate) -> `grade_level`.

Generate ka flow:
1. `GET /data/v1/utils/{contentType}/uuid` se naya `id` milta hai.
2. `POST ai-tools/v1/generate-*` chalta hai. Response mein `data[0].id` aata hai.
3. App `/tools/<type>/<id>` par chala jata hai.
4. Content **server ke bheje SSE** se aata hai: `new EventSource(NOTIFICATION_ENDPOINT + tab_id)`.
   Har message `{text, name, path, course_id}` hota hai. `text: "COMPLETED"` ya `"FAILED"` aane par band.
5. Editor mein typewriter effect se text dikhta hai.

**Matlab:** AI ka output **server par bhi bana rehta hai**. Frontend sirf dikhata aur edit karta hai.

### 1.2 Content kaise padhte hain (API)

```
Teacher : GET data/v1/course/content/{id}?type={modalPath}
Student : GET data/v1/learning_path/resource/{id}?type={modalPath}
```

Jis shape ko code padhta hai (`ToolsWrapper.jsx`):

```jsonc
{
  "data": [{
    "resource": [{ "text": "<markdown>" /* ya */, "content": "<markdown>" }],
    "path": { /* course / module ka path */ },
    "course_id": "...",
    "name": "...",
    "display_name": "..."
  }],
  "parent_nodes": [ ... ]
}
```

### 1.3 Save aur Publish (sabse zaroori)

Header mein do button hain (sirf teacher ko, student ko nahi):
`tools/common/Header/index.jsx`.

**Save** dabane par:

```
PUT data/v1/course/content/{id}
{
  "id": "<toolId>",
  "resource": [ { "content": "<markdown>" } ],
  "path": { ... },
  "course_id": "<course uuid>",
  "name": "<toolName>"
}
→ toast: "Content successfully saved."
```

**Publish** dabane par **wahi PUT**, bas ek field aur: `"publish": true`.
Lekin pehle ek check hota hai:

```
1. course_id hona chahiye
2. GET course details → is_published === true  AUR  published_sections.length > 0
   nahi to warning: "First associate the course to section, then publish content"
3. Phir PUT ... { ..., "publish": true }
→ toast: "Content successfully published."
```

Dhyan do: **"publish" koi alag API nahi hai** (tool page par). Ye save ka ek flag hai.

Course page par ek aur publish hai (alag modal, `PublishModal`):

```
POST   /data/v1/section/publish     { publish_type: "content" | "course", object_ids: [...], section_ids: [...] }
DELETE /data/v1/section/unpublish   (same shape, body mein)
```

Content node ka state: `is_draft` (naya content `is_draft: true` se banta hai) aur course ke
side `is_published`, `published_sections`.

Naya content node banana:

```
POST /data/v1/course/content
{ "content_info_list": [{ "name", "type", "display_name", "path", "course_id", "id", "is_draft": true }] }
```

### 1.4 Editor aur format (yahi compatibility ka dil hai)

`tools/common/Editor/` TipTap use karta hai, save mein markdown:

```js
onUpdate: ({ editor }) => setSaveData(editor.storage.markdown.getMarkdown())
```

Extensions: StarterKit (heading, bold, italic, strike, lists, blockquote, code, hr), Underline,
TextAlign, Table (resizable), CodeBlockLowlight, `tiptap-markdown`
(`html: true, tightLists: true, bulletListMarker: '-', breaks: true, linkify: false`).

**Isme ye nahi hain:** image, video, audio, quiz, chart, equation, tabs, callout, columns... Kuch nahi.
Student ko bhi wahi TipTap read-only mein dikhta hai (`viewOnly`, `setEditable(false)`).

### 1.5 Do aur cheezein jo integration ke liye kaam ki hain

- **MFE:** `vite.config.js` mein module federation `host_app` hai aur `./Tools` expose hota hai
  (`tools/ToolsMfe.jsx`). `?embed=1` par header nahi dikhta. Yaani 7Seers pehle se ek
  "doosre app mein embed" pattern use karta hai. Dono repo **React 19** par hain.
- **Role:** teacher (`teacher`, `_teacher`) edit kar sakta hai. Baaki sab `viewOnly`.
- **Auth:** axios interceptor (`src/interceptor`), `X-Username` header, 401 handle hota hai.

---

## 2. Hamare paas abhi kya hai

| | Hamara editor |
|---|---|
| Editor | Lexical (React 19, Vite 8) |
| Save format | **Lexical JSON** (`editorState.toJSON()` = `{ "root": { "children": [...] } }`), `document_segments.state` mein text ki tarah. Ek document = ek segment (`position` hamesha 0) |
| Save API | `PUT /documents/{id}/segments/0` body `{ state, title, wordCount, baseRevision }` (backend `heading` bhi leta hai, par frontend nahi bhejta) |
| Concurrency | `revision` / `baseRevision` (optimistic) |
| Save kab | **Autosave** (explicit Save button nahi) |
| Publish | **Hai hi nahi** |
| Course / section / path | Nahi hai |
| AI | `POST /ai/generate` (ham khud ka FastAPI), events `start / open / text / block / done / error` |
| AI kinds | `workbook`, `lesson_plan`, `lesson`, `edit` (+ ab `sources` = file se) |
| Files (image/video/audio) | Browser IndexedDB, reference `idb-asset:<id>` |
| Export | HTML (file embedded) aur PDF (WeasyPrint backend) |
| Users | Single local user (`local-user`) |

Hamare blocks: heading, paragraph, list, quote, code, table, divider **aur** callout, section,
toc, tabs, quiz, equation/math, matrix, chart/flowchart (mermaid), graph, circuit, molecule,
geometry, drawing (excalidraw), html widget, 3D model, columns, datatable, spreadsheet,
image, video, audio, youtube, embed.

---

## 3. JSON ka seedha comparison

### 7Seers: save

```json
{
  "id": "6f1c…",
  "resource": [ { "content": "# Photosynthesis\n\n| Term | Meaning |\n|---|---|\n| Chlorophyll | … |" } ],
  "path": { },
  "course_id": "a91e…",
  "name": "lesson-builder",
  "publish": true
}
```

### Hamara: save

```json
{
  "state": { "root": { "type": "root", "children": [ … Lexical nodes … ] } },
  "heading": "Photosynthesis",
  "title": "Photosynthesis",
  "wordCount": 412,
  "baseRevision": 7
}
```

### Fark ek jagah

| Cheez | 7Seers | Hamara |
|---|---|---|
| Content ka type | **string (markdown)** | **object (Lexical tree)** |
| Kahan rakha | `resource[0].content` | `state` |
| Document ki pehchan | `id` + `course_id` + `path` + `name` | `id` + `ownerId` |
| Draft/Publish | `publish: true` flag + `is_draft` | nahi |
| Version | nahi dikha | `revision` |
| Title | `name` / `display_name` | `title` |
| Multi-part | `resource` ek array hai (abhi 1 hi item use hota hai) | `segments` (position) |

`resource` ek **array** hai, to shayad ek hi content mein kai items ho sakte hain, par tools page
sirf `resource[0]` padhta aur likhta hai. Ye **backend se confirm karna hai**.

---

## 4. Hamare blocks ka Markdown mein kya hoga

Ye table batati hai ki agar sirf markdown save karein to kya khoyega.

| Hamara block | Markdown mein | Lossless? |
|---|---|---|
| heading, paragraph, bold/italic/strike | `# …`, text, `**…**` | Haan |
| underline, text align | inline HTML (`html: true` hai) | Haan |
| bullet/number list | `- …`, `1. …` | Haan |
| table | GFM pipe table | Haan (merged cells nahi) |
| code, divider, quote | ` ``` `, `---`, `>` | Haan |
| link | `[x](url)` | Haan |
| **section** (card) | `## Heading` | Nahi (card ban jata hai plain heading) |
| **callout** (tip/warning) | `> **Tip:** …` | Aadha (type ka rang jaata hai) |
| **quiz** | numbered list + options + "Answer key" | **Nahi** (interactive nahi rehta) |
| **tabs** | headings ke neeche text | Nahi |
| **equation / math** | `$$ … $$` ya plain text | Aadha (7Seers ka TipTap math nahi dikhata) |
| **chart / flowchart** | ` ```mermaid ` code block | Nahi dikhega (code dikhega) |
| **graph, circuit, molecule, geometry, drawing, 3D, html widget, columns, datatable, spreadsheet** | kuch nahi | **Nahi** |
| **image / video / audio** | `![](url)`, link | Tabhi jab file **upload ho kar URL mile** (abhi `idb-asset:` local hai) |
| toc | kuch nahi | Nahi |

**Nateeja:** sirf markdown save karein to hamare editor ki sab khaas cheezein kho jaayengi.
Isliye dono save karne ka sujhav (neeche).

---

## 5. Flow ka comparison (save aur publish)

| | 7Seers | Hamara abhi |
|---|---|---|
| Naya content | UUID API + `POST course/content` (draft) | `POST /documents` |
| Save | **Button** -> `PUT`, toast "Content successfully saved." | Autosave, "Saved" status |
| Publish | **Button** -> `PUT` + `publish: true`, pehle section check | Nahi hai |
| Publish rule | Course kisi section se juda ho + published ho | Nahi |
| Bahar ka publish | `POST /data/v1/section/publish`, `DELETE …/unpublish` | Nahi |
| Student ka view | Read-only TipTap, alag GET API | Nahi |
| Header | `Home` icon + "Lesson Plan > displayName" + Publish + Save | Hamari TopBar (Preview, Read aloud, Undo, Export...) |
| Wapas jaana | Course page par (`COURSE_NAV_*` localStorage se tab yaad rakh kar) | Nahi |
| Role | teacher edit, baaki `viewOnly` | Sab edit |

---

## 6. Jo cheezein zaroor milani hongi (gap list)

1. **Content type string:** `lesson-plan`, `lesson-builder`, `workbook` (hyphen wale). Display naam alag
   hain: "Lesson Plan", "Lesson Builder", "Workbook". Ham abhi `lesson_plan`, `lesson`, `workbook` bolte hain.
2. **Content ka pehchan:** `id` (UUID), `course_id`, `path`, `name`, `display_name`. Hamare documents ke paas
   ye sab nahi hai.
3. **Save envelope:** `resource: [{ content }]`, `publish` flag. Hamara `segments` model alag hai.
4. **Files:** hamare image/video/audio local IndexedDB mein hain. 7Seers mein file upload
   ek **presigned URL** se hota hai (`uploadResourceFile`, reference material wala flow). Hamari
   files ko bhi upload karke URL banana padega, warna publish ke baad dusre log dekh nahi paayenge.
5. **Grade values:** 7Seers: "Intermediate / Graduate / Post-Graduate". Hamare AI mein "Class 7" jaisa free text.
6. **AI kahan chalta hai:** 7Seers mein server (`ai-tools/v1/generate-*`) text bhejta hai. Hamara
   `/ai/generate` blocks bhejta hai (JSON). Dono ko ek rakhna hai ya alag, ye decide karna hai.
7. **Doosre features jo content padhte hain:** Podcast (`/bsc/v1/podcast/generate` with
   `content_id` + `content_type`), Flashcards, Chat. Ye server par content **text** ki tarah padhte hain.
   Isliye content ka text (markdown) hamesha saath mein save hona chahiye, warna ye sab toot jaayenge.
8. **Auth:** hamara single local user hai. 7Seers mein Ory + `X-Username` header.

### Ek chhota bug jo 7Seers ke code mein dikha (hamara kaam nahi, bas jaankari)

`ModalForm/helper.jsx` ke workbook payload mein `values["Additonal Instruction"]` (spelling galat) hai,
jabki form ka field naam "Additional Instructions" hai. Isse `additional_instruction` shayad hamesha
`undefined` jata hai. Backend/7Seers team ko bata dena chahiye.

---

## 7. Sujhav (discuss karne ke liye, abhi kuch banaya nahi)

### Rule jo aapne diya: hamare editor se kuch hataana nahi

Isliye sab kuch **jodna** hai, ek alag "integration layer" mein, hamare existing code ko chhue bina.

### A. Save ka format: dono (recommended)

```jsonc
PUT data/v1/course/content/{id}
{
  "id": "...",
  "resource": [{
    "content": "<markdown>",          // 7Seers ke viewer, podcast, flashcards, chat ke liye
    "editor_state": { ...lexical }    // hamara poora JSON, taaki kuch na khoye   ← naya field
  }],
  "path": {}, "course_id": "...", "name": "lesson-builder", "publish": false
}
```

- `content` (markdown) hamesha bharo: ye 7Seers ke baaki features ke liye zaroori hai.
- `editor_state` mein hamara JSON rakho: hamare editor mein dobara kholne par kuch nahi khoyega.
- **Sawaal backend ke liye:** kya `resource[0]` mein extra field `editor_state` allowed hai, ya alag key
  chahiye? (Ye guess nahi karna hai, confirm karna hai.)

Agar backend extra field nahi leta to **plan B:** markdown ke andar hi ek HTML comment mein JSON chhupana
(bhaari aur nazuk hai), ya alag content item (`resource[1]`). Plan A hi acha hai.

### B. Hamare editor mein jodna (sab additive)

Ek alag folder, jaise `src/integration/sevenSeers/`:

| Kya | Kaam |
|---|---|
| `types.ts` | 7Seers ke envelope ke types (`SaveBody`, `ContentType`) |
| `toMarkdown.ts` | Lexical state -> markdown (section/callout/quiz/tabs ke fallback rules table 4 jaise) |
| `fromMarkdown.ts` | 7Seers ka markdown -> hamare blocks (taaki unke bane content ko ham kholein) |
| `client.ts` | `generateUid`, `readContent`, `saveContent`, `publishContent` (sirf wohi endpoints jo upar hain) |
| `config` | Ek flag `sevenSeersMode` (off ho to editor bilkul pehle jaisa) |

Aur UI mein (flag ON hone par hi): **Save** aur **Publish** button, "draft / published" ka status, `viewOnly`
agar teacher nahi hai. Autosave rakhna hai: wo "Save" jaisa kaam karega (draft), "Publish" us par
`publish: true` lagayega.

### C. AI generate

Do raaste:
1. **Hamara AI chalta rahe** (`/ai/generate`) aur output hamare blocks mein. Save par markdown + JSON.
2. **7Seers ka generate** (`ai-tools/v1/generate-*`) use karo, output markdown ko `fromMarkdown` se blocks banao.

Mera suggestion: abhi (1). Kyunki hamare blocks (quiz, graph, circuit...) wahi AI banata hai jo 7Seers ka
markdown nahi bana sakta. Payload mapping ke liye: `topic` -> `title`, `grade_level` + `duration` +
`special_requirements` / `lesson_description` / `question_difficulty` -> hamara `description`.

### D. Pehle kya kare (order)

1. Backend se 4 sawal confirm karo (neeche).
2. `types.ts` + `client.ts` + `toMarkdown.ts` banao, tests ke saath (markdown nikalna pure function hai).
3. Save / Publish button + draft status (flag ke peeche).
4. Files ka upload (image/video/audio -> URL).
5. `fromMarkdown` (unke content ko kholne ke liye).
6. Last mein: UI ka course page se "wapas jaana" aur `viewOnly`.

---

## 8. Backend / 7Seers team se poochne ke sawal

1. `resource[0]` mein **extra JSON field** (`editor_state`) save ho sakta hai? Wapas aata hai?
2. `resource` array mein kitne items ho sakte hain, aur `type` kaise decide hota hai?
3. Files (image/video/audio) ka **upload API** kaun sa hai (presigned URL wala flow), aur HTML export / PDF ke liye
   kya URL public hote hain?
4. Podcast / flashcards / chat **content ko kaise padhte hain** (sirf markdown text, ya kuch aur)?
5. (Optional) AI generate **frontend se** hamare backend par jaye ya 7Seers ke `ai-tools` mein?

---

## 9. Jo maine check nahi kiya

- 7Seers ka **backend** mere paas nahi hai. Saare API shape frontend code se nikaale hain.
  Jo response/field frontend padhta hai wo likha hai. Server aur kuch bhi bhej sakta hai.
- Maine 7Seers app **chalaya nahi**. Sab code padh kar.
- Student side ke renderer (`/student/...`) ko poora nahi dekha. Sirf tools page ko.
- `course` (purana) aur `course3.0` (naya) dono modules hain. Maine course3.0 ko hi dekha. Publish modal ka
  `course` (purana) wala alag ho sakta hai.
