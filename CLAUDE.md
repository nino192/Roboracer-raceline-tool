# Raceline tool: context for development

A browser tool for drawing and editing racelines for an F1TENTH car (pure pursuit) on a ROS map, shaping the
velocity profile and exporting the CSV the car reads. User docs: `README.md`: short and for users only
(what you can do, controls, things to know, WIP); all technical detail belongs here. Keep both in sync with features.
Repo: `nino192/Roboracer-raceline-tool`, branch `main`.

## Hard rules

- **No build, no npm, no dependencies, no internet.** `index.html` must work by double-click (`file://`) in
  Firefox and Chrome. Plain JavaScript (ES5 style: `var`, `function`), plain CSS.
- **No ES modules**: module scripts are blocked on `file://` in Chrome. Classic `<script>` tags in dependency order
  in `index.html`, everything on one global namespace `RT`. New file = new `<script>` tag (also in `tests.html`
  if it is core logic).
- **Core logic stays pure** (no DOM) in `js/core`, `js/io` (except file loading), `js/optimizers`, so it can be
  unit-tested in `tests.html` and reused by optimizers.
- **Every project edit goes through the state**: `RT.state.change(fn)` = one undo step + redraw + autosave.
  Drags: `S.begin()` once, mutate, `S.touch()` per move. Selection / hover are UI state (`RT.ui`), not undoable:
  `S.redraw()`.

## Layout

```
index.html, style.css   toolbar (File / Actions menus, Edit | Generate), map canvas, profile canvas, sidebar
tests.html              unit tests, title shows PASS n/n
js/core/spline.js       closed cubic spline, periodic, chord-length parameter, C2 (cyclic tridiagonal, Sherman-Morrison)
js/core/geometry.js     sample() dense samples every 1 cm: x, y, k (signed curvature), s, seg, segStart[i], L;
                        at(d, s), resample(d, spacing), closest(), arcOfPoints(d, n, sel) (segment of a selection)
js/core/profile.js      velocity knots [[u, v]], u = lap fraction 0..1; evalAt (linear, wraps), setSegment, shift, reverse
js/core/fit.js          raw points -> control points (averages per N m), firstLap()
js/io/mapfile.js        map yaml parser, PGM P5/P2, png via Image, pixel <-> map frame, scanFolder() for the folder picker
js/io/csv.js            parse / format / download; save() = save dialog (showSaveFilePicker, Chrome/Edge only,
                        remembers the last folder) or a download (Firefox); used for CSV export and Save project
js/io/project.js        project .json (incl. map image as PNG data URL), localStorage autosave
js/model/state.js       RT.state: project, map, undo/redo (JSON snapshots, limit 200), derived() cached spline + samples
js/optimizers/          registry.js + one file per optimizer (currently speed_from_curvature.js)
js/ui/mapview.js        map canvas: pan/zoom, drawing, mouse editing, RT.ui, RT.speedColor
js/ui/profileview.js    v(s) chart, knot editing, curvature background, segment band
js/ui/app.js            wiring: menus, sidebar render(), files, export, segment velocity, keyboard, autosave
```

## Data model (`RT.state.project`, also the project file)

```
mode: 'edit' | 'generate'
raw: [[x, y, v|null], ...]          Edit mode: recorded points in driving order (v kept only if every row has it)
points: [[x, y], ...]               Generate mode: control points, point 0 = start of the lap, order = driving direction
profile: {knots: [[u, v]], vMin, vMax}   empty knots = no velocity (export x, y only)
settings: {exportSpacing 0.05, exportWithV, fitSpacing 0.5, lapTol 0.3, lapMin 5}
```
The map (`RT.state.map`: res, ox, oy, yaw, w, h, canvas, yaml) is not part of undo.

## External contracts (the only ties to the ROS stack)

- **Raceline CSV**, read by the car's `pure_pursuit` and `waypoint_visualizer` (C++): one point per line,
  `x, y` or `x, y, v`, no header, map frame, metres. Generate-mode export: resampled every 0.05 m, closed loop
  starting at control point 0, last point does not repeat the first. Edit-mode export: raw points unchanged.
  The car's current `pure_pursuit` build **crashes on x, y-only files** (reads an empty v vector), hence the
  export warning; keep it.
- **ROS map_server map**: yaml (`image, resolution, origin [x, y, yaw], negate, ...`) + image. Origin = pose of
  the lower-left image corner: `x = ox + res*px`, `y = oy + res*(h - py)` (+ yaw rotation); `py` from the top.
- **Speed colours** match `waypoint_visualizer.cpp speed_color()` (jet, t mapped to 0.125..0.875).
- `pure_pursuit` follows the file order and picks targets by index, so direction and start point matter.

## Design decisions (and why)

