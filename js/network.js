/**
 * Punktnetz als Hintergrund der ganzen Seite.
 * Punkte treiben über die Fläche. Liegen zwei nah beieinander, verbindet sie eine dünne Linie.
 * Je weiter sie sich trennen, desto blasser wird die Linie, bis sie abreißt.
 * Der Mauszeiger schiebt die Punkte weg, burst() sprengt sie von einem Punkt fort.
 * Nur Schwarz und Weiß, läuft fortlaufend. Abstände, Tempo und Dichte richten sich nach der Fenstergröße.
 */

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

/** Linien werden nach Helligkeit in Stufen gebündelt gezeichnet: wenige Zeichenaufrufe je Bild. */
const LEVELS = 6;

export function startNetwork(canvas) {
  const ctx = canvas?.getContext('2d');
  if (!ctx) return { burst() {} };

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const sprite = glowSprite();
  const pointer = { x: 0, y: 0, fresh: false, until: 0 };
  const paths = Array.from({ length: LEVELS }, () => []);
  let w = 0;
  let h = 0;
  let dpr = 1;
  let scale = 1; // Fenstergröße im Verhältnis zu einem mittleren Schirm
  let link = 150; // Abstand, ab dem eine Verbindung abreißt
  let repel = 140; // Umkreis, in dem der Zeiger Punkte wegschiebt
  let dots = [];
  let raf = 0;
  let last = 0;

  function makeDot() {
    const angle = Math.random() * Math.PI * 2;
    return {
      x: Math.random() * w,
      y: Math.random() * h,
      angle, // Richtung des Treibens, dreht sich langsam
      turn: (Math.random() - 0.5) * 0.5,
      speed: 16 + Math.random() * 22, // bei scale 1, in Pixeln je Sekunde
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
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    // Alles am Netz wächst und schrumpft mit dem Fenster.
    scale = Math.max(0.72, Math.min(1.7, Math.sqrt(w * h) / 900));
    link = 150 * scale;
    repel = 140 * scale;
    // Dichte bleibt auf jedem Schirm gleich, gedeckelt für schwächere Geräte.
    const count = Math.round(Math.max(26, Math.min(120, (w * h) / (link * link * 0.66))));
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
    const calm = reduced.matches; // „Bewegung reduzieren“: ruhiger, aber nicht eingefroren
    const active = !calm && pointer.until > now;
    const px = pointer.x;
    const py = pointer.y;
    const drift = scale * (calm ? 0.45 : 1);
    const damp = Math.exp(-2.4 * dt);
    for (const d of dots) {
      if (active) {
        const dx = d.x - px;
        const dy = d.y - py;
        const dist = Math.hypot(dx, dy);
        if (dist < repel && dist > 0.01) {
          const push = (1 - dist / repel) * 1000 * scale * dt;
          d.bx += (dx / dist) * push;
          d.by += (dy / dist) * push;
        }
      }
      d.angle += d.turn * dt;
      d.x += (Math.cos(d.angle) * d.speed * drift + d.bx) * dt;
      d.y += (Math.sin(d.angle) * d.speed * drift + d.by) * dt;
      d.bx *= damp;
      d.by *= damp;
      // Am Rand prallt der Punkt ab.
      if (d.x < 0) {
        d.x = 0;
        d.angle = Math.PI - d.angle;
        d.bx = Math.abs(d.bx);
      } else if (d.x > w) {
        d.x = w;
        d.angle = Math.PI - d.angle;
        d.bx = -Math.abs(d.bx);
      }
      if (d.y < 0) {
        d.y = 0;
        d.angle = -d.angle;
        d.by = Math.abs(d.by);
      } else if (d.y > h) {
        d.y = h;
        d.angle = -d.angle;
        d.by = -Math.abs(d.by);
      }
    }
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (const p of paths) p.length = 0;
    const max = link * link;
    for (let i = 0; i < dots.length; i++) {
      const a = dots[i];
      for (let j = i + 1; j < dots.length; j++) {
        const b = dots[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= max) continue;
        const near = 1 - Math.sqrt(d2) / link; // 0 fast abgerissen, 1 ganz nah
        paths[Math.min(LEVELS - 1, Math.floor(near * LEVELS))].push(a.x, a.y, b.x, b.y);
      }
    }
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(0.8, 0.85 * scale); // dünne Linien
    for (let l = 0; l < LEVELS; l++) {
      const p = paths[l];
      if (!p.length) continue;
      ctx.globalAlpha = ((l + 0.5) / LEVELS) * 0.55;
      ctx.beginPath();
      for (let k = 0; k < p.length; k += 4) {
        ctx.moveTo(p[k], p[k + 1]);
        ctx.lineTo(p[k + 2], p[k + 3]);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const dotScale = 9 * Math.max(0.85, Math.min(1.35, scale));
    for (const d of dots) {
      const size = d.r * dotScale;
      ctx.drawImage(sprite, d.x - size / 2, d.y - size / 2, size, size);
    }
  }

  function frame(t) {
    raf = 0;
    // Zeit nur aus den Frame-Zeitstempeln: nie mit einer zweiten Uhr mischen, sonst kann das Netz stehen bleiben.
    let dt = last ? (t - last) / 1000 : 1 / 60;
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > 0.05) dt = 0.05;
    last = t;
    if (pointer.fresh) {
      pointer.fresh = false;
      pointer.until = t + 900;
    }
    step(dt, t);
    draw();
    schedule();
  }

  function schedule() {
    if (raf || !w) return;
    if (document.hidden) {
      last = 0; // nach der Pause mit einem frischen Zeitschritt weiterlaufen
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  function onPointer(e) {
    // Nur ein echter Zeiger (Maus) schiebt das Netz; Finger sollen beim Scrollen nichts stören.
    if (e.pointerType && e.pointerType !== 'mouse') return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.fresh = true;
  }

  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
  document.addEventListener('visibilitychange', schedule);
  addEventListener('pageshow', schedule);
  addEventListener('pointermove', onPointer, { passive: true });
  addEventListener('pointerdown', onPointer, { passive: true });
  addEventListener('resize', resize, { passive: true });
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
        const force = (500 + Math.random() * 600) * scale;
        d.bx += (dx / dist) * force;
        d.by += (dy / dist) * force;
      }
      schedule();
    },
  };
}
