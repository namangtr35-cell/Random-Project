(() => {
  const SOURCE_SCAN_NAMES = [
    "OpenAlex", "Crossref", "arXiv", "Semantic Scholar", "PubMed", "PLOS",
    "DOAJ", "HAL Open Science", "ORCID", "Hacker News", "Show HN", "GitHub",
    "Stack Exchange", "Dev.to", "NPM Registry", "Google News", "Bing News",
    "SEC EDGAR", "Wikipedia", "Wikidata", "Wikiversity", "Wikibooks",
    "Wikimedia Commons", "Internet Archive", "Apple Podcasts", "DuckDuckGo"
  ];

  const state = {
    token: localStorage.getItem("vl_token") || "",
    user: null,
    authMode: "login",
    geminiApiKey: localStorage.getItem("vl_gemini_key") || "",
    currentReport: null,
    activeSourceFilter: "all"
  };

  // DOM Elements
  const $ = (id) => document.getElementById(id);
  const authModal = $("authModal");
  const settingsModal = $("settingsModal");
  const historyModal = $("historyModal");
  const inputSection = $("inputSection");
  const loadingSection = $("loadingSection");
  const resultsSection = $("resultsSection");

  // Escape HTML helper
  function escapeHtml(str = "") {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Convert [1], [2] references into interactive citation links
  function renderWithCitations(text = "") {
    const safe = escapeHtml(text);
    return safe.replace(/\[(\d{1,2})\]/g, (_, num) => {
      return `<button type="button" class="cite-link" data-cite-id="${num}" title="Jump to Source [${num}]">[${num}]</button>`;
    });
  }

  async function apiFetch(url, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  // Auth UI
  function updateAuthHeader() {
    const slot = $("authHeaderSlot");
    const btnHistory = $("btnHistory");

    if (state.user) {
      btnHistory.classList.remove("hidden");
      slot.innerHTML = `
        <div class="user-pill">
          <span>${escapeHtml(state.user.name)}</span>
          <button type="button" id="btnLogout">Sign Out</button>
        </div>
      `;
      $("btnLogout").addEventListener("click", handleLogout);
    } else {
      btnHistory.classList.add("hidden");
      slot.innerHTML = `<button class="btn btn-primary btn-sm" id="btnOpenAuth" type="button">Sign In</button>`;
      $("btnOpenAuth").addEventListener("click", () => openAuthModal("login"));
    }
  }

  function openAuthModal(mode = "login") {
    state.authMode = mode;
    setAuthMode(mode);
    $("authError").classList.add("hidden");
    authModal.classList.remove("hidden");
  }

  function closeAuthModal() {
    authModal.classList.add("hidden");
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    const isReg = mode === "register";
    $("tabLogin").classList.toggle("active", !isReg);
    $("tabRegister").classList.toggle("active", isReg);
    $("authNameGroup").classList.toggle("hidden", !isReg);
    $("authName").required = isReg;
    $("btnAuthSubmit").textContent = isReg ? "Create Account & Sign In" : "Sign In";
  }

  async function checkSession() {
    if (state.token) {
      try {
        const data = await apiFetch("/api/auth/me");
        state.user = data.user;
        updateAuthHeader();
        return;
      } catch {
        state.token = "";
        localStorage.removeItem("vl_token");
      }
    }
    updateAuthHeader();

    // Show welcoming Sign In gate with "Skip sign in for now" if user hasn't skipped yet
    if (!sessionStorage.getItem("vl_skipped_auth")) {
      openAuthModal("login");
    }
  }

  async function handleLogout() {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    state.token = "";
    state.user = null;
    localStorage.removeItem("vl_token");
    updateAuthHeader();
  }

  // Event listeners for Auth Modal
  $("tabLogin").addEventListener("click", () => setAuthMode("login"));
  $("tabRegister").addEventListener("click", () => setAuthMode("register"));
  $("btnCloseAuthModal").addEventListener("click", () => {
    sessionStorage.setItem("vl_skipped_auth", "1");
    closeAuthModal();
  });
  $("btnSkipAuth").addEventListener("click", () => {
    sessionStorage.setItem("vl_skipped_auth", "1");
    closeAuthModal();
  });

  $("authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = $("authError");
    errBox.classList.add("hidden");
    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;
    const name = $("authName").value.trim();

    const endpoint = state.authMode === "register" ? "/api/auth/register" : "/api/auth/login";
    const payload = state.authMode === "register" ? { name, email, password } : { email, password };

    const btn = $("btnAuthSubmit");
    btn.disabled = true;
    try {
      const data = await apiFetch(endpoint, { method: "POST", body: JSON.stringify(payload) });
      state.token = data.token;
      state.user = data.user;
      localStorage.setItem("vl_token", data.token);
      updateAuthHeader();
      closeAuthModal();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove("hidden");
    } finally {
      btn.disabled = false;
    }
  });

  // Settings Modal (Optional Gemini Key)
  $("btnSettings").addEventListener("click", () => {
    $("geminiKeyInput").value = state.geminiApiKey;
    settingsModal.classList.remove("hidden");
  });
  $("btnCloseSettings").addEventListener("click", () => settingsModal.classList.add("hidden"));
  $("btnSaveGeminiKey").addEventListener("click", () => {
    state.geminiApiKey = $("geminiKeyInput").value.trim();
    if (state.geminiApiKey) localStorage.setItem("vl_gemini_key", state.geminiApiKey);
    else localStorage.removeItem("vl_gemini_key");
    settingsModal.classList.add("hidden");
  });
  $("btnClearGeminiKey").addEventListener("click", () => {
    state.geminiApiKey = "";
    $("geminiKeyInput").value = "";
    localStorage.removeItem("vl_gemini_key");
  });

  // Example Idea Chips
  document.querySelectorAll(".chip-btn").forEach((chip) => {
    chip.addEventListener("click", () => {
      $("ideaTitle").value = chip.dataset.title || "";
      $("marketType").value = chip.dataset.market || "B2B";
      $("ideaDescription").value = chip.dataset.idea || "";
      $("ideaDescription").focus();
    });
  });

  // Live Source Scan Animation
  let scanInterval = null;
  function startScanAnimation() {
    const grid = $("sourceScanGrid");
    grid.innerHTML = SOURCE_SCAN_NAMES.map(
      (name, idx) => `<div class="scan-pill" id="scan-pill-${idx}"><span>○</span><span>${escapeHtml(name)}</span></div>`
    ).join("");

    let step = 0;
    const stepMessages = [
      "Querying academic research databases (OpenAlex, Crossref, arXiv, PubMed)…",
      "Checking startup launches & open-source ecosystems (GitHub, Show HN, NPM)…",
      "Scanning live market news, SEC 10-K filings & practitioner Q&A…",
      "Synthesizing success odds, societal worth & problem severity…"
    ];
    $("loadingStepText").textContent = stepMessages[0];

    scanInterval = setInterval(() => {
      for (let i = 0; i < 3; i++) {
        const el = $(`scan-pill-${step}`);
        if (el) {
          el.classList.add("scanned");
          el.firstElementChild.textContent = "✓";
        }
        step++;
      }
      const msgIdx = Math.min(stepMessages.length - 1, Math.floor((step / SOURCE_SCAN_NAMES.length) * stepMessages.length));
      $("loadingStepText").textContent = stepMessages[msgIdx];
      if (step >= SOURCE_SCAN_NAMES.length) {
        clearInterval(scanInterval);
      }
    }, 240);
  }

  function stopScanAnimation() {
    if (scanInterval) clearInterval(scanInterval);
    scanInterval = null;
  }

  // Analyze Form Submit
  $("ideaForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = $("formError");
    errBox.classList.add("hidden");

    const title = $("ideaTitle").value.trim();
    const idea = $("ideaDescription").value.trim();
    const marketType = $("marketType").value;
    const stage = $("stage").value;

    if (idea.length < 12) {
      errBox.textContent = "Please describe your business idea in at least a sentence (12+ characters).";
      errBox.classList.remove("hidden");
      return;
    }

    const btn = $("btnAnalyze");
    btn.disabled = true;
    resultsSection.classList.add("hidden");
    loadingSection.classList.remove("hidden");
    startScanAnimation();

    try {
      const data = await apiFetch("/api/analyze", {
        method: "POST",
        body: JSON.stringify({
          title,
          idea,
          marketType,
          stage,
          geminiApiKey: state.geminiApiKey
        })
      });
      state.currentReport = data.report;
      renderReport(data.report);
      loadingSection.classList.add("hidden");
      resultsSection.classList.remove("hidden");
      resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      loadingSection.classList.add("hidden");
      errBox.textContent = err.message;
      errBox.classList.remove("hidden");
    } finally {
      stopScanAnimation();
      btn.disabled = false;
    }
  });

  // Render Evaluation Report
  function renderReport(report) {
    const { analysis, evidence } = report;
    const totalSources = evidence.totalSources;

    $("resDomainBadge").textContent = analysis.domainLabel;
    $("resSourceCountBadge").textContent = `Used ${totalSources} Sources`;
    $("resEngineBadge").textContent = analysis.analyzedWith;
    $("resTitle").textContent = analysis.ideaTitle;

    // 1. Success Prediction KPI
    const sp = analysis.successPrediction;
    $("kpiSuccessScore").textContent = `${sp.score}%`;
    $("kpiConfidenceRange").textContent = `Confidence: ${sp.confidenceRange}`;
    $("kpiSuccessVerdict").textContent = sp.verdict;
    $("kpiSuccessBar").style.width = `${sp.score}%`;
    $("kpiSuccessSummary").innerHTML = renderWithCitations(sp.summary);

    // 2. Societal Worth KPI
    const sw = analysis.societalWorth;
    $("kpiSocietyScore").innerHTML = `${sw.score}<small>/100</small>`;
    $("kpiSocietyVerdict").textContent = sw.verdict;
    $("kpiSocietyFlag").textContent = sw.isWorthIt ? "Net Positive for Society" : "Limited Social Benefit";
    $("kpiSocietyBar").style.width = `${sw.score}%`;
    $("kpiSocietySummary").innerHTML = renderWithCitations(sw.summary);

    // 3. Worth-Solving Problem KPI
    const ws = analysis.worthSolving;
    $("kpiProblemScore").innerHTML = `${ws.score}<small>/10</small>`;
    $("kpiProblemClass").textContent = ws.classification;
    $("kpiProblemFlag").textContent = ws.isWorthSolving ? "Worth Solving" : "Weak Problem Urgency";
    $("kpiProblemBar").style.width = `${Math.round(ws.score * 10)}%`;
    $("kpiProblemSummary").innerHTML = renderWithCitations(ws.problemOverview);

    // Breakdown Bars
    $("breakdownList").innerHTML = (sp.breakdown || [])
      .map(
        (b) => `
      <div class="breakdown-item">
        <div class="breakdown-head">
          <span>${escapeHtml(b.label)}</span>
          <span>${b.score}%</span>
        </div>
        <div class="progress-track" style="margin-bottom:0;">
          <div class="progress-fill fill-indigo" style="width:${b.score}%"></div>
        </div>
        <p class="breakdown-note">${escapeHtml(b.note)}</p>
      </div>`
      )
      .join("");

    // Problem Deep-Dive
    $("problemStatusBadge").textContent = ws.isWorthSolving ? "Validated Pain Point" : "Needs Sharper Pain";
    $("resProblemOverview").innerHTML = renderWithCitations(ws.problemOverview);
    $("resWhoHurts").innerHTML = renderWithCitations(ws.whoHurtsMost);
    $("resWorkarounds").innerHTML = renderWithCitations(ws.currentWorkarounds);
    $("urgencyStrip").innerHTML = (ws.urgencyChecklist || [])
      .map(
        (u) => `
      <div class="urgency-item">
        <span>${escapeHtml(u.label)}</span>
        <strong>${escapeHtml(u.status)}</strong>
      </div>`
      )
      .join("");

    // Societal Worth Lists
    $("resPositiveImpacts").innerHTML = (sw.positiveImpacts || [])
      .map((item) => `<li>${renderWithCitations(item)}</li>`)
      .join("");
    $("resGuardrails").innerHTML = (sw.ethicalGuardrails || [])
      .map((item) => `<li>${renderWithCitations(item)}</li>`)
      .join("");

    // Possibilities from Sources
    $("resPossibilities").innerHTML = (analysis.possibilitiesFromSources || [])
      .map((p) => {
        const citeTags = (p.citations || []).map((id) => `[${id}]`).join(" ");
        return `
        <div class="possibility-item">
          <h4>${escapeHtml(p.title)} ${renderWithCitations(citeTags)}</h4>
          <p>${renderWithCitations(p.detail)}</p>
        </div>`;
      })
      .join("");

    // Idea Execution & Risks
    const exec = analysis.ideaExecution;
    $("resValueProp").innerHTML = renderWithCitations(exec.valuePropositionCheck);
    $("resMonetization").innerHTML = (exec.monetizationModels || [])
      .map((m) => `<li>${renderWithCitations(m)}</li>`)
      .join("");

    $("resRisks").innerHTML = (exec.keyRisks || [])
      .map(
        (r) => `
      <div class="risk-item">
        <h4>${escapeHtml(r.risk)}</h4>
        <p>${renderWithCitations(r.detail)}</p>
        <div class="risk-mitigation">Mitigation: ${escapeHtml(r.mitigation)}</div>
      </div>`
      )
      .join("");

    $("resRoadmap").innerHTML = (analysis.validationRoadmap || [])
      .map((step) => `<li>${escapeHtml(step)}</li>`)
      .join("");

    // Sources Grid + "Used 20+ Sources" beside source names
    $("sourcesUsedBadge").textContent = `Used ${totalSources} Sources (${evidence.liveCount} Live APIs)`;
    state.activeSourceFilter = "all";
    document.querySelectorAll(".filter-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.filter === "all");
    });
    renderSources(evidence.sources, totalSources);
  }

  function renderSources(sources, totalSources) {
    const filtered =
      state.activeSourceFilter === "all"
        ? sources
        : sources.filter((s) => s.category === state.activeSourceFilter);

    $("sourcesGrid").innerHTML = filtered
      .map(
        (s) => `
      <article class="source-card" id="source-card-${s.id}" data-category="${escapeHtml(s.category)}">
        <div class="source-card-top">
          <div class="source-name-group">
            <span class="source-num">[${s.id}]</span>
            <span class="source-name">${escapeHtml(s.sourceName)}</span>
            <span class="source-used-tag">Used · ${totalSources}+ sources</span>
          </div>
          <span class="source-metric">${escapeHtml(s.metricLabel || s.published || "Verified")}</span>
        </div>
        <a class="source-title-link" href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">
          ${escapeHtml(s.title)} ↗
        </a>
        <p class="source-snippet">${escapeHtml(s.snippet)}</p>
      </article>`
      )
      .join("");
  }

  // Filter buttons
  $("sourceFilters").addEventListener("click", (e) => {
    const btn = e.target.closest(".filter-btn");
    if (!btn || !state.currentReport) return;
    state.activeSourceFilter = btn.dataset.filter;
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("active", b === btn));
    renderSources(state.currentReport.evidence.sources, state.currentReport.evidence.totalSources);
  });

  // Jump to source when clicking inline [n] citation
  document.addEventListener("click", (e) => {
    const citeBtn = e.target.closest(".cite-link");
    if (!citeBtn || !state.currentReport) return;
    const id = citeBtn.dataset.citeId;
    if (state.activeSourceFilter !== "all") {
      state.activeSourceFilter = "all";
      document.querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("active", b.dataset.filter === "all"));
      renderSources(state.currentReport.evidence.sources, state.currentReport.evidence.totalSources);
    }
    const card = $(`source-card-${id}`);
    if (card) {
      document.querySelectorAll(".source-card.highlighted").forEach((el) => el.classList.remove("highlighted"));
      card.classList.add("highlighted");
      card.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });

  // New Idea / Export / Print
  $("btnNewIdea").addEventListener("click", () => {
    inputSection.scrollIntoView({ behavior: "smooth", block: "start" });
    $("ideaDescription").focus();
  });

  $("btnPrint").addEventListener("click", () => window.print());

  $("btnExportMd").addEventListener("click", () => {
    if (!state.currentReport) return;
    const { analysis, evidence, input } = state.currentReport;
    const lines = [
      `# ${analysis.ideaTitle} — VentureLens AI Evaluation`,
      `- **Target Market**: ${input.marketType} | **Stage**: ${input.stage}`,
      `- **Sources Used**: ${evidence.totalSources} (${evidence.liveCount} live APIs)`,
      "",
      `## 1. Success Prediction: ${analysis.successPrediction.score}% (${analysis.successPrediction.verdict})`,
      analysis.successPrediction.summary,
      "",
      `## 2. Worth It for Society?: ${analysis.societalWorth.score}/100 (${analysis.societalWorth.verdict})`,
      analysis.societalWorth.summary,
      "",
      `## 3. Worth-Solving Problem?: ${analysis.worthSolving.score}/10 (${analysis.worthSolving.classification})`,
      analysis.worthSolving.problemOverview,
      "",
      `## 4. Possibilities from Sources`,
      ...analysis.possibilitiesFromSources.map((p) => `- **${p.title}**: ${p.detail}`),
      "",
      `## 5. Sources Used (${evidence.totalSources} Sources)`,
      ...evidence.sources.map((s) => `[${s.id}] **${s.sourceName}** (Used · ${evidence.totalSources}+ sources) — [${s.title}](${s.url})`)
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(analysis.ideaTitle || "venturelens-report").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // Saved History Modal
  $("btnHistory").addEventListener("click", async () => {
    historyModal.classList.remove("hidden");
    const list = $("historyList");
    list.innerHTML = `<p style="color:var(--text-muted)">Loading saved reports…</p>`;
    try {
      const data = await apiFetch("/api/history");
      if (!data.items.length) {
        list.innerHTML = `<p style="color:var(--text-muted)">No saved evaluations yet. Run your first idea validation while signed in!</p>`;
        return;
      }
      list.innerHTML = data.items
        .map(
          (item) => `
        <div class="history-item">
          <div>
            <h4>${escapeHtml(item.ideaTitle)}</h4>
            <div class="history-meta">
              Success: <strong>${item.successScore}%</strong> · Society: <strong>${item.societalScore}/100</strong> · Problem: <strong>${item.worthSolvingScore}/10</strong> · ${item.totalSources} sources
            </div>
          </div>
          <div class="history-actions">
            <button type="button" class="btn btn-outline btn-sm" data-open-id="${item.id}">Open</button>
            <button type="button" class="btn btn-ghost btn-sm" data-del-id="${item.id}">Delete</button>
          </div>
        </div>`
        )
        .join("");

      list.querySelectorAll("[data-open-id]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const found = data.items.find((x) => x.id === btn.dataset.openId);
          if (found) {
            state.currentReport = found.report;
            renderReport(found.report);
            historyModal.classList.add("hidden");
            resultsSection.classList.remove("hidden");
            resultsSection.scrollIntoView({ behavior: "smooth" });
          }
        });
      });

      list.querySelectorAll("[data-del-id]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          await apiFetch(`/api/history/${btn.dataset.delId}`, { method: "DELETE" });
          $("btnHistory").click();
        });
      });
    } catch (err) {
      list.innerHTML = `<div class="inline-alert error">${escapeHtml(err.message)}</div>`;
    }
  });
  $("btnCloseHistory").addEventListener("click", () => historyModal.classList.add("hidden"));

  // Close modals on backdrop click
  [authModal, settingsModal, historyModal].forEach((modal) => {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) {
        if (modal === authModal) sessionStorage.setItem("vl_skipped_auth", "1");
        modal.classList.add("hidden");
      }
    });
  });

  // Boot
  checkSession();
})();
