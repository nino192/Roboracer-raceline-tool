// Velocity profile from the path's curvature:
//   v = min(v_max, sqrt(a_lat / |curvature|)), then an acceleration pass forward and a braking pass backward,
//   both wrapping around the lap, so the car can actually reach and leave every corner speed.
RT.optimizers.register({
  id: 'speed_from_curvature',
  name: 'Speed from curvature',
  help: 'Corner speed from the lateral acceleration limit, then acceleration / braking limits along the lap.',
  details: [
    '1. The spline is sampled every 5 cm; at each point the curvature κ = 1 / radius is taken from the spline.',
    '2. Corner limit: in a corner of radius R the car needs a lateral acceleration a = v² / R = v²·|κ|. Allowing at most "lateral acc." gives v = √(a_lat / |κ|), capped at "v max" on straights.',
    '3. Acceleration pass (forward, Δs = 5 cm): v[i] ≤ √(v[i−1]² + 2·a_acc·Δs). After a slow corner the car gains speed only as fast as "acceleration" allows.',
    '4. Braking pass (backward): v[i] ≤ √(v[i+1]² + 2·a_dec·Δs). Before a slow corner the speed already drops, so the car arrives at its corner speed braking with "braking". Both passes run twice so the limits also carry over the start/finish line.',
    '5. "v min" is applied last, then one knot is placed every "knot every" metres.',
    '',
    'The result is what the car can drive if the limits are right; pure_pursuit multiplies it by velocity_percentage. Start with low limits (a_lat 2–3 m/s²) and raise them while the car stays on the line.'
  ].join('\n'),
  params: [
    { key: 'v_max', label: 'v max [m/s]', default: 4.0, min: 0.1, max: 30, step: 0.1,
      help: 'Top speed on straights.' },
    { key: 'v_min', label: 'v min [m/s]', default: 0.5, min: 0, max: 30, step: 0.1,
      help: 'Never slower than this (applied last, may break the acceleration / braking limits).' },
    { key: 'a_lat', label: 'lateral acc. [m/s²]', default: 4.0, min: 0.1, max: 30, step: 0.1,
      help: 'Grip in corners: v = √(a_lat · R). Lower = slower corners.' },
    { key: 'a_acc', label: 'acceleration [m/s²]', default: 3.0, min: 0.1, max: 30, step: 0.1,
      help: 'How fast the car may speed up after a corner.' },
    { key: 'a_dec', label: 'braking [m/s²]', default: 4.0, min: 0.1, max: 30, step: 0.1,
      help: 'How hard the car may brake before a corner.' },
    { key: 'knot_spacing', label: 'knot every [m]', default: 0.25, min: 0.05, max: 5, step: 0.05,
      help: 'Spacing of the profile knots you can drag afterwards. Smaller = more detail, more knots.' }
  ],
  run: function (ctx, p) {
    if (!ctx.dense) throw new Error('needs at least 3 control points');
    var ds = 0.05, r = RT.geometry.resample(ctx.dense, ds), n = r.n, step = r.L / n, i, pass;
    var corner = r.k.map(function (k) { return Math.min(p.v_max, Math.sqrt(p.a_lat / Math.max(Math.abs(k), 1e-9))); });
    var accPass = function (a) { for (i = 0; i < n; i++) a[i] = Math.min(a[i], Math.sqrt(a[(i - 1 + n) % n] * a[(i - 1 + n) % n] + 2 * p.a_acc * step)); };
    var decPass = function (a) { for (i = n - 1; i >= 0; i--) a[i] = Math.min(a[i], Math.sqrt(a[(i + 1) % n] * a[(i + 1) % n] + 2 * p.a_dec * step)); };
    var v = corner.slice(), accOnly = corner.slice();
    for (pass = 0; pass < 2; pass++) {   // twice, so the limits carry over the start/finish seam
      accPass(v); decPass(v);
      accPass(accOnly);                  // acceleration limit alone, to tell braking from accelerating below
    }
    var limited = v;                                   // after both passes, before v min
    v = limited.map(function (x) { return Math.max(p.v_min, x); });

    // what decides the speed at each point
    var share = { top: 0, corner: 0, acc: 0, dec: 0, vmin: 0 }, eps = 1e-6, time = 0, kmax = 0, kAt = 0;
    for (i = 0; i < n; i++) {
      var key = limited[i] < p.v_min - eps ? 'vmin'
        : limited[i] < accOnly[i] - eps ? 'dec'      // slower than accelerating would allow: braking for what comes
        : accOnly[i] < corner[i] - eps ? 'acc'       // slower than the corner allows: still accelerating
        : corner[i] >= p.v_max - eps ? 'top' : 'corner';
      share[key]++;
      time += step / Math.max(v[i], 1e-3);
      if (Math.abs(r.k[i]) > kmax) { kmax = Math.abs(r.k[i]); kAt = r.s[i]; }
    }
    var pct = function (k) { return Math.round(100 * share[k] / n) + ' %'; };
    var vlo = Math.min.apply(null, v), vhi = Math.max.apply(null, v);
    var summary = 'lap ' + r.L.toFixed(2) + ' m, v ' + vlo.toFixed(2) + ' .. ' + vhi.toFixed(2) + ' m/s, ' +
      'lap time ≈ ' + time.toFixed(2) + ' s (at 100 %)\n' +
      'speed decided by: top speed ' + pct('top') + ', corners ' + pct('corner') + ', accelerating ' + pct('acc') +
      ', braking ' + pct('dec') + (share.vmin ? ', v min ' + pct('vmin') : '') + '\n' +
      'tightest corner R ' + (kmax > 0 ? (1 / kmax).toFixed(2) : '∞') + ' m at s = ' + kAt.toFixed(2) + ' m → ' +
      Math.min(p.v_max, Math.sqrt(p.a_lat / Math.max(kmax, 1e-9))).toFixed(2) + ' m/s';

    var every = Math.max(1, Math.round(p.knot_spacing / step)), knots = [];
    for (i = 0; i < n; i += every) knots.push([r.s[i] / r.L, v[i]]);
    var prof = ctx.project.profile;
    return { profile: { knots: knots, vMin: prof.vMin, vMax: prof.vMax }, summary: summary };
  }
});