- **Interpolating C2 spline, no Bezier handles**: points are placed on the line; continuous curvature gives a
  clean curvature-based speed profile.
- **Profile in lap fractions**: survives moving / inserting control points.
- **Edit -> Generate averages raw points per `fitSpacing`**: an interpolating spline through every recorded point
  copies the 2 cm recording noise into wiggles (tested: raw picks 6 cm error, averages 2 cm). `fitSpacing 0` =
  every point as is.
- **Segment = shortest arc containing all selected control points** (largest gap left out), may cross the
  start. `setSegment` keeps the old profile outside segment + transition, blends linearly in the transition.
  "From curvature" on a segment does not enforce accel/brake limits against the surrounding speeds (documented).
- **Speed from curvature**: corner limit `sqrt(a_lat/|k|)`, forward accel pass, backward brake pass, twice for
  the wrap. Summary classification compares against an *acceleration-only* pass (comparing against the
  combined passes reported 0 % braking, a past bug).
- **Mouse scheme**: left drag on empty map = box select (Edit mode, Move tool), Shift/Ctrl adds; dragging a
  selected point moves the whole selection; pan = right/middle drag or Space+drag; wheel zooms. Buttons/summary
  blur after click so Space never re-presses them. Add tool: click on the line inserts there, elsewhere appends
  before the start. Starting tool is Add (empty map is clicked to place points).
- **Load map = folder picker** (`webkitdirectory`): the page cannot open the yaml's `image:` path itself.
  Lists every yaml with `image:` + `resolution:` whose image is in the folder; non-map yaml are ignored.
- Sidebar sections are `<details class="box">`, open/closed state in localStorage `raceline-tool:panels`.
  Autosave key: `raceline-tool:autosave`.

## Optimizer plugins

One file in `js/optimizers/`, plus a `<script>` tag in `index.html` after `registry.js` (and in `tests.html`
to test it):

```js
RT.optimizers.register({
  id: 'my_optimizer',
  name: 'My optimizer',
  help: 'One line shown under the name.',
  details: 'Longer explanation, shown under "How it works" (plain text, new lines kept).',
  params: [{ key: 'v_max', label: 'v max [m/s]', default: 4, min: 0, max: 20, step: 0.1,
             help: 'tooltip of the input' }],
  run: function (ctx, params) {
    // ctx.project  deep copy of {points, profile, raw, settings}
    // ctx.dense    RT.geometry.sample() of the spline: x, y, k (curvature), s (arc length), L (lap length), segStart
    // ctx.selected indices of the selected control points
    return { points: [[x, y], ...], profile: { knots: [[u, v], ...], vMin: null, vMax: null },  // each optional
             summary: 'text shown under the Run button after a run' };
  }
});
```

The sidebar form, "How it works" and the summary are generated from these fields; the result is applied as one
undoable step (`runOptimizer` in `app.js`). Throw an `Error` for user-facing problems (shown in the sidebar).
External optimizers (e.g. Python, until real support exists): read a saved project `.json`
(`{format: 'raceline-tool', version: 1, project, map}`), change `project.points` / `project.profile`, write it
back, open it in the tool.

## Testing

- **Unit tests**: open `tests.html`; must stay all PASS. Headless (Firefox is a snap: profile and output must be
  in a non-hidden folder under `$HOME`, not `/tmp`):
  `firefox --headless --no-remote --profile ~/rt-shots/profile --screenshot ~/rt-shots/t.png file://$PWD/tests.html`
  then read the screenshot. Delete `~/rt-shots` afterwards.
- **UI checks** (done during development, not in the repo yet): serve the folder over `http://127.0.0.1` with a
  small Python server; a test page = `index.html` + a scenario script that loads files with `fetch` -> `File`,
  calls `RT.app.*` / clicks buttons / dispatches `MouseEvent`s on the canvas, and reports into the page; an
  `<img src="/delay?ms=6000">` holds the load event so `--screenshot` waits for the async steps.
  `RT.app` exposes `routeFiles, loadCsv, openMapFolder, exportRows, currentSegment, mapView (toScreen, fitAll)`.
  Use your own sample files (do not rely on folders next to the repo). Do not use port 8765 (Foxglove bridge).
- Check exported CSVs numerically (spacing, closure, column count) when touching geometry or export.

## Working with the user

- When the user only asks *why* / *how*, explain; do not change files.
- README: brief, plain language, for users; the WIP section is grouped (Capabilities, Editing, Infra) and is
  the user's list: add or reword items only when asked.
- Ask before pushing to GitHub.

## Planned (see README "WIP")

Steering limit check (R_min = wheelbase / tan(max steering), ~0.71 m for this car), wall clearance from the map,
locking points, measure tool, Python plugins, standalone desktop app, other curve types.
