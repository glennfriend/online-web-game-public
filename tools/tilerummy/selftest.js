/*
 * 數字牌 Rummy 引擎的自我檢查. 用法: node tools/tilerummy/selftest.js [局數] [提示比對幾組]
 *
 * 1. 牌組判定的固定案例.
 * 2. 提示 (bestPoints, hint): 固定案例, 再用很多組隨機的小牌局和暴力列舉的答案比對.
 * 3. 讓四個電腦互打很多局, 每一步都用 validateTurn 檢查合不合規則, 並確認牌沒有多也沒有少. 標準版 (106 張) 和變臉版 (112 張) 都打.
 *    前 30 局每一手都問一次提示: 電腦出得了牌的時候, 提示一定要回答有. 每個座位隨機抽一個個性, 最後列出每個個性的勝率 (四人桌, 實力相當時大約 25%).
 */
'use strict';

var path = require('path');
var E = require(path.join(__dirname, '../../app/tilerummy/engine.js'));

var failures = 0;
function check(ok, label) {
  if (ok) return;
  failures++;
  console.log('FAIL: ' + label);
}

// T(顏色, 數字, 第幾份) → 牌的 id
function T(c, n, dup) { return c * 13 + (n - 1) + (dup ? 52 : 0); }
var J1 = 104, J2 = 105;
var D1 = 106, D2 = 107, C1 = 108, C2 = 109, M1 = 110, M2 = 111;   // 變臉版: 雙倍牌, 變色牌, 鏡子牌

/* ---------- 1. 牌組判定 ---------- */
function points(set) { var a = E.analyze(set); return a ? a.points : null; }
function type(set) { var a = E.analyze(set); return a ? a.type : null; }

check(type([T(0, 3), T(0, 4), T(0, 5)]) === 'run', '順子 3-4-5');
check(points([T(0, 3), T(0, 4), T(0, 5)]) === 12, '順子 3-4-5 是 12 分');
check(type([T(0, 5), T(0, 3), T(0, 4)]) === 'run', '順子不看傳入順序');
check(type([T(0, 3), T(0, 4)]) === null, '兩張不成組');
check(type([T(0, 3), T(1, 4), T(0, 5)]) === null, '順子要同色');
check(type([T(0, 12), T(0, 13), T(0, 1)]) === null, '13 後面不能接 1');
check(type([T(0, 3), T(0, 3, 1), T(0, 4)]) === null, '順子裡同數字不能有兩張');
check(type([T(0, 7), T(1, 7), T(2, 7)]) === 'group', '同數組三張');
check(points([T(0, 7), T(1, 7), T(2, 7), T(3, 7)]) === 28, '同數組四張 28 分');
check(type([T(0, 7), T(0, 7, 1), T(2, 7)]) === null, '同數組顏色不能重複');
check(type([T(0, 7), T(1, 7), T(2, 7), T(3, 7), J1]) === null, '同數組最多四張');
check(points([T(0, 3), J1, T(0, 5)]) === 12, '萬用牌補中間的洞');
check(points([T(0, 3), T(0, 4), J1]) === 12, '萬用牌接在大的那頭');
check(points([T(0, 12), T(0, 13), J1]) === 36, '頂到 13 時萬用牌接到小的那頭');
check(points([T(0, 7), T(1, 7), J1]) === 21, '萬用牌補同數組');
check(points([T(0, 5), J1, J2]) === 18, '一張加兩張萬用牌取分數高的排法 (順子 5-6-7)');
check(points([T(0, 13), J1, J2]) === 39, '13 加兩張萬用牌取同數組 39 分');
check(type([J1, J2]) === null, '只有萬用牌不成組');
check(E.analyze([T(0, 5), J1, T(0, 3)]).order.join() === [T(0, 3), J1, T(0, 5)].join(), '顯示順序把萬用牌放在洞裡');
check(type([T(0, 1), T(0, 2), T(0, 3), T(0, 4), T(0, 5), T(0, 6), T(0, 7), T(0, 8), T(0, 9), T(0, 10), T(0, 11), T(0, 12), T(0, 13)]) === 'run', '13 張的順子');
check(E.handPoints([T(0, 13), J1, T(1, 2)]) === 45, '手牌分數: 萬用牌算 30');

