/* =========================================================
   sketch.js：p5.js 畫布（任何 H5P 題型都能用）
   ---------------------------------------------------------
   H5P → p5.js
     - 換到第幾頁（關卡），標題和動畫就換成第幾段
     - 答對：綠球＋星星；答錯：紅球＋整個畫面閃紅、出現「答錯了」
   p5.js → H5P
     - 點頁籤 → H5P 跳到那一頁（關卡）
     - 下方按鈕：重新作答、顯示答案
   想改每一關的動畫：只要改下面的 GAME_SCENES
   ========================================================= */
const KIND_NAME = { cp: "互動簡報", ib: "互動書", iv: "互動影片", bs: "分支情境", qs: "題組", gm: "遊戲地圖", other: "其他題型" };

/* 遊戲地圖的 8 段動畫，順序和關卡順序相同
   sky 天空色、land 地面色、actors 會動的角色、fx 效果：snow 下雪／rain 下雨／cards 翻牌／sun 太陽 */
const GAME_SCENES = [
  { sky: [205, 232, 250], land: [245, 250, 255], actors: ["🦌", "🦊", "🐇"],        fx: "snow" },   // 1 格陵蘭介紹
  { sky: [170, 210, 240], land: [120, 180, 220], actors: ["🐟", "🐋", "🐟"],        fx: "snow" },   // 2 格陵蘭選擇題
  { sky: [235, 225, 250], land: [205, 190, 235], actors: ["🐧", "🐨", "🐧", "🐨"],  fx: "cards" },  // 3 記憶遊戲
  { sky: [215, 235, 250], land: [150, 200, 130], actors: ["🦅", "🦝", "🐟"],        fx: "sun" },    // 4 北美洲
  { sky: [190, 225, 210], land: [80, 160, 90],   actors: ["🦜", "🐒", "🍌"],        fx: "rain" },   // 5 南美洲
  { sky: [255, 225, 170], land: [225, 180, 90],  actors: ["🦓", "🦒", "🦁"],        fx: "sun" },    // 6 非洲
  { sky: [220, 235, 245], land: [140, 185, 120], actors: ["🐻", "🐼", "🐅"],        fx: "snow" },   // 7 歐亞大陸
  { sky: [255, 215, 185], land: [215, 130, 80],  actors: ["🦘", "🐨", "🦘"],        fx: "sun" }     // 8 澳洲
];

const H = 480;                  // 畫布高度
let info = { kind: "", library: "等待 H5P 載入…", title: "", pages: [] };
let page = { index: -1, total: 0, label: "" };
let time = null;
let balls = [];
let flash = null;               // 答對答錯的閃光 { ok, until, text }
let sceneStart = 0;             // 這一段動畫開始的時間
let pageResult = {};            // 第幾頁 → 'ok' / 'ng'
let tabs = [], buttons = [], tabsBottom = 64;

function setup() {
  const holder = document.getElementById("p5-holder");
  createCanvas(holder.clientWidth || 400, H).parent(holder);
  textFont("sans-serif");

  H5PBridge.on("ready", d => { info = d; });
  H5PBridge.on("page", p => { page = p; sceneStart = millis(); });
  H5PBridge.on("time", t => { time = t; });
  H5PBridge.on("reset", () => { balls = []; pageResult = {}; flash = null; });
  H5PBridge.on("answer", r => {
    if (page.index >= 0) pageResult[page.index] = r.correct ? "ok" : "ng";
    balls.push({ x: random(40, width - 40), y: 190, vy: random(-3, -1), r: 20, ok: r.correct, label: r.correct ? "✔" : "✘" });
    if (balls.length > 20) balls.shift();
    flash = { ok: r.correct, until: millis() + 2000, text: `${r.correct ? "答對了！" : "答錯了"}　${r.score} / ${r.max}` };
  });
}

function windowResized() {
  const holder = document.getElementById("p5-holder");
  resizeCanvas(holder.clientWidth || 400, H);
}

function draw() {
  background(250, 251, 255);
  layoutTabs();
  drawScene();
  drawBalls();
  drawFlash();
  drawHeader();
  drawTabs();
  if (info.kind === "iv") drawTimeline();
  drawScore();
  drawButtons();
}

