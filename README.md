# Raceline tool

Draw and edit racelines for pure pursuit on the track map, shape the velocity profile, and export the CSV that
`pure_pursuit` and `waypoint_visualizer` read (`x, y` or `x, y, v`).

A plain web page: no install, no build, no internet. **Open `index.html` in a browser** (double-click works;
Firefox or Chrome). Everything runs locally; the last session is autosaved in the browser.

## Workflow

1. **File ▸ Load map…**: pick the folder with your maps (e.g. `PAS-vjezbe-pokazno/maps`; subfolders are searched too)
   and choose a map from the list in the sidebar's Map section. The image each map's `.yaml` names (`image:`) is found in that
   folder automatically. The browser may ask to confirm "upload": nothing leaves your computer, it only lets the
   page read the files.
2. Either start from a recording (**Edit mode**) or draw from scratch (**Generate mode**).
3. **Export CSV** into `racelines/`, then use it on the car (`waypoints_path` in `config.yaml`).

Files can also be dropped onto the window: a map's `.yaml` together with its image, a CSV, or a saved project.

### Edit mode: clean up a recorded raceline

**File ▸ Import CSV…** opens a raceline (`waypoint_generator` recordings with x, y; or x, y, v files) as its raw points,
in recording order: green ring + arrow = first point and direction, red square = last point.

- click a point to select it, **drag on the empty map for a box** (Shift / Ctrl adds to the selection),
  drag a selected point to move the whole selection, **Del** to delete, Ctrl+A selects all
- **Keep first lap**: keeps one lap and drops the drive-in and everything after the car came back to its
  first lap point (within the tolerance)
- **Reverse direction**: pure pursuit follows the file order, so it must match the driving direction
- export here writes the points exactly as they are (no resampling)
- **Generate spline →**: one control point per *N* m (default 0.5 m), each the average of the recorded points
  in that stretch, which averages out recording noise. 0 = every point as is. Recorded speeds become the
  velocity profile.

### Generate mode: spline, velocity profile, optimizers

A closed, smooth spline (continuous curvature) goes through the control points. The big point is the start of
the lap, the arrow the driving direction; the line is coloured by speed (blue slow .. red fast, same colours as
the ROS visualizer), green without a velocity profile.

- tools: **Move** (1) drag points; drag on the empty map for a box, then drag any selected point to move them
  all · **Add** (2) click on the line to insert a point there, elsewhere to append before the start ·
  **Delete** (3) click a point
- **Selected = start** · **Reverse direction** · **Edit as points** (spline -> points, back to Edit mode)
- **Velocity profile** (chart below the map, v over lap distance): drag a knot, double-click to add, right-click
  to delete; *constant* sets one speed everywhere, *Remove* exports x, y only, *limit* clamps the profile.
  The purple background is the curvature |κ| (corners); hovering the chart marks the place on the map and back.
- **Segment velocity**: select 2 or more control points (box or Ctrl+click); the stretch between them, in
  driving direction, is the segment (orange on the map and in the chart; it may cross the start/finish line).
  Give it a *constant* speed, a *ramp* (from → to), *scale* the current profile, or *from curvature* (the
  Optimizers settings, only on this stretch). The *transition* length before and after the segment blends the
  old speed into the new one; outside that the profile is untouched. Needs a profile for the whole lap first.
  *From curvature* does not check the acceleration / braking limits against the speeds around the segment:
  give it a long enough transition.
- **Optimizers**: *Speed from curvature*: v = min(v max, sqrt(a_lat / |κ|)), then acceleration and braking
  limits around the lap. "How it works" under it explains each step; after a run it reports the speed range,
  an estimated lap time and how much of the lap each limit decides.

Export samples the spline every *point every* metres (default 0.05 m, like the existing racelines), starting
at the start point, without repeating it at the end.

The toolbar has the **Edit / Generate** switch and two menus: **File** (load map, import CSV, open / save
project, new) and **Actions** (undo, redo, fit view). Sidebar sections fold open and closed by their title
and stay that way. Undo / redo: Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z). **F** fits the view. Right or middle drag pans (or hold
**Space** and drag, for touchpads), the wheel zooms.

