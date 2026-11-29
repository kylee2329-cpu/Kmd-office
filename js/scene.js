/* =========================================================================
   scene.js — KMD 사무실 디지털 액자 장면 애니메이션
   iPad mini 2 / iOS 12.5.7 Safari 대응: 엄격한 ES5 (var, function, for)
   - 창밖 날씨(비·눈·강풍): assets/window-mask.png 를 destination-in 으로 마스킹
   - 폴 바셋 머그 위 김(S-curve)
   - 크로슬리 턴테이블 LP 회전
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
  var RAIN_ANGLE = 0.30;   /* 빗줄기 기울기(dx/dy) */

  /* ---------------------------------------------------------------- 상태 */
  var fx = null, fxc = null;          /* 실내 레이어 캔버스 */
  var wx = null, wxc = null;          /* 날씨 레이어 캔버스 */
  var maskImg = null;
  var maskCv = null;      /* 창 크기에 맞춰 미리 축소해 둔 마스크(매 프레임 재확대 방지) */
  var sheenCv = null, labelCv = null;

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

  var rain = [], snow = [], wind = [], leaves = [], mist = [], steam = [];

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

  /* ------------------------------------------------------------ 파티클 준비 */
  function seedAll() {
    var i, j;

    /* --- 비 : 빗줄기 + 안개 --- */
    rain = [];
    for (i = 0; i < 150; i++) {
      rain.push({
        x: rnd(-80, PANE.w + 160),
        y: rnd(-120, PANE.h + 60),
        l: rnd(16, 50),
        v: rnd(430, 900),
        a: rnd(0.18, 0.50),
        w: rnd(1.7, 3.2),
        dk: Math.random() < 0.3
      });
    }
    mist = [];
    for (i = 0; i < 5; i++) {
      mist.push({
        x: rnd(0, PANE.w), y: rnd(60, PANE.h - 40),
        r: rnd(180, 340), v: rnd(4, 12),
        a: rnd(0.030, 0.070), ph: rnd(0, 6.28)
      });
    }

    /* --- 눈 : 3겹 깊이 --- */
    snow = [];
    for (j = 0; j < 3; j++) {
      var n = j === 0 ? 62 : (j === 1 ? 54 : 30);
      for (i = 0; i < n; i++) {
        snow.push({
          layer: j,
          x: rnd(-30, PANE.w + 30),
          y: rnd(-60, PANE.h + 30),
          r: j === 0 ? rnd(0.8, 1.4) : (j === 1 ? rnd(1.6, 2.5) : rnd(2.8, 4.4)),
          v: j === 0 ? rnd(14, 26) : (j === 1 ? rnd(28, 48) : rnd(50, 78)),
          sw: rnd(6, 26),
          ph: rnd(0, 6.28),
          a: j === 0 ? rnd(0.28, 0.5) : (j === 1 ? rnd(0.45, 0.7) : rnd(0.6, 0.9))
        });
      }
    }

    /* --- 강풍 : 빠른 돌풍선 + 넓은 돌풍 띠 + 나뭇잎 --- */
    wind = [];
    for (i = 0; i < 44; i++) {
      wind.push({
        gust: false,
        x: rnd(-200, PANE.w + 260),
        y: rnd(-40, PANE.h + 40),
        l: rnd(90, 260),
        v: rnd(700, 1250),
        a: rnd(0.20, 0.50),
        w: rnd(1.9, 3.6),
        dk: Math.random() < 0.32
      });
    }
    for (i = 0; i < 10; i++) {
      wind.push({
        gust: true,
        x: rnd(-300, PANE.w + 300),
        y: rnd(20, PANE.h - 20),
        l: rnd(380, 760),
        v: rnd(520, 820),
        a: rnd(0.06, 0.13),
        w: rnd(14, 34),
        dk: Math.random() < 0.25
      });
    }
    leaves = [];
    for (i = 0; i < 22; i++) {
      leaves.push({
        x: rnd(0, PANE.w), y: rnd(0, PANE.h),
        r: rnd(3.0, 7.0),
        v: rnd(170, 380),
        rot: rnd(0, 6.28),
        spin: rnd(-7, 7),
        ph: rnd(0, 6.28),
        c: ['#c98b3c', '#a9743a', '#8d7a3e', '#b5642c', '#6f7f45'][i % 5],
        a: rnd(0.45, 0.85)
      });
    }

    /* --- 김 --- */
    steam = [];
    for (i = 0; i < 20; i++) {
      steam.push(newSteam(rnd(0, 6.0)));
    }
  }

  function newSteam(t) {
    return {
      age: t,
      life: rnd(4.6, 7.4),
      x0: rnd(-26, 26),
      rise: rnd(26, 44),
      amp: rnd(7, 20),
      ph: rnd(0, 6.28),
      spin: rnd(0.25, 0.6),
      r: rnd(11, 24),
      a: rnd(0.10, 0.20)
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

  /* ------------------------------------------------------------ 업데이트 */
  function updateRain(dt) {
    var i, p;
    for (i = 0; i < rain.length; i++) {
      p = rain[i];
      p.y += p.v * dt;
      p.x -= p.v * RAIN_ANGLE * dt;
      if (p.y > PANE.h + 70) {
        p.y = rnd(-140, -30);
        p.x = rnd(-60, PANE.w + 140);
        p.l = rnd(16, 50);
        p.v = rnd(430, 900);
        p.a = rnd(0.18, 0.50);
        p.dk = Math.random() < 0.3;
      }
      if (p.x < -110) { p.x = PANE.w + rnd(20, 140); }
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
    for (i = 0; i < snow.length; i++) {
      p = snow[i];
      p.y += p.v * dt;
      p.x += (Math.sin(timeSec * 0.55 + p.ph) * p.sw + 10) * dt;
      if (p.y > PANE.h + 20) {
        p.y = rnd(-80, -10);
        p.x = rnd(-20, PANE.w + 20);
      }
      if (p.x > PANE.w + 30) { p.x = -25; }
      if (p.x < -30) { p.x = PANE.w + 25; }
    }
  }

  function updateWind(dt) {
    var i, p;
    for (i = 0; i < wind.length; i++) {
      p = wind[i];
      p.x -= p.v * dt;
      p.y += p.v * 0.16 * dt;
      if (p.x + p.l < -200) {
        p.x = PANE.w + rnd(60, 340);
        p.y = p.gust ? rnd(20, PANE.h - 20) : rnd(-40, PANE.h + 20);
      }
      if (p.y > PANE.h + 50) { p.y = rnd(-60, -10); }
    }
    for (i = 0; i < leaves.length; i++) {
      p = leaves[i];
      p.x -= p.v * dt;
      p.y += (Math.sin(timeSec * 2.1 + p.ph) * 60 + 40) * dt;
      p.rot += p.spin * dt;
      if (p.x < -30) {
        p.x = PANE.w + rnd(10, 160);
        p.y = rnd(0, PANE.h);
      }
      if (p.y > PANE.h + 20) { p.y = -15; }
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
  function washBase(m) {
    if (m === 'rain') { return 0.11; }
    if (m === 'snow') { return 0.055; }
    return 0.040;
  }

  function drawWash(c, a) {
    if (a <= 0.002) { return; }
    c.globalAlpha = a;
    c.fillStyle = 'rgba(22,30,44,1)';
    c.fillRect(0, 0, PANE.w, PANE.h);
    c.globalAlpha = 1;
  }

  function drawRain(c, k) {
    var i, p, w;
    c.globalAlpha = k;

    /* 흐린 유리 느낌의 옅은 안개 */
    for (i = 0; i < mist.length; i++) {
      p = mist[i];
      var g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      g.addColorStop(0, 'rgba(196,210,226,' + p.a + ')');
      g.addColorStop(1, 'rgba(196,210,226,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      c.fill();
    }

    c.lineCap = 'round';
    for (i = 0; i < rain.length; i++) {
      p = rain[i];
      w = p.w;
      c.strokeStyle = p.dk ? ('rgba(48,60,80,' + (p.a * 0.62) + ')')
                           : ('rgba(212,228,248,' + p.a + ')');
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x + p.l * RAIN_ANGLE, p.y - p.l);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  function drawSnow(c, k) {
    var i, p, g;
    c.globalAlpha = k;
    for (i = 0; i < snow.length; i++) {
      p = snow[i];
      if (p.layer === 0) {
        c.fillStyle = 'rgba(255,255,255,' + p.a + ')';
        c.beginPath();
        c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        c.fill();
      } else {
        g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 1.9);
        g.addColorStop(0, 'rgba(255,255,255,' + p.a + ')');
        g.addColorStop(0.55, 'rgba(248,252,255,' + (p.a * 0.55) + ')');
        g.addColorStop(1, 'rgba(240,248,255,0)');
        c.fillStyle = g;
        c.beginPath();
        c.arc(p.x, p.y, p.r * 1.9, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.globalAlpha = 1;
  }

  function drawWind(c, k) {
    var i, p;
    c.globalAlpha = k;

    /* 돌풍 띠 */
    c.lineCap = 'round';
    for (i = 0; i < wind.length; i++) {
      p = wind[i];
      var tilt = p.gust ? 0.05 : 0.16;
      var g = c.createLinearGradient(p.x, p.y, p.x + p.l, p.y - p.l * tilt);
      var cr = p.dk ? '44,56,70,' : '236,244,254,';
      g.addColorStop(0, 'rgba(' + cr + '0)');
      g.addColorStop(p.gust ? 0.5 : 0.72, 'rgba(' + cr + p.a + ')');
      g.addColorStop(1, 'rgba(' + cr + '0)');
      c.strokeStyle = g;
      c.lineWidth = p.w;
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x + p.l, p.y - p.l * tilt);
      c.stroke();
    }

    /* 바람에 날리는 나뭇잎 */
    for (i = 0; i < leaves.length; i++) {
      p = leaves[i];
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.globalAlpha = k * p.a;
      c.fillStyle = p.c;
      c.beginPath();
      c.moveTo(0, -p.r);
      c.quadraticCurveTo(p.r * 0.95, -p.r * 0.2, 0, p.r);
      c.quadraticCurveTo(-p.r * 0.95, -p.r * 0.2, 0, -p.r);
      c.fill();
      c.restore();
    }
    c.globalAlpha = 1;
  }

  function drawSteamLayer(c) {
    var i, p, x, y, a, g, t;
    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < steam.length; i++) {
      p = steam[i];
      t = p.age / p.life;
      if (t >= 1) { continue; }
      x = MUG.cx + p.x0 + Math.sin(p.ph + p.age * p.spin * 2.6) * p.amp * (0.35 + t * 1.5);
      y = MUG.cy - 6 - p.age * p.rise;
      a = Math.sin(Math.PI * (0.12 + t * 0.88)) * p.a * (1 - t * 0.55);
      if (a <= 0.001) { continue; }
      var rr = p.r * (0.7 + t * 1.5);
      g = c.createRadialGradient(x, y, 0, x, y, rr);
      g.addColorStop(0, 'rgba(255,250,240,' + a + ')');
      g.addColorStop(0.45, 'rgba(250,246,236,' + (a * 0.55) + ')');
      g.addColorStop(1, 'rgba(245,240,230,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, rr, 0, Math.PI * 2);
      c.fill();
    }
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

    /* 배경 톤 (비/눈 올 때 유리가 살짝 가라앉는다) */
    if (!switching) {
      drawWash(c, washBase(curMode));
    } else {
      drawWash(c, washBase(curMode) * (1 - fadeT));
      drawWash(c, washBase(nextMode) * fadeT);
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
  }

  function renderFx() {
    if (!fxc) { return; }
    var c = fxc;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, fx.width, fx.height);
    c.setTransform(sFX, 0, 0, sFX, 0, 0);
    drawSteamLayer(c);
    drawRecordLayer(c);
  }

  function step(dt) {
    timeSec += dt;
    lpAngle += dt * 0.31;             /* 약 18°/초 */
    if (lpAngle > Math.PI * 2) { lpAngle -= Math.PI * 2; }

    updateWeather(dt);
    updateRain(dt);
    updateSnow(dt);
    updateWind(dt);
    updateSteam(dt);

    renderWeather();
    renderFx();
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
