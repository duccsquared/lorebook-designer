# Lorebook Designer: implementation plan

An AI-assisted lorebook editor for SillyTavern. It runs entirely in the browser, with no backend.

## 1. Scope

**Core**
- Create, edit, view and delete entries, summaries and trigger keywords.
- Hierarchy (countries → cities), with child summaries inserted into parents.
- Links between related entries.
- A native file format, plus SillyTavern World Info import and export.
- Autosave in the browser, and undo/redo.

**Tools**
- Trigger tester, token counts, search and filter, keyword suggestions, consistency checker, entry templates.

**AI**
- OpenRouter, with the user's own key and choice of model.
- Entry generation and editing.
- Organizing (create, move, delete), always reviewed before it is applied.

**Not planned for now:** accounts, cloud sync, collaboration, generating from source material, relationship graph, lorebook merging, NovelAI or character card formats, other AI providers.

**Assumptions:** desktop first, mobile layout in the last phase. Static hosting.

## 2. Architecture

Set `ssr: false` and build with `nuxt generate`. All data lives in the browser, so server rendering adds nothing.

```
app/
  lorebook/    plain TypeScript, no Vue: schema, operations, hierarchy,
               SillyTavern format, keyword matching, token counting
  ai/          OpenRouter client, prompts, response schemas
  storage/     IndexedDB autosave, file open and save
  stores/      Pinia: open lorebook, history, settings
  components/  App/ (existing), lorebook/, ai/
  pages/
```

**Every change is an operation.** Manual edits and AI proposals both become a list of `create`, `update`, `move` and `delete` operations, applied by one function. Undo/redo, the AI review screen and most tests come from this. Build it first; adding it later means rewriting every edit path.

**TypeScript** for `lorebook/`, `ai/` and `storage/`. Existing components stay in JavaScript.

**Zod** (already installed) validates imported files and AI responses.

**Dependencies added:** `pinia`, `idb`, `gpt-tokenizer`, `typescript`, `vitest`, plus `fake-indexeddb` and `@types/node` for tests. `npm run typecheck` checks the TypeScript core.

## 3. Data model

As built in `app/lorebook/types.ts`:

```ts
Lorebook {
  format: 'lorebook-designer', version: 1
  id, name, description, createdAt, updatedAt
  scanSettings { scanDepth?, tokenBudget?, recursive? }
  entries: Record<id, Entry>
  nextUid                         // next SillyTavern uid; uids are never reused
  templates: Template[]           // custom templates travel with the file
  stFile.topLevel                 // top-level fields of an imported file that the app does not model, kept as-is
}

Entry {
  id, parentId, sortIndex         // the tree
  uid                             // SillyTavern's number
  title                           // SillyTavern "comment"
  content                         // may contain {{children}}
  summary, summarySourceHash      // hash detects a stale summary
  keys[], secondaryKeys[], enabled, constant
  tags[], links[], templateId
  st                              // SillyTavern's own settings under its own names: order, position,
                                  // depth, probability, selectiveLogic, group, sticky, ...
  extra                           // SillyTavern entry fields the app does not model, kept as-is
  stAbsent                        // SillyTavern fields that were missing in the file, so they stay missing
}
```

All changes go through `applyOperations` (`operations.ts`). It returns a snapshot of what it changed, which `History` uses for undo and redo.

**Child summaries.** `{{children}}` expands to one line per enabled direct child: `- Title: summary`. It expands one level only, so it cannot loop. Other macros such as `{{char}}` and `{{user}}` are left alone.

**Stale summaries.** An entry is flagged when its expanded content no longer matches the hash taken when the summary was written or confirmed.

## 4. SillyTavern compatibility

A World Info file is `{ "entries": { "<uid>": { ... } } }`.

**What the sample files showed.** Both are Chub-style exports that carry two sets of field names for each entry: SillyTavern's own (`key`, `order`, `disable`, `comment`) and card-style copies (`keys`, `insertion_order`, `enabled`, `name`, `priority`, `extensions.*`). SillyTavern edits only its own fields, so after edits the copies are stale (for example `disable: true` next to `enabled: true`). The app therefore reads SillyTavern's fields as the truth and carries the copies through untouched in `extra`, without syncing them.

- **Import:** map SillyTavern's fields, keep all others, and place entries at the top level, in SillyTavern's display order. The user, or the AI organizer, arranges them afterwards. Entries may be an object keyed by uid or a list.
- **Export:** flatten the tree, expand `{{children}}`, and write only the fields the entry had, plus any the user changed from SillyTavern's defaults. New entries get every field.
- **Missing or wrongly typed values:** a missing field gets its SillyTavern default inside the app but stays missing in the export until it is changed. A value of the wrong type is kept as it was.
- **App data inside the file:** SillyTavern keeps unknown entry fields when it saves, so the export stores tree position, summaries, tags, links and the unexpanded text under a `lorebookDesigner` key on each entry that needs it. Re-importing restores them. If the text was edited in SillyTavern after the export, that edit wins. Pass `embedAppData: false` for a clean file. Untouched entries get no extra key.
- **Not synced:** the native file remains the master copy; SillyTavern does not know about the tree.
- **Round-trip rule, tested on both sample files:** import then export of an untouched file gives back exactly the original.
- **Imports always create a new lorebook** in the library, so opening a file twice never overwrites anything.

## 5. Features

**Editor.** Tree on the left, entry editor in the middle, side panel for summary, links and token count. Drag and drop to move entries, with a "Move to…" menu as the keyboard route. Deleting a parent asks whether to move its children up or delete them too.

