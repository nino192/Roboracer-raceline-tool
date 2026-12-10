// Sampling a closed spline: dense samples with arc length and curvature, uniform resampling, closest point.
var RT = window.RT || (window.RT = {});

RT.geometry = (function () {
  var DENSE_STEP = 0.01; // [m] parameter step for the dense samples

  // Dense samples of a closed spline. s[i] = arc length from point 0, L = lap length.
  // segStart[k] = arc length at control point k.
  function sample(sp) {
    var x = [], y = [], k = [], seg = [], s = [], segStart = new Float64Array(sp.n);
    for (var i = 0; i < sp.n; i++) {
      var m = Math.max(8, Math.ceil(sp.h[i] / DENSE_STEP));
      for (var j = 0; j < m; j++) {
        var e = RT.spline.evalSeg(sp, i, sp.h[i] * j / m);
        x.push(e.x);
        y.push(e.y);
        k.push(RT.spline.curvature(e));
        seg.push(i);
      }
    }
    var acc = 0;
    for (i = 0; i < x.length; i++) {
      if (i > 0) acc += Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
      s.push(acc);
      if (i === 0 || seg[i] !== seg[i - 1]) segStart[seg[i]] = acc;
    }
    var L = acc + Math.hypot(x[0] - x[x.length - 1], y[0] - y[y.length - 1]);
    return { x: x, y: y, k: k, s: s, seg: seg, segStart: segStart, L: L };
  }

  // Index of the last dense sample with s <= target (binary search).
  function findS(d, target) {
    var lo = 0, hi = d.s.length - 1;
    while (hi - lo > 1) {
      var mid = (lo + hi) >> 1;
      if (d.s[mid] <= target) lo = mid; else hi = mid;
    }
    return d.s[hi] <= target ? hi : lo;
  }

  // Position and curvature at arc length s (wraps around the lap).
  function at(d, s) {
    s = ((s % d.L) + d.L) % d.L;
    var i = findS(d, s), j = (i + 1) % d.x.length;
    var s1 = j === 0 ? d.L : d.s[j], f = s1 > d.s[i] ? (s - d.s[i]) / (s1 - d.s[i]) : 0;
    return {
      x: d.x[i] + f * (d.x[j] - d.x[i]),
      y: d.y[i] + f * (d.y[j] - d.y[i]),
      k: d.k[i] + f * (d.k[j] - d.k[i]),
      hx: d.x[j] - d.x[i],
      hy: d.y[j] - d.y[i]
    };
  }

  // Uniformly spaced points around the lap, starting at control point 0, last point != first point.
  function resample(d, spacing) {
    var n = Math.max(3, Math.round(d.L / spacing)), out = { x: [], y: [], k: [], s: [], L: d.L, n: n };
    for (var m = 0; m < n; m++) {
      var s = m * d.L / n, p = at(d, s);
      out.x.push(p.x);
      out.y.push(p.y);
      out.k.push(p.k);
      out.s.push(s);
    }
    return out;
  }

  // Closest dense sample to (px, py).
  function closest(d, px, py) {
    var best = Infinity, bi = 0;
    for (var i = 0; i < d.x.length; i++) {
      var dd = (d.x[i] - px) * (d.x[i] - px) + (d.y[i] - py) * (d.y[i] - py);
      if (dd < best) { best = dd; bi = i; }
    }
    return { i: bi, dist: Math.sqrt(best), s: d.s[bi], seg: d.seg[bi] };
  }

  // Length of an open polyline [[x, y], ...].
  function polylineLength(pts) {
    var L = 0;
    for (var i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return L;
  }

  // Stretch of the lap covered by selected control points: the shortest arc, in driving direction, that contains
  // all of them (the largest gap between selected points is left out). Needs 2+ points.
  // Returns {a, b, u0, u1, lu, s0, len}: from control point a to b, lap fractions u0 -> u1 (lu = length as fraction).
  function arcOfPoints(d, n, sel) {
    var s = sel.filter(function (i) { return i >= 0 && i < n; }).sort(function (x, y) { return x - y; });
    s = s.filter(function (v, i) { return i === 0 || v !== s[i - 1]; });
    if (s.length < 2 || !d) return null;
    var k = s.length, gapAt = 0, gap = -1;
    for (var i = 0; i < k; i++) {
      var g = (s[(i + 1) % k] - s[i] + n) % n || n;
      if (g > gap) { gap = g; gapAt = i; }
    }
    var a = s[(gapAt + 1) % k], b = s[gapAt];
    var u0 = d.segStart[a] / d.L, u1 = d.segStart[b] / d.L, lu = ((u1 - u0) % 1 + 1) % 1;
    if (lu <= 0) return null;
    return { a: a, b: b, u0: u0, u1: u1, lu: lu, s0: u0 * d.L, len: lu * d.L };
  }

  return { sample: sample, at: at, resample: resample, closest: closest, polylineLength: polylineLength, arcOfPoints: arcOfPoints };
})();
