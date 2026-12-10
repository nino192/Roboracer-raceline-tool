// Map view: map image, raw points (Edit mode) or the spline (Generate mode), pan / zoom and point editing.
var RT = window.RT || (window.RT = {});

// Shared UI state (not part of undo).
RT.ui = RT.ui || { sel: [], hoverS: null, hoverRaw: null, tool: 'add' };   // Add first: an empty map is clicked to place points

// Same colour map as waypoint_visualizer.cpp speed_color(): blue (slow) .. red (fast).
RT.speedColor = function (t) {
  t = 0.125 + 0.75 * Math.min(1, Math.max(0, t));
  var c = function (x) { return Math.round(255 * Math.min(1, Math.max(0, 1.5 - Math.abs(x)))); };
  return 'rgb(' + c(4 * t - 3) + ',' + c(4 * t - 2) + ',' + c(4 * t - 1) + ')';
};

RT.MapView = function (canvas) {
  var S = RT.state, ui = RT.ui, ctx = canvas.getContext('2d');
  var view = { cx: 0, cy: 0, scale: 40 }, W = 1, H = 1, dpr = 1;
  var drag = null, mouse = null, spaceDown = false;
  var HIT = 8, CURVE_HIT = 12;     // pixels
  var LINE_COLOR = '#22c55e';      // spline without a velocity profile

  function toScreen(x, y) { return [W / 2 + (x - view.cx) * view.scale, H / 2 - (y - view.cy) * view.scale]; }
  function toWorld(sx, sy) { return [view.cx + (sx - W / 2) / view.scale, view.cy - (sy - H / 2) / view.scale]; }

  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    draw();
  }

  // Fit the view to a list of world points.
  function fit(pts) {
    if (!pts || !pts.length) return;
    var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    view.cx = (x0 + x1) / 2; view.cy = (y0 + y1) / 2;
    view.scale = Math.min(W / Math.max(x1 - x0, 0.5), H / Math.max(y1 - y0, 0.5)) * 0.9;
    draw();
  }

  function fitAll() {
    var p = S.project, pts = p.mode === 'edit' ? p.raw : p.points;
    if (pts.length) fit(pts);
    else if (S.map) fit(RT.mapfile.bounds(S.map));
  }

  // ------------------------------------------------------------------ drawing
  function circle(x, y, r, fill, stroke) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
  }

  function arrow(x, y, dx, dy, color) {
    var l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    var L = 22, a = toScreen(x, y), b = [a[0] + dx * L, a[1] - dy * L];
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(b[0] + dx * 6, b[1] - dy * 6);
    ctx.lineTo(b[0] - dy * 5, b[1] - dx * 5); ctx.lineTo(b[0] + dy * 5, b[1] + dx * 5); ctx.closePath(); ctx.fill();
  }

  function drawMap() {
    var m = S.map;
    if (!m) return;
    ctx.save();
    ctx.setTransform(dpr * view.scale, 0, 0, -dpr * view.scale, dpr * (W / 2 - view.cx * view.scale), dpr * (H / 2 + view.cy * view.scale));
    var T = RT.mapfile.imageTransform(m);
    ctx.transform(T[0], T[1], T[2], T[3], T[4], T[5]);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(m.canvas, 0, 0);
    ctx.restore();
  }

  function drawAxes() {   // map frame origin, 1 m axes: x red, y green
    var o = toScreen(0, 0), x = toScreen(1, 0), y = toScreen(0, 1);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ef4444'; ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(x[0], x[1]); ctx.stroke();
    ctx.strokeStyle = '#22c55e'; ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(y[0], y[1]); ctx.stroke();
  }

  function vRange(vals) {
    var vs = vals.filter(function (v) { return v != null; });
    if (!vs.length) return null;
    var a = Math.min.apply(null, vs), b = Math.max.apply(null, vs);
    return { min: a, span: b - a > 1e-6 ? b - a : 0 };
  }

  function drawRaw() {
    var raw = S.project.raw, n = raw.length;
    if (!n) return;
    var sel = {}; ui.sel.forEach(function (i) { sel[i] = true; });
    var vr = vRange(raw.map(function (r) { return r[2]; }));
    ctx.strokeStyle = 'rgba(80,80,80,0.8)'; ctx.lineWidth = 1;
    ctx.beginPath();
    raw.forEach(function (r, i) { var p = toScreen(r[0], r[1]); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
    ctx.stroke();
    var rad = Math.max(1.5, Math.min(4, view.scale * 0.025));
    raw.forEach(function (r, i) {
      var p = toScreen(r[0], r[1]);
      var col = vr && r[2] != null ? RT.speedColor(vr.span ? (r[2] - vr.min) / vr.span : 0.5) : '#2563eb';
      circle(p[0], p[1], sel[i] ? rad + 2.5 : rad, sel[i] ? '#f97316' : col, null);
    });
    if (ui.hoverRaw != null && raw[ui.hoverRaw]) { var h = toScreen(raw[ui.hoverRaw][0], raw[ui.hoverRaw][1]); circle(h[0], h[1], rad + 5, null, '#111'); }
    var a = toScreen(raw[0][0], raw[0][1]);
    circle(a[0], a[1], 7, null, '#16a34a');
    if (n > 1) arrow(raw[0][0], raw[0][1], raw[1][0] - raw[0][0], raw[1][1] - raw[0][1], '#16a34a');
    var e = toScreen(raw[n - 1][0], raw[n - 1][1]);
    ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 2; ctx.strokeRect(e[0] - 6, e[1] - 6, 12, 12);
  }

  function drawSpline() {
    var p = S.project, d = S.derived().dense;
    if (d) {
      var r = RT.geometry.resample(d, Math.max(0.02, 3 / view.scale)), has = RT.profile.has(p.profile);
      var vs = has ? r.s.map(function (s) { return RT.profile.evalAt(p.profile, s / r.L); }) : null, vr = has ? vRange(vs) : null;
      var seg = RT.geometry.arcOfPoints(d, p.points.length, ui.sel);
      if (seg) {   // selected segment: wide orange band under the line
        var stp = Math.max(0.02, 3 / view.scale), q = RT.geometry.at(d, seg.s0), a0 = toScreen(q.x, q.y);
        ctx.strokeStyle = 'rgba(249,115,22,0.45)'; ctx.lineWidth = 14; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(a0[0], a0[1]);
        for (var t = stp; t < seg.len + stp; t += stp) { q = RT.geometry.at(d, seg.s0 + Math.min(t, seg.len)); var b0 = toScreen(q.x, q.y); ctx.lineTo(b0[0], b0[1]); }
        ctx.stroke();
      }
      ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var i = 0; i < r.n; i++) {
        var j = (i + 1) % r.n, a = toScreen(r.x[i], r.y[i]), b = toScreen(r.x[j], r.y[j]);
        ctx.strokeStyle = has ? RT.speedColor(vr.span ? (vs[i] - vr.min) / vr.span : 0.5) : LINE_COLOR;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
      ctx.lineCap = 'butt';
      var s0 = RT.geometry.at(d, 0);
      arrow(s0.x, s0.y, s0.hx, s0.hy, '#111');
      if (ui.hoverS != null) { var h = RT.geometry.at(d, ui.hoverS), hp = toScreen(h.x, h.y); circle(hp[0], hp[1], 8, null, '#111'); }
    } else if (p.points.length > 1) {
      ctx.strokeStyle = LINE_COLOR; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.beginPath();
      p.points.forEach(function (q, i) { var s = toScreen(q[0], q[1]); if (i) ctx.lineTo(s[0], s[1]); else ctx.moveTo(s[0], s[1]); });
      ctx.stroke(); ctx.setLineDash([]);
    }
    var sel = {}; ui.sel.forEach(function (i) { sel[i] = true; });
    p.points.forEach(function (q, i) {
      var s = toScreen(q[0], q[1]);
      circle(s[0], s[1], i === 0 ? 7 : 5, sel[i] ? '#f97316' : '#fff', '#111');
    });
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#9ca3af'; ctx.fillRect(0, 0, W, H);
    var empty = !S.map && !S.project.raw.length && !S.project.points.length;
    drawMap();
    if (!empty) drawAxes();
    if (S.project.mode === 'edit') drawRaw(); else drawSpline();
    if (drag && drag.type === 'box') {
      ctx.strokeStyle = '#f97316'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
      ctx.strokeRect(drag.x0, drag.y0, drag.x - drag.x0, drag.y - drag.y0); ctx.setLineDash([]);
    }
    if (mouse) {
      var w = toWorld(mouse[0], mouse[1]);
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(6, H - 24, 170, 18);
      ctx.fillStyle = '#111'; ctx.font = '12px monospace';
      ctx.fillText('x ' + w[0].toFixed(3) + '  y ' + w[1].toFixed(3), 10, H - 11);
    }
    if (empty) {
      ctx.fillStyle = '#111'; ctx.font = '15px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Load a map (.yaml + .pgm), import a raceline CSV, or click to place points (Add tool).', W / 2, H / 2);
      ctx.fillText('Files can also be dropped here.', W / 2, H / 2 + 22);
      ctx.textAlign = 'start';
    }
  }

  // ------------------------------------------------------------------ hit tests
  function hitPoint(pts, sx, sy) {
    var best = HIT, bi = -1;
    for (var i = 0; i < pts.length; i++) {
      var s = toScreen(pts[i][0], pts[i][1]), d = Math.hypot(s[0] - sx, s[1] - sy);
      if (d <= best) { best = d; bi = i; }
    }
    return bi;
  }

  function nearCurve(sx, sy) {
    var d = S.derived().dense;
    if (!d) return null;
    var w = toWorld(sx, sy), c = RT.geometry.closest(d, w[0], w[1]);
    return c.dist * view.scale <= CURVE_HIT ? c : null;
  }

  // ------------------------------------------------------------------ mouse
  function pos(e) { var r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  canvas.addEventListener('mousedown', function (e) {
    var m = pos(e), p = S.project, edit = p.mode === 'edit', pts = edit ? p.raw : p.points;
    // pan: right / middle button, or Space + left button (touchpads)
    if (e.button !== 0 || spaceDown) { drag = { type: 'pan', sx: m[0], sy: m[1], cx: view.cx, cy: view.cy, moved: false }; return; }
    var selecting = edit || ui.tool === 'move', multi = e.ctrlKey || e.shiftKey;
    var hit = hitPoint(pts, m[0], m[1]);
    if (!edit && ui.tool === 'delete' && hit >= 0) {
      S.change(function (pr) { pr.points.splice(hit, 1); });
      ui.sel = [];
      S.redraw();
      return;
    }
    if (hit < 0 && !edit && ui.tool === 'add') {
      var w = toWorld(m[0], m[1]), c = nearCurve(m[0], m[1]), at = c ? c.seg + 1 : p.points.length;
      S.change(function (pr) { pr.points.splice(at, 0, w); });
      ui.sel = [at];
      drag = { type: 'move', idx: [at], last: w, begun: true, moved: true };
      S.redraw();
      return;
    }
    if (hit >= 0) {
      // dragging a selected point moves the whole selection
      if (ui.sel.indexOf(hit) < 0) ui.sel = multi && selecting ? ui.sel.concat([hit]) : [hit];
      else if (multi && selecting) { ui.sel = ui.sel.filter(function (i) { return i !== hit; }); S.redraw(); return; }
      drag = { type: 'move', idx: ui.sel.slice(), last: toWorld(m[0], m[1]), begun: false, moved: false };
      S.redraw();
      return;
    }
    // empty map: box select (Shift / Ctrl adds to the selection); a plain click clears it
    if (selecting) { drag = { type: 'box', x0: m[0], y0: m[1], x: m[0], y: m[1], add: multi }; return; }
    drag = { type: 'pan', sx: m[0], sy: m[1], cx: view.cx, cy: view.cy, moved: false };
  });

  window.addEventListener('mousemove', function (e) {
    var m = pos(e), p = S.project;
    var inside = m[0] >= 0 && m[1] >= 0 && m[0] <= W && m[1] <= H;
    mouse = inside || drag ? m : null;
    if (drag && drag.type === 'pan') {
      if (Math.hypot(m[0] - drag.sx, m[1] - drag.sy) > 3) drag.moved = true;
      view.cx = drag.cx - (m[0] - drag.sx) / view.scale;
      view.cy = drag.cy + (m[1] - drag.sy) / view.scale;
      draw();
      return;
    }
    if (drag && drag.type === 'box') { drag.x = m[0]; drag.y = m[1]; draw(); return; }
    if (drag && drag.type === 'move') {
      var w = toWorld(m[0], m[1]), dx = w[0] - drag.last[0], dy = w[1] - drag.last[1];
      if (!drag.begun) { S.begin(); drag.begun = true; }
      drag.moved = true;
      var pts = p.mode === 'edit' ? p.raw : p.points;
      drag.idx.forEach(function (i) { if (pts[i]) { pts[i][0] += dx; pts[i][1] += dy; } });
      drag.last = w;
      S.touch();
      return;
    }
    if (!inside) { draw(); return; }
    // hover: highlight the same place in the profile view
    if (p.mode === 'edit') {
      var hi = hitPoint(p.raw, m[0], m[1]);
      if ((hi >= 0 ? hi : null) !== ui.hoverRaw) { ui.hoverRaw = hi >= 0 ? hi : null; S.redraw(); return; }
    } else {
      var c = nearCurve(m[0], m[1]), hs = c ? c.s : null;
      if (hs !== ui.hoverS) { ui.hoverS = hs; S.redraw(); return; }
    }
    draw();
  });

  window.addEventListener('mouseup', function () {
    if (!drag) return;
    var d = drag; drag = null;
    if (d.type === 'box') {
      var x0 = Math.min(d.x0, d.x), x1 = Math.max(d.x0, d.x), y0 = Math.min(d.y0, d.y), y1 = Math.max(d.y0, d.y);
      var sel = d.add ? ui.sel.slice() : [];
      if (x1 - x0 > 3 || y1 - y0 > 3) {
        (S.project.mode === 'edit' ? S.project.raw : S.project.points).forEach(function (r, i) {
          var s = toScreen(r[0], r[1]);
          if (s[0] >= x0 && s[0] <= x1 && s[1] >= y0 && s[1] <= y1 && sel.indexOf(i) < 0) sel.push(i);
        });
      }
      ui.sel = sel.sort(function (a, b) { return a - b; });
      S.redraw();
    } else if (d.type === 'move' && d.begun) {
      S.touch();
    }
  });

  // Space held: left drag pans (for touchpads without a middle button)
  window.addEventListener('keydown', function (e) {
    if (e.key === ' ' && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) {
      e.preventDefault();
      if (!spaceDown) { spaceDown = true; canvas.style.cursor = 'grab'; }
    }
  });
  window.addEventListener('keyup', function (e) {
    if (e.key === ' ' && spaceDown) { spaceDown = false; canvas.style.cursor = ''; S.redraw(); }
  });

  canvas.addEventListener('mouseleave', function () { if (!drag) { mouse = null; ui.hoverS = null; ui.hoverRaw = null; S.redraw(); } });

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    var m = pos(e), before = toWorld(m[0], m[1]);
    view.scale *= Math.pow(1.0015, -e.deltaY * (e.deltaMode === 1 ? 30 : 1));
    view.scale = Math.min(5000, Math.max(2, view.scale));
    var after = toWorld(m[0], m[1]);
    view.cx += before[0] - after[0]; view.cy += before[1] - after[1];
    draw();
  }, { passive: false });

  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);

  return { draw: draw, resize: resize, fit: fit, fitAll: fitAll, toScreen: toScreen, toWorld: toWorld };
};
