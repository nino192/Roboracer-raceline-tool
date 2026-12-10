// The single project state, undo/redo, change events, and derived geometry (spline, dense samples).
var RT = window.RT || (window.RT = {});

RT.state = (function () {
  function newProject() {
    return {
      mode: 'generate',
      raw: [],                 // Edit mode: recorded points [x, y, v|null], in driving order
      points: [],              // Generate mode: spline control points [x, y], point 0 = start of the lap
      profile: RT.profile.empty(),
      settings: { exportSpacing: 0.05, exportWithV: true, fitSpacing: 0.5, lapTol: 0.3, lapMin: 5 }
    };
  }

  var S = {
    project: newProject(),
    map: null,               // runtime map object (RT.mapfile.build), not part of undo
    undoStack: [], redoStack: [], listeners: [], cache: null
  };
  var LIMIT = 200;

  function snapshot() {
    return JSON.stringify(S.project);
  }

  function emit(what) {
    S.cache = null;
    S.listeners.forEach(function (f) { f(what || 'change'); });
  }

  // Record the current state for undo. Call once before an edit (or at the start of a drag).
  S.begin = function () {
    S.undoStack.push(snapshot());
    if (S.undoStack.length > LIMIT) S.undoStack.shift();
    S.redoStack = [];
  };

  // One undoable edit.
  S.change = function (fn) {
    S.begin();
    fn(S.project);
    emit();
  };

  // Live update during a drag (undo point was recorded by begin()).
  S.touch = function () { emit(); };

  // Selection / hover / view changes: redraw only.
  S.redraw = function () { S.listeners.forEach(function (f) { f('redraw'); }); };

  S.undo = function () {
    if (!S.undoStack.length) return;
    S.redoStack.push(snapshot());
    S.project = JSON.parse(S.undoStack.pop());
    emit('undo');
  };

  S.redo = function () {
    if (!S.redoStack.length) return;
    S.undoStack.push(snapshot());
    S.project = JSON.parse(S.redoStack.pop());
    emit('undo');
  };

  S.replace = function (project) {
    S.begin();
    var p = newProject();
    Object.keys(p).forEach(function (k) { if (project[k] !== undefined) p[k] = project[k]; });
    p.settings = Object.assign(newProject().settings, project.settings || {});
    p.profile = Object.assign(RT.profile.empty(), project.profile || {});
    S.project = p;
    emit('load');
  };

  S.setMap = function (map) {
    S.map = map;
    emit('map');
  };

  S.on = function (f) { S.listeners.push(f); };

  // Spline + dense samples of the current control points (null with fewer than 3 points). Cached until the next change.
  S.derived = function () {
    if (S.cache) return S.cache;
    var sp = RT.spline.fit(S.project.points);
    S.cache = { sp: sp, dense: sp ? RT.geometry.sample(sp) : null };
    return S.cache;
  };

  S.newProject = newProject;
  return S;
})();
