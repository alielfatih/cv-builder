# ATS CV Builder — API Documentation

## 1. JSON Schema (`schemaVersion: "1.1.0"`)
See `data/data.json` for a complete starter document.

| Field | Type | Notes |
| --- | --- | --- |
| `meta.paperSize` | `"a4" \| "letter"` | Page dimensions for preview & PDF |
| `meta.cvFont` | `"sans" \| "serif"` | Maps to `Helvetica` or `Times-Roman` in PDF 1.4 |
| `meta.accentColor` | `"teal" \| "navy" \| "charcoal" \| "burgundy"` | ATS-safe muted accent (body text stays dark) |
| `meta.density` | `"compact" \| "standard" \| "spacious"` | Adjusts margins, font size & line spacing |
| `meta.headerAlign` | `"left" \| "center"` | Single-column header alignment |
| `meta.contactSep` | `"•" \| "\|" \| "–"` | Separator character between contact items |
| `meta.showPageNumbers` | `boolean` | Adds centered `"Name — Page X of Y"` footer in PDF |
| `profile` | `object` | `fullName`, `headline`, `cvSummary`, `location`, `contact` |
| `sections[]` | `array` | Types: `"entries"`, `"skills"`, `"list"`, `"text"`; supports `visible: boolean` |

## 2. Core JavaScript Modules

### `js/store.js`
- `ACCENT_COLORS` — map of `{ hex, rgb, label }` for ATS-safe palettes.
- `normalizeCvData(raw)` — fills defaults and sanitizes section & meta structures.
- `fetchCanonicalData()` — fetches `./data/data.json` relative to `import.meta.url`.
- `loadLocalDraft()` / `saveLocalDraft(data, source)` / `clearLocalDraft()` — active draft storage (`cvb_active_draft_v2`).
- `listSavedDrafts()` / `saveNamedDraft(name, data)` / `loadNamedDraft(id)` / `renameNamedDraft(id, name)` / `deleteNamedDraft(id)` — multi-draft manager (`cvb_named_drafts_v2`, up to 15 drafts).
- `createHistory(initialData)` — returns `{ push, undo, redo, canUndo, canRedo }`.
- `exportJsonDownload(data, filename)` — triggers JSON file download.

### `js/presets.js`
- `SECTION_TEMPLATES` — 17 modular templates (Medical, General, Custom, including `languages`, `training-memberships`, `certifications-courses`, `conferences`).
- `ATS_STANDARD_TITLE_SUGGESTIONS` — ATS-recognized uppercase header list for `<datalist>` autocomplete.
- `createSectionFromTemplate(key)` — instantiates a section object with unique IDs.
- `CV_PRESETS` — `medical-cv`, `software-cv`, `academic-cv`, `blank-cv`.

### `js/cv-render.js`
- `renderCvPaperHtml(data)` — returns ATS-compliant single-column HTML string.
- `getContactItems(profile)` — normalizes contact items with clickable links.
- `hasArabicContent(data)` — detects Arabic Unicode range.
- `analyzeCvAts(data)` — returns `{ score: 0..100, checks: [{ status, text }], hasArabic }`.

### `js/pdf-engine.js`
- `generateAtsPdf(data)` — returns `{ bytes: Uint8Array, filename, pageCount }`. Pure-JS PDF 1.4 writer with:
  - Standard Type1 fonts + WinAnsi encoding
  - Clickable `/URI` link annotations
  - Automatic multi-page pagination & optional page numbers
  - Embedded ISO 32000 `EmbeddedFile` (`ats-cv-data.json`, Base64 UTF-8 JSON) for lossless re-import
- `downloadAtsPdf(data)` — generates and triggers browser download.

### `js/pdf-parser.js`
- `parsePdfBuffer(arrayBuffer)` — returns `{ mode: "exact-json" | "heuristic-text", data, rawText, warnings }`. Supports exact embedded JSON recovery + `/FlateDecode` stream decompression via `DecompressionStream`.
- `parseTextOrJson(raw)` — parses pasted plain CV text or JSON string.
