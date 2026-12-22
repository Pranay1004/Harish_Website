(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
  const seg = (v, a, b) => clamp((v - a) / (b - a), 0, 1);
  const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
  const lerp = (a, b, k) => a + (b - a) * k;

  const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FINE_POINTER = matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* ------------------------------------------------------------------
     Monotone cubic Hermite curve (harmonic-mean tangents, zero overshoot)
     ------------------------------------------------------------------ */
  function createCurve(points) {
    const n = points.length;
    const dx = [];
    const dy = [];
    const slopes = [];
    for (let i = 0; i < n - 1; i++) {
      dx[i] = points[i + 1][0] - points[i][0];
      dy[i] = points[i + 1][1] - points[i][1];
      slopes[i] = dx[i] === 0 ? 0 : dy[i] / dx[i];
    }
    const tangents = new Array(n);
    tangents[0] = slopes[0];
    tangents[n - 1] = slopes[n - 2];
    for (let i = 1; i < n - 1; i++) {
      const s0 = slopes[i - 1];
      const s1 = slopes[i];
      tangents[i] = s0 * s1 <= 0 ? 0 : (2 * s0 * s1) / (s0 + s1);
    }
    return (x) => {
      if (x <= points[0][0]) return points[0][1];
      if (x >= points[n - 1][0]) return points[n - 1][1];
      let i = 0;
      while (i < n - 2 && x > points[i + 1][0]) i++;
      const h = dx[i] || 1;
      const t = (x - points[i][0]) / h;
      const t2 = t * t;
      const t3 = t2 * t;
      return (
        (2 * t3 - 3 * t2 + 1) * points[i][1] +
        (t3 - 2 * t2 + t) * h * tangents[i] +
        (-2 * t3 + 3 * t2) * points[i + 1][1] +
        (t3 - t2) * h * tangents[i + 1]
      );
    };
  }

  /* ------------------------------------------------------------------
     Dynamic year
     ------------------------------------------------------------------ */
  const yearEl = $('#year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* ------------------------------------------------------------------
     Responsive Header (inline wide ↔ native popover narrow)
     ------------------------------------------------------------------ */
  const header = $('#siteHeader');
  const navWrap = header ? $('.nav-wrap', header) : null;
  const primaryNav = $('#primaryNav');
  const menuToggle = $('#menuToggle');
  let lastHeaderWidth = 0;

  function syncNavLayout(force = false) {
    if (!header || !navWrap || !primaryNav || !menuToggle) return;
    const width = header.getBoundingClientRect().width;
    const isCurrentlyWide = header.classList.contains('is-wide');
    if (!force && !isCurrentlyWide && width <= lastHeaderWidth) return;
    lastHeaderWidth = width;

    const wasOpen = primaryNav.matches(':popover-open');
    header.classList.add('is-measuring');
    header.classList.add('is-wide');
    primaryNav.removeAttribute('popover');

    const fits = navWrap.scrollWidth <= navWrap.clientWidth + 1;
    if (!fits) {
      header.classList.remove('is-wide');
      primaryNav.setAttribute('popover', 'auto');
      if (wasOpen && typeof primaryNav.showPopover === 'function') {
        try { primaryNav.showPopover(); } catch { /* ignore */ }
      }
    }

    requestAnimationFrame(() => header.classList.remove('is-measuring'));
  }

  if (header && primaryNav) {
    syncNavLayout(true);
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => syncNavLayout(false));
      ro.observe(header);
      ro.observe(primaryNav);
    } else {
      window.addEventListener('resize', () => syncNavLayout(true), { passive: true });
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => syncNavLayout(true));
    }

    // Close mobile popover cleanly when an in-page link is activated
    $$('a', primaryNav).forEach((link) => {
      link.addEventListener('click', () => {
        if (!header.classList.contains('is-wide') && typeof primaryNav.hidePopover === 'function') {
          try { primaryNav.hidePopover(); } catch { /* ignore */ }
        }
      });
    });
  }

  /* ------------------------------------------------------------------
     Smooth in-page anchor navigation (instant if > 3 screens away)
     ------------------------------------------------------------------ */
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link) return;
    const href = link.getAttribute('href');
    if (!href || href === '#') return;
    const target = href === '#top' ? document.body : $(href);
    if (!target) return;

    e.preventDefault();
    if (href === '#top') {
      const dist = Math.abs(window.scrollY);
      window.scrollTo({
        top: 0,
        behavior: REDUCED_MOTION || dist > innerHeight * 3 ? 'instant' : 'smooth'
      });
    } else {
      const rect = target.getBoundingClientRect();
      const dist = Math.abs(rect.top);
      target.scrollIntoView({
        behavior: REDUCED_MOTION || dist > innerHeight * 3 ? 'instant' : 'smooth',
        block: 'start'
      });
    }
    if (history.replaceState) {
      history.replaceState(null, '', href);
    }
  });

  /* ------------------------------------------------------------------
     Scroll-driven Film Canvas + Line-by-line Type + Rail + SVG Threads
     ------------------------------------------------------------------ */
  const filmTrack = $('#filmTrack');
  const filmStage = $('#filmStage');
  const canvas = $('#film');
  const ctx = canvas ? canvas.getContext('2d') : null;
  const rail = $('#rail');
  const railBob = $('#railBob');
  const stageIndex = $('#stageIndex');
  const stageSite = $('#stageSite');
  const stageMeta = $('.stage-meta');
  const waFloat = $('#whatsappFloat');

  const BEAT_META = [
    ['01 / 05', 'Taj Hotel · Alibaug'],
    ['02 / 05', 'Pool Deck · Khandala'],
    ['03 / 05', 'RCC Work · Alibaug'],
    ['04 / 05', 'Interiors · Khandala'],
    ['05 / 05', 'Resort · Lonavala']
  ];

  // Film image assets (responsive WebP + staged loading for instant mobile LCP)
  const isPhoneInit = innerWidth <= 760 || (innerHeight > innerWidth && innerWidth <= 900);
  const FILM_FRAMES = [
    { key: 'ta2', src: isPhoneInit ? 'images/opt/film-ta-2-sm.webp' : 'images/opt/film-ta-2.webp', fallback: 'images/ta-2.jpeg' },
    { key: 'ka1', src: isPhoneInit ? 'images/opt/film-ka-1-sm.webp' : 'images/opt/film-ka-1.webp', fallback: 'images/ka-1.jpeg' },
    { key: 'ta1', src: isPhoneInit ? 'images/opt/film-ta-1-sm.webp' : 'images/opt/film-ta-1.webp', fallback: 'images/ta-1.jpeg' },
    { key: 'ka3', src: isPhoneInit ? 'images/opt/film-ka-3-sm.webp' : 'images/opt/film-ka-3.webp', fallback: 'images/ka-3.jpeg' },
    { key: 'lo1', src: isPhoneInit ? 'images/opt/film-lo-1-sm.webp' : 'images/opt/film-lo-1.webp', fallback: 'images/lo-1.jpeg' }
  ];

  const loadedImgs = FILM_FRAMES.map(() => {
    const im = new Image();
    im.decoding = 'async';
    return im;
  });
  const requested = FILM_FRAMES.map(() => false);
  let rafId = 0;

  function scheduleLoop() {
    if (!REDUCED_MOTION && !rafId) {
      rafId = requestAnimationFrame(frameLoop);
    }
  }

  function loadFilmFrame(idx, priority = 'auto') {
    if (requested[idx] || !FILM_FRAMES[idx]) return;
    requested[idx] = true;
    const im = loadedImgs[idx];
    const spec = FILM_FRAMES[idx];
    try { im.fetchPriority = priority; } catch { /* ignore */ }
    const markReady = () => {
      needsDraw = true;
      scheduleLoop();
    };
    im.onload = () => {
      if (typeof im.decode === 'function') {
        im.decode().then(markReady, markReady);
      } else {
        markReady();
      }
      // After opening hero paints, queue next beat without blocking LCP
      if (idx === 0 && !REDUCED_MOTION) {
        loadFilmFrame(1, 'low');
        const loadRest = () => {
          loadFilmFrame(2, 'low');
          loadFilmFrame(3, 'low');
          loadFilmFrame(4, 'low');
        };
        if ('requestIdleCallback' in window) {
          requestIdleCallback(loadRest, { timeout: 1800 });
        } else {
          setTimeout(loadRest, 500);
        }
      }
    };
    im.onerror = () => {
      if (im.src.indexOf(spec.fallback) === -1) {
        im.src = spec.fallback;
      }
    };
    im.src = spec.src;
  }

  function ensureFilmQueue() {
    loadFilmFrame(1, 'auto');
    loadFilmFrame(2, 'low');
    loadFilmFrame(3, 'low');
    loadFilmFrame(4, 'low');
  }

  loadFilmFrame(0, 'high');

  // Normalized scroll progress p ∈ [0, 1] → film time t ∈ [0, 15s]
  // Flat plateaus align with each overlay beat so type rests comfortably.
  const timeCurve = createCurve([
    [0.00, 0.0],
    [0.09, 0.7],
    [0.24, 3.8],
    [0.36, 4.35],
    [0.50, 7.1],
    [0.62, 7.7],
    [0.74, 10.6],
    [0.82, 11.1],
    [0.93, 14.3],
    [1.00, 15.0]
  ]);

  // Overlay definitions in normalized progress p ∈ [0, 1]: [inFrom, inTo, outFrom, outTo]
  const OVERLAYS = [
    { id: 's0', range: [-0.20, -0.05, 0.08, 0.14] },
    { id: 's1', range: [0.22, 0.28, 0.36, 0.42] },
    { id: 's2', range: [0.48, 0.54, 0.62, 0.68] },
    { id: 's3', range: [0.72, 0.76, 0.81, 0.85] },
    { id: 's4', range: [0.88, 0.94, 1.80, 2.00] }
  ].map((item) => {
    const el = $('#' + item.id);
    if (!el) return null;
    const lines = $$('.ln > span', el);
    const faders = $$('.say-actions, .say-inline-cta, .s4-cta, .say-scroll-hint', el);
    return { ...item, el, lines, faders };
  }).filter(Boolean);

  // Thread SVG builders (top zone + lower zone)
  const THREAD_ZONES = [
    { wrap: $('#threadZone'), svg: $('#yarn'), path: $('#yarnPath') },
    { wrap: $('#threadZoneLower'), svg: $('#yarnLower'), path: $('#yarnLowerPath') }
  ].filter((z) => z.wrap && z.svg && z.path).map((z) => ({
    ...z, top: 0, height: 1, length: 1
  }));

  function buildThread(zone, isMobile) {
    const rect = zone.wrap.getBoundingClientRect();
    zone.top = rect.top + window.scrollY;
    zone.height = Math.max(1, rect.height);
    const w = Math.max(1, rect.width);
    const h = zone.height;

    zone.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    zone.svg.setAttribute('width', String(w));
    zone.svg.setAttribute('height', String(h));

    const startX = isMobile ? w - 12 : w - Math.max(24, Math.min(48, w * 0.032));
    const headAvoidY = isMobile ? Math.min(h * 0.14, 140) : Math.min(h * 0.2, 280);
    const anchors = $$('[data-thread-anchor]', zone.wrap)
      .filter((el) => el.offsetParent !== null)
      .map((el) => {
        const r = el.getBoundingClientRect();
        const cx = isMobile
          ? w - Math.min(26, w * 0.07)
          : Math.max(60, Math.min(w - 60, r.left - rect.left + r.width * 0.5));
        const cy = r.top - rect.top + r.height * 0.5;
        return [cx, cy];
      });

    const pts = [[startX, 0], [startX, headAvoidY], ...anchors, [startX, h]];
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x, y] = pts[i];
      const m = (y - y0) * 0.52;
      d += ` C ${x0.toFixed(1)} ${(y0 + m).toFixed(1)}, ${x.toFixed(1)} ${(y - m).toFixed(1)}, ${x.toFixed(1)} ${y.toFixed(1)}`;
    }

    const strokeW = Math.max(4.5, Math.min(9, w * 0.0062));
    zone.path.setAttribute('d', d);
    zone.path.setAttribute('stroke-width', strokeW.toFixed(2));
    try {
      zone.length = zone.path.getTotalLength();
    } catch {
      zone.length = h * 1.3;
    }
    zone.path.style.strokeDasharray = String(zone.length);
    if (REDUCED_MOTION) {
      zone.path.style.strokeDashoffset = '0';
    }
  }

  let stageH = innerHeight;
  let filmSpan = 4.2;
  let cw = 1280;
  let ch = 720;
  let isPhone = false;
  let railTravel = 200;
  let smoothedP = 0;
  let needsDraw = true;
  let lastT = performance.now();

  function isMobileLayout() {
    return innerWidth <= 760 || (innerHeight > innerWidth && innerWidth <= 900);
  }

  function layout() {
    isPhone = isMobileLayout();
    if (filmStage && canvas) {
      stageH = Math.max(1, filmStage.getBoundingClientRect().height);
      const trackH = filmTrack ? filmTrack.getBoundingClientRect().height : stageH;
      filmSpan = Math.max(0.001, trackH / stageH - 1);

      const dpr = Math.min(window.devicePixelRatio || 1, isPhone ? 2 : 1.5);
      cw = Math.max(1, Math.round(filmStage.clientWidth));
      ch = Math.max(1, Math.round(stageH));
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    }
    if (rail) {
      railTravel = Math.max(40, rail.getBoundingClientRect().height);
    }
    THREAD_ZONES.forEach((z) => buildThread(z, isPhone));
    needsDraw = true;
  }

  function drawCover(img, targetX, targetY, targetW, targetH, zoom = 1, panX = 0.5, panY = 0.5, alpha = 1) {
    if (!ctx || !img || !img.complete || !img.naturalWidth) return;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = Math.max(targetW / iw, targetH / ih) * zoom;
    const sw = targetW / scale;
    const sh = targetH / scale;
    const sx = clamp(iw * panX - sw * 0.5, 0, Math.max(0, iw - sw));
    const sy = clamp(ih * panY - sh * 0.5, 0, Math.max(0, ih - sh));
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.drawImage(img, sx, sy, sw, sh, targetX, targetY, targetW, targetH);
    ctx.restore();
  }

  function drawArchitecturalOverlay(t, phone) {
    if (!ctx) return;

    // Surveyor's red chalk / plumb line sweeping continuously across the film
    const plumbX = phone
      ? lerp(cw * 0.78, cw * 0.5, clamp(t / 15))
      : lerp(cw * 0.76, cw * 0.28, seg(t, 0, 4.5)) +
        lerp(0, cw * 0.44, seg(t, 4.5, 8.2)) +
        lerp(0, -cw * 0.22, seg(t, 8.2, 15));

    // Beat 2 blueprint grid hint over Taj Alibaug RCC frame (t around 6–8.8s)
    const bpAlpha = seg(t, 5.4, 6.8) * (1 - seg(t, 8.5, 9.8));
    if (bpAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = bpAlpha * 0.22;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      const step = phone ? 44 : 68;
      for (let x = step; x < cw; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, phone ? ch * 0.42 : 0);
        ctx.lineTo(x, ch);
        ctx.stroke();
      }
      for (let y = phone ? ch * 0.42 : step; y < ch; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(cw, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Crisp vermilion surveyor datum line (echoing Ravel's continuous red thread)
    const lineFade = 1 - seg(t, 11.4, 12.6);
    if (lineFade > 0.02) {
      ctx.save();
      ctx.globalAlpha = 0.85 * lineFade;
      ctx.strokeStyle = '#c8101a';
      ctx.lineWidth = phone ? 2.2 : 3;

      const lineStartY = phone ? ch * 0.42 : (header ? Math.max(72, header.getBoundingClientRect().height) : 72);
      const progressEndY = lerp(lineStartY + 24, ch * 0.94, seg(t, 0, 12.4));
      ctx.beginPath();
      ctx.moveTo(plumbX, lineStartY);
      const wave = Math.sin(t * 0.9) * (phone ? 10 : 22);
      ctx.bezierCurveTo(
        plumbX + wave, lerp(lineStartY, progressEndY, 0.35),
        plumbX - wave, lerp(lineStartY, progressEndY, 0.72),
        plumbX, progressEndY
      );
      ctx.stroke();

      // Small plumb bob registration dot at the tip
      ctx.fillStyle = '#c8101a';
      ctx.beginPath();
      ctx.arc(plumbX, progressEndY, phone ? 5 : 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ece0d8';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Horizontal datum ticks during opening and waterproofing beat
    const tickAlpha = seg(t, 2.2, 3.6) * (1 - seg(t, 5.2, 6.2));
    if (tickAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = tickAlpha * 0.75;
      ctx.strokeStyle = '#c8101a';
      ctx.lineWidth = 2;
      const horizonY = phone ? ch * 0.68 : ch * 0.62;
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      ctx.lineTo(cw * tickAlpha, horizonY);
      ctx.stroke();
      ctx.restore();
    }
  }

  function renderFilm(p) {
    if (!ctx) return;
    const t = timeCurve(p);

    // Base warm stage fill
    ctx.fillStyle = '#e0d4ce';
    ctx.fillRect(0, 0, cw, ch);

    // Scene crossfade weights across t ∈ [0, 15s]
    const w1 = seg(t, 2.1, 3.9);      // ta-2 → ka-1 (Waterproof)
    const w2 = seg(t, 5.0, 6.8);      // ka-1 → ta-1 (Structure)
    const w3 = seg(t, 8.2, 10.2);     // ta-1 → ka-3 (Finished)
    const w4 = seg(t, 11.4, 13.4);    // ka-3 → lo-1 (One team pull-back reveal)

    // Picture box (full screen on desktop; lower-anchored on phone with seamless sky wash)
    const picY = isPhone ? ch * 0.44 : 0;
    const picH = ch - picY;

    // Frame 0: Taj Hotel Alibaug RCC frame (opening)
    if (w1 < 1) {
      const z = lerp(1.04, 1.14, seg(t, 0, 3.8));
      const px = lerp(0.54, 0.46, seg(t, 0, 3.8));
      drawCover(loadedImgs[0], 0, picY, cw, picH, z, px, 0.56, 1);
    }

    // Frame 1: Seven Apple Khandala Pool Deck (Cobalt + Butter sky!)
    if (w1 > 0 && w2 < 1) {
      const z = lerp(1.12, 1.03, seg(t, 2.1, 6.6));
      const px = lerp(0.45, 0.54, seg(t, 2.1, 6.6));
      drawCover(loadedImgs[1], 0, picY, cw, picH, z, px, 0.54, w1);
    }

    // Frame 2: Taj Hotel Alibaug Structural Scaffolding
    if (w2 > 0 && w3 < 1) {
      const z = lerp(1.02, 1.12, seg(t, 5.0, 10.0));
      const px = lerp(0.56, 0.42, seg(t, 5.0, 10.0));
      drawCover(loadedImgs[2], 0, picY, cw, picH, z, px, 0.48, w2);
    }

    // Frame 3: Seven Apple Khandala Interior Room (Finished!)
    if (w3 > 0 && w4 < 1) {
      const z = lerp(1.16, 1.04, seg(t, 8.2, 12.6));
      const px = lerp(0.5, 0.44, seg(t, 8.2, 12.6));
      drawCover(loadedImgs[3], 0, picY, cw, picH, z, px, 0.5, w3);
    }

    // Frame 4: Pull-back reveal — Seven Apple Resort Lonavala framed cleanly on warm paper!
    if (w4 > 0) {
      ctx.save();
      ctx.globalAlpha = w4;
      ctx.fillStyle = '#ece0d8';
      ctx.fillRect(0, 0, cw, ch);

      const padX = isPhone ? 18 : lerp(0, Math.min(cw * 0.14, 210), w4);
      const topY = isPhone ? ch * 0.44 : lerp(0, Math.max(ch * 0.24, 206), w4);
      const botPad = isPhone ? 24 : lerp(0, Math.max(ch * 0.15, 126), w4);
      const fx = padX;
      const fy = topY;
      const fw = Math.max(120, cw - padX * 2);
      const fh = Math.max(120, ch - topY - botPad);

      // Subtle architectural mat shadow
      ctx.shadowColor = 'rgba(16, 13, 12, 0.18)';
      ctx.shadowBlur = 46;
      ctx.shadowOffsetY = 20;
      ctx.fillStyle = '#ece0d8';
      ctx.fillRect(fx, fy, fw, fh);
      ctx.shadowColor = 'transparent';

      // Clip rounded frame
      const radius = isPhone ? 14 : 20;
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(fx, fy, fw, fh, radius);
      } else {
        ctx.rect(fx, fy, fw, fh);
      }
      ctx.save();
      ctx.clip();
      drawCover(loadedImgs[4], fx, fy, fw, fh, lerp(1.12, 1.0, w4), 0.5, 0.52, 1);
      ctx.restore();

      // Vermilion architectural corner registration marks
      const mk = isPhone ? 14 : 22;
      ctx.strokeStyle = '#c8101a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(fx - 8, fy + mk); ctx.lineTo(fx - 8, fy - 8); ctx.lineTo(fx + mk, fy - 8);
      ctx.moveTo(fx + fw + 8 - mk, fy + fh + 8); ctx.lineTo(fx + fw + 8, fy + fh + 8); ctx.lineTo(fx + fw + 8, fy + fh + 8 - mk);
      ctx.stroke();
      ctx.restore();
    }

    // Legibility washes (keeps Hanken Grotesk 900 razor sharp over real photography!)
    if (isPhone) {
      // Seamless paper sky above lower-anchored photograph
      const skyGrad = ctx.createLinearGradient(0, 0, 0, picY + picH * 0.28);
      skyGrad.addColorStop(0, '#ece0d8');
      skyGrad.addColorStop(0.76, '#ece0d8');
      skyGrad.addColorStop(1, 'rgba(236, 224, 216, 0)');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, cw, picY + picH * 0.28);
    } else {
      // Beat 0 paper corner wash for black headline
      const s0Wash = 1 - seg(t, 2.0, 3.6);
      if (s0Wash > 0.01) {
        const g = ctx.createLinearGradient(0, 0, cw * 0.72, ch * 0.68);
        g.addColorStop(0, `rgba(236, 224, 216, ${(0.92 * s0Wash).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(236, 224, 216, ${(0.62 * s0Wash).toFixed(3)})`);
        g.addColorStop(1, 'rgba(236, 224, 216, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, cw, ch);
      }
      // Beat 1 soft right-side wash for cobalt "Waterproof." and subcopy
      const s1Wash = w1 * (1 - w2);
      if (s1Wash > 0.01) {
        const g = ctx.createRadialGradient(cw * 0.48, ch * 0.46, 60, cw * 0.48, ch * 0.46, cw * 0.46);
        g.addColorStop(0, `rgba(236, 224, 216, ${(0.9 * s1Wash).toFixed(3)})`);
        g.addColorStop(0.62, `rgba(236, 224, 216, ${(0.56 * s1Wash).toFixed(3)})`);
        g.addColorStop(1, 'rgba(236, 224, 216, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, cw, ch);
      }
      // Beat 2 soft top-left wash for ochre "Structure."
      const s2Wash = w2 * (1 - w3);
      if (s2Wash > 0.01) {
        const g = ctx.createLinearGradient(0, 0, cw * 0.62, ch * 0.62);
        g.addColorStop(0, `rgba(236, 224, 216, ${(0.94 * s2Wash).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(236, 224, 216, ${(0.55 * s2Wash).toFixed(3)})`);
        g.addColorStop(1, 'rgba(236, 224, 216, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, cw, ch);
      }
      // Beat 3 subtle dark architectural scrim for white "Finished."
      const s3Wash = w3 * (1 - w4);
      if (s3Wash > 0.01) {
        const g = ctx.createLinearGradient(cw * 0.36, 0, cw, 0);
        g.addColorStop(0, 'rgba(16, 13, 12, 0)');
        g.addColorStop(0.65, `rgba(16, 13, 12, ${(0.58 * s3Wash).toFixed(3)})`);
        g.addColorStop(1, `rgba(16, 13, 12, ${(0.72 * s3Wash).toFixed(3)})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, cw, ch);
      }
    }

    drawArchitecturalOverlay(t, isPhone);
  }

  function updateOverlays(p) {
    OVERLAYS.forEach((ov) => {
      const [inF, inT, outF, outT] = ov.range;
      const active = p >= inF - 0.02 && p <= outT + 0.02;
      ov.el.classList.toggle('is-active', active);
      if (!active) return;

      const span = Math.max(0.01, inT - inF);
      const outB = seg(p, outF, outT);
      ov.lines.forEach((spanEl, idx) => {
        const gap = span * 0.16 * idx;
        const a = easeOutCubic(seg(p, inF + gap, inT + gap));
        const yPct = ((1 - a) - outB * outB) * 114;
        spanEl.style.transform = `translateY(${yPct.toFixed(2)}%)`;
      });

      const fadeA = easeOutCubic(seg(p, inF, inT));
      const opacity = clamp(fadeA * (1 - outB), 0, 1);
      ov.faders.forEach((el) => {
        el.style.opacity = opacity.toFixed(3);
      });
    });

    // Update active beat indicator chip
    if (stageIndex && stageSite && stageMeta) {
      let beat = 0;
      if (p >= 0.86) beat = 4;
      else if (p >= 0.70) beat = 3;
      else if (p >= 0.45) beat = 2;
      else if (p >= 0.19) beat = 1;
      stageIndex.textContent = BEAT_META[beat][0];
      stageSite.textContent = BEAT_META[beat][1];
      stageMeta.classList.toggle('is-dim', p >= 0.86);
    }
  }

  function updateThreads(scrollY) {
    if (REDUCED_MOTION) return;
    THREAD_ZONES.forEach((z) => {
      const progress = clamp((scrollY + innerHeight * 0.72 - z.top) / z.height, 0, 1);
      z.path.style.strokeDashoffset = (z.length * (1 - progress)).toFixed(1);
    });
  }

  let contactInView = false;
  const contactEl = $('#contact');
  if (contactEl && 'IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      contactInView = entries[0].isIntersecting;
      if (waFloat) {
        waFloat.classList.toggle('is-visible', !contactInView && (window.scrollY || 0) > stageH * (filmSpan + 0.12));
      }
    }, { threshold: 0.08 }).observe(contactEl);
  }

  function updateUI(scrollY, p) {
    if (header) {
      header.classList.toggle('is-solid', scrollY > 48 || p > 0.12);
    }
    if (rail && railBob) {
      rail.classList.toggle('is-hidden', p > 0.99 || scrollY > (filmSpan + 0.15) * stageH);
      const y = clamp(p, 0, 1) * railTravel;
      const rot = clamp(p, 0, 1) * 540;
      railBob.style.transform = `translateY(${y.toFixed(1)}px) rotate(${rot.toFixed(1)}deg)`;
    }
    if (waFloat) {
      waFloat.classList.toggle('is-visible', !contactInView && scrollY > stageH * (filmSpan + 0.12));
    }
    updateThreads(scrollY);
  }

  function frameLoop(now) {
    rafId = 0;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;

    const scrollY = window.scrollY || 0;
    const goalP = clamp(scrollY / (stageH * filmSpan), 0, 1);

    if (scrollY > stageH * 0.08) ensureFilmQueue();

    if (REDUCED_MOTION) {
      if (needsDraw) {
        renderFilm(0);
        updateOverlays(0);
        needsDraw = false;
      }
      updateUI(scrollY, 0);
      return;
    }

    const diff = goalP - smoothedP;
    const stillEasing = Math.abs(diff) > 0.0003;
    if (stillEasing) {
      smoothedP += diff * (1 - Math.exp(-dt / 0.1));
      needsDraw = true;
    } else if (smoothedP !== goalP) {
      smoothedP = goalP;
      needsDraw = true;
    }

    if (needsDraw && scrollY <= (filmSpan + 1.15) * stageH) {
      renderFilm(smoothedP);
      updateOverlays(smoothedP);
      needsDraw = false;
    }

    updateUI(scrollY, smoothedP);
    if (stillEasing || needsDraw) {
      scheduleLoop();
    }
  }

  layout();
  if (REDUCED_MOTION) {
    renderFilm(0);
    updateOverlays(0);
    updateUI(window.scrollY || 0, 0);
    window.addEventListener('scroll', () => updateUI(window.scrollY || 0, 0), { passive: true });
    window.addEventListener('resize', () => {
      layout();
      renderFilm(0);
    }, { passive: true });
  } else {
    let resizeTimer = 0;
    window.addEventListener('scroll', () => {
      lastT = performance.now();
      scheduleLoop();
    }, { passive: true });
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        layout();
        scheduleLoop();
      }, 90);
    }, { passive: true });
    window.addEventListener('load', () => {
      layout();
      scheduleLoop();
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        layout();
        scheduleLoop();
      });
    }
    scheduleLoop();
  }

  /* ------------------------------------------------------------------
     Scroll Reveals (IntersectionObserver)
     ------------------------------------------------------------------ */
  const reveals = $$('.reveal');
  if (REDUCED_MOTION || !('IntersectionObserver' in window)) {
    reveals.forEach((el) => el.classList.add('is-visible'));
  } else {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        io.unobserve(entry.target);
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -4% 0px' });
    reveals.forEach((el) => io.observe(el));
  }

  /* ------------------------------------------------------------------
     Animated Stats Counters (starts from real text if no-JS / reduced motion)
     ------------------------------------------------------------------ */
  $$('[data-count]').forEach((el) => {
    const target = Number(el.dataset.count);
    if (!Number.isFinite(target) || REDUCED_MOTION || !('IntersectionObserver' in window)) return;
    const obs = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      obs.disconnect();
      const t0 = performance.now();
      const duration = 1100;
      const tick = (t) => {
        const k = clamp((t - t0) / duration, 0, 1);
        el.textContent = String(Math.round(target * easeOutCubic(k)));
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, { threshold: 0.4 });
    obs.observe(el);
  });

  /* ------------------------------------------------------------------
     Subtle Pointer Tilt on Desktop Service Cards
     ------------------------------------------------------------------ */
  if (FINE_POINTER && !REDUCED_MOTION) {
    $$('[data-tilt]').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        const nx = (e.clientX - r.left) / r.width - 0.5;
        const ny = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = `perspective(900px) rotateY(${(nx * 4).toFixed(2)}deg) rotateX(${(-ny * 3).toFixed(2)}deg) translateY(-3px)`;
      });
      card.addEventListener('pointerleave', () => {
        card.style.transform = '';
      });
    });
  }

  /* ------------------------------------------------------------------
     Interactive 3D Architectural Layer Model
     ------------------------------------------------------------------ */
  const modelCanvas = $('#modelCanvas');
  const towerScene = $('#towerScene');
  const rotateBtn = $('#rotateModel');
  const resetBtn = $('#resetModel');
  const angleLabel = $('#modelAngle');
  const layerTabs = $$('.layer-tab');

  if (modelCanvas && towerScene) {
    let yaw = -36;
    let pitch = -18;
    let orbiting = false;
    let orbitRaf = 0;
    let dragging = false;
    let dragX = 0;
    let dragY = 0;

    const applyModelTransform = () => {
      towerScene.style.setProperty('--yaw', `${yaw.toFixed(1)}deg`);
      towerScene.style.setProperty('--pitch', `${pitch.toFixed(1)}deg`);
      if (angleLabel) {
        const norm = Math.round(((yaw % 360) + 540) % 360 - 180);
        angleLabel.textContent = `${norm}°`;
      }
    };

    const stopOrbit = () => {
      orbiting = false;
      if (orbitRaf) cancelAnimationFrame(orbitRaf);
      orbitRaf = 0;
      if (rotateBtn) {
        rotateBtn.setAttribute('aria-pressed', 'false');
        const txt = $('.btn-text', rotateBtn);
        if (txt) txt.textContent = 'Orbit 3D view';
      }
    };

    const startOrbit = () => {
      if (REDUCED_MOTION) {
        yaw += 45;
        applyModelTransform();
        return;
      }
      orbiting = true;
      if (rotateBtn) {
        rotateBtn.setAttribute('aria-pressed', 'true');
        const txt = $('.btn-text', rotateBtn);
        if (txt) txt.textContent = 'Pause orbit';
      }
      const step = () => {
        if (!orbiting) return;
        yaw += 0.42;
        applyModelTransform();
        orbitRaf = requestAnimationFrame(step);
      };
      orbitRaf = requestAnimationFrame(step);
    };

    if (rotateBtn) {
      rotateBtn.addEventListener('click', () => {
        if (orbiting) stopOrbit();
        else startOrbit();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        stopOrbit();
        yaw = -36;
        pitch = -18;
        applyModelTransform();
      });
    }

    modelCanvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      stopOrbit();
      dragX = e.clientX;
      dragY = e.clientY;
      modelCanvas.classList.add('is-dragging');
      if (modelCanvas.setPointerCapture) {
        try { modelCanvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
    });

    modelCanvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - dragX;
      const dy = e.clientY - dragY;
      dragX = e.clientX;
      dragY = e.clientY;
      yaw += dx * 0.55;
      pitch = clamp(pitch - dy * 0.35, -36, 4);
      applyModelTransform();
    });

    const endDrag = () => {
      dragging = false;
      modelCanvas.classList.remove('is-dragging');
    };
    modelCanvas.addEventListener('pointerup', endDrag);
    modelCanvas.addEventListener('pointercancel', endDrag);

    modelCanvas.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stopOrbit();
        yaw -= 12;
        applyModelTransform();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stopOrbit();
        yaw += 12;
        applyModelTransform();
      }
    });

    layerTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const layer = tab.dataset.layer || 'all';
        towerScene.dataset.activeLayer = layer;
        layerTabs.forEach((btn) => {
          const active = btn === tab;
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-pressed', String(active));
        });
      });
    });

    applyModelTransform();
  }

  /* ------------------------------------------------------------------
     Project Filters + Native <dialog closedby="any"> Lightbox
     ------------------------------------------------------------------ */
  const filterBtns = $$('.filter-btn');
  const projectCards = $$('.project-card');
  const galleryStatus = $('#galleryStatus');

  const getVisibleCards = () => projectCards.filter((card) => !card.hidden);

  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const filter = btn.dataset.filter || 'all';
      filterBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      projectCards.forEach((card) => {
        card.hidden = filter !== 'all' && card.dataset.category !== filter;
      });
      const visible = getVisibleCards().length;
      if (galleryStatus) {
        galleryStatus.textContent = `Showing ${visible} of ${projectCards.length} verified site photographs.`;
      }
      requestAnimationFrame(() => {
        THREAD_ZONES.forEach((z) => buildThread(z, isPhone));
        updateThreads(window.scrollY || 0);
      });
    });
  });

  const lightbox = $('#projectLightbox');
  const lbImg = $('#lbImage');
  const lbTitle = $('#lightboxTitle');
  const lbDesc = $('#lbDesc');
  const lbCount = $('#lbCount');
  let activeLbIndex = 0;

  function showLightboxAt(index) {
    const cards = getVisibleCards();
    if (!cards.length || !lightbox || !lbImg) return;
    activeLbIndex = ((index % cards.length) + cards.length) % cards.length;
    const card = cards[activeLbIndex];
    const src = card.dataset.image || $('img', card)?.currentSrc || $('img', card)?.src || '';
    const fb = card.dataset.fallback || '';
    lbImg.onerror = () => {
      if (fb && !lbImg.src.endsWith(fb)) {
        lbImg.src = fb;
      }
    };
    lbImg.src = src;
    lbImg.alt = card.dataset.title || 'Project site photograph';
    if (lbTitle) lbTitle.textContent = card.dataset.title || '';
    if (lbDesc) lbDesc.textContent = card.dataset.desc || '';
    if (lbCount) lbCount.textContent = `Photo ${activeLbIndex + 1} of ${cards.length}`;
    if (!lightbox.open && typeof lightbox.showModal === 'function') {
      lightbox.showModal();
    }
  }

  if (lightbox) {
    projectCards.forEach((card) => {
      card.addEventListener('click', () => {
        const visible = getVisibleCards();
        const idx = Math.max(0, visible.indexOf(card));
        showLightboxAt(idx);
      });
    });

    const lbClose = $('#lbClose');
    const lbPrev = $('#lbPrev');
    const lbNext = $('#lbNext');
    if (lbClose) lbClose.addEventListener('click', () => lightbox.close());
    if (lbPrev) lbPrev.addEventListener('click', () => showLightboxAt(activeLbIndex - 1));
    if (lbNext) lbNext.addEventListener('click', () => showLightboxAt(activeLbIndex + 1));

    lightbox.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') showLightboxAt(activeLbIndex - 1);
      if (e.key === 'ArrowRight') showLightboxAt(activeLbIndex + 1);
    });

    // Clear return value on close per Modern Web Guidance
    lightbox.addEventListener('close', () => {
      lightbox.returnValue = '';
    });

    // Light-dismiss fallback for browsers without <dialog closedby="any"> (e.g. Safari)
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = lightbox.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      lightbox.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
      lightbox.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e)) lightbox.close();
      });
    }
  }

  /* ------------------------------------------------------------------
     Accessible WhatsApp Enquiry Form (blur / input / submit validation)
     ------------------------------------------------------------------ */
  const form = $('#enquiryForm');
  if (form) {
    const nameInput = $('#name');
    const phoneInput = $('#phone');
    const workInput = $('#workType');
    const detailsInput = $('#siteDetails');
    const nameErr = $('#nameError');
    const phoneErr = $('#phoneError');
    const formErr = $('#formError');

    const touched = { name: false, phone: false };

    const validateName = () => {
      const val = (nameInput?.value || '').trim();
      const ok = val.length >= 2;
      if (nameInput) nameInput.setAttribute('aria-invalid', String(!ok));
      if (nameErr) nameErr.textContent = ok ? '' : 'Please enter your name.';
      return ok;
    };

    const validatePhone = () => {
      const val = (phoneInput?.value || '').trim();
      const digits = val.replace(/\D/g, '');
      const ok = /^[+\d][\d\s\-()]{7,}$/.test(val) && digits.length >= 8;
      if (phoneInput) phoneInput.setAttribute('aria-invalid', String(!ok));
      if (phoneErr) phoneErr.textContent = ok ? '' : 'Enter a valid phone number we can call.';
      return ok;
    };

    if (nameInput) {
      nameInput.addEventListener('blur', () => {
        touched.name = true;
        validateName();
      });
      nameInput.addEventListener('input', () => {
        if (touched.name) validateName();
        if (formErr) formErr.textContent = '';
      });
    }

    if (phoneInput) {
      phoneInput.addEventListener('blur', () => {
        touched.phone = true;
        validatePhone();
      });
      phoneInput.addEventListener('input', () => {
        if (touched.phone) validatePhone();
        if (formErr) formErr.textContent = '';
      });
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      touched.name = true;
      touched.phone = true;
      const nameOk = validateName();
      const phoneOk = validatePhone();

      if (!nameOk || !phoneOk) {
        if (formErr) formErr.textContent = 'Please check the highlighted fields above.';
        const firstBad = !nameOk ? nameInput : phoneInput;
        if (firstBad) firstBad.focus();
        return;
      }

      if (formErr) formErr.textContent = '';
      const name = nameInput.value.trim();
      const phone = phoneInput.value.trim();
      const workType = workInput ? workInput.value : 'Construction enquiry';
      const details = detailsInput ? detailsInput.value.trim() : '';

      const message = [
        'Hello Vaishnavi Construction,',
        `Name: ${name}`,
        `Phone: ${phone}`,
        `Work type: ${workType}`,
        details ? `Site details: ${details}` : ''
      ].filter(Boolean).join('\n');

      window.open(
        `https://wa.me/919833035703?text=${encodeURIComponent(message)}`,
        '_blank',
        'noopener'
      );
    });
  }
})();
