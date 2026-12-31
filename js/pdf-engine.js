/**
 * Zero-Dependency Pure-JS ATS-Compliant & Accessible PDF 1.4 Generator
 * - Latin CVs: embeds subsetted Roboto / STIXGeneral TrueType fonts (WinAnsiEncoding)
 * - Arabic / RTL CVs: embeds subsetted DejaVuSans TrueType fonts as Type0 CIDFontType2
 *   (Identity-H) with contextual shaping, lam-alef ligatures, BiDi visual reordering,
 *   full RTL layout mirroring, and logical Unicode /ToUnicode CMap
 * - Single-column linear reading order with PDF accessibility tags
 *   (/MarkInfo << /Marked true >>, /StructTreeRoot, /ParentTree, /Tabs /S, BDC/EMC)
 * - Declares document language (/Lang) and DisplayDocTitle / Direction (/ViewerPreferences)
 * - Readable 10pt+ body text matching the web preview @font-face CSS 1:1
 * - Clickable URI link annotations & optional Artifact page numbering footer
 * - Lossless embedded JSON attachment ("ats-cv-data.json") for full round-trip re-import
 */

import { formatDateRange, ACCENT_COLORS } from "./store.js?v=10";
import { getContactItems, detectCvDirection, hasArabicContent } from "./cv-render.js?v=10";
import { FONT_METRICS } from "./font-metrics.js?v=10";
import { FONT_METRICS_AR } from "./font-metrics-ar.js?v=10";
import { AR_TO_LOGICAL } from "./arabic-forms.js?v=10";
import { hasArabicChars, shapeAndReorderLine } from "./arabic-bidi.js?v=10";

export const EMBED_FILE_NAME = "ats-cv-data.json";
export const ATS_MARKER_KEY = "ATSStudioSchema";

// Windows-1252 / WinAnsiEncoding mapping for bytes 0x80..0x9F
const WINANSI_EXTRAS = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026,
  0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160,
  0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019,
  0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
  0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153,
  0x9e: 0x017e, 0x9f: 0x0178
};

const UNICODE_TO_WINANSI = {};
for (const [byteStr, uni] of Object.entries(WINANSI_EXTRAS)) {
  UNICODE_TO_WINANSI[uni] = Number(byteStr);
}
UNICODE_TO_WINANSI[0x00a0] = 0x20;
UNICODE_TO_WINANSI[0x00b7] = 0x95;

const VALID_WINANSI_BYTES = new Set([
  ...Array.from({ length: 95 }, (_, i) => i + 32),
  ...Object.keys(WINANSI_EXTRAS).map(Number),
  ...Array.from({ length: 96 }, (_, i) => i + 160)
]);

const fontBufferCache = new Map();

function getFontUrl(filename) {
  try {
    return new URL(`../assets/fonts/${filename}`, import.meta.url).href;
  } catch {
    return `./assets/fonts/${filename}`;
  }
}

/**
 * Preload bundled TrueType fonts for embedding in PDF exports.
 */
