/**
 * Zero-Dependency Arabic Contextual Shaping & BiDi Visual Reordering Module
 * Uses AR_FORMS / AR_LIGS extracted from bundled CVArabic-Regular.ttf.
 */
import { AR_FORMS, AR_LIGS } from "./arabic-forms.js?v=10";

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/;
const LATIN_CHAR_RE = /[A-Za-z]/;
const STRONG_RTL_RE = /[\u0620-\u064A\u066E-\u06D3\u06FA-\u06FF\uFE70-\uFEFC]/;
const DIGIT_RE = /[0-9\u0660-\u0669\u06F0-\u06F9]/;

// Transparent Arabic combining marks (tashkeel / harakat)
function isTransparent(cp) {
  return (
    (cp >= 0x064b && cp <= 0x065f) ||
    cp === 0x0670 ||
    (cp >= 0x06d6 && cp <= 0x06ed)
  );
}

function isTatweel(cp) {
  return cp === 0x0640;
}

function canJoinPrev(cp) {
  // Right-joining or dual-joining letters can connect to the preceding letter
  if (isTatweel(cp)) return true;
  const f = AR_FORMS[cp];
  return Boolean(f && (f[1] || f[3]));
}

function canJoinNext(cp) {
  // Only dual-joining letters can connect to the following letter
  if (isTatweel(cp)) return true;
  const f = AR_FORMS[cp];
  return Boolean(f && (f[2] || f[3]));
}

const MIRROR_MAP = {
  "(": ")",
  ")": "(",
  "[": "]",
  "]": "[",
  "{": "}",
  "}": "{",
  "<": ">",
  ">": "<",
  "\u00ab": "\u00bb",
  "\u00bb": "\u00ab"
};

export function hasArabicChars(str) {
  return ARABIC_CHAR_RE.test(String(str || ""));
}

export function detectDirection(str, fallback = "ltr") {
  const s = String(str || "");
  const arCount = (s.match(/[\u0600-\u06FF]/g) || []).length;
  const enCount = (s.match(/[A-Za-z]/g) || []).length;
  if (arCount === 0 && enCount === 0) return fallback;
  return arCount > enCount ? "rtl" : "ltr";
}

/**
 * Shape Arabic characters in logical order into Presentation Form codepoints
 * supported by bundled CVArabic-{Regular,Bold}.ttf, including lam-alef ligatures.
 */
export function shapeArabicLogical(input) {
  const chars = Array.from(String(input ?? ""));
  const cps = chars.map((ch) => ch.codePointAt(0));
  const out = [];

  function prevNonTransparent(idx) {
    for (let i = idx - 1; i >= 0; i--) {
      if (!isTransparent(cps[i])) return cps[i];
    }
    return 0;
  }

  function nextNonTransparent(idx) {
    for (let i = idx + 1; i < cps.length; i++) {
      if (!isTransparent(cps[i])) return cps[i];
    }
    return 0;
  }

  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i];
    // Strip invisible BiDi control marks after using them as join hints
    if (cp === 0x200c || cp === 0x200d || cp === 0x200e || cp === 0x200f) continue;

    const form = AR_FORMS[cp];
    if (!form) {
      out.push(cp);
      continue;
    }

    const prev = prevNonTransparent(i);
    const next = nextNonTransparent(i);
    const joinPrev = canJoinNext(prev) && canJoinPrev(cp);
    const joinNext = canJoinNext(cp) && canJoinPrev(next);

    let shaped = form[0] || cp;
    if (joinPrev && joinNext && form[3]) shaped = form[3];
    else if (joinPrev && form[1]) shaped = form[1];
    else if (joinNext && form[2]) shaped = form[2];

    // Check lam + alef ligature with previous shaped glyph
    if (out.length > 0) {
      // Skip any transparent marks sitting between lam and alef
      let prevOutIdx = out.length - 1;
      while (prevOutIdx >= 0 && isTransparent(out[prevOutIdx])) prevOutIdx--;
      if (prevOutIdx >= 0) {
        const ligKey = `${out[prevOutIdx]},${shaped}`;
        const ligCp = AR_LIGS[ligKey];
        if (ligCp) {
          out[prevOutIdx] = ligCp;
          continue;
        }
      }
    }

    out.push(shaped);
  }

  return String.fromCodePoint(...out);
}

