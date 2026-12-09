#!/usr/bin/env node
/*
 * 把舊的軍棋合成圖(司令=圈星、軍師旅=3/2/1 星、團營連=3/2/1 折線、排=一槓)
 * 改成正確的階級圖示:
 *   司令 軍長 師長 = 3 / 2 / 1 顆星
 *   旅長 團長 營長 = 3 / 2 / 1 朵花
 *   連長 排長     = 2 / 1 條槓
 * 只在開發時用。用法:
 *   node tools/junqi-rank-icons.js <舊圖.png> <輸出.png> <solid|ring|duo|badge>
 *     solid 單色實心  ring 單色線框  duo 雙色(外框+填色)  badge 圖示畫在底牌上(經典金色)
 */
'use strict';
var fs = require('fs'), zlib = require('zlib');
var src = process.argv[2], dst = process.argv[3], MODE = process.argv[4];
if (!src || !dst || ['solid', 'ring', 'duo', 'badge'].indexOf(MODE) < 0) { console.error('用法見檔頭'); process.exit(1); }

function decode(buf) {
  var p = 8, W, H, idat = [];
  while (p < buf.length) {
    var len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { W = data.readUInt32BE(0); H = data.readUInt32BE(4); }
    if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  var raw = zlib.inflateSync(Buffer.concat(idat)), stride = W * 4, px = Buffer.alloc(W * H * 4);
  for (var y = 0; y < H; y++) {
    var f = raw[y * (stride + 1)], row = y * (stride + 1) + 1, o = y * stride;
    for (var x = 0; x < stride; x++) {
      var a = x >= 4 ? px[o + x - 4] : 0, b = y ? px[o + x - stride] : 0, c = (x >= 4 && y) ? px[o + x - stride - 4] : 0;
      var v = raw[row + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { var pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      px[o + x] = v & 255;
    }
  }
  return { W: W, H: H, px: px };
}
var crcTable = [];
for (var n = 0; n < 256; n++) { var cc = n; for (var k = 0; k < 8; k++) cc = cc & 1 ? 0xEDB88320 ^ (cc >>> 1) : cc >>> 1; crcTable.push(cc); }
function crc(b) { var c = -1; for (var i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  var b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0); b.write(type, 4, 'ascii'); data.copy(b, 8);
  b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length);
  return b;
}
function encode(W, H, px) {
  var raw = Buffer.alloc((W * 4 + 1) * H);
  for (var y = 0; y < H; y++) px.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
  var ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

var img = decode(fs.readFileSync(src)), W = img.W, H = img.H, C = W / 12;
var old = img.px, out = Buffer.from(old);

/* 一格 = C×C 的小畫布 */
function getCell(col, row) {
  var c = Buffer.alloc(C * C * 4);
  for (var y = 0; y < C; y++) old.copy(c, y * C * 4, ((row * C + y) * W + col * C) * 4, ((row * C + y) * W + col * C + C) * 4);
  return c;
}
function putCell(c, col, row) {
  for (var y = 0; y < C; y++) c.copy(out, ((row * C + y) * W + col * C) * 4, y * C * 4, (y + 1) * C * 4);
}
function isGold(c, i) { return c[i + 3] > 128 && c[i] > 150 && c[i + 2] < 130 && c[i] - c[i + 2] > 70; }
function inMask(c, i) { return MODE === 'badge' ? isGold(c, i) : c[i + 3] > 128; }

/* 連在一起的色塊 */
function components(c) {
  var lab = new Int32Array(C * C), list = [];
  for (var s = 0; s < C * C; s++) {
    if (lab[s] || !inMask(c, s * 4)) continue;
    var id = list.length + 1, st = [s], comp = { id: id, n: 0, x0: C, x1: 0, y0: C, y1: 0, pts: [] };
    lab[s] = id;
    while (st.length) {
      var p = st.pop(), x = p % C, y = (p - x) / C;
      comp.n++; comp.pts.push(p);
      if (x < comp.x0) comp.x0 = x; if (x > comp.x1) comp.x1 = x; if (y < comp.y0) comp.y0 = y; if (y > comp.y1) comp.y1 = y;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var xx = x + dx, yy = y + dy, q = yy * C + xx;
        if (xx < 0 || yy < 0 || xx >= C || yy >= C || lab[q] || !inMask(c, q * 4)) continue;
        lab[q] = id; st.push(q);
      }
    }
    list.push(comp);
  }
  return list;
}
/* 挑出 want 個「圖案」(badge 模式要先丟掉最大的那塊外框) */
function marks(c, want) {
  var list = components(c);
  if (MODE === 'badge') {
    var big = list.reduce(function (m, k) { var a = (k.x1 - k.x0) * (k.y1 - k.y0), b = (m.x1 - m.x0) * (m.y1 - m.y0); return a > b ? k : m; });
    list = list.filter(function (k) { return k !== big; });
  }
  list.sort(function (a, b) { return b.n - a.n; });
  if (list.length < want) throw new Error('只找到 ' + list.length + ' 個圖案,需要 ' + want);
  return list.slice(0, want);
}
/* 色塊往外長 r 格(把外框線也包進來) */
function grow(comp, r) {
  var set = {};
  comp.pts.forEach(function (p) {
    var x = p % C, y = (p - x) / C;
    for (var dy = -r; dy <= r; dy++) for (var dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r + 1) continue;
      var xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < C && yy < C) set[yy * C + xx] = 1;
    }
  });
  return Object.keys(set).map(Number);
}
function avg(c, pts) {
  var r = 0, g = 0, b = 0, n = 0;
  pts.forEach(function (p) { var i = p * 4; if (c[i + 3] < 200) return; r += c[i]; g += c[i + 1]; b += c[i + 2]; n++; });
  return n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : [0, 0, 0];
}
function lum(c, i) { return c[i] * 0.3 + c[i + 1] * 0.59 + c[i + 2] * 0.11; }
/* 圖案的兩個顏色:深的(外框)和亮的(填色) */
function palette(c, pts) {
  var solid = pts.filter(function (p) { return c[p * 4 + 3] > 200; }).sort(function (a, b) { return lum(c, a * 4) - lum(c, b * 4); });
  var k = Math.max(1, Math.floor(solid.length * 0.25));
  return { dark: avg(c, solid.slice(0, k)), light: avg(c, solid.slice(-k)), all: avg(c, solid) };
}
/* 圖案周圍的底色(透明就回傳 null) */
function backdrop(c, pts) {
  var set = {}, ring = [];
  pts.forEach(function (p) { set[p] = 1; });
  pts.forEach(function (p) {
    var x = p % C, y = (p - x) / C;
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
      var xx = x + d[0], yy = y + d[1], q = yy * C + xx;
      if (xx >= 0 && yy >= 0 && xx < C && yy < C && !set[q]) ring.push(q);
    });
  });
  var op = ring.filter(function (q) { return c[q * 4 + 3] > 200; });
  return op.length > ring.length / 2 ? avg(c, op) : null;
}
function erase(c, pts, bg) {
  pts.forEach(function (p) {
    var i = p * 4;
    if (bg) { c[i] = bg[0]; c[i + 1] = bg[1]; c[i + 2] = bg[2]; c[i + 3] = 255; } else c[i + 3] = 0;
  });
}
/* 疊一個顏色上去,a = 0~1 */
function blend(c, x, y, rgb, a) {
  if (a <= 0 || x < 0 || y < 0 || x >= C || y >= C) return;
  var i = (y * C + x) * 4, da = c[i + 3] / 255, oa = a + da * (1 - a);
  for (var k = 0; k < 3; k++) c[i + k] = Math.round((rgb[k] * a + c[i + k] * da * (1 - a)) / oa);
  c[i + 3] = Math.round(oa * 255);
}
function cut(c, x, y, a) {
  if (a <= 0 || x < 0 || y < 0 || x >= C || y >= C) return;
  c[(y * C + x) * 4 + 3] = Math.round(c[(y * C + x) * 4 + 3] * (1 - a));
}
function cov(sd) { return Math.max(0, Math.min(1, 0.5 - sd)); }

