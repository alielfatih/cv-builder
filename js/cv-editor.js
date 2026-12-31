/**
 * Dynamic ATS CV Builder & Editor Controller (cv-builder/cv-editor/)
 * - Multi-draft manager (save/switch/rename/delete named CVs locally)
 * - ATS-safe styling controls (font, paper, density, alignment, muted accent, separator, page numbers)
 * - Collapsible section cards, drag-and-drop reorder, standard ATS header suggestions
 * - Built-in live Job Description keyword matcher
 * - Undo/redo history, presets, live preview, lossless JSON & ATS PDF 1.4 export
 */
import {
  fetchCanonicalData,
  loadLocalDraft,
  createBlankCvData,
  saveLocalDraft,
  clearLocalDraft,
  exportJsonDownload,
  createHistory,
  deepClone,
  listSavedDrafts,
  getActiveDraftId,
  saveNamedDraft,
  openAsNewDraft,
  loadNamedDraft,
  deleteNamedDraft,
  renameNamedDraft
} from "./store.js?v=10";
import { CV_PRESETS, SECTION_TEMPLATES, ATS_STANDARD_TITLE_SUGGESTIONS, createSectionFromTemplate, uid } from "./presets.js?v=10";
import { renderCvPaperHtml, analyzeCvAts } from "./cv-render.js?v=10";
import { downloadAtsPdf } from "./pdf-engine.js?v=10";
import { initThemeAndNav, escapeHtml, showToast } from "./theme.js?v=10";
import { t, onLanguageChange } from "./i18n.js?v=10";

let state = null;
let history = null;
let saveTimer = null;
let dragSectionIdx = null;
let isFreshBlank = false;
const collapsedSet = new Set();

function commit({ rerenderSections = false, pushHist = true } = {}) {
  isFreshBlank = false;
  if (pushHist && history) history.push(state);
  updateUndoRedoButtons();
  renderPreview();
  if (rerenderSections) renderSections();
  runJdMatch();

  const statusEl = document.getElementById("editor-status");
  if (statusEl) statusEl.textContent = t("editor.saving");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    state = saveLocalDraft(state, "local");
    renderDraftBar();
    if (statusEl) {
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      statusEl.textContent = t("editor.savedAt", { time });
    }
  }, 180);
}

// Save pending edits to the current version, then open `data` as a new one
function replaceWithNewDraft(name, data) {
  clearTimeout(saveTimer);
  if (!isFreshBlank) saveLocalDraft(state, "local");
  const saved = openAsNewDraft(name, data);
  if (!saved) {
    showToast("Nothing changed: browser storage is full or blocked", "error");
    return false;
  }
  state = saved;
  syncProfileInputs();
  commit({ rerenderSections: true });
  renderDraftBar();
  return true;
}

function updateUndoRedoButtons() {
  const u = document.getElementById("undo-btn");
  const r = document.getElementById("redo-btn");
  if (u) u.disabled = !history?.canUndo();
  if (r) r.disabled = !history?.canRedo();
}

function renderDraftBar() {
  const sel = document.getElementById("draft-select");
  const ren = document.getElementById("draft-rename-btn");
  const del = document.getElementById("draft-delete-btn");
  if (!sel) return;
  const drafts = listSavedDrafts();
  const activeId = getActiveDraftId();

  const opts = [`<option value="">${escapeHtml(t("editor.activeDraftOption"))}</option>`];
  drafts.forEach((d) => {
    opts.push(`<option value="${escapeHtml(d.id)}" ${d.id === activeId ? "selected" : ""}>${escapeHtml(d.name)}</option>`);
  });
  sel.innerHTML = opts.join("");
  if (ren) ren.disabled = !activeId;
  if (del) del.disabled = !activeId;
}

