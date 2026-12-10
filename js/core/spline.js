// Closed (periodic) cubic spline through control points.
// Chord-length parametrization, periodic end conditions -> C2: position, tangent and curvature are continuous,
// also across the seam between the last and the first point.
var RT = window.RT || (window.RT = {});

RT.spline = (function () {
  // Thomas algorithm for a tridiagonal system: a = sub, b = diag, c = super diagonal.
  function tridiag(a, b, c, r) {
    var n = b.length, cp = new Float64Array(n), rp = new Float64Array(n), x = new Float64Array(n);
    cp[0] = c[0] / b[0];
    rp[0] = r[0] / b[0];
    for (var i = 1; i < n; i++) {
      var m = b[i] - a[i] * cp[i - 1];
      cp[i] = c[i] / m;
      rp[i] = (r[i] - a[i] * rp[i - 1]) / m;
    }
    x[n - 1] = rp[n - 1];
    for (i = n - 2; i >= 0; i--) x[i] = rp[i] - cp[i] * x[i + 1];
    return x;
  }

  // Cyclic tridiagonal system (Sherman-Morrison). top = A[0][n-1], bottom = A[n-1][0].
  function cyclic(a, b, c, top, bottom, r) {
    var n = b.length, gamma = -b[0], bb = Float64Array.from(b);
    bb[0] = b[0] - gamma;
    bb[n - 1] = b[n - 1] - bottom * top / gamma;
    var x = tridiag(a, bb, c, r);
    var u = new Float64Array(n);
    u[0] = gamma;
    u[n - 1] = bottom;
    var z = tridiag(a, bb, c, u);
    var fact = (x[0] + top * x[n - 1] / gamma) / (1 + z[0] + top * z[n - 1] / gamma);
    for (var i = 0; i < n; i++) x[i] -= fact * z[i];
    return x;
  }

  // Second derivatives of the periodic spline through values y at knot spacings h (h[i] = t[i+1] - t[i]).
  function secondDerivatives(y, h) {
    var n = y.length, a = new Float64Array(n), b = new Float64Array(n), c = new Float64Array(n), r = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      var hp = h[(i - 1 + n) % n], hi = h[i];
      a[i] = hp;
      b[i] = 2 * (hp + hi);
      c[i] = hi;
      r[i] = 6 * ((y[(i + 1) % n] - y[i]) / hi - (y[i] - y[(i - 1 + n) % n]) / hp);
    }
    // a[0] and c[n-1] are the corner entries of the cyclic matrix; the tridiagonal solver ignores them
    return cyclic(a, b, c, h[n - 1], h[n - 1], r);
  }

  // Remove consecutive duplicates (zero-length chords break the parametrization).
  function clean(points) {
    var out = [];
    for (var i = 0; i < points.length; i++) {
      var p = points[i], q = out[out.length - 1];
      if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9) out.push([p[0], p[1]]);
    }
    while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-9) out.pop();
    return out;
  }

  // Fit a closed spline through points [[x, y], ...]. Returns null for fewer than 3 distinct points.
  function fit(points) {
    var p = clean(points), n = p.length;
    if (n < 3) return null;
    var h = new Float64Array(n), px = new Float64Array(n), py = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      px[i] = p[i][0];
      py[i] = p[i][1];
    }
    for (i = 0; i < n; i++) h[i] = Math.hypot(px[(i + 1) % n] - px[i], py[(i + 1) % n] - py[i]);
    return { n: n, h: h, px: px, py: py, mx: secondDerivatives(px, h), my: secondDerivatives(py, h) };
  }

  function coord(y0, y1, m0, m1, h, u) {
    var v = h - u;
    var A = y0 / h - m0 * h / 6, B = y1 / h - m1 * h / 6;
    return {
      p: m0 * v * v * v / (6 * h) + m1 * u * u * u / (6 * h) + A * v + B * u,
      d: -m0 * v * v / (2 * h) + m1 * u * u / (2 * h) - A + B,
      dd: (m0 * v + m1 * u) / h
    };
  }

  // Evaluate segment i (from point i to point i+1) at local parameter u in [0, h[i]].
  function evalSeg(sp, i, u) {
    var j = (i + 1) % sp.n, h = sp.h[i];
    var X = coord(sp.px[i], sp.px[j], sp.mx[i], sp.mx[j], h, u);
    var Y = coord(sp.py[i], sp.py[j], sp.my[i], sp.my[j], h, u);
    return { x: X.p, y: Y.p, dx: X.d, dy: Y.d, ddx: X.dd, ddy: Y.dd };
  }

  // Signed curvature from first and second derivatives.
  function curvature(e) {
    var s = Math.pow(e.dx * e.dx + e.dy * e.dy, 1.5);
    return s > 0 ? (e.dx * e.ddy - e.dy * e.ddx) / s : 0;
  }

  return { fit: fit, evalSeg: evalSeg, curvature: curvature, clean: clean };
})();
