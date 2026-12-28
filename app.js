(() => {
  const DEFAULT_KEY = "";
  const REMOTE_SKUS_URL = "https://raw.githubusercontent.com/kousha96/womenji/main/skus.json";
  const MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3-flash-preview"];
  const SKUS = Object.assign({}, window.VERIFIED_SKUS || {}, JSON.parse(localStorage.getItem("wmj_remote_skus") || "{}"));

  const ACCENT_HEX = {
    INTEL: "var(--intel-ac)",
    AMD: "var(--amd-ac)",
    SNAPDRAGON: "var(--snap-ac)",
    APPLE: "var(--apple-ac)",
    MEDIATEK: "var(--mtk-ac)",
    UNKNOWN: "var(--unk-ac)"
  };

  const state = {
    items: JSON.parse(localStorage.getItem("wmj_items") || "[]"),
    history: JSON.parse(localStorage.getItem("wmj_history") || "[]"),
    activeTab: "SCAN",
    chipFilter: null,
    typeFilter: null,
    quickTag: null,
    search: "",
    workspace: localStorage.getItem("wmj_ws") || "INTEL",
    apiKey: localStorage.getItem("wmj_key") || DEFAULT_KEY,
    dark: localStorage.getItem("wmj_dark") === "1"
  };

  if (state.dark) document.documentElement.classList.add("dark");
  const wsEl = document.getElementById("workspaceSel");
  if (wsEl) wsEl.value = state.workspace;

  if ("serviceWorker" in navigator) {
    let swReloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!swReloading) { swReloading = true; window.location.reload(); }
    });
    navigator.serviceWorker.register("./sw.js").then((reg) => reg.update().catch(() => {})).catch(() => {});
  }

  const $ = (id) => document.getElementById(id);
  const hasCents = (v) => Math.abs(v - Math.round(v)) >= 0.005;
  const fmtPrice = (v) => {
    if (v == null || !isFinite(v)) return "$0";
    return hasCents(v)
      ? `$${v.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : `$${Math.round(v).toLocaleString("en-CA")}`;
  };
  const fmtWhole = (v) => `$${Math.round(v || 0).toLocaleString("en-CA")}`;

  const setStatus = (msg, pct = null) => {
    $("statusBar").textContent = msg;
    if (pct === null) {
      $("progWrap").style.display = "none";
    } else {
      $("progWrap").style.display = "block";
      $("progFill").style.width = `${Math.round(pct * 100)}%`;
    }
  };

  // Enrich cached items with latest catalog retail prices & specs on load
  state.items = state.items.map((it) => {
    const b = SKUS[it.sku];
    return (!it.nonDevice && b)
      ? { ...it, name: b.name, chip: b.chip, detail: b.detail, os: b.os, catalogPrice: b.price || it.catalogPrice || 0 }
      : it;
  });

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
        if (!prev || prev.detail !== r.detail || prev.name !== r.name || prev.chip !== r.chip || Math.abs((prev.price || 0) - (r.price || 0)) >= 0.005) {
          SKUS[r.sku] = r;
          remoteMap[r.sku] = r;
          added++;
        }
      }
      localStorage.setItem("wmj_remote_skus", JSON.stringify(remoteMap));
      if (added > 0) {
        state.items = state.items.map((it) => {
          const b = SKUS[it.sku];
          return (!it.nonDevice && b)
            ? { ...it, name: b.name, chip: b.chip, detail: b.detail, os: b.os, catalogPrice: b.price || it.catalogPrice || 0 }
            : it;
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

  function isDesktopItem(it) {
    if (it.nonDevice) return false;
    if ((it.deptClass || "").startsWith("0007")) return true;
    return /(\bIMAC\b|\bIMACM\d\b|\bMAC\s*MINI\b|\bMAC\s*STUDIO\b|\bDESKTOP\b|\bOMNIDESK\b|\bTOWER\b|\bIDEACENTRE\b|\bPREDATOR\s*ORION\b|\bPO6-\d+|\bGXI\d+|\bLCGS\b|\bTT\s*VIEW\b|\b90YA\d+|\b91CF\d+|\bM03-\d+)/i.test(`${it.name} ${it.rawDesc || ""}`);
  }
  function isOpenBoxItem(it) {
    if (it.nonDevice) return false;
    return /(\bOPEN[\s-]+BOX\b|\bOB\b)/i.test(`${it.name} ${it.rawDesc || ""}`);
  }
  function isCbPlusItem(it) {
    if (it.nonDevice || (it.os !== "CHROMEBOOK" && it.os !== "GOOGLEBOOK")) return false;
    return /(\bCHROMEBOOK\s+PLUS\b|\bGOOGLEBOOK\b|\bCORE\s*ULTRA\b|\bCORE\s*[357]\b|\bCORE\s*I[357]\b|\bN355\b|\bN305\b|\bKOMPANIO\s*(?:838|828|1200|1380|ULTRA)\b|\b14C-[A-Z]{2}\d+|\bCX1405CTA|\bCB51[456])/i.test(`${it.name} ${it.detail}`);
  }
  function isGaming(text) {
    return /(\bGAMING\b|\bRTX\b|GEFORCE|NITRO|ANV15|NL16|\bROG\b|ZEPHYRUS|STRIX|GA40\d|G61[45]|VECTOR|SWORD|STEALTH|CYBORG|KATANA|ALIENWARE|LDA1\d|OMEN|VICTUS|LEGION|\bLOQ\b|\bTUF\b|PREDATOR|RC7[123]|ALLY)/i.test(text);
  }
  function isEvo(it) {
    const text = `${it.name} ${it.detail}`;
    return /(\bEVO\b|\bCORE\s*ULTRA\b|\bULTRA\s*[3579]\b)/i.test(text);
  }
  function detectBrand(text) {
    const u = (text || "").toUpperCase();
    if (/ALIENWARE|\bLDA\d/.test(u)) return "Alienware";
    if (/DELL|\bL?D[XC]1\d/.test(u)) return "Dell";
    if (/ACER|\b(ANV15|NL16|AG1\d|SFA1\d|AL15|A315|CB3\d{2}|CW3\d{2}|R725T)/.test(u)) return "Acer";
    if (/\bHP\b|OMNIBOOK|\b(OB3|14C-|14A-|1[4567]-(?:FD|FC|EP|EM|CN|BU|HU|HZ|CT|CL))/.test(u)) return "HP";
    if (/ASUS|\b(GA40\d|G61[45]|FX\d{3}|RC7\d|UX\d{4}|X1[456]\d{2}|CX1\d{3}|CM1\d{3}|L1[45]\d{2}|ZEPHYRUS|STRIX|ZENBOOK|VIVOBOOK)/.test(u)) return "ASUS";
    if (/MSI|VECTOR|STEALTH|KATANA|SWORD|\b(B14V|B2HW|A16HX)/.test(u)) return "MSI";
    if (/LENOVO|YOGA|IDEAPAD|THINKPAD|LEGION|\bLOQ\b|\b8[23][A-Z0-9]{2}00/.test(u)) return "Lenovo";
    if (/MACBOOK|APPLE|IMAC|MAC MINI|\b(MBP|MBA|MBN)\b/.test(u)) return "Apple";
    if (/MICROSOFT|SURFACE|SRFC/.test(u)) return "Microsoft";
    if (/THERMALTAKE|TT VIEW|LCGS|\bI14[67]0/.test(u)) return "Thermaltake";
    if (/CYBERPOWER|CYPP|\bGXI\d/.test(u)) return "CyberPowerPC";
    return "Other";
  }
  function intelTier(text) {
    const u = text.toUpperCase();
    let m = u.match(/CORE\s*ULTRA\s*([3579])/);
    if (m) return `Ultra ${m[1]}`;
    m = u.match(/\bULTRA\s*([3579])\b/);
    if (m) return `Ultra ${m[1]}`;
    m = u.match(/\b(?:CORE\s*)?I([3579])[-\s]?\d{4,5}/);
    if (m) return `i${m[1]}`;
    m = u.match(/\bCORE\s*([3579])[\s-]+N?\d{3}/);
    if (m) return `Core ${m[1]}`;
    m = u.match(/\bCORE\s*([3579])\b/);
    if (m) return `Core ${m[1]}`;
    if (/\bN(?:50|95|97|100|150|200|250|300|305)\b/.test(u)) return "N Processor";
    if (u.includes("CELERON")) return "Celeron";
    return "Intel (Other)";
  }
  function intelSeries(text) {
    const u = text.toUpperCase();
    const m = u.match(/CORE\s*ULTRA\s*[3579][\s-]*([123])\d{2}/);
    if (m) return `Series ${m[1]}`;
    if (/CORE\s*ULTRA|\bULTRA\s*[3579]\b/.test(u)) {
      if (/\bSERIES\s*3\b/.test(u)) return "Series 3";
      if (/\bSERIES\s*2\b/.test(u)) return "Series 2";
      if (/\bSERIES\s*1\b/.test(u)) return "Series 1";
    }
    return null;
  }
  function displayUnitPrice(item) {
    const tillEach = item.qty > 0 && item.amt > 0 ? item.amt / item.qty : null;
    const catPrice = item.catalogPrice && item.catalogPrice > 0 ? Number(item.catalogPrice) : null;
    if (tillEach != null && catPrice != null && hasCents(catPrice) && Math.abs(catPrice - tillEach) <= 1.05) {
      return catPrice;
    }
    return tillEach ?? catPrice;
  }
  function effectiveSales(item) {
    if (item.qty <= 0) return 0;
    if (item.amt > 0) return item.amt;
    const catPrice = item.catalogPrice && item.catalogPrice > 0 ? Number(item.catalogPrice) : null;
    return catPrice != null ? catPrice * item.qty : 0;
  }

  function classifyRawRow(r) {
    const sku = String(r.sku || "").replace(/\D/g, "");
    const desc = (r.description || r.rawDescription || "").trim();
    const deptClass = String(r.deptClass || "").trim();
    const upper = desc.toUpperCase();
    const isPlan = sku.startsWith("1772") || sku.startsWith("185984") || /(BBP|BBPPD|BBPR|EBP|PROTECTION|WARRANTY|DSKTP LS|MAC MP)/i.test(upper);
    const isFin = sku.startsWith("9998") || sku.startsWith("9999") || /FINANCING/i.test(upper);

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

    if (isFin) return { sku, rawDesc: desc, deptClass, name: desc || `Financing ${sku}`, chip: "FINANCING", detail: "Financing Plan", os: "OTHER", qty, amt, retQty, retAmt, netQty, netAmt, gm: Number(r.salesGm || 0), verified: false, nonDevice: true };
    if (isPlan) return { sku, rawDesc: desc, deptClass, name: desc || `Protection Plan ${sku}`, chip: "PROTECTION_PLAN", detail: "BBP / BBPPD", os: "OTHER", qty, amt, retQty, retAmt, netQty, netAmt, gm: Number(r.salesGm || 0), verified: false, nonDevice: true };

    const baked = resolveSkuOrHeal(sku, desc);
    if (baked) {
      return {
        sku: baked.sku, rawDesc: desc, deptClass, name: baked.name, model: baked.model || "",
        chip: baked.chip, detail: baked.detail, os: baked.os, catalogPrice: baked.price || 0,
        qty, amt, retQty, retAmt, netQty, netAmt, gm: Number(r.salesGm || 0), verified: false, nonDevice: false
      };
    }

    let chip = "UNKNOWN", detail = "Needs Spec Check", os = deptClass === "0015/0001" ? "CHROMEBOOK" : "WINDOWS";
    if (/\b(MBP|MBA|MBN|MACBOOK|IMAC|IMACM\d|MAC\s*MINI)\b/i.test(upper)) {
      chip = "APPLE";
      const mChip = upper.match(/\b(M[1-9](?:\s+(?:PRO|MAX|ULTRA))?|A18\s*PRO)\b/i);
      detail = upper.includes("MBN") ? "Apple A18 Pro" : (mChip ? `Apple ${mChip[1]}` : "Apple Silicon (Check Best Buy CA)");
      os = "MACBOOK";
    }
    else if (/RYZEN|ATHLON|\bR[3579]\s+\d{4}/i.test(upper)) { chip = "AMD"; detail = "AMD Ryzen (Check Best Buy CA)"; }
    else if (/INTEL|CI[3579]|CORE\s*ULTRA/i.test(upper)) { chip = "INTEL"; detail = "Intel (Check Best Buy CA)"; }
    else if (/SNAPDRAGON|QUALCOMM/i.test(upper)) { chip = "SNAPDRAGON"; detail = "Snapdragon (Check Best Buy CA)"; }
    else if (/MEDIATEK|KOMPANIO/i.test(upper)) { chip = "MEDIATEK"; detail = "MediaTek (Check Best Buy CA)"; os = "CHROMEBOOK"; }
    else if (/RTX\s*SPARK/i.test(upper)) { chip = "OTHER"; detail = "NVIDIA RTX Spark N1X"; }
    return { sku, rawDesc: desc, deptClass, name: desc || `Best Buy SKU ${sku}`, chip, detail, os, catalogPrice: 0, qty, amt, retQty, retAmt, netQty, netAmt, gm: Number(r.salesGm || 0), verified: false, nonDevice: false };
  }

  async function callVisionSlice(b64, apiKey, prompt) {
    for (const model of MODELS) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: "image/jpeg", data: b64 } }] }],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 8192,
              responseMimeType: "application/json",
              ...(model === "gemini-3-flash-preview" ? { thinkingConfig: { thinkingBudget: 0 } } : {})
            }
          })
        });
        if (!res.ok) continue;
        const data = await res.json();
        const txt = (data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought && p.text).pop()?.text;
        if (!txt) continue;
        const cleaned = txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1);
        const rows = JSON.parse(cleaned).rows;
        if (Array.isArray(rows) && rows.length > 0) return rows;
      } catch (_) {}
    }
    return null;
  }

  async function sliceAndScanPhoto(file, apiKey) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    const encodeSlice = (y0, sh) => {
      canvas.width = w; canvas.height = sh;
      ctx.drawImage(bmp, 0, y0 * (bmp.height / h), bmp.width, sh * (bmp.height / h), 0, 0, w, sh);
      return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
    };

    const prompt = `Extract EVERY visible product row from this Best Buy Canada report image as strict JSON (no markdown).
Ignore summary/total lines from "rows".
CRITICAL RULES:
1. Keep every row strictly on its own horizontal line. NEVER mix a SKU, description, or dollar amount from an adjacent row.
2. Ignore any row that is visibly cut in half at the very top or bottom edge of the crop.
3. deptClass is Column 1 (e.g. "0007/0001", "0007/0005", "0015/0001", "0015/0009"). Read it carefully — "0007/..." identifies Desktops/iMacs/Mac minis and "0015/0001" identifies Chromebooks & plans.
4. sku is Column 2 (exact 8 digits, usually starting with 19, 20, 17, 18, 16, or 99).
5. Transcribe "description" literally as printed on the report. Do NOT guess or invent processor names.
6. All dollar amounts must be whole integers without commas.
Return {"rows":[{"deptClass":"0015/0001","sku":"19922392","description":"Acer R725T-89NW","salesQty":1,"salesAmount":350,"salesGm":2,"returnQty":0,"returnAmount":0,"netQty":1,"netAmount":350}]}`;

    try {
      if (h >= 900) {
        const s1 = encodeSlice(0, Math.round(h * 0.58));
        const s2 = encodeSlice(Math.round(h * 0.42), h - Math.round(h * 0.42));
        let [r1, r2] = await Promise.all([callVisionSlice(s1, apiKey, prompt), callVisionSlice(s2, apiKey, prompt)]);
        if (!r1) r1 = await callVisionSlice(s1, apiKey, prompt);
        if (!r2) r2 = await callVisionSlice(s2, apiKey, prompt);
        if (r1 && r2) return [...r1, ...r2];
      }
      const full = encodeSlice(0, h);
      return (await callVisionSlice(full, apiKey, prompt)) || [];
    } finally {
      bmp.close();
    }
  }

  async function lookupUnknownViaGoogle(item, apiKey) {
    try {
      const prompt = `Find the exact Best Buy Canada product listing for Web Code / SKU "${item.sku}" (till description: "${item.rawDesc || item.name}"). Return ONLY strict JSON: {"title":"exact product title","processor":"exact processor e.g. Intel Core Ultra 7 255HX","price":0.0}. If unconfirmed, return {"title":"","processor":"","price":0.0}.`;
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0, maxOutputTokens: 512 }
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      const txt = (data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought && p.text).pop()?.text;
      if (!txt) return null;
      const obj = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1));
      if (!obj.title || obj.title.length < 6) return null;
      const combined = `${obj.title} ${obj.processor || ""}`.toUpperCase();
      let chip = item.chip;
      if (/APPLE|MACBOOK|IMAC|MAC MINI|\bM[1-9]\b|A18\s*PRO/.test(combined)) chip = "APPLE";
      else if (/INTEL|CORE\s*ULTRA|CORE\s*[3579]|CORE\s*I[3579]|CELERON|PENTIUM|\bN\d{2,3}\b/.test(combined)) chip = "INTEL";
      else if (/AMD|RYZEN|ATHLON/.test(combined)) chip = "AMD";
      else if (/SNAPDRAGON|QUALCOMM/.test(combined)) chip = "SNAPDRAGON";
      else if (/MEDIATEK|KOMPANIO/.test(combined)) chip = "MEDIATEK";
      let os = item.os;
      if (/CHROMEBOOK/.test(combined)) os = "CHROMEBOOK";
      else if (/GOOGLEBOOK/.test(combined)) os = "GOOGLEBOOK";
      else if (chip === "APPLE") os = "MACBOOK";
      else if (chip !== "UNKNOWN") os = "WINDOWS";
      const detail = obj.processor || item.detail;
      const price = Number(obj.price) || item.catalogPrice || 0;
      if (chip !== "UNKNOWN" && detail && !detail.includes("Check Best Buy")) {
        const learned = { sku: item.sku, name: obj.title, model: item.rawDesc || "", chip, detail, os, price };
        SKUS[item.sku] = learned;
        const remoteMap = JSON.parse(localStorage.getItem("wmj_remote_skus") || "{}");
        remoteMap[item.sku] = learned;
        localStorage.setItem("wmj_remote_skus", JSON.stringify(remoteMap));
      }
      return { ...item, name: obj.title, chip, detail, os, catalogPrice: price };
    } catch (_) {
      return null;
    }
  }

  function renderIntelCard(devices) {
    const intelDevs = devices.filter((d) => d.chip === "INTEL");
    if (!intelDevs.length) return "";
    const units = intelDevs.reduce((a, b) => a + Math.max(0, b.qty), 0);
    const gross = intelDevs.reduce((a, b) => a + effectiveSales(b), 0);
    const asp = units ? gross / units : 0;
    const gaming = intelDevs.filter((d) => isGaming(`${d.name} ${d.detail}`)).reduce((a, b) => a + Math.max(0, b.qty), 0);
    const evo = intelDevs.filter((d) => isEvo(d)).reduce((a, b) => a + Math.max(0, b.qty), 0);
    const tiers = {};
    const byBrand = {};
    let cbDollars = 0;
    let gbDollars = 0;
    const cbTiers = {};
    let cbUnits = 0;
    const gbBrands = {};
    const gbTiers = {};
    let gbUnits = 0;
    intelDevs.forEach((d) => {
      const u = Math.max(0, d.qty);
      if (u <= 0) return;
      const t = intelTier(`${d.detail} ${d.name}`);
      tiers[t] = (tiers[t] || 0) + u;
      if (d.os === "CHROMEBOOK") {
        cbUnits += u;
        cbTiers[t] = (cbTiers[t] || 0) + u;
        cbDollars += effectiveSales(d);
      } else if (d.os === "GOOGLEBOOK") {
        gbUnits += u;
        gbDollars += effectiveSales(d);
        const br = detectBrand(`${d.name} ${d.model}`);
        gbBrands[br] = (gbBrands[br] || 0) + u;
        gbTiers[t] = (gbTiers[t] || 0) + u;
      } else {
        const br = detectBrand(`${d.name} ${d.model}`);
        if (!byBrand[br]) byBrand[br] = { units: 0, dollars: 0, series: {}, tiers: {}, gaming: 0, evo: 0 };
        byBrand[br].units += u;
        byBrand[br].dollars += effectiveSales(d);
        byBrand[br].tiers[t] = (byBrand[br].tiers[t] || 0) + u;
        const ser = intelSeries(`${d.detail} ${d.name}`);
        if (ser) byBrand[br].series[ser] = (byBrand[br].series[ser] || 0) + u;
        if (isGaming(`${d.name} ${d.detail}`)) byBrand[br].gaming += u;
        if (isEvo(d)) byBrand[br].evo += u;
      }
    });
    const maxBr = Math.max(1, ...Object.values(byBrand).map((v) => v.units), cbUnits, gbUnits);
    const brandHtml = Object.entries(byBrand).sort((a, b) => b[1].units - a[1].units).map(([br, info]) => {
      const chips = [
        ...Object.entries(info.series).sort().map(([s, c]) => `<span class="brand-pill">${s}: ${c}</span>`),
        ...Object.entries(info.tiers).sort((a, b) => b[1] - a[1]).map(([t, c]) => `<span class="brand-pill">${t}: ${c}</span>`),
        ...(info.gaming > 0 ? [`<span class="brand-pill">Gaming: ${info.gaming}</span>`] : []),
        ...(info.evo > 0 ? [`<span class="brand-pill">EVO: ${info.evo}</span>`] : [])
      ].join("");
      const pct = Math.max(4, Math.round((info.units / maxBr) * 100));
      return `<div class="sub-row" data-qtag="BRAND:${br}" data-qchip="INTEL"><div style="display:flex; justify-content:space-between; font-weight:700; font-size:13px;"><span>${br} — ${info.units}</span><span>${fmtWhole(Math.round(info.dollars))}</span></div><div class="mini-bar"><div style="width:${pct}%; background:${ACCENT_HEX.INTEL};"></div></div><div style="margin-top:4px;">${chips}</div></div>`;
    }).join("");
    const cbHtml = cbUnits > 0 ? `<div class="sub-row" data-qtag="BRAND:Chromebook" data-qchip="INTEL"><div style="display:flex; justify-content:space-between; font-weight:700; font-size:13px;"><span>Chromebook — ${cbUnits}</span><span>${fmtWhole(Math.round(cbDollars))}</span></div><div class="mini-bar"><div style="width:${Math.max(4, Math.round((cbUnits / maxBr) * 100))}%; background:${ACCENT_HEX.INTEL};"></div></div><div style="margin-top:4px;">${Object.entries(cbTiers).sort((a, b) => b[1] - a[1]).map(([t, c]) => `<span class="brand-pill">${t}: ${c}</span>`).join("")}</div></div>` : "";
    const gbHtml = gbUnits > 0 ? `<div class="sub-row" data-qtag="BRAND:Googlebook" data-qchip="INTEL"><div style="display:flex; justify-content:space-between; font-weight:700; font-size:13px;"><span>Googlebook — ${gbUnits}</span><span>${fmtWhole(Math.round(gbDollars))}</span></div><div class="mini-bar"><div style="width:${Math.max(4, Math.round((gbUnits / maxBr) * 100))}%; background:${ACCENT_HEX.INTEL};"></div></div><div style="margin-top:4px;">${Object.entries(gbBrands).sort((a, b) => b[1] - a[1]).map(([br, c]) => `<span class="brand-pill">${br}: ${c}</span>`).join("")}${Object.entries(gbTiers).sort((a, b) => b[1] - a[1]).map(([t, c]) => `<span class="brand-pill">${t}: ${c}</span>`).join("")}</div></div>` : "";
    return `
      <div class="card INTEL">
        <div style="display:flex; justify-content:space-between; font-weight:800; align-items:center;">
          <span>Intel Summary &amp; Tally</span><span class="badge INTEL">${units} sold</span>
        </div>
        <div class="tally-grid">
          <div class="kpi"><div class="k">Gross Sales</div><div class="v">${fmtWhole(Math.round(gross))}</div></div>
          <div class="kpi"><div class="k">ASP</div><div class="v">${fmtPrice(asp)}</div></div>
          <div class="kpi" style="cursor:pointer;" data-qtag="GAMING" data-qchip="INTEL"><div class="k">Gaming</div><div class="v">${gaming}</div></div>
          <div class="kpi" style="cursor:pointer;" data-qtag="EVO" data-qchip="INTEL"><div class="k">EVO</div><div class="v">${evo}</div></div>
        </div>
        <div style="font-size:11px; font-weight:700; opacity:0.8; margin-top:4px;">By Brand (tap to filter)</div>
        ${brandHtml}
        ${cbHtml}
        ${gbHtml}
      </div>
    `;
  }

  function renderGoogleCard(devices, compact = false) {
    const gDevs = devices.filter((d) => d.os === "CHROMEBOOK" || d.os === "GOOGLEBOOK");
    if (!gDevs.length && compact) return "";
    if (!gDevs.length) return `<div class="card MEDIATEK"><strong>Chromebook &amp; Googlebook</strong><div style="font-size:12px; margin-top:6px;">No Chromebook or Googlebook SKUs in this scan.</div></div>`;
    const cbDevs = gDevs.filter((d) => d.os === "CHROMEBOOK");
    const gbDevs = gDevs.filter((d) => d.os === "GOOGLEBOOK");
    const sumQ = (arr) => arr.reduce((a, b) => a + Math.max(0, b.qty), 0);
    const sumR = (arr) => arr.reduce((a, b) => a + (b.retQty || 0), 0);
    const sumN = (arr) => arr.reduce((a, b) => a + (b.netQty || 0), 0);
    const sumND = (arr) => arr.reduce((a, b) => a + (b.netAmt || 0), 0);
    const totalSold = sumQ(gDevs);
    const gross = gDevs.reduce((a, b) => a + Math.max(0, b.amt), 0);
    const netD = sumND(gDevs);
    const cbPlus = gDevs.filter((d) => isCbPlusItem(d)).reduce((a, b) => a + Math.max(0, b.qty), 0);

    const byVendor = {};
    const byCpu = {};
    gDevs.forEach((d) => {
      const u = Math.max(0, d.qty);
      byVendor[d.chip] = (byVendor[d.chip] || 0) + u;
      const cpu = d.detail || d.chip;
      if (!byCpu[cpu]) byCpu[cpu] = { chip: d.chip, sold: 0, net: 0, netAmt: 0 };
      byCpu[cpu].sold += u;
      byCpu[cpu].net += d.netQty || 0;
      byCpu[cpu].netAmt += d.netAmt || 0;
    });
    const vendorEntries = Object.entries(byVendor).sort((a, b) => b[1] - a[1]);
    const cpuEntries = Object.entries(byCpu).sort((a, b) => b[1].sold - a[1].sold);
    const maxCpu = Math.max(1, ...cpuEntries.map(([, v]) => v.sold));

    return `
      <div class="card MEDIATEK">
        <div style="display:flex; justify-content:space-between; font-weight:800;">
          <span>Chromebook &amp; Googlebook</span><span>${totalSold} sold (Net ${sumN(gDevs)})</span>
        </div>
        <div class="sub-row" data-qtype="CHROMEBOOK">
          <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:700;">
            <span>Chromebooks</span>
            <span>Sale ${sumQ(cbDevs)} • Ret ${sumR(cbDevs)} • Net ${sumN(cbDevs)} (${fmtWhole(sumND(cbDevs))})</span>
          </div>
        </div>
        ${(!compact || gbDevs.length) ? `
          <div class="sub-row" data-qtype="GOOGLEBOOK">
            <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:700;">
              <span>Googlebooks</span>
              <span>Sale ${sumQ(gbDevs)} • Ret ${sumR(gbDevs)} • Net ${sumN(gbDevs)} (${fmtWhole(sumND(gbDevs))})</span>
            </div>
          </div>
        ` : ""}
        ${!compact ? `
          <div class="tally-grid">
            <div class="kpi"><div class="k">Gross</div><div class="v">${fmtWhole(gross)}</div></div>
            <div class="kpi"><div class="k">Net Rev</div><div class="v">${fmtWhole(netD)}</div></div>
            <div class="kpi"><div class="k">ASP</div><div class="v">${fmtPrice(totalSold ? gross / totalSold : 0)}</div></div>
          </div>
        ` : ""}
        <div style="font-size:11px; font-weight:700; margin-top:8px;">By Chip Vendor ${cbPlus ? `• <span style="cursor:pointer; text-decoration:underline;" data-qtag="CB_PLUS">CB Plus: ${cbPlus}</span>` : ""}</div>
        <div class="strip-bar" style="margin-top:4px;">
          ${vendorEntries.filter(([, u]) => u > 0).map(([c, u]) => `<div style="flex:${u}; background:${ACCENT_HEX[c] || "var(--mtk-ac)"};"></div>`).join("")}
        </div>
        <div>
          ${vendorEntries.map(([c, u]) => {
            const pct = totalSold ? Math.round((u * 100) / totalSold) : 0;
            return `<span class="brand-pill ${c}" style="cursor:pointer;" data-qchip="${c}" data-qtype="CHROMEBOOK">${c}: ${u} (${pct}%)</span>`;
          }).join("")}
        </div>
        <div style="font-size:11px; font-weight:700; margin-top:8px;">By Exact Processor</div>
        ${cpuEntries.map(([cpu, info]) => `
          <div class="sub-row" data-qtag="CPU:${cpu}">
            <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:600; align-items:center; gap:6px;">
              <span style="display:flex; align-items:center; gap:6px;"><span class="cpu-dot" style="background:${ACCENT_HEX[info.chip] || "var(--mtk-ac)"};"></span>${cpu}</span>
              <span>${info.sold} sold • ${fmtWhole(info.netAmt)}</span>
            </div>
            <div class="mini-bar"><div style="width:${Math.round((info.sold * 100) / maxCpu)}%; background:${ACCENT_HEX[info.chip] || "var(--mtk-ac)"};"></div></div>
          </div>
        `).join("")}
      </div>
    `;
  }

  function renderAppleCard(devices) {
    const aDevs = devices.filter((d) => d.chip === "APPLE" || d.os === "MACBOOK");
    if (!aDevs.length) return `<div class="card APPLE"><strong>Apple Lineup &amp; Silicon</strong><div style="font-size:12px; margin-top:6px;">No Apple SKUs in this scan.</div></div>`;
    const totalSold = aDevs.reduce((a, b) => a + Math.max(0, b.qty), 0);
    const gross = aDevs.reduce((a, b) => a + Math.max(0, b.amt), 0);
    const netD = aDevs.reduce((a, b) => a + (b.netAmt || 0), 0);
    const desktops = aDevs.filter((d) => isDesktopItem(d)).reduce((a, b) => a + Math.max(0, b.qty), 0);
    const cats = {};
    const chips = {};
    aDevs.forEach((d) => {
      const u = `${d.name} ${d.rawDesc || ""}`.toUpperCase();
      const cat = u.includes("IMAC") ? "iMac" : u.includes("MAC MINI") ? "Mac mini" : (u.includes("MBP") || u.includes("MACBOOK PRO")) ? "MacBook Pro" : (u.includes("MBA") || u.includes("MACBOOK AIR")) ? "MacBook Air" : (u.includes("MBN") || u.includes("MACBOOK NEO")) ? "MacBook Neo" : "Apple Device";
      if (!cats[cat]) cats[cat] = { sold: 0, ret: 0, net: 0, netAmt: 0 };
      cats[cat].sold += Math.max(0, d.qty);
      cats[cat].ret += d.retQty || 0;
      cats[cat].net += d.netQty || 0;
      cats[cat].netAmt += d.netAmt || 0;
      const chip = d.detail || "Apple Silicon";
      chips[chip] = (chips[chip] || 0) + Math.max(0, d.qty);
    });
    return `
      <div class="card APPLE">
        <div style="display:flex; justify-content:space-between; font-weight:800;">
          <span>Apple Lineup &amp; Silicon</span><span>${totalSold} sold${desktops ? ` (${desktops} desktops)` : ""}</span>
        </div>
        <div class="tally-grid">
          <div class="kpi"><div class="k">Gross</div><div class="v">${fmtWhole(gross)}</div></div>
          <div class="kpi"><div class="k">Net Rev</div><div class="v">${fmtWhole(netD)}</div></div>
          <div class="kpi"><div class="k">ASP</div><div class="v">${fmtPrice(totalSold ? gross / totalSold : 0)}</div></div>
        </div>
        ${Object.entries(cats).map(([cat, st]) => `
          <div class="sub-row" data-qchip="APPLE">
            <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:700;">
              <span>${cat}</span>
              <span>Sale ${st.sold} • Ret ${st.ret} • Net ${st.net} (${fmtWhole(st.netAmt)})</span>
            </div>
          </div>
        `).join("")}
        <div style="margin-top:8px;">
          ${Object.entries(chips).sort((a, b) => b[1] - a[1]).map(([c, u]) => `<span class="brand-pill" style="cursor:pointer;" data-qtag="CPU:${c}" data-qchip="APPLE">${c}: ${u}</span>`).join("")}
        </div>
      </div>
    `;
  }

  function setTab(tab) {
    state.activeTab = tab;
    $("tabScan").classList.toggle("hidden", tab !== "SCAN");
    $("tabResults").classList.toggle("hidden", tab !== "RESULTS");
    $("tabSummary").classList.toggle("hidden", tab !== "SUMMARY");
    $("tabSaved").classList.toggle("hidden", tab !== "SAVED");
    document.querySelectorAll("[data-nav]").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-nav") === tab);
    });
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function saveAndRender(label = "Scan") {
    localStorage.setItem("wmj_items", JSON.stringify(state.items));
    if (state.items.length) {
      const devUnits = state.items.filter((i) => !i.nonDevice).reduce((a, b) => a + Math.max(0, b.qty), 0);
      const entry = {
        id: String(Date.now()),
        label: `${label} • ${new Date().toLocaleDateString()}`,
        units: devUnits,
        items: state.items
      };
      state.history = [entry, ...state.history.filter((h) => h.id !== entry.id)].slice(0, 15);
      localStorage.setItem("wmj_history", JSON.stringify(state.history));
    }
    render();
  }

  function render() {
    const devices = state.items.filter((i) => !i.nonDevice);
    const totalUnits = devices.reduce((a, b) => a + Math.max(0, b.qty), 0);
    const counts = { INTEL: 0, AMD: 0, SNAPDRAGON: 0, APPLE: 0, MEDIATEK: 0 };
    devices.forEach((d) => { if (counts[d.chip] !== undefined) counts[d.chip] += Math.max(0, d.qty); });

    if (totalUnits > 0) {
      $("stripBar").style.display = "flex";
      $("stripBar").innerHTML = Object.entries(counts)
        .filter(([, u]) => u > 0)
        .map(([k, u]) => `<div style="flex:${u}; background:${ACCENT_HEX[k]};"></div>`)
        .join("");
    } else {
      $("stripBar").style.display = "none";
    }

    $("strip").innerHTML = [
      ["INTEL", "Intel"], ["AMD", "AMD"], ["SNAPDRAGON", "Snap"], ["APPLE", "Apple"], ["MEDIATEK", "MTK"]
    ].map(([k, lbl]) => {
      const pct = totalUnits ? Math.round((counts[k] * 100) / totalUnits) : 0;
      return `
        <div class="pill-stat ${k}" data-chip="${k}" style="${state.chipFilter === k ? "outline:2px solid var(--fg);" : ""}">
          <span class="lbl">${lbl}</span>
          <span class="num">${counts[k]}</span>
          ${totalUnits ? `<span class="pct">${pct}%</span>` : ""}
        </div>
      `;
    }).join("");

    document.querySelectorAll("[data-chip]").forEach((el) => {
      el.onclick = () => {
        const c = el.getAttribute("data-chip");
        state.chipFilter = state.chipFilter === c ? null : c;
        render();
      };
    });

    let tallyHtml = "";
    if (devices.length) {
      if (state.workspace === "ALL") {
        const plans = state.items.filter((i) => i.chip === "PROTECTION_PLAN").reduce((a, b) => a + Math.max(0, b.qty), 0);
        const attach = totalUnits ? ((plans / totalUnits) * 100).toFixed(1) : "0.0";
        const gross = devices.reduce((a, b) => a + Math.max(0, b.amt), 0);
        const desktops = devices.filter((d) => isDesktopItem(d)).reduce((a, b) => a + Math.max(0, b.qty), 0);
        tallyHtml += `
          <div class="card">
            <div style="display:flex; justify-content:space-between; font-weight:800;">
              <span>Store Executive Overview</span><span>${totalUnits} devices</span>
            </div>
            <div class="tally-grid">
              <div class="kpi"><div class="k">Store Gross</div><div class="v">${fmtWhole(gross)}</div></div>
              <div class="kpi"><div class="k">Store ASP</div><div class="v">${fmtPrice(totalUnits ? gross / totalUnits : 0)}</div></div>
              <div class="kpi"><div class="k">BBP Attach</div><div class="v">${attach}% (${plans})</div></div>
            </div>
            <div style="font-size:12px; color:var(--muted);">Laptops: ${totalUnits - desktops} • Desktops (0007): ${desktops}</div>
          </div>
        `;
        tallyHtml += renderIntelCard(devices) + renderGoogleCard(devices, false) + renderAppleCard(devices);
      } else if (state.workspace === "GOOGLE") {
        tallyHtml = renderGoogleCard(devices, false);
      } else if (state.workspace === "APPLE") {
        tallyHtml = renderAppleCard(devices);
      } else {
        tallyHtml = renderIntelCard(devices) + renderGoogleCard(devices, true);
      }
    }
    $("tallyWrap").innerHTML = tallyHtml || `<div class="card" style="text-align:center; color:var(--muted);">Scan a till report first to view Summary &amp; Tally.</div>`;

    document.querySelectorAll("[data-qtag],[data-qchip],[data-qtype]").forEach((el) => {
      el.onclick = () => {
        const qt = el.getAttribute("data-qtag") || null;
        const qc = el.getAttribute("data-qchip") || null;
        const qy = el.getAttribute("data-qtype") || null;
        if (state.quickTag === qt && state.chipFilter === qc && state.typeFilter === qy) {
          state.quickTag = null; state.chipFilter = null; state.typeFilter = null;
        } else {
          state.quickTag = qt; state.chipFilter = qc; state.typeFilter = qy;
        }
        setTab("RESULTS");
        render();
      };
    });

    const typeList = [
      ["ALL", `All (${totalUnits})`],
      ["CHROMEBOOK", "Chromebook"],
      ["GOOGLEBOOK", "Googlebook"],
      ["WINDOWS", "Windows"],
      ["MACBOOK", "MacBook"],
      ["DESKTOP", `Desktop (${devices.filter((d) => isDesktopItem(d)).reduce((a, b) => a + Math.max(0, b.qty), 0)})`]
    ];
    $("filterBar").innerHTML = typeList.map(([o, lbl]) => `
      <button class="btn ${((o === "ALL" && !state.typeFilter && !state.chipFilter && !state.quickTag) || state.typeFilter === o) ? "btn-primary" : ""}" data-type="${o}" type="button">
        ${lbl}
      </button>
    `).join("") + (state.quickTag ? `<button class="btn btn-primary" id="clearQuickBtn" type="button">${state.quickTag.replace(/^(CPU|TIER):/, "")} ✕</button>` : "");

    document.querySelectorAll("[data-type]").forEach((b) => {
      b.onclick = () => {
        const o = b.getAttribute("data-type");
        if (o === "ALL") { state.typeFilter = null; state.chipFilter = null; state.quickTag = null; }
        else state.typeFilter = state.typeFilter === o ? null : o;
        render();
      };
    });
    if ($("clearQuickBtn")) {
      $("clearQuickBtn").onclick = () => { state.quickTag = null; state.chipFilter = null; state.typeFilter = null; render(); };
    }

    const q = state.search.trim().toLowerCase();
    const hasFilter = Boolean(state.chipFilter || state.typeFilter || state.quickTag || q);
    const visible = (hasFilter ? devices : state.items).filter((i) => {
      if (state.workspace === "INTEL" && (i.qty || 0) <= 0) return false;
      if (state.chipFilter && i.chip !== state.chipFilter) return false;
      if (state.typeFilter === "DESKTOP" && !isDesktopItem(i)) return false;
      else if (state.typeFilter === "WINDOWS" && (i.os !== "WINDOWS" || isDesktopItem(i))) return false;
      else if (state.typeFilter === "MACBOOK" && (i.os !== "MACBOOK" || isDesktopItem(i))) return false;
      else if (state.typeFilter && !["DESKTOP", "WINDOWS", "MACBOOK"].includes(state.typeFilter) && i.os !== state.typeFilter) return false;
      if (state.quickTag) {
        if (state.quickTag === "GAMING" && !isGaming(`${i.name} ${i.detail}`)) return false;
        else if (state.quickTag === "EVO" && !isEvo(i)) return false;
        else if (state.quickTag === "CB_PLUS" && !isCbPlusItem(i)) return false;
        else if (state.quickTag === "BRAND:Chromebook" && !(i.chip === "INTEL" && i.os === "CHROMEBOOK")) return false;
        else if (state.quickTag === "BRAND:Googlebook" && !(i.chip === "INTEL" && i.os === "GOOGLEBOOK")) return false;
        else if (state.quickTag.startsWith("BRAND:") && (detectBrand(`${i.name} ${i.model}`) !== state.quickTag.slice(6) || i.os === "CHROMEBOOK" || i.os === "GOOGLEBOOK")) return false;
        else if (state.quickTag.startsWith("TIER:") && intelTier(`${i.detail} ${i.name}`) !== state.quickTag.slice(5)) return false;
        else if (state.quickTag.startsWith("CPU:") && (i.detail || "") !== state.quickTag.slice(4)) return false;
      }
      if (q && !`${i.sku} ${i.name} ${i.detail} ${i.chip} ${i.os} ${isDesktopItem(i) ? "desktop" : "laptop"}`.toLowerCase().includes(q)) return false;
      return true;
    });

    $("resultsList").innerHTML = visible.map((item) => {
      const unitP = !item.nonDevice ? displayUnitPrice(item) : (item.qty > 0 && item.amt > 0 ? item.amt / item.qty : null);
      const ea = unitP && unitP > 0 ? `${fmtPrice(unitP)} ea` : "";
      const tot = item.qty > 1 && item.amt > 0 ? `${fmtWhole(item.amt)} tot` : "";
      const cls = item.chip;
      const desk = isDesktopItem(item);
      const cbPlus = isCbPlusItem(item);
      const ob = isOpenBoxItem(item);
      return `
        <div class="row-card ${item.verified ? `${cls} verified` : ""}">
          <div class="bar ${cls}"></div>
          <div class="chk" data-chk="${item.sku}">${item.verified ? "✓" : ""}</div>
          <div class="row-main">
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
              <strong>${item.sku}</strong>
              <span class="badge ${cls}">${item.chip}</span>
              ${desk ? `<span class="badge UNKNOWN">Desktop</span>` : ""}
              ${cbPlus ? `<span class="badge MEDIATEK">CB Plus</span>` : ""}
              ${ob ? `<span class="badge AMD">Open Box</span>` : ""}
              ${!item.nonDevice ? `<a class="bb-link" href="https://www.bestbuy.ca/en-ca/product/${item.sku}" target="_blank" rel="noopener">Best Buy CA ↗</a>` : ""}
            </div>
            <div class="row-title">${item.name}</div>
            <div class="row-sub"><span class="cpu-dot" style="background:${ACCENT_HEX[cls] || "var(--unk-ac)"};"></span>${item.detail}</div>
          </div>
          <div class="row-right">
            <div style="font-weight:800;">Qty ${item.qty}</div>
            <div style="font-size:12px; font-weight:700;">${ea}</div>
            ${tot ? `<div style="font-size:11px; color:var(--muted);">${tot}</div>` : ""}
            ${(state.workspace !== "INTEL" && item.retQty < 0) ? `<div style="font-size:11px; color:#ef4444;">Ret ${item.retQty} • Net ${item.netQty}</div>` : ""}
          </div>
        </div>
      `;
    }).join("") || `<div class="card" style="text-align:center; color:var(--muted);">No matching SKUs — tap <strong>Scan Till Photo(s)</strong> above or clear filters.</div>`;

    document.querySelectorAll("[data-chk]").forEach((c) => {
      c.onclick = () => {
        const sku = c.getAttribute("data-chk");
        state.items = state.items.map((it) => it.sku === sku ? { ...it, verified: !it.verified } : it);
        saveAndRender();
      };
    });

    $("savedList").innerHTML = state.history.length
      ? state.history.map((h) => `
        <div class="row-card" style="cursor:pointer;" data-load-hist="${h.id}">
          <div class="row-main">
            <div class="row-title">${h.label}</div>
            <div class="row-sub">${h.units} devices</div>
          </div>
          <button class="btn" data-del-hist="${h.id}" type="button">Delete</button>
        </div>
      `).join("")
      : `<div class="card" style="text-align:center; color:var(--muted);">No saved scans yet.</div>`;

    document.querySelectorAll("[data-load-hist]").forEach((el) => {
      el.onclick = (e) => {
        if (e.target && e.target.hasAttribute("data-del-hist")) return;
        const hit = state.history.find((h) => h.id === el.getAttribute("data-load-hist"));
        if (hit) { state.items = hit.items; setTab("RESULTS"); render(); }
      };
    });
    document.querySelectorAll("[data-del-hist]").forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute("data-del-hist");
        state.history = state.history.filter((h) => h.id !== id);
        localStorage.setItem("wmj_history", JSON.stringify(state.history));
        render();
      };
    });
    setTab(state.activeTab);
    if ($("settingsBtn")) {
      $("settingsBtn").textContent = state.apiKey ? "⚙️ AI Vision: On" : "⚙️ AI Vision: Off";
    }
    if ($("lastScanBanner")) {
      if (devices.length > 0) {
        $("lastScanBanner").classList.remove("hidden");
        $("lastScanSub").textContent = `${totalUnits} units across ${devices.length} SKUs`;
      } else {
        $("lastScanBanner").classList.add("hidden");
      }
    }
  }

  async function handlePhotoFiles(files) {
    if (!files.length) return;
    if (!state.apiKey) {
      $("settingsModal").classList.add("open");
      setStatus("Enter your Gemini API key in AI Vision settings to scan photos.");
      return;
    }
    setStatus(`Scanning ${files.length} photo(s) in parallel…`, 0.1);
    let done = 0;
    const allRowArrays = await Promise.all(files.map(async (f) => {
      const rows = await sliceAndScanPhoto(f, state.apiKey);
      done++;
      setStatus(`Read ${done}/${files.length} photo(s)…`, 0.1 + (done / files.length) * 0.65);
      return rows;
    }));
    const bySku = new Map();
    for (const rows of allRowArrays) {
      for (const r of rows) {
        const item = classifyRawRow(r);
        if (item.sku.length === 8 && (!bySku.has(item.sku) || item.amt > bySku.get(item.sku).amt)) {
          bySku.set(item.sku, item);
        }
      }
    }
    let items = Array.from(bySku.values());
    const unknowns = items.filter((i) => !i.nonDevice && (i.chip === "UNKNOWN" || (i.detail || "").includes("Check Best Buy")));
    if (unknowns.length > 0) {
      setStatus(`Verifying ${unknowns.length} SKU(s) via Google Search…`, 0.85);
      const looked = await Promise.all(unknowns.slice(0, 25).map((u) => lookupUnknownViaGoogle(u, state.apiKey)));
      const byLooked = new Map(looked.filter(Boolean).map((x) => [x.sku, x]));
      items = items.map((it) => byLooked.get(it.sku) || it);
    }
    state.items = items;
    const devs = state.items.filter((i) => !i.nonDevice);
    setStatus(`Scanned ${devs.length} devices.`);
    saveAndRender(files.length > 1 ? `AI Vision (${files.length} Photos)` : "AI Vision Scan");
    setTab("RESULTS");
  }

  $("photoInput").onchange = (e) => handlePhotoFiles(Array.from(e.target.files || []));
  if ($("cameraInput")) $("cameraInput").onchange = (e) => handlePhotoFiles(Array.from(e.target.files || []));
  if ($("lastScanBanner")) $("lastScanBanner").onclick = () => setTab("RESULTS");
  if ($("csvImportInput")) {
    $("csvImportInput").onchange = async (e) => {
      const f = (e.target.files || [])[0];
      if (!f) return;
      $("pasteArea").value = await f.text();
      $("pasteGo").click();
    };
  }

  $("pasteBtn").onclick = () => $("pasteModal").classList.add("open");
  $("pasteCancel").onclick = () => $("pasteModal").classList.remove("open");
  $("pasteGo").onclick = () => {
    const lines = $("pasteArea").value.split(/\r?\n/);
    const bySku = new Map();
    for (const line of lines) {
      if (/\b(LAPTOPS\s+TOTAL|COMPUTERS\s+TOTAL|STORE\s+TOTAL)\b/i.test(line)) continue;
      const deptM = line.match(/\b(\d{4}\/\d{4})\b/);
      const m = line.match(/\b((?:19|20|17|18|16|99)\d{6})\b/);
      if (!m) continue;
      const sku = m[1];
      const rest = line.slice(line.indexOf(sku) + 8).trim();
      const qtyM = rest.match(/\b(\d{1,2})\s+([\d,]+(?:\.\d{2})?)\b/);
      const item = classifyRawRow({
        deptClass: deptM ? deptM[1] : "",
        sku,
        description: qtyM ? rest.slice(0, qtyM.index).trim() : rest,
        salesQty: qtyM ? Number(qtyM[1]) : 1,
        salesAmount: qtyM ? Number(qtyM[2].replace(/,/g, "")) : 0
      });
      bySku.set(sku, item);
    }
    state.items = Array.from(bySku.values());
    $("pasteModal").classList.remove("open");
    setStatus(`Parsed ${state.items.filter((i) => !i.nonDevice).length} devices.`);
    saveAndRender("Pasted Text");
    setTab("RESULTS");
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
  $("csvBtn").onclick = async () => {
    const cell = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const rows = ["SKU,Type,FormFactor,Brand,Chip,Processor,ProductName,SalesQty,UnitPrice,GrossSales,ReturnQty,NetQty,NetRevenue,Verified"];
    for (const i of state.items) {
      const up = displayUnitPrice(i);
      rows.push([
        cell(i.sku), cell(i.os), cell(i.nonDevice ? "Plan/Financing" : (isDesktopItem(i) ? "Desktop" : "Laptop")),
        cell(i.nonDevice ? "" : detectBrand(i.name)), cell(i.chip), cell(i.detail), cell(i.name),
        i.qty, up ? up.toFixed(2) : "", i.amt, i.retQty || 0, i.netQty || i.qty, i.netAmt || i.amt, Boolean(i.verified)
      ].join(","));
    }
    const csv = rows.join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "WoMenJi-Report.csv";
    a.click();
    setStatus("Downloaded WoMenJi-Report.csv");
  };
  $("exportBtn").onclick = async () => {
    const lines = state.items.map((i) => {
      const up = !i.nonDevice ? displayUnitPrice(i) : null;
      return `${i.verified ? "[✓]" : "[ ]"} ${i.sku} | ${i.chip} | ${i.detail} | Qty ${i.qty}${up ? ` | ${fmtPrice(up)} ea` : ""} | ${i.name}`;
    });
    const txt = lines.join("\n");
    if (navigator.share) await navigator.share({ title: "Wo Men Ji Summary", text: txt }).catch(() => {});
    else { await navigator.clipboard.writeText(txt).catch(() => {}); setStatus("Copied summary to clipboard."); }
  };

  document.querySelectorAll("[data-nav]").forEach((b) => {
    b.onclick = () => setTab(b.getAttribute("data-nav"));
  });

  render();
  syncRemoteSkus(true);
})();
