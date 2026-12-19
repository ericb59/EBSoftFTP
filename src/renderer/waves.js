'use strict';
/* Fond animé de l'accueil : des lignes qui ondulent et dérivent, à la couleur d'accent.
   Visible tant que la page d'accueil est affichée ; s'évanouit dès qu'une connexion est ouverte. */
(function () {
  const app = document.getElementById('app');
  if (!app) return;
  const cv = document.createElement('canvas');
  cv.id = 'waves';
  app.insertBefore(cv, app.firstChild);
  const ctx = cv.getContext('2d');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const LINES = 16;
  const VIS = 1.25;                                     // visibilité des lignes et effets (+25 %)
  let w = 0, h = 0, dpr = 1, on = false, raf = 0, t0 = performance.now(), hideAt = 0;

  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = app.clientWidth; h = app.clientHeight;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function colors() {
    const cs = getComputedStyle(document.documentElement);
    return [cs.getPropertyValue('--accent').trim() || '#6d4aff', cs.getPropertyValue('--accent-hot').trim() || '#b44aff',
      document.documentElement.dataset.theme === 'dark'];
  }
  // Points partagés par les fonds « particules » et « constellation »
  let dots = [];
  function seed(n) { dots = Array.from({ length: n }, () => ({ x: Math.random(), y: Math.random(), vx: (Math.random() - 0.5) * 0.012, vy: (Math.random() - 0.5) * 0.012, r: 0.8 + Math.random() * 2.2, p: Math.random() * 6.3 })); }
  function drawDots(t, c, linked) {
    const n = linked ? 70 : 110;
    if (dots.length !== n) seed(n);
    const dt = 1 / 60;
    ctx.fillStyle = c[0];
    const pts = dots.map((d) => {
      if (linked) { d.x += d.vx * dt; d.y += d.vy * dt; } else { d.y -= (0.006 + d.r * 0.004) * dt * 2; d.x += Math.sin(t * 0.4 + d.p) * 0.00012; }
      if (d.x < -0.02) d.x = 1.02; if (d.x > 1.02) d.x = -0.02; if (d.y < -0.02) d.y = 1.02; if (d.y > 1.02) d.y = -0.02;
      return [d.x * w, d.y * h, d];
    });
    if (linked) {
      const R = 150; ctx.strokeStyle = c[0]; ctx.lineWidth = 1;
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[i][0] - pts[j][0], dy = pts[i][1] - pts[j][1], q = dx * dx + dy * dy;
        if (q < R * R) { ctx.globalAlpha = Math.min(1, VIS * (c[2] ? 0.34 : 0.24) * (1 - Math.sqrt(q) / R)); ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[j][0], pts[j][1]); ctx.stroke(); }
      }
    }
    pts.forEach((q) => { ctx.globalAlpha = Math.min(1, VIS * (c[2] ? 0.55 : 0.4) * (linked ? 1 : 0.45 + 0.55 * Math.abs(Math.sin(t * 0.8 + q[2].p)))); ctx.beginPath(); ctx.arc(q[0], q[1], linked ? 1.8 : q[2].r, 0, 6.3); ctx.fill(); });
    ctx.globalAlpha = 1;
  }
  function draw(now) {
    const t = (now - t0) / 1000;
    const c = colors();
    ctx.clearRect(0, 0, w, h);
    const mode = document.documentElement.dataset.bg || 'waves';
    if (mode === 'none') return;
    if (mode === 'particles' || mode === 'constellation') return drawDots(t, c, mode === 'constellation');
    ctx.lineWidth = 1.2;
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, c[0]); grad.addColorStop(1, c[1]);
    ctx.strokeStyle = grad;
    for (let i = 0; i < LINES; i++) {
      const k = i / (LINES - 1);
      const base = h * (0.52 + 0.46 * k);                 // les lignes occupent la moitié basse
      const amp = 22 + 46 * (1 - k) + 14 * Math.sin(t * 0.25 + i);
      const speed = 0.16 + 0.05 * i;
      ctx.globalAlpha = Math.min(1, VIS * (c[2] ? 0.30 : 0.22) * (0.25 + 0.75 * (1 - Math.abs(k - 0.45) * 1.3)));
      ctx.beginPath();
      for (let x = -20; x <= w + 20; x += 14) {
        const u = x / w;
        const y = base
          + Math.sin(u * 5.2 + t * speed + i * 0.55) * amp
          + Math.sin(u * 11.0 - t * speed * 1.7 + i * 1.3) * amp * 0.28
          + Math.cos(u * 2.1 + t * 0.11 + i * 0.2) * amp * 0.6;
        if (x === -20) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function loop(now) {
    raf = 0;
    if (!on && now > hideAt) return;                      // fondu terminé : on arrête de dessiner
    draw(now);
    // Fenêtre de réglages ou autre boîte ouverte : le décor se fige. Animé sous le flou, il faisait par moments
    // disparaître la boîte pendant qu'on y faisait défiler une liste.
    if (!still.matches && !document.hidden && !overlay.classList.contains('show')) raf = requestAnimationFrame(loop);
  }
  function kick() { if (!raf) raf = requestAnimationFrame(loop); }
  function check() {
    const home = !!document.querySelector('#main .welcome');
    if (home === on) return;
    on = home;
    cv.classList.toggle('on', on);
    if (!on) hideAt = performance.now() + 900;
    kick();
  }
  const overlay = document.getElementById('overlay');
  new MutationObserver(kick).observe(overlay, { attributes: true, attributeFilter: ['class'] });
  size();
  window.addEventListener('resize', () => { size(); kick(); });
  document.addEventListener('visibilitychange', kick);
  new MutationObserver(check).observe(document.getElementById('main'), { childList: true });
  new MutationObserver(kick).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-skin', 'data-bg', 'style'] });
  check();
  window.__waves = { check, isOn: () => on };
})();
