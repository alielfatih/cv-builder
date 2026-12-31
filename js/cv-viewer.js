/**
 * Standalone ATS CV Viewer Controller (cv-builder/cv/)
 * - Default: shows the clean sample CV (./data/data.json)
 * - Draft (?source=draft): shows the user's active CV draft saved locally
 * - Fixes empty draft switch button bug & wires ATS-safe styling controls
 */
import { fetchCanonicalData, loadLocalDraft, saveLocalDraft, openAsNewDraft, clearLocalDraft, exportJsonDownload, getDataSource } from "./store.js?v=10";
import { CV_PRESETS } from "./presets.js?v=10";
import { renderCvPaperHtml, analyzeCvAts } from "./cv-render.js?v=10";
import { downloadAtsPdf } from "./pdf-engine.js?v=10";
import { initThemeAndNav, escapeHtml, copyToClipboard, showToast } from "./theme.js?v=10";
import { t, onLanguageChange } from "./i18n.js?v=10";

let state = null;
let mode = "owner"; // "owner" | "draft" | "imported"

function isDraftMode() {
  return mode === "draft" || mode === "imported";
}

function pureCvHref() {
  return isDraftMode() ? "../mycv/?source=draft" : "../mycv/";
}

function syncMetaControls() {
  const m = state?.meta || {};
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  };
  setVal("paper-size-select", m.paperSize || "a4");
  setVal("font-style-select", m.cvFont || "sans");
  setVal("density-select", m.density || "standard");
  setVal("direction-select", m.direction || "auto");
  setVal("align-select", m.headerAlign || "left");
  setVal("accent-select", m.accentColor || "teal");
  setVal("sep-select", m.contactSep || "•");
  const pg = document.getElementById("page-nums-toggle");
  if (pg) pg.checked = Boolean(m.showPageNumbers);
}

function renderViewer() {
  const container = document.getElementById("cv-viewer-container");
  const titleEl = document.getElementById("viewer-page-title");
  if (titleEl) {
    titleEl.textContent = isDraftMode() ? t("cv.draftTitle") : t("cv.title");
  }

  document.querySelectorAll("[data-pure-cv-link]").forEach((link) => {
    link.setAttribute("href", pureCvHref());
  });

  // Always update switch button cleanly (never leave an empty visible button!)
  const switchBtn = document.getElementById("viewer-switch-source-btn");
  if (switchBtn) {
    const hasDraft = Boolean(loadLocalDraft());
    if (isDraftMode()) {
      switchBtn.textContent = t("cv.backToOwner");
      switchBtn.setAttribute("href", "./");
      switchBtn.hidden = false;
    } else if (hasDraft) {
      switchBtn.textContent = t("cv.openMyDraft");
      switchBtn.setAttribute("href", "./?source=draft");
      switchBtn.hidden = false;
    } else {
      switchBtn.textContent = "";
      switchBtn.hidden = true;
    }
  }

  if (container) {
    if (isDraftMode() && !state) {
      container.innerHTML = `<div style="padding:3rem;text-align:center;color:var(--text-secondary);max-width:460px;">
        <p style="margin-bottom:1.1rem;">${escapeHtml(t("cv.emptyDraft"))}</p>
        <div style="display:flex;flex-wrap:wrap;gap:0.6rem;justify-content:center;">
          <a class="btn btn-primary" href="../cv-editor/">${escapeHtml(t("nav.openBuilder"))}</a>
          <a class="btn btn-secondary" href="./">${escapeHtml(t("cv.backToOwner"))}</a>
        </div>
      </div>`;
      return;
    }
    container.innerHTML = renderCvPaperHtml(state);
  }

  const srcEl = document.getElementById("viewer-source-label");
  if (srcEl && state) {
    const rawDate = state.meta?.updatedAt || "2026-12-28";
    if (mode === "imported") srcEl.textContent = t("cv.sourceImported");
    else if (mode === "draft") srcEl.textContent = t("cv.sourceDraft");
    else srcEl.textContent = t("cv.sourceOwner", { date: rawDate });
  }

  document.title = `${state?.profile?.fullName || "CV"} — Preview CV`;
  syncMetaControls();

  // ATS Readiness analysis
  const analysis = analyzeCvAts(state);
  const valEl = document.getElementById("ats-score-value");
  const badgeEl = document.getElementById("ats-score-badge");
  const listEl = document.getElementById("ats-checks-list");
  const arNote = document.getElementById("arabic-pdf-note");

  if (valEl) valEl.textContent = `${analysis.score}/100`;
  if (badgeEl) {
    badgeEl.textContent =
      analysis.score >= 85 ? t("cv.atsReady") : analysis.score >= 65 ? t("cv.good") : t("cv.needsWork");
    badgeEl.className = `badge ${analysis.score >= 85 ? "badge-success" : analysis.score >= 65 ? "badge-teal" : "badge-warning"}`;
  }
  if (listEl) {
    listEl.innerHTML = analysis.checks
      .map(
        (c) => `<li class="ats-check-item is-${c.status}">
          <span class="ats-check-dot" aria-hidden="true"></span>
          <span>${escapeHtml(c.text)}</span>
        </li>`
      )
      .join("");
  }
  if (arNote) {
    arNote.hidden = !analysis.hasArabic;
    arNote.textContent = t("cv.arabicPdfNote");
  }

  const presetList = document.getElementById("quick-preset-list");
  if (presetList) {
    presetList.innerHTML = CV_PRESETS.map((pr) => {
      const active = isDraftMode() && state?.meta?.presetId === pr.id;
      return `<button type="button" class="btn btn-sm ${active ? "btn-primary" : "btn-secondary"}" style="justify-content:space-between;width:100%;" data-apply-preset="${escapeHtml(pr.id)}">
        <span>${escapeHtml(t(`preset.${pr.id}.name`))}</span>
        <span class="mono" style="font-size:0.68rem;opacity:0.8;">${escapeHtml(t(`preset.${pr.id}.tag`))}</span>
      </button>`;
    }).join("");

    presetList.querySelectorAll("[data-apply-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = CV_PRESETS.find((p) => p.id === btn.getAttribute("data-apply-preset"));
        if (!preset) return;
        const base = isDraftMode() && state ? state : loadLocalDraft() || { profile: {}, meta: {} };
        const next = preset.build(base);
        const saved = openAsNewDraft(`Template: ${t(`preset.${preset.id}.name`)}`, { ...base, ...next });
        if (!saved) {
          showToast("Nothing changed: browser storage is full or blocked", "error");
          return;
        }
        state = saved;
        mode = "draft";
        const url = new URL(window.location.href);
        url.searchParams.set("source", "draft");
        window.history.replaceState({}, "", url.toString());
        renderViewer();
        showToast(`Switched to "${t(`preset.${preset.id}.name`)}"`, "success");
      });
    });
  }
}

