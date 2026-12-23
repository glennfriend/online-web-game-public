/*
 * 磚牌 (tile rummy) 引擎: 牌組判定, 回合檢查, 電腦出牌.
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
    PERSONAS: PERSONAS, findMelds: findMelds, botMove: botMove
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TileRummy = api;
})(typeof self !== 'undefined' ? self : this);
