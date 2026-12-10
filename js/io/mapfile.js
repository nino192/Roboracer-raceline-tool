// ROS map_server maps: <name>.yaml + image (.pgm P5/P2, or .png/.jpg), and pixel <-> world conversion.
//   origin = pose of the lower-left image corner in the map frame [x, y, yaw], resolution = metres per pixel.
var RT = window.RT || (window.RT = {});

RT.mapfile = (function () {
  // Minimal YAML for map_server files: flat "key: value", inline lists [a, b, c], # comments.
  function parseYaml(text) {
    var out = {};
    text.split(/\r?\n/).forEach(function (line) {
      line = line.replace(/\s+#.*$/, '').replace(/^#.*$/, '');
      var m = line.match(/^\s*([A-Za-z_][\w]*)\s*:\s*(.*?)\s*$/);
      if (!m) return;
      var v = m[2];
      if (/^\[.*\]$/.test(v)) {
        out[m[1]] = v.slice(1, -1).split(',').map(function (s) { return parseScalar(s.trim()); });
      } else {
        out[m[1]] = parseScalar(v);
      }
    });
    return out;
  }

  function parseScalar(s) {
    if (/^(['"]).*\1$/.test(s)) return s.slice(1, -1);
    if (s !== '' && !isNaN(Number(s))) return Number(s);
    return s;
  }

  // PGM (P5 binary or P2 ascii) -> {width, height, gray: Uint8Array 0..255, row 0 = top}.
  function parsePGM(buffer) {
    var bytes = new Uint8Array(buffer), pos = 0;
    function token() {
      for (;;) {
        while (pos < bytes.length && /\s/.test(String.fromCharCode(bytes[pos]))) pos++;
        if (bytes[pos] === 35) { while (pos < bytes.length && bytes[pos] !== 10) pos++; continue; }  // '#'
        break;
      }
      var start = pos;
      while (pos < bytes.length && !/\s/.test(String.fromCharCode(bytes[pos]))) pos++;
      return String.fromCharCode.apply(null, bytes.subarray(start, pos));
    }
    var magic = token();
    if (magic !== 'P5' && magic !== 'P2') throw new Error('not a PGM file (magic ' + magic + ')');
    var w = parseInt(token(), 10), h = parseInt(token(), 10), maxval = parseInt(token(), 10);
    var gray = new Uint8Array(w * h), i;
    if (magic === 'P5') {
      pos++;  // single whitespace after maxval
      var two = maxval > 255;
      for (i = 0; i < w * h; i++) {
        var v = two ? (bytes[pos + 2 * i] << 8) | bytes[pos + 2 * i + 1] : bytes[pos + i];
        gray[i] = Math.round(v * 255 / maxval);
      }
    } else {
      for (i = 0; i < w * h; i++) gray[i] = Math.round(parseInt(token(), 10) * 255 / maxval);
    }
    return { width: w, height: h, gray: gray };
  }

  // Grayscale pixels -> canvas (for drawing). negate: the image stores occupancy inverted.
  function grayToCanvas(img, negate) {
    var c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    var ctx = c.getContext('2d'), id = ctx.createImageData(img.width, img.height);
    for (var i = 0; i < img.gray.length; i++) {
      var g = negate ? 255 - img.gray[i] : img.gray[i];
      id.data[4 * i] = id.data[4 * i + 1] = id.data[4 * i + 2] = g;
      id.data[4 * i + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
    return c;
  }

  // Any browser-decodable image (png, jpg, data URL) -> canvas.
  function imageToCanvas(src, negate) {
    return new Promise(function (resolve, reject) {
      var im = new Image();
      im.onload = function () {
        var c = document.createElement('canvas');
        c.width = im.naturalWidth;
        c.height = im.naturalHeight;
        var ctx = c.getContext('2d');
        ctx.drawImage(im, 0, 0);
        if (negate) {
          var id = ctx.getImageData(0, 0, c.width, c.height);
          for (var i = 0; i < id.data.length; i += 4) {
            id.data[i] = 255 - id.data[i];
            id.data[i + 1] = 255 - id.data[i + 1];
            id.data[i + 2] = 255 - id.data[i + 2];
          }
          ctx.putImageData(id, 0, 0);
        }
        resolve(c);
      };
      im.onerror = function () { reject(new Error('could not decode the map image')); };
      im.src = src;
    });
  }

  // Map object used by the app. canvas holds the image as displayed (already negated if needed).
  function build(yaml, canvas, name) {
    var o = yaml.origin || [0, 0, 0];
    return {
      name: name || '', yaml: yaml, canvas: canvas,
      res: Number(yaml.resolution) || 0.05,
      ox: Number(o[0]) || 0, oy: Number(o[1]) || 0, yaw: Number(o[2]) || 0,
      w: canvas.width, h: canvas.height
    };
  }

  var IMAGE = /\.(pgm|png|jpe?g|bmp)$/i, YAML = /\.ya?ml$/i;

  function relPath(f) { return f.webkitRelativePath || f.name; }

  // Normalize "a/./b/../c" -> "a/c".
  function normPath(p) {
    var out = [];
    p.split('/').forEach(function (part) {
      if (part === '..') out.pop(); else if (part && part !== '.') out.push(part);
    });
    return out.join('/');
  }

  // The image a yaml names, among the given files: same folder as the yaml (relative `image:` path),
  // otherwise any file with that name (absolute paths, or files without folder information).
  function findImage(list, yamlFile, yaml) {
    var want = String(yaml.image || ''), base = want.split('/').pop();
    if (!base) return null;
    var dir = relPath(yamlFile).split('/').slice(0, -1).join('/');
    var full = want[0] === '/' ? null : normPath((dir ? dir + '/' : '') + want);
    var images = list.filter(function (f) { return IMAGE.test(f.name); });
    return images.find(function (f) { return full && normPath(relPath(f)) === full; }) ||
           images.find(function (f) { return f.name === base; }) || null;
  }

  // All maps in a set of files (a picked folder, including subfolders): every .yaml with an `image:` and
  // `resolution:` whose image is among the files. Resolves to {maps: [{name, path, yamlFile, imageFile, yaml}], skipped: [paths]}.
  function scanFolder(files) {
    var list = Array.prototype.slice.call(files), yamls = list.filter(function (f) { return YAML.test(f.name); });
    return Promise.all(yamls.map(function (yf) {
      return yf.text().then(function (text) {
        var yaml = parseYaml(text);
        if (yaml.image == null || yaml.resolution == null) return null;   // some other yaml, not a map
        var imf = findImage(list, yf, yaml);
        return imf ? { name: yf.name.replace(YAML, ''), path: relPath(yf), yamlFile: yf, imageFile: imf, yaml: yaml }
                   : { skipped: relPath(yf) + ' (image ' + yaml.image + ' not found)' };
      });
    })).then(function (found) {
      found = found.filter(Boolean);
      var maps = found.filter(function (m) { return !m.skipped; });
      maps.sort(function (a, b) { return a.path.localeCompare(b.path); });
      return { maps: maps, skipped: found.filter(function (m) { return m.skipped; }).map(function (m) { return m.skipped; }) };
    });
  }

  // One entry from scanFolder() -> map object.
  function loadEntry(e) {
    var negate = Number(e.yaml.negate) === 1;
    var canvasP = /\.pgm$/i.test(e.imageFile.name)
      ? e.imageFile.arrayBuffer().then(function (b) { return grayToCanvas(parsePGM(b), negate); })
      : imageToCanvas(URL.createObjectURL(e.imageFile), negate);
    return canvasP.then(function (c) { return build(e.yaml, c, e.name); });
  }

  // Dropped files: the first map found among them.
  function fromFiles(files) {
    return scanFolder(files).then(function (r) {
      if (!r.maps.length) throw new Error(r.skipped.length ? r.skipped[0] : 'drop a map .yaml together with its image');
      return loadEntry(r.maps[0]);
    });
  }

  // Image pixel coordinates (px right, py down, corner-based) -> map frame.
  function pixelToWorld(m, px, py) {
    var lx = px * m.res, ly = (m.h - py) * m.res, c = Math.cos(m.yaw), s = Math.sin(m.yaw);
    return [m.ox + c * lx - s * ly, m.oy + s * lx + c * ly];
  }

  function worldToPixel(m, x, y) {
    var dx = x - m.ox, dy = y - m.oy, c = Math.cos(m.yaw), s = Math.sin(m.yaw);
    var lx = c * dx + s * dy, ly = -s * dx + c * dy;
    return [lx / m.res, m.h - ly / m.res];
  }

  // Canvas transform (a, b, c, d, e, f) mapping image pixels to map-frame metres.
  function imageTransform(m) {
    var c = Math.cos(m.yaw), s = Math.sin(m.yaw), r = m.res;
    return [r * c, r * s, r * s, -r * c, m.ox - r * s * m.h, m.oy + r * c * m.h];
  }

  // Map corners in the map frame, for fitting the view.
  function bounds(m) {
    var pts = [[0, 0], [m.w, 0], [0, m.h], [m.w, m.h]].map(function (p) { return pixelToWorld(m, p[0], p[1]); });
    return pts;
  }

  return {
    parseYaml: parseYaml, parsePGM: parsePGM, grayToCanvas: grayToCanvas, imageToCanvas: imageToCanvas,
    build: build, scanFolder: scanFolder, loadEntry: loadEntry, fromFiles: fromFiles, pixelToWorld: pixelToWorld, worldToPixel: worldToPixel,
    imageTransform: imageTransform, bounds: bounds
  };
})();
