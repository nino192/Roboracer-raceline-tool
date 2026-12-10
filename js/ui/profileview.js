// Velocity profile view.
//   Generate mode: v over lap distance s, draggable knots, curvature |k| in the background.
//   Edit mode: the recorded v over distance along the raw points (read only).
var RT = window.RT || (window.RT = {});

RT.ProfileView = function (canvas) {
  var S = RT.state, ui = RT.ui, ctx = canvas.getContext('2d');
  var W = 1, H = 1, dpr = 1, drag = null;
  var PAD = { l: 50, r: 66, t: 12, b: 24 }, HIT = 8;
  var vTopFixed = null;   // y scale is frozen while dragging so knots do not run away

  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    draw();
  }

  function niceStep(range, n) {
    var raw = range / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return p * (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10);
  }

  function frame(L, vTop) {
    var pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
    return {
      L: L, vTop: vTop,
      x: function (s) { return PAD.l + s / L * pw; },
      y: function (v) { return PAD.t + ph - v / vTop * ph; },
      s: function (x) { return Math.min(L, Math.max(0, (x - PAD.l) / pw * L)); },
      v: function (y) { return Math.max(0, (PAD.t + ph - y) / ph * vTop); }
    };
  }

  function axes(f, xLabel) {
    ctx.strokeStyle = '#d1d5db'; ctx.fillStyle = '#6b7280'; ctx.font = '11px sans-serif'; ctx.lineWidth = 1;
    var st = niceStep(f.L, 8);
    for (var s = 0; s <= f.L + 1e-9; s += st) {
      ctx.beginPath(); ctx.moveTo(f.x(s), PAD.t); ctx.lineTo(f.x(s), H - PAD.b); ctx.stroke();
      ctx.fillText(s.toFixed(st < 1 ? 1 : 0), f.x(s) - 8, H - 8);
    }
    var vs = niceStep(f.vTop, 4);
    for (var v = 0; v <= f.vTop + 1e-9; v += vs) {
      ctx.beginPath(); ctx.moveTo(PAD.l, f.y(v)); ctx.lineTo(W - PAD.r, f.y(v)); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(v.toFixed(vs < 1 ? 1 : 0), PAD.l - 5, f.y(v) + 4); ctx.textAlign = 'start';
    }
    ctx.fillText(xLabel, W - PAD.r + 4, H - 8);
    ctx.save(); ctx.translate(11, PAD.t + (H - PAD.t - PAD.b) / 2 + 20); ctx.rotate(-Math.PI / 2); ctx.fillText('v [m/s]', 0, 0); ctx.restore();
  }

  function message(text) {
    ctx.fillStyle = '#374151'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(text, W / 2, H / 2); ctx.textAlign = 'start';
  }

  function current() {
    var p = S.project, d = S.derived().dense;
    if (!d) return null;
    var K = p.profile.knots, top = vTopFixed;
    if (top == null) {
      var vmax = K.reduce(function (m, k) { return Math.max(m, k[1]); }, 0);
      top = Math.max(1, vmax * 1.2);
    }
    return { p: p, d: d, f: frame(d.L, top) };
  }

  function drawGenerate() {
    var c = current();
    if (!c) { message('Place at least 3 points to get a lap.'); return; }
    var p = c.p, d = c.d, f = c.f, K = p.profile.knots;
    axes(f, 's [m]');
    var seg = RT.geometry.arcOfPoints(d, p.points.length, ui.sel);
    if (seg) {   // selected segment (may wrap past the end of the lap)
      ctx.fillStyle = 'rgba(249,115,22,0.15)';
      var band = function (s0, s1) { ctx.fillRect(f.x(s0), PAD.t, f.x(s1) - f.x(s0), H - PAD.t - PAD.b); };
      if (seg.s0 + seg.len <= f.L) band(seg.s0, seg.s0 + seg.len);
      else { band(seg.s0, f.L); band(0, seg.s0 + seg.len - f.L); }
    }
    // curvature |k| as a faint background, own scale on the right
    var kmax = 1e-9; d.k.forEach(function (k) { kmax = Math.max(kmax, Math.abs(k)); });
    ctx.fillStyle = 'rgba(147,51,234,0.12)'; ctx.beginPath(); ctx.moveTo(f.x(0), H - PAD.b);
    var step = Math.max(1, Math.floor(d.x.length / 600));
    for (var i = 0; i < d.x.length; i += step) ctx.lineTo(f.x(d.s[i]), H - PAD.b - Math.abs(d.k[i]) / kmax * (H - PAD.t - PAD.b));
    ctx.lineTo(f.x(d.L), H - PAD.b); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(147,51,234,0.7)'; ctx.font = '11px sans-serif';
    ctx.fillText('|κ| ' + kmax.toFixed(2), W - PAD.r + 4, PAD.t + 10);
    ctx.fillText('R ' + (1 / kmax).toFixed(2) + ' m', W - PAD.r + 4, PAD.t + 24);
    if (!RT.profile.has(p.profile)) {
      message('No velocity profile: export writes x, y only. Double-click to add a knot, or run "Speed from curvature".');
    } else {
      var vals = [], vmin = Infinity, vmax = -Infinity, n = 400;
      for (i = 0; i <= n; i++) { var v = RT.profile.evalAt(p.profile, i / n); vals.push(v); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v); }
      ctx.lineWidth = 2.5;
      for (i = 0; i < n; i++) {
        ctx.strokeStyle = RT.speedColor(vmax - vmin > 1e-6 ? (vals[i] - vmin) / (vmax - vmin) : 0.5);
        ctx.beginPath(); ctx.moveTo(f.x(i / n * f.L), f.y(vals[i])); ctx.lineTo(f.x((i + 1) / n * f.L), f.y(vals[i + 1])); ctx.stroke();
      }
      var sel = drag && drag.knot != null ? drag.knot : -1;
      K.forEach(function (k, j) {
        ctx.beginPath(); ctx.arc(f.x(k[0] * f.L), f.y(k[1]), K.length > 150 ? 2.5 : 4, 0, 2 * Math.PI);
        ctx.fillStyle = j === sel ? '#f97316' : '#fff'; ctx.fill(); ctx.strokeStyle = '#111'; ctx.lineWidth = 1; ctx.stroke();
      });
    }
    if (ui.hoverS != null) {
      ctx.strokeStyle = '#111'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(f.x(ui.hoverS), PAD.t); ctx.lineTo(f.x(ui.hoverS), H - PAD.b); ctx.stroke(); ctx.setLineDash([]);
      var hv = RT.profile.evalAt(p.profile, ui.hoverS / f.L), hk = RT.geometry.at(d, ui.hoverS).k;
      ctx.fillStyle = '#111'; ctx.font = '11px monospace';
      ctx.fillText('s ' + ui.hoverS.toFixed(2) + ' m' + (hv != null ? '  v ' + hv.toFixed(2) : '') + '  R ' + (Math.abs(1 / hk) > 99 ? '∞' : Math.abs(1 / hk).toFixed(2)),
        Math.min(f.x(ui.hoverS) + 6, W - 230), PAD.t + 12);
    }
  }

  function drawEdit() {
    var raw = S.project.raw;
    if (!raw.length) { message('Edit mode: import a raceline CSV to edit its points.'); return; }
    if (raw[0][2] == null) { message('Edit mode: this CSV has no speed column (x, y only). ' + raw.length + ' points.'); return; }
    var s = [0];
    for (var i = 1; i < raw.length; i++) s.push(s[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
    var vmax = raw.reduce(function (m, r) { return Math.max(m, r[2]); }, 0), f = frame(Math.max(s[s.length - 1], 0.1), Math.max(1, vmax * 1.2));
    axes(f, 'distance [m]');
    ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 1.5; ctx.beginPath();
    raw.forEach(function (r, j) { if (j) ctx.lineTo(f.x(s[j]), f.y(r[2])); else ctx.moveTo(f.x(s[j]), f.y(r[2])); });
    ctx.stroke();
    ui.sel.forEach(function (j) { if (raw[j]) { ctx.fillStyle = '#f97316'; ctx.fillRect(f.x(s[j]) - 2, f.y(raw[j][2]) - 2, 4, 4); } });
    if (ui.hoverRaw != null && raw[ui.hoverRaw]) {
      ctx.strokeStyle = '#111'; ctx.setLineDash([3, 3]); ctx.beginPath();
      ctx.moveTo(f.x(s[ui.hoverRaw]), PAD.t); ctx.lineTo(f.x(s[ui.hoverRaw]), H - PAD.b); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#f9fafb'; ctx.fillRect(0, 0, W, H);
    if (S.project.mode === 'edit') drawEdit(); else drawGenerate();
  }

  // ------------------------------------------------------------------ editing knots (Generate mode)
  function pos(e) { var r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  function hitKnot(c, m) {
    var best = HIT, bi = -1;
    c.p.profile.knots.forEach(function (k, j) {
      var d = Math.hypot(c.f.x(k[0] * c.f.L) - m[0], c.f.y(k[1]) - m[1]);
      if (d <= best) { best = d; bi = j; }
    });
    return bi;
  }

  canvas.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    var c = S.project.mode === 'generate' && current();
    if (!c) return;
    var j = hitKnot(c, pos(e));
    if (j >= 0) S.change(function (p) { p.profile.knots.splice(j, 1); });
  });

  canvas.addEventListener('dblclick', function (e) {
    var c = S.project.mode === 'generate' && current();
    if (!c) return;
    var m = pos(e);
    if (hitKnot(c, m) >= 0) return;
    S.change(function (p) { p.profile.knots.push([c.f.s(m[0]) / c.f.L, c.f.v(m[1])]); RT.profile.sort(p.profile); });
  });

  canvas.addEventListener('mousedown', function (e) {
    if (e.button !== 0 || S.project.mode !== 'generate') return;
    var c = current();
    if (!c) return;
    var j = hitKnot(c, pos(e));
    if (j < 0) return;
    vTopFixed = c.f.vTop;
    drag = { knot: j, begun: false };
  });

  window.addEventListener('mousemove', function (e) {
    var m = pos(e);
    if (drag) {
      var c = current(), K = S.project.profile.knots, j = drag.knot, n = K.length;
      if (!drag.begun) { S.begin(); drag.begun = true; }
      var u = c.f.s(m[0]) / c.f.L, eps = 1e-4;
      var lo = j > 0 ? K[j - 1][0] + eps : 0, hi = j < n - 1 ? K[j + 1][0] - eps : 1 - eps;   // knots keep their order
      K[j][0] = Math.min(hi, Math.max(lo, u));
      K[j][1] = Math.round(c.f.v(m[1]) * 100) / 100;
      S.touch();
      return;
    }
    if (S.project.mode !== 'generate') return;
    var inside = m[0] >= PAD.l && m[0] <= W - PAD.r && m[1] >= 0 && m[1] <= H;
    var c2 = inside && current(), hs = c2 ? c2.f.s(m[0]) : null;
    if (hs !== ui.hoverS && (inside || ui.hoverS != null) && e.target === canvas) { ui.hoverS = hs; S.redraw(); }
  });

  window.addEventListener('mouseup', function () {
    if (!drag) return;
    drag = null; vTopFixed = null;
    S.touch();
  });

  canvas.addEventListener('mouseleave', function () { if (!drag && ui.hoverS != null) { ui.hoverS = null; S.redraw(); } });

  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);

  return { draw: draw, resize: resize };
};