**Search and filter.** By title, content, keywords, tags and status (constant, disabled, no keywords, stale summary). Matches keep their ancestors visible in the tree.

**Templates.** Built-in character, location, faction and item templates, plus user-defined ones. A template is a content outline and default field values.

**Token counts.** Per entry, expanded and per lorebook, with the total for "always active" entries. Counts are estimates, since tokenizers differ between models.

**Trigger tester.** Paste sample text to see which entries fire, which keyword fired them, what was dropped for budget, and the total tokens. It reimplements SillyTavern's behavior rather than copying its code, which is under the AGPL licence.

| Simulated | Shown but not simulated |
|---|---|
| Plain and regex keys, case, whole words | Probability (shown as a percentage) |
| Secondary key logic, constant, disabled | Inclusion groups |
| Recursion and token budget | Sticky, cooldown, delay |
| Insertion order, delay, delay until recursion | Vector matching, character filters, generation types |

Scan depth, token budget and recursion are global settings in SillyTavern, not part of the lorebook, so the tester has its own, remembered in the browser. When the budget is limited it takes always-active entries first, then higher order, and drops everything after the first entry that does not fit. The SillyTavern documentation is not fully clear on these points.

**Keyword suggestions**
1. Local checks, no AI: duplicates, overlaps, very short or common words, entries with no way to fire.
2. AI suggestions for one entry or a selection, accepted keyword by keyword.

## 6. AI layer

**Connection.** `fetch` straight from the browser. OpenRouter's preflight response allows any origin (checked for chat, models and key endpoints). No app key is ever shipped.

**Key storage.** OpenRouter's sign-in guide advises against keeping keys in browser storage, so:
- keep the key in memory by default;
- offer an opt-in "remember on this device", with a warning;
- recommend a key with a spending limit;
- never render imported or AI-written text as HTML, which could expose the key.

"Connect with OpenRouter" (OAuth) can come later.

**Requests**
- Model list from `/api/v1/models`, filtered to models that support structured outputs.
- `response_format: json_schema` with `provider.require_parameters: true`.
- Validate with Zod and retry once on a bad response.
- Stream long text, with a cancel button.
- Show estimated cost before large jobs and actual cost afterwards.

**Generate and edit.** Context is the entry, the lorebook description, its parent, sibling titles, child and linked entries and the template. Results appear as a before-and-after comparison.

**Organize.** Send the tree as titles and summaries, not full content. The model returns operations. On the review screen:
- each operation can be accepted or rejected;
- deletions start unchecked;
- rejecting a new parent also rejects moves into it;
- operations on entries edited since the request are marked out of date;
- applying is a single undo step.

**Consistency checker.** Check groups of related entries (subtree, links, mutual mentions) rather than the whole book at once. Each finding quotes the conflicting passages, the app confirms the quotes exist, and any fix goes through the review screen. It can miss contradictions between entries that never share a group, and the screen should say so.

## 7. Screens

| Route | Purpose |
|---|---|
| `/` | Lorebook list: new, open file, import, delete |
| `/editor?id=` | Tree, editor, search and filter, with tabs for the trigger tester and keyword checks |
| `/settings` | API key, model, theme |

## 8. Phases

Each phase ends in something usable.

| Phase | Work | Done when |
|---|---|---|
| 0. Foundation (done) | `ssr: false`, clean the skeleton, add dependencies and Vitest | The app builds with no demo content |
| 1. Data (done) | Schema, operations, history, native save/load, autosave, SillyTavern import/export | A real lorebook round-trips with no lost fields |
| 2. Editor (done) | Library, tree, editor, summaries, `{{children}}`, links, templates, search | A lorebook can be written by hand from start to export |
| 3. Testing tools (done; comparison with SillyTavern pending) | Token counts, local keyword checks, trigger tester | Results match SillyTavern on sample texts |
| 4. AI basics (done; not yet tried with a real model) | Settings, OpenRouter client, generate/edit, keyword suggestions | One entry can be generated, reviewed and applied |
| 5. AI at scale (done; not yet tried with a real model) | Organizer, review screen, consistency checker | A bulk change can be partly accepted and undone |
| 6. Polish | Mobile navigation, accessibility, errors, deployment | Deployed as a static site |

## 9. Skeleton changes (phase 0 unless noted)

- Replace the "Taskflow" name, demo home page and placeholder sidebar tabs.
- Remove the login layout and the user menu (account, sign out).
- Remove `console.log(sessionStorage)` in `AppTopbar.vue`.
- Fix `useNotification`: its timer removes the oldest toast, not the one that expired.
- Remember the theme choice (`useTheme` resets to the system setting on reload).
- Change the "API Error:" prefix in `useErrorWrapper`, which labels every error that way.
- Remove unused packages after confirming: `axios`, `vue3-apexcharts`, `vue3-json-excel`, `vue-simple-range-slider`.
- New components: tree, keyword tag input, operation review list, before-and-after view.
- Phase 2: add Escape and focus trapping to `AppModal`.

## 10. Risks

| Risk | Mitigation |
|---|---|
| Browser storage is cleared and work is lost | Request persistent storage, show "changes not exported", make export one click |
| Two tabs overwrite each other | Lock an open lorebook to one tab |
| SillyTavern changes its format | Keep unknown fields, test against real exports |
| Tester disagrees with SillyTavern | Compare on sample texts, state what is not simulated |
| Models return invalid operations | Schema validation, reference checks, review before apply |
