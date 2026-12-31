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
| `meta.direction` | `"auto" \| "ltr" \| "rtl"` | Auto-detects or forces LTR / RTL layout in preview and PDF |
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
- `renderCvPaperHtml(data)` — renders single-column, hiring-system-friendly HTML (`ltr` or `rtl`).
- `detectCvDirection(data)` — resolves `"ltr" | "rtl"` from `meta.direction` or content character counts.
- `getContactItems(profile)` — normalizes contact entries with safe URLs.
- `hasArabicContent(data)` — detects Arabic Unicode characters.
- `analyzeCvAts(data)` — returns `{ score: 0..100, checks: [{ status, text }], hasArabic }` (supports English & Arabic standard headings and city/remote location check).

### `js/arabic-forms.js` & `js/arabic-bidi.js`
- `AR_FORMS`, `AR_LIGS`, `AR_TO_LOGICAL` — contextual shaping & lam-alef ligature tables extracted from `assets/fonts/CVArabic-Regular.ttf`.
- `shapeArabicLogical(text)` / `shapeAndReorderLine(line, dir)` — shapes connected Arabic forms and reorders mixed Arabic/English/URL/number BiDi lines for PDF rendering.

### `js/pdf-engine.js`
- `preloadPdfFonts(isSerif, needArabic)` — caches subsetted TrueType font binaries from `assets/fonts/`.
- `generateAtsPdf(data, injectedFonts)` / `generateAtsPdfAsync(data)` — pure-JS PDF 1.4 generator returning `{ bytes, filename, pageCount, embeddedFonts, direction, arabicCidMode }`.
  - Pure Latin CVs embed subsetted Roboto / STIXGeneral TrueType fonts (`WinAnsiEncoding` + `/ToUnicode`).
  - Arabic / RTL CVs embed subsetted DejaVuSans as `Type0` / `CIDFontType2` (`Identity-H`) with logical Arabic `/ToUnicode` CMap, `/Lang (ar)`, `/ViewerPreferences << /Direction /R2L /DisplayDocTitle true >>`, and mirrored RTL layout.
  - Both modes include accessibility tags (`/MarkInfo`, `/StructTreeRoot`, `/ParentTree`, `/Tabs /S`, `BDC`/`EMC`) and embedded Base64 UTF-8 JSON (`ats-cv-data.json`) for exact re-import.
- `downloadAtsPdf(data)` — async helper that preloads fonts, generates PDF, and triggers browser download.

### `js/pdf-parser.js`
- `parsePdfBuffer(arrayBuffer)` — returns `{ mode: "exact-json" | "heuristic-text", data, rawText, warnings }`. Restores embedded CV Builder metadata exactly when present; otherwise decompresses `/FlateDecode` streams via `DecompressionStream` and extracts text lines.
- `parseTextOrJson(raw)` — parses pasted plain text or backup JSON strings.

### `js/i18n.js`
- `TRANSLATIONS` — full `en` and `ar` UI string dictionaries.
- `getLang()` / `setLang(lang)` / `t(key, vars)` / `applyStaticI18n(lang)` / `onLanguageChange(fn)` / `initLanguage()`.
- Persists preference in `localStorage` (`ae_lang_pref`) and supports `?lang=ar|en`.