export async function preloadPdfFonts(isSerif = false, needArabic = false) {
  const files = needArabic
    ? ["CVArabic-Regular.ttf", "CVArabic-Bold.ttf"]
    : isSerif
      ? ["CVSerif-Regular.ttf", "CVSerif-Bold.ttf"]
      : ["CVSans-Regular.ttf", "CVSans-Bold.ttf"];

  await Promise.all(
    files.map(async (file) => {
      if (fontBufferCache.has(file)) return;
      try {
        const res = await fetch(getFontUrl(file), { cache: "force-cache" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        fontBufferCache.set(file, new Uint8Array(buf));
      } catch (err) {
        console.warn(`Could not load embedded font ${file}:`, err);
      }
    })
  );
}

function sanitizeToWinAnsiString(input, { trim = true, collapseSpaces = true } = {}) {
  const s = String(input ?? "").replace(/\r\n/g, " ").replace(/[\r\n\t]+/g, " ");
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (UNICODE_TO_WINANSI[code] !== undefined) {
      out += String.fromCharCode(UNICODE_TO_WINANSI[code]);
    } else if (VALID_WINANSI_BYTES.has(code)) {
      out += s[i];
    } else if (code === 0x2192 || code === 0x2794) {
      out += "->";
    } else {
      out += " ";
    }
  }
  if (collapseSpaces) out = out.replace(/ {2,}/g, " ");
  return trim ? out.trim() : out;
}

function sanitizeUnicodeLine(input, { trim = true, collapseSpaces = true } = {}) {
  let s = String(input ?? "").replace(/\r\n/g, " ").replace(/[\r\n\t]+/g, " ");
  s = s.replace(/\u00a0/g, " ").replace(/\u00b7/g, "•").replace(/[\u2192\u2794]/g, "->");
  if (collapseSpaces) s = s.replace(/ {2,}/g, " ");
  return trim ? s.trim() : s;
}

function pdfEscapeLiteral(winAnsiStr) {
  let out = "";
  for (let i = 0; i < winAnsiStr.length; i++) {
    const ch = winAnsiStr.charCodeAt(i);
    if (ch === 0x28 || ch === 0x29 || ch === 0x5c) {
      out += "\\" + winAnsiStr[i];
    } else if (ch >= 128) {
      out += "\\" + ch.toString(8).padStart(3, "0");
    } else {
      out += winAnsiStr[i];
    }
  }
  return out;
}

function encodeCidHexAndMeasure(visualStr, fontKeyFile, fontSize, charSpace = 0) {
  const m = FONT_METRICS_AR[fontKeyFile];
  const cpToGid = m.cpToGid;
  const gidWidths = m.gidWidths;
  const spaceGid = cpToGid["32"] ?? 0;
  let hex = "";
  let totalW = 0;
  let count = 0;
  for (const ch of visualStr) {
    const cp = ch.codePointAt(0);
    const gid = cpToGid[String(cp)] ?? spaceGid;
    hex += gid.toString(16).padStart(4, "0").toUpperCase();
    totalW += gidWidths[gid] ?? 500;
    count++;
  }
  const extra = charSpace && count > 0 ? charSpace * count : 0;
  return { hex, width: (totalW / 1000) * fontSize + extra };
}

function measureLatinText(text, fontSize, isBold = false, isSerif = false, charSpace = 0) {
  const file = isSerif
    ? isBold ? "CVSerif-Bold.ttf" : "CVSerif-Regular.ttf"
    : isBold ? "CVSans-Bold.ttf" : "CVSans-Regular.ttf";
  const widths = FONT_METRICS[file]?.widths;
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const idx = code - 32;
    const w = widths && idx >= 0 && idx < widths.length ? widths[idx] : 500;
    width += w;
  }
  const extra = charSpace && text.length > 0 ? charSpace * text.length : 0;
  return (width / 1000) * fontSize + extra;
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function bytesToLatin1(bytes) {
  let out = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return out;
}

function stringToLatin1Bytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function fmt(n) {
  return Number(n.toFixed(2));
}

function toUtf16Hex(str) {
  let hex = "";
  for (let i = 0; i < str.length; i++) {
    hex += str.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  }
  return hex;
}

function buildWinAnsiToUnicodeCmap() {
  const entries = [];
  for (let b = 32; b <= 255; b++) {
    if (!VALID_WINANSI_BYTES.has(b)) continue;
    const uni = WINANSI_EXTRAS[b] ?? b;
    entries.push(`<${b.toString(16).padStart(2, "0").toUpperCase()}> <${uni.toString(16).padStart(4, "0").toUpperCase()}>`);
  }
  const blocks = [];
  for (let i = 0; i < entries.length; i += 100) {
    const slice = entries.slice(i, i + 100);
    blocks.push(`${slice.length} beginbfchar\n${slice.join("\n")}\nendbfchar`);
  }
  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<20> <FF>
endcodespacerange
${blocks.join("\n")}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}

function buildCidToUnicodeCmap(fileKey) {
  const gidToCp = FONT_METRICS_AR[fileKey].gidToCp;
  const entries = [];
  for (const [gidStr, cp] of Object.entries(gidToCp)) {
    const gid = Number(gidStr);
    // Map Arabic Presentation Forms & lam-alef ligatures back to clean logical Unicode
    const logical = AR_TO_LOGICAL[String(cp)] || String.fromCodePoint(cp);
    entries.push(`<${gid.toString(16).padStart(4, "0").toUpperCase()}> <${toUtf16Hex(logical)}>`);
  }
  const blocks = [];
  for (let i = 0; i < entries.length; i += 100) {
    const slice = entries.slice(i, i + 100);
    blocks.push(`${slice.length} beginbfchar\n${slice.join("\n")}\nendbfchar`);
  }
  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${blocks.join("\n")}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}

function buildCompactCidWidths(gidWidths) {
  // Emit PDF /W array compactly: [cid [w1 w2 ...]]
  const parts = [];
  let i = 0;
  while (i < gidWidths.length) {
    const run = [];
    const start = i;
    while (i < gidWidths.length) {
      run.push(gidWidths[i]);
      i++;
      if (run.length >= 64) break;
    }
    parts.push(`${start} [${run.join(" ")}]`);
  }
  return `[${parts.join(" ")}]`;
}

/**
 * Core PDF builder.
 * - Uses embedded TrueType fonts (WinAnsi for pure Latin; Type0 CIDFontType2 Identity-H
 *   for Arabic/RTL CVs) whenever fonts are preloaded or injected.
 */
export function generateAtsPdf(data, injectedFonts = null) {
  const paper = data?.meta?.paperSize === "letter" ? { w: 612, h: 792 } : { w: 595.28, h: 841.89 };
  const isSerif = data?.meta?.cvFont === "serif";
  const density = data?.meta?.density || "standard";
  const isCompact = density === "compact";
  const isSpacious = density === "spacious";
  const isCentered = data?.meta?.headerAlign === "center";
  const showPageNumbers = Boolean(data?.meta?.showPageNumbers);
  const contactSepChar =
    data?.meta?.contactSep === "|" ? "|" : data?.meta?.contactSep === "–" ? "–" : "•";

  const cvDir = detectCvDirection(data);
  const isRtl = cvDir === "rtl";
  const needsArabicMode = hasArabicContent(data) || isRtl;

  const regularFile = needsArabicMode
    ? "CVArabic-Regular.ttf"
    : isSerif ? "CVSerif-Regular.ttf" : "CVSans-Regular.ttf";
  const boldFile = needsArabicMode
    ? "CVArabic-Bold.ttf"
    : isSerif ? "CVSerif-Bold.ttf" : "CVSans-Bold.ttf";
  const regularBytes = injectedFonts?.[regularFile] || fontBufferCache.get(regularFile) || null;
  const boldBytes = injectedFonts?.[boldFile] || fontBufferCache.get(boldFile) || null;
  const hasEmbeddedFonts = Boolean(regularBytes && boldBytes);
  const useCidMode = needsArabicMode && hasEmbeddedFonts;

  function sanitizeLine(str, opts) {
    return useCidMode ? sanitizeUnicodeLine(str, opts) : sanitizeToWinAnsiString(str, opts);
  }

  function measure(logicalStr, fontSize, isBold = false, charSpace = 0, dir = cvDir) {
    if (useCidMode) {
      const file = isBold ? boldFile : regularFile;
      const visual = shapeAndReorderLine(logicalStr, dir);
      return encodeCidHexAndMeasure(visual, file, fontSize, charSpace).width;
    }
    const clean = sanitizeToWinAnsiString(logicalStr, { trim: false, collapseSpaces: false });
    return measureLatinText(clean, fontSize, isBold, isSerif, charSpace);
  }

  function wrapText(text, maxWidth, fontSize, isBold = false, dir = cvDir) {
    const clean = sanitizeLine(text);
    if (!clean) return [];
    const words = clean.split(" ");
    const lines = [];
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, fontSize, isBold, 0, dir) <= maxWidth) {
        line = candidate;
      } else {
        if (line) lines.push(line);
        if (measure(word, fontSize, isBold, 0, dir) > maxWidth) {
          let chunk = "";
          for (const ch of Array.from(word)) {
            if (measure(chunk + ch, fontSize, isBold, 0, dir) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          line = chunk;
        } else {
          line = word;
        }
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  // Readable 10pt+ body text matching CSS preview (px = pt / 0.75) 1:1
  const marginX = isCompact ? 28 : isSpacious ? 42 : 36;
  const marginTop = isCompact ? 24 : isSpacious ? 40 : 33;
  const marginBottom = showPageNumbers ? 46 : isCompact ? 26 : isSpacious ? 40 : 33;
  const contentW = paper.w - marginX * 2;
  const rightEdge = paper.w - marginX;

  const sizes = {
    name: isCompact ? 19.5 : 21.0,
    headline: isCompact ? 10.5 : 11.0,
    contact: isCompact ? 9.0 : 9.4,
    secTitle: isCompact ? 9.4 : 9.8,
    body: isCompact ? 10.0 : isSpacious ? 10.5 : 10.2,
    entryTitle: isCompact ? 10.2 : isSpacious ? 10.8 : 10.5,
    entryDate: isCompact ? 9.0 : 9.4,
    entrySub: isCompact ? 9.6 : isSpacious ? 10.2 : 10.0,
    bullet: isCompact ? 10.0 : isSpacious ? 10.5 : 10.2,
    skill: isCompact ? 10.0 : isSpacious ? 10.5 : 10.2,
    tags: isCompact ? 8.8 : 9.0
  };

  const spacing = {
    baseLh: isCompact ? 1.40 : isSpacious ? 1.56 : 1.48,
    secTop: isCompact ? 9 : isSpacious ? 15 : 12,
    secTitleToRule: 5.0,
    secRuleToContent: 16.5,
    entryGap: isCompact ? 6 : isSpacious ? 11 : 8.5,
    skillGap: 4.0,
    bulletLeading: sizes.bullet * (isCompact ? 1.38 : isSpacious ? 1.54 : 1.47),
    bodyLeading: sizes.body * (isCompact ? 1.40 : isSpacious ? 1.56 : 1.50),
    skillLeading: sizes.skill * (isCompact ? 1.38 : isSpacious ? 1.54 : 1.48),
    titleLeading: sizes.entryTitle * (isCompact ? 1.38 : isSpacious ? 1.54 : 1.47),
    subLeading: sizes.entrySub * (isCompact ? 1.38 : isSpacious ? 1.54 : 1.47),
    tagsLeading: sizes.tags * (isCompact ? 1.38 : isSpacious ? 1.52 : 1.46)
  };

  const accentObj = ACCENT_COLORS[data?.meta?.accentColor] || ACCENT_COLORS.teal;
  const teal = accentObj.rgb;
  const ink = "0.059 0.090 0.165";
  const body = "0.122 0.161 0.216";
  const contact = "0.200 0.255 0.333";
  const muted = "0.278 0.333 0.412";
  const rule = "0.796 0.835 0.882";

  // Pages & Accessibility Structure Tree tracking
  const pages = [];
  let curOps = [];
  let curAnnots = [];
  let curMcids = [];
  let y = paper.h - marginTop;
  const docChildren = [];

  function createStructNode(role, parentList = docChildren) {
    const node = { role, children: [], mcrs: [] };
    if (parentList) parentList.push(node);
    return node;
  }

  function startPage() {
    if (curOps.length || pages.length === 0) {
      if (pages.length > 0 || curOps.length > 0) {
        pages.push({ ops: curOps, annots: curAnnots, mcids: curMcids });
      }
      curOps = [];
      curAnnots = [];
      curMcids = [];
      y = paper.h - marginTop;
    }
  }

  function ensureSpace(needed) {
    if (y - needed < marginBottom) startPage();
  }

  function beginMarked(node) {
    const pageIdx = pages.length;
    const mcid = curMcids.length;
    curMcids.push(node);
    node.mcrs.push({ pageIdx, mcid });
    curOps.push(`/${node.role} << /MCID ${mcid} >> BDC`);
  }

  function endMarked() {
    curOps.push("EMC");
  }

  function beginArtifact() {
    curOps.push("/Artifact << /Type /Layout >> BDC");
  }

  function drawText(text, x, baselineY, fontKey, size, colorRgb, charSpace = 0, dir = cvDir) {
    const isBold = fontKey === "F2";
    if (useCidMode) {
      const file = isBold ? boldFile : regularFile;
      const visual = shapeAndReorderLine(text, dir);
      // Never apply Tc letter-spacing to Arabic connected text!
      const effectiveCs = hasArabicChars(text) ? 0 : charSpace;
      const { hex } = encodeCidHexAndMeasure(visual, file, size, effectiveCs);
      if (effectiveCs) {
        curOps.push(`BT /${fontKey} ${fmt(size)} Tf ${fmt(effectiveCs)} Tc ${colorRgb} rg 1 0 0 1 ${fmt(x)} ${fmt(baselineY)} Tm <${hex}> Tj 0 Tc ET`);
      } else {
        curOps.push(`BT /${fontKey} ${fmt(size)} Tf ${colorRgb} rg 1 0 0 1 ${fmt(x)} ${fmt(baselineY)} Tm <${hex}> Tj ET`);
      }
      return;
    }
    const escaped = pdfEscapeLiteral(sanitizeToWinAnsiString(text, { trim: false, collapseSpaces: false }));
    if (charSpace) {
      curOps.push(`BT /${fontKey} ${fmt(size)} Tf ${fmt(charSpace)} Tc ${colorRgb} rg 1 0 0 1 ${fmt(x)} ${fmt(baselineY)} Tm (${escaped}) Tj 0 Tc ET`);
    } else {
      curOps.push(`BT /${fontKey} ${fmt(size)} Tf ${colorRgb} rg 1 0 0 1 ${fmt(x)} ${fmt(baselineY)} Tm (${escaped}) Tj ET`);
    }
  }

  function drawAlignedText(text, baselineY, fontKey, size, colorRgb, align = isRtl ? "right" : "left", charSpace = 0, dir = cvDir) {
    const isBold = fontKey === "F2";
    const effectiveCs = hasArabicChars(text) ? 0 : charSpace;
    const w = measure(text, size, isBold, effectiveCs, dir);
    let x = marginX;
    if (align === "center") x = Math.max(marginX, (paper.w - w) / 2);
    else if (align === "right") x = Math.max(marginX, rightEdge - w);
    drawText(text, x, baselineY, fontKey, size, colorRgb, effectiveCs, dir);
    return { x, width: w };
  }

  function drawLine(x1, y1, x2, y2, width, colorRgb) {
    beginArtifact();
    curOps.push(`q ${colorRgb} RG ${fmt(width)} w ${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S Q`);
    endMarked();
  }

  function addLinkAnnot(x1, y1, x2, y2, url) {
    if (!url || (!url.startsWith("http://") && !url.startsWith("https://") && !url.startsWith("mailto:"))) return;
    curAnnots.push({ rect: [fmt(x1), fmt(y1), fmt(x2), fmt(y2)], url });
  }

  function sectionDirFor(title) {
    if (hasArabicChars(title)) return "rtl";
    return cvDir;
  }

  function drawSectionHeader(title, secDir = cvDir) {
    ensureSpace(spacing.secTop + 32);
    y -= spacing.secTop;
    const secIsRtl = secDir === "rtl";
    const raw = sanitizeLine(title);
    const label = secIsRtl || hasArabicChars(raw) ? raw : raw.toUpperCase();
    const cs = secIsRtl || hasArabicChars(raw) ? 0 : sizes.secTitle * 0.08;
    const h2 = createStructNode("H2");
    beginMarked(h2);
    drawAlignedText(label, y, "F2", sizes.secTitle, ink, secIsRtl ? "right" : "left", cs, secDir);
    endMarked();
    y -= spacing.secTitleToRule;
    drawLine(marginX, y, rightEdge, y, 0.75, rule);
    y -= spacing.secRuleToContent;
  }

  // ---- Header ----
  const profile = data?.profile || {};
  const fullName = sanitizeLine(profile.fullName || (isRtl ? "الاسم الكامل" : "Your Name"));
  const headerAlign = isCentered ? "center" : isRtl ? "right" : "left";
  y -= sizes.name * 0.85;
  const h1 = createStructNode("H1");
  beginMarked(h1);
  drawAlignedText(fullName, y, "F2", sizes.name, ink, headerAlign, 0, cvDir);
  endMarked();
  y -= 19.5;

  if (profile.headline) {
    const hlLeading = sizes.headline * spacing.baseLh;
    const hlLines = wrapText(profile.headline, contentW, sizes.headline, true, cvDir);
    const hlNode = createStructNode("P");
    beginMarked(hlNode);
    hlLines.forEach((line) => {
      drawAlignedText(line, y, "F2", sizes.headline, teal, headerAlign, 0, cvDir);
      y -= hlLeading;
    });
    endMarked();
    y -= 4.5;
  }

  // Contact line(s) — keep emails/URLs/phones intact LTR even in RTL CVs
  const contactItems = getContactItems(profile);
  if (contactItems.length) {
    const sepPad = 9.5;
    const sepCharW = measure(contactSepChar, sizes.contact, false, 0, "ltr");
    const sepSlotW = sepPad + sepCharW + sepPad;
    const contactLineStep = sizes.contact * spacing.baseLh + 4.5;

    const contactLines = [];
    let curLine = [];
    let curLineW = 0;
    for (const item of contactItems) {
      const lbl = sanitizeLine(item.label);
      const itemDir = hasArabicChars(lbl) ? "rtl" : "ltr";
      const itemW = measure(lbl, sizes.contact, false, 0, itemDir);
      const addW = curLine.length ? sepSlotW + itemW : itemW;
      if (curLine.length && curLineW + addW > contentW) {
        contactLines.push({ items: curLine, width: curLineW });
        curLine = [{ item, lbl, w: itemW, dir: itemDir }];
        curLineW = itemW;
      } else {
        curLine.push({ item, lbl, w: itemW, dir: itemDir });
        curLineW += addW;
      }
    }
    if (curLine.length) contactLines.push({ items: curLine, width: curLineW });

    const contactNode = createStructNode("P");
    beginMarked(contactNode);
    contactLines.forEach((cl, lineIdx) => {
      if (isRtl) {
        // Place items right-to-left along the line
        let cxRight = isCentered ? (paper.w + cl.width) / 2 : rightEdge;
        cl.items.forEach((entry, idx) => {
          if (idx > 0) {
            const sepX = cxRight - sepPad - sepCharW;
            drawText(contactSepChar, sepX, y, "F1", sizes.contact, contact, 0, "ltr");
            cxRight -= sepSlotW;
          }
          const ix = cxRight - entry.w;
          drawText(entry.lbl, ix, y, "F1", sizes.contact, entry.item.href ? teal : contact, 0, entry.dir);
          if (entry.item.href) {
            addLinkAnnot(ix, y - 2, ix + entry.w, y + sizes.contact, entry.item.href);
          }
          cxRight = ix;
        });
      } else {
        let cx = isCentered ? Math.max(marginX, (paper.w - cl.width) / 2) : marginX;
        cl.items.forEach((entry, idx) => {
          if (idx > 0) {
            drawText(contactSepChar, cx + sepPad, y, "F1", sizes.contact, contact, 0, "ltr");
            cx += sepSlotW;
          }
          drawText(entry.lbl, cx, y, "F1", sizes.contact, entry.item.href ? teal : contact, 0, entry.dir);
          if (entry.item.href) {
            addLinkAnnot(cx, y - 2, cx + entry.w, y + sizes.contact, entry.item.href);
          }
          cx += entry.w;
        });
      }
      y -= lineIdx < contactLines.length - 1 ? contactLineStep : 13.5;
    });
    endMarked();
  } else {
    y -= 9;
  }

  drawLine(marginX, y, rightEdge, y, 1.5, teal);
  y -= 9.5;

  // ---- Summary ----
  const summaryText = (profile.cvSummary || profile.summary || "").trim();
  if (summaryText) {
    const sumDir = hasArabicChars(summaryText) ? "rtl" : cvDir;
    const sumHeading = isRtl ? "نبذة مهنية" : "SUMMARY";
    drawSectionHeader(sumHeading, sumDir);
    const lines = wrapText(summaryText, contentW, sizes.body, false, sumDir);
    let pNode = createStructNode("P");
    let openPage = pages.length;
    beginMarked(pNode);
    for (const line of lines) {
      if (y - spacing.bodyLeading < marginBottom) {
        endMarked();
        startPage();
        pNode = createStructNode("P");
        openPage = pages.length;
        beginMarked(pNode);
      }
      drawAlignedText(line, y, "F1", sizes.body, body, sumDir === "rtl" ? "right" : "left", 0, sumDir);
      y -= spacing.bodyLeading;
    }
    if (openPage === pages.length) endMarked();
  }

  // ---- Dynamic Sections ----
  const visibleSections = (data?.sections || []).filter((s) => s.visible !== false);
  for (const sec of visibleSections) {
    const secDir = sectionDirFor(sec.title || "");
    const secIsRtl = secDir === "rtl";
    const secAlign = secIsRtl ? "right" : "left";

    if (sec.type === "text") {
      const txt = String(sec.text || "").trim();
      if (!txt) continue;
      drawSectionHeader(sec.title || (secIsRtl ? "قسم" : "SECTION"), secDir);
      const lines = wrapText(txt, contentW, sizes.body, false, secDir);
      let pNode = createStructNode("P");
      beginMarked(pNode);
      for (const line of lines) {
        if (y - spacing.bodyLeading < marginBottom) {
          endMarked();
          startPage();
          pNode = createStructNode("P");
          beginMarked(pNode);
        }
        drawAlignedText(line, y, "F1", sizes.body, body, secAlign, 0, secDir);
        y -= spacing.bodyLeading;
      }
      endMarked();
      continue;
    }

    if (sec.type === "list") {
      const items = (sec.items || []).map((x) => String(x).trim()).filter(Boolean);
      if (!items.length) continue;
      drawSectionHeader(sec.title || (secIsRtl ? "قسم" : "SECTION"), secDir);
      const listNode = createStructNode("L");
      for (const item of items) {
        const lines = wrapText(item, contentW - 14, sizes.bullet, false, secDir);
        ensureSpace(Math.min(lines.length, 2) * spacing.bulletLeading + 2);
        const liNode = createStructNode("LI", listNode.children);
        let lBody = createStructNode("LBody", liNode.children);
        beginMarked(lBody);
        lines.forEach((line, idx) => {
          if (y - spacing.bulletLeading < marginBottom) {
            endMarked();
            startPage();
            lBody = createStructNode("LBody", liNode.children);
            beginMarked(lBody);
          }
          if (secIsRtl) {
            if (idx === 0) {
              const bw = measure("•", sizes.bullet, false, 0, "ltr");
              drawText("•", rightEdge - 4 - bw, y, "F1", sizes.bullet, body, 0, "ltr");
            }
            const lw = measure(line, sizes.bullet, false, 0, secDir);
            drawText(line, Math.max(marginX, rightEdge - 13.5 - lw), y, "F1", sizes.bullet, body, 0, secDir);
          } else {
            if (idx === 0) drawText("•", marginX + 4, y, "F1", sizes.bullet, body, 0, "ltr");
            drawText(line, marginX + 13.5, y, "F1", sizes.bullet, body, 0, secDir);
          }
          y -= spacing.bulletLeading;
        });
        endMarked();
        y -= 2.25;
      }
      continue;
    }

    if (sec.type === "skills") {
      const rows = (sec.entries || []).filter(
        (e) => (e.title && e.title.trim()) || (Array.isArray(e.items) && e.items.filter(Boolean).length)
      );
      if (!rows.length) continue;
      drawSectionHeader(sec.title || (secIsRtl ? "المهارات" : "SKILLS"), secDir);
      const sepComma = secIsRtl ? "، " : ", ";
      const spaceGap = measure(" ", sizes.skill, false, 0, secDir) + 1.5;
      for (const row of rows) {
        const label = row.title ? `${sanitizeLine(row.title)}:` : "";
        const labelW = label ? measure(label, sizes.skill, true, 0, secDir) : 0;
        const firstOffset = label ? labelW + spaceGap : 0;
        const cleanItems = (row.items || []).filter(Boolean);
        // If all skill items are Latin (e.g. Python, Django, SQL), join with ASCII comma
        const allLatin = cleanItems.every((it) => !hasArabicChars(it));
        const itemsText = cleanItems.join(allLatin ? ", " : sepComma);
        const itemDir = allLatin && secIsRtl ? "ltr" : secDir;
        const lines = wrapText(itemsText, Math.max(120, contentW - firstOffset), sizes.skill, false, itemDir);
        ensureSpace(Math.max(1, lines.length) * spacing.skillLeading + 2);
        const skNode = createStructNode("P");
        beginMarked(skNode);
        if (secIsRtl) {
          if (label) {
            drawText(label, rightEdge - labelW, y, "F2", sizes.skill, ink, 0, secDir);
          }
          lines.forEach((line, idx) => {
            const lw = measure(line, sizes.skill, false, 0, itemDir);
            const lx = idx === 0
              ? Math.max(marginX, rightEdge - firstOffset - lw)
              : Math.max(marginX, rightEdge - 10 - lw);
            drawText(line, lx, y, "F1", sizes.skill, body, 0, itemDir);
            y -= spacing.skillLeading;
          });
        } else {
          if (label) drawText(label, marginX, y, "F2", sizes.skill, ink, 0, secDir);
          lines.forEach((line, idx) => {
            drawText(line, idx === 0 ? marginX + firstOffset : marginX + 10, y, "F1", sizes.skill, body, 0, itemDir);
            y -= spacing.skillLeading;
          });
        }
        if (!lines.length) y -= spacing.skillLeading;
        endMarked();
        y -= spacing.skillGap;
      }
      continue;
    }

    // Default: entries
    const entries = (sec.entries || []).filter((e) => e.title || e.organization || (e.bullets || []).length);
    if (!entries.length) continue;
    drawSectionHeader(sec.title || (secIsRtl ? "قسم" : "SECTION"), secDir);

    entries.forEach((e, entryIdx) => {
      const dateStr = sanitizeLine(formatDateRange(e.startDate, e.endDate));
      const dateDir = hasArabicChars(dateStr) ? "rtl" : "ltr";
      const dateW = dateStr ? measure(dateStr, sizes.entryDate, true, 0, dateDir) : 0;
      const titleMaxW = dateStr ? contentW - dateW - 14 : contentW;
      const titleLines = wrapText(e.title || (secIsRtl ? "بدون عنوان" : "Untitled"), titleMaxW, sizes.entryTitle, true, secDir);

      ensureSpace(titleLines.length * spacing.titleLeading + 22);

      const h3 = createStructNode("H3");
      beginMarked(h3);
      titleLines.forEach((line, idx) => {
        if (secIsRtl) {
          const tw = measure(line, sizes.entryTitle, true, 0, secDir);
          const tx = Math.max(marginX, rightEdge - tw);
          drawText(line, tx, y, "F2", sizes.entryTitle, ink, 0, secDir);
          if (idx === 0 && e.url) {
            addLinkAnnot(tx, y - 2, tx + tw, y + sizes.entryTitle, e.url);
          }
          if (idx === 0 && dateStr) {
            drawText(dateStr, marginX, y, "F2", sizes.entryDate, muted, 0, dateDir);
          }
        } else {
          drawText(line, marginX, y, "F2", sizes.entryTitle, ink, 0, secDir);
          if (idx === 0 && e.url) {
            const tw = measure(line, sizes.entryTitle, true, 0, secDir);
            addLinkAnnot(marginX, y - 2, marginX + tw, y + sizes.entryTitle, e.url);
          }
          if (idx === 0 && dateStr) {
            drawText(dateStr, rightEdge - dateW, y, "F2", sizes.entryDate, muted, 0, dateDir);
          }
        }
        y -= spacing.titleLeading;
      });
      endMarked();

      const orgLoc = [e.organization, e.location].filter((x) => x && String(x).trim()).join(" — ");
      const subLine = [e.subtitle, orgLoc].filter((x) => x && String(x).trim()).join(" | ");
      if (subLine) {
        y -= 0.75;
        const subLines = wrapText(subLine, contentW, sizes.entrySub, false, secDir);
        let subNode = createStructNode("P");
        beginMarked(subNode);
        for (const sl of subLines) {
          if (y - spacing.subLeading < marginBottom) {
            endMarked();
            startPage();
            subNode = createStructNode("P");
            beginMarked(subNode);
          }
          drawAlignedText(sl, y, "F1", sizes.entrySub, contact, secAlign, 0, secDir);
          y -= spacing.subLeading;
        }
        endMarked();
      }

      const bullets = (e.bullets || []).map((b) => String(b).trim()).filter(Boolean);
      if (bullets.length) {
        y -= 3.75;
        const listNode = createStructNode("L");
        bullets.forEach((b, bIdx) => {
          const bLines = wrapText(b, contentW - 13.5, sizes.bullet, false, secDir);
          ensureSpace(Math.min(bLines.length, 2) * spacing.bulletLeading + 2);
          const liNode = createStructNode("LI", listNode.children);
          let lBody = createStructNode("LBody", liNode.children);
          beginMarked(lBody);
          bLines.forEach((line, idx) => {
            if (y - spacing.bulletLeading < marginBottom) {
              endMarked();
              startPage();
              lBody = createStructNode("LBody", liNode.children);
              beginMarked(lBody);
            }
            if (secIsRtl) {
              if (idx === 0) {
                const bw = measure("•", sizes.bullet, false, 0, "ltr");
                drawText("•", rightEdge - 4 - bw, y, "F1", sizes.bullet, body, 0, "ltr");
              }
              const lw = measure(line, sizes.bullet, false, 0, secDir);
              drawText(line, Math.max(marginX, rightEdge - 13.5 - lw), y, "F1", sizes.bullet, body, 0, secDir);
            } else {
              if (idx === 0) drawText("•", marginX + 4, y, "F1", sizes.bullet, body, 0, "ltr");
              drawText(line, marginX + 13.5, y, "F1", sizes.bullet, body, 0, secDir);
            }
            y -= spacing.bulletLeading;
          });
          endMarked();
          if (bIdx < bullets.length - 1) y -= 2.25;
        });
      }

      const tags = Array.isArray(e.tags) ? e.tags.filter(Boolean) : [];
      if (tags.length) {
        y -= 2.25;
        ensureSpace(spacing.tagsLeading);
        const focusNode = createStructNode("P");
        beginMarked(focusNode);
        const focusLabel = secIsRtl ? "التركيز:" : "Focus:";
        const focusW = measure(focusLabel, sizes.tags, true, 0, secDir);
        const focusGap = measure(" ", sizes.tags, false, 0, secDir) + 1.0;
        const allLatinTags = tags.every((tg) => !hasArabicChars(tg));
        const tagDir = allLatinTags && secIsRtl ? "ltr" : secDir;
        const tagText = tags.join(allLatinTags || !secIsRtl ? ", " : "، ");
        const tagLines = wrapText(tagText, Math.max(100, contentW - focusW - focusGap), sizes.tags, false, tagDir);
        if (secIsRtl) {
          drawText(focusLabel, rightEdge - focusW, y, "F2", sizes.tags, muted, 0, secDir);
          tagLines.forEach((tl, tIdx) => {
            const tw = measure(tl, sizes.tags, false, 0, tagDir);
            const tx = tIdx === 0
              ? Math.max(marginX, rightEdge - focusW - focusGap - tw)
              : Math.max(marginX, rightEdge - tw);
            drawText(tl, tx, y, "F1", sizes.tags, muted, 0, tagDir);
            y -= spacing.tagsLeading;
          });
        } else {
          drawText(focusLabel, marginX, y, "F2", sizes.tags, muted, 0, secDir);
          tagLines.forEach((tl, tIdx) => {
            drawText(tl, tIdx === 0 ? marginX + focusW + focusGap : marginX, y, "F1", sizes.tags, muted, 0, tagDir);
            y -= spacing.tagsLeading;
          });
        }
        if (!tagLines.length) y -= spacing.tagsLeading;
        endMarked();
      }

      if (entryIdx < entries.length - 1) y -= spacing.entryGap;
    });
  }

  // Finalize last page
  pages.push({ ops: curOps, annots: curAnnots, mcids: curMcids });

  // Optional Artifact page numbering footer
  if (showPageNumbers && pages.length >= 1) {
    const totalPages = pages.length;
    pages.forEach((p, idx) => {
      const label = sanitizeLine(
        isRtl
          ? `${profile.fullName || "السيرة الذاتية"} — صفحة ${idx + 1} من ${totalPages}`
          : `${profile.fullName || "CV"} — Page ${idx + 1} of ${totalPages}`
      );
      const lw = measure(label, 8.0, false, 0, cvDir);
      const fx = (paper.w - lw) / 2;
      p.ops.push("/Artifact << /Type /Pagination /Subtype /Footer >> BDC");
      if (useCidMode) {
        const visual = shapeAndReorderLine(label, cvDir);
        const { hex } = encodeCidHexAndMeasure(visual, regularFile, 8.0, 0);
        p.ops.push(`BT /F1 8 Tf ${muted} rg 1 0 0 1 ${fmt(fx)} ${fmt(22)} Tm <${hex}> Tj ET`);
      } else {
        p.ops.push(`BT /F1 8 Tf ${muted} rg 1 0 0 1 ${fmt(fx)} ${fmt(22)} Tm (${pdfEscapeLiteral(label)}) Tj ET`);
      }
      p.ops.push("EMC");
    });
  }

  // ---- Assemble PDF Objects ----
  const objects = [];
  const addObj = (bodyStr) => {
    objects.push(bodyStr);
    return objects.length;
  };

  for (let i = 0; i < 7; i++) objects.push("");

  if (useCidMode) {
    const buildCidFontObj = (fileKey, bytes, prefix) => {
      const m = FONT_METRICS_AR[fileKey];
      const baseFont = `${prefix}+${m.psName}`;
      const rawBin = bytesToLatin1(bytes);
      const fontStreamObj = addObj(
        `<< /Length ${rawBin.length} /Length1 ${rawBin.length} >>\nstream\n${rawBin}\nendstream`
      );
      const descObj = addObj(
        `<< /Type /FontDescriptor /FontName /${baseFont} /Flags ${m.flags} /FontBBox [${m.bbox.join(" ")}] /ItalicAngle ${m.italicAngle} /Ascent ${m.ascent} /Descent ${m.descent} /CapHeight ${m.capHeight} /StemV ${m.stemV} /FontFile2 ${fontStreamObj} 0 R >>`
      );
      const cidToUniStr = buildCidToUnicodeCmap(fileKey);
      const toUnicodeObj = addObj(
        `<< /Length ${cidToUniStr.length} >>\nstream\n${cidToUniStr}\nendstream`
      );
      const wArr = buildCompactCidWidths(m.gidWidths);
      const cidFontObj = addObj(
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${baseFont} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descObj} 0 R /CIDToGIDMap /Identity /DW 500 /W ${wArr} >>`
      );
      return `<< /Type /Font /Subtype /Type0 /BaseFont /${baseFont} /Encoding /Identity-H /DescendantFonts [${cidFontObj} 0 R] /ToUnicode ${toUnicodeObj} 0 R >>`;
    };

    objects[2] = buildCidFontObj(regularFile, regularBytes, "CVAARA");
    objects[3] = buildCidFontObj(boldFile, boldBytes, "CVAARB");
  } else if (hasEmbeddedFonts) {
    const toUnicodeStr = buildWinAnsiToUnicodeCmap();
    const toUnicodeObj = addObj(`<< /Length ${toUnicodeStr.length} >>\nstream\n${toUnicodeStr}\nendstream`);

    const buildTrueTypeObj = (fileKey, bytes, prefix) => {
      const m = FONT_METRICS[fileKey];
      const baseFont = `${prefix}+${m.psName}`;
      const rawBin = bytesToLatin1(bytes);
      const fontStreamObj = addObj(
        `<< /Length ${rawBin.length} /Length1 ${rawBin.length} >>\nstream\n${rawBin}\nendstream`
      );
      const descObj = addObj(
        `<< /Type /FontDescriptor /FontName /${baseFont} /Flags ${m.flags} /FontBBox [${m.bbox.join(" ")}] /ItalicAngle ${m.italicAngle} /Ascent ${m.ascent} /Descent ${m.descent} /CapHeight ${m.capHeight} /StemV ${m.stemV} /FontFile2 ${fontStreamObj} 0 R >>`
      );
      return `<< /Type /Font /Subtype /TrueType /BaseFont /${baseFont} /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [${m.widths.join(" ")}] /FontDescriptor ${descObj} 0 R /ToUnicode ${toUnicodeObj} 0 R >>`;
    };

    objects[2] = buildTrueTypeObj(regularFile, regularBytes, "CVBAAA");
    objects[3] = buildTrueTypeObj(boldFile, boldBytes, "CVBAAB");
  } else {
    const fallbackRegular = isSerif ? "Times-Roman" : "Helvetica";
    const fallbackBold = isSerif ? "Times-Bold" : "Helvetica-Bold";
    objects[2] = `<< /Type /Font /Subtype /Type1 /BaseFont /${fallbackRegular} /Encoding /WinAnsiEncoding >>`;
    objects[3] = `<< /Type /Font /Subtype /Type1 /BaseFont /${fallbackBold} /Encoding /WinAnsiEncoding >>`;
  }

  // Pages + content streams + link annotations
  const pageObjNums = [];
  pages.forEach((page, pageIdx) => {
    const streamStr = page.ops.join("\n");
    const contentNum = addObj(`<< /Length ${streamStr.length} >>\nstream\n${streamStr}\nendstream`);

    const annotNums = [];
    for (const a of page.annots) {
      const safeUri = a.url.replace(/[()\\]/g, "\\$&");
      const annotNum = addObj(
        `<< /Type /Annot /Subtype /Link /Rect [${a.rect.join(" ")}] /Border [0 0 0] /A << /S /URI /URI (${safeUri}) >> >>`
      );
      annotNums.push(`${annotNum} 0 R`);
    }

    const annotsEntry = annotNums.length ? ` /Annots [${annotNums.join(" ")}]` : "";
    const pageNum = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(paper.w)} ${fmt(paper.h)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R${annotsEntry} /StructParents ${pageIdx} /Tabs /S >>`
    );
    pageObjNums.push(pageNum);
  });

  // Accessibility Structure Tree
  const structTreeRootNum = addObj("");
  const docElemNum = addObj("");

  const serializeStructNode = (node, parentNum) => {
    const objNum = addObj("");
    node.objNum = objNum;
    const kids = [];
    for (const child of node.children) {
      const childNum = serializeStructNode(child, objNum);
      kids.push(`${childNum} 0 R`);
    }
    let pgEntry = "";
    if (node.mcrs.length === 1) {
      pgEntry = ` /Pg ${pageObjNums[node.mcrs[0].pageIdx]} 0 R`;
      kids.push(String(node.mcrs[0].mcid));
    } else if (node.mcrs.length > 1) {
      for (const mcr of node.mcrs) {
        kids.push(`<< /Type /MCR /Pg ${pageObjNums[mcr.pageIdx]} 0 R /MCID ${mcr.mcid} >>`);
      }
    }
    const kEntry = kids.length === 1 ? kids[0] : `[${kids.join(" ")}]`;
    objects[objNum - 1] = `<< /Type /StructElem /S /${node.role} /P ${parentNum} 0 R${pgEntry} /K ${kEntry} >>`;
    return objNum;
  };

  const docKidRefs = docChildren.map((child) => `${serializeStructNode(child, docElemNum)} 0 R`);
  objects[docElemNum - 1] = `<< /Type /StructElem /S /Document /P ${structTreeRootNum} 0 R /K [${docKidRefs.join(" ")}] >>`;

  const parentTreeNums = pages
    .map((page, pIdx) => {
      const refs = page.mcids.map((n) => `${n.objNum} 0 R`).join(" ");
      return `${pIdx} [${refs}]`;
    })
    .join(" ");
  const parentTreeNum = addObj(`<< /Nums [${parentTreeNums}] >>`);
  objects[structTreeRootNum - 1] = `<< /Type /StructTreeRoot /K ${docElemNum} 0 R /ParentTree ${parentTreeNum} 0 R /ParentTreeNextKey ${pages.length} >>`;

  // Embedded JSON backup for exact re-import
  const rawJson = JSON.stringify({
    studio: "alielfatih-ats-cv-studio",
    schemaVersion: data?.schemaVersion || "1.1.0",
    exportedAt: new Date().toISOString(),
    data: publicData(data)
  });
  const encodedPayload = `BASE64:${utf8ToBase64(rawJson)}`;
  objects[5] = `<< /Type /EmbeddedFile /Subtype /application#2Foctet-stream /Length ${encodedPayload.length} >>\nstream\n${encodedPayload}\nendstream`;
  objects[6] = `<< /Type /Filespec /F (${EMBED_FILE_NAME}) /UF (${EMBED_FILE_NAME}) /EF << /F 6 0 R >> /Desc (Structured CV backup for exact re-import) >>`;

  const docLang = isRtl ? "ar" : "en-US";
  const dirPref = isRtl ? " /Direction /R2L" : "";
  objects[0] = `<< /Type /Catalog /Pages 2 0 R /Lang (${docLang}) /MarkInfo << /Marked true >> /StructTreeRoot ${structTreeRootNum} 0 R /ViewerPreferences << /DisplayDocTitle true${dirPref} >> /Names << /EmbeddedFiles << /Names [(${EMBED_FILE_NAME}) 7 0 R] >> >> >>`;
  objects[1] = `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageObjNums.length} >>`;

  // PDF Info metadata (use UTF-16BE hex string if title contains non-Latin Arabic text)
  const formatInfoStr = (str) => {
    const clean = sanitizeUnicodeLine(str);
    if (/[^\x20-\x7E]/.test(clean)) return `<FEFF${toUtf16Hex(clean)}>`;
    return `(${pdfEscapeLiteral(clean)})`;
  };
  const infoTitle = formatInfoStr(isRtl ? `${profile.fullName || "السيرة الذاتية"} - سيرة ذاتية` : `${profile.fullName || "CV"} - Resume`);
  const infoAuthor = formatInfoStr(profile.fullName || "CV Builder");
  const infoSubject = formatInfoStr(profile.headline || (isRtl ? "السيرة الذاتية" : "Curriculum Vitae"));
  objects[4] = `<< /Title ${infoTitle} /Author ${infoAuthor} /Subject ${infoSubject} /Creator (CV Builder) /Producer (CV Builder PDF Writer) /${ATS_MARKER_KEY} (1.2.0) >>`;

  // Serialize PDF with byte-exact xref offsets
  let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const slugBase = (profile.fullName || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  const safeSlug = slugBase || (isRtl ? "arabic-cv" : "cv");

  return {
    bytes: stringToLatin1Bytes(pdf),
    filename: `${safeSlug}-cv.pdf`,
    pageCount: pageObjNums.length,
    embeddedFonts: hasEmbeddedFonts,
    direction: cvDir,
    arabicCidMode: useCidMode
  };
}

export async function generateAtsPdfAsync(data) {
  const isRtl = detectCvDirection(data) === "rtl";
  const needArabic = hasArabicContent(data) || isRtl;
  await preloadPdfFonts(data?.meta?.cvFont === "serif", needArabic);
  return generateAtsPdf(data);
}

/** Only what the PDF shows goes into the attachment recipients can extract. */
function publicData(data) {
  const profile = { ...(data?.profile || {}) };
  profile.summary = profile.cvSummary || profile.summary || "";
  return { ...data, profile, sections: (data?.sections || []).filter((s) => s.visible !== false) };
}

export async function downloadAtsPdf(data) {
  const result = await generateAtsPdfAsync(data);
  const blob = new Blob([result.bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = result.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return result;
}
