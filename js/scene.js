/* =========================================================================
   scene.js — KMD 사무실 디지털 액자 장면 애니메이션 (v2 · 날씨 대폭 강화)
   iPad mini 2 / iOS 12.5.7 Safari 대응: 엄격한 ES5 (var, function, for)
   - 창밖 날씨(비·눈·강풍): assets/window-mask.png 를 destination-in 으로 마스킹
     · 비 420줄 · 눈 450송이(3겹) · 강풍 110줄 + 돌풍 띠 24 + 나뭇잎 65
   - 실내는 반전: 램프·서재 선반·머그잔 둘레의 아주 느린 호박빛 온기
   - 폴 바셋 머그 위 김(S-curve, 느리고 고르게)
   - 크로슬리 턴테이블 LP 회전(느리고 고요하게)
   - 파티클은 미리 그린 스프라이트를 재사용(매 프레임 그라디언트 생성 없음)
   - 기기가 버거우면 밀도를 스스로 낮춘다(자동 품질 조절)
   ========================================================================= */
var KMDScene = (function () {
  'use strict';

  /* ---- 원본 그림 좌표계 (assets/office.jpg = 1448 x 1086) ---- */
  var ART_W = 1448;
  var ART_H = 1086;

  /* 창유리 영역 경계 (마스크 PNG 와 동일한 좌표) */
  var PANE = { x: 452, y: 0, w: 996, h: 700 };

  /* 머그잔 (폴 바셋) — 김 발생 지점 */
  var MUG = { cx: 1305, cy: 706 };

  /* LP 레코드 — 라벨 중심 = 회전축 */
  var LP = { cx: 141, cy: 762, rx: 120, ry: 33 };
  var LP_LABEL = { cx: 141, cy: 762, rx: 52, ry: 12 };

  var CYCLE_SEC = 45;      /* 자동 순환 주기 */
  var FADE_SEC = 3.2;      /* 전환 크로스페이드 길이 */
  var RAIN_ANGLE = 0.40;   /* 빗줄기 기울기(dx/dy) — 거센 비 */
  var LP_SPEED = 0.24;     /* 레코드 각속도(rad/s) — 약 14°/초, 고요하게 */

  /* ---- 날씨 입자 수 ---- */
  var RAIN_N = 480;
  var SNOW_N = [160, 180, 140];   /* 3겹: 먼(작고 느림) → 가까움(크고 빠름) */
  var WIND_N = 110;               /* 빠른 돌풍선 */
  var GUST_N = 24;                /* 넓게 휩쓰는 돌풍 띠 */
  var LEAF_N = 65;                /* 나뭇잎 */
  var MIST_N = 9;                 /* 흐린 유리 안개 */

  var RAIN_LEVELS = [0.20, 0.28, 0.36, 0.46, 0.58];
  var RAIN_WIDTHS = [1.5, 2.1, 2.8, 3.6];

  /* ---------------------------------------------------------------- 상태 */
  var fx = null, fxc = null;          /* 실내 레이어 캔버스 */
  var wx = null, wxc = null;          /* 날씨 레이어 캔버스 */
  var maskImg = null;
  var maskCv = null;      /* 창 크기에 맞춰 미리 축소해 둔 마스크(매 프레임 재확대 방지) */
  var sheenCv = null, labelCv = null;

  /* 미리 그려 두는 스프라이트 */
  var blobSnowCv = null, blobBokehCv = null, blobMistCv = null;
  var blobWarmCv = null, blobSteamCv = null;
  var windLightCv = null, windDarkCv = null, leafCvs = [];

  var sFX = 1, sWX = 1;
  var paused = false;
  var rafId = 0;
  var lastFrame = 0;
  var timeSec = 0;
  var lpAngle = 0;

  var modeUser = 'auto';   /* auto | rain | snow | wind */
  var curMode = 'rain';
  var nextMode = 'snow';
  var cycleT = 0;
  var switching = false;
  var fadeT = 0;

  var rain = [], rainBuckets = [], snow = [], wind = [], leaves = [];
  var mist = [], steam = [];

  /* 실내 온기 세기 — 바깥이 거셀수록 조금 더 따뜻하게(반전 강조) */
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

  /* 양끝이 사라지는 가로 바람줄 스프라이트 */
  function makeStreak(cr) {
    var W = 256, H = 32;
    var cv = mkCanvas(W, H);
    var c = cv.getContext('2d');
    var g = c.createLinearGradient(4, 0, W - 4, 0);
    g.addColorStop(0, 'rgba(' + cr + ',0)');
    g.addColorStop(0.68, 'rgba(' + cr + ',1)');
    g.addColorStop(1, 'rgba(' + cr + ',0)');
    c.strokeStyle = g;
    c.lineWidth = 15;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(7, H / 2);
    c.lineTo(W - 7, H / 2);
    c.stroke();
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
    c.strokeStyle = 'rgba(0,0,0,0.20)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, -r * 0.75);
    c.lineTo(0, r * 0.75);
    c.stroke();
    return cv;
  }

  function buildSprites() {
    var i;
    var cols = ['#c98b3c', '#a9743a', '#8d7a3e', '#b5642c', '#6f7f45', '#8a552a', '#7c8a46'];

    /* 눈 — 작고 또렷한 알갱이 */
    blobSnowCv = makeBlob(64, [
      [0, 'rgba(255,255,255,1)'],
      [0.42, 'rgba(255,255,255,0.62)'],
      [1, 'rgba(240,248,255,0)']
    ]);

    /* 눈 — 가까운 겹의 보케 */
    blobBokehCv = makeBlob(64, [
      [0, 'rgba(255,255,255,0.95)'],
      [0.55, 'rgba(250,253,255,0.40)'],
      [0.86, 'rgba(240,248,255,0.12)'],
      [1, 'rgba(236,244,255,0)']
    ]);

    /* 흐린 유리 안개 */
    blobMistCv = makeBlob(128, [
      [0, 'rgba(198,212,228,1)'],
      [0.55, 'rgba(198,212,228,0.42)'],
      [1, 'rgba(198,212,228,0)']
    ]);

    /* 실내 호박빛 온기 */
    blobWarmCv = makeBlob(128, [
      [0, 'rgba(255,214,158,1)'],
      [0.40, 'rgba(255,198,136,0.50)'],
      [1, 'rgba(255,182,112,0)']
    ]);

    /* 커피 김 */
    blobSteamCv = makeBlob(64, [
      [0, 'rgba(255,250,240,1)'],
      [0.45, 'rgba(252,247,237,0.55)'],
      [1, 'rgba(246,241,231,0)']
    ]);

    windLightCv = makeStreak('238,246,255');
    windDarkCv = makeStreak('36,48,64');

    leafCvs = [];
    for (i = 0; i < cols.length; i++) {
      leafCvs.push(makeLeaf(cols[i]));
    }
  }

  /* ------------------------------------------------------------ 파티클 준비 */
  function rainBucketIndex(ci, li, wi) {
    return (ci * RAIN_LEVELS.length + li) * RAIN_WIDTHS.length + wi;
  }

  function seedRain() {
    var ci, li, wi, i, p, bi, a, col;

    /* 알파·두께가 같은 빗줄기를 한 묶음으로 그린다(스트로크 수를 40회로 줄임) */
    rainBuckets = [];
    for (ci = 0; ci < 2; ci++) {
      for (li = 0; li < RAIN_LEVELS.length; li++) {
        for (wi = 0; wi < RAIN_WIDTHS.length; wi++) {
          a = ci === 1 ? RAIN_LEVELS[li] * 0.62 : RAIN_LEVELS[li];
          a = Math.round(a * 1000) / 1000;
          col = ci === 1 ? '42,54,74,' : '214,230,250,';
          rainBuckets.push({
            style: 'rgba(' + col + a + ')',
            w: RAIN_WIDTHS[wi],
            parts: []
          });
        }
      }
    }

    rain = [];
    for (i = 0; i < RAIN_N; i++) {
      ci = Math.random() < 0.26 ? 1 : 0;
      li = (Math.random() * RAIN_LEVELS.length) | 0;
      wi = (Math.random() * RAIN_WIDTHS.length) | 0;
      bi = rainBucketIndex(ci, li, wi);
      p = {
        x: rnd(-120, PANE.w + 300),
        y: rnd(-170, PANE.h + 90),
        l: rnd(24, 108),
        v: rnd(560, 1180),
        k: bi,
        on: true
      };
      rain.push(p);
      rainBuckets[bi].parts.push(p);
    }
  }

  function seedAll() {
    var i, j, n;

    seedRain();

    /* --- 흐린 유리 안개 --- */
    mist = [];
    for (i = 0; i < MIST_N; i++) {
      mist.push({
        x: rnd(0, PANE.w), y: rnd(40, PANE.h - 30),
        r: rnd(170, 380), v: rnd(3, 11),
        a: rnd(0.035, 0.085), ph: rnd(0, 6.28)
      });
    }

    /* --- 눈 : 3겹 깊이 --- */
    snow = [];
    for (j = 0; j < 3; j++) {
      n = SNOW_N[j];
      for (i = 0; i < n; i++) {
        snow.push({
          layer: j,
          x: rnd(-40, PANE.w + 40),
          y: rnd(-80, PANE.h + 40),
          r: j === 0 ? rnd(1.0, 1.7) : (j === 1 ? rnd(1.9, 3.2) : rnd(3.2, 6.0)),
          v: j === 0 ? rnd(15, 30) : (j === 1 ? rnd(32, 58) : rnd(58, 96)),
          sw: j === 0 ? rnd(8, 22) : (j === 1 ? rnd(14, 34) : rnd(22, 52)),
          ph: rnd(0, 6.28),
          a: j === 0 ? rnd(0.34, 0.58) : (j === 1 ? rnd(0.50, 0.74) : rnd(0.60, 0.95)),
          on: true
        });
      }
    }

    /* --- 강풍 : 빠른 돌풍선 + 넓은 돌풍 띠 + 나뭇잎 --- */
    wind = [];
    for (i = 0; i < WIND_N; i++) {
      wind.push({
        gust: false,
        x: rnd(-260, PANE.w + 320),
        y: rnd(-50, PANE.h + 50),
        l: rnd(100, 300),
        v: rnd(760, 1400),
        a: rnd(0.26, 0.62),
        w: rnd(2.0, 4.6),
        dk: Math.random() < 0.42,
        on: true
      });
    }
    for (i = 0; i < GUST_N; i++) {
      wind.push({
        gust: true,
        x: rnd(-360, PANE.w + 360),
        y: rnd(10, PANE.h - 10),
        l: rnd(420, 900),
        v: rnd(560, 900),
        a: rnd(0.065, 0.150),
        w: rnd(18, 44),
        dk: Math.random() < 0.32,
        on: true
      });
    }
    leaves = [];
    for (i = 0; i < LEAF_N; i++) {
      leaves.push({
        x: rnd(-30, PANE.w + 40), y: rnd(0, PANE.h),
        r: rnd(2.8, 7.6),
        v: rnd(190, 460),
        rot: rnd(0, 6.28),
        spin: rnd(-8, 8),
        ph: rnd(0, 6.28),
        ci: i % 7,
        a: rnd(0.45, 0.88),
        on: true
      });
    }

    /* --- 김 --- */
    steam = [];
    for (i = 0; i < 20; i++) {
      steam.push(newSteam(rnd(0, 6.0)));
    }
  }

  /* 느리고 고른 김 한 갈래 */
  function newSteam(t) {
    return {
      age: t,
      life: rnd(6.4, 9.6),
      x0: rnd(-16, 16),
      rise: rnd(19, 31),
      amp: rnd(5, 15),
      ph: rnd(0, 6.28),
      spin: rnd(0.16, 0.38),
      r: rnd(13, 26),
      a: rnd(0.075, 0.150)
    };
  }

  /* --------------------------------------------------------- 회전 오버레이 */
  function buildSheen() {
    var R = LP.rx;
    var size = Math.round(R * 2 + 8);
    var cv = mkCanvas(size, size);
    var c = cv.getContext('2d');
    var cx = size / 2, cy = size / 2, i, ang, g;

    /* 원판 가장자리의 은은한 결 */
    c.lineWidth = 0.8;
    for (i = 20; i < R - 4; i += 7) {
      c.beginPath();
      c.arc(cx, cy, i, 0, Math.PI * 2);
      c.strokeStyle = 'rgba(255,255,255,0.020)';
      c.stroke();
    }

    /* 광원이 반사되는 두 개의 부챗살(회전하면 반짝임이 흐른다) */
    for (i = 0; i < 2; i++) {
      ang = i * Math.PI;
      c.save();
      c.translate(cx, cy);
      c.rotate(ang);
      g = c.createRadialGradient(0, 0, R * 0.10, 0, 0, R);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.13)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, R, -0.62, 0.62, false);
      c.closePath();
      c.fillStyle = g;
      c.fill();
      c.restore();
    }

    /* 아주 옅은 반대편 어두운 결 */
    c.save();
    c.translate(cx, cy);
    c.rotate(Math.PI / 2);
    g = c.createRadialGradient(0, 0, R * 0.2, 0, 0, R);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.18)');
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, R, -0.7, 0.7, false);
    c.closePath();
    c.fillStyle = g;
    c.fill();
    c.restore();

    sheenCv = cv;
  }

  function buildLabel() {
    var LR = 52;
    var size = Math.round(LR * 2 + 6);
    var cv = mkCanvas(size, size);
    var c = cv.getContext('2d');
    var cx = size / 2, cy = size / 2, i, a, rr;

    /* 라벨 외곽을 따라 도는 미세한 눈금 — 회전이 눈에 보이게 하는 장치 */
    for (i = 0; i < 26; i++) {
      a = (i / 26) * Math.PI * 2;
      rr = LR * (i % 3 === 0 ? 0.55 : 0.78);
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      c.lineTo(cx + Math.cos(a) * (rr + 4.5), cy + Math.sin(a) * (rr + 4.5));
      c.strokeStyle = i % 3 === 0 ? 'rgba(255,244,214,0.30)' : 'rgba(255,255,255,0.16)';
      c.lineWidth = 1;
      c.stroke();
    }

    /* 라벨 가장자리의 작은 반사점 (스핀들 마개 느낌) */
    c.beginPath();
    c.arc(cx + LR * 0.52, cy - LR * 0.06, 3.2, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,250,232,0.55)';
    c.fill();

    labelCv = cv;
  }

  /* ------------------------------------------------------------ 초기화 */
  function init(fxEl, wxEl, maskSrc) {
    fx = fxEl;
    fxc = fx.getContext('2d');
    wx = wxEl;
    wxc = wx.getContext('2d');

    buildSprites();
    seedAll();
    buildSheen();
    buildLabel();

    maskImg = new Image();
    maskImg.onload = function () {
      buildMaskCache();
    };
    maskImg.src = maskSrc;

    return true;
  }

  /* 마스크를 캔버스 해상도로 한 번만 리샘플 */
  function buildMaskCache() {
    if (!maskImg || !maskImg.width || !wx || !wx.width) { return; }
    maskCv = mkCanvas(wx.width, wx.height);
    var c = maskCv.getContext('2d');
    c.imageSmoothingEnabled = true;
    c.clearRect(0, 0, wx.width, wx.height);
    c.drawImage(maskImg, PANE.x, PANE.y, PANE.w, PANE.h, 0, 0, wx.width, wx.height);
  }

  /* 화면 배치가 바뀔 때마다 백버퍼 크기 재설정 */
  function relayout() {
    var dpr = window.devicePixelRatio || 1;
    var q = Math.min(dpr, 2) * 0.5;      /* iPad mini 2 부담을 줄인 1x CSS 기준 */
    var w, h;

    if (wx && wx.clientWidth) {
      w = clamp(Math.round(wx.clientWidth * q), 520, 1100);
      h = Math.round(w * PANE.h / PANE.w);
      wx.width = w;
      wx.height = h;
      sWX = w / PANE.w;
      if (maskImg && maskImg.width) { buildMaskCache(); }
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
      /* 수동 전환도 크로스페이드로 */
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
        fadeT = 1;
        curMode = nextMode;
        nextMode = pickNext(curMode);
        switching = false;
        cycleT = 0;
        fadeT = 0;
      }
    }
  }

  function warmOf(m) {
    if (m === 'rain') { return 1.10; }
    if (m === 'snow') { return 0.98; }
    return 1.04;
  }

  function updateWarm(dt) {
    var target = warmOf(curMode);
    if (switching) {
      target = warmOf(curMode) * (1 - fadeT) + warmOf(nextMode) * fadeT;
    }
    warmNow += (target - warmNow) * Math.min(1, dt * 0.5);
  }

  /* ------------------------------------------------------------ 업데이트 */
  function updateRain(dt) {
    var i, p;
    for (i = 0; i < rain.length; i++) {
      p = rain[i];
      p.y += p.v * dt;
      p.x -= p.v * RAIN_ANGLE * dt;
      if (p.y > PANE.h + 90) {
        p.y = rnd(-180, -40);
        p.x = rnd(-100, PANE.w + 300);
        p.l = rnd(24, 108);
        p.v = rnd(560, 1180);
      }
      if (p.x < -160) { p.x = PANE.w + rnd(10, 260); }
      if (p.x > PANE.w + 320) { p.x = -140; }
    }
    for (i = 0; i < mist.length; i++) {
      p = mist[i];
      p.x -= p.v * dt;
      p.y += Math.sin(timeSec * 0.25 + p.ph) * 2.2 * dt;
      if (p.x + p.r < -60) { p.x = PANE.w + p.r; }
    }
  }

  function updateSnow(dt) {
    var i, p;
    var g = 10 + 30 * (0.5 + 0.5 * Math.sin(timeSec * 0.29));
    for (i = 0; i < snow.length; i++) {
      p = snow[i];
      p.y += p.v * dt;
      p.x += (Math.sin(timeSec * 0.55 + p.ph) * p.sw + g * (0.45 + 0.30 * p.layer)) * dt;
      if (p.y > PANE.h + 30) {
        p.y = rnd(-90, -10);
        p.x = rnd(-40, PANE.w + 40);
      }
      if (p.x > PANE.w + 40) { p.x = -35; }
      if (p.x < -45) { p.x = PANE.w + 35; }
    }
  }

  function updateWind(dt) {
    var i, p;
    for (i = 0; i < wind.length; i++) {
      p = wind[i];
      p.x -= p.v * dt;
      p.y += p.v * (p.gust ? 0.05 : 0.16) * dt;
      if (p.x + p.l < -240) {
        p.x = PANE.w + rnd(60, 380);
        p.y = p.gust ? rnd(20, PANE.h - 20) : rnd(-40, PANE.h + 20);
      }
      if (p.y > PANE.h + 60) { p.y = rnd(-60, -10); }
    }
    for (i = 0; i < leaves.length; i++) {
      p = leaves[i];
      p.x -= p.v * dt;
      p.y += (Math.sin(timeSec * 2.1 + p.ph) * 62 + 42) * dt;
      p.rot += p.spin * dt;
      if (p.x < -40) {
        p.x = PANE.w + rnd(10, 200);
        p.y = rnd(0, PANE.h);
      }
      if (p.y > PANE.h + 30) { p.y = -20; }
    }
  }

  function updateSteam(dt) {
    var i, p;
    for (i = 0; i < steam.length; i++) {
      p = steam[i];
      p.age += dt;
      if (p.age > p.life) {
        steam[i] = newSteam(0);
      }
    }
  }

  /* ------------------------------------------------------------ 그리기 */
  function tintAlpha(m) {
    if (m === 'rain') { return 0.200; }
    if (m === 'snow') { return 0.085; }
    return 0.055;
  }

  function tintColor(m) {
    if (m === 'rain') { return 'rgba(24,38,62,'; }
    if (m === 'snow') { return 'rgba(206,220,238,'; }
    return 'rgba(150,164,186,';
  }

  function drawTint(c, m, a) {
    if (a <= 0.002) { return; }
    c.globalAlpha = a;
    c.fillStyle = tintColor(m) + '1)';
    c.fillRect(0, 0, PANE.w, PANE.h);
    c.globalAlpha = 1;
  }

  function drawRain(c, k) {
    var i, b, bk, list, p, drew;
    c.globalAlpha = k;

    /* 흐린 유리 느낌의 옅은 안개 */
    for (i = 0; i < mist.length; i++) {
      p = mist[i];
      c.globalAlpha = k * p.a;
      c.drawImage(blobMistCv, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
    }

    /* 빗줄기 — 알파·두께가 같은 것끼리 한 번에 긋는다 */
    c.lineCap = 'round';
    for (b = 0; b < rainBuckets.length; b++) {
      bk = rainBuckets[b];
      list = bk.parts;
      drew = false;
      c.globalAlpha = k;
      c.strokeStyle = bk.style;
      c.lineWidth = bk.w;
      c.beginPath();
      for (i = 0; i < list.length; i++) {
        p = list[i];
        if (!p.on) { continue; }
        c.moveTo(p.x, p.y);
        c.lineTo(p.x + p.l * RAIN_ANGLE, p.y - p.l);
        drew = true;
      }
      if (drew) { c.stroke(); }
    }
    c.globalAlpha = 1;
  }

  function drawSnow(c, k) {
    var i, p, spr, R;
    for (i = 0; i < snow.length; i++) {
      p = snow[i];
      if (!p.on) { continue; }
      if (p.layer === 2) {
        spr = blobBokehCv;
        R = p.r * 2.6;
      } else {
        spr = blobSnowCv;
        R = p.r * (p.layer === 0 ? 2.2 : 2.4);
      }
      c.globalAlpha = k * p.a;
      c.drawImage(spr, p.x - R, p.y - R, R * 2, R * 2);
    }
    c.globalAlpha = 1;
  }

  function drawWind(c, k) {
    var i, p, ang, ca, sa, spr, hh;
    var base = sWX;

    /* 빠른 돌풍선 + 넓은 돌풍 띠 */
    for (i = 0; i < wind.length; i++) {
      p = wind[i];
      if (!p.on) { continue; }
      ang = -Math.atan(p.gust ? 0.05 : 0.16);
      ca = Math.cos(ang);
      sa = Math.sin(ang);
      c.setTransform(base * ca, base * sa, -base * sa, base * ca, base * p.x, base * p.y);
      c.globalAlpha = k * p.a;
      spr = p.dk ? windDarkCv : windLightCv;
      hh = p.w * 2.0;
      c.drawImage(spr, 0, -hh / 2, p.l, hh);
    }

    /* 바람에 날리는 나뭇잎 */
    for (i = 0; i < leaves.length; i++) {
      p = leaves[i];
      if (!p.on) { continue; }
      ca = Math.cos(p.rot);
      sa = Math.sin(p.rot);
      c.setTransform(base * ca, base * sa, -base * sa, base * ca, base * p.x, base * p.y);
      c.globalAlpha = k * p.a;
      c.drawImage(leafCvs[p.ci], -p.r * 1.15, -p.r * 1.15, p.r * 2.3, p.r * 2.3);
    }

    c.setTransform(base, 0, 0, base, 0, 0);
    c.globalAlpha = 1;
  }

  function drawSteamLayer(c) {
    var i, p, x, y, a, t, rr;
    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < steam.length; i++) {
      p = steam[i];
      t = p.age / p.life;
      if (t >= 1) { continue; }
      x = MUG.cx + p.x0 + Math.sin(p.ph + p.age * p.spin * 2.2) * p.amp * (0.30 + t * 1.45);
      y = MUG.cy - 4 - p.age * p.rise;
      a = Math.sin(Math.PI * (0.16 + t * 0.84)) * p.a * (1 - t * 0.5);
      if (a <= 0.001) { continue; }
      rr = p.r * (0.85 + t * 1.65);
      c.globalAlpha = a;
      c.drawImage(blobSteamCv, x - rr, y - rr, rr * 2, rr * 2);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  /* 실내 호박빛 한 점 */
  function glowAt(c, x, y, rx, ry, a) {
    if (a <= 0.002) { return; }
    c.globalAlpha = a;
    c.setTransform(sFX * rx / 64, 0, 0, sFX * ry / 64, sFX * x, sFX * y);
    c.drawImage(blobWarmCv, -64, -64, 128, 128);
  }

  /* 바깥이 거셀수록 실내는 더 고요하고 따뜻하게 (아주 느린 호흡) */
  function drawWarmth(c) {
    var t = timeSec;
    var b1 = 1 + Math.sin(t * 0.50) * 0.09 + Math.sin(t * 0.17 + 1.7) * 0.045;
    var b2 = 1 + Math.sin(t * 0.37 + 2.3) * 0.07;
    var w = warmNow;

    c.globalCompositeOperation = 'lighter';

    /* 서재 선반의 간접 조명 */
    glowAt(c, 72, 216, 178, 112, 0.170 * b1 * w);
    /* 데스크 램프 갓 아래 빛무리 */
    glowAt(c, 34, 372, 104, 94, 0.165 * b1 * w);
    glowAt(c, 64, 424, 292, 232, 0.075 * b1 * w);
    /* 방 안 전체의 아주 옅은 온기 */
    glowAt(c, 200, 560, 560, 430, 0.050 * b2 * w);
    /* 책상 앞쪽과 왼쪽 벽의 넓은 온기 */
    glowAt(c, 640, 1010, 620, 250, 0.055 * b2 * w);
    glowAt(c, 120, 620, 290, 320, 0.035 * b1 * w);
    /* 폴 바셋 머그잔 둘레 */
    glowAt(c, 1296, 776, 162, 128, 0.165 * b2 * w);
    glowAt(c, 1288, 704, 96, 70, 0.095 * b2 * w);
    /* 창가 벽의 은은한 반사 */
    glowAt(c, 1150, 640, 240, 170, 0.030 * w);

    c.setTransform(sFX, 0, 0, sFX, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  function drawRecordLayer(c) {
    var k = LP.ry / LP.rx;

    /* 회전하는 광택 — 원판 평면을 눌러 그린 뒤 돌린다 */
    c.save();
    c.translate(LP.cx, LP.cy);
    c.scale(1, k);
    c.rotate(lpAngle);
    c.globalAlpha = 0.9;
    c.drawImage(sheenCv, -sheenCv.width / 2, -sheenCv.height / 2);
    c.globalAlpha = 1;
    c.restore();

    /* 라벨 눈금 (조금 더 진하게 보이도록 별도 패스) */
    c.save();
    c.translate(LP_LABEL.cx, LP_LABEL.cy);
    c.scale(1, LP_LABEL.ry / LP_LABEL.rx);
    c.rotate(lpAngle);
    c.globalAlpha = 0.75;
    c.drawImage(labelCv, -labelCv.width / 2, -labelCv.height / 2);
    c.globalAlpha = 1;
    c.restore();
  }

  /* ------------------------------------------------------------ 렌더 */
  function renderWeather() {
    if (!wxc) { return; }
    var c = wxc;

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, wx.width, wx.height);
    c.setTransform(sWX, 0, 0, sWX, 0, 0);

    /* 배경 톤 — 비는 차가운 슬레이트, 눈은 겨울 안개 */
    if (!switching) {
      drawTint(c, curMode, tintAlpha(curMode));
    } else {
      drawTint(c, curMode, tintAlpha(curMode) * (1 - fadeT));
      drawTint(c, nextMode, tintAlpha(nextMode) * fadeT);
    }

    if (!switching) {
      drawMode(c, curMode, 1);
    } else {
      drawMode(c, curMode, 1 - fadeT);
      drawMode(c, nextMode, fadeT);
    }

    /* --- 창유리 마스크 (destination-in) --- */
    if (maskCv) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(maskCv, 0, 0);
      c.globalCompositeOperation = 'source-over';
    }
  }

  function drawMode(c, m, k) {
    if (k <= 0.004) { return; }
    if (m === 'rain') { drawRain(c, k); }
    else if (m === 'snow') { drawSnow(c, k); }
    else { drawWind(c, k); }
    c.setTransform(sWX, 0, 0, sWX, 0, 0);
  }

  function renderFx() {
    if (!fxc) { return; }
    var c = fxc;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, fx.width, fx.height);
    c.setTransform(sFX, 0, 0, sFX, 0, 0);
    drawWarmth(c);
    drawSteamLayer(c);
    drawRecordLayer(c);
  }

  /* ------------------------------------------------------ 자동 품질 조절 */
  function setDensity(lv) {
    var q = PERF_STEPS[lv], i;
    perfLv = lv;
    for (i = 0; i < rain.length; i++) { rain[i].on = Math.random() < q; }
    for (i = 0; i < snow.length; i++) { snow[i].on = Math.random() < q; }
    for (i = 0; i < wind.length; i++) { wind[i].on = Math.random() < q; }
    for (i = 0; i < leaves.length; i++) { leaves[i].on = Math.random() < q; }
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
    lpAngle += dt * LP_SPEED;
    if (lpAngle > Math.PI * 2) { lpAngle -= Math.PI * 2; }

    updateWeather(dt);
    updateRain(dt);
    updateSnow(dt);
    updateWind(dt);
    updateSteam(dt);
    updateWarm(dt);

    renderWeather();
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

  function pause() {
    paused = true;
  }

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