/* 一朵五瓣花,畫在圓心 (cx,cy)、半徑 R 的範圍裡 */
function flower(c, cx, cy, R, pal, w, bg) {
  var pet = [];
  for (var k = 0; k < 5; k++) { var an = -Math.PI / 2 + k * Math.PI * 2 / 5; pet.push([cx + Math.cos(an) * R * 0.56, cy + Math.sin(an) * R * 0.56]); }
  var pr = R * 0.44, hole = R * 0.2;
  for (var y = Math.floor(cy - R - 2); y <= cy + R + 2; y++) for (var x = Math.floor(cx - R - 2); x <= cx + R + 2; x++) {
    var px = x + 0.5, py = y + 0.5, sd = Math.hypot(px - cx, py - cy) - R * 0.3;
    pet.forEach(function (p) { sd = Math.min(sd, Math.hypot(px - p[0], py - p[1]) - pr); });
    var dc = Math.hypot(px - cx, py - cy);
    if (MODE === 'solid') {
      blend(c, x, y, pal.all, cov(sd) * (1 - cov(dc - hole)));
    } else if (MODE === 'ring') {
      blend(c, x, y, pal.all, cov(sd) - cov(sd + w));
      blend(c, x, y, pal.all, cov(dc - hole));
    } else {
      blend(c, x, y, pal.dark, cov(sd));
      blend(c, x, y, pal.light, cov(sd + w));
      blend(c, x, y, pal.dark, cov(dc - hole));
    }
  }
}