function syncProfileInputs() {
  const p = state.profile || {};
  const c = p.contact || {};
  const m = state.meta || {};
  document.querySelectorAll("[data-profile]").forEach((el) => {
    el.value = p[el.getAttribute("data-profile")] || "";
  });
  document.querySelectorAll("[data-contact]").forEach((el) => {
    el.value = c[el.getAttribute("data-contact")] || "";
  });
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  };
  setVal("f-availability", p.availability?.label || "");
  setVal("f-paperSize", m.paperSize || "a4");
  setVal("f-cvFont", m.cvFont || "sans");
  setVal("f-density", m.density || "standard");
  setVal("f-direction", m.direction || "auto");
  setVal("f-headerAlign", m.headerAlign || "left");
  setVal("f-contactSep", m.contactSep || "•");
  const pg = document.getElementById("f-showPageNumbers");
  if (pg) pg.checked = Boolean(m.showPageNumbers);

  document.querySelectorAll("[data-accent-btn]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.getAttribute("data-accent-btn") === (m.accentColor || "teal"));
  });
}

function renderPreview() {
  const wrap = document.getElementById("editor-preview-wrap");
  if (wrap) wrap.innerHTML = renderCvPaperHtml(state);
  const analysis = analyzeCvAts(state);
  const scoreEl = document.getElementById("editor-ats-score");
  if (scoreEl) scoreEl.textContent = `${analysis.score}/100`;
  const arNote = document.getElementById("editor-arabic-note");
  if (arNote) {
    arNote.hidden = !analysis.hasArabic;
    arNote.textContent = t("cv.arabicPdfNote");
  }
  const countEl = document.getElementById("section-count-label");
  if (countEl) {
    const vis = state.sections.filter((s) => s.visible !== false).length;
    countEl.textContent = t("editor.sectionCount", { vis, total: state.sections.length });
  }
}

function populateSectionSelect() {
  const sel = document.getElementById("add-section-select");
  if (!sel) return;
  const prevVal = sel.value;
  const groups = {};
  SECTION_TEMPLATES.forEach((tpl) => {
    if (!groups[tpl.group]) groups[tpl.group] = [];
    groups[tpl.group].push(tpl);
  });
  sel.innerHTML = Object.entries(groups)
    .map(
      ([grp, list]) =>
        `<optgroup label="${escapeHtml(t(`tpl.group.${grp}`))}">${list
          .map((tpl) => `<option value="${escapeHtml(tpl.key)}">${escapeHtml(t(`tpl.${tpl.key}`))}</option>`)
          .join("")}</optgroup>`
    )
    .join("");
  if (prevVal) sel.value = prevVal;
}

function renderStdHeaderDatalist() {
  let dl = document.getElementById("ats-std-headers-list");
  if (!dl) {
    dl = document.createElement("datalist");
    dl.id = "ats-std-headers-list";
    document.body.appendChild(dl);
  }
  dl.innerHTML = ATS_STANDARD_TITLE_SUGGESTIONS.map((h) => `<option value="${escapeHtml(h)}"></option>`).join("");
}