/* ---------- 標題 ---------- */
function drawHeader() {
  noStroke(); fill(31, 59, 87); rect(0, 0, width, 54);
  textAlign(LEFT, CENTER);
  fill(190, 210, 230); textSize(12);
  const kind = KIND_NAME[info.kind] || info.library;
  text(page.index >= 0 && info.pages.length ? `${kind}　第 ${page.index + 1} / ${info.pages.length} 頁` : kind, 14, 15);
  fill(255); textSize(16);
  text(fitText(page.index >= 0 ? page.label : "還沒有分頁資訊", width - 18), 14, 36);
}

/* ---------- 頁籤：放不下就自動分成兩、三列 ---------- */
function layoutTabs() {
  tabs = [];
  const n = info.pages.length;
  tabsBottom = 64;
  if (!n) return;
  const rows = constrain(ceil(n * 88 / (width - 14)), 1, 3), cols = ceil(n / rows);
  const w = min(130, (width - 14) / cols - 6), h = 32;
  for (let i = 0; i < n; i++)
    tabs.push({ x: 10 + (i % cols) * (w + 6), y: 62 + floor(i / cols) * (h + 6), w, h, i });
  tabsBottom = 62 + rows * (h + 6);
}
function drawTabs() {
  for (const t of tabs) {
    const cur = t.i === page.index, res = pageResult[t.i];
    stroke(cur ? color(31, 59, 87) : 190); strokeWeight(cur ? 2.5 : 1);
    fill(res === "ok" ? color(214, 245, 226) : res === "ng" ? color(255, 224, 228) : cur ? color(255, 240, 200) : 255);
    rect(t.x, t.y, t.w, t.h, 6);
    noStroke(); fill(40); textSize(12); textAlign(CENTER, CENTER);
    text(fitText(`${t.i + 1} ${info.pages[t.i]}`, t.w), t.x + t.w / 2, t.y + t.h / 2);
  }
}

/* ---------- 每一頁自己的動畫 ---------- */
function drawScene() {
  if (page.index < 0) return;
  const top = tabsBottom + 4, floorY = height - 96, t = (millis() - sceneStart) / 1000;
  const intro = constrain(t / 0.8, 0, 1);                      // 換頁時角色從旁邊走進來
  if (info.kind === "gm") {
    const s = GAME_SCENES[page.index % GAME_SCENES.length];
    noStroke(); fill(...s.sky); rect(0, top, width, height - top);
    fill(...s.land); ellipse(width / 2, height + 20, width * 1.7, (height - floorY + 40) * 2);
    drawFx(s.fx, top, floorY, t);
    textAlign(CENTER, CENTER);
    s.actors.forEach((a, i) => {
      const gap = width / (s.actors.length + 1);
      const x = lerp(-60, gap * (i + 1), intro) + sin(t * 1.2 + i * 2) * 10;
      const y = floorY - 10 - abs(sin(t * 2.4 + i)) * 24;
      if (s.fx === "cards") {
        const turn = cos(t * 1.5 + i * 0.8), cw = 56 * abs(turn);          // 翻牌：寬度縮小再放大
        stroke(150); strokeWeight(1); fill(turn > 0 ? 255 : color(130, 110, 190));
        rect(gap * (i + 1) - cw / 2, floorY - 80, cw, 74, 6); noStroke();
        if (turn > 0.35) { fill(0); textSize(34 * turn); text(a, gap * (i + 1), floorY - 42); }
      } else { fill(0); textSize(44); text(a, x, y); }
    });
  } else {
    // 其他題型：第幾頁就有幾顆圓點繞圈，顏色跟著頁數換
    const n = page.index + 1, cx = width / 2, cy = (top + floorY) / 2;
    push(); colorMode(HSB, 360, 100, 100); noStroke();
    for (let i = 0; i < min(n, 24); i++) {
      const a = t * 0.6 + TWO_PI * i / min(n, 24);
      fill((page.index * 47 + i * 8) % 360, 45, 92);
      circle(cx + cos(a) * 80 * intro, cy + sin(a) * 60 * intro, 24);
    }
    pop();
  }
}
function drawFx(fx, top, floorY, t) {
  const range = height - top;
  if (fx === "snow") { noStroke(); fill(255); for (let i = 0; i < 40; i++) circle((i * 67 + sin(t + i) * 12) % width, top + (i * 41 + t * 30) % range, 4 + i % 3); }
  if (fx === "rain") { stroke(120, 160, 210); strokeWeight(1.5); for (let i = 0; i < 40; i++) { const x = (i * 53) % width, y = top + (i * 37 + t * 260) % range; line(x, y, x - 3, y + 12); } noStroke(); }
  if (fx === "sun")  { noStroke(); fill(255, 205, 80, 90); circle(60, top + 55, 70 + sin(t * 2) * 8); fill(255, 195, 60); circle(60, top + 55, 48); }
}

