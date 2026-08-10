(function () {
"use strict";

/* ================================================================
 * 台球大师 · Pool Master
 * 纯 Canvas 2D 实现，可直接移植为微信/支付宝小游戏
 *
 * 移植要点：
 *   Web              →  微信小游戏               →  支付宝小游戏
 *   getElementById   →  wx.createCanvas()       →  my.createCanvas()
 *   pointerdown/move/up → wx.onTouchStart/Move/End → my.onTouchStart...
 *   localStorage     →  wx.setStorageSync        →  my.setStorageSync
 *   AudioContext     →  wx.createInnerAudioContext → my.createInnerAudioContext
 *   requestAnimationFrame → 兼容(小游戏全局可用)
 *   游戏逻辑(物理/渲染)完全不用改
 * ================================================================ */

// ==================== Canvas ====================
var canvas = document.getElementById("gameCanvas");
var ctx = canvas.getContext("2d");
var W = 960, H = 600;

// ==================== 常量 ====================
var UI_H   = 46;    // 顶部信息栏高度
var FRAME  = 24;    // 木质边框厚度
var CUSH   = 20;    // 库边厚度
var L = FRAME + CUSH;
var R = W - FRAME - CUSH;
var T = UI_H + FRAME + CUSH;
var B = H - FRAME - CUSH;
var CX = (L + R) / 2;
var CY = (T + B) / 2;
var PLAY_W = R - L;
var PLAY_H = B - T;

var BALL_R       = 11.5;
var POCKET_R     = 21;
var FRICTION     = 0.987;
var CUSH_BOUNCE  = 0.72;
var MIN_SPEED    = 0.04;
var MAX_DRAG     = 200;
var MAX_POWER    = 30;
var SUB_STEPS    = 6;

// 袋口(4角+2中) — mouthR 为弧度引力区半径, walls 为该袋口断开的库边
var pockets = [
  { x: L + 2, y: T + 2, r: POCKET_R,        mouthR: POCKET_R * 1.9, side: "corner", walls: ["left", "top"] },
  { x: R - 2, y: T + 2, r: POCKET_R,        mouthR: POCKET_R * 1.9, side: "corner", walls: ["right", "top"] },
  { x: L + 2, y: B - 2, r: POCKET_R,        mouthR: POCKET_R * 1.9, side: "corner", walls: ["left", "bottom"] },
  { x: R - 2, y: B - 2, r: POCKET_R,        mouthR: POCKET_R * 1.9, side: "corner", walls: ["right", "bottom"] },
  { x: CX,    y: T - 2, r: POCKET_R * 0.88, mouthR: POCKET_R * 1.6, side: "side",   walls: ["top"] },
  { x: CX,    y: B + 2, r: POCKET_R * 0.88, mouthR: POCKET_R * 1.6, side: "side",   walls: ["bottom"] }
];

// ==================== 球颜色 ====================
// 16球模式(标准台球)
var BALL_COLORS_16 = [
  "#F8F8F0", // 0 白球
  "#F5D020", // 1 黄
  "#1E5BB8", // 2 蓝
  "#D62828", // 3 红
  "#6A1B9A", // 4 紫
  "#E8590C", // 5 橙
  "#1B7A3D", // 6 绿
  "#7B1F1F", // 7 栗
  "#1A1A1A", // 8 黑
  "#F5D020", // 9  黄条
  "#1E5BB8", // 10 蓝条
  "#D62828", // 11 红条
  "#6A1B9A", // 12 紫条
  "#E8590C", // 13 橙条
  "#1B7A3D", // 14 绿条
  "#7B1F1F"  // 15 栗条
];

// 22球模式: 10纯色(1-10,其中8=黑) + 1纯色过渡(11) + 10条纹(12-21)
// 条纹球配色与 1-10 号纯色一一对应
var BALL_COLORS_22 = [
  "#F8F8F0", // 0  白球 cue
  "#F5D020", // 1  黄  solid
  "#1E5BB8", // 2  蓝  solid
  "#D62828", // 3  红  solid
  "#6A1B9A", // 4  紫  solid
  "#E8590C", // 5  橙  solid
  "#1B7A3D", // 6  绿  solid
  "#7B1F1F", // 7  栗  solid
  "#1A1A1A", // 8  黑  solid
  "#00897B", // 9  青  solid
  "#E91E63", // 10 玫红 solid
  "#7CB342", // 11 亮绿 solid (过渡)
  "#F5D020", // 12 黄   条
  "#1E5BB8", // 13 蓝   条
  "#D62828", // 14 红   条
  "#6A1B9A", // 15 紫   条
  "#E8590C", // 16 橙   条
  "#1B7A3D", // 17 绿   条
  "#7B1F1F", // 18 栗   条
  "#00897B", // 19 青   条
  "#E91E63", // 20 玫红 条
  "#7CB342"  // 21 亮绿 条
];

function getBallColors() {
  return gameMode === 22 ? BALL_COLORS_22 : BALL_COLORS_16;
}

// ==================== Ball ====================
function Ball(x, y, num) {
  this.x = x; this.y = y;
  this.vx = 0; this.vy = 0;
  this.r = BALL_R;
  this.num = num;
  this.color = getBallColors()[num];
  this.stripe = num > (gameMode === 22 ? 11 : 8);
  this.active = true;
  this.pocketing = 0;
}

Ball.prototype.update = function (dt) {
  if (this.pocketing > 0) {
    this.pocketing -= dt;
    this.r = BALL_R * Math.max(0, this.pocketing / 14);
    if (this.pocketing <= 0) { this.active = false; this.r = BALL_R; }
    return;
  }
  this.x += this.vx * dt;
  this.y += this.vy * dt;
  var f = Math.pow(FRICTION, dt);
  this.vx *= f; this.vy *= f;
  if (this.speed() < MIN_SPEED) { this.vx = 0; this.vy = 0; }
};

Ball.prototype.speed = function () {
  return Math.hypot(this.vx, this.vy);
};

// ==================== 状态 ====================
var balls = [];
var cueBall = null;
var state = "start";        // start | aiming | moving | gameover
var gameMode = 16;          // 16 或 22
var totalBalls = 15;        // 彩球总数(不含白球)
var aiming = false;
var px = 0, py = 0;
var sx = 0, sy = 0;
var smoothAngle = null;
var smoothPower = 0;
var shots = 0;
var pocketed = [];
var bestScore = null;
var scratchTimer = 0;
var particles = [];
var hintTimer = 360;
var breakShot = true;

// ==================== 音效(Web Audio) ====================
var audioCtx = null;
function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  }
}
function sfx(freq, dur, type, vol) {
  if (!audioCtx) return;
  var o = audioCtx.createOscillator();
  var g = audioCtx.createGain();
  o.type = type || "sine";
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol || 0.2, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + (dur || 0.1));
  o.connect(g); g.connect(audioCtx.destination);
  o.start(); o.stop(audioCtx.currentTime + (dur || 0.1));
}
function sndHit(power)   { sfx(180 + power * 25, 0.09, "triangle", Math.min(0.35, 0.08 + power * 0.018)); }
function sndClick(inten) { sfx(480 + inten * 120, 0.05, "sine",    Math.min(0.22, 0.04 + inten * 0.03)); }
function sndWall(inten)  { sfx(160, 0.04, "square", Math.min(0.16, 0.03 + inten * 0.02)); }
function sndPocket()     {
  sfx(140, 0.12, "sine", 0.3);
  setTimeout(function () { sfx(90, 0.18, "sine", 0.22); }, 70);
}
function sndWin() {
  [523, 659, 784, 1047].forEach(function (f, i) {
    setTimeout(function () { sfx(f, 0.2, "triangle", 0.25); }, i * 120);
  });
}

