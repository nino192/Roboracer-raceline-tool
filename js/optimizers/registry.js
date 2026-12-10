// Optimizer plugins. An optimizer is a pure function of the project: it gets a copy and returns only what it changes.
//
//   RT.optimizers.register({
//     id: 'my_optimizer', name: 'Shown in the sidebar', help: 'one line of explanation',
//     details: 'longer text under "How it works" (optional)',
//     params: [{key: 'v_max', label: 'v max [m/s]', default: 4, min: 0, max: 20, step: 0.1, help: 'input tooltip'}],
//     run: function (ctx, params) {
//       // ctx.project: deep copy {points, profile, raw, settings}; ctx.dense: RT.geometry.sample() of the points;
//       // ctx.selected: indices of the selected control points (may be empty)
//       return {points: [[x, y], ...], profile: {...}, summary: 'shown after the run'};   // all optional
//     }
//   });
//
// The app builds the parameter form from `params` and applies the result as one undoable change.
// Add a file in js/optimizers/ and a <script> tag in index.html.
var RT = window.RT || (window.RT = {});

RT.optimizers = (function () {
  var list = [];

  function register(opt) {
    if (!opt.id || typeof opt.run !== 'function') throw new Error('optimizer needs an id and a run function');
    list = list.filter(function (o) { return o.id !== opt.id; });
    list.push(opt);
  }

  // Run on a copy of the project; returns the optimizer's result (not applied).
  function run(id, project, dense, params, selected) {
    var opt = list.find(function (o) { return o.id === id; });
    if (!opt) throw new Error('unknown optimizer ' + id);
    return opt.run({ project: JSON.parse(JSON.stringify(project)), dense: dense, selected: selected || [] }, params);
  }

  return { register: register, run: run, all: function () { return list.slice(); } };
})();