/* ---------- 變臉版的特殊百搭 ---------- */
check(E.shuffledDeck(Math.random).length === 106 && E.shuffledDeck(Math.random, true).length === 112, '標準版 106 張, 變臉版 112 張');
check(E.handPoints([D1, C1, M1]) === 90, '特殊百搭留在手上也是 30 分');
// 雙倍牌
check(points([T(0, 3), T(0, 4), D1]) === 18, '雙倍牌接在順子後面當兩張 (3 4 5 6)');
check(points([T(0, 3), D1, T(0, 6)]) === 18, '雙倍牌補中間連續兩個洞');
check(type([T(0, 3), D1, T(0, 5)]) === null, '雙倍牌塞不進只有一個洞的地方');
check(type([T(0, 5), D1]) === null, '一張牌加雙倍牌只有兩張實際的牌, 不成組');
check(points([T(0, 12), T(0, 13), D1]) === 46, '頂到 13 時雙倍牌接到小的那頭');
check(points([T(0, 7), T(1, 7), D1]) === 28, '雙倍牌在同數組當兩種顏色');
check(type([T(0, 7), T(1, 7), T(2, 7), D1]) === null, '同數組加雙倍牌不能超過四張');
check(points([T(0, 3), T(0, 4), D1, D2]) === 33, '兩張雙倍牌 (3 到 8)');
// 變色牌
check(points([T(0, 3), T(0, 4), C1]) === 12, '變色牌接在順子後面');
check(points([T(0, 3), C1, T(1, 5)]) === 12, '變色牌後面換顏色');
check(points([T(0, 3), T(0, 4), C1, T(1, 6), T(1, 7)]) === 25, '變色牌前後各一段');
check(type([T(0, 3), C1, T(0, 5)]) === null, '變色牌前後不能同色');
check(type([T(0, 3), T(1, 4), C1]) === null, '沒有隔著變色牌就不能換顏色');
check(type([T(0, 7), T(1, 7), C1]) === null, '變色牌不能用在同數組');
check(points([T(0, 3), C1, C2, T(0, 6)]) === 18, '兩張變色牌: 換過去再換回來');
check(points([T(0, 3), C1, J1, T(1, 6)]) === 18, '變色牌和萬用牌一起補洞');
// 鏡子牌
check(type([T(0, 3), T(0, 4), M1, T(0, 3, 1), T(0, 4, 1)]) === 'mirror', '鏡子順子 3 4 鏡 4 3');
check(points([T(0, 3), T(0, 4), M1, T(0, 3, 1), T(0, 4, 1)]) === 14, '鏡子牌本身 0 分');
check(E.analyze([T(0, 3, 1), M1, T(0, 4), T(0, 3), T(0, 4, 1)]).order.map(function (id) { return id === M1 ? 'M' : E.num(id); }).join(' ') === '3 4 M 4 3', '鏡子順子的顯示順序');
check(points([T(0, 5), T(1, 5), M1, T(0, 5, 1), T(1, 5, 1)]) === 20, '鏡子同數組');
check(type([T(0, 5), M1, T(0, 5, 1)]) === null, '鏡子兩邊各至少 2 張');
check(type([T(0, 3), T(0, 4), M1, T(0, 3, 1), T(1, 4)]) === null, '鏡子兩邊要對稱');
check(points([T(0, 3), T(0, 4), M1, T(0, 4, 1), J1]) === 14, '鏡子的一邊用萬用牌補');
check(points([T(0, 3), T(0, 4), M1, D1]) === 14, '鏡子的一邊整個用雙倍牌');
check(type([T(0, 3), T(0, 4), M1, T(0, 3, 1), T(0, 4, 1), C1]) === null, '鏡子牌不能和變色牌同組');
check(type([T(0, 3), T(0, 4), M1, M2, T(0, 3, 1), T(0, 4, 1)]) === null, '一組只能有一張鏡子牌');

/* ---------- 回合檢查 ---------- */
var tableA = [[T(0, 3), T(0, 4), T(0, 5)]];
function turn(after, hand, melded) { return E.validateTurn({ before: tableA, after: after, hand: hand, melded: melded }); }
var hand10 = [T(1, 10), T(1, 11), T(1, 12), T(0, 6), T(2, 1)];