function updateMetaField(key, value) {
  if (!state) return;
  state.meta = { ...(state.meta || {}), [key]: value };
  if (isDraftMode()) {
    state = saveLocalDraft(state, mode === "imported" ? "imported" : "local");
  }
  renderViewer();
}

async function init() {
  initThemeAndNav();

  const params = new URLSearchParams(window.location.search);
  const wantDraft = params.get("source") === "draft";
  if (wantDraft) {
    const draft = loadLocalDraft();
    state = draft;
    mode = draft ? (getDataSource() === "imported" ? "imported" : "draft") : "draft";
  } else {
    state = await fetchCanonicalData();
    mode = "owner";
  }

  renderViewer();
  onLanguageChange(() => renderViewer());

  document.getElementById("paper-size-select")?.addEventListener("change", (e) => updateMetaField("paperSize", e.target.value));
  document.getElementById("font-style-select")?.addEventListener("change", (e) => updateMetaField("cvFont", e.target.value));
  document.getElementById("density-select")?.addEventListener("change", (e) => updateMetaField("density", e.target.value));
  document.getElementById("direction-select")?.addEventListener("change", (e) => updateMetaField("direction", e.target.value));
  document.getElementById("align-select")?.addEventListener("change", (e) => updateMetaField("headerAlign", e.target.value));
  document.getElementById("accent-select")?.addEventListener("change", (e) => updateMetaField("accentColor", e.target.value));
  document.getElementById("sep-select")?.addEventListener("change", (e) => updateMetaField("contactSep", e.target.value));
  document.getElementById("page-nums-toggle")?.addEventListener("change", (e) => updateMetaField("showPageNumbers", e.target.checked));

  document.getElementById("download-pdf-btn")?.addEventListener("click", async () => {
    if (!state) return;
    try {
      const res = await downloadAtsPdf(state);
      showToast(`Downloaded ${res.filename} (${res.pageCount} page${res.pageCount > 1 ? "s" : ""})`, "success");
    } catch (err) {
      console.error(err);
      showToast(`Couldn't create PDF: ${err.message}`, "error");
    }
  });

  document.getElementById("print-cv-btn")?.addEventListener("click", () => window.print());

  document.getElementById("download-json-btn")?.addEventListener("click", () => {
    if (!state) return;
    exportJsonDownload(state, "cv-backup.json");
    showToast("Backup file saved", "success");
  });

  document.getElementById("copy-link-btn")?.addEventListener("click", () => {
    const absolutePureUrl = new URL(pureCvHref(), window.location.href).href;
    copyToClipboard(absolutePureUrl, "Share link copied");
  });

  document.getElementById("viewer-reset-btn")?.addEventListener("click", async () => {
    clearLocalDraft();
    state = await fetchCanonicalData();
    mode = "owner";
    const url = new URL(window.location.href);
    url.searchParams.delete("source");
    window.history.replaceState({}, "", url.toString());
    renderViewer();
    showToast("Now showing the example CV", "success");
  });
}

init().catch((err) => {
  console.error(err);
  const c = document.getElementById("cv-viewer-container");
  if (c) c.innerHTML = `<div style="padding:2rem;color:var(--danger);">Couldn't load the CV. Please try refreshing the page or opening this tool through a web link.</div>`;
});
