(() => {
  if (window.__TRADE_LENS_JS_BOT__) {
    alert("Trade Lens বট আগেই চালু আছে!");
    return;
  }
  window.__TRADE_LENS_JS_BOT__ = true;

  const LS_LICENSE = "tl_user_license_verified";
  const LS_KEY = "tl_user_gemini_api_key";
  const MODEL_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
  const VERIFY_URL = "https://generativelanguage.googleapis.com/v1beta/models";

  let isLicensed = localStorage.getItem(LS_LICENSE) === "true";
  let apiKey = (localStorage.getItem(LS_KEY) || "").trim();
  let autoClickEnabled = true;
  let isExpanded = !isLicensed || !apiKey;
  let selectedTimeframe = "30s";
  let selectedTradeCount = 1;
  let currentStep = !isLicensed ? "LICENSE" : !apiKey ? "API" : "TIMEFRAME"; // LICENSE | API | TIMEFRAME | COUNT | SCANNING
  let holdUntilMs = 0;
  let lastOutcomeSig = "";
  let lastOutcomeAt = 0;
  let isScanning = false;

  // --- 1 to 99 License Key Validator ---
  function verifyLicenseKey(raw) {
    const cleaned = (raw || "").trim();
    if (!/^\d{1,2}$/.test(cleaned)) return false;
    const num = Number(cleaned);
    return Number.isInteger(num) && num >= 1 && num <= 99;
  }

  // --- Bengali Voice (TTS) ---
  function speakBn(text) {
    try {
      if (!("speechSynthesis" in window) || !text) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "bn-BD";
      u.rate = 1.0;
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }

  // --- Enhanced Quotex DOM & Trade Button Detection ---
  function findTradeButtons() {
    const selectors = [
      'button',
      '[role="button"]',
      '.deal-buttons__button',
      '.section-deal__button',
      '[class*="button-call"]',
      '[class*="button-put"]',
      '[class*="call"]',
      '[class*="put"]',
      '[class*="buy"]',
      '[class*="sell"]'
    ].join(",");

    const candidates = [...document.querySelectorAll(selectors)];
    let buyBtn = null;
    let sellBtn = null;

    for (const el of candidates) {
      if (el.closest("#tl-bot-root")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 32 || r.height < 24 || r.bottom < 0 || r.top > window.innerHeight) continue;

      const txt = (el.innerText || el.textContent || "").trim().toLowerCase();
      const cls = (el.className || "").toString().toLowerCase();
      const aria = (el.getAttribute("aria-label") || "").toLowerCase();
      const bg = (window.getComputedStyle(el).backgroundColor || "").toLowerCase();

      const isGreen = bg.includes("15, 175, 89") || bg.includes("16, 185, 129") || bg.includes("0, 128, 0") || cls.includes("green") || cls.includes("success");
      const isRed = bg.includes("219, 70, 53") || bg.includes("239, 68, 68") || bg.includes("255, 0, 0") || cls.includes("red") || cls.includes("danger");

      if (!buyBtn && (/\b(up|buy|call|higher)\b/.test(txt) || cls.includes("call") || cls.includes("buy") || aria.includes("up") || aria.includes("call") || isGreen)) {
        buyBtn = el;
      } else if (!sellBtn && (/\b(down|sell|put|lower)\b/.test(txt) || cls.includes("put") || cls.includes("sell") || aria.includes("down") || aria.includes("put") || isRed)) {
        sellBtn = el;
      }
    }
    return { buyBtn, sellBtn };
  }

  function isQuotexChartVisible() {
    const canvases = [...document.querySelectorAll("canvas")];
    const hasChartCanvas = canvases.some((c) => {
      const r = c.getBoundingClientRect();
      return r.width >= 140 && r.height >= 110;
    });
    const { buyBtn, sellBtn } = findTradeButtons();
    return hasChartCanvas || (!!buyBtn && !!sellBtn);
  }

  function extractMarketInfo() {
    const text = document.body ? document.body.innerText : "";
    const pairMatch = text.match(/\b([A-Z]{3}\/[A-Z]{3}(?:\s*\(OTC\))?)\b/i);
    const payoutMatch = text.match(/\b(\d{2})%/);
    return {
      asset: pairMatch ? pairMatch[1].toUpperCase() : "Quotex Market",
      payout: payoutMatch ? Number(payoutMatch[1]) : 85
    };
  }

  function clickTradeButton(isBuy, count) {
    const { buyBtn, sellBtn } = findTradeButtons();
    const target = isBuy ? buyBtn : sellBtn;
    if (!target) {
      speakBn("বাই বা সেল বাটন খুঁজে পাওয়া যায়নি।");
      return false;
    }

    for (let i = 0; i < count; i++) {
      setTimeout(() => {
        const rect = target.getBoundingClientRect();
        const clientX = rect.left + rect.width / 2;
        const clientY = rect.top + rect.height / 2;
        const opts = {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX,
          clientY
        };
        try {
          target.dispatchEvent(new PointerEvent("pointerdown", opts));
          target.dispatchEvent(new MouseEvent("mousedown", opts));
          target.click();
          target.dispatchEvent(new MouseEvent("mouseup", opts));
          target.dispatchEvent(new PointerEvent("pointerup", opts));
        } catch (_) {
          target.click();
        }
      }, i * 250);
    }
    return true;
  }

  // --- Capture Live Quotex Chart Canvas ---
  function captureChartBase64() {
    try {
      const canvases = [...document.querySelectorAll("canvas")]
        .map((c) => ({ c, r: c.getBoundingClientRect() }))
        .filter((x) => x.r.width >= 140 && x.r.height >= 110)
        .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height);
      if (!canvases.length) return null;
      const src = canvases[0].c;
      const tmp = document.createElement("canvas");
      tmp.width = Math.min(src.width || 900, 1024);
      tmp.height = Math.min(src.height || 500, 720);
      const ctx = tmp.getContext("2d");
      ctx.fillStyle = "#1c1f2d";
      ctx.fillRect(0, 0, tmp.width, tmp.height);
      ctx.drawImage(src, 0, 0, tmp.width, tmp.height);
      return tmp.toDataURL("image/jpeg", 0.85).split(",")[1];
    } catch (_) {
      return null;
    }
  }

  // --- Gemini API Key Verify & Live Analysis ---
  async function verifyApiKey(rawKey) {
    const cleaned = rawKey.trim();
    if (!cleaned || cleaned.length < 20) {
      return { ok: false, msg: "সঠিক API Key দিন।" };
    }
    try {
      const res = await fetch(VERIFY_URL, { headers: { "x-goog-api-key": cleaned } });
      if (res.ok) {
        apiKey = cleaned;
        localStorage.setItem(LS_KEY, cleaned);
        return { ok: true, msg: "API Key কনফার্ম হয়েছে! সিস্টেম চালু।" };
      }
      return { ok: false, msg: `API Key সঠিক নয় (${res.status})।` };
    } catch (_) {
      return { ok: false, msg: "নেটওয়ার্ক সমস্যা হয়েছে।" };
    }
  }

  async function analyzeLiveChartWithGemini(tf) {
    if (!apiKey) return { error: "NO_API" };
    if (!isQuotexChartVisible()) return { status: "NO_CHART" };

    const info = extractMarketInfo();
    const imgB64 = captureChartBase64();
    const prompt = `
You are Trade Lens Quotex Analyst. Analyze the live Quotex chart (${info.asset}, Payout ${info.payout}%, Selected Timeframe: ${tf}).
1) Always provide a decisive trading direction: choose "CALL" (UP/BUY) or "PUT" (DOWN/SELL) based on momentum, candle bodies, wicks, and support/resistance.
2) Use "NO_TRADE_RISKY" ONLY if the screen is completely blank.
Respond ONLY with valid JSON:
{"status":"SIGNAL","recommendation":"CALL"|"PUT","isMarketRisky":false,"confidence":92,"explanation":"Short Bengali reason"}
    `.trim();

    const parts = [{ text: prompt }];
    if (imgB64) {
      parts.push({ inline_data: { mime_type: "image/jpeg", data: imgB64 } });
    }

    const res = await fetch(MODEL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { temperature: 0.25, responseMimeType: "application/json" }
      })
    });

    if (res.status === 401 || res.status === 403) {
      return { error: "INVALID_API" };
    }
    if (!res.ok) throw new Error("API " + res.status);
    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const parsed = JSON.parse(rawText.replace(/```json|```/g, "").trim());
    const rec = (parsed.recommendation || "CALL").toUpperCase();
    const risky = parsed.isMarketRisky === true && rec.includes("NO_TRADE");
    if (risky) return { status: "RISKY", explanation: parsed.explanation };
    return {
      status: "SIGNAL",
      direction: rec.includes("PUT") || rec.includes("DOWN") || rec.includes("SELL") ? "PUT" : "CALL",
      asset: info.asset,
      confidence: parsed.confidence || 92,
      explanation: parsed.explanation || ""
    };
  }

  // --- Laser Scan Sweep Animation ---
  function setLaserScan(active) {
    let overlay = document.getElementById("tl-laser-scan");
    if (!active) {
      if (overlay) overlay.remove();
      return;
    }
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.id = "tl-laser-scan";
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483645;pointer-events:none;background:rgba(0,229,255,0.06);overflow:hidden;";
    const beam = document.createElement("div");
    beam.style.cssText = "position:absolute;left:0;right:0;height:4px;background:linear-gradient(90deg,transparent,#00e5ff,#a855f7,transparent);box-shadow:0 0 24px 6px rgba(0,229,255,0.8);animation:tlSweep 1.1s ease-in-out infinite alternate;";
    overlay.appendChild(beam);
    document.body.appendChild(overlay);
  }

  // --- Centered Profit / Loss Circle Popup ---
  function showResultPopup(isWin, amountStr) {
    const old = document.getElementById("tl-result-circle");
    if (old) old.remove();
    const wrap = document.createElement("div");
    wrap.id = "tl-result-circle";
    const bg = isWin ? "linear-gradient(135deg,#059669,#10b981)" : "linear-gradient(135deg,#991b1b,#ef4444)";
    wrap.style.cssText = `position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:2147483647;width:170px;height:170px;border-radius:50%;background:${bg};border:3px solid #fff;box-shadow:0 0 36px rgba(0,0,0,0.65);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;font-family:sans-serif;text-align:center;pointer-events:none;`;
    wrap.innerHTML = `
      <div style="font-size:12px;font-weight:800;opacity:0.95">${isWin ? "✓ প্রফিট" : "✕ লস"}</div>
      <div style="font-size:26px;font-weight:900;margin:4px 0">${isWin ? "+" + amountStr + " $" : "0.00 $"}</div>
      <div style="font-size:11px;font-weight:700">${isWin ? "ট্রেড উইন হয়েছে 🎉" : "২০ সেকেন্ড হোল্ড ⏳"}</div>
    `;
    document.body.appendChild(wrap);
    setTimeout(() => { if (wrap.parentNode) wrap.remove(); }, isWin ? 4200 : 5500);
  }

  // --- Watch Quotex RESULT (P/L) Popup ---
  setInterval(() => {
    if (!isLicensed) return;
    const txt = document.body ? document.body.innerText : "";
    const upper = txt.toUpperCase();
    const cues = ["RESULT (P/L)", "SONUÇ", "RESULTADO", "RÉSULTAT", "ফলাফল"];
    let snippet = "";
    for (const c of cues) {
      const idx = upper.indexOf(c);
      if (idx >= 0) {
        snippet = txt.slice(idx, idx + 90);
        break;
      }
    }
    if (!snippet) return;
    const winM = snippet.match(/\+\s*(\d+(?:[.,]\d{1,2})?)\s*\$/) || snippet.match(/\$\s*\+?\s*(\d+(?:[.,]\d{1,2})?)/);
    const zeroM = /(?:^|\s|\n)0(?:[.,]0{1,2})?\s*\$|\$\s*0(?:[.,]0{1,2})?(?:\s|$)/.test(snippet);
    let isWin = null, amt = "0.00";
    if (winM && parseFloat(winM[1].replace(",", ".")) > 0) {
      isWin = true;
      amt = parseFloat(winM[1].replace(",", ".")).toFixed(2);
    } else if (zeroM) {
      isWin = false;
    }
    if (isWin === null) return;

    const sig = `${isWin}:${amt}`;
    const now = Date.now();
    if (sig === lastOutcomeSig && now - lastOutcomeAt < 6500) return;
    lastOutcomeSig = sig;
    lastOutcomeAt = now;

    if (isWin) {
      holdUntilMs = 0;
      showResultPopup(true, amt);
      speakBn(`প্রফিট হয়েছে, প্লাস ${amt} ডলার।`);
    } else {
      holdUntilMs = now + 20000;
      showResultPopup(false, "0.00");
      speakBn("লস হয়েছে, আমরা কিছুক্ষণ অপেক্ষা করি।");
    }
    renderUI();
  }, 900);

  // --- UI Styles + Root ---
  const style = document.createElement("style");
  style.textContent = `
    @keyframes tlSweep { from { top: 8%; } to { top: 92%; } }
    @keyframes tlPulseGlow { 0%,100% { box-shadow: 0 0 18px rgba(0,229,255,0.55); } 50% { box-shadow: 0 0 28px rgba(168,85,247,0.85); } }
    #tl-bot-root * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
  `;
  document.head.appendChild(style);

  const root = document.createElement("div");
  root.id = "tl-bot-root";
  root.style.cssText = "position:fixed;top:76px;left:14px;z-index:2147483646;user-select:none;touch-action:none;";
  document.body.appendChild(root);

  // --- Full Mobile & Desktop Draggable Support ---
  let isDragging = false;
  let hasMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let boxStartLeft = 14;
  let boxStartTop = 76;

  function onDragStart(clientX, clientY, target) {
    if (target.closest("input, button, select, textarea")) return;
    isDragging = true;
    hasMoved = false;
    dragStartX = clientX;
    dragStartY = clientY;
    const rect = root.getBoundingClientRect();
    boxStartLeft = rect.left;
    boxStartTop = rect.top;
  }

  function onDragMove(clientX, clientY) {
    if (!isDragging) return;
    const dx = clientX - dragStartX;
    const dy = clientY - dragStartY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      hasMoved = true;
    }
    const maxLeft = Math.max(8, window.innerWidth - root.offsetWidth - 8);
    const maxTop = Math.max(8, window.innerHeight - root.offsetHeight - 8);
    const nextLeft = Math.min(maxLeft, Math.max(8, boxStartLeft + dx));
    const nextTop = Math.min(maxTop, Math.max(8, boxStartTop + dy));
    root.style.left = nextLeft + "px";
    root.style.top = nextTop + "px";
  }

  function onDragEnd() {
    if (!isDragging) return;
    isDragging = false;
    setTimeout(() => { hasMoved = false; }, 60);
  }

  root.addEventListener("mousedown", (e) => onDragStart(e.clientX, e.clientY, e.target));
  window.addEventListener("mousemove", (e) => onDragMove(e.clientX, e.clientY));
  window.addEventListener("mouseup", onDragEnd);

  root.addEventListener("touchstart", (e) => {
    if (e.touches.length === 1) {
      onDragStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
    }
  }, { passive: true });

  window.addEventListener("touchmove", (e) => {
    if (isDragging && e.touches.length === 1) {
      onDragMove(e.touches[0].clientX, e.touches[0].clientY);
    }
  }, { passive: true });

  window.addEventListener("touchend", onDragEnd);

  function remainingHoldSec() {
    return Math.max(0, Math.ceil((holdUntilMs - Date.now()) / 1000));
  }

  function renderUI() {
    const holdSec = remainingHoldSec();
    const chartOk = isQuotexChartVisible();

    // --- 1. Distinct License Lock Dashboard (1 - 99) ---
    if (!isLicensed) {
      root.innerHTML = `
        <div style="width:292px;background:linear-gradient(155deg,#130926,#090d1a 60%,#1a0b2e);border:2px solid #a855f7;border-radius:20px;padding:15px;color:#fff;box-shadow:0 14px 38px rgba(168,85,247,0.45);cursor:move;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
            <div style="display:flex;align-items:center;gap:8px;">
              <div style="width:34px;height:34px;border-radius:10px;background:linear-gradient(135deg,#a855f7,#ec4899);display:grid;place-items:center;font-size:17px;">🔐</div>
              <div>
                <div style="font-size:13px;font-weight:900;letter-spacing:0.4px;color:#f3e8ff;">TRADE LENS VIP</div>
                <div style="font-size:10px;color:#c084fc;font-weight:700;">LICENSE ACTIVATION GATE</div>
              </div>
            </div>
            <span style="font-size:10px;padding:3px 8px;border-radius:999px;background:rgba(239,68,68,0.2);border:1px solid #ef4444;color:#fca5a5;font-weight:800;">LOCKED</span>
          </div>

          <div style="background:rgba(255,255,255,0.04);border:1px solid rgba(192,132,252,0.28);border-radius:12px;padding:10px;margin-bottom:10px;">
            <div style="font-size:11.5px;font-weight:800;color:#e9d5ff;margin-bottom:6px;">লাইসেন্স কী (1 - 99) দিন:</div>
            <input id="tl-lic-input" type="password" inputmode="numeric" maxlength="2" placeholder="1 থেকে 99 এর মধ্যে কী লিখুন..." style="width:100%;padding:9px 10px;border-radius:9px;border:1.5px solid #7e22ce;background:#070412;color:#fff;font-size:13px;font-weight:800;text-align:center;letter-spacing:2px;margin-bottom:8px;" />
            <button id="tl-lic-btn" style="width:100%;padding:10px;border:none;border-radius:10px;background:linear-gradient(90deg,#9333ea,#ec4899);color:#fff;font-weight:900;font-size:12px;cursor:pointer;box-shadow:0 4px 15px rgba(236,72,153,0.4);">🔓 সিস্টেম আনলক করুন</button>
            <div id="tl-lic-msg" style="font-size:10.5px;color:#fda4af;text-align:center;margin-top:6px;font-weight:700;"></div>
          </div>

          <div style="font-size:10px;color:#94a3b8;text-align:center;">বৈধ লাইসেন্স কী ছাড়া বট অ্যাক্টিভ হবে না</div>
        </div>
      `;

      const licInput = root.querySelector("#tl-lic-input");
      const licBtn = root.querySelector("#tl-lic-btn");
      const licMsg = root.querySelector("#tl-lic-msg");

      const handleUnlock = () => {
        if (verifyLicenseKey(licInput.value)) {
          isLicensed = true;
          localStorage.setItem(LS_LICENSE, "true");
          currentStep = apiKey ? "TIMEFRAME" : "API";
          speakBn("লাইসেন্স কী কনফার্ম হয়েছে। বট আনলক হয়েছে।");
          renderUI();
        } else {
          licMsg.textContent = "❌ ভুল লাইসেন্স কী! 1 থেকে 99 এর মধ্যে দিন।";
          speakBn("ভুল লাইসেন্স কী। আবার চেষ্টা করুন।");
        }
      };

      licBtn.onclick = handleUnlock;
      licInput.onkeydown = (e) => { if (e.key === "Enter") handleUnlock(); };
      return;
    }

    // --- 2. Floating Draggable Orb (Minimized) ---
    if (!isExpanded) {
      root.innerHTML = `
        <div id="tl-orb" style="width:74px;height:74px;border-radius:50%;cursor:grab;background:radial-gradient(circle,#1e1b4b,#090d16);border:2.5px solid ${holdSec > 0 ? "#ef4444" : chartOk ? "#00e5ff" : "#f59e0b"};animation:tlPulseGlow 2.5s infinite;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;text-align:center;padding:4px;">
          ${holdSec > 0
            ? `<div style="font-size:15px;font-weight:900;color:#fca5a5">${holdSec}s</div><div style="font-size:8px;font-weight:700;color:#fde68a">অপেক্ষা করি</div>`
            : `<div style="font-size:18px">⚡</div><div style="font-size:9px;font-weight:900;color:#67e8f9">TRADE LENS</div><div style="font-size:7px;color:#34d399;font-weight:800">ACTIVE</div>`
          }
        </div>
      `;
      root.querySelector("#tl-orb").onclick = () => {
        if (hasMoved) return;
        if (remainingHoldSec() > 0) {
          speakBn(`লস হয়েছে, আমরা কিছুক্ষণ অপেক্ষা করি, আরও ${remainingHoldSec()} সেকেন্ড বাকি।`);
          return;
        }
        currentStep = apiKey ? "TIMEFRAME" : "API";
        isExpanded = true;
        renderUI();
      };
      return;
    }

    // --- 3. Expanded Active Bot Dashboard ---
    let bodyHtml = "";
    if (!apiKey || currentStep === "API") {
      bodyHtml = `
        <div style="font-size:12px;font-weight:700;color:#67e8f9;margin-bottom:6px">🔑 আপনার Gemini API Key দিন</div>
        <input id="tl-api-input" type="password" placeholder="AIza..." value="${apiKey}" style="width:100%;padding:8px 9px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#fff;font-size:11.5px;margin-bottom:6px;" />
        <button id="tl-api-save" style="width:100%;padding:9px;border:none;border-radius:8px;background:linear-gradient(90deg,#06b6d4,#10b981);color:#020617;font-weight:900;font-size:11.5px;cursor:pointer;">✓ API কনফার্ম ও System ON</button>
        <div id="tl-api-msg" style="font-size:10px;color:#fbbf24;margin-top:5px;"></div>
      `;
    } else if (currentStep === "SCANNING") {
      bodyHtml = `
        <div style="text-align:center;padding:12px 0">
          <div style="font-size:13.5px;font-weight:900;color:#22d3ee">মার্কেট স্ক্যানিং চলছে...</div>
          <div style="font-size:10.5px;color:#94a3b8;margin-top:4px">লাইভ চার্ট ও Gemini AI বিশ্লেষণ হচ্ছে</div>
        </div>
      `;
    } else if (currentStep === "COUNT") {
      bodyHtml = `
        <div style="font-size:12.5px;font-weight:800;color:#c084fc;text-align:center">ট্রেড সংখ্যা নির্ধারণ (${selectedTimeframe})</div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:8px">
          ${[1, 2, 3, 5].map((c) => `<button class="tl-cnt" data-c="${c}" style="padding:10px 0;border:1px solid #4c1d95;border-radius:8px;background:#1e1b4b;color:#e9d5ff;font-weight:900;font-size:12px;cursor:pointer">${c}টি</button>`).join("")}
        </div>
        <button id="tl-back-tf" style="width:100%;margin-top:8px;padding:6px;border:none;border-radius:7px;background:#1e293b;color:#94a3b8;font-size:10px;font-weight:700;cursor:pointer;">← সময়সীমা পরিবর্তন</button>
      `;
    } else {
      bodyHtml = `
        <div style="font-size:12.5px;font-weight:800;color:#22d3ee;text-align:center">সময়সীমা নির্বাচন করুন</div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-top:8px">
          ${["10s", "20s", "30s", "1m"].map((t) => `<button class="tl-tf" data-t="${t}" style="padding:9px 0;border:1px solid ${selectedTimeframe === t ? "#67e8f9" : "#334155"};border-radius:8px;background:${selectedTimeframe === t ? "#06b6d4" : "#1e293b"};color:${selectedTimeframe === t ? "#020617" : "#67e8f9"};font-weight:900;font-size:11.5px;cursor:pointer">${t}</button>`).join("")}
        </div>
        <button id="tl-quick-scan" style="width:100%;margin-top:8px;padding:8px;border:none;border-radius:8px;background:linear-gradient(90deg,#0284c7,#7c3aed);color:#fff;font-size:11px;font-weight:800;cursor:pointer;">⚡ সরাসরি সিগন্যাল ও ট্রেড (${selectedTimeframe} • ${selectedTradeCount}টি)</button>
      `;
    }

    root.innerHTML = `
      <div style="width:282px;background:rgba(10,14,26,0.97);border:1.5px solid #22d3ee;border-radius:16px;padding:11px;color:#fff;box-shadow:0 10px 30px rgba(0,0,0,0.65);cursor:move;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span style="font-size:12.5px;font-weight:900;color:#67e8f9;">⚡ ট্রেড লেন্স বট</span>
          <div style="display:flex;gap:6px;align-items:center">
            <span style="font-size:9px;padding:2px 6px;border-radius:6px;background:${chartOk ? "rgba(16,185,129,0.2)" : "rgba(245,158,11,0.2)"};color:${chartOk ? "#34d399" : "#fbbf24"};font-weight:700">${chartOk ? "চার্ট 🟢" : "রেডি 🟡"}</span>
            <button id="tl-min" style="background:#1e293b;border:none;border-radius:6px;padding:2px 6px;color:#fff;cursor:pointer;font-size:11px">➖</button>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;background:#111827;padding:5px 8px;border-radius:8px;margin-bottom:8px;font-size:10px">
          <span id="tl-auto-toggle" style="cursor:pointer;font-weight:700">অটো ক্লিক: <b style="color:${autoClickEnabled ? "#34d399" : "#f87171"}">${autoClickEnabled ? "ON ⚡" : "OFF ⏸️"}</b></span>
          <div style="display:flex;gap:8px;align-items:center;">
            <span id="tl-edit-api" style="cursor:pointer;color:#67e8f9;font-weight:700">🔑 API</span>
            <span id="tl-lock-btn" style="cursor:pointer;color:#c084fc;font-weight:700">🔒 লক</span>
          </div>
        </div>
        ${bodyHtml}
      </div>
    `;

    root.querySelector("#tl-min").onclick = () => { isExpanded = false; renderUI(); };
    root.querySelector("#tl-auto-toggle").onclick = () => { autoClickEnabled = !autoClickEnabled; renderUI(); };
    root.querySelector("#tl-edit-api").onclick = () => { currentStep = "API"; renderUI(); };
    root.querySelector("#tl-lock-btn").onclick = () => {
      isLicensed = false;
      localStorage.removeItem(LS_LICENSE);
      currentStep = "LICENSE";
      renderUI();
    };

    const saveBtn = root.querySelector("#tl-api-save");
    if (saveBtn) {
      saveBtn.onclick = async () => {
        const val = root.querySelector("#tl-api-input").value;
        const msgEl = root.querySelector("#tl-api-msg");
        msgEl.textContent = "যাচাই হচ্ছে...";
        const res = await verifyApiKey(val);
        msgEl.textContent = res.msg;
        if (res.ok) {
          speakBn(res.msg);
          currentStep = "TIMEFRAME";
          renderUI();
        }
      };
    }

    const backTfBtn = root.querySelector("#tl-back-tf");
    if (backTfBtn) {
      backTfBtn.onclick = () => { currentStep = "TIMEFRAME"; renderUI(); };
    }

    async function runSignalExecution(tradeCount) {
      if (isScanning) return;
      if (remainingHoldSec() > 0) {
        speakBn(`লস হয়েছে, আমরা কিছুক্ষণ অপেক্ষা করি, আরও ${remainingHoldSec()} সেকেন্ড বাকি।`);
        return;
      }
      selectedTradeCount = tradeCount;
      isScanning = true;
      currentStep = "SCANNING";
      renderUI();
      setLaserScan(true);
      speakBn(`${selectedTradeCount}টি ট্রেড নিশ্চিত। চার্ট অ্যানালাইসিস চলছে।`);

      try {
        const [res] = await Promise.all([
          analyzeLiveChartWithGemini(selectedTimeframe),
          new Promise((r) => setTimeout(r, 1100))
        ]);
        if (res.error === "INVALID_API") {
          currentStep = "API";
          speakBn("আপনার API Key সঠিক নয়। নতুন API Key দিন।");
        } else if (res.status === "NO_CHART") {
          currentStep = "TIMEFRAME";
          speakBn("কোটেক্স চার্ট বা বাটন পাওয়া যাচ্ছে না।");
        } else if (res.status === "RISKY") {
          currentStep = "TIMEFRAME";
          isExpanded = false;
          speakBn("মার্কেট ঝুঁকিপূর্ণ, আপাতত ট্রেড না নেওয়াই ভালো।");
        } else {
          const isCall = res.direction === "CALL";
          isExpanded = false;
          currentStep = "TIMEFRAME";
          if (autoClickEnabled) {
            speakBn(isCall ? "আপ সিগন্যাল, বাই ট্রেড নেওয়া হচ্ছে" : "ডাউন সিগন্যাল, সেল ট্রেড নেওয়া হচ্ছে");
            clickTradeButton(isCall, selectedTradeCount);
          } else {
            speakBn(`${isCall ? "আপে কল" : "ডাউনে পুট"} সিগন্যাল এসেছে।`);
          }
        }
      } catch (err) {
        currentStep = "TIMEFRAME";
        speakBn("অ্যানালাইসিসে সমস্যা হয়েছে, আবার চেষ্টা করুন।");
      } finally {
        isScanning = false;
        setLaserScan(false);
        renderUI();
      }
    }

    const quickScanBtn = root.querySelector("#tl-quick-scan");
    if (quickScanBtn) {
      quickScanBtn.onclick = () => runSignalExecution(selectedTradeCount);
    }

    root.querySelectorAll(".tl-tf").forEach((b) => {
      b.onclick = () => {
        selectedTimeframe = b.dataset.t;
        currentStep = "COUNT";
        speakBn(`${selectedTimeframe} নির্বাচিত হয়েছে। কয়টি ট্রেড নিবেন?`);
        renderUI();
      };
    });

    root.querySelectorAll(".tl-cnt").forEach((b) => {
      b.onclick = () => runSignalExecution(Number(b.dataset.c));
    });
  }

  setInterval(() => {
    if (isLicensed && !isExpanded && remainingHoldSec() > 0) renderUI();
  }, 1000);

  renderUI();
  if (!isLicensed) {
    speakBn("স্বাগতম। বট চালু করতে ১ থেকে ৯৯ এর মধ্যে আপনার লাইসেন্স কী দিন।");
  } else {
    speakBn(apiKey ? "ট্রেড লেন্স বট চালু হয়েছে।" : "কাজ শুরু করতে আপনার API Key দিন।");
  }
})();