function renderEntryCard(sec, secIdx, entry, entIdx) {
  if (sec.type === "skills") {
    return `<div class="entry-item">
      <div class="entry-item-head">
        <span class="entry-item-label">${escapeHtml(t("editor.skillRow", { n: entIdx + 1 }))}</span>
        <div style="display:flex;gap:0.25rem;">
          <button type="button" class="btn btn-sm btn-ghost" data-act="ent-up" data-s="${secIdx}" data-e="${entIdx}" ${entIdx === 0 ? "disabled" : ""} title="${escapeHtml(t("editor.moveUp"))}">↑</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="ent-down" data-s="${secIdx}" data-e="${entIdx}" ${entIdx === sec.entries.length - 1 ? "disabled" : ""} title="${escapeHtml(t("editor.moveDown"))}">↓</button>
          <button type="button" class="btn btn-sm btn-danger" data-act="ent-del" data-s="${secIdx}" data-e="${entIdx}">${escapeHtml(t("editor.delete"))}</button>
        </div>
      </div>
      <div class="form-grid-2">
        <div class="field">
          <label>${escapeHtml(t("editor.category"))}</label>
          <input class="input" type="text" dir="auto" value="${escapeHtml(entry.title || "")}" data-bind="sk-title" data-s="${secIdx}" data-e="${entIdx}" placeholder="${escapeHtml(t("editor.catPlaceholder"))}" />
        </div>
        <div class="field">
          <label>${escapeHtml(t("editor.itemsComma"))}</label>
          <input class="input" type="text" dir="auto" value="${escapeHtml((entry.items || []).join(", "))}" data-bind="sk-items" data-s="${secIdx}" data-e="${entIdx}" placeholder="Python, Django" />
        </div>
      </div>
    </div>`;
  }

  return `<div class="entry-item">
    <div class="entry-item-head">
      <span class="entry-item-label">${escapeHtml(t("editor.entryLabel", { n: entIdx + 1 }))}</span>
      <div style="display:flex;gap:0.25rem;">
        <button type="button" class="btn btn-sm btn-ghost" data-act="ent-up" data-s="${secIdx}" data-e="${entIdx}" ${entIdx === 0 ? "disabled" : ""} title="${escapeHtml(t("editor.moveUp"))}">↑</button>
        <button type="button" class="btn btn-sm btn-ghost" data-act="ent-down" data-s="${secIdx}" data-e="${entIdx}" ${entIdx === sec.entries.length - 1 ? "disabled" : ""} title="${escapeHtml(t("editor.moveDown"))}">↓</button>
        <button type="button" class="btn btn-sm btn-secondary" data-act="ent-dup" data-s="${secIdx}" data-e="${entIdx}">${escapeHtml(t("editor.duplicate"))}</button>
        <button type="button" class="btn btn-sm btn-danger" data-act="ent-del" data-s="${secIdx}" data-e="${entIdx}">${escapeHtml(t("editor.delete"))}</button>
      </div>
    </div>
    <div class="form-grid-2">
      <div class="field">
        <label>${escapeHtml(t("editor.entryTitle"))}</label>
        <input class="input" type="text" dir="auto" value="${escapeHtml(entry.title || "")}" data-bind="ent-title" data-s="${secIdx}" data-e="${entIdx}" />
      </div>
      <div class="field">
        <label>${escapeHtml(t("editor.entrySubtitle"))}</label>
        <input class="input" type="text" dir="auto" value="${escapeHtml(entry.subtitle || "")}" data-bind="ent-subtitle" data-s="${secIdx}" data-e="${entIdx}" />
      </div>
      <div class="field">
        <label>${escapeHtml(t("editor.entryOrg"))}</label>
        <input class="input" type="text" dir="auto" value="${escapeHtml(entry.organization || "")}" data-bind="ent-organization" data-s="${secIdx}" data-e="${entIdx}" />
      </div>
      <div class="field">
        <label>${escapeHtml(t("editor.entryLocation"))}</label>
        <input class="input" type="text" dir="auto" value="${escapeHtml(entry.location || "")}" data-bind="ent-location" data-s="${secIdx}" data-e="${entIdx}" />
      </div>
      <div class="field">
        <label>${escapeHtml(t("editor.entryStart"))}</label>
        <input class="input" type="text" dir="auto" value="${escapeHtml(entry.startDate || "")}" data-bind="ent-startDate" data-s="${secIdx}" data-e="${entIdx}" placeholder="${escapeHtml(t("editor.startPlaceholder"))}" />
      </div>
      <div class="field">
        <label>${escapeHtml(t("editor.entryEnd"))}</label>
        <input class="input" type="text" dir="auto" value="${escapeHtml(entry.endDate || "")}" data-bind="ent-endDate" data-s="${secIdx}" data-e="${entIdx}" placeholder="${escapeHtml(t("editor.endPlaceholder"))}" />
      </div>
    </div>
    <div class="form-grid-2">
      <div class="field">
        <label>${escapeHtml(t("editor.entryUrl"))}</label>
        <input class="input" type="url" dir="ltr" value="${escapeHtml(entry.url || "")}" data-bind="ent-url" data-s="${secIdx}" data-e="${entIdx}" placeholder="https://…" />
      </div>
      <div class="field">
        <label>${escapeHtml(t("editor.entryTags"))}</label>
        <input class="input" type="text" dir="auto" value="${escapeHtml((entry.tags || []).join(", "))}" data-bind="ent-tags" data-s="${secIdx}" data-e="${entIdx}" />
      </div>
    </div>
    <div class="field">
      <label>${escapeHtml(t("editor.entryBullets"))}</label>
      <textarea class="textarea" rows="3" dir="auto" data-bind="ent-bullets" data-s="${secIdx}" data-e="${entIdx}" placeholder="${escapeHtml(t("editor.bulletsPlaceholder"))}">${escapeHtml((entry.bullets || []).join("\n"))}</textarea>
    </div>
  </div>`;
}

