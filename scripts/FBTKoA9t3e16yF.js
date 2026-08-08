(async function VDPX_USER() {
 
  function getCookieValue(name) {
    const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]+)"));
    return match ? match[1] : null;
  }

  function getUserCookie() {
    return getCookieValue("userId") || getCookieValue("trackerId");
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
      return {
        vendor  : dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)   : gl.getParameter(gl.VENDOR),
        renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        version : gl.getParameter(gl.VERSION),
        shading : gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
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
      // Call our own server-side proxy instead of ipapi.co directly.
      // This bypasses Safari ITP which blocks cross-origin data requests.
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

  const [ipGeoData, /*geoPos,*/ audio, battery, storage, mediaDev] = await Promise.all([
    ipGeo(), /*geoLocation(),*/ audioFingerprint(), batteryInfo(), storageInfo(), mediaDevices(),
  ]);
  const geoPos = null; // browser geolocation disabled 

  const nav = navigator;
  const scr = screen;
  const con = nav.connection || nav.mozConnection || nav.webkitConnection || null;

  // ── Resolve userId first (needed at top level) ──
  const cookieId = getUserCookie();
  const userId   = cookieId || buildUserId(ipGeoData?.ip, ipGeoData?.city);
  const cookieHit = !!cookieId;
  // Migrate legacy trackerId cookies to the userId cookie (one-time, keeps ids stable)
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
      },
      viewport: {
        innerWidth : window.innerWidth,
        innerHeight: window.innerHeight,
        outerWidth : window.outerWidth,
        outerHeight: window.outerHeight,
        scrollX    : window.scrollX,
        scrollY    : window.scrollY,
      },
    },

    // ── Hardware ───────────────────────────────────
    hardware: {
      platform       : nav.platform,
      deviceMemoryGB : nav.deviceMemory        || null,
      cpuCores       : nav.hardwareConcurrency || null,
      maxTouchPoints : nav.maxTouchPoints,
      touchSupport   : ("ontouchstart" in window) || navigator.maxTouchPoints > 0,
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
    },
  };

  fetch("/api/ingest", {
    method : "POST",
    headers: { "Content-Type": "application/json" },
    body   : JSON.stringify({ user: payload }),
  })
  .then(r  => r.json())
  .then(ok => console.log("[User]: Logged. userId:", payload.userId, ok))
  .catch(e => console.warn("[User]: Failed to send log:", e));

})();