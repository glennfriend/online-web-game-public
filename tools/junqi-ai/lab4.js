/*
 * 四人軍棋 / 軍棋 RL 的電腦對手實驗工具(只在電腦上用 Node 跑,不會放進網頁)。
 *
 *   node tools/junqi-ai/lab4.js duel <A> <B> <盤數>    一對一(軍棋 RL 前兩關的棋盤),印出 A 的勝率
 *   node tools/junqi-ai/lab4.js team <A> <B> <盤數>    二對二(直線棋盤),兩個 A 一隊對兩個 B
 *   node tools/junqi-ai/lab4.js rl2 <A> <B> <盤數>     軍棋 RL 的一對二:兩個 A 圍攻一個 B(rl3 是三個 A)
 *
 * 對手的寫法:性格的名字(kid、warrior、keeper、math、fox、master)。
 * 後面加「-」是舊版(不追擊、不合作、不多想一步、不防工兵、不守家),例如 math-。
 * 也可以只關掉幾項:math-hunt、math-team、math-look、math-hunt-look。
 * 用「+設定=值」改某一項設定,例如 math+fear=1.5、kid+hunt=true。
 */
'use strict';
var path = require('path');
var Junqi4 = require(path.join(__dirname, '../../app/junqi4/engine.js'));

function mulberry(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function persona(J, spec) {
  var sets = spec.split('+'), parts = sets[0].split('-'), base = J.PERSONAS[parts[0]], out = {}, k;
  if (!base) throw new Error('沒有這種性格:' + parts[0]);
  for (k in base) out[k] = base[k];
  sets.slice(1).forEach(function (kv) { kv = kv.split('='); out[kv[0]] = kv[1] === 'true' ? true : kv[1] === 'false' ? false : +kv[1]; });
  if (parts.length === 2 && parts[1] === '') { out.hunt = out.team = out.look = out.sap = false; out.fort = 0; return out; }
  parts.slice(1).forEach(function (f) { out[f] = false; });
  return out;
}

function run(mode, specA, specB, games) {
  var J = Junqi4.maps[mode === 'duel' ? 'duel' : 'grid'];
  // rl2、rl3:軍棋 RL 的打法,兩個或三個 A 一隊,圍攻一個 B(B 坐在玩家的位子,不換邊)
  var rl = mode === 'rl2' || mode === 'rl3';
  var seatsA = mode === 'duel' ? [0] : mode === 'rl2' ? [1, 3] : mode === 'rl3' ? [1, 2, 3] : [0, 2];
  var seatsB = mode === 'duel' ? [2] : rl ? [0] : [1, 3];
  Junqi4.setTeams(mode === 'team' ? [0, 1, 0, 1] : [0, 1, 1, 1]);
  var A = persona(J, specA), B = persona(J, specB);
  var win = 0, lose = 0, draw = 0, plies = 0, t0 = Date.now(), moves = 0;
  for (var g = 0; g < games; g++) {
    var rng = mulberry(1000 + g), swap = !rl && g % 2 === 1;      // 單數盤換邊,先後手各半
    var who = [null, null, null, null], lay = [null, null, null, null];
    seatsA.forEach(function (s) { who[s] = swap ? B : A; });
    seatsB.forEach(function (s) { who[s] = swap ? A : B; });
    // LAYA、LAYB=smart:那一邊改用電腦的新陣形(預設是隨機陣形)
    seatsA.concat(seatsB).forEach(function (s) {
      var style = process.env[who[s] === A ? 'LAYA' : 'LAYB'];
      lay[s] = style === 'smart' ? J.smartLayout(s, rng) : J.randomLayout(s, rng, style);
    });
    var seats = seatsA.concat(seatsB).sort();
    var state = J.newGame(lay, seats[(g >> 1) % seats.length]);      // 每兩盤換一個人先走
    while (!state.over && state.plies < 3000) {
      var m = J.chooseMove(state, state.turn, rng, who[state.turn]);
      J.move(state, m.from, m.to);
      moves++;
    }
    plies += state.plies;
    var w = state.over ? state.over.winner : -1;           // winner 是隊伍:0 = seatsA 那一隊
    if (w < 0) draw++;
    else if (rl ? w !== 0 : (w === 0) !== swap) win++;
    else lose++;
  }
  var n = win + lose + draw;
  console.log(specA + ' 對 ' + specB + '(' + mode + ',' + n + ' 盤):勝 ' + win + '、負 ' + lose + '、和 ' + draw +
    ',勝率 ' + (100 * (win + draw / 2) / n).toFixed(1) + '%,平均 ' + Math.round(plies / n) + ' 手,每步 ' + ((Date.now() - t0) / moves).toFixed(2) + ' ms');
}

var a = process.argv.slice(2);
if (a.length < 4) { console.log('用法:node tools/junqi-ai/lab4.js <duel|team> <A> <B> <盤數>'); process.exit(1); }
run(a[0], a[1], a[2], +a[3]);
