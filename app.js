(() => {
  const DEFAULT_KEY = ""; // User sets or shares key in API Key settings (stored locally in iPhone Safari localStorage)
  const REMOTE_SKUS_URL = "https://raw.githubusercontent.com/kousha96/womenji/main/skus.json";
  const MODELS = ["gemini-3-flash-preview", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
  const SKUS = Object.assign({}, window.VERIFIED_SKUS || {}, JSON.parse(localStorage.getItem("wmj_remote_skus") || "{}"));

  const state = {
    items: JSON.parse(localStorage.getItem("wmj_items") || "[]"),
    chipFilter: null,
    osFilter: null,
    search: "",
    workspace: localStorage.getItem("wmj_ws") || "INTEL",
    apiKey: localStorage.getItem("wmj_key") || DEFAULT_KEY,
    dark: localStorage.getItem("wmj_dark") === "1"
  };

  if (state.dark) document.documentElement.classList.add("dark");
  document.getElementById("workspaceSel").value = state.workspace;

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  async function syncRemoteSkus(silent = false) {
    try {
      if (!silent) setStatus("Syncing SKUs from kousha96/womenji…");
      const res = await fetch(`${REMOTE_SKUS_URL}?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = await res.json();
      let added = 0;
      const remoteMap = JSON.parse(localStorage.getItem("wmj_remote_skus") || "{}");
      for (const r of list) {
        if (!r || !r.sku || String(r.sku).length !== 8) continue;
        const prev = SKUS[r.sku];
        if (!prev || prev.detail !== r.detail || prev.name !== r.name || prev.chip !== r.chip) {
          SKUS[r.sku] = r;
          remoteMap[r.sku] = r;
          added++;
        }
      }
      localStorage.setItem("wmj_remote_skus", JSON.stringify(remoteMap));
      if (added > 0) {
        state.items = state.items.map((it) => {
          const b = SKUS[it.sku];
          return (!it.nonDevice && b) ? { ...it, name: b.name, chip: b.chip, detail: b.detail, os: b.os } : it;
        });
        saveAndRender();
      }
      if (!silent || added > 0) {
        setStatus(added > 0 ? `Synced ${added} new/updated SKU(s) (${Object.keys(SKUS).length} total).` : `SKU memory up to date (${Object.keys(SKUS).length} SKUs).`);
      }
    } catch (_) {
      if (!silent) setStatus("Could not reach GitHub skus.json — using cached SKUs.");
    }
  }

  const $ = (id) => document.getElementById(id);
  const setStatus = (msg, pct = null) => {
    $("statusBar").textContent = msg;
    if (pct === null) {
      $("progWrap").style.display = "none";
    } else {
      $("progWrap").style.display = "block";
      $("progFill").style.width = `${Math.round(pct * 100)}%`;
    }
  };

  function resolveSkuOrHeal(sku, rawDesc) {
    if (SKUS[sku]) return SKUS[sku];
    const upper = (rawDesc || "").toUpperCase();
    if (upper.length >= 6) {
      for (const entry of Object.values(SKUS)) {
        const m = (entry.model || "").toUpperCase();
        if (m.length >= 6 && /\d/.test(m) && upper.includes(m)) return entry;
      }
    }
    return null;
  }

  function isGaming(text) {
    return /(\bGAMING\b|\bRTX\b|GEFORCE|NITRO|ANV15|NL16|\bROG\b|ZEPHYRUS|STRIX|GA40\d|G61[45]|VECTOR|SWORD|STEALTH|CYBORG|KATANA|ALIENWARE|LDA1\d|OMEN|VICTUS|LEGION|\bLOQ\b|\bTUF\b|RC7[123]|ALLY)/i.test(text);
  }
  function isEvo(text) {
    return !isGaming(text) && /\b(EVO|CORE\s*ULTRA)\b/i.test(text);
  }
  function intelTier(text) {
    const u = text.toUpperCase();
    let m = u.match(/CORE\s*ULTRA\s*([3579])[\s-]*([123])\d{2}/);
    if (m) return `Core Ultra ${m[1]} Series ${m[2]}`;
    m = u.match(/CORE\s*(?:I([3579])|[3579])\s*[- ]?N?\d{3,4}/);
    if (m) return m[0].includes("I") ? `Core i${m[1]}` : `Core ${m[0].match(/[3579]/)[0]}`;
    if (/\bN(?:50|95|100|150|200|305)\b/.test(u)) return "Intel N-Series";
    if (u.includes("CELERON")) return "Celeron";
    return "Intel (Other)";
  }

  function classifyRawRow(r) {
    const sku = String(r.sku || "").replace(/\D/g, "");
    const desc = (r.description || r.rawDescription || "").trim();
    const upper = desc.toUpperCase();
    const isPlan = sku.startsWith("1772") || sku.startsWith("185984") || /(BBP|BBPPD|BBPR|EBP|PROTECTION|WARRANTY)/i.test(upper);
    const isFin = sku.startsWith("9998") || sku.startsWith("9999") || /FINANCING/i.test(upper);

    // Repair shifted GM% -> returnQty
    let retQty = Number(r.returnQty || 0);
    const retAmt = Number(r.returnAmount || 0);
    let qty = Number(r.salesQty ?? r.qty ?? 1);
    const amt = Number(r.salesAmount ?? r.amountDollars ?? 0);
    if (retQty < -5 && retAmt < 0 && !isPlan && !isFin) {
      const unit = qty > 0 && amt > 0 ? amt / qty : Math.abs(retAmt);
      retQty = -Math.max(1, Math.min(5, Math.round(Math.abs(retAmt) / Math.max(1, unit))));
    }
    if (qty === 0 && amt > 0) qty = 1;
    const netQty = r.netQty != null && retQty === Number(r.returnQty || 0) ? Number(r.netQty) : qty + retQty;
    const netAmt = Number(r.netAmount ?? amt + retAmt);

    if (isFin) return { sku, name: desc || `Financing ${sku}`, chip: "FINANCING", detail: "Financing Plan", os: "OTHER", qty, amt, retQty, retAmt, netQty, netAmt, gm: Number(r.salesGm || 0), verified: false, nonDevice: true };
    if (isPlan) return { sku, name: desc || `Protection Plan ${sku}`, chip: "PROTECTION_PLAN", detail: "BBP / BBPPD", os: "OTHER", qty, amt, retQty, retAmt, netQty, netAmt, gm: Number(r.salesGm || 0), verified: false, nonDevice: true };

    const baked = resolveSkuOrHeal(sku, desc);
    if (baked) {
      return {
        sku: baked.sku, name: baked.name, chip: baked.chip, detail: baked.detail, os: baked.os,
        qty, amt, retQty, retAmt, netQty, netAmt, gm: Number(r.salesGm || 0), verified: false, nonDevice: false
      };
    }

    let chip = "UNKNOWN", detail = "Needs Spec Check", os = r.deptClass === "0015/0001" ? "CHROMEBOOK" : "WINDOWS";
    if (/\b(MBP|MBA|MBN|MACBOOK)\b/i.test(upper)) { chip = "APPLE"; detail = upper.includes("MBN") ? "Apple A18 Pro" : "Apple Silicon (Check Best Buy CA)"; os = "MACBOOK"; }
    else if (/RYZEN|ATHLON/i.test(upper)) { chip = "AMD"; detail = "AMD Ryzen (Check Best Buy CA)"; }
    else if (/INTEL|CI[3579]|CORE/i.test(upper)) { chip = "INTEL"; detail = "Intel (Check Best Buy CA)"; }
    else if (/SNAPDRAGON|QUALCOMM/i.test(upper)) { chip = "SNAPDRAGON"; detail = "Snapdragon (Check Best Buy CA)"; }
    else if (/MEDIATEK|KOMPANIO/i.test(upper)) { chip = "MEDIATEK"; detail = "MediaTek (Check Best Buy CA)"; os = "CHROMEBOOK"; }
    return { sku, name: desc || `Best Buy SKU ${sku}`, chip, detail, os, qty, amt, retQty, retAmt, netQty, netAmt, gm: Number(r.salesGm || 0), verified: false, nonDevice: false };
  }

  async function sliceAndScanPhoto(file, apiKey) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    const encodeSlice = (y0, sh) => {
      canvas.width = w; canvas.height = sh;
      ctx.drawImage(bmp, 0, y0 * (bmp.height / h), bmp.width, sh * (bmp.height / h), 0, 0, w, sh);
      return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
    };

    const slices = h >= 900
      ? [encodeSlice(0, Math.round(h * 0.58)), encodeSlice(Math.round(h * 0.42), h - Math.round(h * 0.42))]
      : [encodeSlice(0, h)];

    const prompt = `Extract EVERY visible product row from this Best Buy Canada report image as strict JSON. Ignore total lines. Transcribe "description" literally as printed; do NOT guess processor names. Return {"rows":[{"deptClass":"0015/0001","sku":"19922392","description":"Acer R725T-89NW","salesQty":1,"salesAmount":350,"salesGm":2,"returnQty":0,"returnAmount":0,"netQty":1,"netAmount":350}]}`;

    const results = await Promise.all(slices.map(async (b64) => {
      for (const model of MODELS) {
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: "image/jpeg", data: b64 } }] }],
              generationConfig: { temperature: 0, maxOutputTokens: 8192, responseMimeType: "application/json" }
            })
          });
          if (!res.ok) continue;
          const data = await res.json();
          const txt = (data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought && p.text).pop()?.text;
          if (!txt) continue;
          const cleaned = txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1);
          return JSON.parse(cleaned).rows || [];
        } catch (_) {}
      }
      return [];
    }));
    bmp.close();
    return results.flat();
  }

  function saveAndRender() {
    localStorage.setItem("wmj_items", JSON.stringify(state.items));
    render();
  }

  function render() {
    const devices = state.items.filter((i) => !i.nonDevice);
    const counts = { INTEL: 0, AMD: 0, SNAPDRAGON: 0, APPLE: 0, MEDIATEK: 0 };
    devices.forEach((d) => { if (counts[d.chip] !== undefined) counts[d.chip] += Math.max(0, d.qty); });

    $("strip").innerHTML = [
      ["INTEL", "Intel"], ["AMD", "AMD"], ["SNAPDRAGON", "Snap"], ["APPLE", "Apple"], ["MEDIATEK", "MTK"]
    ].map(([k, lbl]) => `
      <div class="pill-stat ${k}" data-chip="${k}" style="${state.chipFilter === k ? "outline:2px solid var(--fg);" : ""}">
        <span class="lbl">${lbl}</span>
        <span class="num">${counts[k]}</span>
      </div>
    `).join("");

    document.querySelectorAll("[data-chip]").forEach((el) => {
      el.onclick = () => {
        const c = el.getAttribute("data-chip");
        state.chipFilter = state.chipFilter === c ? null : c;
        render();
      };
    });

    const intelDevs = devices.filter((d) => d.chip === "INTEL");
    if (state.workspace === "INTEL" && intelDevs.length) {
      const units = intelDevs.reduce((a, b) => a + Math.max(0, b.qty), 0);
      const gross = intelDevs.reduce((a, b) => a + Math.max(0, b.amt), 0);
      const net = intelDevs.reduce((a, b) => a + b.netAmt, 0);
      const asp = units ? Math.round(gross / units) : 0;
      const gaming = intelDevs.filter((d) => isGaming(`${d.name} ${d.detail}`)).reduce((a, b) => a + Math.max(0, b.qty), 0);
      const evo = intelDevs.filter((d) => isEvo(`${d.name} ${d.detail}`)).reduce((a, b) => a + Math.max(0, b.qty), 0);
      const tiers = {};
      intelDevs.forEach((d) => { const t = intelTier(`${d.detail} ${d.name}`); tiers[t] = (tiers[t] || 0) + Math.max(0, d.qty); });
      $("tallyCard").style.display = "block";
      $("tallyCard").innerHTML = `
        <div style="display:flex; justify-content:space-between; font-weight:800;"><span>Intel Summary &amp; Tally</span><span>${units} sold</span></div>
        <div class="tally-grid">
          <div class="kpi"><div class="k">Gross Sales</div><div class="v">$${gross.toLocaleString()}</div></div>
          <div class="kpi"><div class="k">Net Revenue</div><div class="v">$${net.toLocaleString()}</div></div>
          <div class="kpi"><div class="k">ASP</div><div class="v">$${asp.toLocaleString()}</div></div>
          <div class="kpi"><div class="k">Gaming</div><div class="v">${gaming}</div></div>
          <div class="kpi"><div class="k">EVO</div><div class="v">${evo}</div></div>
          <div class="kpi"><div class="k">Verified</div><div class="v">${devices.filter((d) => d.verified).length}/${devices.length}</div></div>
        </div>
        <div>${Object.entries(tiers).sort((a, b) => b[1] - a[1]).map(([t, u]) => `<span class="brand-pill">${t}: ${u}</span>`).join("")}</div>
      `;
    } else {
      $("tallyCard").style.display = "none";
    }

    const osList = ["ALL", "CHROMEBOOK", "WINDOWS", "MACBOOK"];
    $("filterBar").innerHTML = osList.map((o) => `
      <button class="btn ${((o === "ALL" && !state.osFilter && !state.chipFilter) || state.osFilter === o) ? "btn-primary" : ""}" data-os="${o}" type="button">
        ${o === "ALL" ? `All (${devices.reduce((a, b) => a + Math.max(0, b.qty), 0)})` : o[0] + o.slice(1).toLowerCase()}
      </button>
    `).join("");
    document.querySelectorAll("[data-os]").forEach((b) => {
      b.onclick = () => {
        const o = b.getAttribute("data-os");
        if (o === "ALL") { state.osFilter = null; state.chipFilter = null; }
        else state.osFilter = state.osFilter === o ? null : o;
        render();
      };
    });

    const q = state.search.trim().toLowerCase();
    const visible = (state.chipFilter || state.osFilter || q ? devices : state.items).filter((i) => {
      if (state.chipFilter && i.chip !== state.chipFilter) return false;
      if (state.osFilter && i.os !== state.osFilter) return false;
      if (q && !`${i.sku} ${i.name} ${i.detail} ${i.chip} ${i.os}`.toLowerCase().includes(q)) return false;
      return true;
    });

    $("resultsList").innerHTML = visible.map((item) => {
      const ea = item.qty > 0 && item.amt > 0 ? `$${Math.round(item.amt / item.qty).toLocaleString()} ea` : "";
      const cls = item.chip;
      return `
        <div class="row-card ${item.verified ? `${cls} verified` : ""}">
          <div class="bar ${cls}"></div>
          <div class="chk" data-chk="${item.sku}">${item.verified ? "✓" : ""}</div>
          <div class="row-main">
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
              <strong>${item.sku}</strong>
              <span class="badge ${cls}">${item.chip}</span>
              ${!item.nonDevice ? `<a class="bb-link" href="https://www.bestbuy.ca/en-ca/product/${item.sku}" target="_blank" rel="noopener">Best Buy CA ↗</a>` : ""}
            </div>
            <div class="row-title">${item.name}</div>
            <div class="row-sub">${item.detail}</div>
          </div>
          <div class="row-right">
            <div style="font-weight:800;">Qty ${item.qty}</div>
            <div style="font-size:12px;">${ea}</div>
            ${item.retQty < 0 ? `<div style="font-size:11px; color:#ef4444;">Ret ${item.retQty} • Net ${item.netQty}</div>` : ""}
          </div>
        </div>
      `;
    }).join("") || `<div class="card" style="text-align:center; color:var(--muted);">No scan loaded yet — tap <strong>Scan Till Photo(s)</strong> above.</div>`;

    document.querySelectorAll("[data-chk]").forEach((c) => {
      c.onclick = () => {
        const sku = c.getAttribute("data-chk");
        state.items = state.items.map((it) => it.sku === sku ? { ...it, verified: !it.verified } : it);
        saveAndRender();
      };
    });
  }

  $("photoInput").onchange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    if (!state.apiKey) {
      $("settingsModal").classList.add("open");
      setStatus("Enter your Gemini API key in API Key settings to scan photos.");
      return;
    }
    const bySku = new Map();
    for (let i = 0; i < files.length; i++) {
      setStatus(`Scanning photo ${i + 1} of ${files.length}…`, (i + 0.3) / files.length);
      const rows = await sliceAndScanPhoto(files[i], state.apiKey);
      rows.forEach((r) => {
        const item = classifyRawRow(r);
        if (item.sku.length === 8 && (!bySku.has(item.sku) || item.amt > bySku.get(item.sku).amt)) {
          bySku.set(item.sku, item);
        }
      });
    }
    state.items = Array.from(bySku.values());
    setStatus(`Scanned ${state.items.filter((i) => !i.nonDevice).length} laptops.`);
    saveAndRender();
  };

  $("pasteBtn").onclick = () => $("pasteModal").classList.add("open");
  $("pasteCancel").onclick = () => $("pasteModal").classList.remove("open");
  $("pasteGo").onclick = () => {
    const lines = $("pasteArea").value.split(/\r?\n/);
    const bySku = new Map();
    for (const line of lines) {
      const m = line.match(/\b((?:19|20|17|18|16|99)\d{6})\b/);
      if (!m) continue;
      const sku = m[1];
      const rest = line.slice(line.indexOf(sku) + 8).trim();
      const qtyM = rest.match(/\b(\d{1,2})\s+([\d,]+)\b/);
      const item = classifyRawRow({
        sku,
        description: qtyM ? rest.slice(0, qtyM.index).trim() : rest,
        salesQty: qtyM ? Number(qtyM[1]) : 1,
        salesAmount: qtyM ? Number(qtyM[2].replace(/,/g, "")) : 0
      });
      bySku.set(sku, item);
    }
    state.items = Array.from(bySku.values());
    $("pasteModal").classList.remove("open");
    setStatus(`Parsed ${state.items.filter((i) => !i.nonDevice).length} laptops.`);
    saveAndRender();
  };

  $("skuBtn").onclick = () => {
    const sku = (prompt("Enter 8-digit Best Buy SKU:") || "").replace(/\D/g, "");
    if (sku.length !== 8) return;
    const item = classifyRawRow({ sku, description: "", salesQty: 1, salesAmount: 0 });
    state.items = [item, ...state.items.filter((i) => i.sku !== sku)];
    saveAndRender();
  };

  $("searchBox").oninput = (e) => { state.search = e.target.value; render(); };
  $("workspaceSel").onchange = (e) => { state.workspace = e.target.value; localStorage.setItem("wmj_ws", state.workspace); render(); };
  $("themeBtn").onclick = () => {
    state.dark = !state.dark;
    document.documentElement.classList.toggle("dark", state.dark);
    localStorage.setItem("wmj_dark", state.dark ? "1" : "0");
  };
  $("settingsBtn").onclick = () => { $("apiKeyInput").value = state.apiKey; $("settingsModal").classList.add("open"); };
  $("syncBtn").onclick = () => syncRemoteSkus(false);
  $("settingsCancel").onclick = () => $("settingsModal").classList.remove("open");
  $("settingsSave").onclick = () => {
    state.apiKey = $("apiKeyInput").value.trim();
    localStorage.setItem("wmj_key", state.apiKey);
    $("settingsModal").classList.remove("open");
    setStatus(state.apiKey ? "Gemini API key saved on this iPhone." : "API key cleared.");
  };
  $("exportBtn").onclick = async () => {
    const lines = state.items.map((i) => `${i.verified ? "[✓]" : "[ ]"} ${i.sku} | ${i.chip} | ${i.detail} | Qty ${i.qty} | ${i.name}`);
    const txt = lines.join("\n");
    if (navigator.share) await navigator.share({ title: "Wo Men Ji Summary", text: txt }).catch(() => {});
    else { await navigator.clipboard.writeText(txt).catch(() => {}); setStatus("Copied summary to clipboard."); }
  };

  render();
  syncRemoteSkus(true);
})();
