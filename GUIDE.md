# ATS CV Builder — Standalone How-To Guide

`cv-builder/` is a **self-contained, zero-backend** web app for creating, viewing, parsing, and exporting strictly ATS-compatible CVs.

## Routes
| Route | Description |
| --- | --- |
| `./` | Hub overview linking to Builder, Viewer, Parser, and Pure CV |
| `./cv-editor/` | Flexible CV editor with named drafts, ATS-safe styling, presets, collapsible sections & JD keyword matcher |
| `./cv/` | Full ATS CV Viewer with readiness score, styling controls, print & PDF 1.4 export |
| `./cv-parser/` | Client-side PDF round-trip re-import & plain-text CV parser |
| `./mycv/` | Pure standalone CV page (append `?source=draft` for your local draft) |

## Quick Workflow
1. Serve locally: `python -m http.server 8000` inside `cv-builder/` (or the parent repo).
2. Open `/cv-editor/`, load a **Preset** (`Medical`, `Software / HealthTech`, `Academic`, or `Blank`), or type straight in.
3. Use **Saved Drafts → + Save As New** to maintain separate tailored versions (e.g., *Medical CV* vs *Django Dev CV*).
4. Adjust **ATS-Safe Styling** (paper size, font, spacing density, left/center header, muted accent color, contact separator, optional page numbers). Every option preserves single-column linear ATS order.
5. Paste a job description into **Tailor to Job Description** to spot missing keywords before exporting.
6. Click **Download ATS PDF** to generate a selectable, linear PDF 1.4 file with embedded JSON metadata so you can re-upload it anytime in `/cv-parser/` with zero data loss.

> **Arabic CVs:** Direct PDF 1.4 export uses standard Type1 WinAnsi fonts (ideal for English/Latin ATS). When Arabic text is detected, the app reminds you to use **Print → Save as PDF** to preserve full Arabic glyph shaping.

## Deploying as Its Own Project
1. Copy the entire `cv-builder/` folder to a new repository.
2. Add an empty `.nojekyll` file at the root of the new repo.
3. Enable GitHub Pages from `main / (root)`.
4. Replace `data/data.json` with your desired default sample CV.