// ==================== 初始化 ====================
function loadBestScore() {
  var key = gameMode === 22 ? "poolBest22" : "poolBest16";
  bestScore = parseInt(localStorage.getItem(key) || "0") || null;
}

function saveBestScore() {
  var key = gameMode === 22 ? "poolBest22" : "poolBest16";
  if (!bestScore || shots < bestScore) {
    bestScore = shots;
    localStorage.setItem(key, String(bestScore));
  }
}

function setupGame(mode) {
  gameMode = mode || 16;
  totalBalls = gameMode === 22 ? 21 : 15;
  loadBestScore();

  balls = []; pocketed = []; particles = [];
  shots = 0; scratchTimer = 0; breakShot = true; hintTimer = 360;
  state = "aiming";

  // 白球
  var cueX = gameMode === 22 ? L + PLAY_W * 0.20 : L + PLAY_W * 0.22;
  cueBall = new Ball(cueX, CY, 0);
  balls.push(cueBall);

  // 三角形球架
  var apexX = gameMode === 22 ? L + PLAY_W * 0.66 : L + PLAY_W * 0.72;
  var apexY = CY;
  var sp = BALL_R * 2 + 0.5;
  var dxr = sp * Math.cos(Math.PI / 6);

  if (gameMode === 22) {
    // 22球: 6排三角(1+2+3+4+5+6=21)
    var rack22 = [
      [1],
      [2, 3],
      [4, 5, 6],
      [7, 8, 9, 10],
      [11, 12, 13, 14, 15],
      [16, 17, 18, 19, 20, 21]
    ];
    for (var row = 0; row < 6; row++) {
      for (var col = 0; col <= row; col++) {
        var bx = apexX + row * dxr;
        var by = apexY + (col - row * 0.5) * sp;
        balls.push(new Ball(bx, by, rack22[row][col]));
      }
    }
  } else {
    // 16球: 5排三角(1+2+3+4+5=15), 8号居中
    var rack = [
      [1],
      [9, 2],
      [10, 8, 3],
      [11, 4, 12, 5],
      [6, 13, 7, 14, 15]
    ];
    for (var row = 0; row < 5; row++) {
      for (var col = 0; col <= row; col++) {
        var bx = apexX + row * dxr;
        var by = apexY + (col - row * 0.5) * sp;
        balls.push(new Ball(bx, by, rack[row][col]));
      }
    }
  }
}

// ==================== 输入 ====================
function getCoords(e) {
  var rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (W / rect.width),
    y: (e.clientY - rect.top) * (H / rect.height)
  };
}

// 按钮区域检测
function hitRect(p, x, y, w, h) {
  return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
}

function onDown(e) {
  e.preventDefault();
  ensureAudio();
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();

  var p = getCoords(e);

  // —— 全屏切换按钮(右上角) ——
  if (hitRect(p, W - 40, 6, 32, 34)) {
    toggleFullscreen();
    return;
  }

  // —— 开始界面: 模式选择 ——
  if (state === "start") {
    if (hitRect(p, W / 2 - 155, H / 2 - 20, 140, 80)) {
      setupGame(16);
    } else if (hitRect(p, W / 2 + 15, H / 2 - 20, 140, 80)) {
      setupGame(22);
    }
    return;
  }

  // —— 游戏结束界面 ——
  if (state === "gameover") {
    // 再玩一局
    if (hitRect(p, W / 2 - 80, H / 2 + 20, 160, 36)) {
      setupGame(gameMode);
    }
    // 切换模式
    if (hitRect(p, W / 2 - 80, H / 2 + 68, 160, 36)) {
      state = "start";
    }
    return;
  }

  if (state !== "aiming") return;

  aiming = true;
  sx = p.x; sy = p.y;
  px = p.x; py = p.y;
  smoothAngle = null;
  smoothPower = 0;
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
}

