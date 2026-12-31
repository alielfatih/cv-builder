/**
 * Centralized Data Store for Standalone ATS CV Builder
 * - Loads clean starter data from ./data/data.json
 * - Supports multiple named local drafts in localStorage (save/switch/rename/delete)
 * - Keeps active draft synced across /cv-editor/, /cv/, /cv-parser/, and /mycv/
 */

const STORAGE_KEY = "cvb_active_draft_v2";
const META_KEY = "cvb_active_source_v2";
const DRAFTS_KEY = "cvb_named_drafts_v2";
const ACTIVE_DRAFT_ID_KEY = "cvb_active_draft_id_v2";
const MAX_HISTORY = 35;

export const ACCENT_COLORS = {
  teal: { hex: "#0f766e", rgb: "0.059 0.463 0.431", label: "Teal" },
  navy: { hex: "#1e3a8a", rgb: "0.118 0.227 0.541", label: "Navy" },
  charcoal: { hex: "#1f2937", rgb: "0.122 0.161 0.216", label: "Charcoal" },
  burgundy: { hex: "#7f1d1d", rgb: "0.498 0.114 0.114", label: "Burgundy" }
};

function getDataJsonUrl() {
  try {
    return new URL("../data/data.json", import.meta.url).href;
  } catch {
    return "./data/data.json";
  }
}

export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function normalizeCvData(raw) {
  const data = raw && typeof raw === "object" ? deepClone(raw) : {};
  data.schemaVersion = data.schemaVersion || "1.1.0";
  const m = data.meta || {};
  data.meta = {
    presetId: m.presetId || "custom",
    updatedAt: m.updatedAt || new Date().toISOString().slice(0, 10),
    paperSize: m.paperSize === "letter" ? "letter" : "a4",
    cvFont: m.cvFont === "serif" ? "serif" : "sans",
    accentColor: ACCENT_COLORS[m.accentColor] ? m.accentColor : "teal",
    density: ["compact", "standard", "spacious"].includes(m.density) ? m.density : "standard",
    headerAlign: m.headerAlign === "center" ? "center" : "left",
    direction: ["auto", "ltr", "rtl"].includes(m.direction) ? m.direction : "auto",
    contactSep: ["•", "|", "–"].includes(m.contactSep) ? m.contactSep : "•",
    showPageNumbers: Boolean(m.showPageNumbers),
    ...m
  };
  data.meta.accentColor = ACCENT_COLORS[data.meta.accentColor] ? data.meta.accentColor : "teal";
  data.meta.density = ["compact", "standard", "spacious"].includes(data.meta.density) ? data.meta.density : "standard";
  data.meta.headerAlign = data.meta.headerAlign === "center" ? "center" : "left";
  data.meta.direction = ["auto", "ltr", "rtl"].includes(data.meta.direction) ? data.meta.direction : "auto";
  data.meta.contactSep = ["•", "|", "–"].includes(data.meta.contactSep) ? data.meta.contactSep : "•";
  data.meta.showPageNumbers = Boolean(data.meta.showPageNumbers);

  data.profile = {
    fullName: "",
    shortName: "",
    headline: "",
    tagline: "",
    summary: "",
    cvSummary: "",
    location: "",
    availability: { status: "available", label: "", details: "" },
    contact: {
      email: "",
      phone: "",
      website: "",
      github: "",
      linkedin: "",
      telegram: "",
      telegramUrl: ""
    },
    ...(data.profile || {})
  };
  data.profile.availability = {
    status: "available",
    label: "",
    details: "",
    ...(data.profile.availability || {})
  };
  data.profile.contact = {
    email: "",
    phone: "",
    website: "",
    github: "",
    linkedin: "",
    telegram: "",
    telegramUrl: "",
    ...(data.profile.contact || {})
  };
  if (!Array.isArray(data.sections)) data.sections = [];
  data.sections = data.sections.map((sec, i) => ({
    id: sec.id || `sec-${i}-${Math.random().toString(36).slice(2, 6)}`,
    type: ["entries", "skills", "list", "text"].includes(sec.type) ? sec.type : "entries",
    title: String(sec.title || "SECTION").trim(),
    category: sec.category || "custom",
    visible: sec.visible !== false,
    entries: Array.isArray(sec.entries) ? sec.entries : [],
    items: Array.isArray(sec.items) ? sec.items : [],
    text: typeof sec.text === "string" ? sec.text : ""
  }));
  return data;
}

