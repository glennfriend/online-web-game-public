/*
 * 兩人軍棋的電腦對手「軍師」:不靠一條條寫死的規則,而是三個通用的步驟。
 *
 *   1. 推測:依照看得到的資訊(哪些棋動過、交手的結果、陣亡的棋可能是什麼、每種棋的數量),
 *      抽出幾組「對方完整的布陣可能長怎樣」。每一組都符合所有已知的事實。
 *   2. 搜尋:在每一組裡,試我方每一步、再試對方每一種回應,看最壞會變成什麼局面。
 *   3. 估值:局面的好壞 = 一組特徵 × 權重。特徵描述的是「處境」而不只是棋的種類,
 *      例如一顆棋還能不能動、對方還活著的棋裡它贏幾顆輸幾顆。
 *      權重不是人訂的,是讓電腦自己下幾萬盤之後統計出來的(tools/junqi-ai/lab.js)。
 *
 * 最後把每一步在各組布陣裡的結果平均,選最好的。只看兩步,所以反應很快。
 * 純 JS、無相依,瀏覽器與 Node 皆可載入;需要先載入 engine.js。
 */
(function (root) {
  'use strict';

  var NODE = typeof module !== 'undefined' && module.exports;
  var J = NODE ? require('./engine.js') : root.Junqi;
  var N = 60, BOMB = J.BOMB, MINE = J.MINE, FLAG = J.FLAG, COUNT = J.COUNT;
  var roadAdj = J.roadAdj, railNext = J.railNext;
  var camp = new Uint8Array(N), hq = new Uint8Array(N), station = new Uint8Array(N);
  var p, i;
  for (p = 0; p < N; p++) { camp[p] = J.isCamp(p) ? 1 : 0; hq[p] = J.isHQ(p) ? 1 : 0; station[p] = J.isStation(p) ? 1 : 0; }

  function rowOf(pos) { return (pos / 5) | 0; }
  function homeRow(pos, side) { return side === 0 ? 11 - rowOf(pos) : rowOf(pos); }   // 0 = 自己的最後一列

  // 空棋盤上從 a 走到 b 最少要幾步(鐵路上一步可以走整條直線)
  var DIST = new Uint8Array(N * N).fill(99);
  (function () {
    var nb = [];
    for (var a = 0; a < N; a++) {
      var list = roadAdj[a].slice();
      for (var d = 0; d < 4; d++) for (var nx = railNext[a][d]; nx >= 0; nx = railNext[nx][d]) if (list.indexOf(nx) < 0) list.push(nx);
      nb.push(list);
    }
    for (a = 0; a < N; a++) {
      var queue = [a]; DIST[a * N + a] = 0;
      for (var h = 0; h < queue.length; h++) {
        var cur = queue[h];
        for (var k = 0; k < nb[cur].length; k++) {
          var q = nb[cur][k];
          if (DIST[a * N + q] === 99) { DIST[a * N + q] = DIST[a * N + cur] + 1; queue.push(q); }
        }
      }
    }
  })();

  /* ---------- 走法(在自己的陣列上算,比引擎的版本快) ---------- */
  // ty[pos] = 棋的種類(0 = 空),sd[pos] = 哪一方(-1 = 空)
  var stamp = new Int32Array(N), stampGen = 0, vis = new Int32Array(N), visGen = 0, stack = new Int8Array(N);

  /** 把 side 所有的走法寫進 buf(from * 64 + to),回傳幾步 */
  function gen(ty, sd, side, buf) {
    var n = 0, pos, k, d, q, nx, t, adj, rails;
    for (pos = 0; pos < N; pos++) {
      if (sd[pos] !== side) continue;
      t = ty[pos];
      if (t >= MINE || hq[pos]) continue;
      stampGen++;
      adj = roadAdj[pos];
      for (k = 0; k < adj.length; k++) {
        q = adj[k];
        if (sd[q] < 0 || (sd[q] !== side && !camp[q])) { stamp[q] = stampGen; buf[n++] = pos * 64 + q; }
      }
      if (!station[pos]) continue;
      if (t === 1) {
        // 工兵在鐵路上可以轉彎
        var top = 0;
        visGen++; vis[pos] = visGen; stack[top++] = pos;
        while (top) {
          rails = railNext[stack[--top]];
          for (d = 0; d < 4; d++) {
            nx = rails[d];
            if (nx < 0 || vis[nx] === visGen) continue;
            vis[nx] = visGen;
            if (sd[nx] < 0) { stack[top++] = nx; if (stamp[nx] !== stampGen) { stamp[nx] = stampGen; buf[n++] = pos * 64 + nx; } }
            else if (sd[nx] !== side && stamp[nx] !== stampGen) { stamp[nx] = stampGen; buf[n++] = pos * 64 + nx; }
          }
        }
      } else {
        for (d = 0; d < 4; d++) {
          for (nx = railNext[pos][d]; nx >= 0; nx = railNext[nx][d]) {
            if (sd[nx] < 0) { if (stamp[nx] !== stampGen) { stamp[nx] = stampGen; buf[n++] = pos * 64 + nx; } continue; }
            if (sd[nx] !== side && stamp[nx] !== stampGen) { stamp[nx] = stampGen; buf[n++] = pos * 64 + nx; }
            break;
          }
        }
      }
    }
    return n;
  }

  /** 走一步。回傳 1 = 奪旗,0 = 其他。用 undo 的四個值可以還原。 */
  var uT = new Int8Array(8), uS = new Int8Array(8);       // 每一層存 to 那格原本的東西
  function make(ty, sd, from, to, ply) {
    var a = ty[from], d = ty[to], s = sd[from];
    uT[ply] = d; uS[ply] = sd[to];
    ty[from] = 0; sd[from] = -1;
    if (!d) { ty[to] = a; sd[to] = s; return 0; }
    if (d === FLAG) { ty[to] = a; sd[to] = s; return 1; }
    var win;
    if (a === BOMB || d === BOMB) win = 0;
    else if (d === MINE) win = a === 1 ? 1 : -1;
    else win = a > d ? 1 : a < d ? -1 : 0;
    if (win > 0) { ty[to] = a; sd[to] = s; }
    else if (win === 0) { ty[to] = 0; sd[to] = -1; }
    return 0;
  }
  function unmake(ty, sd, from, to, ply, a, s) {
    ty[from] = a; sd[from] = s;
    ty[to] = uT[ply]; sd[to] = uS[ply];
  }

  /* ---------- 估值:特徵 × 權重 ---------- */
  var NF = 24;
  var FEATURE_NAMES = [
    '工兵', '排長', '連長', '營長', '團長', '旅長', '師長', '軍長', '司令', '炸彈', '地雷',
    '卡在大本營', '贏得了幾顆敵棋', '會被幾顆敵棋吃', '炸彈×敵方最大的棋', '工兵×敵方地雷', '最大的棋比對方大',
    '逼近敵旗(總和)', '逼近敵旗(最近)', '軍旗旁的自己人', '軍旗旁的地雷', '往前推進', '行營裡的棋', '能動的棋'
  ];
  // 由 tools/junqi-ai/lab.js train 算出來的權重(自我對弈的結果做邏輯迴歸)
  var WEIGHTS = [
    0.099, 0.007, -0.004, 0.07, 0.05, 0.113, 0.102, 0.149, 0.238, 0.185, 0.759,
    0.063, 0.03, -0.659, 0.069, 0.767, 0.185,
    1.095, 2.374, 0.806, 0.206, -0.468, 0.077, 0.001
  ];
  var WIN = 30;

  var cnt = [new Int8Array(13), new Int8Array(13)];       // 每一方每種棋還有幾顆
  var mob = [new Int8Array(13), new Int8Array(13)];       // 其中還能動的(不在大本營)
  var below = [new Int8Array(11), new Int8Array(11)];     // below[s][t] = s 方比 t 小的官兵有幾顆
  var above = [new Int8Array(11), new Int8Array(11)];     // above[s][t] = s 方能動、比 t 大的官兵有幾顆
  var F = [new Float64Array(NF), new Float64Array(NF)];

  /** 算出兩方的特徵,放在 F[0]、F[1] */
  function features(ty, sd) {
    var s, t, pos, o, k, f;
    var flag = [-1, -1], top = [0, 0];
    for (s = 0; s < 2; s++) { cnt[s].fill(0); mob[s].fill(0); F[s].fill(0); }
    for (pos = 0; pos < N; pos++) {
      s = sd[pos];
      if (s < 0) continue;
      t = ty[pos];
      cnt[s][t]++;
      if (t === FLAG) flag[s] = pos;
      else if (t <= BOMB && !hq[pos]) { mob[s][t]++; if (t <= 9 && t > top[s]) top[s] = t; }
    }
    for (s = 0; s < 2; s++) {
      var lo = 0, hi = 0;
      for (t = 1; t <= 9; t++) { below[s][t] = lo; lo += cnt[s][t]; }
      for (t = 9; t >= 1; t--) { above[s][t] = hi; hi += mob[s][t]; }
    }
    for (pos = 0; pos < N; pos++) {
      s = sd[pos];
      if (s < 0) continue;
      t = ty[pos]; o = 1 - s; f = F[s];
      if (t <= MINE) f[t - 1]++;
      if (t > BOMB) continue;
      if (hq[pos]) { f[11] += t <= 9 ? t / 9 : 0.5; continue; }
      // 這顆棋還能動
      if (t <= 9) {
        f[12] += (below[o][t] + (t === 1 ? cnt[o][MINE] : 0)) / 10;
        f[13] += above[o][t] / 10 * t / 9;
      }
      if (flag[o] >= 0) {
        var near = 1 / (1 + DIST[pos * N + flag[o]]);
        f[17] += near;
        if (near > f[18]) f[18] = near;
      }
      f[21] += homeRow(pos, s) / 110;
      if (camp[pos]) f[22] += 0.2;
      f[23] += 0.1;
    }
    for (s = 0; s < 2; s++) {
      o = 1 - s; f = F[s];
      f[14] = mob[s][BOMB] * top[o] / 9;
      f[15] = mob[s][1] ? cnt[o][MINE] / 3 : 0;
      f[16] = top[s] > top[o] ? 1 : 0;
      if (flag[s] >= 0) {
        var adj = roadAdj[flag[s]];
        for (k = 0; k < adj.length; k++) if (sd[adj[k]] === s) { f[19]++; if (ty[adj[k]] === MINE) f[20]++; }
      }
    }
  }
  /** 從 side 的角度看,這個局面有多好(正的 = 好) */
  function evaluate(ty, sd, side) {
    features(ty, sd);
    var a = F[side], b = F[1 - side], v = 0;
    for (var k = 0; k < NF; k++) v += WEIGHTS[k] * (a[k] - b[k]);
    return v;
  }

  /* ---------- 推測:抽出符合所有已知事實的敵方布陣 ---------- */
  var ALL_RANKS = 0;
  for (i = 1; i <= 9; i++) ALL_RANKS |= 1 << i;
  var ANY = ALL_RANKS | (1 << BOMB) | (1 << MINE) | (1 << FLAG);

  /** 位置 pos 上的敵棋 e,從看得到的資訊判斷可能是哪些種類(位元遮罩) */
  function maskOf(e, pos) {
    if (e.revealed) return 1 << FLAG;
    if (e.known) return 1 << e.known;
    var m = 0, t, back = homeRow(pos, e.side);
    for (t = e.lo + 1; t <= 9; t++) m |= 1 << t;
    if (!e.survived && (e.moved || back !== 5)) m |= 1 << BOMB;        // 贏過的不是炸彈;沒動過又在第一線的也不是
    if (!e.moved) {
      if (!e.notMine && back <= 1) m |= 1 << MINE;
      if (hq[pos] && back === 0) m |= 1 << FLAG;
    }
    return m || ANY;
  }

  /**
   * 建立取樣器:slots 是敵方 25 顆棋(活著的在前,陣亡的在後)各自可能的種類,
   * 找出一組符合「每種棋數量固定」的分配,之後每次隨機交換兩顆來得到下一組。
   */
  function sampler(state, side, rng) {
    var foe = 1 - side, board = state.board, masks = [], where = [], pos, k, t;
    for (pos = 0; pos < N; pos++) if (board[pos] && board[pos].side === foe) { masks.push(maskOf(board[pos], pos)); where.push(pos); }
    var alive = masks.length, dead = (state.dead && state.dead[foe]) || [];
    for (k = 0; k < dead.length && masks.length < 25; k++) masks.push(dead[k]);
    while (masks.length < 25) masks.push(ANY);            // 舊存檔沒有陣亡紀錄:當成什麼都有可能
    var units = [];
    for (t = 1; t <= 12; t++) for (k = 0; k < COUNT[t]; k++) units.push(t);
    var S = masks.length, owner = new Int8Array(25).fill(-1), assign = new Int8Array(S), seen;

    function tryPlace(slot) {
      for (var u = 0; u < 25; u++) {
        if (seen[u] || !(masks[slot] >> units[u] & 1)) continue;
        seen[u] = 1;
        if (owner[u] < 0 || tryPlace(owner[u])) { owner[u] = slot; return true; }
      }
      return false;
    }
    function match() {
      owner.fill(-1);
      for (var s = 0; s < S; s++) { seen = new Uint8Array(25); if (!tryPlace(s)) return false; }
      for (var u = 0; u < 25; u++) if (owner[u] >= 0) assign[owner[u]] = units[u];
      return true;
    }
    if (!match()) {
      // 資訊互相矛盾(不應該發生):先放寬陣亡的棋,再不行就全部放寬
      for (k = alive; k < S; k++) masks[k] = ANY;
      if (!match()) { for (k = 0; k < S; k++) masks[k] = ANY; match(); }
    }
    function mix(times) {
      for (var n = 0; n < times; n++) {
        var a = (rng() * S) | 0, b = (rng() * S) | 0, ta = assign[a], tb = assign[b];
        if (ta === tb || !(masks[a] >> tb & 1) || !(masks[b] >> ta & 1)) continue;
        assign[a] = tb; assign[b] = ta;
      }
    }
    mix(600);
    return {
      alive: alive, where: where, assign: assign,
      next: function () { mix(150); }
    };
  }

  /* ---------- 選一步棋 ---------- */
  var buf0 = new Int16Array(256), buf1 = new Int16Array(256), buf2 = new Int16Array(256);
  var ty = new Int8Array(N), sd = new Int8Array(N);

  /** 輪到 side 之後的局面:如果有划算的吃子就算吃完的結果(免得把「下一步就能吃回來」的局面看得太壞) */
  function settle(side, base) {
    var n = gen(ty, sd, side, buf2), best = base, k, from, to, a;
    for (k = 0; k < n; k++) {
      to = buf2[k] & 63;
      if (sd[to] < 0) continue;
      from = buf2[k] >> 6; a = ty[from];
      var v = make(ty, sd, from, to, 2) ? WIN : evaluate(ty, sd, side);
      unmake(ty, sd, from, to, 2, a, side);
      if (v > best) best = v;
    }
    return best;
  }

  var buf3 = new Int16Array(256);
  /** 我方走完之後,對方如果有划算的吃子,算吃完的結果(從 side 的角度,所以取最小) */
  function threat(side, base) {
    var foe = 1 - side, n = gen(ty, sd, foe, buf3), worst = base, k, from, to, a;
    for (k = 0; k < n; k++) {
      to = buf3[k] & 63;
      if (sd[to] < 0) continue;
      from = buf3[k] >> 6; a = ty[from];
      var v = make(ty, sd, from, to, 3) ? -WIN : evaluate(ty, sd, side);
      unmake(ty, sd, from, to, 3, a, foe);
      if (v < worst) worst = v;
    }
    return worst;
  }
  /**
   * 第三步:對方回應之後,我方再走一步能到的最好局面。
   * 已經不可能比 bound(這一步目前算到的最壞結果)更差時就不用再算了。
   */
  function third(side, bound, quiesce) {
    var n = gen(ty, sd, side, buf2), best = -Infinity, pass, k, from, to, a, v;
    if (!n) return -WIN;
    for (pass = 0; pass < 2; pass++) {                    // 先試吃子,比較快找到好棋
      for (k = 0; k < n; k++) {
        to = buf2[k] & 63;
        if ((sd[to] >= 0) !== (pass === 0)) continue;
        from = buf2[k] >> 6; a = ty[from];
        if (make(ty, sd, from, to, 2)) v = WIN;
        else { v = evaluate(ty, sd, side); if (quiesce === 2 || (quiesce && uT[2])) v = threat(side, v); }
        unmake(ty, sd, from, to, 2, a, side);
        if (v > best) { best = v; if (best >= bound) return best; }
      }
    }
    return best;
  }

  /**
   * 回傳 { from, to }。opts:
   *   worlds 抽幾組敵方布陣(預設 12)  noise 隨機程度(預設 0.02)  depth 看幾步(1 = 只看自己這一步,預設 2,3 = 再多看自己的下一步)
   *   budget 思考時間上限(毫秒);超過就用已經算好的幾組,不設就全部算完
   *   quiesce 對方回應之後要不要再看我方的吃子:0 不看、1 對方吃子之後才看(預設)、2 每次都看
   */
  function choose(state, side, rng, opts) {
    rng = rng || Math.random;
    opts = opts || {};
    var W = opts.worlds || 12, quiesce = opts.quiesce === undefined ? 1 : opts.quiesce, noise = opts.noise === undefined ? 0.02 : opts.noise;
    var deep = opts.depth !== 1, three = opts.depth === 3;
    var foe = 1 - side, board = state.board, pos, k, j, w;
    var smp = sampler(state, side, rng);
    ty.fill(0); sd.fill(-1);
    for (pos = 0; pos < N; pos++) if (board[pos]) { sd[pos] = board[pos].side; if (board[pos].side === side) ty[pos] = board[pos].type; }
    for (k = 0; k < smp.alive; k++) ty[smp.where[k]] = smp.assign[k];
    var n0 = gen(ty, sd, side, buf0);
    if (!n0) return null;
    var total = new Float64Array(n0);
    var began = opts.budget ? Date.now() : 0, used = 0;
    for (w = 0; w < W; w++) {
      // 有時間上限的話:至少算 3 組,之後超過時間就用已經算好的
      if (began && w >= 3 && Date.now() - began > opts.budget) break;
      used++;
      if (w) smp.next();
      for (k = 0; k < smp.alive; k++) ty[smp.where[k]] = smp.assign[k];
      for (k = 0; k < n0; k++) {
        var from = buf0[k] >> 6, to = buf0[k] & 63, a = ty[from], worst;
        if (make(ty, sd, from, to, 0)) worst = WIN;
        else if (!deep) worst = evaluate(ty, sd, side);
        else {
          var n1 = gen(ty, sd, foe, buf1);
          worst = n1 ? Infinity : WIN;                    // 對方沒有棋可以走,就是我贏
          for (var pass = 0; pass < 2 && worst > -WIN; pass++) {      // 先算對方的吃子:通常最壞的結果在這裡
            for (j = 0; j < n1; j++) {
              var f1 = buf1[j] >> 6, t1 = buf1[j] & 63, a1 = ty[f1], v;
              if ((sd[t1] >= 0) !== (pass === 0)) continue;
              if (make(ty, sd, f1, t1, 1)) v = -WIN;
              else if (three) v = third(side, worst, quiesce);
              else { v = evaluate(ty, sd, side); if (quiesce === 2 || (quiesce && uT[1])) v = settle(side, v); }
              unmake(ty, sd, f1, t1, 1, a1, foe);
              if (v < worst) { worst = v; if (v <= -WIN) break; }
            }
          }
        }
        unmake(ty, sd, from, to, 0, a, side);
        total[k] += worst;
      }
    }
    var last = state.lastMove && state.lastMove[side], best = -1, bestScore = -Infinity;
    for (k = 0; k < n0; k++) {
      var s = total[k] / used + rng() * noise;
      if (last && last.from === (buf0[k] & 63) && last.to === (buf0[k] >> 6)) s -= 0.05;   // 不要來回踱步
      if (s > bestScore) { bestScore = s; best = k; }
    }
    return { from: buf0[best] >> 6, to: buf0[best] & 63 };
  }

  /** 訓練用:這個局面(用真實的棋)從 side 0 看的特徵差 */
  function stateFeatures(state) {
    ty.fill(0); sd.fill(-1);
    for (var pos = 0; pos < N; pos++) if (state.board[pos]) { sd[pos] = state.board[pos].side; ty[pos] = state.board[pos].type; }
    features(ty, sd);
    var out = new Array(NF);
    for (var k = 0; k < NF; k++) out[k] = F[0][k] - F[1][k];
    return out;
  }

  /*
   * 五個等級。都只用看得到的資訊,差別在想得多仔細、走棋有多隨興:
   *   worlds 越多,對敵方棋子的推測越準;depth 1 不會想對方怎麼回應;noise 越大越常走不是最好的棋。
   */
  var LEVELS = [null,
    { name: 'Level 1', desc: '基本:只看眼前這一步,常常走得很隨興', worlds: 3, depth: 1, quiesce: 0, noise: 0.5 },
    { name: 'Level 2', desc: '會想你下一步怎麼回應,但還是有點隨興', worlds: 3, depth: 2, quiesce: 0, noise: 0.35 },
    { name: 'Level 3', desc: '會算吃子之後的交換,很少亂走', worlds: 5, depth: 2, quiesce: 1, noise: 0.15 },
    { name: 'Level 4', desc: '對你的棋推測得更準,幾乎不失誤', worlds: 12, depth: 2, quiesce: 1, noise: 0.02 },
    { name: 'Level 5', desc: '最強:多想一步,連自己接下來怎麼走都算進去', worlds: 8, depth: 3, quiesce: 1, noise: 0, budget: 700 }
  ];
  function chooseLevel(state, side, level, rng) { return choose(state, side, rng, LEVELS[level] || LEVELS[3]); }

  var api = {
    choose: choose, chooseLevel: chooseLevel, LEVELS: LEVELS, stateFeatures: stateFeatures, NF: NF, FEATURE_NAMES: FEATURE_NAMES,
    getWeights: function () { return WEIGHTS.slice(); },
    setWeights: function (w) { WEIGHTS = w.slice(); }
  };
  if (NODE) module.exports = api;
  else root.JunqiAI = api;
})(typeof self !== 'undefined' ? self : this);
