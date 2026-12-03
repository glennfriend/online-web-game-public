/*
 * 兩人軍棋 AI 的實驗工具(只在電腦上用 Node 跑,不會放進網頁)。
 *
 *   node tools/junqi-ai/lab.js match <A> <B> <盤數> [行程數]          A 對 B,印出勝率
 *   node tools/junqi-ai/lab.js gen <A> <B> <盤數> <輸出檔> [行程數]   對弈並記下局面的特徵和勝負
 *   node tools/junqi-ai/lab.js train <資料檔...>                      用邏輯迴歸算出權重
 *   node tools/junqi-ai/lab.js speed                                 量新 AI 每一步要多久
 *
 * 對手的寫法:L1 ~ L5(遊戲裡的五個等級)、new(新的 AI)、new:8(抽 8 組布陣)、old:math(舊的某個性格)、old(舊的,每盤隨機一種性格)
 * 加上 @檔名 可以讓 new 改用那個檔案裡的權重,例如 new@w1.json
 */
'use strict';
var path = require('path'), fs = require('fs'), cp = require('child_process');
var J = require(path.join(__dirname, '../../app/junqi/engine.js'));
var AI = require(path.join(__dirname, '../../app/junqi/ai.js'));
var DEFAULT_W = AI.getWeights();

function mulberry(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** 把「new:8@w.json」這種寫法變成 (state, side) => move */
function player(spec, rng) {
  var file = null, at = spec.indexOf('@');
  if (at >= 0) { file = spec.slice(at + 1); spec = spec.slice(0, at); }
  var parts = spec.split(':');
  if (/^L[1-5]$/.test(parts[0])) {
    var lv = +parts[0].slice(1);
    return function (state, side) { AI.setWeights(DEFAULT_W); return AI.chooseLevel(state, side, lv, rng); };
  }
  if (parts[0] === 'new') {
    var weights = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : DEFAULT_W;
    var opts = { worlds: +parts[1] || undefined, quiesce: parts[2] === undefined ? undefined : +parts[2], depth: +parts[3] || undefined };
    return function (state, side) { AI.setWeights(weights); return AI.choose(state, side, rng, opts); };
  }
  var persona = parts[1] || J.PERSONA_IDS[Math.floor(rng() * J.PERSONA_IDS.length)];
  return function (state, side) { return J.chooseMove(state, side, rng, persona); };
}

/** 下一盤。seats[0]、seats[1] 是兩方的對手寫法。回傳 { winner, plies, reason, rows } */
function playGame(seats, seed, record, eps) {
  var rng = mulberry(seed);
  var state = J.newGame(J.randomLayout(0, rng), J.randomLayout(1, rng), seed & 1);
  var pl = [player(seats[0], rng), player(seats[1], rng)], rows = [];
  while (!state.over && state.plies < 1500) {
    var side = state.turn, mv;
    if (eps && rng() < eps) {
      // 偶爾亂走一步,讓資料裡的局面多樣一點
      var all = [];
      for (var p = 0; p < 60; p++) {
        if (state.board[p] && state.board[p].side === side) J.legalMoves(state.board, p).forEach(function (to) { all.push({ from: p, to: to }); });
      }
      mv = all[Math.floor(rng() * all.length)];
    } else mv = pl[side](state, side);
    J.move(state, mv.from, mv.to);
    if (record && !state.over && rng() < 0.12) rows.push(AI.stateFeatures(state));
  }
  return { winner: state.over ? state.over.winner : -1, plies: state.plies, reason: state.over ? state.over.reason : 'long', rows: rows };
}

/** 把工作分給好幾個行程,各自跑完再合起來 */
function fanOut(args, games, procs, done) {
  var left = procs, results = [], per = Math.ceil(games / procs);
  for (var k = 0; k < procs; k++) (function (k) {
    var child = cp.fork(__filename, ['worker'].concat(args, [per, k * 100003 + 17]), { silent: true }), out = '';
    child.stdout.on('data', function (d) { out += d; });
    child.stderr.on('data', function (d) { process.stderr.write(d); });
    child.on('exit', function () { results.push(JSON.parse(out)); if (!--left) done(results); });
  })(k);
}

var cmd = process.argv[2], argv = process.argv.slice(3);

if (cmd === 'worker') {
  // worker <mode> <A> <B> <輸出檔> <盤數> <種子>
  var mode = argv[0], A = argv[1], B = argv[2], outFile = argv[3], games = +argv[4], seed0 = +argv[5];
  var res = { a: 0, b: 0, draw: 0, plies: 0, games: 0, reasons: {}, ms: 0 }, lines = [];
  var t0 = Date.now();
  for (var g = 0; g < games; g++) {
    var swap = g & 1;                                     // 每一盤換邊
    var r = playGame(swap ? [B, A] : [A, B], seed0 + g * 7919, mode === 'gen', mode === 'gen' ? 0.04 : 0);
    if (r.winner < 0) res.draw++; else if (r.winner === (swap ? 1 : 0)) res.a++; else res.b++;
    res.plies += r.plies; res.games++;
    res.reasons[r.reason] = (res.reasons[r.reason] || 0) + 1;
    var y = r.winner < 0 ? 0.5 : r.winner === 0 ? 1 : 0;
    r.rows.forEach(function (x) { lines.push(y + ' ' + x.map(function (v) { return +v.toFixed(4); }).join(' ')); });
  }
  res.ms = Date.now() - t0;
  if (mode === 'gen') fs.writeFileSync(outFile + '.' + seed0, lines.join('\n') + '\n');
  process.stdout.write(JSON.stringify(res));
} else if (cmd === 'match' || cmd === 'gen') {
  var isGen = cmd === 'gen';
  var total = +argv[2], procs = +(isGen ? argv[4] : argv[3]) || 12, out = isGen ? argv[3] : '-';
  fanOut([cmd, argv[0], argv[1], out], total, procs, function (list) {
    var s = { a: 0, b: 0, draw: 0, plies: 0, games: 0, reasons: {}, ms: 0 };
    list.forEach(function (r) {
      s.a += r.a; s.b += r.b; s.draw += r.draw; s.plies += r.plies; s.games += r.games; s.ms += r.ms;
      for (var k in r.reasons) s.reasons[k] = (s.reasons[k] || 0) + r.reasons[k];
    });
    var score = (s.a + s.draw / 2) / s.games, se = Math.sqrt(score * (1 - score) / s.games);
    console.log(argv[0] + ' vs ' + argv[1] + ': ' + s.a + ' 勝 ' + s.b + ' 敗 ' + s.draw + ' 和 | A 得分率 ' +
      (score * 100).toFixed(1) + '% ± ' + (se * 196).toFixed(1) + ' (95%) | 平均 ' + Math.round(s.plies / s.games) + ' 步 | ' +
      JSON.stringify(s.reasons) + ' | 每步 ' + (s.ms / s.plies).toFixed(2) + ' ms');
    if (isGen) {
      // 把各行程的檔案合成一個
      var dir = path.dirname(out), base = path.basename(out), all = '';
      fs.readdirSync(dir).forEach(function (f) {
        if (f.indexOf(base + '.') === 0) { all += fs.readFileSync(path.join(dir, f), 'utf8'); fs.unlinkSync(path.join(dir, f)); }
      });
      fs.writeFileSync(out, all);
      console.log('寫入 ' + out + ':' + (all.split('\n').length - 1) + ' 個局面');
    }
  });
} else if (cmd === 'train') {
  var X = [], Y = [];
  argv.forEach(function (f) {
    fs.readFileSync(f, 'utf8').split('\n').forEach(function (line) {
      if (!line) return;
      var v = line.split(' ').map(Number);
      Y.push(v[0]); X.push(v.slice(1));
    });
  });
  var n = X.length, NF = AI.NF, w = new Array(NF).fill(0), k, i2;
  // 留最後 10% 當驗證(整段切,不是逐筆抽,因為同一盤的局面彼此相關)
  var cut = Math.floor(n * 0.9), L2 = 1e-4;
  var loss = function (from, to) {
    var s = 0;
    for (var a = from; a < to; a++) {
      var z = 0;
      for (var b = 0; b < NF; b++) z += w[b] * X[a][b];
      var pz = 1 / (1 + Math.exp(-z)), y = Y[a];
      s -= y * Math.log(pz + 1e-12) + (1 - y) * Math.log(1 - pz + 1e-12);
    }
    return s / (to - from);
  };
  // 各特徵的大小差很多,用 Adam 比較穩
  var m = new Array(NF).fill(0), v2 = new Array(NF).fill(0);
  for (var it = 1; it <= 400; it++) {
    var grad = new Array(NF).fill(0);
    for (i2 = 0; i2 < cut; i2++) {
      var z = 0;
      for (k = 0; k < NF; k++) z += w[k] * X[i2][k];
      var e = 1 / (1 + Math.exp(-z)) - Y[i2];
      for (k = 0; k < NF; k++) grad[k] += e * X[i2][k];
    }
    for (k = 0; k < NF; k++) {
      var gk = grad[k] / cut + L2 * w[k];
      m[k] = 0.9 * m[k] + 0.1 * gk; v2[k] = 0.999 * v2[k] + 0.001 * gk * gk;
      w[k] -= 0.05 * (m[k] / (1 - Math.pow(0.9, it))) / (Math.sqrt(v2[k] / (1 - Math.pow(0.999, it))) + 1e-8);
    }
    if (it % 100 === 0) console.error('第 ' + it + ' 輪:訓練 ' + loss(0, cut).toFixed(4) + ' 驗證 ' + loss(cut, n).toFixed(4));
  }
  console.error(n + ' 個局面');
  w.forEach(function (x, idx) { console.error('  ' + AI.FEATURE_NAMES[idx] + ': ' + x.toFixed(3)); });
  console.log(JSON.stringify(w.map(function (x) { return +x.toFixed(3); })));
} else if (cmd === 'speed') {
  var rng = mulberry(5), times = [];
  for (var gg = 0; gg < 20; gg++) {
    var st = J.newGame(J.randomLayout(0, rng), J.randomLayout(1, rng), gg & 1);
    while (!st.over && st.plies < 600) {
      var t1 = process.hrtime.bigint();
      var mv2 = AI.choose(st, st.turn, rng);
      times.push(Number(process.hrtime.bigint() - t1) / 1e6);
      J.move(st, mv2.from, mv2.to);
    }
  }
  times.sort(function (a, b) { return a - b; });
  console.log('每步(毫秒)平均 ' + (times.reduce(function (a, b) { return a + b; }, 0) / times.length).toFixed(2) +
    ' 中位數 ' + times[times.length >> 1].toFixed(2) + ' 99% ' + times[Math.floor(times.length * 0.99)].toFixed(2) +
    ' 最慢 ' + times[times.length - 1].toFixed(2) + '(' + times.length + ' 步)');
} else {
  console.log('用法見檔案開頭的說明');
}