/* ---------- 答對、答錯的效果 ---------- */
function drawFlash() {
  if (!flash || millis() > flash.until) return;
  const left = (flash.until - millis()) / 2000, top = tabsBottom + 4;
  noStroke();
  fill(flash.ok ? color(60, 190, 110, 90 * left) : color(230, 40, 60, 170 * left));
  rect(0, top, width, height - top);
  const shake = flash.ok ? 0 : sin(millis() / 25) * 8 * left;      // 答錯：左右晃動
  fill(flash.ok ? color(30, 140, 75) : color(205, 30, 50));
  rect(width / 2 - 95 + shake, top + 14, 190, 40, 20);
  fill(255); textSize(18); textAlign(CENTER, CENTER); text(flash.text, width / 2 + shake, top + 35);
  if (flash.ok) for (let i = 0; i < 10; i++) {                     // 答對：星星往外飛
    const a = TWO_PI * i / 10, d = (1 - left) * 150;
    fill(255, 190, 40, 255 * left); textSize(20); text("★", width / 2 + cos(a) * d, top + 110 + sin(a) * d * 0.6);
  }
}
function drawBalls() {
  for (const b of balls) {
    b.vy += 0.25; b.y += b.vy;
    const floor = height - 62;
    if (b.y > floor - b.r) { b.y = floor - b.r; b.vy *= -0.55; }
    b.x = constrain(b.x, b.r, width - b.r);
    noStroke(); fill(b.ok ? color(46, 170, 100) : color(230, 70, 90));
    circle(b.x, b.y, b.r * 2);
    fill(255); textSize(16); textAlign(CENTER, CENTER); text(b.label, b.x, b.y + 1);
  }
}

function drawTimeline() {
  if (!time || !time.duration) return;
  const x = 14, y = tabsBottom + 6, w = width - 28;
  noStroke(); fill(225); rect(x, y, w, 8, 4);
  fill(79, 209, 197); rect(x, y, w * time.now / time.duration, 8, 4);
  fill(90); textSize(11); textAlign(RIGHT, TOP);
  text(`${time.now.toFixed(1)} / ${time.duration.toFixed(0)} 秒`, x + w, y + 12);
}

function drawScore() {
  const s = H5PBridge.score();
  const d = 62, cx = width - 50, cy = tabsBottom + 100;
  noStroke(); fill(255, 255, 255, 225); circle(cx, cy, d + 22);
  noFill(); stroke(230); strokeWeight(8); circle(cx, cy, d);
  if (s.max && s.score) { stroke(255, 176, 32); arc(cx, cy, d, d, -HALF_PI, -HALF_PI + TWO_PI * s.score / s.max); }
  noStroke(); fill(40); textAlign(CENTER, CENTER); textSize(15); text(`${s.score}/${s.max}`, cx, cy - 4);
  textSize(10); fill(110); text("得分", cx, cy + 12);
}

/* ---------- p5.js → H5P ---------- */
function drawButtons() {
  buttons = [
    { label: "重新作答", fn: () => H5PBridge.reset() },
    { label: "顯示答案", fn: () => H5PBridge.showSolutions() }
  ];
  buttons.forEach((b, i) => {
    b.x = 14 + i * 110; b.y = height - 48; b.w = 100; b.h = 36;
    noStroke(); fill(inside(b) ? color(45, 85, 125) : color(31, 59, 87)); rect(b.x, b.y, b.w, b.h, 8);
    fill(255); textSize(14); textAlign(CENTER, CENTER); text(b.label, b.x + b.w / 2, b.y + b.h / 2);
  });
}
function mousePressed() {
  for (const t of tabs) if (inside(t)) { H5PBridge.goTo(t.i); return; }
  for (const b of buttons) if (inside(b)) { b.fn(); return; }
}
const inside = r => mouseX > r.x && mouseX < r.x + r.w && mouseY > r.y && mouseY < r.y + r.h;

function fitText(s, w) {
  s = String(s || "");
  if (textWidth(s) <= w - 10) return s;
  while (s.length > 1 && textWidth(s + "…") > w - 10) s = s.slice(0, -1);
  return s + "…";
}