/* count 個圖案要擺在哪:1 個置中,2 個並排,3 個排成三角形。回傳 [[dx,dy]...] 和半徑 */
function spots(count, big) {
  if (count === 1) return { R: big, at: [[0, 0]] };
  if (MODE === 'badge') {            // 盾牌上窄下尖:兩個在上、一個在下
    var r = count === 2 ? 12 : 11;
    return { R: r, at: count === 2 ? [[-r - 0.5, 0], [r + 0.5, 0]] : [[-r - 0.5, -r * 0.8], [r + 0.5, -r * 0.8], [0, r * 0.95]] };
  }
  var R = C * (count === 2 ? 0.235 : 0.215);
  return { R: R, at: count === 2 ? [[-R - 1, 0], [R + 1, 0]] : [[0, -R * 0.9], [-R - 1, R * 0.9], [R + 1, R * 0.9]] };
}
function boxOf(ms) {
  var b = { x0: C, x1: 0, y0: C, y1: 0 };
  ms.forEach(function (m) { b.x0 = Math.min(b.x0, m.x0); b.x1 = Math.max(b.x1, m.x1); b.y0 = Math.min(b.y0, m.y0); b.y1 = Math.max(b.y1, m.y1); });
  b.cx = (b.x0 + b.x1 + 1) / 2; b.cy = (b.y0 + b.y1 + 1) / 2;
  return b;
}
function flowers(col, row, count) {
  var c = getCell(col, row), ms = marks(c, count);
  var one = marks(getCell(3, row), 1)[0], big = Math.max(one.x1 - one.x0, one.y1 - one.y0) / 2 + 0.5;
  var all = [];
  ms.forEach(function (m) { all = all.concat(m.pts); });
  var grown = [];
  ms.forEach(function (m) { grown = grown.concat(grow(m, MODE === 'badge' ? 3 : 1)); });
  var pal = palette(c, MODE === 'badge' ? grown : all), bg = MODE === 'badge' ? backdrop(c, grown) : null;
  if (MODE === 'badge') pal.light = avg(c, all);
  erase(c, grown, bg);
  var box = boxOf(ms), sp = spots(count, big + (MODE === 'badge' ? 1.5 : 0));
  var w = MODE === 'ring' ? Math.max(3.5, sp.R * 0.2) : MODE === 'badge' ? Math.max(1.3, sp.R * 0.1) : Math.max(2.5, sp.R * 0.15);
  sp.at.forEach(function (d) { flower(c, MODE === 'badge' ? box.cx + d[0] : C / 2 + d[0], MODE === 'badge' ? box.cy + d[1] : C / 2 + d[1], sp.R, pal, w, bg); });
  return c;
}