function onMove(e) {
  e.preventDefault();
  if (!aiming) return;
  var p = getCoords(e);
  px = p.x; py = p.y;
}

function onUp(e) {
  e.preventDefault();
  if (!aiming) return;
  aiming = false;

  // 以按下位置为旋转中心: 方向 = 从当前指针指向按下点(拉弓蓄力)
  if (smoothAngle === null) return;
  var power = smoothPower * MAX_POWER;
  cueBall.vx = Math.cos(smoothAngle) * power;
  cueBall.vy = Math.sin(smoothAngle) * power;

  shots++;
  state = "moving";
  hintTimer = 0;
  sndHit(power);

  // 拖拽过程中全屏被退出的话, 静默清理标记
  if (fsLostDuringAim) {
    fsLostDuringAim = false;
  }
}

canvas.addEventListener("pointerdown", onDown);
canvas.addEventListener("pointermove", onMove);
canvas.addEventListener("pointerup", onUp);
canvas.addEventListener("pointercancel", onUp);

// ==================== 物理 ====================
function checkPocket(ball) {
  for (var i = 0; i < pockets.length; i++) {
    var p = pockets[i];
    var dx = p.x - ball.x;
    var dy = p.y - ball.y;
    var dist = Math.hypot(dx, dy);
    if (dist < p.r * 1.15) {
      if (dist < p.r * 0.62) return p;
      var sp = ball.speed();
      if (sp < 0.25) {
        if (dist < p.r * 0.95) return p;
        continue;
      }
      var velComp = (ball.vx * dx + ball.vy * dy) / (dist * sp);
      if (velComp > 0.08) return p;
    }
  }
  return null;
}

function resolveBallCollision(a, b) {
  var dx = b.x - a.x;
  var dy = b.y - a.y;
  var dist = Math.hypot(dx, dy);
  var minDist = a.r + b.r;
  if (dist >= minDist || dist < 0.001) return;

  var nx = dx / dist;
  var ny = dy / dist;
  var overlap = (minDist - dist) / 2;
  a.x -= nx * overlap; a.y -= ny * overlap;
  b.x += nx * overlap; b.y += ny * overlap;

  var dvx = b.vx - a.vx;
  var dvy = b.vy - a.vy;
  var vn = dvx * nx + dvy * ny;
  if (vn >= 0) return;

  var e = 0.94;
  var impulse = vn * (1 + e) / 2;
  a.vx += impulse * nx; a.vy += impulse * ny;
  b.vx -= impulse * nx; b.vy -= impulse * ny;

  var inten = Math.abs(vn);
  if (inten > 0.4) sndClick(Math.min(1, inten / 5));
}

function resolveCushion(ball) {
  var skipLeft = false, skipRight = false, skipTop = false, skipBottom = false;
  for (var i = 0; i < pockets.length; i++) {
    var p = pockets[i];
    if (Math.hypot(p.x - ball.x, p.y - ball.y) < p.mouthR) {
      for (var w = 0; w < p.walls.length; w++) {
        if (p.walls[w] === "left") skipLeft = true;
        if (p.walls[w] === "right") skipRight = true;
        if (p.walls[w] === "top") skipTop = true;
        if (p.walls[w] === "bottom") skipBottom = true;
      }
    }
  }

  var bounced = false; var inten = 0;
  if (!skipLeft   && ball.x - ball.r < L) { ball.x = L + ball.r; if (ball.vx < 0) { inten = Math.abs(ball.vx); ball.vx = -ball.vx * CUSH_BOUNCE; bounced = true; } }
  if (!skipRight  && ball.x + ball.r > R) { ball.x = R - ball.r; if (ball.vx > 0) { inten = Math.abs(ball.vx); ball.vx = -ball.vx * CUSH_BOUNCE; bounced = true; } }
  if (!skipTop    && ball.y - ball.r < T) { ball.y = T + ball.r; if (ball.vy < 0) { inten = Math.abs(ball.vy); ball.vy = -ball.vy * CUSH_BOUNCE; bounced = true; } }
  if (!skipBottom && ball.y + ball.r > B) { ball.y = B - ball.r; if (ball.vy > 0) { inten = Math.abs(ball.vy); ball.vy = -ball.vy * CUSH_BOUNCE; bounced = true; } }
  if (bounced && inten > 0.5) sndWall(inten);
}

function allStopped() {
  for (var i = 0; i < balls.length; i++) {
    if (balls[i].active && balls[i].speed() > 0) return false;
    if (balls[i].pocketing > 0) return false;
  }
  return true;
}

function respawnCueBall() {
  var x = L + PLAY_W * 0.22;
  var y = CY;
  for (var attempt = 0; attempt < 30; attempt++) {
    var ok = true;
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (b === cueBall || !b.active) continue;
      if (Math.hypot(b.x - x, b.y - y) < BALL_R * 2.3) { ok = false; break; }
    }
    if (ok) break;
    y = T + BALL_R * 2 + Math.random() * (PLAY_H - BALL_R * 4);
  }
  cueBall.x = x; cueBall.y = y;
  cueBall.vx = 0; cueBall.vy = 0;
  cueBall.active = true; cueBall.r = BALL_R; cueBall.pocketing = 0;
}