function renderSections() {
  const container = document.getElementById("sections-container");
  if (!container) return;

  container.innerHTML = state.sections
    .map((sec, sIdx) => {
      const hiddenCls = sec.visible === false ? "is-hidden-sec" : "";
      const isCollapsed = collapsedSet.has(sec.id);
      const colCls = isCollapsed ? "is-collapsed" : "";
      let bodyHtml = "";

      if (sec.type === "text") {
        bodyHtml = `<div class="field">
          <label>${escapeHtml(t("editor.sectionText"))}</label>
          <textarea class="textarea" rows="3" dir="auto" data-bind="sec-text" data-s="${sIdx}">${escapeHtml(sec.text || "")}</textarea>
        </div>`;
      } else if (sec.type === "list") {
        bodyHtml = `<div class="field">
          <label>${escapeHtml(t("editor.listItems"))}</label>
          <textarea class="textarea" rows="4" dir="auto" data-bind="sec-list" data-s="${sIdx}">${escapeHtml((sec.items || []).join("\n"))}</textarea>
        </div>`;
      } else {
        bodyHtml = `
          ${(sec.entries || []).map((e, eIdx) => renderEntryCard(sec, sIdx, e, eIdx)).join("")}
          <button type="button" class="btn btn-sm btn-secondary" data-act="ent-add" data-s="${sIdx}" style="align-self:flex-start;">
            ${escapeHtml(sec.type === "skills" ? t("editor.addSkillRow") : t("editor.addEntry"))}
          </button>
        `;
      }

      return `<section class="section-block ${hiddenCls} ${colCls}" draggable="true" data-sec-idx="${sIdx}">
        <div class="section-block-head">
          <div class="section-title-group">
            <span class="drag-handle" title="${escapeHtml(t("editor.dragTitle"))}" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>
            </span>
            <input class="section-title-input" list="ats-std-headers-list" type="text" dir="auto" value="${escapeHtml(sec.title)}" data-bind="sec-title" data-s="${sIdx}" aria-label="Section title" title="${escapeHtml(t("editor.stdHeaderHint"))}" />
            <span class="badge" style="font-size:0.68rem;">${escapeHtml(t(`editor.type.${sec.type}`))}</span>
          </div>
          <div class="section-controls">
            <button type="button" class="btn btn-sm btn-ghost" data-act="sec-collapse" data-s="${sIdx}">
              ${escapeHtml(isCollapsed ? t("editor.expand") : t("editor.collapse"))}
            </button>
            <button type="button" class="btn btn-sm btn-ghost" data-act="sec-toggle" data-s="${sIdx}">
              ${escapeHtml(sec.visible === false ? t("editor.show") : t("editor.hide"))}
            </button>
            <button type="button" class="btn btn-sm btn-ghost" data-act="sec-up" data-s="${sIdx}" ${sIdx === 0 ? "disabled" : ""} title="${escapeHtml(t("editor.moveUp"))}">↑</button>
            <button type="button" class="btn btn-sm btn-ghost" data-act="sec-down" data-s="${sIdx}" ${sIdx === state.sections.length - 1 ? "disabled" : ""} title="${escapeHtml(t("editor.moveDown"))}">↓</button>
            <button type="button" class="btn btn-sm btn-ghost" data-act="sec-dup" data-s="${sIdx}">${escapeHtml(t("editor.copy"))}</button>
            <button type="button" class="btn btn-sm btn-danger" data-act="sec-del" data-s="${sIdx}" title="${escapeHtml(t("editor.delete"))}">×</button>
          </div>
        </div>
        <div class="section-block-body">${bodyHtml}</div>
      </section>`;
    })
    .join("");

  container.querySelectorAll(".section-block").forEach((block) => {
    block.addEventListener("dragstart", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(e.target.tagName)) {
        e.preventDefault();
        return;
      }
      dragSectionIdx = Number(block.getAttribute("data-sec-idx"));
      e.dataTransfer.effectAllowed = "move";
    });
    block.addEventListener("dragover", (e) => {
      e.preventDefault();
      block.classList.add("is-drag-over");
    });
    block.addEventListener("dragleave", () => block.classList.remove("is-drag-over"));
    block.addEventListener("drop", (e) => {
      e.preventDefault();
      block.classList.remove("is-drag-over");
      const targetIdx = Number(block.getAttribute("data-sec-idx"));
      if (dragSectionIdx === null || dragSectionIdx === targetIdx) return;
      const [moved] = state.sections.splice(dragSectionIdx, 1);
      state.sections.splice(targetIdx, 0, moved);
      dragSectionIdx = null;
      commit({ rerenderSections: true });
    });
    block.addEventListener("dragend", () => {
      dragSectionIdx = null;
      container.querySelectorAll(".is-drag-over").forEach((el) => el.classList.remove("is-drag-over"));
    });
  });

  container.querySelectorAll("[data-bind]").forEach((el) => {
    el.addEventListener("input", () => {
      const bind = el.getAttribute("data-bind");
      const s = Number(el.getAttribute("data-s"));
      const e = Number(el.getAttribute("data-e"));
      const sec = state.sections[s];
      if (!sec) return;

      if (bind === "sec-title") sec.title = el.value;
      else if (bind === "sec-text") sec.text = el.value;
      else if (bind === "sec-list") sec.items = el.value.split(/\r?\n/);
      else if (bind === "sk-title") sec.entries[e].title = el.value;
      else if (bind === "sk-items") sec.entries[e].items = el.value.split(",").map((x) => x.trim());
      else if (bind.startsWith("ent-")) {
        const field = bind.slice(4);
        if (field === "bullets") sec.entries[e].bullets = el.value.split(/\r?\n/);
        else if (field === "tags") sec.entries[e].tags = el.value.split(",").map((x) => x.trim()).filter(Boolean);
        else sec.entries[e][field] = el.value;
      }
      commit({ rerenderSections: false });
    });
  });

  container.querySelectorAll("[data-act]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const act = btn.getAttribute("data-act");
      const s = Number(btn.getAttribute("data-s"));
      const e = Number(btn.getAttribute("data-e"));
      const sec = state.sections[s];
      if (!sec) return;

      if (act === "sec-collapse") {
        if (collapsedSet.has(sec.id)) collapsedSet.delete(sec.id);
        else collapsedSet.add(sec.id);
        renderSections();
        return;
      }

      if (act === "sec-toggle") sec.visible = sec.visible === false;
      else if (act === "sec-up" && s > 0) {
        [state.sections[s - 1], state.sections[s]] = [state.sections[s], state.sections[s - 1]];
      } else if (act === "sec-down" && s < state.sections.length - 1) {
        [state.sections[s + 1], state.sections[s]] = [state.sections[s], state.sections[s + 1]];
      } else if (act === "sec-dup") {
        const copy = deepClone(sec);
        copy.id = uid("sec");
        copy.title = `${copy.title} (COPY)`;
        state.sections.splice(s + 1, 0, copy);
      } else if (act === "sec-del") {
        collapsedSet.delete(sec.id);
        state.sections.splice(s, 1);
      } else if (act === "ent-add") {
        if (sec.type === "skills") {
          sec.entries.push({ id: uid("sk"), title: "", items: [] });
        } else {
          sec.entries.push({
            id: uid("ent"),
            title: "",
            organization: "",
            location: "",
            startDate: "",
            endDate: "",
            subtitle: "",
            url: "",
            bullets: [""],
            tags: []
          });
        }
      } else if (act === "ent-up" && e > 0) {
        [sec.entries[e - 1], sec.entries[e]] = [sec.entries[e], sec.entries[e - 1]];
      } else if (act === "ent-down" && e < sec.entries.length - 1) {
        [sec.entries[e + 1], sec.entries[e]] = [sec.entries[e], sec.entries[e + 1]];
      } else if (act === "ent-dup") {
        const copy = deepClone(sec.entries[e]);
        copy.id = uid("ent");
        sec.entries.splice(e + 1, 0, copy);
      } else if (act === "ent-del") {
        sec.entries.splice(e, 1);
      }

      commit({ rerenderSections: true });
    });
  });
}