/* 把一顆大星星縮小,照 spots 的位置蓋上去(底牌主題不動,原本就畫在盾牌上) */
function stars(row, count) {
  if (MODE === 'badge' || count === 1) return getCell(count === 3 ? 1 : count === 2 ? 2 : 3, row);
  var srcC = getCell(3, row), m = boxOf(marks(srcC, 1)), big = Math.max(m.x1 - m.x0, m.y1 - m.y0) / 2 + 0.5;
  var sp = spots(count, big), k = big / sp.R, c = Buffer.alloc(C * C * 4), N = 4;
  sp.at.forEach(function (d) {
    var cx = C / 2 + d[0], cy = C / 2 + d[1];
    for (var y = Math.floor(cy - sp.R - 2); y <= cy + sp.R + 2; y++) for (var x = Math.floor(cx - sp.R - 2); x <= cx + sp.R + 2; x++) {
      var r = 0, g = 0, b = 0, a = 0;
      for (var j = 0; j < N; j++) for (var i = 0; i < N; i++) {
        var sx = Math.floor(m.cx + (x + (i + 0.5) / N - cx) * k), sy = Math.floor(m.cy + (y + (j + 0.5) / N - cy) * k);
        if (sx < 0 || sy < 0 || sx >= C || sy >= C) continue;
        var q = (sy * C + sx) * 4, al = srcC[q + 3];
        r += srcC[q] * al; g += srcC[q + 1] * al; b += srcC[q + 2] * al; a += al;
      }
      if (a > 0) blend(c, x, y, [r / a, g / a, b / a], a / (N * N * 255));
    }
  });
  return c;
}

/* 一條槓變兩條 */
function twoBars(col, row) {
  var c = getCell(col, row), m = marks(c, 1)[0];
  if (!m || !m.n) return c;
  var pts = grow(m, MODE === 'badge' ? 3 : 1), bg = MODE === 'badge' ? backdrop(c, pts) : null;
  var copy = Buffer.from(c), h = m.y1 - m.y0 + 1, dy = Math.round(h * (MODE === 'badge' ? 1.0 : 0.85));
  erase(c, pts, bg);
  [-dy, dy].forEach(function (d) {
    pts.forEach(function (p) {
      var x = p % C, y = (p - x) / C + d;
      if (y < 0 || y >= C) return;
      var i = p * 4, a = copy[i + 3] / 255;
      if (bg) { var j = (y * C + x) * 4; c[j] = copy[i]; c[j + 1] = copy[i + 1]; c[j + 2] = copy[i + 2]; c[j + 3] = copy[i + 3]; }
      else blend(c, x, y, [copy[i], copy[i + 1], copy[i + 2]], a);
    });
  });
  return c;
}

for (var row = 0; row < 2; row++) {
  putCell(stars(row, 3), 0, row);        // 司令 = 三星
  putCell(stars(row, 2), 1, row);        // 軍長 = 二星
  putCell(getCell(3, row), 2, row);      // 師長 = 一星
  putCell(flowers(1, row, 3), 3, row);   // 旅長 = 三花
  putCell(flowers(2, row, 2), 4, row);   // 團長 = 二花
  putCell(flowers(3, row, 1), 5, row);   // 營長 = 一花
  putCell(twoBars(7, row), 6, row);      // 連長 = 二槓
}
fs.writeFileSync(dst, encode(W, H, out));
console.log('完成:' + dst);
