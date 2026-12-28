# CV Builder — Developer & API Documentation

This reference documents the data schema, routes, and client-side JavaScript modules powering CV Builder. All processing runs in the browser with zero external backend dependencies.

## 1. App Routes & UI Labels

| Route | UI Label | Purpose |
| --- | --- | --- |
| `./` | Home | Landing hub linking to editor, preview, import, and print view |
| `./cv-editor/` | CV Builder | Section editor, saved versions manager, templates, styling & job-match checker |
| `./cv/` | Preview CV | Full CV preview, readiness score, layout controls, print & PDF export |
| `./cv-parser/` | Import CV | PDF / backup JSON / plain-text importer with live preview |
| `./mycv/` | Print View | Chrome-free standalone CV view (supports `?source=draft`) |

## 2. CV Data Schema (`schemaVersion: "1.1.0"`)

See `data/data.json` for a complete example document.

| Field | Type | Notes |
| --- | --- | --- |
| `meta.presetId` | `string` | Active template ID (`medical-cv`, `software-cv`, `academic-cv`, `blank-cv`, `fresh`, `imported`, `custom`) |
| `meta.updatedAt` | `string` | ISO date (`YYYY-MM-DD`) |
| `meta.paperSize` | `"a4" \| "letter"` | Page dimensions for preview & PDF export |
| `meta.cvFont` | `"sans" \| "serif"` | Maps to `Helvetica` or `Times-Roman` in PDF output |
| `meta.accentColor` | `"teal" \| "navy" \| "charcoal" \| "burgundy"` | Muted accent palette (body text remains dark) |
| `meta.density` | `"compact" \| "standard" \| "spacious"` | Controls margins, font size, and line spacing |
| `meta.headerAlign` | `"left" \| "center"` | Single-column header alignment |
| `meta.contactSep` | `"•" \| "\|" \| "–"` | Divider character between contact links |
| `meta.showPageNumbers` | `boolean` | Adds centered `"Name — Page X of Y"` footer in PDF |
| `profile` | `object` | `fullName`, `headline`, `cvSummary`, `summary`, `location`, `availability`, `contact` |
| `sections[]` | `array` | Types: `"entries"`, `"skills"`, `"list"`, `"text"`; supports `visible: boolean` |

## 3. Core JavaScript Modules

### `js/store.js`
- `ACCENT_COLORS` — `{ hex, rgb, label }` map for supported accent palettes.
- `normalizeCvData(raw)` — fills defaults and sanitizes `meta`, `profile`, and `sections`.
- `fetchCanonicalData()` — fetches `./data/data.json` relative to `import.meta.url`.
- `loadLocalDraft()` / `saveLocalDraft(data, source)` / `clearLocalDraft()` — manages active CV in `localStorage` (`cvb_active_draft_v2`).
- `listSavedDrafts()` / `saveNamedDraft(name, data)` / `loadNamedDraft(id)` / `renameNamedDraft(id, name)` / `deleteNamedDraft(id)` — manages up to 15 named saved versions (`cvb_named_drafts_v2`).
- `createHistory(initialData)` — returns `{ push, undo, redo, canUndo, canRedo }`.
- `exportJsonDownload(data, filename)` — downloads a JSON backup file.

### `js/presets.js`
- `SECTION_TEMPLATES` — 17 reusable templates (`Medical`, `General`, and `Custom` groups).
- `ATS_STANDARD_TITLE_SUGGESTIONS` — uppercase heading suggestions for `<datalist>` autocomplete.
- `createSectionFromTemplate(key)` — creates a new section object with unique IDs.
- `CV_PRESETS` — `medical-cv`, `software-cv`, `academic-cv`, and `blank-cv`.

### `js/cv-render.js`
- `renderCvPaperHtml(data)` — renders single-column, hiring-system-friendly HTML.
- `getContactItems(profile)` — normalizes contact entries with safe URLs.
- `hasArabicContent(data)` — detects Arabic Unicode characters.
- `analyzeCvAts(data)` — returns `{ score: 0..100, checks: [{ status, text }], hasArabic }`.

### `js/pdf-engine.js`
- `generateAtsPdf(data)` — pure-JS PDF 1.4 generator returning `{ bytes: Uint8Array, filename, pageCount }`. Uses standard Type1 WinAnsi fonts, clickable `/URI` links, automatic pagination, optional page numbers, and embeds Base64 UTF-8 JSON (`ats-cv-data.json`) for exact re-import.
- `downloadAtsPdf(data)` — generates and triggers browser PDF download.

### `js/pdf-parser.js`
- `parsePdfBuffer(arrayBuffer)` — returns `{ mode: "exact-json" | "heuristic-text", data, rawText, warnings }`. Restores embedded CV Builder metadata exactly when present; otherwise decompresses `/FlateDecode` streams via `DecompressionStream` and extracts text lines.
- `parseTextOrJson(raw)` — parses pasted plain text or backup JSON strings.

### `js/i18n.js`
- `TRANSLATIONS` — full `en` and `ar` UI string dictionaries.
- `getLang()` / `setLang(lang)` / `t(key, vars)` / `applyStaticI18n(lang)` / `onLanguageChange(fn)` / `initLanguage()`.
- Persists preference in `localStorage` (`ae_lang_pref`) and supports `?lang=ar|en`.