export async function fetchCanonicalData() {
  const res = await fetch(getDataJsonUrl(), { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load data.json (${res.status})`);
  return normalizeCvData(await res.json());
}

export function loadLocalDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return normalizeCvData(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function getDataSource() {
  try {
    return localStorage.getItem(META_KEY) || "canonical";
  } catch {
    return "canonical";
  }
}

export function createBlankCvData() {
  return normalizeCvData({
    schemaVersion: "1.1.0",
    meta: {
      presetId: "fresh",
      updatedAt: new Date().toISOString().slice(0, 10),
      paperSize: "a4",
      cvFont: "sans",
      accentColor: "teal",
      density: "standard",
      headerAlign: "left",
      direction: "auto",
      contactSep: "•",
      showPageNumbers: false
    },
    profile: {
      fullName: "",
      shortName: "",
      headline: "",
      tagline: "",
      summary: "",
      cvSummary: "",
      location: "",
      availability: { status: "available", label: "", details: "" },
      contact: {
        email: "",
        phone: "",
        website: "",
        github: "",
        linkedin: "",
        telegram: "",
        telegramUrl: ""
      }
    },
    sections: []
  });
}

export function saveLocalDraft(data, source = "local") {
  const normalized = normalizeCvData(data);
  normalized.meta.updatedAt = new Date().toISOString().slice(0, 10);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    localStorage.setItem(META_KEY, source);
    const activeId = getActiveDraftId();
    if (activeId) {
      const drafts = listSavedDrafts();
      const idx = drafts.findIndex((d) => d.id === activeId);
      if (idx !== -1) {
        drafts[idx].data = normalized;
        drafts[idx].updatedAt = new Date().toISOString();
        localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
      }
    }
  } catch (err) {
    console.warn("Unable to save draft to localStorage:", err);
  }
  return normalized;
}

export function clearLocalDraft() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(META_KEY);
    localStorage.removeItem(ACTIVE_DRAFT_ID_KEY);
  } catch {
    // ignore storage errors
  }
}

/* ---------- Named Multi-Draft Manager ---------- */
export function getActiveDraftId() {
  try {
    return localStorage.getItem(ACTIVE_DRAFT_ID_KEY) || "";
  } catch {
    return "";
  }
}

export function setActiveDraftId(id) {
  try {
    if (id) localStorage.setItem(ACTIVE_DRAFT_ID_KEY, id);
    else localStorage.removeItem(ACTIVE_DRAFT_ID_KEY);
  } catch {
    // ignore
  }
}

export function listSavedDrafts() {
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveNamedDraft(name, data) {
  const label = String(name || "Untitled CV").trim() || "Untitled CV";
  const normalized = normalizeCvData(data);
  const drafts = listSavedDrafts();
  const id = `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const record = { id, name: label, updatedAt: new Date().toISOString(), data: normalized };
  drafts.unshift(record);
  try {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    setActiveDraftId(id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    localStorage.setItem(META_KEY, "local");
  } catch (err) {
    console.warn("Failed to save named draft:", err);
    return null;
  }
  return record;
}

function hasContent(data) {
  return Boolean(data && (data.profile?.fullName || data.profile?.cvSummary || data.profile?.summary || data.sections?.length));
}

/**
 * Open `data` as a NEW version, never overwriting existing work.
 * Returns the saved data, or null if storage failed (nothing was replaced).
 */
export function openAsNewDraft(name, data, source = "local") {
  const current = loadLocalDraft();
  const isNamed = listSavedDrafts().some((d) => d.id === getActiveDraftId());
  // Work that was never saved as a version would otherwise be lost
  if (!isNamed && hasContent(current) && !saveNamedDraft("Previous CV", current)) return null;
  const record = saveNamedDraft(name, data);
  if (!record) return null;
  return saveLocalDraft(record.data, source);
}

export function loadNamedDraft(id) {
  const drafts = listSavedDrafts();
  const found = drafts.find((d) => d.id === id);
  if (!found) return null;
  const normalized = normalizeCvData(found.data);
  setActiveDraftId(id);
  saveLocalDraft(normalized, "local");
  return { ...found, data: normalized };
}

export function deleteNamedDraft(id) {
  const drafts = listSavedDrafts().filter((d) => d.id !== id);
  try {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    if (getActiveDraftId() === id) setActiveDraftId("");
  } catch {
    // ignore
  }
  return drafts;
}

export function renameNamedDraft(id, newName) {
  const clean = String(newName || "").trim();
  if (!clean) return listSavedDrafts();
  const drafts = listSavedDrafts().map((d) => (d.id === id ? { ...d, name: clean, updatedAt: new Date().toISOString() } : d));
  try {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
  } catch {
    // ignore
  }
  return drafts;
}

export function exportJsonDownload(data, filename) {
  const safeName = (data?.profile?.fullName || "cv-data")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  const name = filename || `${safeName || "data"}.json`;
  const blob = new Blob([JSON.stringify(normalizeCvData(data), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function createHistory(initialData) {
  const stack = [JSON.stringify(initialData)];
  let index = 0;

  return {
    push(data) {
      const snap = JSON.stringify(data);
      if (snap === stack[index]) return false;
      stack.splice(index + 1);
      stack.push(snap);
      if (stack.length > MAX_HISTORY) stack.shift();
      index = stack.length - 1;
      return true;
    },
    undo() {
      if (index <= 0) return null;
      index -= 1;
      return normalizeCvData(JSON.parse(stack[index]));
    },
    redo() {
      if (index >= stack.length - 1) return null;
      index += 1;
      return normalizeCvData(JSON.parse(stack[index]));
    },
    canUndo() {
      return index > 0;
    },
    canRedo() {
      return index < stack.length - 1;
    }
  };
}

export function formatDateRange(start, end) {
  const s = (start || "").trim();
  const e = (end || "").trim();
  if (s && e) return `${s} – ${e}`;
  return s || e || "";
}

export function getInitials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CV";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