check(turn([tableA[0], [T(1, 10), T(1, 11), T(1, 12)]], hand10, false).ok, '破冰 33 分可以');
check(turn([tableA[0], [T(1, 10), T(1, 11), T(1, 12)]], hand10, false).points === 33, '破冰分數算對');
check(turn([tableA[0].concat(T(0, 6))], hand10, false).reason === 'touched', '破冰前不能接桌上的牌');
check(turn([tableA[0].concat(T(0, 6))], hand10, true).ok, '破冰後可以接桌上的牌');
check(turn([tableA[0]], hand10, true).reason === 'nothing', '沒出牌不算一回合');
check(turn([[T(0, 3), T(0, 4)], [T(1, 10), T(1, 11), T(1, 12)]], hand10, true).reason === 'missing', '桌上的牌不能拿走');
check(turn([tableA[0], [T(1, 10), T(1, 11), T(2, 1)]], hand10, true).reason === 'invalid', '不成立的牌組');
check(turn([tableA[0], [T(3, 10), T(3, 11), T(3, 12)]], hand10, true).reason === 'foreign', '不能出不在手上的牌');
check(turn([tableA[0], [T(1, 10), T(1, 11), T(1, 12)], [T(1, 10), T(0, 6), T(2, 1)]], hand10, true).reason === 'foreign', '同一張牌不能用兩次');
check(turn([tableA[0], [T(2, 1), T(0, 6), T(1, 10)]], hand10, false).reason === 'invalid', '破冰時牌組也要成立');
var small = [T(1, 1), T(1, 2), T(1, 3)];
check(turn([tableA[0], small], small, false).reason === 'points', '破冰分數不夠');

/* ---------- 電腦找牌組 ---------- */
var m = E.findMelds([T(0, 1), T(0, 2), T(0, 3), T(1, 9), T(2, 9), T(3, 9), T(3, 12)], false);
check(m.tiles === 6 && m.sets.length === 2, '找出一個順子加一個同數組');
m = E.findMelds([T(0, 5), T(0, 6), T(0, 7), T(1, 7), T(2, 7)], false);
check(m.tiles === 3, '牌重疊時只能出其中一組');
m = E.findMelds([T(0, 5), T(0, 6), T(0, 7), T(0, 7, 1), T(1, 7), T(2, 7)], false);
check(m.tiles === 6, '同一張牌有兩份時兩組都能出');

/* ---------- 2. 提示 ---------- */
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

var run345 = [T(0, 3), T(0, 4), T(0, 5)];
check(E.bestPoints(run345, [], false) === 12, 'bestPoints: 一個順子 12 分');
check(E.bestPoints(run345, [], true) === -1, 'bestPoints: 沒有 free 的牌可用時回傳 -1');
check(E.bestPoints([T(0, 3), T(0, 4)], [], false) === -1, 'bestPoints: 兩張排不成');
check(E.bestPoints(run345, [T(0, 6)], true) === 18, 'bestPoints: 接一張到順子');
check(E.bestPoints([], [T(0, 13), J1, J2], true) === 39, 'bestPoints: 萬用牌取分數高的排法');
check(E.bestPoints([], [T(0, 12), T(0, 13), J1], true) === 36, 'bestPoints: 頂到 13 時萬用牌算 11');

