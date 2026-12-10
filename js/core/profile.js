// Velocity profile: knots [u, v] with u = fraction of the lap length (0..1), linear interpolation around the lap.
// Stored as a fraction so moving control points does not shift the profile. No knots = no velocity (x, y export).
var RT = window.RT || (window.RT = {});

RT.profile = (function () {
  function empty() {
    return { knots: [], vMin: null, vMax: null };
  }

  function has(p) {
    return !!p && p.knots.length > 0;
  }

  function wrapU(u) {
    return ((u % 1) + 1) % 1;
  }

  function sort(p) {
    p.knots.forEach(function (k) { k[0] = wrapU(k[0]); });
    p.knots.sort(function (a, b) { return a[0] - b[0]; });
    return p;
  }

  function clamp(p, v) {
    if (p.vMin != null && v < p.vMin) v = p.vMin;
    if (p.vMax != null && v > p.vMax) v = p.vMax;
    return v;
  }

  // v at lap fraction u (knots must be sorted). null without knots.
  function evalAt(p, u) {
    var K = p.knots, n = K.length;
    if (!n) return null;
    if (n === 1) return clamp(p, K[0][1]);
    u = wrapU(u);
    var i = 0;
    while (i < n && K[i][0] <= u) i++;
    var a = K[(i - 1 + n) % n], b = K[i % n];
    var ua = a[0], ub = b[0];
    if (i === 0) ua -= 1;           // u before the first knot: interpolate from the last knot (wrap)
    if (i === n) ub += 1;           // u after the last knot: interpolate to the first knot (wrap)
    var f = ub > ua ? (u - ua) / (ub - ua) : 0;
    return clamp(p, a[1] + f * (b[1] - a[1]));
  }

  // Shift / reverse the lap origin (used when the start point or the direction changes).
  function shift(p, du) {
    p.knots.forEach(function (k) { k[0] = wrapU(k[0] - du); });
    return sort(p);
  }

  function reverse(p) {
    p.knots.forEach(function (k) { k[0] = wrapU(1 - k[0]); });
    return sort(p);
  }

  // Replace the profile on the stretch u0 -> u0 + lu (lap fractions, may wrap past 1) by `inner`
  // ([[d, v]] with d = position inside the stretch, 0..lu). The old profile is kept outside the stretch and a
  // transition of `blend` (fraction) on each side; there the speed changes linearly from old to new.
  function setSegment(p, u0, lu, inner, blend) {
    var old = { knots: p.knots.map(function (k) { return k.slice(); }), vMin: null, vMax: null };
    var hadOld = old.knots.length > 0;
    blend = Math.max(blend, 1e-4);
    var rel = function (u) { return wrapU(u - u0); };   // position measured from the stretch start
    var whole = lu + 2 * blend >= 1;
    var keep = whole ? [] : p.knots.filter(function (k) {
      var d = rel(k[0]);
      return d > lu + blend && d < 1 - blend;          // outside the stretch and both transitions
    });
    if (!whole && hadOld) {
      keep.push([wrapU(u0 - blend), evalAt(old, u0 - blend)]);
      keep.push([wrapU(u0 + lu + blend), evalAt(old, u0 + lu + blend)]);
    }
    inner.forEach(function (k) { keep.push([wrapU(u0 + Math.min(Math.max(k[0], 0), lu)), k[1]]); });
    p.knots = keep;
    sort(p);
    // drop knots that ended up on the same u (keep the later one)
    p.knots = p.knots.filter(function (k, i, a) { return i === a.length - 1 || a[i + 1][0] - k[0] > 1e-9; });
    return p;
  }

  return { empty: empty, has: has, sort: sort, evalAt: evalAt, shift: shift, reverse: reverse, wrapU: wrapU, setSegment: setSegment };
})();
