// Raceline CSV: one point per line, "x, y" or "x, y, v". Same format pure_pursuit and waypoint_visualizer read.
var RT = window.RT || (window.RT = {});

RT.csv = (function () {
  // Text -> raw points [[x, y, v|null]]. Skips blank lines, comments and non-numeric (header) lines.
  // v is kept only if every row has a third column.
  function parse(text) {
    var rows = [];
    text.split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line || line[0] === '#') return;
      var cols = line.split(/[,;\s]+/).filter(Boolean).map(Number);
      if (cols.length < 2 || isNaN(cols[0]) || isNaN(cols[1])) return;
      rows.push([cols[0], cols[1], cols.length > 2 && !isNaN(cols[2]) ? cols[2] : null]);
    });
    var allV = rows.length > 0 && rows.every(function (r) { return r[2] != null; });
    if (!allV) rows.forEach(function (r) { r[2] = null; });
    return rows;
  }

  // [[x, y, v?]] -> text. withV: write the third column (rows without v get none).
  function format(rows, withV) {
    return rows.map(function (r) {
      var s = r[0].toFixed(4) + ', ' + r[1].toFixed(4);
      if (withV && r[2] != null) s += ', ' + r[2].toFixed(3);
      return s;
    }).join('\n') + '\n';
  }

  function download(filename, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/csv' }));
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  return { parse: parse, format: format, download: download };
})();
