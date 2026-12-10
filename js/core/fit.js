// Raw (recorded) points -> spline control points, and first-lap detection.
// Raw points are [x, y, v] with v = null when the CSV had no speed column.
var RT = window.RT || (window.RT = {});

RT.fit = (function () {
  // One control point per `spacing` metres along the raw path: the average of the raw points in that stretch,
  // so recording noise is averaged out instead of being copied into the spline. spacing 0 = every raw point as is.
  // Returns {points: [[x, y]], v: [v or null per control point]}.
  function controlPoints(raw, spacing) {
    var pts = [], vs = [];
    if (spacing <= 0) {
      raw.forEach(function (r) { pts.push([r[0], r[1]]); vs.push(r[2] == null ? null : r[2]); });
    } else {
      var acc = 0, sx = 0, sy = 0, sv = 0, cnt = 0, hasV = raw.length > 0 && raw[0][2] != null;
      var flush = function () {
        if (!cnt) return;
        pts.push([sx / cnt, sy / cnt]);
        vs.push(hasV ? sv / cnt : null);
        sx = sy = sv = cnt = 0;
      };
      for (var i = 0; i < raw.length; i++) {
        if (i > 0) acc += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
        if (acc >= spacing) { flush(); acc = 0; }
        sx += raw[i][0]; sy += raw[i][1]; sv += hasV ? raw[i][2] : 0; cnt++;
      }
      flush();
    }
    // the loop closes by itself: drop picks that land right on top of the first point
    var minGap = spacing > 0 ? spacing / 2 : 1e-6;
    while (pts.length > 3 && Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]) < minGap) {
      pts.pop();
      vs.pop();
    }
    return { points: pts, v: vs };
  }

  // First complete lap in a recording: the first point that comes back within `tol` of an earlier point
  // driven at least `minLap` metres before. Returns {start, end} (keep raw[start .. end-1]) or null.
  function firstLap(raw, tol, minLap) {
    var n = raw.length, s = new Float64Array(n);
    for (var i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
    for (var j = 0; j < n; j++) {
      var best = Infinity, bi = -1;
      for (i = 0; i < j && s[j] - s[i] > minLap; i++) {
        var d = Math.hypot(raw[i][0] - raw[j][0], raw[i][1] - raw[j][1]);
        if (d < best) { best = d; bi = i; }
      }
      if (bi >= 0 && best < tol) {
        var dist = function (k) { return Math.hypot(raw[k][0] - raw[bi][0], raw[k][1] - raw[bi][1]); };
        while (j + 1 < n && dist(j + 1) < dist(j)) j++;   // cut at the closest pass
        return { start: bi, end: j };
      }
    }
    return null;
  }

  return { controlPoints: controlPoints, firstLap: firstLap };
})();
