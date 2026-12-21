// The radar scope: every repo is a blip. Drawn on a canvas; everything it shows is also in the list.
(function () {
  const TAU = Math.PI * 2;

  const { placeBlip, spreadBlips, glow, nearest, reason, RINGS } = window.view;
  const TURN_MS = 4800;
  const SCAN_TURN_MS = 2200; // the scope spins up while a scan is running
  const FRAME_MS = 1000 / 30; // a scope does not need more, and the fan stays quiet

  // Colour is never the only clue: every state has its own mark too.
  function mark(g, state, x, y, s) {
    g.beginPath();
    switch (state) {
      case 'conflicted': // a diamond
        g.moveTo(x, y - s * 1.35); g.lineTo(x + s * 1.35, y); g.lineTo(x, y + s * 1.35); g.lineTo(x - s * 1.35, y); g.closePath();
        return g.fill();
      case 'error': // a cross
        g.moveTo(x - s, y - s); g.lineTo(x + s, y + s); g.moveTo(x + s, y - s); g.lineTo(x - s, y + s);
        g.lineWidth = s * 0.7;
        return g.stroke();
      case 'uncommitted': // a full dot
        g.arc(x, y, s, 0, TAU);
        return g.fill();
      case 'unpushed': // a triangle pointing up, the way the commits need to go
        g.moveTo(x, y - s * 1.25); g.lineTo(x + s * 1.15, y + s * 0.85); g.lineTo(x - s * 1.15, y + s * 0.85); g.closePath();
        return g.fill();
      case 'behind': // and down
        g.moveTo(x, y + s * 1.25); g.lineTo(x + s * 1.15, y - s * 0.85); g.lineTo(x - s * 1.15, y - s * 0.85); g.closePath();
        return g.fill();
      case 'stale': // an empty square
        g.rect(x - s * 0.85, y - s * 0.85, s * 1.7, s * 1.7);
        g.lineWidth = Math.max(1.5, s * 0.4);
        return g.stroke();
      default: // clean: a small dot
        g.arc(x, y, s * 0.55, 0, TAU);
        return g.fill();
    }
  }

  window.createScope = function createScope(canvas, { tip, onHover = () => {}, onPick = () => {} } = {}) {
    const ctx = canvas.getContext('2d');
    const backdrop = document.createElement('canvas');
    const names = document.createElement('canvas');
    let size = 0;
    let ratio = 1;
    let colours = {};
    let blips = [];
    let hailed = null;
    let pings = []; // { id, at }
    let pointed = null;
    let sweep = 0;
    let progress = null; // { done, total } while a scan runs
    // A still scope draws only when something changes: for reduced motion, or a window at rest.
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let resting = false;
    const still = () => calm.matches || resting;
    let frame = 0; // a requested animation frame
    let timer = 0; // or the wait before asking for one
    let last = 0;

    // The parts that never move are drawn once per resize and copied in every frame.
    function drawBackdrop() {
      backdrop.width = canvas.width;
      backdrop.height = canvas.height;
      if (size < 80) return;

      const g = backdrop.getContext('2d');
      const c = size / 2;
      const R = c - 26;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);

      const glass = g.createRadialGradient(c, c, 0, c, c, R);
      glass.addColorStop(0, '#0f3327');
      glass.addColorStop(0.75, '#0a2219');
      glass.addColorStop(1, '#061710');
      g.fillStyle = glass;
      g.beginPath();
      g.arc(c, c, R, 0, TAU);
      g.fill();

      g.strokeStyle = 'rgb(143 240 180 / .16)';
      g.lineWidth = 1;
      for (const { r } of RINGS) {
        g.beginPath();
        g.arc(c, c, R * r, 0, TAU);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(c - R, c); g.lineTo(c + R, c);
      g.moveTo(c, c - R); g.lineTo(c, c + R);
      g.strokeStyle = 'rgb(143 240 180 / .09)';
      g.stroke();

      // Bearing ticks around the rim, longer every 30 degrees, numbered like a real scope.
      g.strokeStyle = 'rgb(143 240 180 / .35)';
      g.fillStyle = 'rgb(143 240 180 / .55)';
      g.font = `600 ${Math.max(10, Math.round(size / 48))}px "Barlow Condensed", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let deg = 0; deg < 360; deg += 5) {
        const a = (deg - 90) * Math.PI / 180;
        const long = deg % 30 === 0;
        const inner = R - (long ? 9 : deg % 10 === 0 ? 6 : 3);
        g.beginPath();
        g.moveTo(c + Math.cos(a) * inner, c + Math.sin(a) * inner);
        g.lineTo(c + Math.cos(a) * R, c + Math.sin(a) * R);
        g.stroke();
        if (long) g.fillText(String(deg).padStart(3, '0'), c + Math.cos(a) * (R + 14), c + Math.sin(a) * (R + 14));
      }

      g.beginPath();
      g.arc(c, c, R, 0, TAU);
      g.strokeStyle = 'rgb(143 240 180 / .5)';
      g.lineWidth = 1.5;
      g.stroke();
    }

    // Each ring's name sits on its line along the north bearing, on a dark tab of its own. It is
    // drawn over the sweep and the blips, and the bands keep blips off the ring lines anyway.
    function drawNames() {
      names.width = canvas.width;
      names.height = canvas.height;
      if (size < 300) return; // a small scope keeps its rings and loses the words
      const g = names.getContext('2d');
      const c = size / 2;
      const R = c - 26;
      const font = Math.max(10, Math.round(size / 52));
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.font = `400 ${font}px Barlow, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const { r, label } of RINGS) {
        // The rim carries the bearing ticks, so the outermost name tucks just inside it.
        const y = c - R * (r === 1 ? 1 - (font + 14) / R / 2 : r);
        const w = g.measureText(label).width + 12;
        const h = font + 6;
        g.fillStyle = 'rgb(6 24 18 / .88)';
        g.beginPath();
        g.roundRect(c - w / 2, y - h / 2, w, h, h / 2);
        g.fill();
        g.strokeStyle = 'rgb(143 240 180 / .22)';
        g.lineWidth = 1;
        g.stroke();
        g.fillStyle = 'rgb(143 240 180 / .78)';
        g.fillText(label, c, y + 0.5);
      }
    }

    function layout() {
      const style = getComputedStyle(document.documentElement);
      for (const state of window.view.STATES) colours[state] = style.getPropertyValue(`--${state}`).trim();
      ratio = devicePixelRatio || 1;
      size = canvas.clientWidth;
      canvas.width = Math.round(size * ratio);
      canvas.height = Math.round(size * ratio);
      drawBackdrop();
      drawNames();
      draw();
    }

    function draw() {
      if (size < 80) return; // not laid out yet, or squeezed out of sight
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(backdrop, 0, 0);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const c = size / 2;
      const R = c - 26;
      const s = Math.max(3.5, size / 95);
      if (!still()) drawSweep(c, R);
      drawProgress(c, R);
      for (const blip of blips) {
        const x = c + Math.sin(blip.angle) * blip.r * R;
        const y = c - Math.cos(blip.angle) * blip.r * R;
        blip.x = x;
        blip.y = y;
        if (blip.id === hailed) ring(x, y, s * 3.2, colours[blip.state]);
        if (!still()) drawPing(blip, x, y, s);
        const lit = (still() ? (blip.state === 'clean' ? 0.6 : 0.95) : glow(blip.angle, sweep, blip.state === 'clean' ? 0.35 : 0.5)) * (blip.shown ? 1 : 0.18);
        if (lit > 0.7) halo(x, y, s * 4.5, colours[blip.state], (lit - 0.7) / 0.3);
        ctx.globalAlpha = lit;
        ctx.fillStyle = ctx.strokeStyle = colours[blip.state];
        mark(ctx, blip.state, x, y, s);
        ctx.globalAlpha = 1;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(names, 0, 0);
    }

    // Two rings spread out from a repo that just started needing you.
    const PING_MS = 2400;
    function drawPing(blip, x, y, s) {
      const ping = pings.find((p) => p.id === blip.id);
      if (!ping) return;
      const t = (performance.now() - ping.at) / PING_MS;
      for (const lag of [0, 0.3]) {
        const k = t - lag;
        if (k < 0 || k > 0.7) continue;
        ctx.globalAlpha = 1 - k / 0.7;
        ring(x, y, s * (1.5 + k * 14), colours[blip.state]);
      }
      ctx.globalAlpha = 1;
    }

    function ring(x, y, r, colour) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();
    }

    function halo(x, y, r, colour, strength) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, colour);
      g.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.45 * strength;
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
    }

    // A fading wedge behind a bright leading edge. Canvas angles start east, the scope's north.
    function drawSweep(c, R) {
      const a = sweep - Math.PI / 2;
      const trail = 1.1;
      const wedge = ctx.createConicGradient(a - trail, c, c);
      wedge.addColorStop(0, 'rgb(143 240 180 / 0)');
      wedge.addColorStop(trail / TAU, progress ? 'rgb(170 255 200 / .42)' : 'rgb(143 240 180 / .26)');
      wedge.addColorStop(trail / TAU + 0.0001, 'rgb(143 240 180 / 0)');
      ctx.fillStyle = wedge;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.arc(c, c, R, a - trail, a);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgb(180 255 210 / .85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.lineTo(c + Math.cos(a) * R, c + Math.sin(a) * R);
      ctx.stroke();
    }

    // How far the scan has got, as an arc creeping round the rim from north.
    function drawProgress(c, R) {
      if (!progress || !progress.total) return;
      const share = Math.min(1, progress.done / progress.total);
      ctx.strokeStyle = 'rgb(180 255 210 / .9)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(c, c, R + 4, -Math.PI / 2, -Math.PI / 2 + share * TAU);
      ctx.stroke();
      ctx.lineCap = 'butt';
    }

    // A timer waits out the gap between frames and only then asks for one. Asking for every
    // display frame and skipping half woke the page 60 times a second for nothing.
    function tick(time) {
      frame = 0;
      pings = pings.filter((p) => time - p.at < PING_MS);
      // Turning by elapsed time keeps the sweep smooth when its speed changes.
      if (last) sweep = (sweep + (Math.min(time - last, 200) / (progress ? SCAN_TURN_MS : TURN_MS)) * TAU) % TAU;
      last = time;
      draw();
      start();
    }

    function start() {
      if (frame || timer || still()) return;
      timer = setTimeout(() => {
        timer = 0;
        if (!still()) frame = requestAnimationFrame(tick);
      }, Math.max(0, FRAME_MS - (performance.now() - last)));
    }

    function stop() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      timer = frame = 0;
      last = 0; // the sweep picks up where it stopped, without a jump
    }

    function settle() {
      if (still()) {
        stop();
        draw();
      } else start();
    }
    calm.addEventListener('change', settle);

    // Repos the list is not showing stay on the scope, faint, so the picture does not jump about.
    // Spreading costs a little, so it runs again only when a repo moves band or comes and goes.
    let spreadKey = '';
    let spread = new Map();
    function sync(repos, visible) {
      const placed = repos.map((repo) => ({ id: repo.id, state: repo.state, ...placeBlip(repo) }));
      const key = placed.map((p) => `${p.id}:${p.state}:${p.r}`).join('|');
      if (key !== spreadKey) {
        spreadKey = key;
        spread = new Map(spreadBlips(placed).map((p) => [p.id, p]));
      }
      const old = new Map(blips.map((b) => [b.id, b]));
      blips = repos.map((repo) => {
        const { angle, r } = spread.get(repo.id);
        return { ...old.get(repo.id), id: repo.id, repo, state: repo.state, shown: !visible || visible.has(repo.id), angle, r };
      });
      draw();
    }

    // Pointing at a blip names it; clicking finds it in the list.
    function point(event) {
      const box = canvas.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      const hit = nearest(blips.filter((b) => b.x !== undefined), x, y, Math.max(10, size / 40));
      const id = hit ? hit.id : null;
      if (id !== pointed) {
        if (pointed) onHover(pointed, false);
        pointed = id;
        if (id) onHover(id, true);
      }
      canvas.classList.toggle('pointing', Boolean(hit));
      if (!tip) return;
      tip.hidden = !hit;
      if (!hit) return;
      tip.firstElementChild.textContent = hit.repo.name;
      tip.lastElementChild.textContent = reason(hit.repo, Date.now());
      // Keep the label inside the scope: flip it to the left of blips on the right half.
      tip.classList.toggle('left', hit.x > size * 0.55);
      tip.style.left = `${hit.x}px`;
      tip.style.top = `${hit.y}px`;
    }
    canvas.addEventListener('pointermove', point);
    canvas.addEventListener('pointerleave', () => {
      if (pointed) onHover(pointed, false);
      pointed = null;
      canvas.classList.remove('pointing');
      if (tip) tip.hidden = true;
    });
    canvas.addEventListener('click', () => { if (pointed) onPick(pointed); });

    new ResizeObserver(layout).observe(canvas);
    document.fonts.ready.then(layout);
    start();


    return {
      layout,
      sync,
      rest(on) {
        resting = on;
        settle();
      },
      scanning(next) {
        progress = next;
        draw();
      },
      ping(ids) {
        const at = performance.now();
        for (const id of ids) pings.push({ id, at });
      },
      hail(id, on) {
        hailed = on ? id : hailed === id ? null : hailed;
        draw();
      },
    };
  };
})();