function ask(before, table, hand, melded) { return E.hint({ before: before, table: table, hand: hand, melded: melded }); }
check(ask([run345], [run345], [T(0, 6)], true) === 'yes', '提示: 可以接在順子後面');
check(ask([run345], [run345], [T(1, 9)], true) === 'no', '提示: 沒有牌可以出');
check(ask([run345], [run345], [T(0, 6)], false) === 'no', '提示: 破冰前不能接桌上的牌');
check(ask([run345], [run345], [T(1, 10), T(1, 11), T(1, 12)], false) === 'yes', '提示: 湊得到 30 分可以破冰');
check(ask([run345], [run345], [T(1, 1), T(1, 2), T(1, 3)], false) === 'no', '提示: 湊不到 30 分不能破冰');
// 要重排桌面才出得了: 桌上 紅 3-4-5-6 和 藍 6 綠 6 橘 6, 手上 紅 6. 把桌上的紅 6 換到同數組, 手上的紅 6 才有地方接
var run3456 = [T(0, 3), T(0, 4), T(0, 5), T(0, 6)], six = [T(1, 6), T(2, 6), T(3, 6)];
check(ask([run3456, six], [run3456, six], [T(0, 6, 1)], true) === 'yes', '提示: 重排桌面才出得了的牌也算');
// 借牌: 桌上 紅 3-4-5-6, 手上 藍 6 綠 6, 借走紅 6 湊同數組
check(ask([run3456], [run3456], [T(1, 6), T(2, 6)], true) === 'yes', '提示: 從桌上借一張湊成新的一組');
check(ask([run345], [run345], [T(1, 5), T(2, 5)], true) === 'no', '提示: 借走會讓原本那組不成立就不行');
// 這回合已經放了牌
check(ask([run345], [run345, [T(1, 9)]], [T(2, 9), T(3, 9)], true) === 'yes', '提示: 放到一半, 手上還有牌能補成一組');
check(ask([run345], [run345, [T(1, 9)]], [T(2, 8)], true) === 'stuck', '提示: 放上去的牌排不成, 要先收回');
check(ask([run345], [run345.concat(T(0, 6))], [T(1, 9)], true) === 'no', '提示: 已經出過牌, 手上剩下的出不了');
check(ask([run345], [run345, [T(1, 10), T(1, 11), T(1, 12)]], [T(2, 1)], false) === 'no', '提示: 破冰的牌放好了, 剩下的出不了');
check(ask([run345], [run345, [T(1, 1), T(1, 2), T(1, 3)]], [T(2, 1)], false) === 'stuck', '提示: 放上去的牌不夠破冰, 手上也補不上');

// 變臉版的提示
check(E.bestPoints([T(0, 3), T(0, 4)], [D1], true) === 18, 'bestPoints: 雙倍牌');
check(E.bestPoints([T(0, 3), T(0, 4), T(0, 3, 1), T(0, 4, 1)], [M1], true) === 14, 'bestPoints: 鏡子牌');
check(E.bestPoints([T(0, 3), T(0, 4)], [M1, M2], true) === -1, 'bestPoints: 鏡子牌沒有對稱的牌就用不上');
check(ask([run345], [run345], [D1], true) === 'yes', '提示: 雙倍牌可以接在順子後面');
check(ask([run345], [run345], [M1], true) === 'no', '提示: 只有鏡子牌出不了');
check(ask([run345], [run345], [T(1, 10), T(1, 11), D1], false) === 'yes', '提示: 配雙倍牌湊到 30 分破冰');
check(ask([run345], [run345], [T(1, 1), T(1, 2), D1], false) === 'no', '提示: 配雙倍牌還是不到 30 分');
// 桌上 紅 3-4-變-藍 6, 手上 紅 5 藍 5: 拆開含變色牌的那一組才出得了 (紅 3-4-5 變, 剩下的藍 6 要靠手上的牌... 出不了), 但直接接藍 7 可以
check(ask([[T(0, 3), T(0, 4), C1, T(1, 6)]], [[T(0, 3), T(0, 4), C1, T(1, 6)]], [T(1, 7)], true) === 'yes', '提示: 接在含變色牌的順子後面');
check(ask([[T(0, 3), T(0, 4), C1, T(1, 6)]], [[T(0, 3), T(0, 4), C1, T(1, 6)]], [T(2, 9)], true) === 'no', '提示: 含特殊百搭的桌面, 手上的牌出不了');

// 暴力列舉: 第一張牌要嘛不用 (free 才可以), 要嘛和後面某幾張湊成一組
function brute(fixed, free, needFree) {
  var isFree = {}, best = -1;
  free.forEach(function (id) { isFree[id] = true; });
  function rec(rest, score, usedFree) {
    if (!rest.length) { if ((!needFree || usedFree) && score > best) best = score; return; }
    var first = rest[0], others = rest.slice(1);
    if (isFree[first]) rec(others, score, usedFree);
    for (var mask = 1; mask < (1 << others.length); mask++) {
      var set = [first], left = [];
      for (var i = 0; i < others.length; i++) (mask & (1 << i) ? set : left).push(others[i]);
      var a = E.analyze(set);
      if (a) rec(left, score + a.points, usedFree || set.some(function (id) { return isFree[id]; }));
    }
  }
  rec(fixed.concat(free), 0, false);
  return best;
}