function buildCvCorpus() {
  const parts = [];
  const p = state?.profile || {};
  parts.push(p.fullName, p.headline, p.cvSummary, p.summary);
  (state?.sections || []).forEach((s) => {
    if (s.visible === false) return;
    parts.push(s.title, s.text, ...(s.items || []));
    (s.entries || []).forEach((e) => {
      parts.push(e.title, e.organization, e.subtitle, ...(e.bullets || []), ...(e.tags || []), ...(e.items || []));
    });
  });
  return parts.filter(Boolean).join(" ").toLowerCase();
}

const STOP = new Set([
  "and", "the", "for", "with", "that", "this", "from", "are", "you", "your", "have", "will",
  "our", "looking", "role", "strong", "using", "into", "about", "been", "being", "more", "work",
  "team", "able", "skills", "experience", "required", "preferred", "plus", "good"
]);

function runJdMatch() {
  const input = document.getElementById("editor-jd-input");
  const out = document.getElementById("editor-jd-results");
  const pctEl = document.getElementById("editor-jd-pct");
  if (!input || !out || !pctEl) return;

  const raw = input.value.trim();
  if (!raw) {
    pctEl.textContent = "--";
    out.innerHTML = "";
    return;
  }

  let rawTerms = [];
  if (raw.includes(",") || raw.includes("\n")) {
    rawTerms = raw.split(/[,\n;|]+/).map((s) => s.trim()).filter((s) => s.length >= 2);
  } else {
    rawTerms = raw.split(/[^a-zA-Z0-9+#.\u0600-\u06FF]+/).map((s) => s.trim()).filter((s) => s.length >= 3 && !STOP.has(s.toLowerCase()));
  }
  const seen = new Set();
  const terms = [];
  rawTerms.forEach((tm) => {
    const k = tm.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      terms.push(tm);
    }
  });
  if (!terms.length) {
    pctEl.textContent = "--";
    out.innerHTML = "";
    return;
  }
  const corpus = buildCvCorpus();
  const hit = [];
  const miss = [];
  terms.slice(0, 20).forEach((tm) => (corpus.includes(tm.toLowerCase()) ? hit.push(tm) : miss.push(tm)));
  const pct = Math.round((hit.length / (hit.length + miss.length)) * 100);
  pctEl.textContent = `${pct}%`;
  out.innerHTML = `
    <div class="jd-kw-row">
      ${hit.map((k) => `<span class="badge kw-hit">✓ ${escapeHtml(k)}</span>`).join("")}
      ${miss.map((k) => `<span class="badge kw-miss">+ ${escapeHtml(k)}</span>`).join("")}
    </div>
  `;
}

function initProfileBindings() {
  document.querySelectorAll("[data-profile]").forEach((el) => {
    el.addEventListener("input", () => {
      const k = el.getAttribute("data-profile");
      state.profile[k] = el.value;
      if (k === "cvSummary") state.profile.summary = el.value;
      commit();
    });
  });
  document.querySelectorAll("[data-contact]").forEach((el) => {
    el.addEventListener("input", () => {
      const k = el.getAttribute("data-contact");
      state.profile.contact[k] = el.value;
      if (k === "telegram") {
        const handle = el.value.trim().replace(/^@/, "");
        state.profile.contact.telegramUrl = handle ? `https://t.me/${handle}` : "";
      }
      commit();
    });
  });
  document.getElementById("f-availability")?.addEventListener("input", (e) => {
    state.profile.availability.label = e.target.value;
    commit();
  });
  const bindMeta = (id, key, isCheckbox = false) => {
    document.getElementById(id)?.addEventListener("change", (e) => {
      state.meta[key] = isCheckbox ? e.target.checked : e.target.value;
      commit();
    });
  };
  bindMeta("f-paperSize", "paperSize");
  bindMeta("f-cvFont", "cvFont");
  bindMeta("f-density", "density");
  bindMeta("f-direction", "direction");
  bindMeta("f-headerAlign", "headerAlign");
  bindMeta("f-contactSep", "contactSep");
  bindMeta("f-showPageNumbers", "showPageNumbers", true);

  document.querySelectorAll("[data-accent-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.meta.accentColor = btn.getAttribute("data-accent-btn");
      document.querySelectorAll("[data-accent-btn]").forEach((b) => b.classList.toggle("is-active", b === btn));
      commit();
    });
  });

  document.getElementById("editor-jd-input")?.addEventListener("input", runJdMatch);
}

