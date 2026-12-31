# CV Builder — How-To Guide

CV Builder helps you create a clear, job-ready CV in minutes. Everything runs privately inside your browser — no account or uploads to any server.

## Pages at a Glance

| Page | What it's for |
| --- | --- |
| **Home** (`./`) | Overview and quick links to all tools |
| **CV Builder** (`./cv-editor/`) | Write, organize, and style your CV with templates and live preview |
| **Preview CV** (`./cv/`) | See the finished page, check your CV Readiness Score, print, or download PDF |
| **Import CV** (`./cv-parser/`) | Upload an existing PDF, open a backup file, or paste your CV text |
| **Print View** (`./mycv/`) | Clean, full-page view of your CV with no menus or buttons |

## Step-by-Step: Creating Your First CV

1. Open **CV Builder**.
2. Click **Use Template** to start with a ready-made layout (*Medical / Clinical CV*, *Software & Tech CV*, *Academic / Research CV*, or *Simple Blank CV*), or just start typing your details.
3. Fill in your **name, headline, contact links, and summary**. Your work saves automatically in your browser.
4. Add or remove **CV Sections** as needed. Drag sections by the dots icon (or click **↑ / ↓**) to reorder them. Click **Hide** to keep a section saved without showing it on the CV.
5. Under **Design & Layout**, adjust page size (`A4` or `US Letter`), font style, spacing, header alignment, accent color, contact divider, and page numbers.
6. *(Optional)* Paste a job description into **Match with a Job Posting** to see which important words are already in your CV and which ones you might add.
7. Click **Preview & Download**, review your **CV Readiness Score**, and click **Download PDF**.

## Saving Multiple Versions

Use **Saved Versions** at the top of **CV Builder**:
- Click **+ Save Copy** to save the current CV under a name (e.g., *Hospital Role*, *Teaching CV*).
- Switch between saved versions anytime from the dropdown.
- Click **Save Backup** to download a backup file you can keep on your computer or open later on another device.

## Updating an Existing CV

Go to **Import CV** and choose one of three options:
- **Drop a PDF created with CV Builder**: your CV reopens with every detail intact.
- **Drop another text-based PDF or paste text** from Word, Google Docs, or LinkedIn: the app organizes your text into sections automatically so you can review and finish editing.
- **Try with Example CV**: test how importing works using a built-in example.

> **Arabic & RTL CVs:** Start with the **Arabic / RTL CV** template (or set **Text Direction** to **Right-to-Left (Arabic)** under **Design & Layout**). Clicking **Download PDF** embeds connected Arabic fonts directly with full right-to-left layout, selectable text, and exact backup metadata so you can re-import and edit anytime.

## Hosting Your Own Copy (Optional)

If you want to publish CV Builder online (for example, on GitHub Pages):
1. Copy this folder into a repository.
2. Add an empty `.nojekyll` file at the root of the repository.
3. Turn on GitHub Pages from `main / (root)`.
4. Edit `data/data.json` if you want to change the default example CV.
