# Raceline tool

Draw and edit racelines for pure pursuit on the track map, set the speed along the line, and export the CSV the
car reads (`x, y` or `x, y, v`).

A plain web page: no install, runs offline. Open it in a browser:

```bash
xdg-open index.html
```

## Workflow

1. **File ▸ Load map…** — pick your maps folder (with .pgm and .yaml file), then choose a map in the sidebar.
2. **Edit mode** to clean up a recorded line (**File ▸ Import CSV…**), or **Generate mode** to draw one.
3. **Export CSV** into folder of your choice.

The browser may ask to confirm "upload" when you pick the folder: nothing leaves your computer.
Files can also be dropped onto the window. Your work is autosaved; **File ▸ Save project** keeps it in a file.

## Edit mode

Works on the recorded points as they are.

- **Keep first lap** drops the drive-in and everything after the lap closes
- **Reverse direction**: reverses ordering of the waypoints
- **Generate spline →** turns the points into a smooth line (one control point per 0.5 m)

## Generate mode

A smooth closed line through the control points. Big point = start, arrow = driving direction, colour = speed.

- tools: **Move**, **Add**, **Delete**
- **Velocity profile**: a constant speed, or drag the knots in the chart below the map
- **Segment velocity**: select 2+ points and give that stretch its own speed
- **Optimizers**: *Speed from curvature* sets the speed from the corners and the grip, acceleration and braking
  limits

## Controls and shortcuts

| To | Do |
|---|---|
| select / move | click a point / drag it (moves the whole selection) |
| box select | drag on the empty map (Shift / Ctrl adds) |
| pan / zoom | right or middle drag, or Space + drag / wheel |
| delete | Del |
| undo / redo | Ctrl+Z / Ctrl+Y |
| fit view | F |
| tools (Generate) | 1 Move, 2 Add, 3 Delete |
| velocity chart | drag a knot, double-click adds, right-click deletes |

## Export

- **Export with velocity.** Export path with or without a velocity profile.
- **Where exports go.** Chrome / Edge open a save dialog. Firefox saves to Downloads; to pick the folder each
  time, turn on Settings → General → Downloads → "Always ask you where to save files".

Developing the tool (architecture, plugins, tests): see `CLAUDE.md`.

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
  Not implemented yet; today an external script can edit a saved project `.json` and open it again.
- **A standalone app.** Package the tool as a desktop application instead of a page opened in the browser.

## License

Copyright (C) 2026 nino192. Free software under the GNU General Public License, version 3 or (at your option) any
later version; it comes with no warranty. Full text: [LICENSE](LICENSE).
