# Labels tab

Admin settings → **Labels**, behind the page's `IMPORT_DATA` gate. CRUD over the full labels
dictionary — the master table the editor multi-select draws its values from (distinct from the
in-use `/components/meta/labels` junction).

## Gating

- **Read** (the table): open to anyone who reaches the admin section — the page itself is behind
  `IMPORT_DATA`.
- **Write** (create / edit / delete): additionally needs Admin mode armed **and** the
  `EDIT_METADATA` permission. `canManage = adminMode && hasPermission(user, PERMISSIONS.EDIT_METADATA)`;
  without it every action button is disabled.

## API

CRS `labels-refactoring`:

- `GET /rest/api/4/labels` — the full dictionary as objects
  `{ id, value, description, createdAt, updatedAt }[]`. Replaces the deprecated
  `GET /components/meta/labels/dictionary` (a bare `string[]`).
- `POST /rest/api/4/labels` — create; body `{ value, description }` → the created object.
- `PATCH /rest/api/4/labels/{id}` — edit; body `{ value?, description? }` → the updated object.
- `DELETE /rest/api/4/labels/{id}` — delete; `204` unused / `409` in use / `404` unknown id.

Duplicate `value` on create/update → `409`; blank or over-long `value` → `400`. All writes gate on
`EDIT_METADATA` (not admin-only).

The legacy `GET /components/meta/labels/dictionary` is deprecated; the editor's
`useLabelsDictionary` now calls the new `/labels` endpoint and maps `{value}[] → string[]` so its
consumers are unchanged.

## UX

- **Table** of Value / Description / Updated (relative time) / Actions. Empty state and a
  load-error block with Retry.
- **Add label** / **Edit** share an inline dialog form: Value (input) and Description (textarea).
  Blank Value is rejected client-side. Create/edit errors (`400` validation, `409` duplicate) render
  inline in the dialog; success fires a toast.
- **Delete** asks for confirmation. An in-use `409` keeps the dialog open and explains why the
  value cannot be removed.

## Files

- Panel: [`frontend/src/components/admin/LabelsDictionaryPanel.tsx`](../../frontend/src/components/admin/LabelsDictionaryPanel.tsx)
- Hooks: [`frontend/src/hooks/useLabelsCrud.ts`](../../frontend/src/hooks/useLabelsCrud.ts), [`frontend/src/hooks/useLabelsDictionary.ts`](../../frontend/src/hooks/useLabelsDictionary.ts)
- Types: [`frontend/src/lib/types.ts`](../../frontend/src/lib/types.ts) (`LabelEntry`, `LabelCreateRequest`, `LabelUpdateRequest`)