// 牌擠在少數幾個數字和顏色裡, 兩份都放進去, 這樣重疊和衝突才會多
var cases = +process.argv[3] || 4000;
(function () {
  var rng = mulberry32(7);
  for (var k = 0; k < cases && failures <= 20; k++) {
    var low = 1 + Math.floor(rng() * 9), span = 3 + Math.floor(rng() * 3), colors = 2 + Math.floor(rng() * 3);
    var box = [];
    for (var c = 0; c < colors; c++) {
      for (var n = low; n < low + span; n++) { box.push(T(c, n)); box.push(T(c, n, 1)); }
    }
    if (rng() < 0.5) box.push(J1);
    if (rng() < 0.3) box.push(J2);
    var count = Math.min(box.length, 3 + Math.floor(rng() * 9)), fixed = [], free = [];
    for (var i = 0; i < count; i++) {
      var id = box.splice(Math.floor(rng() * box.length), 1)[0];
      (rng() < 0.5 ? fixed : free).push(id);
    }
    [false, true].forEach(function (needFree) {
      var got = E.bestPoints(fixed, free, needFree), want = brute(fixed, free, needFree);
      check(got === want, 'bestPoints 和暴力列舉不一樣: fixed [' + fixed + '] free [' + free + '] needFree ' + needFree +
        ', 得到 ' + got + ', 應該是 ' + want);
    });
  }
})();

// 變臉版: 加進特殊百搭再比一次. 暴力列舉在百搭多的時候很慢, 所以牌少一點
(function () {
  var rng = mulberry32(11), n = Math.round(cases / 4);
  for (var k = 0; k < n && failures <= 20; k++) {
    var low = 1 + Math.floor(rng() * 10), span = 2 + Math.floor(rng() * 4), colors = 1 + Math.floor(rng() * 3), box = [];
    for (var c = 0; c < colors; c++) {
      for (var v = low; v < Math.min(14, low + span); v++) { box.push(T(c, v)); box.push(T(c, v, 1)); }
    }
    var fixed = [], free = [], count = Math.min(box.length, 1 + Math.floor(rng() * 6));
    for (var i = 0; i < count; i++) (rng() < 0.5 ? fixed : free).push(box.splice(Math.floor(rng() * box.length), 1)[0]);
    [J1, J2, D1, D2, C1, C2, M1, M2].forEach(function (id) { if (rng() < 0.22) (rng() < 0.5 ? fixed : free).push(id); });
    if (fixed.length + free.length > 9) continue;
    [false, true].forEach(function (needFree) {
      var got = E.bestPoints(fixed, free, needFree), want = brute(fixed, free, needFree);
      check(got === want, '變臉版 bestPoints 和暴力列舉不一樣: fixed [' + fixed + '] free [' + free + '] needFree ' + needFree +
        ', 得到 ' + got + ', 應該是 ' + want);
    });
  }
})();