function updatePhysics(dt) {
  var sdt = dt / SUB_STEPS;
  for (var s = 0; s < SUB_STEPS; s++) {
    // 袋口引力
    for (var i = 0; i < balls.length; i++) {
      var ball0 = balls[i];
      if (!ball0.active || ball0.pocketing > 0) continue;
      for (var j = 0; j < pockets.length; j++) {
        var pp = pockets[j];
        var gdx = pp.x - ball0.x;
        var gdy = pp.y - ball0.y;
        var gdist = Math.hypot(gdx, gdy);
        if (gdist < pp.mouthR && gdist > 0.5) {
          var pull = 1 - gdist / pp.mouthR;
          var strength = pull * pull * 0.45;
          ball0.vx += (gdx / gdist) * strength * sdt;
          ball0.vy += (gdy / gdist) * strength * sdt;
        }
      }
    }
    // 移动
    for (var i = 0; i < balls.length; i++) balls[i].update(sdt);
    // 球-球碰撞
    for (var a = 0; a < balls.length; a++) {
      if (!balls[a].active || balls[a].pocketing > 0) continue;
      for (var b = a + 1; b < balls.length; b++) {
        if (!balls[b].active || balls[b].pocketing > 0) continue;
        resolveBallCollision(balls[a], balls[b]);
      }
    }
    // 库边
    for (var i = 0; i < balls.length; i++) {
      if (balls[i].active && balls[i].pocketing <= 0) resolveCushion(balls[i]);
    }
    // 进袋
    for (var i = 0; i < balls.length; i++) {
      var ball = balls[i];
      if (!ball.active || ball.pocketing > 0) continue;
      var pkt = checkPocket(ball);
      if (pkt) {
        ball.pocketing = 14;
        ball.vx *= 0.2; ball.vy *= 0.2;
        if (ball.num === 0) {
          scratchTimer = 150;
        } else {
          pocketed.push(ball.num);
          sndPocket();
          for (var k = 0; k < 10; k++) {
            particles.push({
              x: pkt.x, y: pkt.y,
              vx: (Math.random() - 0.5) * 5,
              vy: (Math.random() - 0.5) * 5,
              life: 25 + Math.random() * 15,
              maxLife: 40,
              color: ball.color,
              size: 2 + Math.random() * 3
            });
          }
        }
      }
    }
  }

  // 粒子
  for (var i = particles.length - 1; i >= 0; i--) {
    var p = particles[i];
    p.x += p.vx; p.y += p.vy;
    p.vx *= 0.92; p.vy *= 0.92;
    p.life--;
    if (p.life <= 0) particles.splice(i, 1);
  }

  // 等待停止
  if (state === "moving" && allStopped()) {
    if (!cueBall.active) {
      respawnCueBall();
      scratchTimer = 120;
      shots++;
    }
    var remaining = 0;
    for (var i = 0; i < balls.length; i++) {
      if (balls[i].active && balls[i].num !== 0) remaining++;
    }
    if (remaining === 0) {
      state = "gameover";
      sndWin();
      saveBestScore();
    } else {
      state = "aiming";
      breakShot = false;
    }
  }
  if (scratchTimer > 0) scratchTimer--;
  if (hintTimer > 0) hintTimer--;
}

// ==================== 瞄准平滑(消除指针抖动) ====================
var AIM_LERP = 0.35;
function updateSmoothAim(dt) {
  if (!aiming) return;
  var dx = sx - px, dy = sy - py;
  var dist = Math.hypot(dx, dy);
  if (dist < 8) return;

  var targetAngle = Math.atan2(dy, dx);
  var targetPower = Math.min(dist / MAX_DRAG, 1);

  if (smoothAngle === null) {
    smoothAngle = targetAngle;
    smoothPower = targetPower;
  } else {
    var diff = targetAngle - smoothAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    var k = 1 - Math.pow(1 - AIM_LERP, dt);
    smoothAngle += diff * k;
    smoothPower += (targetPower - smoothPower) * k;
  }
}

// ==================== 瞄准预测(射线检测) ====================
function predictAim() {
  if (!aiming || smoothAngle === null) return null;
  var dirX = Math.cos(smoothAngle);
  var dirY = Math.sin(smoothAngle);
  var power = smoothPower;

  var ox = cueBall.x, oy = cueBall.y, r = cueBall.r;
  var minT = Infinity, hitType = null, hitX = 0, hitY = 0, hitBall = null;

  for (var i = 0; i < balls.length; i++) {
    var b = balls[i];
    if (!b.active || b === cueBall || b.pocketing > 0) continue;
    var ex = ox - b.x, ey = oy - b.y;
    var combR = r + b.r;
    var bp = ex * dirX + ey * dirY;
    var c = ex * ex + ey * ey - combR * combR;
    var disc = bp * bp - c;
    if (disc >= 0) {
      var t = -bp - Math.sqrt(disc);
      if (t > 0 && t < minT) {
        minT = t; hitType = "ball"; hitBall = b;
        hitX = ox + t * dirX; hitY = oy + t * dirY;
      }
    }
  }
  if (dirX < 0) { var t = (L + r - ox) / dirX; if (t > 0 && t < minT) { minT = t; hitType = "wall"; hitX = ox + t * dirX; hitY = oy + t * dirY; } }
  if (dirX > 0) { var t = (R - r - ox) / dirX; if (t > 0 && t < minT) { minT = t; hitType = "wall"; hitX = ox + t * dirX; hitY = oy + t * dirY; } }
  if (dirY < 0) { var t = (T + r - oy) / dirY; if (t > 0 && t < minT) { minT = t; hitType = "wall"; hitX = ox + t * dirX; hitY = oy + t * dirY; } }
  if (dirY > 0) { var t = (B - r - oy) / dirY; if (t > 0 && t < minT) { minT = t; hitType = "wall"; hitX = ox + t * dirX; hitY = oy + t * dirY; } }

  if (minT === Infinity) return null;
  return { dirX: dirX, dirY: dirY, power: power, hitType: hitType, hitX: hitX, hitY: hitY, hitBall: hitBall };
}

