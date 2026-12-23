# online-web-game-public

可離線玩的網頁小遊戲,純 HTML + JavaScript,不需要安裝或建置。

## 遊戲

**[▶ 開始玩](https://glennfriend.github.io/online-web-game-public/)**

- [數迴 Slitherlink](https://glennfriend.github.io/online-web-game-public/app/slitherlink/) — 3×3 ~ 9×9,簡單 / 中等 / 困難,每題唯一解。
- [造橋 Hashiwokakero](https://glennfriend.github.io/online-web-game-public/app/hashi/) — 5×5 ~ 9×9,簡單 / 中等 / 困難,每題唯一解。
- [猜數字 1A2B](https://glennfriend.github.io/online-web-game-public/app/1a2b/) — 3 ~ 5 位不重複數字。
- [德州撲克 Texas Hold'em](https://glennfriend.github.io/online-web-game-public/app/holdem/) — 對戰 3 個電腦對手,純遊戲籌碼。
- [軍棋](https://glennfriend.github.io/online-web-game-public/app/junqi/) — 陸軍棋布陣暗棋,和電腦對戰。三種模式:二人、四人(四國軍棋 2 對 2)、Roguelike(一個人一關一關打下去,打到輸為止,每關前三選一拿卡片)。
- [圍牆棋](https://glennfriend.github.io/online-web-game-public/app/walls/) — 走棋、蓋牆、圍地盤。2 ~ 4 人,和電腦對戰,可選破牆道具。
- [骰子占地](https://glennfriend.github.io/online-web-game-public/app/dice/) — 擲骰子搶地盤:用骰子多的區域進攻鄰居,占領整張地圖。2 ~ 6 人,和電腦對戰,每局地圖隨機。
- [消珠RL](https://glennfriend.github.io/online-web-game-public/app/match3/) — 光暗火水木心三消,6×5 版面,一局 20 關、每關 20 回合,過關可三選一拿卡片。
- [磚牌 Tile Rummy](https://glennfriend.github.io/online-web-game-public/app/tilerummy/) — 數字牌湊順子和同數組, 第一次出牌要 30 分, 之後可以重組桌上所有的牌. 和 3 個電腦對戰, 先出完的人贏. 對手每局從 6 種個性抽 3 個, 名字就是打法. 引擎自我檢查 (也會列出各個性的勝率): `node tools/tilerummy/selftest.js`.

## 怎麼玩

- 線上:<https://glennfriend.github.io/online-web-game-public/>(點上面的遊戲名稱也會直接開啟)。
- 離線(網址):用上面的網址開過一次之後,所有遊戲會存在裝置上,之後沒有網路也能用同一個網址開啟。
- 離線(檔案):下載後直接用瀏覽器開 `app/index.html`。

新增遊戲或檔案時,要把路徑加進 `sw.js` 的 `FILES` 並把 `VERSION` 加一,離線快取才會包含它。

## 軍棋的棋子圖示

圖示是一張合成圖 `app/junqi/icons.png`(12 欄 × 2 列,上列給淺色棋面、下列給深色棋面),遊戲用 CSS 取其中一格。要換圖示:

1. 準備一張透明背景、12 個圖示橫排的 PNG,順序為:司令 軍長 師長 旅長 團長 營長 連長 排長 工兵 炸彈 地雷 軍旗。
2. 執行 `node tools/make-junqi-sprite.js 來源.png app/junqi/icons.png`(彩色圖示加 `--color`)。

Node 只在製作合成圖時需要。