/* ---------- 提示的出法: 一步一步照著做 ---------- */
// 照 nextStep 的步驟做到沒有下一步為止. 回傳最後的桌面和手牌
function followSteps(table, hand, melded) {
  table = table.map(function (set) { return set.slice(); }); hand = hand.slice();
  var points = 0, steps = 0, kinds = [];
  for (; steps < 60; steps++) {
    var step = E.nextStep({ table: table, hand: hand, melded: melded, points: points });
    if (!step) break;
    kinds.push(step.kind);
    var gone = {}, target = step.to < 0 ? null : table[step.to];
    step.pick.forEach(function (id) { gone[id] = true; });
    hand = hand.filter(function (id) { return !gone[id]; });
    table.forEach(function (set) {
      var keep = set.filter(function (id) { return !gone[id]; });
      set.length = 0; Array.prototype.push.apply(set, keep);
    });
    if (!target) { target = []; table.push(target); }
    Array.prototype.push.apply(target, step.pick);
    table = table.filter(function (set) { return set.length; });
    if (!melded) points += E.analyze(target) ? E.analyze(target).points : 0;
  }
  return { table: table, hand: hand, steps: steps, kinds: kinds };
}
(function () {
  var f = followSteps([run345], [T(0, 6), T(2, 9)], true);
  check(f.kinds.join() === 'extend' && f.hand.length === 1, '出法: 接一張到順子後面');
  f = followSteps([], [T(1, 10), T(1, 11), T(1, 12), T(2, 1)], false);
  check(f.kinds.join() === 'meld' && f.hand.length === 1, '出法: 破冰開新的一組');
  f = followSteps([], [T(1, 1), T(1, 2), T(1, 3)], false);
  check(f.steps === 0, '出法: 湊不到 30 分就沒有步驟');
  var long = [T(0, 3), T(0, 4), T(0, 5), T(0, 6), T(0, 7)];
  f = followSteps([long], [T(0, 5, 1)], true);
  check(f.kinds.join() === 'split' && f.hand.length === 0 && f.table.length === 2, '出法: 插進順子中間拆成兩組');
  f = followSteps([[T(0, 3), T(0, 4), T(0, 5), T(0, 6)]], [T(1, 6), T(2, 6)], true);
  check(f.kinds.join() === 'borrow' && f.hand.length === 0, '出法: 借順子尾巴的一張');
  var seven = [T(0, 2), T(0, 3), T(0, 4), T(0, 5), T(0, 6), T(0, 7), T(0, 8)];
  f = followSteps([seven], [T(1, 5), T(2, 5)], true);
  check(f.kinds.join() === 'prepare,borrow' && f.hand.length === 0 && f.table.length === 3, '出法: 借順子中間的一張要先拆開');
})();

/* ---------- 3. 電腦互打 ---------- */
// withHint: 每一手都順便問一次提示. 提示是完整的搜尋, 比較慢, 所以只在前幾局檢查
function playGame(seed, withHint, twist) {
  var rng = mulberry32(seed), tileCount = twist ? E.TWIST_TILE_COUNT : E.TILE_COUNT;
  var deck = E.shuffledDeck(rng, twist), hands = [[], [], [], []], melded = [false, false, false, false];
  for (var r = 0; r < E.HAND_SIZE; r++) for (var p = 0; p < 4; p++) hands[p].push(deck.pop());
  var table = [], who = Math.floor(rng() * 4), passes = 0, turns = 0, slowest = 0, slowestHint = 0;
  var seats = hands.map(function () { return E.PERSONAS[Math.floor(rng() * E.PERSONAS.length)]; });
  function done(winner, left) {
    if (winner === -1) {   // 牌堆抽完大家都卡住: 手上分數最少的人贏
      winner = 0;
      for (var i = 1; i < 4; i++) if (E.handPoints(hands[i]) < E.handPoints(hands[winner])) winner = i;
      return { winner: winner, stuck: true, seats: seats, turns: turns, slowest: slowest, slowestHint: slowestHint, left: left };
    }
    return { winner: winner, stuck: false, seats: seats, turns: turns, slowest: slowest, slowestHint: slowestHint, left: left };
  }

  while (turns < 2000) {
    turns++;
    var started = Date.now();
    var rivals = Math.min.apply(null, hands.filter(function (h, i) { return i !== who; }).map(function (h) { return h.length; }));
    var mv = E.botMove({ hand: hands[who], table: table, melded: melded[who], persona: seats[who], pool: deck.length, rivals: rivals }, rng);
    slowest = Math.max(slowest, Date.now() - started);
    if (withHint) {
      started = Date.now();
      var answer = E.hint({ before: table, table: table, hand: hands[who], melded: melded[who] });
      slowestHint = Math.max(slowestHint, Date.now() - started);
      // 變臉版的提示在特殊百搭很多時可能回答 maybe (試不完), 但不能明明有卻說沒有
      if (answer === 'maybe') maybes++;
      asked++;
      check(answer === 'yes' || answer === 'no' || (twist && answer === 'maybe'), 'seed ' + seed + ' 第 ' + turns + ' 手: 回合剛開始, 提示只能是有或沒有');
      check(!mv || answer === 'yes' || (twist && answer === 'maybe'), 'seed ' + seed + ' 第 ' + turns + ' 手: 電腦出得了牌, 提示卻說沒有');
    }
    if (withHint) {
      // 照提示的步驟做完: 有出牌的話整個回合要合規則, 而且每一步之後桌面都成立
      var f = followSteps(table, hands[who], melded[who]);
      if (f.hand.length < hands[who].length) {
        var fv = E.validateTurn({ before: table, after: f.table, hand: hands[who], melded: melded[who] });
        check(fv.ok, 'seed ' + seed + ' 第 ' + turns + ' 手: 照提示的步驟做完不合規則: ' + fv.reason);
      }
      check(f.steps < 60, 'seed ' + seed + ' 第 ' + turns + ' 手: 提示的步驟停不下來');
    }
    if (mv) {
      var v = E.validateTurn({ before: table, after: mv.table, hand: hands[who], melded: melded[who] });
      check(v.ok, 'seed ' + seed + ' 第 ' + turns + ' 手不合規則: ' + v.reason);
      check(v.ok && v.placed.length === mv.placed.length, 'seed ' + seed + ' 出牌張數對不上');
      check(mv.hand.length === hands[who].length - mv.placed.length, 'seed ' + seed + ' 手牌張數對不上');
      table = mv.table; hands[who] = mv.hand; melded[who] = true; passes = 0;
    } else if (deck.length) {
      hands[who].push(deck.pop()); passes = 0;
    } else {
      passes++;
    }
    var all = deck.concat.apply(deck, hands).concat([].concat.apply([], table));
    var uniq = {};
    all.forEach(function (id) { uniq[id] = true; });
    check(all.length === tileCount && Object.keys(uniq).length === tileCount, 'seed ' + seed + ' 牌的總數不對');
    if (!hands[who].length) return done(who, deck.length);
    if (passes >= 4) return done(-1, 0);
    if (failures > 20) return done(-2, deck.length);
    who = (who + 1) % 4;
  }
  check(false, 'seed ' + seed + ' 打了 2000 手還沒結束');
  return done(-2, deck.length);
}

