/*
 * 數字牌 Rummy 引擎的自我檢查. 用法: node tools/tilerummy/selftest.js [局數]
 *
 * 1. 牌組判定的固定案例.
 * 2. 讓四個電腦互打很多局, 每一步都用 validateTurn 檢查合不合規則, 並確認 106 張牌沒有多也沒有少.
 *    每個座位隨機抽一個個性, 最後列出每個個性的勝率 (四人桌, 實力相當時大約 25%).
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

/* ---------- 2. 電腦互打 ---------- */
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function playGame(seed) {
  var rng = mulberry32(seed);
  var deck = E.shuffledDeck(rng), hands = [[], [], [], []], melded = [false, false, false, false];
  for (var r = 0; r < E.HAND_SIZE; r++) for (var p = 0; p < 4; p++) hands[p].push(deck.pop());
  var table = [], who = Math.floor(rng() * 4), passes = 0, turns = 0, slowest = 0;
  var seats = hands.map(function () { return E.PERSONAS[Math.floor(rng() * E.PERSONAS.length)]; });
  function done(winner, left) {
    if (winner === -1) {   // 牌堆抽完大家都卡住: 手上分數最少的人贏
      winner = 0;
      for (var i = 1; i < 4; i++) if (E.handPoints(hands[i]) < E.handPoints(hands[winner])) winner = i;
      return { winner: winner, stuck: true, seats: seats, turns: turns, slowest: slowest, left: left };
    }
    return { winner: winner, stuck: false, seats: seats, turns: turns, slowest: slowest, left: left };
  }

  while (turns < 2000) {
    turns++;
    var started = Date.now();
    var rivals = Math.min.apply(null, hands.filter(function (h, i) { return i !== who; }).map(function (h) { return h.length; }));
    var mv = E.botMove({ hand: hands[who], table: table, melded: melded[who], persona: seats[who], pool: deck.length, rivals: rivals }, rng);
    slowest = Math.max(slowest, Date.now() - started);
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
    check(all.length === E.TILE_COUNT && Object.keys(uniq).length === E.TILE_COUNT, 'seed ' + seed + ' 牌的總數不對');
    if (!hands[who].length) return done(who, deck.length);
    if (passes >= 4) return done(-1, 0);
    if (failures > 20) return done(-2, deck.length);
    who = (who + 1) % 4;
  }
  check(false, 'seed ' + seed + ' 打了 2000 手還沒結束');
  return done(-2, deck.length);
}

var games = +process.argv[2] || 300;
var stats = { won: 0, stuck: 0, turns: 0, slowest: 0, left: 0 };
var seated = {}, wins = {};
for (var g = 1; g <= games && failures <= 20; g++) {
  var res = playGame(g);
  if (res.winner < 0) continue;
  if (res.stuck) stats.stuck++; else stats.won++;
  res.seats.forEach(function (ps, i) {
    seated[ps.name] = (seated[ps.name] || 0) + 1;
    if (i === res.winner) wins[ps.name] = (wins[ps.name] || 0) + 1;
  });
  stats.turns += res.turns; stats.left += res.left;
  stats.slowest = Math.max(stats.slowest, res.slowest);
}

console.log(games + ' 局: 有人出完 ' + stats.won + ', 牌堆抽完大家都卡住 ' + stats.stuck +
  ', 平均每人 ' + (stats.turns / games / 4).toFixed(1) + ' 回合' +
  ', 結束時牌堆平均剩 ' + (stats.left / games).toFixed(1) + ' 張' +
  ', 最慢的一手 ' + stats.slowest + ' ms');
console.log('各個性的勝率: ' + E.PERSONAS.map(function (ps) {
  return ps.name + ' ' + (100 * (wins[ps.name] || 0) / (seated[ps.name] || 1)).toFixed(0) + '%';
}).join(', '));
console.log(failures ? failures + ' 個檢查沒過' : '全部通過');
process.exit(failures ? 1 : 0);