function classifyChar(ch) {
  if (STRONG_RTL_RE.test(ch)) return "R";
  if (LATIN_CHAR_RE.test(ch)) return "L";
  if (DIGIT_RE.test(ch)) return "EN";
  if (ch === " " || ch === "\t") return "WS";
  if (ch === "+" || ch === "-" || ch === "–" || ch === "—" || ch === "/" || ch === "\\" || ch === "." || ch === "," || ch === ":" || ch === "@" || ch === "_" || ch === "#" || ch === "%" || ch === "&") {
    return "ES"; // common number/url/email connector
  }
  return "ON"; // other neutral (brackets, quotes, punctuation)
}

/**
 * Resolve BiDi embedding levels (0=LTR, 1=RTL, 2=LTR-inside-RTL) for a single visual line
 * using a lightweight UAX #9 subset tailored for mixed Arabic + English/URL/number CV text.
 */
function computeVisualOrder(str, baseDir = "rtl") {
  const chars = Array.from(str);
  if (!chars.length) return "";
  const baseLevel = baseDir === "rtl" ? 1 : 0;

  const types = chars.map(classifyChar);
  const levels = new Array(chars.length).fill(baseLevel);

  // Merge strong LTR tokens like URLs, emails, phone numbers, dates, and "C++" / "HTML5"
  for (let i = 0; i < chars.length; i++) {
    if (types[i] === "EN") {
      // Numbers inside RTL or LTR stay LTR (level 2 if base is RTL, else 0)
      types[i] = "EN";
    }
  }

  // Promote connectors between EN/L tokens (e.g., email@, https://, +20, 5,000, 100%, C++)
  for (let i = 0; i < chars.length; i++) {
    if (types[i] !== "ES" && types[i] !== "WS") continue;
    let prevT = "START";
    for (let p = i - 1; p >= 0; p--) {
      if (types[p] !== "ES" && types[p] !== "WS") {
        prevT = types[p];
        break;
      }
    }
    let nextT = "END";
    for (let n = i + 1; n < chars.length; n++) {
      if (types[n] !== "ES" && types[n] !== "WS") {
        nextT = types[n];
        break;
      }
    }
    // Keep "+" right before a phone number attached to the EN run (e.g., +20 100 1234)
    if (chars[i] === "+" && i + 1 < chars.length && types[i + 1] === "EN") {
      types[i] = "EN";
    } else if (types[i] === "ES") {
      const prevDirect = i > 0 ? types[i - 1] : "START";
      const nextDirect = i + 1 < chars.length ? types[i + 1] : "END";
      if ((prevDirect === "L" || prevDirect === "EN") && (nextDirect === "L" || nextDirect === "EN")) {
        types[i] = prevDirect === "L" || nextDirect === "L" ? "L" : "EN";
      } else if ((prevDirect === "L" || prevDirect === "EN") && (chars[i] === "+" || chars[i] === "#" || chars[i] === "%")) {
        types[i] = prevDirect;
      } else if (prevT === "L" && nextT === "L" && chars[i] === " ") {
        // Keep multi-word English phrases together in order (e.g. "Internal Medicine")
        types[i] = "L";
      } else if (prevT === "EN" && nextT === "EN" && (chars[i] === " " || chars[i] === "–" || chars[i] === "-" || chars[i] === "/")) {
        // Keep phone numbers (+20 100 123 4567) and numeric ranges (2020 - 2024) together
        // Only if the connector isn't flanked by Arabic letters
        if (chars[i] === " " && (prevDirect === "EN" || nextDirect === "EN")) {
          // Check if it looks like a phone segment
          types[i] = "EN";
        }
      }
    }
    // Keep spaces inside a multi-word English phrase (e.g., "Software Developer") LTR
    if (types[i] === "WS" && prevT === "L" && nextT === "L") {
      types[i] = "L";
    }
    // Keep commas/slashes/dashes between Latin phrases LTR (e.g. "Python, Django, SQL")
    if (types[i] === "ES" && prevT === "L" && nextT === "L" && (chars[i] === "," || chars[i] === "/" || chars[i] === "-" || chars[i] === "–" || chars[i] === "&" || chars[i] === ":")) {
      types[i] = "L";
    }
    // Keep spaces inside phone numbers like "+1 555 010 2030" LTR
    if (types[i] === "WS" && i > 0 && types[i - 1] === "EN" && i + 1 < chars.length && types[i + 1] === "EN") {
      // Only attach if preceded by phone-like context or short numeric token
      let startTok = i - 1;
      while (startTok > 0 && types[startTok - 1] === "EN") startTok--;
      const tokStr = chars.slice(startTok, i).join("");
      if (tokStr.startsWith("+") || tokStr.length <= 4) {
        types[i] = "EN";
      }
    }
  }

  // Handle parentheses tightly wrapping pure LTR text (e.g. "(Fluent)" or "(REST API)")
  if (baseDir === "rtl") {
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] === "(") {
        let j = i + 1;
        let hasL = false;
        let hasR = false;
        while (j < chars.length && chars[j] !== ")") {
          if (types[j] === "L" || types[j] === "EN") hasL = true;
          if (types[j] === "R") hasR = true;
          j++;
        }
        if (j < chars.length && chars[j] === ")" && hasL && !hasR) {
          types[i] = "L";
          types[j] = "L";
          for (let k = i + 1; k < j; k++) {
            if (types[k] === "WS" || types[k] === "ES" || types[k] === "ON") types[k] = "L";
          }
          i = j;
        }
      }
    }
  }

  // Assign resolved embedding levels
  for (let i = 0; i < chars.length; i++) {
    const t = types[i];
    if (t === "R") levels[i] = 1;
    else if (t === "L" || t === "EN") levels[i] = baseDir === "rtl" ? 2 : 0;
    else levels[i] = baseLevel;
  }

  // Mirror brackets that remain at an RTL level
  for (let i = 0; i < chars.length; i++) {
    if (levels[i] % 2 === 1 && MIRROR_MAP[chars[i]]) {
      chars[i] = MIRROR_MAP[chars[i]];
    }
  }

  // UAX #9 L2: Reverse contiguous runs from highest level down to lowest odd level
  let maxLevel = 0;
  for (let i = 0; i < levels.length; i++) if (levels[i] > maxLevel) maxLevel = levels[i];

  const order = chars.map((ch, idx) => ({ ch, level: levels[idx] }));
  for (let lvl = maxLevel; lvl >= 1; lvl--) {
    let i = 0;
    while (i < order.length) {
      if (order[i].level >= lvl) {
        let j = i;
        while (j < order.length && order[j].level >= lvl) j++;
        // Reverse slice [i, j)
        const slice = order.slice(i, j).reverse();
        for (let k = 0; k < slice.length; k++) order[i + k] = slice[k];
        i = j;
      } else {
        i++;
      }
    }
  }

  return order.map((o) => o.ch).join("");
}

/**
 * Convert a single logical line of text into shaped visual glyph order ready
 * for PDF LTR drawing commands.
 */
export function shapeAndReorderLine(logicalLine, baseDir = "rtl") {
  const raw = String(logicalLine ?? "");
  if (!raw) return "";
  const shaped = hasArabicChars(raw) ? shapeArabicLogical(raw) : raw;
  if (baseDir !== "rtl" && !hasArabicChars(shaped)) return shaped;
  return computeVisualOrder(shaped, baseDir);
}
