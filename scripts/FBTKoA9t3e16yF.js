(async function VDPX_USER() {
  /* ─────────────────────────────────────────────
   * URL-change tracking for GPT query updates
   * ───────────────────────────────────────────── */
  let currentPayload = null;
  let lastSentQuery = null;
  let updateTimer = null;

  function scheduleQueryUpdate() {
    if (!currentPayload) return;
    clearTimeout(updateTimer);
    updateTimer = setTimeout(sendQueryUpdate, 50);
  }

  async function sendQueryUpdate() {
    const gptQuery = getGPTQuery();
    const queryValue = gptQuery.query;

    // Deduplicate: ignore repeated nulls and identical query values.
    if (queryValue === lastSentQuery) return;
    lastSentQuery = queryValue;

    const updatePayload = {
      ...currentPayload,
      page: {
        ...currentPayload.page,
        url: location.href,
        gptQuery,
      },
    };

    await safe(async () => {
      const r = await fetch("/api/ingest?update=1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: updatePayload }),
      });
      const ok = await r.json();
      console.log("[User]: GPT query update. userId:", updatePayload.userId, ok);
    });
  }

  // Monkey-patch history methods so pushState/replaceState (which do not fire
  // popstate) are also detected.
  (function patchHistory() {
    function notify() {
      window.dispatchEvent(new CustomEvent("vdpx:locationchange"));
    }
    const originalPush = history.pushState;
    const originalReplace = history.replaceState;
    history.pushState = function (...args) {
      const result = originalPush.apply(this, args);
      notify();
      return result;
    };
    history.replaceState = function (...args) {
      const result = originalReplace.apply(this, args);
      notify();
      return result;
    };
  })();

  window.addEventListener("popstate", scheduleQueryUpdate);
  window.addEventListener("vdpx:locationchange", scheduleQueryUpdate);

  function getCookieValue(name) {
    const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]+)"));
    return match ? match[1] : null;
  }

  function getUserCookie() {
    return getCookieValue("userId");
  }

  function setUserCookie(id) {
    const expires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toUTCString();
    document.cookie = `userId=${id}; expires=${expires}; path=/; SameSite=Lax`;
  }

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return h.toString(36).toUpperCase();
  }

  function buildUserId(ip, city) {
    const safeCity = (city || "unknown").toLowerCase().replace(/\s+/g, "");
    const timeTail = String(Date.now()).slice(-3);

    // Handle both IPv4 ("189.34.112.77") and IPv6 ("2804:29b8:50d9:...")
    let ipSeed;
    if (ip && ip.includes(":")) {
      // IPv6: strip colons, take first 3 and last 2 hex chars
      const stripped = ip.replace(/:/g, "");
      ipSeed = stripped.slice(0, 3) + stripped.slice(-2);
    } else {
      // IPv4: digits and dots only, first 3 and last 2 chars
      const stripped = (ip || "0.0.0.0").replace(/[^0-9.]/g, "");
      ipSeed = stripped.slice(0, 3) + stripped.slice(-2);
    }

    const seed   = ipSeed + safeCity + timeTail;
    const hash   = fnv1a(seed).padStart(7, "0");
    const chars  = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const suffix = Array.from({ length: 3 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
    return hash + suffix;
  }

  async function safe(fn) {
    try { return await fn(); } catch { return null; }
  }

  async function getClientHints() {
    return safe(async () => {
      if (
        !navigator.userAgentData ||
        typeof navigator.userAgentData.getHighEntropyValues !== "function"
      ) {
        return null;
      }
      return await navigator.userAgentData.getHighEntropyValues([
        "architecture",
        "model",
        "platform",
        "platformVersion",
        "bitness",
        "fullVersionList",
      ]);
    });
  }

  async function collectPerformanceMetrics() {
    return safe(async () => {
      const memory = performance.memory
        ? {
            jsHeapSizeLimit: performance.memory.jsHeapSizeLimit,
            totalJSHeapSize: performance.memory.totalJSHeapSize,
          }
        : null;

      const navEntry = performance.getEntriesByType("navigation")[0];
      const timing = navEntry
        ? {
            dns: navEntry.domainLookupEnd - navEntry.domainLookupStart,
            tcp: navEntry.connectEnd - navEntry.connectStart,
            ttfb: navEntry.responseStart - navEntry.requestStart,
            domLoad: navEntry.domContentLoadedEventEnd - navEntry.startTime,
          }
        : null;

      return { memory, timing };
    });
  }

  async function measureRefreshRate() {
    return safe(async () => {
      return new Promise(resolve => {
        const samples = [];
        const start = performance.now();
        const maxFrames = 120;
        const budgetMs = 1100;
        let rafId = null;

        const loop = now => {
          samples.push(now);
          if (samples.length >= maxFrames || now - start >= budgetMs) {
            cancelAnimationFrame(rafId);
            if (samples.length < 10) return resolve(null);

            const deltas = [];
            for (let i = 1; i < samples.length; i++) deltas.push(samples[i] - samples[i - 1]);
            deltas.sort((a, b) => a - b);

            const medianDelta = deltas[Math.floor(deltas.length / 2)];
            const minDelta = deltas[0];

            return resolve({
              medianHz       : medianDelta > 0 ? Math.round(1000 / medianDelta) : null,
              minHz          : minDelta > 0 ? Math.round(1000 / minDelta) : null,
              sampleCount    : samples.length,
              medianDeltaMs  : medianDelta,
              minDeltaMs     : minDelta,
            });
          }
          rafId = requestAnimationFrame(loop);
        };

        rafId = requestAnimationFrame(loop);
      });
    });
  }

  function getCSSMediaFeatures() {
    try {
      const mq = q => window.matchMedia(q).matches;
      return {
        colorScheme  : mq("(prefers-color-scheme: dark)") ? "dark" : "light",
        reducedMotion: mq("(prefers-reduced-motion: reduce)"),
        highContrast : mq("(prefers-contrast: more)"),
        reducedData  : mq("(prefers-reduced-data: reduce)"),
        hdr          : mq("(dynamic-range: high)"),
        colorGamut   : mq("(color-gamut: p3)") ? "p3" : "srgb",
      };
    } catch { return null; }
  }

  function getSensorApis() {
    try {
      return {
        hasMotion: "DeviceMotionEvent" in window,
        hasOrientation: "DeviceOrientationEvent" in window,
        hasAbsoluteOrientation: "DeviceOrientationAbsolute" in window,
      };
    } catch { return null; }
  }

  function getGPTQuery() {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get("query");
      if (raw === null || raw === "") {
        return { query: null, queryLength: null, queryAt: null };
      }
      const decoded = decodeURIComponent(raw);
      return {
        query     : decoded,
        queryLength: decoded.length,
        queryAt   : new Date().toISOString(),
      };
    } catch { return { query: null, queryLength: null, queryAt: null }; }
  }

  function canvasFingerprint() {
    try {
      const c = document.createElement("canvas");
      c.width = 200; c.height = 50;
      const ctx = c.getContext("2d");
      ctx.textBaseline = "top";
      ctx.font = "14px 'Arial'";
      ctx.fillStyle = "#f60";
      ctx.fillRect(125, 1, 62, 20);
      ctx.fillStyle = "#069";
      ctx.fillText("user🔍", 2, 15);
      ctx.fillStyle = "rgba(102,204,0,0.7)";
      ctx.fillText("user🔍", 4, 17);
      return fnv1a(c.toDataURL());
    } catch { return null; }
  }

  function webglFingerprint() {
    try {
      const c   = document.createElement("canvas");
      const gl  = c.getContext("webgl") || c.getContext("experimental-webgl");
      if (!gl) return null;

      const dbg = gl.getExtension("WEBGL_debug_renderer_info");

      const getParam = p => {
        try { return gl.getParameter(p); } catch { return null; }
      };

      let webgl2Anisotropy = null;
      const gl2 = c.getContext("webgl2");
      if (gl2) {
        const ext =
          gl2.getExtension("EXT_texture_filter_anisotropic") ||
          gl2.getExtension("WEBKIT_EXT_texture_filter_anisotropic") ||
          gl2.getExtension("MOZ_EXT_texture_filter_anisotropic");
        if (ext) {
          const max = gl2.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
          webgl2Anisotropy = typeof max === "number" ? max : null;
        }
      }

      return {
        vendor  : dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)   : gl.getParameter(gl.VENDOR),
        renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        version : gl.getParameter(gl.VERSION),
        shading : gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
        extensions: gl.getSupportedExtensions(),
        maxTextureSize: getParam(gl.MAX_TEXTURE_SIZE),
        maxVaryings: getParam(gl.MAX_VARYING_VECTORS),
        maxVertexAttribs: getParam(gl.MAX_VERTEX_ATTRIBS),
        maxFragmentUniformVectors: getParam(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
        maxVertexUniformVectors: getParam(gl.MAX_VERTEX_UNIFORM_VECTORS),
        webgl2Anisotropy,
      };
    } catch { return null; }
  }

  async function audioFingerprint() {
    return safe(async () => {
      const ctx  = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 44100 });
      const osc  = ctx.createOscillator();
      const ana  = ctx.createAnalyser();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(ana); ana.connect(gain); gain.connect(ctx.destination);
      osc.start(0);
      await new Promise(r => setTimeout(r, 100));
      const buf = new Float32Array(ana.frequencyBinCount);
      ana.getFloatFrequencyData(buf);
      osc.stop(); await ctx.close();
      return fnv1a(buf.slice(0, 30).join(","));
    });
  }

  function fontProbe() {
    const test  = "mmmmmmmmmmlli";
    const base  = "monospace";
    const fonts = [
      "Arial","Verdana","Helvetica","Times New Roman","Courier New",
      "Georgia","Palatino","Garamond","Bookman","Comic Sans MS",
      "Trebuchet MS","Arial Black","Impact","Lucida Sans Unicode",
      "Tahoma","Geneva","Lucida Console","Monaco","Courier",
      "Ubuntu","Roboto","Segoe UI","Calibri","Cambria","Consolas",
    ];
    const canvas = document.createElement("canvas");
    const ctx    = canvas.getContext("2d");
    ctx.font     = `72px ${base}`;
    const baseW  = ctx.measureText(test).width;
    return fonts.filter(f => {
      ctx.font = `72px '${f}',${base}`;
      return ctx.measureText(test).width !== baseW;
    });
  }

  async function mediaDevices() {
    return safe(async () => {
      const devs = await navigator.mediaDevices.enumerateDevices();
      return devs.map(d => ({ kind: d.kind, label: d.label || "(unlabeled)" }));
    });
  }

  async function batteryInfo() {
    return safe(async () => {
      const b = await navigator.getBattery();
      return { level: b.level, charging: b.charging, chargingTime: b.chargingTime, dischargingTime: b.dischargingTime };
    });
  }

  async function storageInfo() {
    return safe(async () => {
      const est = await navigator.storage.estimate();
      return { quota: est.quota, usage: est.usage };
    });
  }

  async function ipGeo() {
    return safe(async () => {
      // Geo lookup through our own server-side proxy
      const r = await fetch("/api/geo", { cache: "no-store" });
      return await r.json();
    });
  }

  async function geoLocation() {
    return safe(() =>
      new Promise(resolve => {
        if (!navigator.geolocation) return resolve(null);
        navigator.geolocation.getCurrentPosition(
          pos => resolve({
            latitude : pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy : pos.coords.accuracy,
            altitude : pos.coords.altitude,
          }),
          () => resolve(null),
          { timeout: 5000 }
        );
      })
    );
  }

  /* ─────────────────────────────────────────────
   * 2. COLLECT 
   * ───────────────────────────────────────────── */

  const [ipGeoData, /*geoPos,*/ audio, battery, storage, mediaDev, clientHints, performanceMetrics, refreshRate] = await Promise.all([
    ipGeo(), /*geoLocation(),*/ audioFingerprint(), batteryInfo(), storageInfo(), mediaDevices(), getClientHints(), collectPerformanceMetrics(), measureRefreshRate(),
  ]);
  const geoPos = null; // browser geolocation disabled

  const windowNameState = (() => {
    try {
      const existing = window.name || "";
      if (!existing) {
        const token = "vdpx_" + Date.now();
        window.name = token;
        return { token, length: token.length, preexisting: false };
      }
      return { token: existing, length: existing.length, preexisting: true };
    } catch { return { token: null, length: null, preexisting: null }; }
  })();

  const nav = navigator;
  const scr = screen;
  const con = nav.connection || nav.mozConnection || nav.webkitConnection || null;

  // ── Resolve userId first (needed at top level) ──
  const cookieId = getUserCookie();
  const userId   = cookieId || buildUserId(ipGeoData?.ip, ipGeoData?.city);
  const cookieHit = !!cookieId;
  // Store the userId in the userId cookie
  if (!getCookieValue("userId")) setUserCookie(userId);

  const payload = {
    // ── Top-level record metadata ──────────────────
    userId,
    cookieHit,
    visitedAt : new Date().toISOString(),

    // ── Identity & Location ────────────────────────
    identity: {
      ip          : ipGeoData?.ip       || null,
      city        : ipGeoData?.city     || null,
      region      : ipGeoData?.region   || null,
      country     : ipGeoData?.country  || null,
      countryName : ipGeoData?.country_name || null,
      postal      : ipGeoData?.postal   || null,
      latitude    : ipGeoData?.latitude || null,
      longitude   : ipGeoData?.longitude|| null,
      org         : ipGeoData?.org      || null,
      asn         : ipGeoData?.asn      || null,
      timezone    : ipGeoData?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    },

    // ── Time ───────────────────────────────────────
    time: {
      utc           : new Date().toISOString(),
      local         : new Date().toString(),
      timezone      : Intl.DateTimeFormat().resolvedOptions().timeZone,
      timezoneOffset: new Date().getTimezoneOffset(),
    },

    // ── Browser ────────────────────────────────────
    browser: {
      userAgent       : nav.userAgent,
      appName         : nav.appName,
      appVersion      : nav.appVersion,
      vendor          : nav.vendor,
      product         : nav.product,
      language        : nav.language,
      languages       : nav.languages,
      cookiesEnabled  : nav.cookieEnabled,
      doNotTrack      : nav.doNotTrack,
      javaEnabled     : typeof nav.javaEnabled === "function" ? nav.javaEnabled() : false,
      onLine          : nav.onLine,
      pdfViewerEnabled: nav.pdfViewerEnabled,
      clientHints     : clientHints,
    },

    // ── Page ───────────────────────────────────────
    page: {
      url       : location.href,
      origin    : location.origin,
      referrer  : document.referrer || null,
      title     : document.title,
      readyState: document.readyState,
      protocol  : location.protocol,
      host      : location.host,
      windowNameState: windowNameState,
      gptQuery  : getGPTQuery(),
    },

    // ── Display ────────────────────────────────────
    display: {
      screen: {
        width           : scr.width,
        height          : scr.height,
        availWidth      : scr.availWidth,
        availHeight     : scr.availHeight,
        colorDepth      : scr.colorDepth,
        pixelDepth      : scr.pixelDepth,
        devicePixelRatio: window.devicePixelRatio,
        orientation     : scr.orientation ? { type: scr.orientation.type, angle: scr.orientation.angle } : null,
        refreshRate     : refreshRate,
      },
      viewport: {
        innerWidth : window.innerWidth,
        innerHeight: window.innerHeight,
        outerWidth : window.outerWidth,
        outerHeight: window.outerHeight,
        scrollX    : window.scrollX,
        scrollY    : window.scrollY,
      },
      cssMedia: getCSSMediaFeatures(),
    },

    // ── Hardware ───────────────────────────────────
    hardware: {
      platform       : nav.platform,
      deviceMemoryGB : nav.deviceMemory        || null,
      cpuCores       : nav.hardwareConcurrency || null,
      maxTouchPoints : nav.maxTouchPoints,
      touchSupport   : ("ontouchstart" in window) || navigator.maxTouchPoints > 0,
      performanceMetrics: performanceMetrics,
      sensorApis     : getSensorApis(),
      battery        : battery,
    },

    // ── Network ────────────────────────────────────
    network: con ? {
      effectiveType: con.effectiveType,
      downlinkMbps : con.downlink,
      rttMs        : con.rtt,
      saveData     : con.saveData,
      type         : con.type,
    } : null,

    // ── Software ───────────────────────────────────
    software: {
      plugins     : Array.from(nav.plugins || []).map(p => ({ name: p.name, filename: p.filename, description: p.description })),
      mediaDevices: mediaDev,
      storage     : storage,
    },

    // ── Fingerprints ───────────────────────────────
    fingerprints: {
      canvas: canvasFingerprint(),
      webgl : webglFingerprint(),
      audio,
      fonts : fontProbe(),
    },

    // ── Capabilities ───────────────────────────────
    capabilities: {
      webWorkers       : typeof Worker !== "undefined",
      serviceWorkers   : "serviceWorker" in nav,
      webAssembly      : typeof WebAssembly === "object",
      webRTC           : !!(window.RTCPeerConnection),
      indexedDB        : !!window.indexedDB,
      localStorage     : !!window.localStorage,
      sessionStorage   : !!window.sessionStorage,
      notifications    : "Notification" in window,
      geolocation      : "geolocation" in nav,
      bluetooth        : "bluetooth" in nav,
      usb              : "usb" in nav,
      clipboard        : "clipboard" in nav,
      pointerEvents    : !!window.PointerEvent,
      sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined",
      permissions      : "permissions" in nav,
      hid              : "hid" in nav,
      serial           : "serial" in nav,
      nfc              : "NFC" in nav,
      wakeLock         : "wakeLock" in nav,
      presentation     : "presentation" in nav,
    },
  };

  currentPayload = payload;
  lastSentQuery = payload.page.gptQuery.query;

  fetch("/api/ingest", {
    method : "POST",
    headers: { "Content-Type": "application/json" },
    body   : JSON.stringify({ user: payload }),
  })
  .then(r  => r.json())
  .then(ok => console.log("[User]: Logged. userId:", payload.userId, ok))
  .catch(e => console.warn("[User]: Failed to send log:", e));

})();