**File ▸ Save project** writes one `.json` with the points, the velocity profile, the settings and the map image, so
**File ▸ Open project…** continues exactly where you left off.

## Things to know

- **No v column**: the `pure_pursuit` currently built on the car crashes on racelines without a speed column.
  Export *with velocity* (the export box warns when it would write x, y only).
- **Frames**: the raceline must be in the `map` frame of the map you drive on. A recording made from wheel
  odometry, or against a different map, will not line up with the map here, and it will not line up on the car
  either.
- Racelines from the tool are closed loops; pure pursuit wraps from the last point to the first.

## Files

```
index.html  style.css       page and layout
tests.html                  unit tests: open in a browser, the title says PASS n/n
js/core/spline.js           closed cubic spline (periodic, chord-length parameter, C2)
js/core/geometry.js         dense sampling, arc length, curvature, uniform resampling, closest point
js/core/profile.js          velocity knots [u, v], u = fraction of the lap, linear interpolation
js/core/fit.js              recorded points -> control points, first-lap detection
js/io/mapfile.js            map yaml, PGM (P5/P2) and png maps, pixel <-> map frame
js/io/csv.js                raceline CSV import / export
js/io/project.js            project .json, autosave
js/model/state.js           project state, undo / redo, cached spline
js/optimizers/*.js          optimizer plugins (registry + one file per optimizer)
js/ui/*.js                  map view, profile chart, app wiring
```

Map frame convention (ROS map_server): `origin` is the pose of the image's lower-left corner,
`x = origin_x + resolution * px`, `y = origin_y + resolution * (height - py)` (plus the origin's yaw).

## Adding an optimizer

Create `js/optimizers/my_optimizer.js` and add a `<script>` tag for it in `index.html` after `registry.js`:

```js
RT.optimizers.register({
  id: 'my_optimizer',
  name: 'My optimizer',
  help: 'One line shown under the name.',
  details: 'Longer explanation, shown under "How it works" (plain text, new lines kept).',
  params: [{ key: 'v_max', label: 'v max [m/s]', default: 4, min: 0, max: 20, step: 0.1,
             help: 'tooltip of the input' }],
  run: function (ctx, params) {
    // ctx.project  copy of {points, profile, raw, settings}
    // ctx.dense    RT.geometry.sample() of the spline: x, y, k (curvature), s (arc length), L (lap length)
    // ctx.selected indices of the selected control points
    return { points: [[x, y], ...], profile: { knots: [[u, v], ...], vMin: null, vMax: null },  // either key
             summary: 'text shown under the Run button after a run (optional)' };
  }
});
```

The sidebar form is generated from `params`; the result is applied as one undoable step. Heavier optimizers
(e.g. minimum curvature within the track borders) can also run outside the browser: read a saved project
`.json`, change `project.points` / `project.profile`, write it back and open it again.

## WIP

### Capabilities

- **Steering limit check.** The car cannot turn tighter than R_min = wheelbase / tan(max steering)
  (F1TENTH wheelbase 0.33 m and `steering_limit` 25° give about 0.71 m). Settings for wheelbase and steering limit;
  stretches of the line tighter than R_min are marked on the map and in the chart.
- **Wall clearance.** Distance from the line to the walls, computed from the map; warn where the line comes closer
  than half the car width plus a safety margin.
- **Different curvature options.** More ways to shape the line than the current interpolating spline (for example
  Bezier segments with handles, or a smoothing spline that passes near the points instead of through them).

### Editing

- **Locking points.** Lock control points so a box selection, move or delete leaves them alone.
- **Measure tool.** Distance between two points on the map, and the radius through three.

### Infra

- **Plugins in other languages (e.g. Python).** Optimizers should also be writable outside JavaScript and loaded
  into the tool, so existing Python code (numpy / scipy, e.g. a minimum-curvature solver) can be used directly.
  Not implemented yet; today the only way is the round trip through a saved project `.json` described above.
- **A standalone app.** Package the tool as a desktop application instead of a page opened in the browser.
