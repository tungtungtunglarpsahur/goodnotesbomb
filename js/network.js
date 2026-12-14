/**
 * Punktnetz als Hintergrund der ganzen Seite.
 * Punkte treiben über die Fläche. Liegen zwei nah beieinander, verbindet sie eine dünne Linie.
 * Je weiter sie sich trennen, desto blasser wird die Linie, bis sie abreißt.
 * Zeiger oder Finger schieben die Punkte weg, burst() sprengt sie von einem Punkt fort.
 * Nur Schwarz und Weiß, läuft fortlaufend.
 */

/** Abstand in Pixeln, ab dem eine Verbindung abreißt. */
const LINK = 150;
/** Umkreis, in dem Zeiger oder Finger Punkte wegschieben. */
const REPEL = 140;

function glowSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.2, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 48, 48);
  return c;
}

export function startNetwork(canvas) {
  const ctx = canvas?.getContext('2d');
  if (!ctx) return { burst() {} };

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const sprite = glowSprite();
  const pointer = { x: 0, y: 0, until: 0 };
  let w = 0;
  let h = 0;
  let dpr = 1;
  let dots = [];
  let raf = 0;
  let last = 0;
  let onScreen = true;

  function makeDot() {
    const angle = Math.random() * Math.PI * 2;
    const speed = 9 + Math.random() * 15;
    return {
      x: Math.random() * w,
      y: Math.random() * h,
      vx: Math.cos(angle) * speed, // gleichmäßiges Treiben
      vy: Math.sin(angle) * speed,
      bx: 0, // Stoß durch Zeiger oder Druckwelle, klingt ab
      by: 0,
      r: 0.9 + Math.random() * 1.5,
    };
  }

  let cssW = 0;
  let cssH = 0;
  let resizeRaf = 0;

  function applySize() {
    const vw = Math.round(canvas.clientWidth || innerWidth);
    const vh = Math.round(canvas.clientHeight || innerHeight);
    if (!vw || !vh) return;
    // Breite gleich und nur die Höhe leicht anders (Adressleiste am Handy): nicht neu aufbauen.
    if (vw === cssW && Math.abs(vh - cssH) < 160) return;
    const sx = cssW ? vw / cssW : 1;
    const sy = cssH ? vh / cssH : 1;
    for (const d of dots) {
      d.x *= sx;
      d.y *= sy;
    }
    cssW = vw;
    cssH = vh;
    w = vw;
    h = vh;
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    // viele Punkte, aber gedeckelt, damit auch schwächere Geräte flüssig bleiben
    const count = Math.round(Math.max(36, Math.min(110, (w * h) / 16000)));
    while (dots.length < count) dots.push(makeDot());
    dots.length = count;
    draw();
    schedule();
  }

  // Resize gebündelt auf einen Frame: verhindert Ruckeln, falls es doch mehrfach kommt.
  function resize() {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      applySize();
    });
  }

  function step(dt, now) {
    const active = pointer.until > now;
    const px = pointer.x;
    const py = pointer.y;
    const damp = Math.exp(-2.4 * dt);
    for (const d of dots) {
      if (active) {
        const dx = d.x - px;
        const dy = d.y - py;
        const dist = Math.hypot(dx, dy);
        if (dist < REPEL && dist > 0.01) {
          const push = (1 - dist / REPEL) * 1000 * dt;
          d.bx += (dx / dist) * push;
          d.by += (dy / dist) * push;
        }
      }
      d.x += (d.vx + d.bx) * dt;
      d.y += (d.vy + d.by) * dt;
      d.bx *= damp;
      d.by *= damp;
      if (d.x < 0) {
        d.x = 0;
        d.vx = Math.abs(d.vx);
        d.bx = Math.abs(d.bx);
      } else if (d.x > w) {
        d.x = w;
        d.vx = -Math.abs(d.vx);
        d.bx = -Math.abs(d.bx);
      }
      if (d.y < 0) {
        d.y = 0;
        d.vy = Math.abs(d.vy);
        d.by = Math.abs(d.by);
      } else if (d.y > h) {
        d.y = h;
        d.vy = -Math.abs(d.vy);
        d.by = -Math.abs(d.by);
      }
    }
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 0.8; // dünne Linien
    const max = LINK * LINK;
    for (let i = 0; i < dots.length; i++) {
      const a = dots[i];
      for (let j = i + 1; j < dots.length; j++) {
        const b = dots[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= max) continue;
        ctx.globalAlpha = (1 - Math.sqrt(d2) / LINK) * 0.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    for (const d of dots) {
      const size = d.r * 9;
      ctx.drawImage(sprite, d.x - size / 2, d.y - size / 2, size, size);
    }
  }

  function frame(t) {
    raf = 0;
    const dt = Math.min(0.05, Math.max(0, (t - last) / 1000));
    last = t;
    step(dt, t);
    draw();
    schedule();
  }

  function schedule() {
    if (raf || !onScreen || document.hidden || reduced.matches || !w) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function onPointer(e) {
    // Nur ein echter Zeiger (Maus) schiebt das Netz; Finger sollen beim Scrollen nichts stören.
    if (e.pointerType && e.pointerType !== 'mouse') return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.until = performance.now() + 900;
  }

  new ResizeObserver(resize).observe(canvas);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      schedule();
    }).observe(canvas);
  }
  document.addEventListener('visibilitychange', schedule);
  reduced.addEventListener?.('change', schedule);
  addEventListener('pointermove', onPointer, { passive: true });
  addEventListener('pointerdown', onPointer, { passive: true });
  addEventListener('orientationchange', resize, { passive: true });
  applySize();

  return {
    /** Sprengt die Punkte von einer Stelle im Fenster weg. */
    burst(clientX, clientY) {
      if (reduced.matches || !w) return;
      for (const d of dots) {
        const dx = d.x - clientX;
        const dy = d.y - clientY;
        const dist = Math.hypot(dx, dy) || 1;
        const force = 500 + Math.random() * 600;
        d.bx += (dx / dist) * force;
        d.by += (dy / dist) * force;
      }
      schedule();
    },
  };
}
