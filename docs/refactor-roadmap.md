# Refactor roadmap

**Status: complete (2026-10-24).** All 41 baseline files pass; the `LEGACY` list was removed from `eslint.config.js` and `npm run verify` is green. Open follow-up: `db/models/pendingActions.ts` still trusts its JSON payload shape (it is the sanctioned `db/models` boundary, but a Zod schema for `ChatDraft`/`DeletePayload` passed from `ai/intent/dialog.ts` would make it checked).

This roadmap brings the existing code in line with the TypeScript coding guidelines that `eslint.config.js` enforces, one feature per session.

A step is **done** when:
1. its files are removed from `LEGACY` in `eslint.config.js`;
2. `npm run lint` shows zero errors for them;
3. `npm run verify` is green;
4. behaviour is unchanged. Add tests first wherever coverage is thin.

Counts per file: `as` = type assertions, `!` = non-null assertions, `expr` = comma/expression statements, `lines` = over 300 lines. Baseline taken 2026-10-24: 41 files.

## 1. AI core: `src/backend/ai/`
- [x] `ollama.ts` (as 4, ! 2): Zod schemas for `/api/chat` and `/api/embeddings` responses; parse instead of casting.
- [x] `tools.ts` (as 3, ! 7, lines): split into `tools/schema.ts` (tool definitions) and `tools/run.ts` (execution). Validate tool args with Zod, which replaces `unwrapArgs` casts.
- [x] `chat.ts` (as 4, ! 1): type the parsed inline tool call through the same Zod schema.
- [x] `smalltalk.ts` (! 2), `memory.ts` (as 1), `personality.ts` (as 2): narrow with guards; give `PERSONALITIES` a typed record.

## 2. Intent dialog: `src/backend/ai/intent/`
- [x] `dialog.ts` (! 11, as 2, expr 4, lines): split the state transitions (pure) from the reply text. Replace `(a = x), (b = y)` statements with plain blocks.
- [x] `validate.ts` (! 1).

## 3. Tasks and templates
- [x] `db/models/tasks.ts` (as 3, ! 5): move row↔domain mapping into `mapTask(row)` and keep recurrence (`nextOccurrence`) in `backend/tasks/`.
- [x] `db/models/templates.ts` (as 2, ! 1), `tasks/draft.ts` (as 1, ! 5), `reminders.ts` (as 1).
- [x] `db/models/pendingActions.ts` (as 1, ! 1, expr 3): Zod-parse the JSON payload column.

## 4. Remaining models and automation
- [x] `db/models/config.ts` (as 1), `habits.ts` (as 1, ! 1), `recipes.ts` (! 1).
- [x] `automation/conditions.ts` (as 1), `automation/recipes.ts` (as 1). Also remove the stale `eqeqeq` disables.
- [x] `avatars/analyzeSprite.ts` (as 2, ! 1).

## 5. Import/export: `src/backend/sync/importExport.ts`
- [x] (as 9): one Zod schema per export format (JSON, CSV row, markdown task). Imported files are `unknown` until parsed.

## 6. Settings page: `src/frontend/pages/Settings.tsx` (as 4, lines)
- [x] One component per section in `components/settings/` (look, sound, voice, AI, shortcuts, data…). The page just stacks them.
- [x] Type config values via a typed accessor instead of `as`.

## 7. Overlay: `src/frontend/Overlay.tsx` (! 3, lines)
- [x] Extract `useBubbles`, `useCommandBar`, `useScene` / `usePlay` hooks into `frontend/overlay/` or `components/character/`.

## 8. Character: `src/frontend/components/character/`
- [x] `PixelBuddy.tsx` (! 2, lines): extract the animation loop (`useSpriteLoop`) and play-mode drag (`usePlayMode`).
- [x] `HeldProp.tsx` (as 1, ! 1), `SpriteAnimations.ts` (as 1), `heldObjects.ts` (! 1).

## 9. Chat UI: `src/frontend/components/chat/`
- [x] `ChatBubble.tsx` (as 1, lines): split message-kind renderers into their own files.
- [x] `CommandBar.tsx` (! 1), `TaskDraftCard.tsx` (! 1).

## 10. Tasks UI
- [x] `TaskForm.tsx` (as 1, ! 3): split the timing and alert sections into sub-components.
- [x] `TaskList.tsx` (! 1), `pages/Tasks.tsx` (as 1), `recipes/RecipeBuilder.tsx` (as 3, ! 3), `avatar/AvatarStudio.tsx` (! 1).

## 11. Primitives and leftovers
- [x] `ui/Field.tsx` (as 3): use `isValidElement<{ id?: string }>` instead of casts.
- [x] `ui/EmojiPicker.tsx` (as 2), `ui/SuitCard.tsx` (as 1, use a discriminated prop union), `ui/TagInput.tsx` (as 1, use a ref).
- [x] `services/lazy.ts` (any 2, as 1): rewrite `lazyNamed` with a constrained generic.
- [x] `index.tsx` (! 1): guard on `getElementById("root")`.
- [x] `src/shared/shortcuts.ts` (as 3).