function initDraftManager() {
  renderDraftBar();
  document.getElementById("draft-select")?.addEventListener("change", (e) => {
    const id = e.target.value;
    if (!id) return;
    const loaded = loadNamedDraft(id);
    if (loaded) {
      state = loaded.data;
      history = createHistory(state);
      syncProfileInputs();
      renderSections();
      renderPreview();
      updateUndoRedoButtons();
      renderDraftBar();
      runJdMatch();
      showToast(`Switched to "${loaded.name}"`, "success");
    }
  });
  document.getElementById("draft-save-new-btn")?.addEventListener("click", () => {
    const suggested = state.profile?.headline || state.profile?.fullName || "My CV";
    const name = window.prompt("Give this version a name (e.g. Hospital Job, Marketing CV):", suggested);
    if (!name) return;
    const rec = saveNamedDraft(name, state);
    renderDraftBar();
    showToast(`Saved "${rec.name}"`, "success");
  });
  document.getElementById("draft-rename-btn")?.addEventListener("click", () => {
    const id = getActiveDraftId();
    if (!id) return;
    const cur = listSavedDrafts().find((d) => d.id === id);
    const name = window.prompt("Enter a new name for this version:", cur?.name || "");
    if (!name) return;
    renameNamedDraft(id, name);
    renderDraftBar();
    showToast(`Renamed to "${name}"`, "success");
  });
  document.getElementById("draft-delete-btn")?.addEventListener("click", () => {
    const id = getActiveDraftId();
    if (!id) return;
    if (!window.confirm("Delete this saved version? Your current CV will stay open.")) return;
    deleteNamedDraft(id);
    renderDraftBar();
    showToast("Saved version deleted", "success");
  });
}