// ==================== 渲染辅助 ====================
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

// ==================== 渲染:球桌 ====================
function drawTable() {
  ctx.fillStyle = "#2a1810";
  ctx.fillRect(0, UI_H, W, H - UI_H);

  var wg = ctx.createLinearGradient(0, UI_H, 0, H);
  wg.addColorStop(0, "#6B4423");
  wg.addColorStop(0.4, "#5C3A1E");
  wg.addColorStop(0.6, "#4A2E16");
  wg.addColorStop(1, "#3D2817");
  ctx.fillStyle = wg;
  ctx.fillRect(3, UI_H + 3, W - 6, H - UI_H - 6);

  ctx.strokeStyle = "rgba(255,200,120,0.15)";
  ctx.lineWidth = 1;
  ctx.strokeRect(5, UI_H + 5, W - 10, H - UI_H - 10);

  var fg = ctx.createRadialGradient(CX, CY, 40, CX, CY, Math.max(PLAY_W, PLAY_H) * 0.65);
  fg.addColorStop(0, "#2E7D32");
  fg.addColorStop(0.55, "#1B6E2A");
  fg.addColorStop(1, "#0A3818");
  ctx.fillStyle = fg;
  ctx.fillRect(L, T, PLAY_W, PLAY_H);

  ctx.fillStyle = "#0A4A18";
  ctx.fillRect(L, T - CUSH, PLAY_W, CUSH);
  ctx.fillRect(L, B, PLAY_W, CUSH);
  ctx.fillRect(L - CUSH, T, CUSH, PLAY_H);
  ctx.fillRect(R, T, CUSH, PLAY_H);

  ctx.fillStyle = "rgba(100,200,100,0.12)";
  ctx.fillRect(L, T - CUSH, PLAY_W, 3);
  ctx.fillRect(L - CUSH, T, 3, PLAY_H);
  ctx.fillStyle = "rgba(0,0,0,0.15)";
  ctx.fillRect(L, B + CUSH - 3, PLAY_W, 3);
  ctx.fillRect(R + CUSH - 3, T, 3, PLAY_H);

  ctx.fillStyle = "#0A3818";
  [[L, T], [R, T], [L, B], [R, B]].forEach(function (c) {
    ctx.beginPath();
    ctx.moveTo(c[0] === L ? L - CUSH : R + CUSH, c[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.lineTo(c[0], c[1] === T ? T - CUSH : B + CUSH);
    ctx.fill();
  });

  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(L + PLAY_W * 0.22, T);
  ctx.lineTo(L + PLAY_W * 0.22, B);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.beginPath();
  ctx.arc(L + PLAY_W * 0.72, CY, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(L + PLAY_W * 0.22, CY, 2.5, 0, Math.PI * 2);
  ctx.fill();
}

// ==================== 渲染:袋口 ====================
function drawPockets() {
  for (var i = 0; i < pockets.length; i++) {
    var p = pockets[i];
    var mg = ctx.createRadialGradient(p.x, p.y, p.r * 0.7, p.x, p.y, p.mouthR);
    mg.addColorStop(0, "rgba(0,0,0,0.45)");
    mg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.mouthR, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r + 3, 0, Math.PI * 2);
    ctx.fillStyle = "#1a0d05";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = "#000";
    ctx.fill();
    var dg = ctx.createRadialGradient(p.x, p.y - 2, 1, p.x, p.y, p.r);
    dg.addColorStop(0, "rgba(40,40,40,0.5)");
    dg.addColorStop(0.6, "rgba(0,0,0,0)");
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ==================== 渲染:球 ====================
function drawBall(b) {
  if (!b.active && b.pocketing <= 0) return;
  var r = b.r;

  if (b.pocketing <= 0) {
    ctx.beginPath();
    ctx.arc(b.x + 1.5, b.y + 2.5, r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(b.x, b.y, r, 0, Math.PI * 2);

  if (b.num === 0) {
    ctx.fillStyle = "#F8F8F0";
    ctx.fill();
  } else if (b.stripe) {
    ctx.fillStyle = "#F8F8F0";
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x - r, b.y - r * 0.52, r * 2, r * 1.04);
    ctx.restore();
  } else {
    ctx.fillStyle = b.color;
    ctx.fill();
  }

  if (b.num > 0 && r > 4) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, r * 0.46, 0, Math.PI * 2);
    ctx.fillStyle = "#F8F8F0";
    ctx.fill();

    ctx.fillStyle = "#1a1a1a";
    ctx.font = "bold " + Math.round(r * 0.62) + "px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(b.num), b.x, b.y + 0.5);
  }

  if (r > 3) {
    var hg = ctx.createRadialGradient(
      b.x - r * 0.35, b.y - r * 0.35, 0,
      b.x - r * 0.35, b.y - r * 0.35, r * 0.85
    );
    hg.addColorStop(0, "rgba(255,255,255,0.45)");
    hg.addColorStop(0.4, "rgba(255,255,255,0.12)");
    hg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  if (r > 3) {
    var eg = ctx.createRadialGradient(b.x, b.y, r * 0.7, b.x, b.y, r);
    eg.addColorStop(0, "rgba(0,0,0,0)");
    eg.addColorStop(1, "rgba(0,0,0,0.25)");
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ==================== 渲染:粒子 ====================
function drawParticles() {
  for (var i = 0; i < particles.length; i++) {
    var p = particles[i];
    var alpha = p.life / p.maxLife;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ==================== 渲染:瞄准+球杆 ====================
function drawAim() {
  if (state !== "aiming" || !aiming) return;
  var pred = predictAim();
  if (!pred) return;

  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 6]);
  ctx.beginPath();
  ctx.moveTo(cueBall.x, cueBall.y);
  ctx.lineTo(pred.hitX, pred.hitY);
  ctx.stroke();
  ctx.setLineDash([]);

  if (pred.hitType === "ball") {
    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(pred.hitX, pred.hitY, BALL_R, 0, Math.PI * 2);
    ctx.stroke();

    var tdx = pred.hitBall.x - pred.hitX;
    var tdy = pred.hitBall.y - pred.hitY;
    var td = Math.hypot(tdx, tdy);
    if (td > 0.5) {
      ctx.strokeStyle = "rgba(255,235,100,0.35)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(pred.hitBall.x, pred.hitBall.y);
      ctx.lineTo(pred.hitBall.x + (tdx / td) * 55, pred.hitBall.y + (tdy / td) * 55);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  var pullback = pred.power * 35 + 12;
  var stickLen = 170;
  var tipX = cueBall.x - pred.dirX * (BALL_R + pullback);
  var tipY = cueBall.y - pred.dirY * (BALL_R + pullback);
  var farX = tipX - pred.dirX * stickLen;
  var farY = tipY - pred.dirY * stickLen;

  ctx.strokeStyle = "rgba(0,0,0,0.25)";
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(tipX + 2, tipY + 3);
  ctx.lineTo(farX + 2, farY + 3);
  ctx.stroke();

  var sg = ctx.createLinearGradient(tipX, tipY, farX, farY);
  sg.addColorStop(0, "#E0B884");
  sg.addColorStop(0.08, "#8B5E3C");
  sg.addColorStop(0.45, "#6B4423");
  sg.addColorStop(1, "#2D1A0A");
  ctx.strokeStyle = sg;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(farX, farY);
  ctx.stroke();

  ctx.fillStyle = "#2196F3";
  ctx.beginPath();
  ctx.arc(tipX, tipY, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#1565C0";
  ctx.lineWidth = 1;
  ctx.stroke();

  drawPowerMeter(pred.power);
}

function drawPowerMeter(power) {
  var mx = 16, my = UI_H + 14, mw = 7, mh = 110;

  roundRect(mx - 2, my - 2, mw + 4, mh + 4, 4);
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fill();

  var fillH = mh * power;
  var grad = ctx.createLinearGradient(0, my + mh, 0, my);
  grad.addColorStop(0, "#4CAF50");
  grad.addColorStop(0.5, "#FFC107");
  grad.addColorStop(1, "#F44336");
  ctx.fillStyle = grad;
  ctx.fillRect(mx, my + mh - fillH, mw, fillH);

  ctx.strokeStyle = "rgba(255,255,255,0.2)";
  ctx.lineWidth = 1;
  for (var i = 1; i < 5; i++) {
    var ty = my + (mh / 5) * i;
    ctx.beginPath();
    ctx.moveTo(mx, ty);
    ctx.lineTo(mx + mw, ty);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.font = "9px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("力度", mx + mw / 2, my + mh + 5);
}

// ==================== 渲染:UI ====================
function drawUI() {
  var ug = ctx.createLinearGradient(0, 0, 0, UI_H);
  ug.addColorStop(0, "#161b22");
  ug.addColorStop(1, "#0d1117");
  ctx.fillStyle = ug;
  ctx.fillRect(0, 0, W, UI_H);

  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(0, UI_H - 1, W, 1);

  ctx.textBaseline = "middle";

  // 击球数
  ctx.fillStyle = "#e0e0e0";
  ctx.font = "bold 15px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("击球 " + shots, 18, UI_H / 2);

  // 已进
  ctx.fillStyle = "#9e9e9e";
  ctx.font = "13px sans-serif";
  ctx.fillText("已进 " + pocketed.length + "/" + totalBalls, 95, UI_H / 2);

  // 已进球小图标
  var colors = getBallColors();
  var iconX = 180;
  var iconSp = totalBalls > 15 ? 14 : 17;
  var iconR  = totalBalls > 15 ? 6 : 7;
  for (var i = 0; i < pocketed.length; i++) {
    var num = pocketed[i];
    var x = iconX + i * iconSp;
    ctx.beginPath();
    ctx.arc(x, UI_H / 2, iconR, 0, Math.PI * 2);
    ctx.fillStyle = colors[num];
    ctx.fill();
    ctx.fillStyle = num > (gameMode === 22 ? 11 : 8) ? "#fff" : "rgba(255,255,255,0.85)";
    ctx.font = "bold " + (iconR - 1) + "px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(num, x, UI_H / 2 + 0.5);
  }

  // 模式标签(居中)
  ctx.fillStyle = "#555";
  ctx.font = "12px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(gameMode === 22 ? "22球挑战" : "16球经典", W / 2, UI_H / 2);

  // 最佳
  if (bestScore) {
    ctx.fillStyle = "#FFC107";
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("最佳 " + bestScore + " 杆", W - 48, UI_H / 2);
  }

  // 全屏图标
  drawFullscreenIcon();
}

function drawFullscreenIcon() {
  var cx = W - 24, cy = UI_H / 2;
  ctx.strokeStyle = isFullscreen ? "rgba(255,193,7,0.8)" : "rgba(255,255,255,0.4)";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  var s = 7;
  ctx.beginPath();
  // 四角括号
  ctx.moveTo(cx - s, cy - s + 2.5); ctx.lineTo(cx - s, cy - s); ctx.lineTo(cx - s + 2.5, cy - s);
  ctx.moveTo(cx + s - 2.5, cy - s); ctx.lineTo(cx + s, cy - s); ctx.lineTo(cx + s, cy - s + 2.5);
  ctx.moveTo(cx + s, cy + s - 2.5); ctx.lineTo(cx + s, cy + s); ctx.lineTo(cx + s - 2.5, cy + s);
  ctx.moveTo(cx - s + 2.5, cy + s); ctx.lineTo(cx - s, cy + s); ctx.lineTo(cx - s, cy + s - 2.5);
  ctx.stroke();

  // 全屏时画一个叉
  if (isFullscreen) {
    ctx.strokeStyle = "rgba(255,193,7,0.5)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 3, cy - 3);
    ctx.lineTo(cx + 3, cy + 3);
    ctx.stroke();
  }
}

// ==================== 渲染:提示/弹窗 ====================
function drawHint() {
  if (hintTimer <= 0 || aiming || state !== "aiming") return;
  var alpha = Math.min(1, hintTimer / 60);
  ctx.globalAlpha = alpha;

  roundRect(W / 2 - 190, H - 48, 380, 30, 8);
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fill();

  ctx.fillStyle = "#fff";
  ctx.font = "13px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("按住向反方向拖拽蓄力, 松手击球(拉得越远力越大)", W / 2, H - 33);

  ctx.globalAlpha = 1;
}

function drawScratch() {
  if (scratchTimer <= 0) return;
  var alpha = Math.min(1, scratchTimer / 30);
  ctx.globalAlpha = alpha;

  roundRect(W / 2 - 80, UI_H + 8, 160, 28, 6);
  ctx.fillStyle = "rgba(244,67,54,0.9)";
  ctx.fill();

  ctx.fillStyle = "#fff";
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("白球进袋! 罚 1 杆", W / 2, UI_H + 22);

  ctx.globalAlpha = 1;
}

// ==================== 渲染:开始界面 ====================
function drawStartScreen() {
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = "#4CAF50";
  ctx.font = "bold 40px sans-serif";
  ctx.fillText("台球大师", W / 2, H / 2 - 110);

  ctx.fillStyle = "#666";
  ctx.font = "16px sans-serif";
  ctx.fillText("Pool Master", W / 2, H / 2 - 75);

  // 模式按钮
  drawModeButton(W / 2 - 155, H / 2 - 20, 140, 80, "16球经典", "15+1 · 5排三角", "#1E5BB8");
  drawModeButton(W / 2 + 15,  H / 2 - 20, 140, 80, "22球挑战", "21+1 · 6排三角", "#6A1B9A");

  ctx.fillStyle = "#555";
  ctx.font = "13px sans-serif";
  ctx.fillText("选择模式开始游戏", W / 2, H / 2 + 90);
}

function drawModeButton(x, y, w, h, title, subtitle, accent) {
  roundRect(x, y, w, h, 12);
  var g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "#1e2a3a");
  g.addColorStop(1, "#162030");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = accent;
  ctx.font = "bold 18px sans-serif";
  ctx.fillText(title, x + w / 2, y + h / 2 - 12);

  ctx.fillStyle = "#888";
  ctx.font = "11px sans-serif";
  ctx.fillText(subtitle, x + w / 2, y + h / 2 + 12);
}

// ==================== 渲染:游戏结束 ====================
function drawGameOver() {
  ctx.fillStyle = "rgba(0,0,0,0.7)";
  ctx.fillRect(0, 0, W, H);

  roundRect(W / 2 - 170, H / 2 - 125, 340, 260, 14);
  var pg = ctx.createLinearGradient(0, H / 2 - 125, 0, H / 2 + 135);
  pg.addColorStop(0, "#1e2a3a");
  pg.addColorStop(1, "#162030");
  ctx.fillStyle = pg;
  ctx.fill();
  ctx.strokeStyle = "rgba(76,175,80,0.4)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = "#4CAF50";
  ctx.font = "bold 30px sans-serif";
  ctx.fillText("\u{1F389} 清台完成!", W / 2, H / 2 - 85);

  ctx.fillStyle = "#fff";
  ctx.font = "22px sans-serif";
  ctx.fillText("总击球数: " + shots + " 杆", W / 2, H / 2 - 43);

  if (bestScore) {
    ctx.fillStyle = shots <= bestScore ? "#4CAF50" : "#FFC107";
    ctx.font = "15px sans-serif";
    var label = shots <= bestScore ? "\u{1F3C6} 新纪录!" : "最佳: " + bestScore + " 杆";
    ctx.fillText(label, W / 2, H / 2 - 11);
  }

  ctx.fillStyle = "#666";
  ctx.font = "11px sans-serif";
  ctx.fillText("(" + (gameMode === 22 ? "22球挑战" : "16球经典") + ")", W / 2, H / 2 + 9);

  // 再玩一局
  roundRect(W / 2 - 80, H / 2 + 20, 160, 36, 10);
  var bg = ctx.createLinearGradient(0, H / 2 + 20, 0, H / 2 + 56);
  bg.addColorStop(0, "#5CBF60");
  bg.addColorStop(1, "#3A9F40");
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = "bold 16px sans-serif";
  ctx.fillText("再玩一局", W / 2, H / 2 + 38);

  // 切换模式
  roundRect(W / 2 - 80, H / 2 + 68, 160, 36, 10);
  ctx.strokeStyle = "rgba(255,255,255,0.25)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.font = "14px sans-serif";
  ctx.fillText("切换模式", W / 2, H / 2 + 86);
}

// ==================== 全屏管理 ====================
var isFullscreen = false;
var fsLostDuringAim = false;   // 拖拽过程中全屏被退出, 静默处理
var fsIsFallback = false;      // 是否使用 CSS 兜底(非原生全屏)

function enterFullscreen() {
  // 策略: canvas 级全屏优先(移动端兼容性最好), 不支持则 CSS 兜底
  var tried = false;

  // 1) 标准 Fullscreen API — canvas 元素
  if (canvas.requestFullscreen) {
    tried = true;
    canvas.requestFullscreen().then(function () {
      fsIsFallback = false;
    }).catch(function () {
      cssFullscreenFallback();
    });
  }
  // 2) webkit 前缀 — canvas
  else if (canvas.webkitRequestFullscreen) {
    tried = true;
    canvas.webkitRequestFullscreen();
    fsIsFallback = false;
    setTimeout(function () {
      if (!isFullscreen) cssFullscreenFallback();
    }, 300);
  }
  // 3) iOS 旧版 — 仅 video 有效, 对 canvas 静默失败
  else if (canvas.webkitEnterFullscreen) {
    tried = true;
    canvas.webkitEnterFullscreen();
    fsIsFallback = false;
    setTimeout(function () {
      if (!isFullscreen) cssFullscreenFallback();
    }, 300);
  }

  // 4) 兜底: documentElement 级
  if (!tried) {
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(function () {
        cssFullscreenFallback();
      });
    } else {
      cssFullscreenFallback();
    }
  }

  // 尝试锁定横屏(需全屏状态下才有效)
  if (screen.orientation && screen.orientation.lock) {
    screen.orientation.lock("landscape").catch(function () {});
  }
}

function cssFullscreenFallback() {
  fsIsFallback = true;
  isFullscreen = true;
  document.body.classList.add("fs-fallback");
}

function exitFullscreen() {
  if (fsIsFallback) {
    fsIsFallback = false;
    isFullscreen = false;
    document.body.classList.remove("fs-fallback");
    return;
  }

  if (document.exitFullscreen) {
    document.exitFullscreen();
  } else if (document.webkitExitFullscreen) {
    document.webkitExitFullscreen();
  }
}

function toggleFullscreen() {
  if (isFullscreen) exitFullscreen();
  else enterFullscreen();
}

function onFsChange() {
  if (fsIsFallback) return; // CSS 兜底模式自己管理状态
  var wasFs = isFullscreen;
  isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement);

  if (wasFs && !isFullscreen) {
    // 全屏被退出: 如果正在瞄准, 标记一下防止中断
    if (aiming) fsLostDuringAim = true;
  } else {
    fsLostDuringAim = false;
  }
}

document.addEventListener("fullscreenchange", onFsChange);
document.addEventListener("webkitfullscreenchange", onFsChange);

// ==================== 主渲染 ====================
function render() {
  ctx.clearRect(0, 0, W, H);

  if (state === "start") {
    // 开始界面也画出球桌做背景
    drawTable();
    drawPockets();
    for (var i = 0; i < balls.length; i++) {
      if (balls[i].pocketing > 0) drawBall(balls[i]);
      if (balls[i].active && balls[i].pocketing <= 0) drawBall(balls[i]);
    }
    drawUI();
    drawStartScreen();
    return;
  }

  drawTable();
  drawPockets();

  for (var i = 0; i < balls.length; i++) {
    if (balls[i].pocketing > 0) drawBall(balls[i]);
  }
  for (var i = 0; i < balls.length; i++) {
    if (balls[i].active && balls[i].pocketing <= 0) drawBall(balls[i]);
  }

  drawParticles();
  drawAim();
  drawUI();
  drawHint();
  drawScratch();

  if (state === "gameover") drawGameOver();
}

// ==================== 游戏循环 ====================
var lastTime = performance.now();
function loop(time) {
  var dt = Math.min((time - lastTime) / 16.67, 2.5);
  lastTime = time;

  if (aiming) updateSmoothAim(dt);
  if (state === "moving") updatePhysics(dt);
  if (state !== "moving") {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.x += p.vx; p.y += p.vy;
      p.vx *= 0.92; p.vy *= 0.92;
      p.life--;
      if (p.life <= 0) particles.splice(i, 1);
    }
    if (scratchTimer > 0) scratchTimer--;
    if (hintTimer > 0) hintTimer--;
  }

  render();
  requestAnimationFrame(loop);
}

// ==================== 启动 ====================
// 迁移旧版最佳成绩
var oldBest = localStorage.getItem("poolBest");
if (oldBest && !localStorage.getItem("poolBest16")) {
  localStorage.setItem("poolBest16", oldBest);
}

gameMode = 16;
setupGame(16);
state = "start"; // 先显示模式选择界面
requestAnimationFrame(loop);

})();