var games = +process.argv[2] || 300;
var HINT_GAMES = 30;   // 前幾局每一手都檢查提示
var maybes = 0, asked = 0;
function playMany(twist, count) {
  var stats = { won: 0, stuck: 0, turns: 0, slowest: 0, slowestHint: 0, left: 0 }, seated = {}, wins = {};
  maybes = 0; asked = 0;
  for (var g = 1; g <= count && failures <= 20; g++) {
    var res = playGame(g, g <= HINT_GAMES, twist);
    if (res.winner < 0) continue;
    if (res.stuck) stats.stuck++; else stats.won++;
    res.seats.forEach(function (ps, i) {
      seated[ps.name] = (seated[ps.name] || 0) + 1;
      if (i === res.winner) wins[ps.name] = (wins[ps.name] || 0) + 1;
    });
    stats.turns += res.turns; stats.left += res.left;
    stats.slowest = Math.max(stats.slowest, res.slowest);
    stats.slowestHint = Math.max(stats.slowestHint, res.slowestHint);
  }
  console.log((twist ? '變臉版 ' : '標準版 ') + count + ' 局: 有人出完 ' + stats.won + ', 牌堆抽完大家都卡住 ' + stats.stuck +
    ', 平均每人 ' + (stats.turns / count / 4).toFixed(1) + ' 回合' +
    ', 結束時牌堆平均剩 ' + (stats.left / count).toFixed(1) + ' 張' +
    ', 最慢的一手 ' + stats.slowest + ' ms' +
    ', 最慢的一次提示 ' + stats.slowestHint + ' ms (前 ' + Math.min(count, HINT_GAMES) + ' 局每一手都問' +
    (twist ? ', ' + asked + ' 次裡有 ' + maybes + ' 次試不完' : '') + ')');
  console.log('各個性的勝率: ' + E.PERSONAS.map(function (ps) {
    return ps.name + ' ' + (100 * (wins[ps.name] || 0) / (seated[ps.name] || 1)).toFixed(0) + '%';
  }).join(', '));
}
playMany(false, games);
playMany(true, games);
console.log(failures ? failures + ' 個檢查沒過' : '全部通過');
process.exit(failures ? 1 : 0);