function renderPresetsGrid() {
  const modal = document.getElementById("presets-modal");
  const grid = document.getElementById("presets-grid");
  if (!modal || !grid) return;

  grid.innerHTML = CV_PRESETS.map(
    (p) => `<button type="button" class="preset-card" data-preset="${escapeHtml(p.id)}">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.25rem;gap:0.5rem;">
        <h4>${escapeHtml(t(`preset.${p.id}.name`))}</h4>
        <span class="badge badge-teal">${escapeHtml(t(`preset.${p.id}.tag`))}</span>
      </div>
      <p>${escapeHtml(t(`preset.${p.id}.desc`))}</p>
    </button>`
  ).join("");

  grid.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = CV_PRESETS.find((p) => p.id === btn.getAttribute("data-preset"));
      if (!preset) return;
      const next = preset.build(state);
      const label = t(`preset.${preset.id}.name`);
      if (!replaceWithNewDraft(`Template: ${label}`, { ...state, ...next })) return;
      modal.classList.remove("is-open");
      showToast(`Template "${t(`preset.${preset.id}.name`)}" applied`, "success");
    });
  });
}

function initPresetsModal() {
  const modal = document.getElementById("presets-modal");
  if (!modal) return;
  renderPresetsGrid();
  document.getElementById("open-presets-btn")?.addEventListener("click", () => modal.classList.add("is-open"));
  document.getElementById("presets-modal-close")?.addEventListener("click", () => modal.classList.remove("is-open"));
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.remove("is-open");
  });
}

