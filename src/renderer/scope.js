// The radar scope: every repo is a blip. Drawn on a canvas; everything it shows is also in the list.
(function () {
  const TAU = Math.PI * 2;
  const ZONES = [
    { r: 0.4, label: 'work in progress' },
    { r: 0.66, label: 'to push or pull' },
    { r: 0.85, label: 'stale' },
    { r: 1, label: 'clean' },
  ];

  window.createScope = function createScope(canvas) {
    const ctx = canvas.getContext('2d');
    const backdrop = document.createElement('canvas');
    let size = 0;
    let ratio = 1;

    const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

    // The parts that never move are drawn once per resize and copied in every frame.
    function drawBackdrop() {
      backdrop.width = canvas.width;
      backdrop.height = canvas.height;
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
      for (const { r } of ZONES) {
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

      // Each ring says what lives inside it, written along the empty bearing just right of north.
      g.fillStyle = 'rgb(143 240 180 / .42)';
      g.font = `400 ${Math.max(10, Math.round(size / 52))}px Barlow, sans-serif`;
      g.textAlign = 'left';
      g.textBaseline = 'bottom';
      let inner = 0;
      for (const { r, label } of ZONES) {
        const y = c - R * (inner + (r - inner) / 2);
        if (r - inner > 0.12) g.fillText(label, c + 6, y + 6);
        inner = r;
      }

      g.beginPath();
      g.arc(c, c, R, 0, TAU);
      g.strokeStyle = 'rgb(143 240 180 / .5)';
      g.lineWidth = 1.5;
      g.stroke();
    }

    function layout() {
      ratio = devicePixelRatio || 1;
      size = canvas.clientWidth;
      canvas.width = Math.round(size * ratio);
      canvas.height = Math.round(size * ratio);
      drawBackdrop();
      draw();
    }

    function draw() {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(backdrop, 0, 0);
    }

    new ResizeObserver(layout).observe(canvas);
    document.fonts.ready.then(layout);

    return { layout, css };
  };
})();
