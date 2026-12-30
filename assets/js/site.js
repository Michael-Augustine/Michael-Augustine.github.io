(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Theme ---------- */
  var colors = {};
  function readColors() {
    var s = getComputedStyle(root);
    ['bg', 'line', 'text', 'soft', 'right', 'left'].forEach(function (k) {
      colors[k] = s.getPropertyValue('--' + k).trim();
    });
  }
  readColors();
  document.querySelector('.theme').addEventListener('click', function () {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('theme', root.dataset.theme); } catch (e) { /* private mode */ }
    readColors();
    render();
  });

  /* ---------- Current section in the bar ---------- */
  var navLinks = [].slice.call(document.querySelectorAll('.bar nav a'));
  function markSection() {
    var current = null;
    navLinks.forEach(function (a) {
      if (document.querySelector(a.hash).getBoundingClientRect().top < innerHeight * 0.4) current = a;
    });
    if (innerHeight + scrollY >= document.body.scrollHeight - 4) current = navLinks[navLinks.length - 1];
    navLinks.forEach(function (a) { a.classList.toggle('on', a === current); });
  }
  addEventListener('scroll', markSection, { passive: true });
  markSection();

  /* ---------- Cyclist ----------
     Meters, origin at the bottom bracket, x forward, y up, z to the rider's right.
     Legs and arms are solved with two-bone inverse kinematics, so the angles shown are measured. */
  var canvas = $('rider'), ctx = canvas.getContext('2d');
  var W = 0, H = 0, yaw = -0.5, spin = 0, crank = 0.9, last = 0, drag = null, visible = true;
  var CRANK = 0.17;

  function joint(a, b, l1, l2, dir) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.001);
    var k = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    var h = Math.sqrt(Math.max(0, l1 * l1 - k * k)) * dir;
    return [a[0] + dx / d * k - dy / d * h, a[1] + dy / d * k + dx / d * h, (a[2] + b[2]) / 2];
  }
  function angle(a, b, c) {
    var u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    var dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    return Math.acos(dot / (Math.hypot(u[0], u[1], u[2]) * Math.hypot(v[0], v[1], v[2]))) * 180 / Math.PI;
  }
  function limb(side, phase) {
    var z = side * 0.1;
    var pedal = [CRANK * Math.sin(phase), CRANK * Math.cos(phase), side * 0.12];
    var ankle = [pedal[0] - 0.1, pedal[1] + 0.09, side * 0.12];
    var hip = [-0.2, 0.74, z];
    var shoulder = [0.27, 1.14, side * 0.18], wrist = [0.6, 0.8, side * 0.2];
    return {
      hip: hip, ankle: ankle, toe: [pedal[0] + 0.05, pedal[1] + 0.02, side * 0.12], pedal: pedal,
      knee: joint(hip, ankle, 0.43, 0.44, 1),
      shoulder: shoulder, wrist: wrist, elbow: joint(shoulder, wrist, 0.29, 0.26, -1)
    };
  }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function pose() {
    var r = limb(1, crank), l = limb(-1, crank + Math.PI);
    var pelvis = mix(r.hip, l.hip, 0.5), neck = mix(r.shoulder, l.shoulder, 0.5), head = [0.4, 1.36, 0];
    // Center of mass from standard body-segment weights.
    var parts = [[head, 0.081], [mix(pelvis, neck, 0.5), 0.497]];
    [r, l].forEach(function (s) {
      parts.push([mix(s.shoulder, s.elbow, 0.44), 0.028], [mix(s.elbow, s.wrist, 0.6), 0.022],
        [mix(s.hip, s.knee, 0.43), 0.1], [mix(s.knee, s.ankle, 0.43), 0.0465], [mix(s.ankle, s.toe, 0.5), 0.0145]);
    });
    var com = [0, 0, 0], total = 0;
    parts.forEach(function (p) { total += p[1]; for (var i = 0; i < 3; i++) com[i] += p[0][i] * p[1]; });
    return { r: r, l: l, pelvis: pelvis, neck: neck, head: head, com: com.map(function (v) { return v / total; }) };
  }

  function project(p) {
    var x = p[0] - 0.1, y = p[1] - 0.52, z = p[2], a = yaw + spin;
    var X = x * Math.cos(a) + z * Math.sin(a), Z = -x * Math.sin(a) + z * Math.cos(a);
    var tilt = 0.12, Y = y * Math.cos(tilt) - Z * Math.sin(tilt);
    Z = Z * Math.cos(tilt) + y * Math.sin(tilt);
    var scale = Math.min(W / 1.95, H / 2.35) * 4.2 / (4.2 - Z);
    return [W / 2 + X * scale, H * 0.47 - Y * scale, Z];
  }
  function stroke(points, color, width, alpha, dash) {
    ctx.beginPath();
    points.forEach(function (p, i) { var q = project(p); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  function dot(p, color, r) {
    var q = project(p);
    ctx.beginPath(); ctx.arc(q[0], q[1], r, 0, 7); ctx.fillStyle = colors.bg; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = color; ctx.stroke();
  }
  function ring(cx, cy, z, r) {
    var pts = [];
    for (var i = 0; i <= 60; i++) pts.push([cx + r * Math.cos(i * Math.PI / 30), cy + r * Math.sin(i * Math.PI / 30), z]);
    return pts;
  }
  function side(s, color) {
    stroke([s.hip, s.knee, s.ankle, s.toe], color, 5);
    stroke([s.shoulder, s.elbow, s.wrist], color, 5);
    [s.hip, s.knee, s.ankle, s.toe, s.shoulder, s.elbow, s.wrist].forEach(function (p) { dot(p, color, 5.5); });
  }

  function render() {
    if (!W) return;
    var p = pose(), g = -0.27, i;
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = ctx.lineJoin = 'round';

    for (i = -4; i <= 4; i++) {
      stroke([[-1, g, i * 0.2], [1.2, g, i * 0.2]], colors.line, 1, 0.9);
      stroke([[0.1 + i * 0.27, g, -0.8], [0.1 + i * 0.27, g, 0.8]], colors.line, 1, 0.9);
    }
    // Bike
    var rear = [-0.42, 0.07, 0], front = [0.6, 0.07, 0], seat = [-0.17, 0.6, 0], bars = [0.45, 0.62, 0], bb = [0, 0, 0];
    [rear, front].forEach(function (c) { stroke(ring(c[0], c[1], 0, 0.335), colors.soft, 2, 0.6); });
    stroke([bb, seat, rear, bb, [0.47, 0.5, 0], [-0.15, 0.53, 0]], colors.soft, 2, 0.6);
    stroke([bars, front], colors.soft, 2, 0.6);
    stroke([seat, [-0.19, 0.67, 0]], colors.soft, 2, 0.6);
    stroke([[-0.3, 0.68, 0], [-0.08, 0.67, 0]], colors.soft, 4, 0.6);
    stroke([bars, [0.47, 0.76, 0]], colors.soft, 2, 0.6);
    stroke([p.l.wrist, [0.5, 0.76, -0.2], [0.5, 0.76, 0.2], p.r.wrist], colors.soft, 2, 0.6);
    stroke(ring(0, 0, 0.05, 0.09), colors.soft, 1.5, 0.6);
    stroke([p.l.pedal, [0, 0, -0.07], [0, 0, 0.07], p.r.pedal], colors.soft, 3, 0.8);

    // Body: draw the far side first
    var rightFar = project(p.r.hip)[2] < project(p.l.hip)[2];
    if (rightFar) side(p.r, colors.right); else side(p.l, colors.left);
    stroke([p.pelvis, p.neck, p.head], colors.text, 5);
    stroke([p.l.hip, p.r.hip], colors.text, 5);
    stroke([p.l.shoulder, p.r.shoulder], colors.text, 5);
    var h = project(p.head), hr = Math.min(W / 1.95, H / 2.35) * 0.1;
    ctx.beginPath(); ctx.arc(h[0], h[1], hr, 0, 7); ctx.fillStyle = colors.bg; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = colors.text; ctx.stroke();
    if (rightFar) side(p.l, colors.left); else side(p.r, colors.right);

    // Center of mass, dropped to the ground
    stroke([p.com, [p.com[0], g, p.com[2]]], colors.text, 1.5, 0.8, [4, 5]);
    var c = project(p.com);
    ctx.beginPath(); ctx.arc(c[0], c[1], 8, 0, 7); ctx.fillStyle = colors.text; ctx.fill();
    ctx.font = '500 14px Geist, sans-serif'; ctx.textAlign = 'right';
    ctx.lineWidth = 5; ctx.strokeStyle = colors.bg;
    ctx.strokeText('center of mass', c[0] - 16, c[1] + 5); ctx.fillText('center of mass', c[0] - 16, c[1] + 5);

    // Knee angle beside the near knee
    var near = rightFar ? p.l : p.r, k = project(near.knee);
    var text = Math.round(angle(near.hip, near.knee, near.ankle)) + '°';
    ctx.font = '500 20px "Geist Mono", monospace'; ctx.textAlign = 'left'; ctx.fillStyle = rightFar ? colors.left : colors.right;
    ctx.strokeText(text, k[0] + 15, k[1] - 6); ctx.fillText(text, k[0] + 15, k[1] - 6);

    $('r-knee').textContent = Math.round(angle(p.r.hip, p.r.knee, p.r.ankle)) + '°';
    $('l-knee').textContent = Math.round(angle(p.l.hip, p.l.knee, p.l.ankle)) + '°';
    $('r-hip').textContent = Math.round(angle(p.r.shoulder, p.r.hip, p.r.knee)) + '°';
  }

  function size() {
    var b = canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
    W = b.width; H = b.height;
    canvas.width = Math.round(W * d); canvas.height = Math.round(H * d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    render();
  }
  var cadence = $('cadence');
  if (still) cadence.value = 0;
  function showCadence() { $('cadence-out').textContent = cadence.value + ' rpm'; }
  cadence.addEventListener('input', showCadence); showCadence();

  function frame(t) {
    var dt = Math.min((t - last) / 1000, 0.05); last = t;
    if (visible && !document.hidden) {
      crank += dt * cadence.value / 60 * 2 * Math.PI;
      if (!drag && !still) spin = Math.sin(t / 3800) * 0.28;
      render();
    }
    requestAnimationFrame(frame);
  }
  canvas.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, yaw: yaw }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', function (e) { if (drag) yaw = drag.yaw + (e.clientX - drag.x) * 0.008; });
  ['pointerup', 'pointercancel'].forEach(function (n) { canvas.addEventListener(n, function () { drag = null; }); });
  new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(canvas);
  new ResizeObserver(size).observe(canvas);
  size();
  requestAnimationFrame(frame);

  /* ---------- Small plots ---------- */
  function curve(fn, color, extra) {
    var d = '';
    for (var i = 0; i <= 300; i++) d += (i ? 'L' : 'M') + i * 2 + ' ' + fn(i / 300).toFixed(1);
    return '<path d="' + d + '" style="stroke:var(--' + color + ')" ' + (extra || '') + '/>';
  }
  function bind(input, draw) { input.addEventListener('input', draw); draw(); }

  // Clock sync: the same movement recorded by two systems
  var offset = $('offset'), syncSvg = document.querySelector('#sync svg');
  function move(t) { return Math.sin(t * 5.2) * 0.55 + Math.sin(t * 11.7 + 0.8) * 0.3 + Math.sin(t * 2.1) * 0.15; }
  bind(offset, function () {
    var ms = Number(offset.value), sum = 0;
    for (var i = 0; i <= 300; i++) sum += Math.abs(move(i / 150) - move(i / 150 + ms / 1000));
    syncSvg.innerHTML = curve(function (u) { return 130 - move(u * 2) * 105; }, 'right') +
      curve(function (u) { return 130 - move(u * 2 + ms / 1000) * 105; }, 'left');
    $('offset-out').textContent = (ms > 0 ? '+' : '') + ms + ' ms';
    var err = $('sync-err');
    err.textContent = ms === 0 ? 'in sync' : 'mismatch ' + Math.round(sum / 301 * 100) + '%';
    err.className = ms === 0 ? 'good' : '';
  });

  // Fiber sensors: about 1.2 pm of shift per microstrain near 1550 nm
  var strain = $('strain'), fiberSvg = document.querySelector('#fiber svg');
  bind(strain, function () {
    var peaks = [[1550 + strain.value * 0.0012, 0.42, 'right'], [1551.4, 0.5, 'left'], [1553, 0.46, 'third']];
    function one(u, p) { var d = (1549 + u * 5 - p[0]) / 0.2; return p[1] * Math.exp(-d * d / 2); }
    fiberSvg.innerHTML = peaks.map(function (p) {
      return curve(function (u) { return 252 - one(u, p) * 240; }, p[2], 'opacity=".9"');
    }).join('') + curve(function (u) {
      return 248 - peaks.reduce(function (s, p) { return s + one(u, p); }, 0) * 240;
    }, 'text');
    $('strain-out').textContent = strain.value + ' µε';
  });

  // Motors: a fault adds a rougher, higher-frequency vibration
  var buttons = [].slice.call(document.querySelectorAll('#motors button')), motorSvg = document.querySelector('#motors svg');
  var speed = [31, 47, 68];
  function drawMotors() {
    var bad = buttons.map(function (b) { return b.getAttribute('aria-pressed') === 'true'; });
    motorSvg.innerHTML = curve(function (u) {
      var y = 0;
      bad.forEach(function (f, i) {
        y += Math.sin(u * speed[i]) * 15;
        if (f) y += Math.sin(u * speed[i] * 3.7 + i) * 15 * (0.5 + 0.5 * Math.sin(u * speed[i] * 0.5));
      });
      return 130 - y;
    }, bad.some(Boolean) ? 'left' : 'right');
    $('motor-case').textContent = 'case ' + (1 + bad[0] * 1 + bad[1] * 2 + bad[2] * 4) + ' of 8';
  }
  buttons.forEach(function (b) {
    b.addEventListener('click', function () {
      b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true');
      drawMotors();
    });
  });
  drawMotors();

  /* ---------- Copy email ---------- */
  $('copy').addEventListener('click', function () {
    var b = this;
    navigator.clipboard.writeText('pushpamichaeldoss@gmail.com').then(
      function () { b.textContent = 'Copied'; },
      function () { b.textContent = 'Couldn’t copy'; }
    ).then(function () { setTimeout(function () { b.textContent = 'Copy email'; }, 2000); });
  });
})();