async function init() {
  initThemeAndNav();
  populateSectionSelect();
  renderStdHeaderDatalist();
  initPresetsModal();

  const existingDraft = loadLocalDraft();
  isFreshBlank = !existingDraft;
  state = existingDraft || createBlankCvData();
  history = createHistory(state);

  syncProfileInputs();
  renderSections();
  renderPreview();
  updateUndoRedoButtons();
  initProfileBindings();
  initDraftManager();

  const statusEl = document.getElementById("editor-status");
  if (statusEl && isFreshBlank) statusEl.textContent = t("editor.statusFresh");

  onLanguageChange(() => {
    populateSectionSelect();
    renderPresetsGrid();
    renderDraftBar();
    renderSections();
    renderPreview();
    runJdMatch();
    if (statusEl && isFreshBlank) statusEl.textContent = t("editor.statusFresh");
  });

  document.querySelectorAll("[data-mobile-tab-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-mobile-tab-btn");
      document.getElementById("editor-layout")?.setAttribute("data-mobile-tab", mode);
      document.querySelectorAll("[data-mobile-tab-btn]").forEach((b) => b.classList.toggle("is-active", b === btn));
    });
  });

  document.getElementById("add-section-btn")?.addEventListener("click", () => {
    const key = document.getElementById("add-section-select")?.value;
    state.sections.push(createSectionFromTemplate(key));
    commit({ rerenderSections: true });
    showToast("Section added", "success");
  });

  document.getElementById("undo-btn")?.addEventListener("click", () => {
    const prev = history.undo();
    if (!prev) return;
    state = prev;
    syncProfileInputs();
    commit({ rerenderSections: true, pushHist: false });
  });
  document.getElementById("redo-btn")?.addEventListener("click", () => {
    const next = history.redo();
    if (!next) return;
    state = next;
    syncProfileInputs();
    commit({ rerenderSections: true, pushHist: false });
  });

  document.getElementById("export-json-btn")?.addEventListener("click", () => {
    exportJsonDownload(state, "cv-backup.json");
    showToast("Backup file saved", "success");
  });
  document.getElementById("export-pdf-btn")?.addEventListener("click", async () => {
    try {
      const res = await downloadAtsPdf(state);
      showToast(`Downloaded ${res.filename} (${res.pageCount} page${res.pageCount > 1 ? "s" : ""})`, "success");
    } catch (err) {
      showToast(`Couldn't create PDF: ${err.message}`, "error");
    }
  });

  document.getElementById("load-sample-btn")?.addEventListener("click", async () => {
    try {
      if (!replaceWithNewDraft("Example CV", await fetchCanonicalData())) return;
      showToast("Example CV loaded", "success");
    } catch {
      showToast("Couldn't load the example CV", "error");
    }
  });

  document.getElementById("reset-default-btn")?.addEventListener("click", () => {
    if (!window.confirm(t("editor.confirmClear"))) return;
    clearLocalDraft();
    state = createBlankCvData();
    isFreshBlank = true;
    collapsedSet.clear();
    syncProfileInputs();
    history.push(state);
    updateUndoRedoButtons();
    renderDraftBar();
    renderSections();
    renderPreview();
    runJdMatch();
    if (statusEl) statusEl.textContent = t("editor.statusFresh");
    showToast("Cleared — ready for a fresh CV", "success");
  });
}

init().catch((err) => {
  console.error(err);
  showToast("Something went wrong loading the editor. Please refresh the page.", "error");
});
