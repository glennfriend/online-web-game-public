/*
 * 兩人軍棋(陸軍棋,布陣暗棋)引擎:棋盤、走法、勝負判定、電腦對手。
 * 純 JS、無相依,瀏覽器與 Node 皆可載入。
 *
 * 棋盤 12 列 × 5 行,位置 pos = r * 5 + c。
 *   side 0(玩家)在下方第 6~11 列,side 1(電腦)在上方第 0~5 列。
 * 棋子種類 type:1~9 = 工兵…司令(數字越大越大),10 = 炸彈,11 = 地雷,12 = 軍旗
 */
(function (root) {
  'use strict';

  var ROWS = 12, COLS = 5, N = 60;
  var BOMB = 10, MINE = 11, FLAG = 12;
  var NAMES = ['', '工兵', '排長', '連長', '營長', '團長', '旅長', '師長', '軍長', '司令', '炸彈', '地雷', '軍旗'];
  var COUNT = [0, 3, 3, 3, 2, 2, 2, 2, 1, 1, 2, 3, 1];
  var VALUE = [0, 13, 5, 8, 12, 18, 26, 36, 52, 75, 28, 14, 1000];

  var camp = new Uint8Array(N), hq = new Uint8Array(N), station = new Uint8Array(N);
  var roadAdj = [], railNext = [];
  var DR = [-1, 1, 0, 0], DC = [0, 0, -1, 1];

  (function build() {
    var r, c, d, p;
    [[2, 1], [2, 3], [3, 2], [4, 1], [4, 3], [7, 1], [7, 3], [8, 2], [9, 1], [9, 3]].forEach(function (x) { camp[x[0] * 5 + x[1]] = 1; });
    [[0, 1], [0, 3], [11, 1], [11, 3]].forEach(function (x) { hq[x[0] * 5 + x[1]] = 1; });
    for (r = 0; r < ROWS; r++) for (c = 0; c < COLS; c++) {
      if (r === 1 || r === 5 || r === 6 || r === 10 || ((c === 0 || c === 4) && r >= 1 && r <= 10)) station[r * 5 + c] = 1;
    }
    function inside(rr, cc) { return rr >= 0 && rr < ROWS && cc >= 0 && cc < COLS; }
    // 兩軍之間只有第 0、2、4 行相通
    function crossOK(r1, r2, cc) { return !((r1 === 5 && r2 === 6) || (r1 === 6 && r2 === 5)) || cc % 2 === 0; }
    for (r = 0; r < ROWS; r++) for (c = 0; c < COLS; c++) {
      p = r * 5 + c;
      var list = [], rails = [-1, -1, -1, -1];
      for (d = 0; d < 4; d++) {
        var rr = r + DR[d], cc = c + DC[d];
        if (!inside(rr, cc) || !crossOK(r, rr, c)) continue;
        var q = rr * 5 + cc;
        list.push(q);
        if (station[p] && station[q]) {
          var horizontal = d >= 2;
          if (horizontal ? (r === 1 || r === 5 || r === 6 || r === 10)
                         : (c === 0 || c === 4 || (c === 2 && Math.min(r, rr) === 5))) rails[d] = q;
        }
      }
      roadAdj.push(list);
      railNext.push(rails);
    }
    // 行營和斜角的四個位置相通
    for (p = 0; p < N; p++) {
      if (!camp[p]) continue;
      r = Math.floor(p / 5); c = p % 5;
      [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (x) {
        var q = (r + x[0]) * 5 + c + x[1];
        if (roadAdj[p].indexOf(q) < 0) roadAdj[p].push(q);
        if (roadAdj[q].indexOf(p) < 0) roadAdj[q].push(p);
      });
    }
  })();

  function rowOf(p) { return Math.floor(p / 5); }
  function homeRow(p, side) { return side === 0 ? 11 - rowOf(p) : rowOf(p); }   // 0 = 最後一列

  /** 布陣規則:這種棋能不能放在這個位置 */
  function canPlace(type, pos, side) {
    var r = rowOf(pos);
    if (side === 0 ? r < 6 : r > 5) return false;
    if (camp[pos]) return false;
    var back = homeRow(pos, side);
    if (type === FLAG) return !!hq[pos];
    if (type === MINE) return back <= 1;
    if (type === BOMB) return back !== 5;
    return true;
  }

  function piece(side, type) {
    return { side: side, type: type, moved: false, lo: 0, hi: 10, survived: false, notMine: false, known: 0, revealed: false };
  }

  function shuffle(a, rng) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1)), t = a[i];
      a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /** 隨機產生一個合規、還算合理的陣形。回傳 { pos: type } */
  function randomLayout(side, rng) {
    rng = rng || Math.random;
    var P = function (back, c) { return (side === 0 ? 11 - back : back) * 5 + c; };   // back 0 = 最後一列
    var out = {}, pool = [];
    var t, i;
    for (t = 1; t <= 9; t++) for (i = 0; i < COUNT[t]; i++) pool.push(t);
    var fc = rng() < 0.5 ? 1 : 3;
    out[P(0, fc)] = FLAG;
    // 地雷:多半圍在軍旗旁邊
    var mineSpots = rng() < 0.7
      ? [P(1, fc), P(0, fc - 1), P(0, fc + 1)]
      : shuffle([P(1, 0), P(1, 1), P(1, 2), P(1, 3), P(1, 4), P(0, 0), P(0, 2), P(0, 4)], rng).slice(0, 3);
    mineSpots.forEach(function (p) { out[p] = MINE; });
    var free = [];
    for (var p = 0; p < N; p++) {
      var r = rowOf(p);
      if ((side === 0 ? r >= 6 : r <= 5) && !camp[p] && out[p] === undefined) free.push(p);
    }
    shuffle(free, rng);
    // 炸彈不能放第一線
    for (i = 0; i < 2; i++) {
      var k = free.findIndex(function (q) { return homeRow(q, side) !== 5 && !hq[q]; });
      out[free[k]] = BOMB; free.splice(k, 1);
    }
    // 另一個大本營放小棋(放進去就不能動了)
    var otherHQ = P(0, 4 - fc);
    var low = pool.indexOf(rng() < 0.5 ? 2 : 3);
    out[otherHQ] = pool[low]; pool.splice(low, 1);
    free.splice(free.indexOf(otherHQ), 1);
    shuffle(pool, rng);
    free.forEach(function (q, idx) { out[q] = pool[idx]; });
    return out;
  }

  function validLayout(side, layout) {
    var cnt = COUNT.map(function () { return 0; }), total = 0;
    for (var p in layout) {
      if (!canPlace(layout[p], +p, side)) return false;
      cnt[layout[p]]++; total++;
    }
    if (total !== 25) return false;
    for (var t = 1; t <= 12; t++) if (cnt[t] !== COUNT[t]) return false;
    return true;
  }

  function newGame(layout0, layout1, first) {
    var board = new Array(N).fill(null), p;
    for (p in layout0) board[+p] = piece(0, layout0[p]);
    for (p in layout1) board[+p] = piece(1, layout1[p]);
    return { board: board, turn: first || 0, plies: 0, quiet: 0, over: null, lastMove: [null, null], minesGone: [0, 0], dead: [[], []] };
  }

  /** 位置 pos 上的棋可以走到哪些位置 */
  function legalMoves(board, pos, asType) {
    var p = board[pos];
    if (!p) return [];
    var type = asType || p.type;
    if (type === MINE || type === FLAG || hq[pos]) return [];
    var seen = new Uint8Array(N), out = [], i, d, q, nx;
    function add(x) { if (!seen[x]) { seen[x] = 1; out.push(x); } }
    var adj = roadAdj[pos];
    for (i = 0; i < adj.length; i++) {
      q = board[adj[i]];
      if (!q) add(adj[i]);
      else if (q.side !== p.side && !camp[adj[i]]) add(adj[i]);
    }
    if (station[pos]) {
      if (type === 1) {
        // 工兵在鐵路上可以轉彎
        var visited = new Uint8Array(N), queue = [pos];
        visited[pos] = 1;
        while (queue.length) {
          var cur = queue.pop();
          for (d = 0; d < 4; d++) {
            nx = railNext[cur][d];
            if (nx < 0 || visited[nx]) continue;
            visited[nx] = 1;
            q = board[nx];
            if (!q) { add(nx); queue.push(nx); }
            else if (q.side !== p.side) add(nx);
          }
        }
      } else {
        for (d = 0; d < 4; d++) {
          for (nx = railNext[pos][d]; nx >= 0; nx = railNext[nx][d]) {
            q = board[nx];
            if (!q) { add(nx); continue; }
            if (q.side !== p.side) add(nx);
            break;
          }
        }
      }
    }
    return out;
  }

  /** 從 from 走到 to 實際經過的位置(含頭尾),給畫面做移動動畫用。要在棋還沒動之前呼叫。 */
  function path(board, from, to) {
    if (roadAdj[from].indexOf(to) >= 0) return [from, to];
    // 沿著鐵路找最短的路(工兵會轉彎)
    var prev = {}, queue = [from], h, i, cur, nx;
    prev[from] = -1;
    for (h = 0; h < queue.length; h++) {
      cur = queue[h];
      var list = railNext[cur];
      for (i = 0; i < list.length; i++) {
        nx = list[i];
        if (nx < 0 || prev[nx] !== undefined) continue;
        prev[nx] = cur;
        if (nx === to) {
          var out = [];
          for (; nx >= 0; nx = prev[nx]) out.unshift(nx);
          return out;
        }
        if (!board[nx]) queue.push(nx);
      }
    }
    return [from, to];
  }

  /** 攻方 a 碰守方 d 的結果:'win' 攻方贏、'lose' 攻方輸、'tie' 同歸於盡、'flag' 奪旗 */
  function battle(a, d) {
    if (d === FLAG) return 'flag';
    if (a === BOMB || d === BOMB) return 'tie';
    if (d === MINE) return a === 1 ? 'win' : 'lose';
    return a > d ? 'win' : a < d ? 'lose' : 'tie';
  }

  /**
   * 一顆棋陣亡時,對手從這次交手能知道它「可能是哪些棋」:回傳位元遮罩(第 t 位 = 可能是種類 t)。
   * 只用對手自己那顆棋的種類 t 和交手結果,不偷看陣亡那顆棋本身。
   *   attacked = true:陣亡的棋是主動攻擊的一方;false:它是被攻擊的一方。
   *   tie = true:同歸於盡;false:它單方面輸掉。
   */
  function deadMask(t, attacked, tie) {
    var m = 0, k;
    function ranks(from, to) { for (k = from; k <= to; k++) m |= 1 << k; }
    if (tie) {
      if (t <= 9) m = (1 << t) | (1 << BOMB);                       // 同級,或它是炸彈
      else if (t === MINE) m = 1 << BOMB;                           // 炸彈撞地雷
      else { ranks(1, 9); m |= 1 << BOMB; if (!attacked) m |= 1 << MINE; }   // 被我的炸彈炸掉:什麼都有可能
    } else if (attacked) {
      if (t === MINE) ranks(2, 9); else ranks(1, t - 1);            // 撞上地雷的不是工兵;不然就是比較小
    } else {
      ranks(1, t - 1);
      if (t === 1) m |= 1 << MINE;                                  // 工兵贏了,對方是地雷
    }
    return m;
  }

  function hasMoves(state, side) {
    for (var p = 0; p < N; p++) {
      if (state.board[p] && state.board[p].side === side && legalMoves(state.board, p).length) return true;
    }
    return false;
  }

  function revealFlag(board, side) {
    for (var p = 0; p < N; p++) {
      if (board[p] && board[p].side === side && board[p].type === FLAG) board[p].revealed = true;
    }
  }

  /** 執行一步棋(不檢查合法性,呼叫前先用 legalMoves 確認)。回傳事件。 */
  function move(state, from, to) {
    var board = state.board, a = board[from], d = board[to];
    var ev = { from: from, to: to, result: 'move', attacker: a, defender: d, commanderDied: [], path: path(board, from, to) };
    a.moved = true;
    state.lastMove[a.side] = { from: from, to: to };
    if (!d) {
      board[to] = a; board[from] = null;
      state.quiet++;
    } else {
      ev.result = battle(a.type, d.type);
      state.quiet = 0;
      if (d.type === MINE && ev.result !== 'lose') state.minesGone[d.side]++;
      board[from] = null;
      // 記下陣亡的棋(從對手看得到的資訊),電腦用來推算對方還剩哪些棋
      if (!state.dead) state.dead = [[], []];
      if (ev.result === 'win') state.dead[d.side].push(deadMask(a.type, false, false));
      else if (ev.result === 'lose') state.dead[a.side].push(deadMask(d.type, true, false));
      else if (ev.result === 'tie') { state.dead[a.side].push(deadMask(d.type, true, true)); state.dead[d.side].push(deadMask(a.type, false, true)); }
      if (ev.result === 'win' || ev.result === 'flag') {
        board[to] = a;
        a.survived = true;
        if (d.type === MINE) a.known = 1;                       // 挖掉地雷的一定是工兵
        else if (d.type <= 9) a.lo = Math.max(a.lo, d.type);
        if (d.type === 9) ev.commanderDied.push(d.side);
      } else if (ev.result === 'lose') {
        d.survived = true;
        if (a.type === 1) d.notMine = true;                     // 工兵都輸,所以不是地雷
        if (a.type <= 9) d.lo = Math.max(d.lo, a.type);
        if (a.type === 9) ev.commanderDied.push(a.side);
      } else {
        board[to] = null;
        if (a.type === 9) ev.commanderDied.push(a.side);
        if (d.type === 9) ev.commanderDied.push(d.side);
      }
      // 司令陣亡,軍旗要亮出來
      ev.commanderDied.forEach(function (s) { revealFlag(board, s); });
    }
    state.plies++;
    state.turn = 1 - a.side;
    if (ev.result === 'flag') state.over = { winner: a.side, reason: 'flag' };
    else if (!hasMoves(state, state.turn)) state.over = { winner: a.side, reason: 'stuck' };
    else if (state.quiet >= 120) state.over = { winner: -1, reason: 'draw' };
    return ev;
  }

  /* ---------- 電腦對手 ---------- */
  // 電腦只使用自己看得到的資訊:對方棋子的位置、有沒有動過、以及交手結果推得的大小範圍。
  //
  // 性格(和四人軍棋同一組):同一套判斷,換不同的設定。
  //   memory 記不記得交手的結果          count  會不會記牌(用排除法推算哪些是地雷)
  //   plan   工兵會不會主動去挖地雷      deep   會不會多想一步(吃完之後自己安不安全)
  //   bluff  會不會隱藏大棋、用小棋試探
  //   aggr   攻擊性(越大越愛往前、越愛打)  fear  多怕危險   loss  多在乎自己的損失
  //   noise  走棋有多隨興                guard 多重視保護軍旗   home  多想待在家裡
  var PERSONAS = {
    kid:     { name: '小朋友', desc: '記不住交手結果,走棋很隨興,常忘了顧軍旗',   memory: false, count: false, plan: false, deep: false, bluff: false, aggr: 1.0, fear: 0.4,  loss: 0.7, noise: 9,   guard: 0.004, home: 0 },
    warrior: { name: '戰士',   desc: '一路往前衝,看到棋就打,不太在乎損失',       memory: true,  count: false, plan: false, deep: false, bluff: false, aggr: 2.5, fear: 0.3,  loss: 0.5, noise: 1.2, guard: 1,     home: 0 },
    keeper:  { name: '守門員', desc: '守在家裡保護軍旗,很少主動進攻',             memory: true,  count: true,  plan: false, deep: false, bluff: false, aggr: 0.4, fear: 1.5,  loss: 1.2, noise: 1.0, guard: 1.5,   home: 0.25 },
    math:    { name: '數學家', desc: '會記牌、算機率,工兵會去挖算出來的地雷',     memory: true,  count: true,  plan: true,  deep: false, bluff: false, aggr: 1.0, fear: 1.0,  loss: 1.0, noise: 0.6, guard: 1,     home: 0 },
    fox:     { name: '老狐狸', desc: '會記牌,把大棋藏起來,先用小棋試探你',       memory: true,  count: true,  plan: true,  deep: false, bluff: true,  aggr: 1.1, fear: 0.9,  loss: 1.0, noise: 0.8, guard: 1,     home: 0 },
    master:  { name: '大師',   desc: '最強:記牌、算機率、多想一步,不打沒把握的仗', memory: true,  count: true,  plan: true,  deep: true,  bluff: false, aggr: 0.4, fear: 1.5,  loss: 1.2, noise: 0.2, guard: 1.5,   home: 0.25 }
  };
  var PERSONA_IDS = ['kid', 'warrior', 'keeper', 'math', 'fox', 'master'];

  /** 記牌:對方還有幾顆「可能是地雷」的棋(在後兩排、從沒動過、也沒被證明不是地雷) */
  function countCandidates(state, per) {
    var cand = [0, 0], flagShown = [false, false], p, e;
    for (p = 0; p < N; p++) {
      e = state.board[p];
      if (!e) continue;
      if (e.revealed) { flagShown[e.side] = true; continue; }
      if (homeRow(p, e.side) <= 1 && !e.moved && !(per.memory && (e.notMine || e.survived || e.known))) cand[e.side]++;
    }
    return { cand: cand, flagShown: flagShown };
  }

  function belief(state, pos, per, ctx) {
    var board = state.board, e = board[pos];
    if (e.revealed) return [[FLAG, 1]];
    if (per.memory && e.known) return [[e.known, 1]];
    var lo = per.memory ? e.lo : 0, survived = per.memory && e.survived, notMine = per.memory && e.notMine;
    var w = [], sum = 0, t;
    for (t = 1; t <= 9; t++) if (t > lo && t < e.hi) { w.push([t, COUNT[t]]); sum += COUNT[t]; }
    if (!survived) { w.push([BOMB, 2]); sum += 2; }
    if (!e.moved && !notMine && homeRow(pos, e.side) <= 1) {
      var mw = 4.5;
      if (per.count) {
        // 剩下的地雷數 ÷ 可能是地雷的棋數(其中一顆是軍旗)
        var n = ctx.cand[e.side] - (ctx.flagShown[e.side] ? 0 : 1);
        var pm = Math.min(0.95, (3 - state.minesGone[e.side]) / Math.max(1, n));
        mw = pm <= 0 ? 0 : pm / (1 - pm) * sum;
      }
      if (mw > 0) { w.push([MINE, mw]); sum += mw; }
    }
    var pf = 0;
    if (!e.moved && !survived && hq[pos]) {
      var flagElsewhere = false, otherUnmoved = false;
      for (var p = 0; p < N; p++) {
        var q = board[p];
        if (!q || q.side !== e.side || p === pos) continue;
        if (q.revealed) flagElsewhere = true;
        if (hq[p] && !q.moved && !(per.memory && q.survived)) otherUnmoved = true;
      }
      pf = flagElsewhere ? 0 : otherUnmoved ? 0.5 : 1;
    }
    if (!w.length) return pf ? [[FLAG, 1]] : [[5, 1]];
    var out = w.map(function (x) { return [x[0], x[1] / sum * (1 - pf)]; });
    if (pf) out.push([FLAG, pf]);
    return out;
  }

  function chooseMove(state, side, rng, persona) {
    rng = rng || Math.random;
    var per = PERSONAS[persona] || PERSONAS.math;
    if (!state.minesGone) state.minesGone = [0, 0];
    var ctx = countCandidates(state, per);
    var board = state.board, p, i;
    var beliefs = {}, reach = {};
    for (p = 0; p < N; p++) {
      var e = board[p];
      if (!e || e.side === side) continue;
      beliefs[p] = belief(state, p, per, ctx);
      // 不知道對方是什麼棋,就當成一般棋子來估它打得到哪裡
      var mobile = beliefs[p].some(function (x) { return x[0] <= BOMB; });
      reach[p] = mobile ? legalMoves(board, p, 5) : [];
    }
    function prob(pos, type) {
      var b = beliefs[pos];
      for (var k = 0; k < b.length; k++) if (b[k][0] === type) return b[k][1];
      return 0;
    }
    function pBeats(hpos, type) {
      var b = beliefs[hpos], s = 0;
      for (var k = 0; k < b.length; k++) {
        if (b[k][0] > BOMB) continue;
        var r = battle(b[k][0], type);
        if (r === 'win' || r === 'flag') s += b[k][1];
        else if (r === 'tie') s += b[k][1] * 0.5;
      }
      return s;
    }
    function danger(pos, me, skip) {
      if (camp[pos]) return 0;
      var worst = 0;
      for (var h in reach) {
        if (+h === skip) continue;
        // 吃掉 skip 那顆棋之後站在它的位置:原本被它擋住的敵人只算貼身的
        if (reach[h].indexOf(pos) < 0 && !(skip === pos && roadAdj[+h].indexOf(pos) >= 0)) continue;
        var risk = pBeats(+h, me.type) * VALUE[me.type] * (board[h].moved ? 0.7 : 0.3);
        if (risk > worst) worst = risk;
      }
      return worst;
    }
    function pWin(me, pos) {
      var b = beliefs[pos], sum = 0;
      for (var k = 0; k < b.length; k++) if (battle(me.type, b[k][0]) === 'win') sum += b[k][1];
      return sum;
    }
    function attackEV(me, pos) {
      var b = beliefs[pos], ev = 0;
      for (var k = 0; k < b.length; k++) {
        var r = battle(me.type, b[k][0]), v;
        if (r === 'flag') v = 10000;
        else if (r === 'win') v = VALUE[b[k][0]];
        else if (r === 'lose') v = -VALUE[me.type] * per.loss;
        else v = VALUE[b[k][0]] - VALUE[me.type] * per.loss;
        ev += b[k][1] * v;
      }
      return ev;
    }

    // 保護軍旗:敵人貼到軍旗旁邊,或下一步就能貼上來,都要處理
    var flagPos = -1, near1 = {}, near2 = {}, gaps = {};
    for (p = 0; p < N; p++) if (board[p] && board[p].side === side && board[p].type === FLAG) flagPos = p;
    if (flagPos >= 0) roadAdj[flagPos].forEach(function (n) {
      var q = board[n];
      if (q && q.side !== side) near1[n] = 1;                       // 已經貼在軍旗旁邊
      else if (!q) {
        for (var h in reach) if (reach[h].indexOf(n) >= 0) { near2[h] = 1; gaps[n] = 1; }   // 下一步能貼上來
      }
    });
    function pRemove(me, pos) {
      var b = beliefs[pos], sum = 0;
      for (var k = 0; k < b.length; k++) {
        var r = battle(me.type, b[k][0]);
        if (r === 'win' || r === 'tie') sum += b[k][1];
      }
      return sum;
    }
    function guard(me, to) {
      if (near1[to]) return 3000 * pRemove(me, to);     // 吃掉貼著軍旗的棋,比什麼都重要
      if (near2[to]) return 60 * pRemove(me, to);       // 先解決快要貼上來的
      if (gaps[to]) return 40;                          // 或把軍旗旁邊的空位堵起來
      return 0;
    }

    var best = null, bestScore = -Infinity;
    var last = state.lastMove[side];
    // 太久沒交手就越來越敢往前,免得兩邊都躲著變和局
    var bold = Math.min(1, state.quiet / 60 * Math.max(0.5, per.aggr));
    for (p = 0; p < N; p++) {
      var me = board[p];
      if (!me || me.side !== side) continue;
      var dests = legalMoves(board, p);
      if (!dests.length) continue;
      var here = danger(p, me) * per.fear;
      var small = me.type <= 3;
      for (i = 0; i < dests.length; i++) {
        var to = dests[i], s;
        if (board[to]) {
          var ev = attackEV(me, to);
          s = ev + (0.5 + state.quiet / 15) * per.aggr + here * 0.5;
          if (per.plan && me.type === 1) s += prob(to, MINE) * 120;              // 工兵去挖算出來的地雷
          if (per.deep) s -= danger(to, me, to) * pWin(me, to) * 0.6;            // 吃完之後會不會馬上被吃回去
          if (per.bluff && me.type >= 8 && !me.survived && ev < 25) s -= 8;      // 大棋先藏著,不為小利露面
          if (per.bluff && small && board[to].moved) s += 3;          // 用小棋去試探動過的棋
        } else {
          var fwd = (rowOf(to) - rowOf(p)) * (side === 1 ? 1 : -1);
          var w = me.type === 1 ? 0.15 : me.type === BOMB ? 0.1 : me.type >= 8 ? 0.25 : 0.5;
          if (per.bluff && small) w = 0.7;
          var fear = per.fear * (per.bluff && small ? 0.4 : 1);
          s = fwd * w * per.aggr * (1 + bold * 5) + (camp[to] ? 2 * (1 - bold) : 0)
            - danger(to, me) * fear * (1 - bold * 0.7) + here * (1 - bold * 0.5);
          if (per.home) s -= per.home * fwd * 4 * (1 - bold);                     // 守家的不愛往前
          if (per.plan && me.type === 1) {
            // 工兵往最像地雷的棋靠近
            for (var h in beliefs) if (prob(+h, MINE) >= 0.5 && roadAdj[to].indexOf(+h) >= 0) s += 6;
          }
        }
        if (last && last.from === to && last.to === p) s -= 4;   // 不要來回踱步
        s += guard(me, to) * per.guard;
        s += rng() * per.noise * 2;
        if (s > bestScore) { bestScore = s; best = { from: p, to: to }; }
      }
    }
    return best;
  }

  var api = {
    ROWS: ROWS, COLS: COLS, NAMES: NAMES, COUNT: COUNT, BOMB: BOMB, MINE: MINE, FLAG: FLAG,
    isCamp: function (p) { return !!camp[p]; },
    isHQ: function (p) { return !!hq[p]; },
    isStation: function (p) { return !!station[p]; },
    roadAdj: roadAdj, railNext: railNext,
    canPlace: canPlace, randomLayout: randomLayout, validLayout: validLayout,
    newGame: newGame, legalMoves: legalMoves, battle: battle, move: move, chooseMove: chooseMove,
    PERSONAS: PERSONAS, PERSONA_IDS: PERSONA_IDS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Junqi = api;
})(typeof self !== 'undefined' ? self : this);
