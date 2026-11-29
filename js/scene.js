/* =========================================================================
   scene.js — KMD 사무실 디지털 액자 장면 애니메이션 (v3 · 실사감 전면 개선)
   iPad mini 2 / iOS 12.5.7 Safari 대응: 엄격한 ES5 (var, function, for)

   레이어(아래 → 위)
     #bg      office.jpg 원본
     #plate   창 영역에서 앞쪽 나무만 지운 배경(window-plate.jpg)
     #trees   나무 레이어(window-trees.png)를 가로 띠로 잘라 바람만큼 휘어 그림
     #weather 비·눈·강풍 (깊이별 3~4겹 + 유리에 맺힌 물방울)
     #front   창틀·소품(원본에서 유리만 뚫은 정지 캔버스) — 매 프레임 마스킹 불필요
     #lp      턴테이블 LP: 느긋한 18rpm 라벨 회전 + 일렁이는 빛 반사
     #fx      실내 온기 + 머그잔 김

   하나의 바람 세기(windF)가 빗줄기 기울기·눈발 쏠림·나뭇잎 속도·나무 휨을
   함께 움직인다. 돌풍은 오른쪽 → 왼쪽으로 지나가며 나무마다 시차를 둔다.
   ========================================================================= */
var KMDScene = (function () {
  'use strict';

  /* ---- 원본 그림 좌표계 (assets/office.jpg = 1448 x 1086) ---- */
  var ART_W = 1448;
  var ART_H = 1086;

  /* 창유리 영역 (마스크·나무 레이어와 동일한 좌표) */
  var PANE = { x: 452, y: 0, w: 996, h: 700 };

  /* 머그잔 (폴 바셋) — 커피 표면 중심 */
  var MUG = { cx: 1299, cy: 721 };

  /* LP 레코드 — #lp 캔버스가 덮는 영역과 원판·라벨 타원 */
  var LPBOX = { x: 0, y: 700, w: 340, h: 120 };
  var LP = { cx: 141, cy: 764, r: 164, k: 0.232 };      /* k = 세로/가로 납작비 */
  var LABEL = { cx: 141, cy: 762, r: 58, k: 0.226 };
  var LP_SPEED = 18 / 60 * Math.PI * 2;                 /* 실제(33⅓rpm)보다 느긋한 18rpm (약 108°/초) */

  var CYCLE_SEC = 45;      /* 자동 순환 주기 */
  var FADE_SEC = 3.2;      /* 전환 크로스페이드 길이 */
  var TILE = 512;          /* 먼 겹 비·눈 타일 한 변 */

  /* 흔들리는 나무 묶음 (창 영역 좌표). delay = 돌풍이 닿는 시차(초) */
  var TREES = [
    { x0: 790, x1: 996, y0: 0, y1: 472, top: 0, pivot: 472, p: 1.6, amp: 7.8, delay: 0.0, w: 1.55, ph: 0.4, edgeR: true },
    { x0: 340, x1: 832, y0: 436, y1: 700, top: 440, pivot: 724, p: 1.25, amp: 3.4, delay: 0.5, w: 2.15, ph: 2.1, edgeR: false },
    { x0: 0, x1: 382, y0: 0, y1: 472, top: 0, pivot: 472, p: 1.6, amp: 7.4, delay: 1.0, w: 1.32, ph: 4.0, edgeR: false }
  ];

  /* ---------------------------------------------------------------- 상태 */
  var fx = null, fxc = null;          /* 실내 온기·김 */
  var wx = null, wxc = null;          /* 날씨 */
  var tr = null, trc = null;          /* 나무 */
  var lp = null, lpc = null;          /* LP */
  var frontEl = null, plateEl = null, bgEl = null;
  var maskImg = null, treeImg = null;
  var treeCv = null;                  /* 백버퍼 해상도로 미리 줄여 둔 나무 레이어 */
  var bgReady = false, maskReady = false, frontReady = false;
  var treeReady = false, plateReady = false;

  /* 미리 그려 두는 스프라이트 */
  var sprRainL = null, sprRainD = null, tileRainFar = null, tileRainMid = null;
  var sprDrop = null, sprTrail = null;
  var sprFlake = [], sprSoft = null, sprBokeh = null, tileSnow = null;
  var sprMist = null, sprSpeckL = null, sprSpeckD = null, leafCvs = [], leafSoftCvs = [];
  var sprWarm = null, sprSteam = [];
  var grooveCv = null, glintCv = null, labelCv = null;

  var sFX = 1, sWX = 1, sTR = 1, sLP = 1;
  var paused = false;
  var rafId = 0;
  var lastFrame = 0;
  var timeSec = 0;
  var lpAngle = 0;
  var frameNo = 0;

  var modeUser = 'auto';   /* auto | rain | snow | wind */
  var curMode = 'rain';
  var nextMode = 'snow';
  var cycleT = 0;
  var switching = false;
  var fadeT = 0;

  /* 바람 */
  var windLevel = 0.5;     /* 날씨별 기본 세기(천천히 따라감) */
  var windF = 0.3;         /* 지금 이 순간의 바람 세기(돌풍 포함) */

  /* 파티클 */
  var rainMid = [], rainNear = [], gdrops = [], runners = [], mist = [];
  var rainOff = [0, 0];
  var snowMid = [], snowNear = [], snowClose = [];
  var snowOff = [0, 0, 0, 0];
  var wisps = [], specks = [], leaves = [];
  var steam = [];

  var warmNow = 1.06;

  /* 자동 품질 조절 (A7 이 버거울 때 밀도를 낮춘다) */
  var PERF_STEPS = [1.0, 0.78, 0.60, 0.46];
  var perfLv = 0, perfAvg = 0.033, perfFrames = 0;

  /* ------------------------------------------------------------ 유틸 ES5 */
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function nowMs() {
    return (window.performance && window.performance.now) ? window.performance.now() : new Date().getTime();
  }

  function mkCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function makeBlob(size, stops) {
    var cv = mkCanvas(size, size);
    var c = cv.getContext('2d');
    var r = size / 2;
    var g = c.createRadialGradient(r, r, 0, r, r, r);
    var i;
    for (i = 0; i < stops.length; i++) {
      g.addColorStop(stops[i][0], stops[i][1]);
    }
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return cv;
  }

  /* 부드러운 점 하나를 타일에 찍되, 가장자리를 넘으면 반대편에 이어 찍는다 */
  function stamp(c, spr, x, y, w, h, T) {
    var i, j;
    for (i = -1; i <= 0; i++) {
      for (j = -1; j <= 0; j++) {
        c.drawImage(spr, x + i * T, y + j * T, w, h);
      }
    }
  }

  /* ------------------------------------------------------------ 스프라이트 */
  /* 빗줄기: 위(꼬리)는 사라지고 아래(머리)가 밝은, 가장자리가 흐린 세로 줄 */
  function makeRainStreak(cr) {
    var W = 16, H = 128;
    var cv = mkCanvas(W, H);
    var c = cv.getContext('2d');
    var g = c.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(' + cr + ',0)');
    g.addColorStop(0.5, 'rgba(' + cr + ',1)');
    g.addColorStop(1, 'rgba(' + cr + ',0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'destination-in';
    g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.9, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    return cv;
  }

  /* 먼 겹 비: 가는 빗줄기 수백 개를 한 장에 미리 그린 이음매 없는 타일 */
  function makeRainTile(n, lenA, lenB, wA, wB, aA, aB) {
    var cv = mkCanvas(TILE, TILE);
    var c = cv.getContext('2d');
    var i, len, w;
    for (i = 0; i < n; i++) {
      len = rnd(lenA, lenB);
      w = rnd(wA, wB) * 3.2;
      c.globalAlpha = rnd(aA, aB);
      stamp(c, Math.random() < 0.24 ? sprRainD : sprRainL, rnd(0, TILE), rnd(0, TILE), w, len, TILE);
    }
    return cv;
  }

  /* 유리에 맺힌 물방울: 렌즈처럼 위는 어둡고 아래에 하늘빛이 맺힌다 */
  function makeDrop() {
    var S = 48, r = 19;
    var cv = mkCanvas(S, S);
    var c = cv.getContext('2d');
    var g;
    c.translate(S / 2, S / 2);
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.closePath();
    c.save();
    c.clip();
    g = c.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, 'rgba(14,22,34,0.62)');
    g.addColorStop(0.45, 'rgba(60,76,96,0.20)');
    g.addColorStop(0.72, 'rgba(214,226,240,0.34)');
    g.addColorStop(1, 'rgba(255,255,255,0.86)');
    c.fillStyle = g;
    c.fillRect(-r, -r, r * 2, r * 2);
    g = c.createRadialGradient(-r * 0.3, -r * 0.42, 0, -r * 0.3, -r * 0.42, r * 0.42);
    g.addColorStop(0, 'rgba(255,255,255,0.75)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(-r, -r, r * 2, r * 2);
    c.restore();
    c.lineWidth = 1.6;
    c.strokeStyle = 'rgba(8,14,24,0.16)';
    c.stroke();
    return cv;
  }

  /* 물방울이 흘러내린 자국 */
  function makeTrail() {
    var W = 16, H = 128;
    var cv = mkCanvas(W, H);
    var c = cv.getContext('2d');
    var g = c.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(10,18,30,0)');
    g.addColorStop(0.28, 'rgba(10,18,30,0.34)');
    g.addColorStop(0.5, 'rgba(232,240,250,0.62)');
    g.addColorStop(0.72, 'rgba(10,18,30,0.30)');
    g.addColorStop(1, 'rgba(10,18,30,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'destination-in';
    g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    return cv;
  }

  /* 눈송이: 동그란 점이 아니라 몇 덩이가 뭉친 불규칙한 송이 */
  function makeFlake(n, spread) {
    var S = 64;
    var cv = mkCanvas(S, S);
    var c = cv.getContext('2d');
    var core = makeBlob(32, [
      [0, 'rgba(255,255,255,1)'],
      [0.45, 'rgba(255,255,255,0.72)'],
      [1, 'rgba(244,249,255,0)']
    ]);
    var i, a, d, r;
    c.drawImage(core, 12, 12, 40, 40);
    for (i = 0; i < n; i++) {
      a = rnd(0, 6.28);
      d = rnd(spread * 0.4, spread);
      r = rnd(9, 15);
      c.globalAlpha = rnd(0.55, 0.9);
      c.drawImage(core, 32 + Math.cos(a) * d - r, 32 + Math.sin(a) * d - r, r * 2, r * 2);
    }
    return cv;
  }

  function makeSnowTile() {
    var cv = mkCanvas(TILE, TILE);
    var c = cv.getContext('2d');
    var dot = makeBlob(32, [
      [0, 'rgba(255,255,255,1)'],
      [0.5, 'rgba(255,255,255,0.55)'],
      [1, 'rgba(244,249,255,0)']
    ]);
    var i, r;
    for (i = 0; i < 400; i++) {
      r = rnd(1.8, 4.6);
      c.globalAlpha = rnd(0.5, 1);
      stamp(c, dot, rnd(0, TILE), rnd(0, TILE), r * 2, r * 2, TILE);
    }
    return cv;
  }

  /* 바람에 날리는 티끌·솔잎: 진행 방향으로 번진 짧은 줄 */
  function makeSpeck(cr) {
    var W = 64, H = 16;
    var cv = mkCanvas(W, H);
    var c = cv.getContext('2d');
    var g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(' + cr + ',0)');
    g.addColorStop(0.5, 'rgba(' + cr + ',1)');
    g.addColorStop(1, 'rgba(' + cr + ',0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'destination-in';
    g = c.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.3, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    return cv;
  }

  function makeLeaf(col) {
    var S = 32, r = 14;
    var cv = mkCanvas(S, S);
    var c = cv.getContext('2d');
    c.translate(S / 2, S / 2);
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(0, -r);
    c.quadraticCurveTo(r * 0.95, -r * 0.2, 0, r);
    c.quadraticCurveTo(-r * 0.95, -r * 0.2, 0, -r);
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.22)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, -r * 0.75);
    c.lineTo(0, r * 0.75);
    c.stroke();
    return cv;
  }

  /* 가까운(초점 밖) 나뭇잎: 작게 줄였다 키워 흐리게 */
  function makeSoft(src) {
    var small = mkCanvas(8, 8);
    var cv = mkCanvas(32, 32);
    small.getContext('2d').drawImage(src, 0, 0, 8, 8);
    cv.getContext('2d').drawImage(small, 0, 0, 32, 32);
    return cv;
  }

  /* 김: 여러 덩이가 겹친 불규칙한 연기 뭉치 */
  function makeSteam(n, tall) {
    var S = 128;
    var cv = mkCanvas(S, S);
    var c = cv.getContext('2d');
    var puff = makeBlob(64, [
      [0, 'rgba(255,252,246,0.9)'],
      [0.4, 'rgba(255,251,244,0.42)'],
      [1, 'rgba(252,248,240,0)']
    ]);
    var i, x, y, r;
    for (i = 0; i < n; i++) {
      x = 64 + rnd(-22, 22);
      y = 64 + rnd(-22, 22) * tall;
      r = rnd(20, 38);
      c.globalAlpha = rnd(0.35, 0.7);
      c.drawImage(puff, x - r, y - r * tall, r * 2, r * 2 * tall);
    }
    return cv;
  }

  function buildSprites() {
    var i;
    var cols = ['#c98b3c', '#a9743a', '#8d7a3e', '#b5642c', '#6f7f45', '#8a552a', '#59663a'];

    sprRainL = makeRainStreak('226,236,250');
    sprRainD = makeRainStreak('38,50,70');
    tileRainFar = makeRainTile(460, 12, 30, 0.45, 0.75, 0.22, 0.55);
    tileRainMid = makeRainTile(190, 26, 62, 0.6, 1.0, 0.24, 0.58);
    sprDrop = makeDrop();
    sprTrail = makeTrail();

    sprFlake = [makeFlake(0, 0), makeFlake(3, 9), makeFlake(5, 12)];
    sprSoft = makeBlob(64, [
      [0, 'rgba(255,255,255,0.95)'],
      [0.35, 'rgba(255,255,255,0.60)'],
      [0.75, 'rgba(248,251,255,0.16)'],
      [1, 'rgba(244,249,255,0)']
    ]);
    sprBokeh = makeBlob(64, [
      [0, 'rgba(255,255,255,0.70)'],
      [0.62, 'rgba(252,254,255,0.62)'],
      [0.84, 'rgba(246,250,255,0.22)'],
      [1, 'rgba(240,247,255,0)']
    ]);
    tileSnow = makeSnowTile();

    sprMist = makeBlob(128, [
      [0, 'rgba(206,218,232,1)'],
      [0.55, 'rgba(206,218,232,0.42)'],
      [1, 'rgba(206,218,232,0)']
    ]);
    sprSpeckL = makeSpeck('232,238,246');
    sprSpeckD = makeSpeck('52,44,30');
    leafCvs = [];
    leafSoftCvs = [];
    for (i = 0; i < cols.length; i++) {
      leafCvs.push(makeLeaf(cols[i]));
      leafSoftCvs.push(makeSoft(leafCvs[i]));
    }

    sprWarm = makeBlob(128, [
      [0, 'rgba(255,214,158,1)'],
      [0.40, 'rgba(255,198,136,0.50)'],
      [1, 'rgba(255,182,112,0)']
    ]);
    sprSteam = [makeSteam(7, 1.0), makeSteam(8, 1.25), makeSteam(6, 1.45)];
  }

  /* ------------------------------------------------------------ 파티클 준비 */
  function newRain(near, anyY) {
    var p = {
      x: rnd(-190, PANE.w + 190),
      y: anyY ? rnd(-200, PANE.h) : rnd(-320, -40),
      on: true
    };
    if (near) {
      p.l = rnd(110, 230);
      p.w = rnd(1.1, 1.9);
      p.v = rnd(1700, 2400);
      p.a = rnd(0.10, 0.22);
      p.dk = Math.random() < 0.3;
    } else {
      p.l = rnd(36, 90);
      p.w = rnd(0.6, 1.05);
      p.v = rnd(1050, 1550);
      p.a = rnd(0.30, 0.62);
      p.dk = Math.random() < 0.24;
    }
    return p;
  }

  function newGlassDrop(age) {
    return {
      x: rnd(6, PANE.w - 6), y: rnd(6, PANE.h - 20),
      r: Math.random() < 0.85 ? rnd(1.2, 2.6) : rnd(2.6, 4.4),
      sq: rnd(0.95, 1.3),
      age: age, life: rnd(7, 24), a: rnd(0.35, 0.7), on: true
    };
  }

  function resetRunner(p, first) {
    p.x = rnd(20, PANE.w - 20);
    p.y = first ? rnd(0, PANE.h * 0.8) : rnd(-20, PANE.h * 0.45);
    p.y0 = p.y;
    p.r = rnd(2.2, 3.8);
    p.v = rnd(70, 190);
    p.f = rnd(0.7, 1.6);
    p.ph = rnd(0, 6.28);
    p.wait = first ? rnd(0, 5) : rnd(0.5, 7);
  }

  function newFlake(layer, anyY) {
    var p = { x: rnd(-60, PANE.w + 60), y: anyY ? rnd(-60, PANE.h + 20) : rnd(-90, -12), ph: rnd(0, 6.28), on: true };
    if (layer === 0) {
      p.r = rnd(1.9, 4.2); p.v = rnd(44, 86); p.sw = rnd(10, 30); p.a = rnd(0.55, 0.96);
      p.k = (Math.random() * 3) | 0;
    } else if (layer === 1) {
      p.r = rnd(4.4, 9.5); p.v = rnd(92, 150); p.sw = rnd(18, 46); p.a = rnd(0.55, 0.92);
    } else {
      p.r = rnd(11, 25); p.v = rnd(170, 265); p.sw = rnd(30, 70); p.a = rnd(0.16, 0.30);
    }
    p.wf = rnd(0.5, 1.3);
    return p;
  }

  function resetLeaf(p, anyX) {
    var z = Math.random();
    z = z * z;                                /* 대부분 멀고 작게, 가끔 크게 */
    p.z = z;
    p.x = anyX ? rnd(-30, PANE.w + 40) : PANE.w + rnd(20, 260);
    p.y = rnd(-60, PANE.h * 0.86);
    p.r = 3.2 + z * 11.5;
    p.v = 0.45 + z * 0.8 + rnd(0, 0.2);
    p.rot = rnd(0, 6.28);
    p.spin = rnd(-9, 9);
    p.flip = rnd(0, 6.28);
    p.fs = rnd(3, 10);
    p.ph = rnd(0, 6.28);
    p.ci = (Math.random() * 7) | 0;
    p.a = z > 0.6 ? rnd(0.45, 0.7) : rnd(0.7, 0.95);
  }

  function newSteam(t) {
    var p = {
      life: rnd(4.4, 7.6),
      x0: rnd(-44, 44),
      y0: rnd(-4, 5),
      rise: rnd(40, 68),
      r: rnd(13, 22),
      grow: rnd(44, 80),
      a: rnd(0.32, 0.54),
      ph: rnd(0, 6.28),
      k: (Math.random() * 3) | 0,
      drift: rnd(-22, 8)
    };
    p.age = t * p.life;
    return p;
  }

  function seedAll() {
    var i, p;

    rainMid = [];
    for (i = 0; i < 230; i++) { rainMid.push(newRain(false, true)); }
    rainNear = [];
    for (i = 0; i < 36; i++) { rainNear.push(newRain(true, true)); }
    gdrops = [];
    for (i = 0; i < 70; i++) { p = newGlassDrop(0); p.age = rnd(0, p.life); gdrops.push(p); }
    runners = [];
    for (i = 0; i < 10; i++) { p = { on: true }; resetRunner(p, true); runners.push(p); }
    mist = [];
    for (i = 0; i < 9; i++) {
      mist.push({
        x: rnd(0, PANE.w), y: rnd(60, PANE.h - 20),
        r: rnd(180, 400), v: rnd(8, 26),
        a: rnd(0.04, 0.095), ph: rnd(0, 6.28)
      });
    }

    snowMid = [];
    for (i = 0; i < 480; i++) { snowMid.push(newFlake(0, true)); }
    snowNear = [];
    for (i = 0; i < 200; i++) { snowNear.push(newFlake(1, true)); }
    snowClose = [];
    for (i = 0; i < 26; i++) { snowClose.push(newFlake(2, true)); }

    wisps = [];
    for (i = 0; i < 12; i++) {
      wisps.push({
        x: rnd(-400, PANE.w + 400), y: rnd(20, PANE.h - 20),
        l: rnd(380, 820), h: rnd(46, 130), v: rnd(0.5, 1.0),
        a: rnd(0.10, 0.20), ph: rnd(0, 6.28), on: true
      });
    }
    specks = [];
    for (i = 0; i < 150; i++) {
      specks.push({
        x: rnd(-60, PANE.w + 200), y: rnd(-20, PANE.h + 140),
        l: rnd(9, 30), w: rnd(1.2, 2.6), v: rnd(0.6, 1.35),
        a: rnd(0.40, 0.85), dk: Math.random() < 0.6, ph: rnd(0, 6.28), on: true
      });
    }
    leaves = [];
    for (i = 0; i < 72; i++) { p = { on: true }; resetLeaf(p, true); leaves.push(p); }

    steam = [];
    for (i = 0; i < 58; i++) { steam.push(newSteam(Math.random())); }
  }

  /* ------------------------------------------------------- LP 스프라이트 */
  /* 원판과 함께 도는 결: 음구 밀도에 따른 밝고 어두운 부채꼴 + 먼지 반짝임 */
  function buildGroove() {
    var R = LP.r;
    var size = R * 2 + 8;
    var cv = mkCanvas(size, size);
    var c = cv.getContext('2d');
    var secs = [[0.3, 0.50, 0.10], [1.9, 0.34, 0.07], [3.5, 0.62, 0.09], [5.0, 0.28, 0.06]];
    var i, j, g, a, rr;
    c.translate(size / 2, size / 2);

    for (i = 0; i < secs.length; i++) {
      for (j = -3; j <= 3; j++) {
        g = c.createRadialGradient(0, 0, LABEL.r + 6, 0, 0, R);
        a = secs[i][2] * (1 - Math.abs(j) / 4);
        g.addColorStop(0, 'rgba(255,246,230,0)');
        g.addColorStop(0.3, 'rgba(255,246,230,' + a.toFixed(3) + ')');
        g.addColorStop(0.9, 'rgba(255,246,230,' + (a * 0.7).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255,246,230,0)');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, R, secs[i][0] + (j - 0.5) * secs[i][1] / 3.5, secs[i][0] + (j + 0.5) * secs[i][1] / 3.5 + 0.01, false);
        c.closePath();
        c.fill();
      }
    }
    /* 어두운 결 두 줄 */
    for (i = 0; i < 2; i++) {
      g = c.createRadialGradient(0, 0, LABEL.r + 6, 0, 0, R);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.22)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, R, 1.0 + i * 3.3, 1.0 + i * 3.3 + 0.36, false);
      c.closePath();
      c.fill();
    }
    /* 곡 사이 무음 홈(가는 고리)이 한쪽만 살짝 밝게 */
    c.lineWidth = 1.2;
    for (i = 0; i < 4; i++) {
      rr = LABEL.r + 16 + i * 22 + rnd(-3, 3);
      c.strokeStyle = 'rgba(255,248,236,0.16)';
      c.beginPath();
      c.arc(0, 0, rr, i * 1.3, i * 1.3 + 2.4, false);
      c.stroke();
    }
    /* 먼지·잔흠집 반짝임 */
    for (i = 0; i < 16; i++) {
      a = rnd(0, 6.28);
      rr = rnd(LABEL.r + 10, R - 6);
      c.fillStyle = 'rgba(255,250,240,' + rnd(0.4, 0.85).toFixed(2) + ')';
      c.beginPath();
      c.arc(Math.cos(a) * rr, Math.sin(a) * rr, rnd(0.9, 1.9), 0, Math.PI * 2);
      c.fill();
    }
    grooveCv = cv;
  }

  /* 제자리에서 일렁이는 빛 반사(광원 쪽·맞은편 두 갈래의 부챗살) */
  function buildGlint() {
    var R = LP.r;
    var size = R * 2 + 8;
    var cv = mkCanvas(size, size);
    var c = cv.getContext('2d');
    var base = [0.70, 3.60];
    var str = [1.0, 0.8];
    var i, j, g, a, ang;
    c.translate(size / 2, size / 2);
    for (i = 0; i < 2; i++) {
      for (j = -8; j <= 8; j++) {
        ang = base[i] + j * 0.034;
        a = Math.exp(-(j / 3.4) * (j / 3.4)) * 0.15 * str[i];
        g = c.createRadialGradient(0, 0, LABEL.r + 6, 0, 0, R);
        g.addColorStop(0, 'rgba(255,244,224,0)');
        g.addColorStop(0.25, 'rgba(255,244,224,' + (a * 0.8).toFixed(3) + ')');
        g.addColorStop(0.6, 'rgba(255,246,228,' + a.toFixed(3) + ')');
        g.addColorStop(0.94, 'rgba(255,246,228,' + (a * 0.75).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255,244,224,0)');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, R, ang - 0.04, ang + 0.04, false);
        c.closePath();
        c.fill();
      }
    }
    glintCv = cv;
  }

  /* 한눈에 회전이 보이는 투톤 라벨 */
  function buildLabel() {
    var R = LABEL.r;
    var size = R * 2 + 6;
    var cv = mkCanvas(size, size);
    var c = cv.getContext('2d');
    var i, j, g, a;
    c.translate(size / 2, size / 2);

    g = c.createRadialGradient(0, 0, 4, 0, 0, R);
    g.addColorStop(0, '#2a211a');
    g.addColorStop(1, '#17120e');
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, R, 0, Math.PI * 2);
    c.fill();

    /* 크림색 반쪽 무늬 */
    c.fillStyle = '#c9a468';
    c.beginPath();
    c.arc(0, 0, R - 9, -0.95, 0.95, false);
    c.arc(0, 0, 17, 0.95, -0.95, true);
    c.closePath();
    c.fill();
    c.fillStyle = '#7d2a1c';
    c.beginPath();
    c.arc(0, 0, R - 20, -0.42, 0.42, false);
    c.arc(0, 0, 26, 0.42, -0.42, true);
    c.closePath();
    c.fill();

    /* 맞은편의 글자 줄(호를 따라 끊어진 금색 획) */
    c.strokeStyle = 'rgba(222,184,112,0.95)';
    c.lineCap = 'butt';
    for (j = 0; j < 3; j++) {
      c.lineWidth = j === 0 ? 4 : 2.6;
      for (i = 0; i < 9 - j * 2; i++) {
        a = Math.PI - 0.85 + j * 0.16 + i * 0.2;
        c.beginPath();
        c.arc(0, 0, R - 15 - j * 9, a, a + 0.13, false);
        c.stroke();
      }
    }
    /* 금색 테두리 고리 */
    c.lineWidth = 2.6;
    c.strokeStyle = 'rgba(226,182,104,0.98)';
    c.beginPath();
    c.arc(0, 0, R - 4, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = 1.2;
    c.strokeStyle = 'rgba(226,182,104,0.7)';
    c.beginPath();
    c.arc(0, 0, 13, 0, Math.PI * 2);
    c.stroke();
    /* 은색 스티커 점 */
    c.fillStyle = '#e9e4d8';
    c.beginPath();
    c.arc(Math.cos(2.0) * (R - 22), Math.sin(2.0) * (R - 22), 5, 0, Math.PI * 2);
    c.fill();

    labelCv = cv;
  }

  /* ------------------------------------------------------------ 초기화 */
  function init(o) {
    fx = o.fx; fxc = fx.getContext('2d');
    wx = o.weather; wxc = wx.getContext('2d');
    tr = o.trees || null; trc = tr ? tr.getContext('2d') : null;
    lp = o.lp || null; lpc = lp ? lp.getContext('2d') : null;
    frontEl = o.front;
    plateEl = o.plate || null;
    bgEl = o.bg;

    buildSprites();
    seedAll();
    buildGroove();
    buildGlint();
    buildLabel();

    if (bgEl.complete && bgEl.naturalWidth) {
      bgReady = true;
    } else {
      bgEl.addEventListener('load', function () { bgReady = true; buildFront(); }, false);
    }

    maskImg = new Image();
    maskImg.onload = function () { maskReady = true; buildFront(); };
    maskImg.src = o.maskSrc;

    /* 나무 레이어와 나무 없는 배경은 둘 다 받은 뒤에만 켠다(하나만 오면 원본 그대로) */
    if (tr && plateEl && o.treeSrc && o.plateSrc) {
      treeImg = new Image();
      treeImg.onload = function () { treeReady = true; buildTreeCache(); showPlate(); };
      treeImg.src = o.treeSrc;
      plateEl.onload = function () { plateReady = true; showPlate(); };
      plateEl.src = o.plateSrc;
    }
    return true;
  }

  /* 창틀·소품만 남긴 정지 덮개: 원본에서 유리 부분을 뚫는다(한 번만) */
  function buildFront() {
    var c;
    if (frontReady || !bgReady || !maskReady || !frontEl) { return; }
    frontEl.width = PANE.w;
    frontEl.height = PANE.h;
    c = frontEl.getContext('2d');
    c.drawImage(bgEl, PANE.x, PANE.y, PANE.w, PANE.h, 0, 0, PANE.w, PANE.h);
    c.globalCompositeOperation = 'destination-out';
    c.drawImage(maskImg, PANE.x, PANE.y, PANE.w, PANE.h, 0, 0, PANE.w, PANE.h);
    c.globalCompositeOperation = 'source-over';
    frontReady = true;
  }

  function showPlate() {
    if (treeReady && plateReady && treeCv) {
      plateEl.style.visibility = 'visible';
    }
  }

  function buildTreeCache() {
    if (!treeReady || !tr || !tr.width) { return; }
    treeCv = mkCanvas(tr.width, tr.height);
    treeCv.getContext('2d').drawImage(treeImg, 0, 0, tr.width, tr.height);
  }

  /* 화면 배치가 바뀔 때마다 백버퍼 크기 재설정 */
  function relayout() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var q = dpr * 0.5;      /* 부드러운 것(날씨·김)은 1x CSS 기준으로 충분 */
    var w, h;

    if (wx && wx.clientWidth) {
      w = clamp(Math.round(wx.clientWidth * q), 520, 1100);
      h = Math.round(w * PANE.h / PANE.w);
      wx.width = w;
      wx.height = h;
      sWX = w / PANE.w;
    }

    /* 나무는 사진의 일부라 원본 해상도까지 선명하게 */
    if (tr && tr.clientWidth) {
      w = clamp(Math.round(tr.clientWidth * dpr), 520, PANE.w);
      h = Math.round(w * PANE.h / PANE.w);
      tr.width = w;
      tr.height = h;
      sTR = w / PANE.w;
      buildTreeCache();
      showPlate();
    }

    if (lp && lp.clientWidth) {
      w = clamp(Math.round(lp.clientWidth * dpr), 240, 680);
      h = Math.round(w * LPBOX.h / LPBOX.w);
      lp.width = w;
      lp.height = h;
      sLP = w / LPBOX.w;
    }

    if (fx && fx.clientWidth) {
      w = clamp(Math.round(fx.clientWidth * q), 560, 1240);
      h = Math.round(w * ART_H / ART_W);
      fx.width = w;
      fx.height = h;
      sFX = w / ART_W;
    }
  }

  /* ------------------------------------------------------------ 날씨 시스템 */
  function pickNext(cur) {
    var order = ['rain', 'snow', 'wind'];
    var i;
    for (i = 0; i < 3; i++) {
      if (order[i] === cur) { return order[(i + 1) % 3]; }
    }
    return 'rain';
  }

  function setWeather(m) {
    modeUser = m;
    if (m === 'auto') {
      cycleT = 0;
      switching = false;
      fadeT = 0;
      return;
    }
    if (curMode !== m) {
      nextMode = m;
      switching = true;
      fadeT = 0;
      cycleT = 0;
    } else {
      switching = false;
      fadeT = 0;
    }
  }

  function updateWeather(dt) {
    if (modeUser === 'auto' && !switching) {
      cycleT += dt;
      if (cycleT >= CYCLE_SEC) {
        switching = true;
        fadeT = 0;
        nextMode = pickNext(curMode);
      }
    }
    if (switching) {
      fadeT += dt / FADE_SEC;
      if (fadeT >= 1) {
        curMode = nextMode;
        nextMode = pickNext(curMode);
        switching = false;
        cycleT = 0;
        fadeT = 0;
      }
    }
  }

  function active(m) {
    return curMode === m || (switching && nextMode === m);
  }

  function blend(fn) {
    return switching ? fn(curMode) * (1 - fadeT) + fn(nextMode) * fadeT : fn(curMode);
  }

  function warmOf(m) {
    if (m === 'rain') { return 1.10; }
    if (m === 'snow') { return 0.98; }
    return 1.04;
  }

  /* 날씨별 바람: 눈은 살랑, 비는 제법, 강풍은 거세게 */
  function windOf(m) {
    if (m === 'rain') { return 0.50; }
    if (m === 'snow') { return 0.16; }
    return 1.0;
  }

  /* 돌풍: 주기가 다른 파동을 겹쳐 밀려왔다 잦아드는 불규칙한 세기 */
  function forceAt(t) {
    var g = 0.5 + 0.28 * Math.sin(t * 0.37) + 0.17 * Math.sin(t * 0.83 + 1.7) +
      0.11 * Math.sin(t * 1.71 + 0.6) + 0.07 * Math.sin(t * 3.3 + 2.1);
    if (g < 0) { g = 0; }
    return windLevel * (0.35 + 0.85 * g);
  }

  function updateAir(dt) {
    warmNow += (blend(warmOf) - warmNow) * Math.min(1, dt * 0.5);
    windLevel += (blend(windOf) - windLevel) * Math.min(1, dt * 0.7);
    windF = forceAt(timeSec);
  }

  /* ------------------------------------------------------------ 업데이트 */
  function updateRain(dt) {
    var i, p;
    rainOff[0] = (rainOff[0] + 660 * dt) % TILE;
    rainOff[1] = (rainOff[1] + 980 * dt) % (TILE * 1.3);

    for (i = 0; i < rainMid.length; i++) {
      p = rainMid[i];
      p.y += p.v * dt;
      if (p.y - p.l > PANE.h + 10) { p.x = rnd(-190, PANE.w + 190); p.y = rnd(-260, -30); }
    }
    for (i = 0; i < rainNear.length; i++) {
      p = rainNear[i];
      p.y += p.v * dt;
      if (p.y - p.l > PANE.h + 10) { p.x = rnd(-190, PANE.w + 190); p.y = rnd(-900, -60); }
    }
    for (i = 0; i < mist.length; i++) {
      p = mist[i];
      p.x -= p.v * (0.5 + windF * 2) * dt;
      p.y += Math.sin(timeSec * 0.25 + p.ph) * 2.2 * dt;
      if (p.x + p.r < -60) { p.x = PANE.w + p.r; }
    }
    /* 유리에 맺혔다 사라지는 물방울 */
    for (i = 0; i < gdrops.length; i++) {
      p = gdrops[i];
      p.age += dt;
      if (p.age > p.life) {
        gdrops[i] = newGlassDrop(0);
        gdrops[i].on = p.on;
      }
    }
    /* 맺힌 물이 무거워져 멈칫거리며 흘러내린다 */
    for (i = 0; i < runners.length; i++) {
      p = runners[i];
      if (p.wait > 0) { p.wait -= dt; continue; }
      p.ph += dt * p.f;
      p.y += p.v * (0.12 + 1.5 * Math.pow(Math.max(0, Math.sin(p.ph)), 3)) * dt;
      p.x += Math.sin(p.ph * 2.7) * 5 * dt - windF * 3 * dt;
      if (p.y > PANE.h + 20) { resetRunner(p, false); }
    }
  }

  function updateFlakes(list, layer, dt, drift, mul) {
    var i, p;
    for (i = 0; i < list.length; i++) {
      p = list[i];
      p.y += p.v * (1 + 0.22 * Math.sin(timeSec * p.wf * 1.7 + p.ph)) * dt;
      p.x += (Math.sin(timeSec * p.wf + p.ph) * p.sw - drift * mul) * dt;
      if (p.y > PANE.h + p.r + 6) {
        p.y = rnd(-80, -p.r - 4);
        p.x = rnd(-60, PANE.w + 120);
      }
      if (p.x < -70) { p.x = PANE.w + 60; }
      if (p.x > PANE.w + 130) { p.x = -60; }
    }
  }

  function updateSnow(dt) {
    var drift = 12 + 170 * windF;
    var sw = Math.sin(timeSec * 0.5) * 9;
    snowOff[0] = (snowOff[0] - (drift * 0.40 + sw) * dt) % TILE;
    snowOff[1] = (snowOff[1] + 25 * dt) % TILE;
    snowOff[2] = (snowOff[2] - (drift * 0.62 - sw) * dt) % (TILE * 1.5);
    snowOff[3] = (snowOff[3] + 38 * dt) % (TILE * 1.5);
    updateFlakes(snowMid, 0, dt, drift, 1.0);
    updateFlakes(snowNear, 1, dt, drift, 1.6);
    updateFlakes(snowClose, 2, dt, drift, 2.5);
  }

  function updateWind(dt) {
    var i, p, v;
    for (i = 0; i < wisps.length; i++) {
      p = wisps[i];
      p.x -= p.v * (0.25 + windF) * 900 * dt;
      p.y += Math.sin(timeSec * 0.7 + p.ph) * 12 * dt;
      if (p.x + p.l < -80) {
        p.x = PANE.w + rnd(40, 500);
        p.y = rnd(20, PANE.h - 20);
      }
    }
    /* 티끌은 기울어진 좌표계(화면 y = Y + 0.13·X)에서 X 로만 달린다 */
    for (i = 0; i < specks.length; i++) {
      p = specks[i];
      p.x -= p.v * (0.15 + windF) * 1050 * dt;
      p.y += Math.sin(timeSec * 2.3 + p.ph) * 26 * dt;
      if (p.x < -60) {
        p.x = PANE.w + rnd(10, 240);
        p.y = rnd(-20, PANE.h + 140);
      }
    }
    for (i = 0; i < leaves.length; i++) {
      p = leaves[i];
      v = 0.12 + windF;
      p.x -= p.v * v * 640 * dt;
      /* 돌풍 때는 떠오르며 휘날리고, 잦아들면 가라앉는다 */
      p.y += (Math.sin(timeSec * 1.9 + p.ph) * 85 * v + 70 - 62 * windF) * (0.5 + p.z) * dt;
      p.rot += p.spin * (0.3 + windF) * dt;
      p.flip += p.fs * (0.3 + windF) * dt;
      if (p.x < -40 || p.y > PANE.h + 40) { resetLeaf(p, false); }
    }
  }

  function updateSteam(dt) {
    var i;
    for (i = 0; i < steam.length; i++) {
      steam[i].age += dt;
      if (steam[i].age > steam[i].life) { steam[i] = newSteam(0); }
    }
  }

  /* ------------------------------------------------------------ 그리기: 날씨 */
  function tintAlpha(m) {
    if (m === 'rain') { return 0.215; }
    if (m === 'snow') { return 0.16; }
    return 0.07;
  }

  function tintColor(m) {
    if (m === 'rain') { return 'rgb(24,38,62)'; }
    if (m === 'snow') { return 'rgb(212,224,240)'; }
    return 'rgb(150,164,186)';
  }

  function drawTint(c, m, a) {
    if (a <= 0.002) { return; }
    c.globalAlpha = a;
    c.fillStyle = tintColor(m);
    c.fillRect(0, 0, PANE.w, PANE.h);
    c.globalAlpha = 1;
  }

  function drawTiles(c, tile, T, ox, oy, x0, x1, y1) {
    var x, y;
    ox = ox % T; if (ox < 0) { ox += T; }
    oy = oy % T; if (oy < 0) { oy += T; }
    for (x = x0 + ox - T; x < x1; x += T) {
      for (y = oy - T; y < y1; y += T) {
        c.drawImage(tile, x, y, T, T);
      }
    }
  }

  function drawRain(c, k) {
    var s = sWX;
    var slant = 0.08 + 0.52 * windF;        /* 바람이 셀수록 빗줄기가 눕는다 */
    var i, p, t, a, len, top;

    /* 흐린 유리 너머 옅은 안개 */
    for (i = 0; i < mist.length; i++) {
      p = mist[i];
      c.globalAlpha = k * p.a;
      c.drawImage(sprMist, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
    }

    /* 기울어진 좌표계: 화면 x = X - slant·(Y - 350). 이 안에서 비는 수직 낙하 */
    c.setTransform(s, 0, -slant * s, s, slant * 350 * s, 0);

    /* 먼 겹·중간 겹: 미리 그린 타일을 서로 다른 속도로 흘린다 */
    c.globalAlpha = k * 0.85;
    drawTiles(c, tileRainFar, TILE, 137, rainOff[0], -190, PANE.w + 190, PANE.h);
    if (perfLv < 3) {
      c.globalAlpha = k * 0.9;
      drawTiles(c, tileRainMid, TILE * 1.3, 61, rainOff[1], -190, PANE.w + 190, PANE.h);
    }

    /* 낱낱의 빗줄기 */
    for (i = 0; i < rainMid.length; i++) {
      p = rainMid[i];
      if (!p.on) { continue; }
      c.globalAlpha = k * p.a;
      c.drawImage(p.dk ? sprRainD : sprRainL, p.x - p.w * 1.6, p.y - p.l, p.w * 3.2, p.l);
    }
    /* 유리 바로 앞을 스치는 굵고 흐린 빗줄기 */
    for (i = 0; i < rainNear.length; i++) {
      p = rainNear[i];
      if (!p.on) { continue; }
      c.globalAlpha = k * p.a;
      c.drawImage(p.dk ? sprRainD : sprRainL, p.x - p.w * 1.6, p.y - p.l, p.w * 3.2, p.l);
    }

    /* 유리에 맺힌 물방울과 흘러내리는 물길 */
    c.setTransform(s, 0, 0, s, 0, 0);
    for (i = 0; i < gdrops.length; i++) {
      p = gdrops[i];
      if (!p.on) { continue; }
      t = p.age;
      a = t < 0.5 ? t / 0.5 : (p.life - t < 2 ? (p.life - t) / 2 : 1);
      c.globalAlpha = k * p.a * a;
      c.drawImage(sprDrop, p.x - p.r * 1.26, p.y - p.r * 1.26 * p.sq, p.r * 2.52, p.r * 2.52 * p.sq);
    }
    for (i = 0; i < runners.length; i++) {
      p = runners[i];
      if (!p.on || p.wait > 0) { continue; }
      len = Math.min(p.y - p.y0, 190);
      if (len > 4) {
        top = p.y - len;
        c.globalAlpha = k * 0.32;
        c.drawImage(sprTrail, p.x - p.r * 0.75, top, p.r * 1.5, len);
      }
      c.globalAlpha = k * 0.75;
      c.drawImage(sprDrop, p.x - p.r * 1.26, p.y - p.r * 1.7, p.r * 2.52, p.r * 3.4);
    }
    c.globalAlpha = 1;
  }

  function drawSnow(c, k) {
    var i, p, R;

    /* 가장 먼 두 겹: 자잘한 눈발이 장막처럼 */
    c.globalAlpha = k * 0.85;
    drawTiles(c, tileSnow, TILE, snowOff[0], snowOff[1], -10, PANE.w + 10, PANE.h);
    if (perfLv < 3) {
      c.globalAlpha = k * 0.95;
      drawTiles(c, tileSnow, TILE * 1.5, snowOff[2] + 190, snowOff[3] + 90, -10, PANE.w + 10, PANE.h);
    }

    for (i = 0; i < snowMid.length; i++) {
      p = snowMid[i];
      if (!p.on) { continue; }
      R = p.r * 2.1;
      c.globalAlpha = k * p.a;
      c.drawImage(sprFlake[p.k], p.x - R, p.y - R, R * 2, R * 2);
    }
    for (i = 0; i < snowNear.length; i++) {
      p = snowNear[i];
      if (!p.on) { continue; }
      R = p.r * 1.9;
      c.globalAlpha = k * p.a;
      c.drawImage(sprSoft, p.x - R, p.y - R, R * 2, R * 2);
    }
    /* 유리 바로 앞, 초점 밖으로 크게 번진 눈송이 */
    for (i = 0; i < snowClose.length; i++) {
      p = snowClose[i];
      if (!p.on) { continue; }
      R = p.r * 1.5;
      c.globalAlpha = k * p.a;
      c.drawImage(sprBokeh, p.x - R, p.y - R * 1.12, R * 2, R * 2.24);
    }
    c.globalAlpha = 1;
  }

  function drawWind(c, k) {
    var s = sWX;
    var i, p, ca, sa, fl, L, R, gain;

    /* 빠르게 쓸려 가는 옅은 안개 자락 */
    gain = 0.45 + windF * 0.75;
    for (i = 0; i < wisps.length; i++) {
      p = wisps[i];
      if (!p.on) { continue; }
      c.globalAlpha = k * p.a * gain;
      c.drawImage(sprMist, p.x, p.y - p.h / 2, p.l, p.h);
    }

    /* 티끌·솔잎: 속도만큼 길게 번진다 */
    c.setTransform(s, 0.13 * s, 0, s, 0, 0);
    for (i = 0; i < specks.length; i++) {
      p = specks[i];
      if (!p.on) { continue; }
      L = p.l * (0.5 + windF * 1.5);
      c.globalAlpha = k * p.a * clamp(0.3 + windF, 0, 1);
      c.drawImage(p.dk ? sprSpeckD : sprSpeckL, p.x, p.y - 0.13 * p.x - p.w * 1.5, L, p.w * 3);
    }

    /* 뒤집히고 맴돌며 날리는 나뭇잎 */
    for (i = 0; i < leaves.length; i++) {
      p = leaves[i];
      if (!p.on) { continue; }
      ca = Math.cos(p.rot);
      sa = Math.sin(p.rot);
      fl = Math.cos(p.flip);
      if (fl > -0.12 && fl < 0.12) { fl = fl < 0 ? -0.12 : 0.12; }
      R = p.r * 1.15;
      c.setTransform(s * ca, s * sa, -s * sa * fl, s * ca * fl, s * p.x, s * p.y);
      c.globalAlpha = k * p.a;
      c.drawImage(p.z > 0.6 ? leafSoftCvs[p.ci] : leafCvs[p.ci], -R, -R, R * 2, R * 2);
    }
    c.setTransform(s, 0, 0, s, 0, 0);
    c.globalAlpha = 1;
  }

  function drawMode(c, m, k) {
    if (k <= 0.004) { return; }
    if (m === 'rain') { drawRain(c, k); }
    else if (m === 'snow') { drawSnow(c, k); }
    else { drawWind(c, k); }
    c.setTransform(sWX, 0, 0, sWX, 0, 0);
  }

  function renderWeather() {
    var c = wxc;
    if (!c) { return; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, wx.width, wx.height);
    if (!frontReady) { return; }             /* 창틀 덮개가 준비되기 전에는 그리지 않는다 */
    c.setTransform(sWX, 0, 0, sWX, 0, 0);

    if (!switching) {
      drawTint(c, curMode, tintAlpha(curMode));
      drawMode(c, curMode, 1);
    } else {
      drawTint(c, curMode, tintAlpha(curMode) * (1 - fadeT));
      drawTint(c, nextMode, tintAlpha(nextMode) * fadeT);
      drawMode(c, curMode, 1 - fadeT);
      drawMode(c, nextMode, fadeT);
    }
  }

  /* ------------------------------------------------------------ 그리기: 나무 */
  /* 밑동은 고정, 위로 갈수록 크게: (바람에 눕는 양 + 탄성 흔들림)·높이^p + 잔가지 떨림 */
  function renderTrees() {
    var c = trc;
    var s = sTR;
    var SH = 3 + perfLv;                      /* 띠 높이(백버퍼 px) */
    var gi, g, f, lean, osc, y, y0, y1, sx, sw, sh, ya, h, dx, span, rate, flAmp;

    if (!c || !treeCv || !frontReady || !plateReady) { return; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, tr.width, tr.height);

    for (gi = 0; gi < TREES.length; gi++) {
      g = TREES[gi];
      f = forceAt(timeSec - g.delay);
      lean = -g.amp * 0.62 * f;
      osc = g.amp * 0.38 * (0.42 + f) * Math.sin(timeSec * g.w + g.ph) +
        g.amp * 0.13 * (0.3 + f) * Math.sin(timeSec * g.w * 2.37 + g.ph * 1.7);
      flAmp = 0.5 + 1.7 * f;
      rate = 2.3 + 2.4 * f;
      span = g.pivot - g.top;
      y0 = Math.floor(g.y0 * s);
      y1 = Math.min(Math.ceil(g.y1 * s), tr.height);
      sx = Math.floor(g.x0 * s);
      sw = Math.min(Math.ceil(g.x1 * s), tr.width) - sx;

      for (y = y0; y < y1; y += SH) {
        sh = y + SH > y1 ? y1 - y : SH;
        ya = (y + sh * 0.5) / s;
        h = (g.pivot - ya) / span;
        if (h <= 0) { h = 0; } else if (h > 1) { h = 1; }
        dx = ((lean + osc) * Math.pow(h, g.p) +
          flAmp * h * (Math.sin(ya * 0.043 - timeSec * rate + g.ph) + 0.5 * Math.sin(ya * 0.11 + timeSec * rate * 1.6))) * s;
        c.drawImage(treeCv, sx, y, sw, sh, sx + dx, y, sw, sh);
        if (g.edgeR && dx < -0.5) {
          /* 화면 오른쪽 끝에서 나무가 밀려나며 생기는 틈을 끝 화소로 메운다 */
          c.drawImage(treeCv, sx + sw - 2, y, 2, sh, sx + sw - 2 + dx, y, 2 - dx, sh);
        }
      }
    }
  }

  /* ------------------------------------------------------------ 그리기: 실내 */
  function glowAt(c, x, y, rx, ry, a) {
    if (a <= 0.002) { return; }
    c.globalAlpha = a;
    c.setTransform(sFX * rx / 64, 0, 0, sFX * ry / 64, sFX * x, sFX * y);
    c.drawImage(sprWarm, -64, -64, 128, 128);
  }

  /* 바깥이 거셀수록 실내는 더 고요하고 따뜻하게 (아주 느린 호흡) */
  function drawWarmth(c) {
    var t = timeSec;
    var b1 = 1 + Math.sin(t * 0.50) * 0.09 + Math.sin(t * 0.17 + 1.7) * 0.045;
    var b2 = 1 + Math.sin(t * 0.37 + 2.3) * 0.07;
    var w = warmNow;

    c.globalCompositeOperation = 'lighter';
    glowAt(c, 72, 216, 178, 112, 0.170 * b1 * w);
    glowAt(c, 34, 372, 104, 94, 0.165 * b1 * w);
    glowAt(c, 64, 424, 292, 232, 0.075 * b1 * w);
    glowAt(c, 200, 560, 560, 430, 0.050 * b2 * w);
    glowAt(c, 640, 1010, 620, 250, 0.055 * b2 * w);
    glowAt(c, 120, 620, 290, 320, 0.035 * b1 * w);
    glowAt(c, 1296, 776, 162, 128, 0.165 * b2 * w);
    glowAt(c, 1288, 704, 96, 70, 0.095 * b2 * w);
    glowAt(c, 1150, 640, 240, 170, 0.030 * w);

    c.setTransform(sFX, 0, 0, sFX, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  /* 김: 잔 입구에서 진하게 피어올라, 한 줄기 리본처럼 굽이치며 퍼져 사라진다 */
  function drawSteam(c) {
    var i, p, t, h, x, y, a, rr, sway;
    for (i = 0; i < steam.length; i++) {
      p = steam[i];
      t = p.age / p.life;
      if (t >= 1) { continue; }
      h = p.rise * p.age * (1 - 0.22 * t);
      /* 높이를 따라 내려가는 파동 → 줄기 전체가 함께 일렁인다 */
      sway = Math.sin(h * 0.021 - timeSec * 0.9 + 0.6) * (3 + h * 0.13) +
        Math.sin(h * 0.047 + timeSec * 1.35 + p.ph) * (h * 0.04);
      x = MUG.cx + p.x0 * (1 - 0.45 * Math.min(1, t * 3)) + sway + p.drift * t * t;
      y = MUG.cy + p.y0 - h;
      a = p.a * (t < 0.09 ? t / 0.09 : Math.pow(1 - (t - 0.09) / 0.91, 1.25));
      if (a <= 0.003) { continue; }
      rr = p.r + p.grow * t;
      c.globalAlpha = a;
      c.drawImage(sprSteam[p.k], x - rr, y - rr * 1.25, rr * 2, rr * 2.5);
    }
    c.globalAlpha = 1;
  }

  function renderFx() {
    var c = fxc;
    if (!c) { return; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, fx.width, fx.height);
    c.setTransform(sFX, 0, 0, sFX, 0, 0);
    drawWarmth(c);
    drawSteam(c);
  }

  /* ------------------------------------------------------------ 그리기: LP */
  function renderLP() {
    var c = lpc;
    var s = sLP;
    var ox = -LPBOX.x, oy = -LPBOX.y;
    var a = lpAngle;
    var wob, gl, half;

    if (!c) { return; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, lp.width, lp.height);
    c.setTransform(s, 0, 0, s, s * ox, s * oy);

    /* 원판 타원 안쪽으로만 */
    c.save();
    c.translate(LP.cx, LP.cy);
    c.scale(1, LP.k);
    c.beginPath();
    c.arc(0, 0, LP.r - 1.5, 0, Math.PI * 2);
    c.closePath();
    c.clip();

    /* 원판과 함께 도는 결·먼지 */
    half = grooveCv.width / 2;
    c.save();
    c.rotate(a);
    c.drawImage(grooveCv, -half, -half);
    c.restore();

    /* 제자리 빛 반사: 판이 미세하게 울어 한 바퀴마다 일렁이고 번쩍인다 */
    wob = 0.085 * Math.sin(a) + 0.035 * Math.sin(a * 2 + 1.1);
    gl = 0.50 + 0.30 * Math.sin(a + 0.8) + 0.18 * Math.sin(a * 3 + 2.0);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = clamp(gl, 0.05, 1);
    c.rotate(wob);
    c.drawImage(glintCv, -half, -half);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.restore();

    /* 회전하는 라벨 */
    c.save();
    c.translate(LABEL.cx, LABEL.cy);
    c.scale(1, LABEL.k);
    c.rotate(a);
    c.drawImage(labelCv, -labelCv.width / 2, -labelCv.height / 2);
    c.restore();

    /* 라벨 위에 얹히는 고정 조명(오른쪽 아래가 밝고 왼쪽 위가 어둡게) */
    c.save();
    c.translate(LABEL.cx, LABEL.cy);
    c.scale(1, LABEL.k);
    c.beginPath();
    c.arc(0, 0, LABEL.r, 0, Math.PI * 2);
    c.closePath();
    c.clip();
    c.fillStyle = 'rgba(8,5,3,0.30)';
    c.fillRect(-LABEL.r, -LABEL.r, LABEL.r * 2, LABEL.r * 2);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.20 + 0.06 * Math.sin(a * 2);
    c.drawImage(sprWarm, -LABEL.r * 0.2, -LABEL.r * 0.5, LABEL.r * 1.6, LABEL.r * 1.9);
    c.restore();

    /* 원본의 스핀들 핀과 카트리지를 다시 얹어 회전체가 그 아래로 지나가게 한다 */
    if (bgReady) {
      c.save();
      c.beginPath();
      c.moveTo(137.5, 766);
      c.lineTo(137.5, 749);
      c.quadraticCurveTo(141, 743, 144.5, 749);
      c.lineTo(144.5, 766);
      c.quadraticCurveTo(141, 768.5, 137.5, 766);
      c.closePath();
      c.clip();
      c.drawImage(bgEl, 134, 742, 14, 28, 134, 742, 14, 28);
      c.restore();

      c.save();
      c.beginPath();
      c.moveTo(284, 742);
      c.lineTo(289, 730);
      c.lineTo(313, 734);
      c.lineTo(316, 762);
      c.lineTo(304, 779);
      c.lineTo(289, 775);
      c.closePath();
      c.clip();
      c.drawImage(bgEl, 280, 726, 40, 56, 280, 726, 40, 56);
      c.restore();
    }
  }

  /* ------------------------------------------------------ 자동 품질 조절 */
  function thin(list, q) {
    var i;
    for (i = 0; i < list.length; i++) { list[i].on = Math.random() < q; }
  }

  function setDensity(lv) {
    var q = PERF_STEPS[lv];
    perfLv = lv;
    thin(rainMid, q); thin(rainNear, q); thin(gdrops, q); thin(runners, q);
    thin(snowMid, q); thin(snowNear, q); thin(snowClose, q);
    thin(wisps, q); thin(specks, q); thin(leaves, q);
  }

  function perfTick(dt) {
    perfAvg = perfAvg * 0.9 + dt * 0.1;
    perfFrames += 1;
    if (perfFrames < 120) { return; }
    perfFrames = 0;
    if (perfAvg > 0.062 && perfLv < PERF_STEPS.length - 1) {
      setDensity(perfLv + 1);
      perfAvg = 0.05;
    }
  }

  function step(dt) {
    timeSec += dt;
    frameNo += 1;
    lpAngle += dt * LP_SPEED;
    if (lpAngle > Math.PI * 2) { lpAngle -= Math.PI * 2; }

    updateWeather(dt);
    updateAir(dt);
    if (active('rain')) { updateRain(dt); }
    if (active('snow')) { updateSnow(dt); }
    if (active('wind')) { updateWind(dt); }
    updateSteam(dt);

    /* 품질을 많이 낮춘 뒤에는 나무를 한 프레임 걸러 그린다 */
    if (perfLv < 2 || (frameNo & 1) === 0) { renderTrees(); }
    renderWeather();
    renderLP();
    renderFx();
    perfTick(dt);
  }

  function loop(ts) {
    rafId = window.requestAnimationFrame(loop);
    if (!ts) { ts = nowMs(); }
    if (ts - lastFrame < 30) { return; }        /* ~30fps 상한 */
    var dt = (ts - lastFrame) / 1000;
    lastFrame = ts;
    if (dt > 0.12) { dt = 0.12; }
    if (paused) { return; }
    step(dt);
  }

  function start() {
    if (rafId) { return; }
    lastFrame = 0;
    rafId = window.requestAnimationFrame(loop);
  }

  function pause() { paused = true; }

  function resume() {
    paused = false;
    lastFrame = 0;
  }

  function isPaused() { return paused; }

  /* ------------------------------------------------------------ 공개 API */
  return {
    init: init,
    relayout: relayout,
    start: start,
    pause: pause,
    resume: resume,
    isPaused: isPaused,
    setWeather: setWeather,
    getWeatherMode: function () { return modeUser; },
    getCurrentWeather: function () { return curMode; }
  };
})();
