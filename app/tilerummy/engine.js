/*
 * 數字牌 Rummy 引擎: 牌組判定, 回合檢查, 提示, 電腦出牌.
 * 純 JS, 無相依, 瀏覽器與 Node 皆可載入.
 *
 * 牌: 0..111 的整數. 0..103 是數字牌, 104 和 105 是萬用牌.
 *   變臉版多 6 張特殊百搭: 106, 107 雙倍牌, 108, 109 變色牌, 110, 111 鏡子牌. 標準版不會出現這些牌.
 *   數字 = id % 13 + 1 (1..13), 顏色 = floor(id / 13) % 4 (0..3), 每張數字牌有兩份.
 * 牌組 (set): 一個 id 陣列. 順序不重要, 怎麼排由 analyze 決定.
 * 桌面 (table): 牌組的陣列.
 */
(function (root) {
  'use strict';

  var TILE_COUNT = 106;
  var TWIST_TILE_COUNT = 112;   // 變臉版: 多 6 張特殊百搭
  var HAND_SIZE = 14;
  var OPEN_POINTS = 30;      // 第一次出牌 (破冰) 需要的分數
  var JOKER_PENALTY = 30;    // 萬用牌留在手上算幾分
  var SEARCH_BUDGET = 20000; // 電腦找牌組時最多試幾個節點, 避免手牌很多時卡住

  function isJoker(id) { return id >= 104; }          // 萬用牌和特殊百搭都算
  function isSpecial(id) { return id >= 106; }        // 只有變臉版的特殊百搭
  // 0 數字牌, 1 萬用牌, 2 雙倍牌, 3 變色牌, 4 鏡子牌
  function kind(id) { return id < 104 ? 0 : ((id - 104) >> 1) + 1; }
  function num(id) { return id % 13 + 1; }
  function color(id) { return Math.floor(id / 13) % 4; }
  function copy(set) { return set.slice(); }
  function byId(a, b) { return a - b; }

  function shuffledDeck(rng, twist) {
    var deck = [], i, count = twist ? TWIST_TILE_COUNT : TILE_COUNT;
    for (i = 0; i < count; i++) deck.push(i);
    for (i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = deck[i]; deck[i] = deck[j]; deck[j] = t;
    }
    return deck;
  }

  /* ---------- 牌組判定 ---------- */

  /*
   * 牌組的規則 (特殊百搭只有變臉版才有):
   *   一組至少 3 張實際的牌.
   *   萬用牌: 當任何一張牌.
   *   雙倍牌: 一張當兩張. 順子裡是連續兩個數字, 同數組裡是兩種顏色.
   *   變色牌: 只能在順子裡, 佔一個數字, 它後面的牌換成另一種顏色.
   *   鏡子牌: 放在正中間, 兩邊各至少 2 張而且互相對稱 (2 3 鏡 3 2, 或 紅5 藍5 鏡 藍5 紅5). 本身 0 分.
   *           一組只能有一張鏡子牌, 而且不能和變色牌同組.
   */

  // 同數組: 同數字, 顏色都不同, 合計 3 或 4 張 (雙倍牌算 2 張)
  function asGroup(real, J, D) {
    var size = real.length + J.length + 2 * D.length;
    if (size < 3 || size > 4) return null;
    var n = real.length ? num(real[0]) : 13, seen = 0;
    for (var i = 0; i < real.length; i++) {
      var bit = 1 << color(real[i]);
      if (num(real[i]) !== n || (seen & bit)) return null;
      seen |= bit;
    }
    var order = real.slice().sort(function (a, b) { return color(a) - color(b); }).concat(J, D);
    return { type: 'group', order: order, points: n * size };
  }

  // 順子: 數字連續, 3 張以上. 百搭先補中間的洞, 多的往大的那頭接, 接不下去才接到小的那頭.
  // 相鄰兩張數字牌顏色不同: 中間一定要有變色牌. 顏色相同: 中間不能只有一張變色牌
  function asRun(real, J, C, D) {
    var P = real.length + J.length + C.length + 2 * D.length, i;
    if (P > 13) return null;
    if (!real.length) return { type: 'run', order: C.concat(J, D), points: P * (27 - P) / 2 };
    var sorted = real.slice().sort(function (a, b) { return num(a) - num(b); });
    var gaps = [];
    for (i = 1; i < sorted.length; i++) {
      var g = num(sorted[i]) - num(sorted[i - 1]) - 1;
      if (g < 0) return null;
      gaps.push({ g: g, same: color(sorted[i]) === color(sorted[i - 1]) });
    }
    var lo = num(sorted[0]), hi = num(sorted[sorted.length - 1]);
    var best = null, fills = [];

    // 剩下的百搭接在兩頭: 盡量往大的那頭
    function ends(j, c, d) {
      for (var du = 0; du <= d; du++) for (var cu = 0; cu <= c; cu++) for (var ju = 0; ju <= j; ju++) {
        var up = ju + cu + 2 * du, down = j + c + 2 * d - up;
        if (up > 13 - hi || down > lo - 1) continue;
        if (!best || down < best.down) best = { down: down, fills: fills.slice(), up: [ju, cu, du], rest: [j - ju, c - cu, d - du] };
      }
    }
    function fill(k, j, c, d) {
      if (k === gaps.length) { ends(j, c, d); return; }
      var gap = gaps[k];
      for (var dd = 0; dd <= d && 2 * dd <= gap.g; dd++) {
        for (var cc = 0; cc <= c && cc + 2 * dd <= gap.g; cc++) {
          var jj = gap.g - 2 * dd - cc;
          if (jj > j || (gap.same ? cc === 1 : cc === 0)) continue;
          fills.push([jj, cc, dd]);
          fill(k + 1, j - jj, c - cc, d - dd);
          fills.pop();
        }
      }
    }
    fill(0, J.length, C.length, D.length);
    if (!best) return null;

    var pj = J.slice(), pc = C.slice(), pd = D.slice(), order = [];
    function take(f) {   // f = [萬用牌幾張, 變色牌幾張, 雙倍牌幾張]
      var x;
      for (x = 0; x < f[1]; x++) order.push(pc.pop());
      for (x = 0; x < f[0]; x++) order.push(pj.pop());
      for (x = 0; x < f[2]; x++) order.push(pd.pop());
    }
    take(best.rest);
    for (i = 0; i < sorted.length; i++) {
      order.push(sorted[i]);
      if (i < gaps.length) take(best.fills[i]);
    }
    take(best.up);
    var start = lo - best.down;
    return { type: 'run', order: order, points: P * (2 * start + P - 1) / 2 };
  }

  // 一邊的空位最多放得下幾張雙倍牌 (連續兩個空位放一張). side: 每個位置的牌, -1 是空位
  function doubleRoom(side) {
    var room = 0, run = 0;
    for (var i = 0; i <= side.length; i++) {
      if (i < side.length && side[i] < 0) run++;
      else { room += run >> 1; run = 0; }
    }
    return room;
  }
  // 把一邊的空位補上百搭: 雙倍牌先用, 剩下的用萬用牌
  function fillSide(side, pj, pd) {
    var out = [];
    for (var i = 0; i < side.length; i++) {
      if (side[i] >= 0) out.push(side[i]);
      else if (pd.length && i + 1 < side.length && side[i + 1] < 0) { out.push(pd.pop()); i++; }
      else out.push(pj.pop());
    }
    return out;
  }

  // 鏡子順子: 兩邊是同一段同色連號, 各至少 2 張
  function asMirrorRun(real, J, D, m) {
    var U = real.length + J.length + 2 * D.length, k = U >> 1, i, n;
    if (U % 2 || k < 2 || k > 13) return null;
    var at = [], lo = 14, hi = 0;
    for (n = 0; n <= 13; n++) at.push([]);
    for (i = 0; i < real.length; i++) {
      n = num(real[i]);
      if (color(real[i]) !== color(real[0]) || at[n].length === 2) return null;
      at[n].push(real[i]);
      if (n < lo) lo = n;
      if (n > hi) hi = n;
    }
    var singles = [];
    for (n = 1; n <= 13; n++) if (at[n].length === 1) singles.push(n);
    var top = real.length ? Math.min(14 - k, lo) : 14 - k, bottom = real.length ? Math.max(1, hi - k + 1) : 14 - k;
    var masks = D.length ? 1 << singles.length : 1;
    for (var a = top; a >= bottom; a--) {
      for (var mask = 0; mask < masks; mask++) {
        var left = [], right = [];
        for (n = a; n < a + k; n++) {
          var onLeft = at[n].length === 2 || (at[n].length === 1 && !(mask & (1 << singles.indexOf(n))));
          var onRight = at[n].length === 2 || (at[n].length === 1 && !onLeft);
          left.push(onLeft ? at[n][0] : -1);
          right.push(onRight ? at[n][at[n].length - 1] : -1);
        }
        if (doubleRoom(left) + doubleRoom(right) < D.length) continue;
        var pj = J.slice(), pd = D.slice();
        var order = fillSide(left, pj, pd).concat(m, fillSide(right, pj, pd).reverse());
        return { type: 'mirror', order: order, points: k * (2 * a + k - 1) };
      }
    }
    return null;
  }

  // 鏡子同數組: 兩邊是同一個數字的同一批顏色, 各 2 到 4 張
  function asMirrorGroup(real, J, D, m) {
    var U = real.length + J.length + 2 * D.length, k = U >> 1, i;
    if (U % 2 || k < 2 || k > 4) return null;
    var n = real.length ? num(real[0]) : 13, by = [[], [], [], []], both = [], singles = [];
    for (i = 0; i < real.length; i++) {
      if (num(real[i]) !== n || by[color(real[i])].length === 2) return null;
      by[color(real[i])].push(real[i]);
    }
    for (i = 0; i < 4; i++) {
      if (by[i].length === 2) both.push(by[i]);
      else if (by[i].length === 1) singles.push(by[i][0]);
    }
    if (both.length + singles.length > k) return null;
    for (var x = 0; x <= singles.length; x++) {
      var L = both.length + x, R = both.length + singles.length - x;
      for (var dl = 0; dl <= D.length; dl++) {
        var jl = k - L - 2 * dl, dr = D.length - dl, jr = k - R - 2 * dr;
        if (jl < 0 || jr < 0) continue;
        var left = both.map(function (p) { return p[0]; }).concat(singles.slice(0, x), J.slice(0, jl), D.slice(0, dl));
        var right = both.map(function (p) { return p[1]; }).concat(singles.slice(x), J.slice(jl), D.slice(dl));
        return { type: 'mirror', order: left.concat(m, right.reverse()), points: 2 * k * n };
      }
    }
    return null;
  }

  /** 這些牌能不能成為一組. 可以: { type, order (顯示順序), points }; 不行: null */
  function analyze(set) {
    if (set.length < 3) return null;
    var real = [], J = [], D = [], C = [], M = [];
    for (var i = 0; i < set.length; i++) [real, J, D, C, M][kind(set[i])].push(set[i]);
    var g, r;
    if (M.length) {
      if (M.length > 1 || C.length) return null;
      g = asMirrorGroup(real, J, D, M[0]); r = asMirrorRun(real, J, D, M[0]);
    } else {
      g = C.length ? null : asGroup(real, J, D); r = asRun(real, J, C, D);
    }
    if (g && r) return g.points > r.points ? g : r;
    return g || r;
  }

  function colorOrder(a, b) {
    if (isJoker(a) || isJoker(b)) return isJoker(a) - isJoker(b) || a - b;
    return color(a) - color(b) || num(a) - num(b) || a - b;
  }
  function numberOrder(a, b) {
    if (isJoker(a) || isJoker(b)) return isJoker(a) - isJoker(b) || a - b;
    return num(a) - num(b) || color(a) - color(b) || a - b;
  }
  function sortByColor(ids) { return ids.slice().sort(colorOrder); }
  function sortByNumber(ids) { return ids.slice().sort(numberOrder); }

  /** 顯示順序: 成立的牌組照 analyze 的排法, 還不成立的先照顏色和數字排 */
  function arrange(set) {
    var a = analyze(set);
    return a ? a.order : sortByColor(set);
  }

  /** 手上剩的牌算幾分 */
  function handPoints(ids) {
    return ids.reduce(function (sum, id) { return sum + (isJoker(id) ? JOKER_PENALTY : num(id)); }, 0);
  }

  function setKey(set) { return set.slice().sort(byId).join(','); }

  /* ---------- 回合檢查 ---------- */

  /**
   * 檢查一個回合的出牌合不合規則.
   *   before: 回合開始時的桌面, after: 回合結束時的桌面,
   *   hand: 回合開始時的手牌, melded: 這個玩家之前破冰了沒.
   * 回傳 { ok: true, placed, points } 或 { ok: false, reason, ... }. reason:
   *   foreign  桌上出現不屬於桌面也不屬於手牌的牌, 或同一張牌出現兩次
   *   missing  桌上原有的牌被拿走了
   *   invalid  有牌組不成立 (count = 幾組)
   *   nothing  沒有從手上出任何牌
   *   touched  還沒破冰就動了桌上原有的牌組
   *   points   破冰分數不夠 (points = 目前幾分)
   */
  function validateTurn(t) {
    var owner = {}, seen = {}, placed = [], kept = 0, total = 0, bad = 0;
    t.before.forEach(function (set) {
      set.forEach(function (id) { owner[id] = 'table'; total++; });
    });
    t.hand.forEach(function (id) { owner[id] = 'hand'; });

    for (var s = 0; s < t.after.length; s++) {
      var set = t.after[s];
      for (var i = 0; i < set.length; i++) {
        var id = set[i];
        if (seen[id] || !owner[id]) return { ok: false, reason: 'foreign' };
        seen[id] = true;
        if (owner[id] === 'hand') placed.push(id); else kept++;
      }
      if (!analyze(set)) bad++;
    }
    if (kept !== total) return { ok: false, reason: 'missing' };
    if (bad) return { ok: false, reason: 'invalid', count: bad };
    if (!placed.length) return { ok: false, reason: 'nothing' };
    if (t.melded) return { ok: true, placed: placed, points: 0 };

    // 破冰: 桌上原有的牌組要原封不動, 新開的牌組合計至少 30 分
    var keys = {}, points = 0, touched = false;
    t.before.forEach(function (b) { keys[setKey(b)] = (keys[setKey(b)] || 0) + 1; });
    t.after.forEach(function (a) {
      var fromTable = a.some(function (x) { return owner[x] === 'table'; });
      if (!fromTable) { points += analyze(a).points; return; }
      var k = setKey(a);
      if (keys[k]) keys[k]--; else touched = true;
    });
    if (touched) return { ok: false, reason: 'touched' };
    if (points < OPEN_POINTS) return { ok: false, reason: 'points', points: points };
    return { ok: true, placed: placed, points: points };
  }

  /* ---------- 提示: 完整的搜尋 ---------- */

  /*
   * 一種顏色同時最多有兩個順子在往上接, 因為每張牌只有兩份.
   * 順子接到目前這個數字有幾張: 0 沒有順子, 1, 2, 3 代表三張以上 (已經成立).
   * RUN_STATES: 兩個順子的長度, 由大到小的所有組合.
   * RUN_NEXT[s][k]: 下一個數字有 k 張牌接上去之後變成哪個狀態; -1 代表不行, 有未滿三張的順子斷掉了.
   * RUN_DONE[s]: 可以停在這裡, 沒有未滿三張的順子.
   */
  var RUN_STATES = [], RUN_NEXT = [], RUN_DONE = [];
  (function () {
    var a, b, index = {};
    for (a = 0; a <= 3; a++) for (b = 0; b <= a; b++) { index[a + ',' + b] = RUN_STATES.length; RUN_STATES.push([a, b]); }
    // 牌先給還沒滿三張的順子 (不接就斷了), 再給已經成立的順子 (接長一定不吃虧), 最後才開新的
    function urgency(len) { return len === 1 || len === 2 ? 0 : len === 3 ? 1 : 2; }
    RUN_STATES.forEach(function (lens) {
      var order = lens.slice().sort(function (x, y) { return urgency(x) - urgency(y); });
      var open = lens.filter(function (len) { return len === 1 || len === 2; }).length;
      var row = [];
      for (var k = 0; k <= 2; k++) {
        if (k < open) { row.push(-1); continue; }
        var after = order.map(function (len, i) { return i < k ? Math.min(len + 1, 3) : 0; });
        row.push(index[Math.max(after[0], after[1]) + ',' + Math.min(after[0], after[1])]);
      }
      RUN_NEXT.push(row);
      RUN_DONE.push(open === 0);
    });
  })();
  var COLOR_PLACE = [1, 10, 100, 1000];   // 四種顏色的順子狀態合成一個數字時, 各佔哪一位

  // 同一個數字, 各顏色交出來的牌 (合計 sum 張, 最多的那個顏色 most 張) 加上 jokers 張萬用牌, 分得成同數組嗎.
  // 分成 m 組: 同色的牌要在不同組, 所以 m >= most; 每組 3 或 4 張, 所以 3m <= 總張數 <= 4m
  function groupsOk(sum, most, jokers) {
    var total = sum + jokers;
    if (!total) return true;
    if (!sum) return false;
    for (var m = Math.max(most, 1); 3 * m <= total; m++) if (total <= 4 * m) return true;
    return false;
  }

  /*
   * 搜尋的狀態合成一個數字 (pack): 四種顏色的順子狀態, 萬用牌用了幾張 (0..2), free 用過了沒 (0..1),
   * 以及目前這個數字交給同數組的牌: 最多的那個顏色幾張 (0..2), 合計幾張 (0..8).
   * 一層 (layer) 記下走得到的狀態和各自的最高分. 狀態可能有好幾萬個, 所以用整塊的陣列存分數, -1 代表還沒走到.
   * 搜尋只需要 "這一層" 和 "下一層" 兩塊, 第一次用到才配置, 之後重複使用; 每次用完都清回 -1.
   */
  var STATE_COUNT = 10000 * 3 * 2 * 3 * 9;
  function pack(runs, usedJ, usedFree, most, sum) { return (((runs * 3 + usedJ) * 2 + usedFree) * 3 + most) * 9 + sum; }
  function newLayer() { return { score: new Int16Array(STATE_COUNT).fill(-1), keys: [] }; }
  function put(layer, key, score) {
    var old = layer.score[key];
    if (old < 0) layer.keys.push(key);
    if (score > old) layer.score[key] = score;
  }
  function clear(layer) {
    for (var i = 0; i < layer.keys.length; i++) layer.score[layer.keys[i]] = -1;
    layer.keys.length = 0;
  }
  var layers = [];
  function layerA() { return layers[0] || (layers[0] = newLayer()); }
  function layerB() { return layers[1] || (layers[1] = newLayer()); }

  /**
   * 把牌排成牌組, 合計最多幾分 (算法和 analyze 的 points 一樣).
   *   fixed: 全部都要用上的牌, free: 可用可不用的牌, needFree: free 至少要用一張.
   * 回傳最高分; 怎麼排都排不出來回傳 -1.
   *
   * 這是完整的搜尋, 桌上的牌怎麼拆怎麼併都算進去, 沒有次數上限, 所以答案是確定的.
   * 作法: 數字從 1 到 13, 每個數字依序處理四種顏色. 每張牌要嘛接在順子上, 要嘛進同數組, 要嘛不用.
   * 只需要記住 "每種顏色的順子接到幾張", "萬用牌用了幾張", "free 用過了沒",
   * 記住的內容一樣的排法只留分數最高的那個. 最糟的情況 (106 張牌全部在場) 大約走過幾百萬步.
   */
  function bestPoints(fixed, free, needFree, budget) {
    if (fixed.some(isSpecial) || free.some(isSpecial)) return bestPointsTwist(fixed, free, needFree, budget);
    var must = [], may = [], mustJ = 0, mayJ = 0, i;
    for (i = 0; i < 52; i++) { must.push(0); may.push(0); }
    fixed.forEach(function (id) { if (isJoker(id)) mustJ++; else must[color(id) * 13 + num(id) - 1]++; });
    free.forEach(function (id) { if (isJoker(id)) mayJ++; else may[color(id) * 13 + num(id) - 1]++; });
    var jokers = mustJ + mayJ;

    var from = layerA(), to = layerB(), swap, n, c, i2, key, score;
    put(from, 0, 0);
    for (n = 1; n <= 13; n++) {
      for (c = 0; c < 4; c++) {
        var lo = must[c * 13 + n - 1], hi = lo + may[c * 13 + n - 1], place = COLOR_PLACE[c];
        for (i2 = 0; i2 < from.keys.length; i2++) {
          key = from.keys[i2]; score = from.score[key];
          var sum = key % 9, most = Math.floor(key / 9) % 3, usedFree = Math.floor(key / 27) % 2;
          var usedJ = Math.floor(key / 54) % 3, runs = Math.floor(key / 162);
          var state = Math.floor(runs / place) % 10;
          // used: 這個顏色這個數字用幾張; toRun: 其中幾張接順子, 其他進同數組; j: 再補幾張萬用牌到順子
          for (var used = lo; used <= hi; used++) {
            for (var toRun = 0; toRun <= used; toRun++) {
              for (var j = 0; toRun + j <= 2 && usedJ + j <= jokers; j++) {
                var after = RUN_NEXT[state][toRun + j];
                if (after < 0) continue;
                var toGroup = used - toRun;
                put(to, pack(runs + (after - state) * place, usedJ + j, usedFree || used > lo ? 1 : 0,
                  Math.max(most, toGroup), sum + toGroup), score + n * (used + j));
              }
            }
          }
        }
        clear(from); swap = from; from = to; to = swap;
      }
      // 這個數字的同數組在這裡結算, 萬用牌也可以補進來
      for (i2 = 0; i2 < from.keys.length; i2++) {
        key = from.keys[i2]; score = from.score[key];
        var rest = Math.floor(key / 27), jUsed = Math.floor(key / 54) % 3;
        for (var jg = 0; jUsed + jg <= jokers; jg++) {
          if (groupsOk(key % 9, Math.floor(key / 9) % 3, jg)) put(to, (rest + jg * 2) * 27, score + n * jg);
        }
      }
      clear(from); swap = from; from = to; to = swap;
    }

    var best = -1;
    for (i2 = 0; i2 < from.keys.length; i2++) {
      key = from.keys[i2];
      var freeUsed = Math.floor(key / 27) % 2, jTotal = Math.floor(key / 54) % 3, runsEnd = Math.floor(key / 162);
      var done = jTotal >= mustJ && (!needFree || freeUsed || jTotal > mustJ);
      for (c = 0; c < 4 && done; c++) done = RUN_DONE[Math.floor(runsEnd / COLOR_PLACE[c]) % 10];
      if (done && from.score[key] > best) best = from.score[key];
    }
    clear(from);
    return best;
  }

  /* ---------- 提示: 有特殊百搭時的完整搜尋 (變臉版) ---------- */

  /*
   * 和上面的 bestPoints 同一個想法 (數字從 1 到 13, 每個數字依序處理四種顏色), 但要記的東西比較多, 所以另外寫一份.
   * 沒有特殊百搭的牌局不會走到這裡.
   *
   * 一種顏色 (slot) 裡正在往上接的東西:
   *   順子, 最多 3 個. 種類 0..5: 已經有 1, 2, 3 張以上實際的牌; 加 3 代表 "下一個數字已經有牌了"
   *     (雙倍牌的後半, 或剛用變色牌換過來), 輪到這個顏色時不用再補牌.
   *   鏡子順子 (兩邊一起往上接), 最多 2 個. 種類 = (長度 - 1) * 3 + 有幾邊的下一個數字已經有牌了; 長度 1 或 2 (2 = 兩個數字以上).
   * 合成一個數字: 順子每個種類幾個 (4 進位, 6 位) + 4096 * 鏡子順子每個種類幾個 (3 進位, 6 位).
   */
  var RUN_AT = [1, 4, 16, 64, 256, 1024], PAIR_AT = [4096, 12288, 36864, 110592, 331776, 995328];
  function slotRuns(code) {
    var out = [], c = code % 4096;
    for (var i = 0; i < 6; i++, c >>= 2) for (var k = c & 3; k > 0; k--) out.push(i);
    return out;
  }
  function slotPairs(code) {
    var out = [], c = Math.floor(code / 4096);
    for (var i = 0; i < 6; i++, c = Math.floor(c / 3)) for (var k = c % 3; k > 0; k--) out.push(i);
    return out;
  }
  function slotRunCount(code) {
    var n = 0;
    for (var c = code % 4096; c; c >>= 2) n += c & 3;
    return n;
  }
  // 結束時可以留著的: 只有已經成立而且沒有欠牌的順子 (種類 2) 和鏡子順子 (種類 3)
  function slotDone(code) {
    var runs = code % 4096, pairs = Math.floor(code / 4096);
    return (runs & ~(3 << 4)) === 0 && pairs % 27 === 0 && pairs >= 0 && Math.floor(pairs / 81) === 0;
  }

  /*
   * 輪到某個顏色的某個數字時, 這個顏色的 slot 可以怎麼變. 回傳 [新的 slot, 要補幾個位置, 其中幾個用雙倍牌, 新開幾個鏡子順子, ...].
   * 補位置的不是雙倍牌就是一張牌 (數字牌或萬用牌). last: 現在是 13, 雙倍牌放不下.
   */
  var moveCache = {};
  function slotMoves(code, last) {
    var key = code * 2 + (last ? 1 : 0);
    if (moveCache[key]) return moveCache[key];
    var runs = slotRuns(code), pairs = slotPairs(code), seen = {}, out = [];

    function emit(outRuns, outPairs, F, d, m) {
      if (d > 2 || F - d > 4) return;
      var c = 0, i;
      for (i = 0; i < outRuns.length; i++) c += RUN_AT[outRuns[i]];
      for (i = 0; i < outPairs.length; i++) c += PAIR_AT[outPairs[i]];
      var k = c + ',' + F + ',' + d + ',' + m;
      if (seen[k]) return;
      seen[k] = true;
      out.push(c, F, d, m);
    }
    // 新開的鏡子順子: 兩邊各補一個位置
    function newPairs(outRuns, outPairs, F, d, m) {
      emit(outRuns, outPairs, F, d, m);
      if (outPairs.length >= 2) return;
      for (var dd = last ? 0 : 2; dd >= 0; dd--) newPairs(outRuns, outPairs.concat(dd), F + 2, d + dd, m + 1);
    }
    // 新開的順子. 有成立的順子在這裡停下來的話就不開新的: 接在那個順子後面一定不吃虧
    function newRuns(outRuns, outPairs, F, d, ended) {
      newPairs(outRuns, outPairs, F, d, 0);
      if (ended || outRuns.length >= 3) return;
      newRuns(outRuns.concat(0), outPairs, F + 1, d, ended);
      if (!last) newRuns(outRuns.concat(3), outPairs, F + 1, d + 1, ended);
    }
    function stepPairs(i, outRuns, outPairs, F, d, ended) {
      if (i === pairs.length) { newRuns(outRuns, outPairs, F, d, ended); return; }
      var len = Math.floor(pairs[i] / 3), owed = pairs[i] % 3, need = 2 - owed;
      if (len === 1 && owed === 0) stepPairs(i + 1, outRuns, outPairs, F, d, ended);      // 兩邊一起停
      for (var dd = 0; dd <= (last ? 0 : need); dd++) stepPairs(i + 1, outRuns, outPairs.concat(3 + dd), F + need, d + dd, ended);
    }
    function stepRuns(i, outRuns, F, d, ended) {
      if (i === runs.length) { stepPairs(0, outRuns, [], F, d, ended); return; }
      var t = runs[i];
      if (t >= 3) { stepRuns(i + 1, outRuns.concat(t - 3), F, d, ended); return; }   // 這個數字已經有牌了
      var next = Math.min(t + 1, 2);
      stepRuns(i + 1, outRuns.concat(next), F + 1, d, ended);
      if (!last) stepRuns(i + 1, outRuns.concat(next + 3), F + 1, d + 1, ended);
      if (t === 2) stepRuns(i + 1, outRuns, F, d, true);
    }
    stepRuns(0, [], 0, 0, false);
    return (moveCache[key] = out);
  }

  /*
   * 同一個數字交給同數組的牌分不分得成組. counts: 四種顏色各交出幾張 (0..2), 再加 j 張萬用牌, d 張雙倍牌, m 張鏡子牌.
   * 一般的同數組: 合計 3 或 4 張 (雙倍牌算 2 張), 實際的牌至少 3 張.
   * 鏡子同數組: 兩邊是同一批顏色, 各 2 到 4 張.
   */
  var groupCache = {};
  function groupsFit(counts, j, d, m) {
    var key = counts.join('') + j + d + m;
    if (key in groupCache) return groupCache[key];
    var first = -1, c, ok = false;
    for (c = 0; c < 4; c++) if (counts[c]) { first = c; break; }
    if (first < 0 && !j && !d && !m) return (groupCache[key] = true);

    function sub(mask, side) {   // 這一邊拿走 mask 裡的顏色各一張
      var next = side.slice();
      for (var x = 0; x < 4; x++) if (mask & (1 << x)) next[x]--;
      return next;
    }
    function bits(mask) { var n = 0; for (; mask; mask >>= 1) n += mask & 1; return n; }
    function has(mask, from) {
      for (var x = 0; x < 4; x++) if ((mask & (1 << x)) && !from[x]) return false;
      return true;
    }
    for (var L = 0; L < 16 && !ok; L++) {
      // 有數字牌的時候, 這一組一定要包含第一個有牌的顏色, 免得同一種分法重複算
      if (L && (first < 0 || !(L & (1 << first)))) continue;
      if (!has(L, counts)) continue;
      var afterL = sub(L, counts), r = bits(L), jj, dd;
      // 一般的同數組
      for (dd = 0; dd <= d && !ok; dd++) for (jj = 0; jj <= j && !ok; jj++) {
        var size = r + jj + 2 * dd;
        if (size >= 3 && size <= 4 && r + jj + dd >= 3) ok = groupsFit(afterL, j - jj, d - dd, m);
      }
      // 鏡子同數組: L 是左邊的數字牌, R 是右邊的
      if (!m) continue;
      for (var R = 0; R < 16 && !ok; R++) {
        if (!has(R, afterL)) continue;
        var afterR = sub(R, afterL), rr = bits(R), all = bits(L | R);
        for (var k = Math.max(2, all); k <= 4 && !ok; k++) {
          for (var dl = 0; dl <= d && !ok; dl++) for (var dr = 0; dl + dr <= d && !ok; dr++) {
            var jl = k - r - 2 * dl, jr = k - rr - 2 * dr;
            if (jl >= 0 && jr >= 0 && jl + jr <= j) ok = groupsFit(afterR, j - jl - jr, d - dl - dr, m - 1);
          }
        }
      }
    }
    return (groupCache[key] = ok);
  }
  var POW3 = [1, 3, 9, 27];
  function groupCounts(g) { return [g % 3, Math.floor(g / 3) % 3, Math.floor(g / 9) % 3, Math.floor(g / 27)]; }

  // 一層: 走得到的狀態和各自的最高分. 狀態: s (四種顏色的 slot), u (四種百搭各用了幾張), f (free 用過了沒), g (這個數字交給同數組的牌)
  function layerPut(layer, s0, s1, s2, s3, u, f, g, score) {
    var key = s0 + ',' + s1 + ',' + s2 + ',' + s3 + ',' + (u * 162 + f * 81 + g);
    var old = layer.get(key);
    if (!old) { layer.set(key, { s: [s0, s1, s2, s3], u: u, f: f, g: g, score: score }); stateCount++; }
    else if (score > old.score) old.score = score;
  }
  var U_J = 27, U_D = 9, U_C = 3, U_M = 1;   // u 裡各種百搭的位置
  var stateCount = 0;                        // 這次搜尋走過幾個狀態
  var TOO_MANY = -2;                         // bestPointsTwist: 狀態太多, 沒有搜尋完

  // budget: 最多走過幾個狀態, 超過就放棄並回傳 TOO_MANY; 沒給就搜尋到完
  function bestPointsTwist(fixed, free, needFree, budget) {
    stateCount = 0;
    var must = [], may = [], mustK = [0, 0, 0, 0, 0], haveK = [0, 0, 0, 0, 0], i;
    for (i = 0; i < 52; i++) { must.push(0); may.push(0); }
    fixed.forEach(function (id) {
      if (isJoker(id)) { mustK[kind(id)]++; haveK[kind(id)]++; } else must[color(id) * 13 + num(id) - 1]++;
    });
    free.forEach(function (id) { if (isJoker(id)) haveK[kind(id)]++; else may[color(id) * 13 + num(id) - 1]++; });
    var haveJ = haveK[1], haveD = haveK[2], haveC = haveK[3], haveM = haveK[4];

    var from = new Map(), to, n, c;
    layerPut(from, 0, 0, 0, 0, 0, 0, 0, 0);
    for (n = 1; n <= 13; n++) {
      // 變色牌佔這個數字: 讓一個順子換到另一種顏色, 或接在順子最後面, 或從它開始一個新的順子
      if (budget && stateCount > budget) return TOO_MANY;
      // 一輪處理 "已經用了 pass 張變色牌" 的狀態, 產生的都是多用一張的, 留給下一輪
      for (var pass = 0; pass < haveC; pass++) {
        var queue = [];
        from.forEach(function (st) { if (Math.floor(st.u / U_C) % 3 === pass) queue.push(st); });
        for (i = 0; i < queue.length; i++) {
          var q = queue[i], s;
          for (var b = 0; b < 4; b++) {   // 新的順子, 從變色牌開始
            if (slotRunCount(q.s[b]) >= 3) continue;
            s = q.s.slice(); s[b] += RUN_AT[3];
            layerPut(from, s[0], s[1], s[2], s[3], q.u + U_C, q.f, 0, q.score + n);
          }
          for (var a = 0; a < 4; a++) {
            for (var t = 0; t < 3; t++) {
              if (!((q.s[a] % 4096 >> (2 * t)) & 3)) continue;
              if (t >= 1) {   // 接在最後面: 順子原本至少要有 2 張
                s = q.s.slice(); s[a] -= RUN_AT[t];
                layerPut(from, s[0], s[1], s[2], s[3], q.u + U_C, q.f, 0, q.score + n);
              }
              for (b = 0; b < 4; b++) {   // 換到另一種顏色
                if (b === a || slotRunCount(q.s[b]) >= 3) continue;
                s = q.s.slice(); s[a] -= RUN_AT[t]; s[b] += RUN_AT[Math.min(t + 1, 2) + 3];
                layerPut(from, s[0], s[1], s[2], s[3], q.u + U_C, q.f, 0, q.score + n);
              }
            }
          }
        }
      }

      for (c = 0; c < 4; c++) {
        var lo = must[c * 13 + n - 1], hi = lo + may[c * 13 + n - 1], pow = POW3[c];
        if (budget && stateCount > budget) return TOO_MANY;
        to = new Map();
        from.forEach(function (st) {
          if (budget && stateCount > budget) return;
          var moves = slotMoves(st.s[c], n === 13);
          var usedJ = Math.floor(st.u / U_J), usedD = Math.floor(st.u / U_D) % 3, usedM = st.u % 3;
          var s0 = st.s[0], s1 = st.s[1], s2 = st.s[2], s3 = st.s[3];
          for (var k = 0; k < moves.length; k += 4) {
            var F = moves[k + 1], d = moves[k + 2], m = moves[k + 3];
            if (usedD + d > haveD || usedM + m > haveM) continue;
            var need = F - d, code = moves[k];
            if (c === 0) s0 = code; else if (c === 1) s1 = code; else if (c === 2) s2 = code; else s3 = code;
            for (var j = Math.max(0, need - hi); j <= need && usedJ + j <= haveJ; j++) {
              var toRun = need - j;
              for (var used = Math.max(lo, toRun); used <= hi; used++) {
                layerPut(to, s0, s1, s2, s3, st.u + j * U_J + d * U_D + m * U_M, st.f || used > lo ? 1 : 0,
                  st.g + (used - toRun) * pow, st.score + n * (used + j) + d * (2 * n + 1));
              }
            }
          }
        });
        from = to;
      }

      // 這個數字的同數組在這裡結算
      to = new Map();
      from.forEach(function (st) {
        var counts = groupCounts(st.g);
        var usedJ = Math.floor(st.u / U_J), usedD = Math.floor(st.u / U_D) % 3, usedM = st.u % 3;
        for (var jg = 0; usedJ + jg <= haveJ; jg++) for (var dg = 0; usedD + dg <= haveD; dg++) for (var mg = 0; usedM + mg <= haveM; mg++) {
          if (!groupsFit(counts, jg, dg, mg)) continue;
          layerPut(to, st.s[0], st.s[1], st.s[2], st.s[3], st.u + jg * U_J + dg * U_D + mg * U_M, st.f, 0, st.score + n * (jg + 2 * dg));
        }
      });
      from = to;
    }

    var best = -1;
    from.forEach(function (st) {
      if (st.score <= best) return;
      var used = [0, Math.floor(st.u / U_J), Math.floor(st.u / U_D) % 3, Math.floor(st.u / U_C) % 3, st.u % 3], extra = st.f;
      for (var k = 1; k <= 4; k++) {
        if (used[k] < mustK[k]) return;
        if (used[k] > mustK[k]) extra = 1;
      }
      if (needFree && !extra) return;
      for (var x = 0; x < 4; x++) if (!slotDone(st.s[x])) return;
      best = st.score;
    });
    return best;
  }

  /**
   * 提示: 手上還有沒有牌可以出. 只回答有沒有, 不說是哪幾張.
   *   t: { before (回合開始時的桌面), table (現在的桌面), hand (現在的手牌), melded (破冰了沒) }
   * 回傳:
   *   'yes'    有. 桌上現在的牌全部留著, 再從手上至少出一張, 排得出合規則的桌面
   *   'no'     沒有. 手上剩下的牌一張都出不了; 還沒破冰的話, 是湊不到破冰的分數
   *   'stuck'  桌上現在的牌 (包括這回合放上去的) 怎麼排都不合規則, 要先收回
   *   'maybe'  只有變臉版會出現: 簡單的出法都找不到, 但特殊百搭的排法太多, 沒辦法全部試完
   */
  function hint(t) {
    var old = {}, fixed = [], need = t.melded ? 0 : OPEN_POINTS;
    t.before.forEach(function (set) { set.forEach(function (id) { old[id] = true; }); });
    // 破冰之後桌上所有牌都能重排; 破冰之前桌上原有的牌不能動, 只看這回合自己放上去的牌
    t.table.forEach(function (set) {
      set.forEach(function (id) { if (t.melded || !old[id]) fixed.push(id); });
    });
    if (fixed.some(isSpecial) || t.hand.some(isSpecial)) return hintTwist(t, fixed, need);
    if (bestPoints(fixed, t.hand, true) >= need) return 'yes';
    if (!fixed.length || bestPoints(fixed, [], false) >= need) return 'no';
    return 'stuck';
  }

  var HINT_BUDGET = 100000;   // 有特殊百搭時, 完整搜尋最多走過幾個狀態
  var HINT_BUDGET_ONE = 30000;   // 只拆開一組的搜尋, 每次最多走過幾個狀態

  /*
   * 有特殊百搭時的提示. 完整搜尋可能很久, 所以先試便宜又確定的:
   *   1. 桌上含特殊百搭的牌組原封不動, 手上的特殊百搭不用, 其他的牌做完整搜尋 (和標準版一樣快)
   *   2. 手上的牌直接接到桌上的牌組, 或手上的牌配特殊百搭自己湊成一組
   *   3. 全部的牌做完整搜尋, 但有狀態數的上限
   *   4. 超過上限: 改成一次只拆開一組含特殊百搭的牌組, 其他含特殊百搭的牌組不動. 還是找不到就回答 'maybe'
   */
  function hintTwist(t, fixed, need) {
    var mine = {}, kept = 0, now = 0, rest = [], valid = true, frozen = [];
    fixed.forEach(function (id) { mine[id] = true; });
    var sets = t.table.filter(function (set) { return set.some(function (id) { return mine[id]; }); });
    sets.forEach(function (set) {
      var a = analyze(set);
      if (!a) valid = false; else now += a.points;
      if (a && set.some(isSpecial)) { kept += a.points; frozen.push({ set: set, points: a.points }); }
      else Array.prototype.push.apply(rest, set);
    });
    var plain = t.hand.filter(function (id) { return !isSpecial(id); });

    if (!rest.some(isSpecial)) {
      var p = bestPoints(rest, plain, true);
      if (p >= 0 && p + kept >= need) return 'yes';
    }
    if (valid) {
      if (t.melded) {
        for (var h = 0; h < t.hand.length; h++) {
          for (var s = 0; s < sets.length; s++) if (analyze(sets[s].concat(t.hand[h]))) return 'yes';
        }
      }
      var melds = handMelds(t.hand, true);
      if (melds.sets.length && now + melds.points >= need) return 'yes';
    }
    var full = bestPointsTwist(fixed, t.hand, true, HINT_BUDGET);
    if (full >= need) return 'yes';
    if (full === TOO_MANY) {
      for (var k = -1; k < frozen.length; k++) {   // -1: 一組都不拆, 但手上的特殊百搭可以用
        var open = k < 0 ? rest : rest.concat(frozen[k].set);
        var got = bestPointsTwist(open, t.hand, true, HINT_BUDGET_ONE);
        if (got >= 0 && got + kept - (k < 0 ? 0 : frozen[k].points) >= need) return 'yes';
      }
      return 'maybe';
    }
    if (!fixed.length || (valid && now >= need)) return 'no';
    var alone = bestPointsTwist(fixed, [], false, HINT_BUDGET);
    return alone === TOO_MANY ? 'maybe' : alone >= need ? 'no' : 'stuck';
  }

  /* ---------- 電腦出牌 ---------- */

  /*
   * 電腦的個性, 名字就是打法. 每個欄位管一件事:
   *   extend  把手上的單張接到桌上的牌組
   *   split   插一張牌進順子中間, 把它拆成兩組
   *   borrow  從桌上借一張牌, 和手上兩張湊成新的一組
   *   jokers  萬用牌怎麼用: 'now' 拿到就用, 單張也直接放上桌; 'normal' 湊牌組時才用;
   *           'last' 手牌剩 4 張以下才肯用
   *   hold    破冰之後, 一回合出不到這麼多張就先不出 (牌堆快沒了, 或有人快出完時不藏)
   *   miss    明明有牌可出卻沒看到, 只抽牌的機率
   */
  var PERSONAS = [
    { name: '急性子', desc: '能出就出, 萬用牌一拿到就丟上桌, 常常便宜了別人',
      extend: true, split: false, borrow: true, jokers: 'now', hold: 0, miss: 0 },
    { name: '老實人', desc: '出自己湊好的牌組, 也會接牌, 但從不拆或借桌上的牌. 最好對付',
      extend: true, split: false, borrow: false, jokers: 'normal', hold: 0, miss: 0 },
    { name: '拆牌手', desc: '最會動桌面: 接牌, 拆順子, 借牌樣樣來. 最難對付',
      extend: true, split: true, borrow: true, jokers: 'normal', hold: 0, miss: 0 },
    { name: '藏牌王', desc: '破冰後把牌藏在手上, 等到一次能出 4 張以上才出手. 張數多不代表他落後',
      extend: true, split: true, borrow: true, jokers: 'normal', hold: 4, miss: 0 },
    { name: '慢郎中', desc: '什麼都會, 但常常看漏, 明明有牌可出卻只抽牌',
      extend: true, split: true, borrow: true, jokers: 'normal', hold: 0, miss: 0.35 },
    { name: '守財奴', desc: '萬用牌捨不得用, 手牌剩 4 張以下才肯拿出來',
      extend: true, split: false, borrow: true, jokers: 'last', hold: 0, miss: 0 }
  ];
  var DEFAULT_PERSONA = PERSONAS[2];
  var HOLD_UNTIL_POOL = 8;     // 牌堆剩這麼少就不再藏牌
  var HOLD_UNTIL_RIVAL = 4;    // 有人手牌剩這麼少就不再藏牌
  var MISER_HAND = 4;          // 守財奴手牌剩這麼少才肯用萬用牌

  /**
   * 只用手上的牌, 找出互不重疊的牌組.
   * byPoints = false: 出最多張; true: 分數最高 (破冰用).
   * 回傳 { sets, tiles, points }.
   *
   * 作法: 依 (顏色, 數字) 的順序掃過去. 每到一張牌, 它要嘛當某個順子最小的那張,
   * 要嘛當某個同數組顏色最前面的那張, 要嘛不用. 這樣每種分法只會被試到一次.
   */
  function findMelds(hand, byPoints) {
    var cnt = [], jokers = [], n0;
    for (n0 = 0; n0 < 52; n0++) cnt.push([]);
    hand.forEach(function (id) {
      if (isSpecial(id)) return;   // 特殊百搭另外處理, 見 specialSets
      if (isJoker(id)) jokers.push(id); else cnt[color(id) * 13 + num(id) - 1].push(id);
    });
    var cur = [], curTiles = 0, curPoints = 0;
    var best = { sets: [], tiles: 0, points: 0 }, bestScore = 0, budget = SEARCH_BUDGET;

    function score() { return byPoints ? curPoints * 100 + curTiles : curTiles * 1000 + curPoints; }

    function withSet(set, pos) {
      var a = analyze(set);
      if (!a) return;
      cur.push(set.slice()); curTiles += set.length; curPoints += a.points;
      rec(pos);
      cur.pop(); curTiles -= set.length; curPoints -= a.points;
    }

    function rec(pos) {
      if (budget-- <= 0) return;
      if (score() > bestScore) {
        bestScore = score();
        best = { sets: cur.map(copy), tiles: curTiles, points: curPoints };
      }
      while (pos < 52 && !cnt[pos].length) pos++;
      if (pos >= 52) return;
      var c = Math.floor(pos / 13), n = pos % 13 + 1, i;
      var anchor = cnt[pos].pop();

      // 順子: anchor 是最小的一張, 往上接; 缺的用萬用牌補
      var run = [anchor], from = [];   // from: 每張接上去的牌原本放哪 (-1 = 萬用牌)
      for (var k = n + 1; ; k++) {
        var p = c * 13 + k - 1;
        if (k <= 13 && cnt[p].length) { run.push(cnt[p].pop()); from.push(p); }
        else if (jokers.length && (k <= 13 || run.length < 3)) { run.push(jokers.pop()); from.push(-1); }
        else break;
        if (run.length >= 3) withSet(run, pos);
      }
      while (from.length) {
        var f = from.pop(), back = run.pop();
        if (f < 0) jokers.push(back); else cnt[f].push(back);
      }

      // 同數組: anchor 是顏色最前面的一張, 搭配後面顏色的同數字牌和萬用牌
      var others = [];
      for (var c2 = c + 1; c2 < 4; c2++) if (cnt[c2 * 13 + n - 1].length) others.push(c2 * 13 + n - 1);
      for (var mask = 0; mask < (1 << others.length); mask++) {
        var group = [anchor], took = [], usedJ = 0;
        for (i = 0; i < others.length; i++) {
          if (mask & (1 << i)) { group.push(cnt[others[i]].pop()); took.push(others[i]); }
        }
        var maxJ = Math.min(jokers.length, 4 - group.length);
        for (var j = 0; j <= maxJ; j++) {
          if (j > 0) { group.push(jokers.pop()); usedJ++; }
          if (group.length >= 3) withSet(group, pos);
        }
        while (usedJ-- > 0) jokers.push(group.pop());
        while (took.length) cnt[took.pop()].push(group.pop());
      }

      // 不用: 這個位置剩下的牌都留在手上
      cnt[pos].push(anchor);
      rec(pos + 1);
    }

    rec(0);
    return best;
  }

  /*
   * 用手上的特殊百搭湊牌組 (變臉版). 只找最簡單的湊法:
   *   雙倍牌, 變色牌: 配手上的兩張數字牌. 鏡子牌: 配手上兩對一模一樣的牌 (3 4 鏡 4 3, 或 紅5 藍5 鏡 藍5 紅5).
   * 回傳 { sets, tiles, points }.
   */
  function specialSets(hand) {
    var left = hand.slice(), out = { sets: [], tiles: 0, points: 0 }, found = true;
    function tryWith(sp) {
      var plain = left.filter(function (id) { return !isJoker(id); }), best = null, bestSet = null, i, j;
      function consider(set) {
        var a = analyze(set);
        if (a && (!best || a.points > best.points)) { best = a; bestSet = set; }
      }
      if (kind(sp) === 4) {
        var twins = [], first = {};
        plain.forEach(function (id) { if (first[id % 52] === undefined) first[id % 52] = id; else twins.push([first[id % 52], id]); });
        for (i = 0; i < twins.length; i++) for (j = i + 1; j < twins.length; j++) consider([twins[i][0], twins[j][0], sp, twins[j][1], twins[i][1]]);
      } else {
        for (i = 0; i < plain.length; i++) for (j = i + 1; j < plain.length; j++) consider([plain[i], plain[j], sp]);
      }
      if (!best) return false;
      out.sets.push(bestSet); out.tiles += bestSet.length; out.points += best.points;
      bestSet.forEach(function (id) { removeFrom(left, id); });
      return true;
    }
    while (found) {
      found = false;
      for (var k = 0; k < left.length && !found; k++) if (isSpecial(left[k])) found = tryWith(left[k]);
    }
    return out;
  }

  // 手上的牌能湊出哪些牌組: 先用數字牌和萬用牌, 剩下的再配特殊百搭
  function handMelds(hand, byPoints) {
    var melds = findMelds(hand, byPoints);
    if (!hand.some(isSpecial)) return melds;
    var used = {};
    melds.sets.forEach(function (set) { set.forEach(function (id) { used[id] = true; }); });
    var extra = specialSets(hand.filter(function (id) { return !used[id]; }));
    return { sets: melds.sets.concat(extra.sets), tiles: melds.tiles + extra.tiles, points: melds.points + extra.points };
  }

  // 沒有萬用牌的順子: 回傳依數字排好的牌, 其他情況回傳 null
  function plainRun(set) {
    var a = analyze(set);
    if (!a || a.type !== 'run' || set.some(isJoker)) return null;
    return a.order;
  }

  // 把一張牌放進牌組: 直接接上, 或插進順子中間把它拆成兩組. 回傳新的牌組們, 做不到回傳 null
  function joinInto(set, t, allowSplit) {
    if (analyze(set.concat(t))) return [set.concat(t)];
    if (!allowSplit) return null;
    var run = plainRun(set);
    if (!run || isJoker(t) || color(t) !== color(run[0])) return null;
    var v = num(t);
    var left = run.filter(function (x) { return num(x) <= v; });
    var right = [t].concat(run.filter(function (x) { return num(x) > v; }));
    return analyze(left) && analyze(right) ? [left, right] : null;
  }

  // 從牌組拿走一張: 剩下的仍是一組, 或剛好拆成兩個順子. 回傳剩下的牌組們, 做不到回傳 null
  function without(set, x) {
    var rest = set.filter(function (y) { return y !== x; });
    if (analyze(rest)) return [rest];
    var run = plainRun(set);
    if (!run) return null;
    var left = run.filter(function (y) { return num(y) < num(x); });
    var right = run.filter(function (y) { return num(y) > num(x); });
    return analyze(left) && analyze(right) ? [left, right] : null;
  }

  function removeFrom(list, id) { list.splice(list.indexOf(id), 1); }

  // 把手上的單張接到桌上的牌組, 接到不能再接為止
  function extendTable(hand, table, placed, persona) {
    var any = false, again = true;
    while (again) {
      again = false;
      for (var h = 0; h < hand.length && !again; h++) {
        var t = hand[h];
        // 萬用牌單張放上桌很浪費: 急性子照放, 其他人快出完了才放
        if (isJoker(t) && persona.jokers !== 'now' && hand.length > 3) continue;
        for (var s = 0; s < table.length; s++) {
          var parts = joinInto(table[s], t, persona.split);
          if (!parts) continue;
          table.splice.apply(table, [s, 1].concat(parts));
          hand.splice(h, 1);
          placed.push(t);
          again = any = true;
          break;
        }
      }
    }
    return any;
  }

  // 從桌上借一張牌, 和手上兩張湊成新的一組. 一次只做一筆
  function borrowOnce(hand, table, placed, keepJokers) {
    for (var s = 0; s < table.length; s++) {
      for (var xi = 0; xi < table[s].length; xi++) {
        var x = table[s][xi];
        for (var a = 0; a < hand.length; a++) {
          for (var b = a + 1; b < hand.length; b++) {
            var jokersUsed = isJoker(hand[a]) + isJoker(hand[b]);
            if (jokersUsed === 2 || (jokersUsed && keepJokers)) continue;
            var trio = [hand[a], hand[b], x];
            if (!analyze(trio)) continue;
            var rest = without(table[s], x);
            if (!rest) { a = hand.length; break; }      // 這張借不走, 換下一張
            table.splice.apply(table, [s, 1].concat(rest));
            table.push(trio);
            placed.push(trio[0], trio[1]);
            removeFrom(hand, trio[0]);
            removeFrom(hand, trio[1]);
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * 提示用: 下一步可以怎麼出. 每一步都是畫面上的一次操作: 選幾張牌, 放進某一組或另外開一組.
   *   t: { table (現在的桌面, 每一組都要成立), hand, melded, points (還沒破冰時, 這回合已經放上桌的分數) }
   * 回傳 { pick (要選的牌), to (放進桌上第幾組, -1 = 開新的一組), kind }, 找不到回傳 null. kind:
   *   meld     手上的牌自己湊成一組
   *   extend   手上的一張接到桌上的牌組
   *   split    手上的一張插進順子中間: 和順子後半段一起開新的一組
   *   borrow   從桌上借一張, 和手上兩張湊成新的一組
   *   prepare  還沒出牌, 先把桌上的順子拆成兩組, 下一步才借得到牌
   * 只找電腦對手會的那幾種出法, 所以回傳 null 不代表真的沒牌可出 (要大幅重排桌面的找不到).
   */
  function nextStep(t) {
    var hand = t.hand, table = t.table, h, s, a, b;
    if (!t.melded) {
      var have = t.points || 0, open = handMelds(hand, false);
      if (have + open.points < OPEN_POINTS) open = handMelds(hand, true);
      if (!open.sets.length || have + open.points < OPEN_POINTS) return null;
      return { pick: open.sets[0], to: -1, kind: 'meld' };
    }
    var melds = handMelds(hand, false);
    if (melds.sets.length) return { pick: melds.sets[0], to: -1, kind: 'meld' };

    // 百搭排在後面: 有數字牌可以出就先出數字牌
    var order = hand.filter(function (id) { return !isJoker(id); }).concat(hand.filter(isJoker));
    for (h = 0; h < order.length; h++) {
      for (s = 0; s < table.length; s++) if (analyze(table[s].concat(order[h]))) return { pick: [order[h]], to: s, kind: 'extend' };
    }
    for (h = 0; h < order.length; h++) {
      var x = order[h];
      if (isJoker(x)) break;
      for (s = 0; s < table.length; s++) {
        var run = plainRun(table[s]);
        if (!run || color(run[0]) !== color(x)) continue;
        var left = run.filter(function (y) { return num(y) <= num(x); });
        var right = [x].concat(run.filter(function (y) { return num(y) > num(x); }));
        if (analyze(left) && analyze(right)) return { pick: right, to: -1, kind: 'split' };
      }
    }
    for (s = 0; s < table.length; s++) {
      for (var xi = 0; xi < table[s].length; xi++) {
        var lend = table[s][xi], rest = without(table[s], lend);
        if (!rest) continue;
        for (a = 0; a < hand.length; a++) {
          for (b = a + 1; b < hand.length; b++) {
            if (isJoker(hand[a]) && isJoker(hand[b])) continue;
            if (!analyze([hand[a], hand[b], lend])) continue;
            // 借走之後剩下的還是一組: 直接借. 會斷成兩段: 先把後半段分出去, 借的那張留在前半段的尾巴
            if (rest.length === 1) return { pick: [hand[a], hand[b], lend], to: -1, kind: 'borrow' };
            return { pick: rest[1], to: -1, kind: 'prepare' };
          }
        }
      }
    }
    return null;
  }

  function placeMelds(melds, hand, table, placed) {
    melds.sets.forEach(function (set) {
      table.push(set.slice());
      set.forEach(function (id) { removeFrom(hand, id); placed.push(id); });
    });
    return melds.sets.length > 0;
  }

  /**
   * 電腦的一個回合. 不會改動傳入的資料.
   *   state: { hand, table, melded, persona, pool (牌堆剩幾張), rivals (其他人手牌最少的那個剩幾張) }
   *   persona 沒給就用技巧最完整的那一個; pool 和 rivals 沒給就當作不需要藏牌.
   * 有牌可出: 回傳 { hand, table, placed } (新的手牌, 新的桌面, 這回合出的牌).
   * 不出牌: 回傳 null, 由呼叫的人讓它抽牌.
   *
   * 電腦只做局部的更動 (開新組, 接牌, 插牌拆順子, 借一張), 桌上原有牌組的位置不會亂跳.
   */
  function botMove(state, rng) {
    var persona = state.persona || DEFAULT_PERSONA;
    var hand = state.hand.slice(), table = state.table.map(copy), placed = [];

    // 牌堆還有牌才會看漏; 牌堆空了還看漏, 整局會卡住
    if (persona.miss && state.pool > 0 && (rng || Math.random)() < persona.miss) return null;

    // 守財奴: 手牌還多的時候, 當作手上沒有萬用牌
    function keepJokers() { return persona.jokers === 'last' && hand.length > MISER_HAND; }
    function usable() { return keepJokers() ? hand.filter(function (id) { return !isJoker(id); }) : hand; }

    if (!state.melded) {
      var open = handMelds(usable(), false);
      if (open.points < OPEN_POINTS) open = handMelds(usable(), true);
      if (open.points < OPEN_POINTS) return null;
      placeMelds(open, hand, table, placed);
      return { hand: hand, table: table, placed: placed };
    }

    var changed = true;
    while (changed && hand.length) {
      changed = placeMelds(handMelds(usable(), false), hand, table, placed);
      if (persona.extend && extendTable(hand, table, placed, persona)) changed = true;
      if (!changed && persona.borrow) changed = borrowOnce(hand, table, placed, keepJokers());
    }
    if (!placed.length) return null;

    // 藏牌: 出不完, 張數又不夠多, 而且還不急, 就先留著
    var calm = state.pool > HOLD_UNTIL_POOL && state.rivals > HOLD_UNTIL_RIVAL;
    if (hand.length && placed.length < persona.hold && calm) return null;
    return { hand: hand, table: table, placed: placed };
  }

  var api = {
    TILE_COUNT: TILE_COUNT, TWIST_TILE_COUNT: TWIST_TILE_COUNT, HAND_SIZE: HAND_SIZE, OPEN_POINTS: OPEN_POINTS, JOKER_PENALTY: JOKER_PENALTY,
    isJoker: isJoker, isSpecial: isSpecial, kind: kind, num: num, color: color,
    shuffledDeck: shuffledDeck,
    analyze: analyze, arrange: arrange, setKey: setKey,
    sortByColor: sortByColor, sortByNumber: sortByNumber, handPoints: handPoints,
    validateTurn: validateTurn,
    bestPoints: bestPoints, hint: hint, searched: function () { return stateCount; },
    PERSONAS: PERSONAS, findMelds: findMelds, handMelds: handMelds, nextStep: nextStep, botMove: botMove
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TileRummy = api;
})(typeof self !== 'undefined' ? self : this);
