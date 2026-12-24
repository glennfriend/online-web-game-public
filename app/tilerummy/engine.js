/*
 * 數字牌 Rummy 引擎: 牌組判定, 回合檢查, 提示, 電腦出牌.
 * 純 JS, 無相依, 瀏覽器與 Node 皆可載入.
 *
 * 牌: 0..105 的整數. 0..103 是數字牌, 104 和 105 是萬用牌.
 *   數字 = id % 13 + 1 (1..13), 顏色 = floor(id / 13) % 4 (0..3), 每張數字牌有兩份.
 * 牌組 (set): 一個 id 陣列. 順序不重要, 怎麼排由 analyze 決定.
 * 桌面 (table): 牌組的陣列.
 */
(function (root) {
  'use strict';

  var TILE_COUNT = 106;
  var HAND_SIZE = 14;
  var OPEN_POINTS = 30;      // 第一次出牌 (破冰) 需要的分數
  var JOKER_PENALTY = 30;    // 萬用牌留在手上算幾分
  var SEARCH_BUDGET = 20000; // 電腦找牌組時最多試幾個節點, 避免手牌很多時卡住

  function isJoker(id) { return id >= 104; }
  function num(id) { return id % 13 + 1; }
  function color(id) { return Math.floor(id / 13) % 4; }
  function copy(set) { return set.slice(); }
  function byId(a, b) { return a - b; }

  function shuffledDeck(rng) {
    var deck = [], i;
    for (i = 0; i < TILE_COUNT; i++) deck.push(i);
    for (i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = deck[i]; deck[i] = deck[j]; deck[j] = t;
    }
    return deck;
  }

  /* ---------- 牌組判定 ---------- */

  // 同數組: 同數字, 顏色都不同, 3 或 4 張
  function asGroup(real, jokers) {
    var size = real.length + jokers.length;
    if (size > 4) return null;
    var n = num(real[0]), seen = 0;
    for (var i = 0; i < real.length; i++) {
      var bit = 1 << color(real[i]);
      if (num(real[i]) !== n || (seen & bit)) return null;
      seen |= bit;
    }
    var order = real.slice().sort(function (a, b) { return color(a) - color(b); }).concat(jokers);
    return { type: 'group', order: order, points: n * size };
  }

  // 順子: 同顏色連號, 3 張以上. 萬用牌先補中間的洞, 多的往大的那頭接, 接不下去才接到小的那頭
  function asRun(real, jokers) {
    var size = real.length + jokers.length;
    if (size > 13) return null;
    var sorted = real.slice().sort(function (a, b) { return num(a) - num(b); });
    var c = color(sorted[0]), i;
    for (i = 0; i < sorted.length; i++) {
      if (color(sorted[i]) !== c) return null;
      if (i > 0 && num(sorted[i]) === num(sorted[i - 1])) return null;
    }
    var lo = num(sorted[0]), hi = num(sorted[sorted.length - 1]);
    var gaps = hi - lo + 1 - sorted.length;
    if (gaps > jokers.length) return null;
    var extra = jokers.length - gaps;
    var up = Math.min(extra, 13 - hi), down = extra - up;
    if (lo - down < 1) return null;
    var order = [], points = 0, ri = 0, ji = 0;
    for (var v = lo - down; v <= hi + up; v++) {
      if (ri < sorted.length && num(sorted[ri]) === v) order.push(sorted[ri++]);
      else order.push(jokers[ji++]);
      points += v;
    }
    return { type: 'run', order: order, points: points };
  }

  /** 這些牌能不能成為一組. 可以: { type, order (顯示順序), points }; 不行: null */
  function analyze(set) {
    if (set.length < 3) return null;
    var real = [], jokers = [];
    for (var i = 0; i < set.length; i++) (isJoker(set[i]) ? jokers : real).push(set[i]);
    if (!real.length) return null;
    var g = asGroup(real, jokers), r = asRun(real, jokers);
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
  function bestPoints(fixed, free, needFree) {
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

  /**
   * 提示: 手上還有沒有牌可以出. 只回答有沒有, 不說是哪幾張.
   *   t: { before (回合開始時的桌面), table (現在的桌面), hand (現在的手牌), melded (破冰了沒) }
   * 回傳:
   *   'yes'    有. 桌上現在的牌全部留著, 再從手上至少出一張, 排得出合規則的桌面
   *   'no'     沒有. 手上剩下的牌一張都出不了; 還沒破冰的話, 是湊不到破冰的分數
   *   'stuck'  桌上現在的牌 (包括這回合放上去的) 怎麼排都不合規則, 要先收回
   */
  function hint(t) {
    var old = {}, fixed = [], need = t.melded ? 0 : OPEN_POINTS;
    t.before.forEach(function (set) { set.forEach(function (id) { old[id] = true; }); });
    // 破冰之後桌上所有牌都能重排; 破冰之前桌上原有的牌不能動, 只看這回合自己放上去的牌
    t.table.forEach(function (set) {
      set.forEach(function (id) { if (t.melded || !old[id]) fixed.push(id); });
    });
    if (bestPoints(fixed, t.hand, true) >= need) return 'yes';
    if (!fixed.length || bestPoints(fixed, [], false) >= need) return 'no';
    return 'stuck';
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
      var open = findMelds(usable(), false);
      if (open.points < OPEN_POINTS) open = findMelds(usable(), true);
      if (open.points < OPEN_POINTS) return null;
      placeMelds(open, hand, table, placed);
      return { hand: hand, table: table, placed: placed };
    }

    var changed = true;
    while (changed && hand.length) {
      changed = placeMelds(findMelds(usable(), false), hand, table, placed);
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
    TILE_COUNT: TILE_COUNT, HAND_SIZE: HAND_SIZE, OPEN_POINTS: OPEN_POINTS, JOKER_PENALTY: JOKER_PENALTY,
    isJoker: isJoker, num: num, color: color,
    shuffledDeck: shuffledDeck,
    analyze: analyze, arrange: arrange, setKey: setKey,
    sortByColor: sortByColor, sortByNumber: sortByNumber, handPoints: handPoints,
    validateTurn: validateTurn,
    bestPoints: bestPoints, hint: hint,
    PERSONAS: PERSONAS, findMelds: findMelds, botMove: botMove
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TileRummy = api;
})(typeof self !== 'undefined' ? self : this);
