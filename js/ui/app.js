// Wiring: toolbar, sidebar, file loading, export, keyboard shortcuts, autosave.
(function () {
  var S = RT.state, ui = RT.ui;
  var $ = function (id) { return document.getElementById(id); };
  var mapView = RT.MapView($('map')), profView = RT.ProfileView($('profile'));
  var lastCsvName = null;

  // ------------------------------------------------------------------ messages
  var msgTimer = null;
  function say(text, kind) {
    var el = $('msg');
    el.textContent = text;
    el.className = 'msg ' + (kind || '');
    clearTimeout(msgTimer);
    if (kind !== 'err') msgTimer = setTimeout(function () { el.textContent = ''; }, 6000);
  }
  function guard(fn) {
    return function () {
      try { fn.apply(this, arguments); } catch (e) { say(e.message, 'err'); console.error(e); }
    };
  }

  // ------------------------------------------------------------------ actions
  function setMode(mode) {
    if (S.project.mode === mode) return;
    S.change(function (p) { p.mode = mode; });
    ui.sel = []; ui.hoverS = null; ui.hoverRaw = null;
    S.redraw();
  }

  // Spline from the raw points (Edit -> Generate). Recorded speeds become profile knots at the control points.
  function generateFromRaw() {
    var p = S.project;
    if (p.raw.length < 3) throw new Error('need at least 3 points in Edit mode');
    var cp = RT.fit.controlPoints(p.raw, p.settings.fitSpacing), pts = [], vs = [];
    cp.points.forEach(function (q, i) {   // drop exact duplicates so the spline indices match
      var last = pts[pts.length - 1];
      if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-9) { pts.push(q); vs.push(cp.v[i]); }
    });
    var sp = RT.spline.fit(pts);
    if (!sp || sp.n !== pts.length) throw new Error('could not fit a spline through these points');
    var d = RT.geometry.sample(sp), knots = [];
    if (vs[0] != null) pts.forEach(function (q, i) { knots.push([d.segStart[i] / d.L, vs[i]]); });
    S.change(function (pr) {
      pr.points = pts;
      pr.profile = { knots: knots, vMin: pr.profile.vMin, vMax: pr.profile.vMax };
      pr.mode = 'generate';
    });
    ui.sel = [];
    say(pts.length + ' control points from ' + p.raw.length + ' recorded points' + (knots.length ? ', speeds kept as velocity profile' : ''), 'ok');
  }

  // Spline -> raw points at the export spacing (Generate -> Edit), with v if there is a profile.
  function splineToRaw() {
    var p = S.project, d = S.derived().dense;
    if (!d) throw new Error('need at least 3 control points');
    var r = RT.geometry.resample(d, p.settings.exportSpacing), has = RT.profile.has(p.profile);
    S.change(function (pr) {
      pr.raw = r.x.map(function (x, i) { return [x, r.y[i], has ? RT.profile.evalAt(pr.profile, r.s[i] / r.L) : null]; });
      pr.mode = 'edit';
    });
    ui.sel = [];
    say('spline resampled to ' + r.n + ' points for editing', 'ok');
  }

  function keepFirstLap() {
    var p = S.project, lap = RT.fit.firstLap(p.raw, p.settings.lapTol, p.settings.lapMin);
    if (!lap) throw new Error('the path never comes back within ' + p.settings.lapTol + ' m of itself (after at least ' + p.settings.lapMin + ' m); raise the tolerance or delete points by hand');
    var before = p.raw.length;
    S.change(function (pr) { pr.raw = pr.raw.slice(lap.start, lap.end); });
    ui.sel = [];
    say('kept points ' + lap.start + '..' + (lap.end - 1) + ': dropped ' + lap.start + ' before and ' + (before - lap.end) + ' after the lap', 'ok');
  }

  function deleteSelected() {
    if (!ui.sel.length) return;
    var del = {}; ui.sel.forEach(function (i) { del[i] = true; });
    var key = S.project.mode === 'edit' ? 'raw' : 'points', n = ui.sel.length;
    S.change(function (p) { p[key] = p[key].filter(function (q, i) { return !del[i]; }); });
    ui.sel = [];
    say('deleted ' + n + ' point' + (n > 1 ? 's' : ''));
  }

  function reverse() {
    if (S.project.mode === 'edit') {
      S.change(function (p) { p.raw.reverse(); });
    } else {
      // keep point 0 as the start, drive the other way round: s -> L - s, i.e. u -> 1 - u
      S.change(function (p) {
        if (p.points.length > 1) p.points = [p.points[0]].concat(p.points.slice(1).reverse());
        RT.profile.reverse(p.profile);
      });
    }
    ui.sel = [];
    say('direction reversed');
  }

  function makeStart() {
    if (ui.sel.length !== 1) throw new Error('select exactly one control point');
    var k = ui.sel[0], d = S.derived().dense;
    if (!d) throw new Error('need at least 3 control points');
    var du = d.segStart[k] / d.L;
    S.change(function (p) {
      p.points = p.points.slice(k).concat(p.points.slice(0, k));
      RT.profile.shift(p.profile, du);
    });
    ui.sel = [0];
    say('point ' + k + ' is now the start of the lap');
  }

  // ------------------------------------------------------------------ segment velocity
  function currentSegment() {
    var p = S.project;
    return p.mode === 'generate' ? RT.geometry.arcOfPoints(S.derived().dense, p.points.length, ui.sel) : null;
  }

  function numIn(id, what) {
    var v = parseFloat($(id).value);
    if (isNaN(v) || v < 0) throw new Error('enter ' + what);
    return v;
  }

  function applySegment() {
    var p = S.project, d = S.derived().dense, seg = currentSegment(), type = $('segType').value;
    if (!seg) throw new Error('select at least 2 control points to mark the segment');
    if (!RT.profile.has(p.profile)) throw new Error('set a velocity profile for the whole lap first (constant, or Speed from curvature), then change the segment');
    var inside = function (prof) {   // knot positions of `prof` inside the segment, plus both ends
      var ds = [0, seg.lu];
      prof.knots.forEach(function (k) { var x = RT.profile.wrapU(k[0] - seg.u0); if (x > 0 && x < seg.lu) ds.push(x); });
      return ds.sort(function (a, b) { return a - b; });
    };
    var inner, what;
    if (type === 'constant') {
      var v = numIn('segV', 'a speed');
      inner = [[0, v], [seg.lu, v]]; what = 'constant ' + v + ' m/s';
    } else if (type === 'ramp') {
      var v0 = numIn('segV0', 'a start speed'), v1 = numIn('segV1', 'an end speed');
      inner = [[0, v0], [seg.lu, v1]]; what = 'ramp ' + v0 + ' → ' + v1 + ' m/s';
    } else if (type === 'scale') {
      var k = numIn('segK', 'a factor');
      inner = inside(p.profile).map(function (x) { return [x, RT.profile.evalAt(p.profile, seg.u0 + x) * k]; });
      what = 'scaled × ' + k;
    } else {
      var opt = RT.optimizers.all().find(function (o) { return o.id === 'speed_from_curvature'; });
      var res = RT.optimizers.run(opt.id, p, d, readParams(opt, optInputs[opt.id]), []);
      RT.profile.sort(res.profile);
      inner = inside(res.profile).map(function (x) { return [x, RT.profile.evalAt(res.profile, seg.u0 + x)]; });
      what = 'speed from curvature';
    }
    var blend = parseFloat($('segBlend').value);
    blend = isNaN(blend) || blend < 0 ? 0 : blend;
    S.change(function (pr) { RT.profile.setSegment(pr.profile, seg.u0, seg.lu, inner, blend / d.L); });
    say('segment ' + seg.a + ' → ' + seg.b + ' (s ' + seg.s0.toFixed(2) + ' m, ' + seg.len.toFixed(2) + ' m long): ' + what, 'ok');
  }

  function exportRows() {
    var p = S.project, st = p.settings;
    if (p.mode === 'edit') {
      if (!p.raw.length) throw new Error('nothing to export');
      return { rows: p.raw, withV: st.exportWithV && p.raw[0][2] != null };
    }
    var d = S.derived().dense;
    if (!d) throw new Error('need at least 3 control points');
    var r = RT.geometry.resample(d, st.exportSpacing), withV = st.exportWithV && RT.profile.has(p.profile);
    return {
      rows: r.x.map(function (x, i) { return [x, r.y[i], withV ? RT.profile.evalAt(p.profile, r.s[i] / r.L) : null]; }),
      withV: withV
    };
  }

  function exportCsv() {
    var e = exportRows(), name = $('expName').value.trim() || 'raceline.csv';
    if (!/\.csv$/i.test(name)) name += '.csv';
    var what = e.rows.length + ' points (' + (e.withV ? 'x, y, v' : 'x, y') + ')';
    RT.csv.save(name, RT.csv.format(e.rows, e.withV)).then(function (r) { saved(r, what); })
      .catch(function (err) { say(err.message, 'err'); });
  }

  // Message after saving a file; for downloads, where it went and how to choose the folder.
  function saved(r, what) {
    if (!r) { say('not saved (cancelled)'); return; }
    if (r.picked) say('saved ' + what + ' as ' + r.name, 'ok');
    else say('downloaded ' + what + ' as ' + r.name + ' to your Downloads folder. ' + WHERE_HINT, 'ok');
  }
  var WHERE_HINT = 'To choose the folder each time: Firefox Settings → General → Downloads → "Always ask you where to save files".';

  var optInputs = {};   // optimizer id -> its parameter inputs in the sidebar
  function readParams(opt, inputs) {
    var params = {};
    (opt.params || []).forEach(function (prm) {
      var v = parseFloat(inputs[prm.key].value);
      params[prm.key] = isNaN(v) ? prm.default : v;
    });
    return params;
  }

  function runOptimizer(opt, inputs, out) {
    var params = readParams(opt, inputs);
    var res = RT.optimizers.run(opt.id, S.project, S.derived().dense, params, ui.sel);
    S.change(function (p) {
      if (res.points) p.points = res.points;
      if (res.profile) { p.profile = res.profile; RT.profile.sort(p.profile); }
    });
    if (out) out.textContent = res.summary || '';
    say(opt.name + ': done', 'ok');
  }

  // ------------------------------------------------------------------ files
  function mapLoaded(m) {
    S.setMap(m);
    if (!S.project.raw.length && !S.project.points.length) mapView.fit(RT.mapfile.bounds(m));
    say('map ' + m.name + ': ' + m.w + ' x ' + m.h + ' px, ' + m.res + ' m/px', 'ok');
  }

  function loadMap(files) {   // dropped files
    RT.mapfile.fromFiles(files).then(mapLoaded).catch(function (e) { say(e.message, 'err'); });
  }

  // Picked folder: list its maps; load right away if there is only one.
  var folderMaps = [];
  function openMapFolder(files) {
    return RT.mapfile.scanFolder(files).then(function (r) {
      folderMaps = r.maps;
      var sel = $('mapSelect');
      sel.innerHTML = '';
      if (!r.maps.length) {
        $('rowMapSelect').style.display = 'none';
        throw new Error('no maps in this folder (a map is a .yaml with image: and resolution: next to its image)' +
                        (r.skipped.length ? '\n' + r.skipped.join('\n') : ''));
      }
      var head = document.createElement('option');
      head.textContent = r.maps.length + ' maps: choose one…'; head.value = ''; sel.appendChild(head);
      r.maps.forEach(function (m, i) {
        var o = document.createElement('option'); o.value = i; o.textContent = m.path; sel.appendChild(o);
      });
      $('rowMapSelect').style.display = '';
      if (r.skipped.length) say('skipped: ' + r.skipped.join(', '));
      if (r.maps.length === 1) { sel.value = '0'; return RT.mapfile.loadEntry(r.maps[0]).then(mapLoaded); }
    }).catch(function (e) { say(e.message, 'err'); });
  }

  function loadCsv(file) {
    file.text().then(guard(function (text) {
      var rows = RT.csv.parse(text);
      if (rows.length < 2) throw new Error(file.name + ': no x, y rows found');
      lastCsvName = file.name;
      S.change(function (p) { p.raw = rows; p.mode = 'edit'; });
      ui.sel = [];
      $('expName').value = file.name.replace(/\.csv$/i, '') + '_edited.csv';
      mapView.fit(rows);
      say(file.name + ': ' + rows.length + ' points, ' + (rows[0][2] != null ? 'x, y, v' : 'x, y only'), 'ok');
    }));
  }

  function loadProject(file) {
    file.text().then(function (text) { return RT.projectfile.fromJSON(text); }).then(function (r) {
      if (r.map) S.map = r.map;
      S.replace(r.project);
      ui.sel = [];
      mapView.fitAll();
      say('opened ' + file.name, 'ok');
    }).catch(function (e) { say(e.message, 'err'); });
  }

  function saveProject() {
    var name = (S.map ? S.map.name : 'raceline') + '_raceline_project.json';
    RT.csv.save(name, RT.projectfile.toJSON(S), 'application/json').then(function (r) { saved(r, 'project'); })
      .catch(function (err) { say(err.message, 'err'); });
  }

  function routeFiles(files) {
    var list = Array.prototype.slice.call(files);
    var csv = list.find(function (f) { return /\.(csv|txt)$/i.test(f.name); });
    var json = list.find(function (f) { return /\.json$/i.test(f.name); });
    var mapFiles = list.filter(function (f) { return /\.(ya?ml|pgm|png|jpe?g)$/i.test(f.name); });
    if (json) loadProject(json);
    if (mapFiles.length) loadMap(mapFiles);
    if (csv) loadCsv(csv);
  }

  // ------------------------------------------------------------------ sidebar
  function num(v, d) { return v == null || isNaN(v) ? '-' : v.toFixed(d); }

  function render() {
    var p = S.project, st = p.settings, edit = p.mode === 'edit';
    ui.sel = ui.sel.filter(function (i) { return i < (edit ? p.raw.length : p.points.length); });
    $('modeEdit').classList.toggle('on', edit);
    $('modeGen').classList.toggle('on', !edit);
    $('panelEdit').style.display = edit ? '' : 'none';
    $('panelGen').style.display = edit ? 'none' : '';
    ['panelVel', 'panelSeg', 'panelOpt'].forEach(function (id) { $(id).style.display = edit ? 'none' : ''; });
    $('rowSpacing').style.display = edit ? 'none' : '';
    $('btnUndo').disabled = !S.undoStack.length;
    $('btnRedo').disabled = !S.redoStack.length;
    Array.prototype.forEach.call(document.querySelectorAll('#tools button'), function (b) { b.classList.toggle('on', b.dataset.tool === ui.tool); });
    $('map').style.cursor = !edit && ui.tool === 'delete' ? 'not-allowed' : !edit && ui.tool === 'add' ? 'copy' : 'crosshair';

    var m = S.map;
    $('mapInfo').textContent = m
      ? m.name + '\n' + m.w + ' x ' + m.h + ' px, ' + m.res + ' m/px\norigin ' + [m.ox, m.oy, m.yaw].join(', ')
      : 'no map loaded';

    var hasRawV = p.raw.length && p.raw[0][2] != null;
    $('editInfo').textContent = p.raw.length
      ? p.raw.length + ' points' + (lastCsvName ? ' (' + lastCsvName + ')' : '') + ', ' +
        RT.geometry.polylineLength(p.raw).toFixed(2) + ' m\nspeed column: ' + (hasRawV ? 'yes' : 'no') +
        (ui.sel.length ? '\nselected: ' + ui.sel.length : '')
      : 'no points: import a CSV';

    var d = S.derived().dense, has = RT.profile.has(p.profile);
    if (d) {
      var kmax = 0; d.k.forEach(function (k) { kmax = Math.max(kmax, Math.abs(k)); });
      var vmin = Infinity, vmax = -Infinity;
      if (has) for (var i = 0; i <= 200; i++) { var v = RT.profile.evalAt(p.profile, i / 200); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v); }
      $('genInfo').textContent = p.points.length + ' control points, lap ' + d.L.toFixed(2) + ' m\ntightest radius ' + (kmax > 0 ? (1 / kmax).toFixed(2) : '∞') + ' m' +
        '\nvelocity: ' + (has ? num(vmin, 2) + ' .. ' + num(vmax, 2) + ' m/s (' + p.profile.knots.length + ' knots)' : 'none') +
        (ui.sel.length ? '\nselected: point ' + ui.sel.join(', ') : '');
    } else {
      $('genInfo').textContent = p.points.length + ' control points (need 3 for a lap)';
    }
    var seg = currentSegment();
    $('segInfo').textContent = seg
      ? 'segment: point ' + seg.a + ' → ' + seg.b + ', s ' + seg.s0.toFixed(2) + ' m, ' + seg.len.toFixed(2) + ' m long'
      : 'select 2+ control points (box or Ctrl+click): the stretch between them is the segment';
    $('btnSegApply').disabled = !seg;
    var type = $('segType').value;
    Array.prototype.forEach.call(document.querySelectorAll('[data-seg]'), function (el) { el.style.display = el.dataset.seg === type ? '' : 'none'; });

    // inputs reflect the settings unless the user is typing in them
    [['lapTol', st.lapTol], ['fitSpacing', st.fitSpacing], ['expSpacing', st.exportSpacing],
     ['vMin', p.profile.vMin], ['vMax', p.profile.vMax]].forEach(function (a) {
      var el = $(a[0]);
      if (document.activeElement !== el) el.value = a[1] == null ? '' : a[1];
    });
    $('expWithV').checked = st.exportWithV;

    var info = '', canV = edit ? hasRawV : has;
    try {
      var e = exportRows();
      info = e.rows.length + ' points, columns: ' + (e.withV ? 'x, y, v' : 'x, y');
      if (!e.withV) info += '\n⚠ no v column: the car\'s current pure_pursuit build needs one';
      if (st.exportWithV && !canV) info += '\n(no velocity to export: ' + (edit ? 'CSV had none' : 'set a profile') + ')';
    } catch (err) { info = err.message; }
    $('expInfo').textContent = info;
    $('expInfo').className = 'info' + (info.indexOf('⚠') >= 0 ? ' warn' : '');

    Array.prototype.forEach.call(document.querySelectorAll('#optimizers button'), function (b) { b.disabled = !d; });
  }

  function buildOptimizerForms() {
    var box = $('optimizers');
    RT.optimizers.all().forEach(function (opt) {
      var div = document.createElement('div'), inputs = {};
      optInputs[opt.id] = inputs;
      div.className = 'opt';
      div.innerHTML = '<div class="name"></div><div class="hint"></div>';
      div.querySelector('.name').textContent = opt.name;
      div.querySelector('.hint').textContent = opt.help || '';
      if (opt.details) {
        var det = document.createElement('details'), sum = document.createElement('summary'), pre = document.createElement('div');
        sum.textContent = 'How it works'; pre.className = 'details'; pre.textContent = opt.details;
        det.appendChild(sum); det.appendChild(pre); div.appendChild(det);
      }
      (opt.params || []).forEach(function (prm) {
        var lab = document.createElement('label'), inp = document.createElement('input');
        lab.textContent = prm.label;
        if (prm.help) lab.title = inp.title = prm.help;
        inp.type = 'number'; inp.value = prm.default;
        if (prm.min != null) inp.min = prm.min;
        if (prm.max != null) inp.max = prm.max;
        if (prm.step != null) inp.step = prm.step;
        lab.appendChild(inp); div.appendChild(lab); inputs[prm.key] = inp;
      });
      var b = document.createElement('button');
      var out = document.createElement('div');
      out.className = 'info result';
      b.textContent = 'Run';
      b.addEventListener('click', guard(function () { runOptimizer(opt, inputs, out); }));
      div.appendChild(b);
      div.appendChild(out);
      box.appendChild(div);
    });
  }

  // ------------------------------------------------------------------ events
  function on(id, ev, fn) { $(id).addEventListener(ev, guard(fn)); }

  on('btnMap', 'click', function () { $('fileMap').click(); });
  on('btnCsv', 'click', function () { $('fileCsv').click(); });
  on('btnOpen', 'click', function () { $('fileProject').click(); });
  on('fileMap', 'change', function (e) { if (e.target.files.length) openMapFolder(e.target.files); e.target.value = ''; });
  on('mapSelect', 'change', function (e) {
    var m = folderMaps[+e.target.value];
    if (m) RT.mapfile.loadEntry(m).then(mapLoaded).catch(function (err) { say(err.message, 'err'); });
  });
  on('fileCsv', 'change', function (e) { if (e.target.files[0]) loadCsv(e.target.files[0]); e.target.value = ''; });
  on('fileProject', 'change', function (e) { if (e.target.files[0]) loadProject(e.target.files[0]); e.target.value = ''; });
  on('btnSave', 'click', saveProject);
  on('btnNew', 'click', function () {
    if (!confirm('Start a new raceline? (Undo can bring the current one back.)')) return;
    var settings = S.project.settings;
    S.change(function (p) { var n = S.newProject(); Object.keys(n).forEach(function (k) { p[k] = n[k]; }); p.settings = settings; });
    ui.sel = []; lastCsvName = null;
  });
  on('modeEdit', 'click', function () { setMode('edit'); });
  on('modeGen', 'click', function () { setMode('generate'); });
  on('btnUndo', 'click', function () { S.undo(); });
  on('btnRedo', 'click', function () { S.redo(); });
  on('btnFit', 'click', function () { mapView.fitAll(); });
  on('btnLap', 'click', keepFirstLap);
  on('btnDelSel', 'click', deleteSelected);
  on('btnSelAll', 'click', function () { ui.sel = S.project.raw.map(function (r, i) { return i; }); S.redraw(); });
  on('btnRevRaw', 'click', reverse);
  on('btnRevGen', 'click', reverse);
  on('btnGenerate', 'click', generateFromRaw);
  on('btnToEdit', 'click', splineToRaw);
  on('btnStart', 'click', makeStart);
  on('btnConstV', 'click', function () {
    var v = parseFloat($('constV').value);
    if (isNaN(v) || v < 0) throw new Error('enter a speed');
    S.change(function (p) { p.profile.knots = [[0, v]]; });
  });
  on('btnNoV', 'click', function () { S.change(function (p) { p.profile.knots = []; }); });
  on('btnExport', 'click', exportCsv);
  on('btnSegApply', 'click', applySegment);
  on('segType', 'change', function () { render(); });
  Array.prototype.forEach.call(document.querySelectorAll('#tools button'), function (b) {
    b.addEventListener('click', function () { ui.tool = b.dataset.tool; S.redraw(); });
  });

  // number settings: one undo step per committed value
  function bindSetting(id, apply) {
    $(id).addEventListener('change', guard(function (e) {
      var raw = e.target.value.trim(), v = raw === '' ? null : parseFloat(raw);
      if (v != null && (isNaN(v) || v < 0)) throw new Error('invalid number');
      S.change(function (p) { apply(p, v); });
    }));
  }
  bindSetting('lapTol', function (p, v) { if (v) p.settings.lapTol = v; });
  bindSetting('fitSpacing', function (p, v) { p.settings.fitSpacing = v || 0; });
  bindSetting('expSpacing', function (p, v) { if (v) p.settings.exportSpacing = v; });
  bindSetting('vMin', function (p, v) { p.profile.vMin = v; });
  bindSetting('vMax', function (p, v) { p.profile.vMax = v; });
  on('expWithV', 'change', function (e) { var c = e.target.checked; S.change(function (p) { p.settings.exportWithV = c; }); });

  document.addEventListener('keydown', guard(function (e) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    var k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) S.redo(); else S.undo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); S.redo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'a' && S.project.mode === 'edit') { e.preventDefault(); ui.sel = S.project.raw.map(function (r, i) { return i; }); S.redraw(); }
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); deleteSelected(); }
    else if (k === 'escape') { ui.sel = []; S.redraw(); }
    else if (k === 'f') mapView.fitAll();
    else if (S.project.mode === 'generate' && (k === '1' || k === '2' || k === '3')) { ui.tool = ['move', 'add', 'delete'][+k - 1]; S.redraw(); }
  }));

  // toolbar pop-out menus: click opens / closes, choosing an item or clicking elsewhere closes
  Array.prototype.forEach.call(document.querySelectorAll('.menu'), function (menu) {
    menu.querySelector('.menubtn').addEventListener('click', function (e) {
      e.stopPropagation();
      var wasOpen = menu.classList.contains('open');
      Array.prototype.forEach.call(document.querySelectorAll('.menu.open'), function (m) { m.classList.remove('open'); });
      if (!wasOpen) menu.classList.add('open');
    });
    menu.querySelector('.menulist').addEventListener('click', function () { menu.classList.remove('open'); });
  });
  document.addEventListener('mousedown', function (e) {
    if (!e.target.closest('.menu')) Array.prototype.forEach.call(document.querySelectorAll('.menu.open'), function (m) { m.classList.remove('open'); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') Array.prototype.forEach.call(document.querySelectorAll('.menu.open'), function (m) { m.classList.remove('open'); });
  });

  // buttons and section headers give the focus back after a click, so Space (hold to pan) never re-presses them
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button, summary');
    if (b) b.blur();
  });

  // collapsible sidebar sections: remember which are closed
  var PANELS = 'raceline-tool:panels';
  var closed = {};
  try { closed = JSON.parse(localStorage.getItem(PANELS) || '{}'); } catch (e) { closed = {}; }
  Array.prototype.forEach.call(document.querySelectorAll('aside details.box'), function (d) {
    if (closed[d.id]) d.open = false;
    d.addEventListener('toggle', function () {
      closed[d.id] = !d.open;
      try { localStorage.setItem(PANELS, JSON.stringify(closed)); } catch (e) { /* storage unavailable */ }
    });
  });

  // drag & drop anywhere
  document.addEventListener('dragover', function (e) { e.preventDefault(); document.body.classList.add('dragover'); });
  document.addEventListener('dragleave', function (e) { if (!e.relatedTarget) document.body.classList.remove('dragover'); });
  document.addEventListener('drop', function (e) {
    e.preventDefault(); document.body.classList.remove('dragover');
    if (e.dataTransfer.files.length) routeFiles(e.dataTransfer.files);
  });

  // ------------------------------------------------------------------ redraw + autosave
  var saveTimer = null;
  S.on(function (what) {
    render();
    mapView.draw();
    profView.draw();
    if (what !== 'redraw') {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () { RT.projectfile.autosave(S); }, 500);
    }
  });

  $('expWhere').textContent = RT.csv.canPickLocation()
    ? 'You choose the folder when you export.'
    : 'Exports go to your Downloads folder. ' + WHERE_HINT;

  buildOptimizerForms();
  mapView.resize();
  profView.resize();
  render();

  RT.projectfile.restore().then(function (r) {
    if (!r) return;
    if (r.map) S.map = r.map;
    S.replace(r.project);
    S.undoStack = []; S.redoStack = [];
    render();
    mapView.fitAll();
    say('restored the last session (autosave)');
  }).catch(function () { /* corrupt autosave: start fresh */ });

  RT.app = { mapView: mapView, profView: profView, loadCsv: loadCsv, routeFiles: routeFiles, exportRows: exportRows, openMapFolder: openMapFolder, currentSegment: currentSegment };
})();
