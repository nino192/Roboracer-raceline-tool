// Project file (.json): everything needed to continue editing, including the map image.
// Also the exchange format for future external optimizers: read it, change points / profile, write it back.
var RT = window.RT || (window.RT = {});

RT.projectfile = (function () {
  var KEY = 'raceline-tool:autosave';

  function toJSON(state) {
    var m = state.map;
    return JSON.stringify({
      format: 'raceline-tool', version: 1,
      project: state.project,
      map: m ? { name: m.name, yaml: m.yaml, image: m.canvas.toDataURL('image/png') } : null
    });
  }

  // JSON text -> Promise of {project, map|null}. The stored image is already negated, so it is not negated again.
  function fromJSON(text) {
    var d = JSON.parse(text);
    if (d.format !== 'raceline-tool') throw new Error('not a raceline-tool project file');
    if (!d.map) return Promise.resolve({ project: d.project, map: null });
    return RT.mapfile.imageToCanvas(d.map.image, false).then(function (c) {
      return { project: d.project, map: RT.mapfile.build(d.map.yaml, c, d.map.name) };
    });
  }

  function autosave(state) {
    try {
      localStorage.setItem(KEY, toJSON(state));
    } catch (e) {
      // storage full or unavailable (some browsers on file://): autosave is a convenience only
    }
  }

  function restore() {
    var t = null;
    try { t = localStorage.getItem(KEY); } catch (e) { /* unavailable */ }
    return t ? fromJSON(t) : Promise.resolve(null);
  }

  return { toJSON: toJSON, fromJSON: fromJSON, autosave: autosave, restore: restore };
})();
