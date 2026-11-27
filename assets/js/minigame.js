/* ==========================================================================
 * 하얀감염 (White Infection) — 공식 웹 교범 내장형 경량 전술 체험판 (V2.2.01 기반)
 * 외부 라이브러리·외부 통신 0건, 순수 HTML5 Canvas + WebAudio 자체 구동
 * ========================================================================== */
(() => {
  "use strict";

  const canvas = document.getElementById("wi-minigame");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  const VIEW_W = 960;
  const VIEW_H = 540;
  const WORLD_SIZE = 2200;
  const EXPOSURE_DELAY_S = 1.8;

  // --- Sprite Bank (./assets/sprites/*.png) ---
  const SPRITE_FILES = {
    body8: "body_base_24x36_8dir.png",
    vestRok: "vest_rok_24x36.png",
    vestPmc: "vest_pmc_24x36.png",
    vestNk: "vest_nk_24x36.png",
    wpnRifle: "wpn_k2c1_32x12.png",
    wpnSniper: "wpn_sniper_m24_40x12.png",
    wpnShotgun: "wpn_shotgun_ksg_34x12.png",
    inf1: "tier1_prey_24x32.png",
    inf2: "tier2_whiteshell_30x38.png",
    inf3: "tier3_whitehorn_34x40.png",
    infBoss: "tier6_whitelord_48x64.png",
    barrel: "barrel_red_explosive.png",
    crateClosed: "chest_mil_weapon_closed.png",
    crateOpened: "chest_mil_weapon_opened.png",
    bagClosed: "chest_duffel_bag_closed.png",
    bagOpened: "chest_duffel_bag_opened.png",
    cabin: "building_zakov_wood_cabin_4x3.png",
    rv: "vehicle_campervan_rv_3x2.png",
    sandbag: "sandbag_h.png",
    treeWhite: "tree_pine_white_infected_2x2.png",
    flare: "zone_extraction_flare_2x2.png",
    itemRifle: "item_wpn_k2c1_64x32.png",
    itemMag: "item_mag_stanag_16x32.png",
    itemMed: "item_medkit_16x16.png",
    itemInj: "item_injector_16x32.png",
    itemNuc: "item_white_nucleus_16x32.png",
    itemAmmo: "item_bullets_16x16.png"
  };

  const sprites = {};
  for (const [key, fname] of Object.entries(SPRITE_FILES)) {
    const img = new Image();
    img.src = `./assets/sprites/${fname}`;
    sprites[key] = img;
  }

  function readyImg(key) {
    const im = sprites[key];
    return im && im.complete && im.naturalWidth > 0 ? im : null;
  }

  // --- Lightweight WebAudio Procedural SFX ---
  let audioCtx = null;
  let soundEnabled = true;

  function ensureAudio() {
    if (!soundEnabled) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playSfx(kind) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    if (kind === "shot" || kind === "enemy_shot" || kind === "explosion") {
      const dur = kind === "explosion" ? 0.36 : 0.09;
      const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * dur), ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        const env = Math.pow(1 - i / d.length, kind === "explosion" ? 1.5 : 2.6);
        d[i] = (Math.random() * 2 - 1) * env;
      }
      const src = ac.createBufferSource();
      src.buffer = buf;
      const flt = ac.createBiquadFilter();
      flt.type = kind === "explosion" ? "lowpass" : "bandpass";
      flt.frequency.value = kind === "explosion" ? 190 : kind === "enemy_shot" ? 950 : 1350;
      const gain = ac.createGain();
      gain.gain.value = kind === "explosion" ? 0.32 : kind === "enemy_shot" ? 0.10 : 0.16;
      src.connect(flt).connect(gain).connect(ac.destination);
      src.start(now);
    } else {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = kind === "headshot" ? "triangle" : "sine";
      osc.frequency.setValueAtTime(
        kind === "headshot" ? 1180 : kind === "reload" ? 420 : kind === "warn" ? 660 : 520,
        now
      );
      if (kind === "headshot") osc.frequency.exponentialRampToValueAtTime(1680, now + 0.09);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain).connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    }
  }

  // --- Input & UI State ---
  const keys = {};
  const mouse = { x: VIEW_W * 0.65, y: VIEW_H * 0.5, lmb: false, rmb: false, ctrl: false };
  let showFormationCircles = true;
  let state = null;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function dist(ax, ay, bx, by) {
    return Math.hypot(bx - ax, by - ay);
  }

  function segmentIntersectsRect(x0, y0, x1, y1, rx, ry, rw, rh) {
    let t0 = 0;
    let t1 = 1;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const checks = [
      [-dx, x0 - rx],
      [dx, rx + rw - x0],
      [-dy, y0 - ry],
      [dy, ry + rh - y0]
    ];
    for (const [p, q] of checks) {
      if (Math.abs(p) < 1e-6) {
        if (q < 0) return false;
      } else {
        const r = q / p;
        if (p < 0) {
          if (r > t1) return false;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return false;
          if (r < t1) t1 = r;
        }
      }
    }
    return t0 <= t1;
  }

  function segmentHitsCircle(x0, y0, x1, y1, cx, cy, rad) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-6) return dist(x0, y0, cx, cy) <= rad;
    const t = clamp(((cx - x0) * dx + (cy - y0) * dy) / lenSq, 0, 1);
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    return dist(px, py, cx, cy) <= rad;
  }

  function isLineBlocked(x0, y0, x1, y1, walls, smokes) {
    for (const w of walls) {
      if (segmentIntersectsRect(x0, y0, x1, y1, w.x, w.y, w.w, w.h)) return true;
    }
    for (const s of smokes) {
      if (segmentHitsCircle(x0, y0, x1, y1, s.x, s.y, s.r)) return true;
    }
    return false;
  }

  function moveWithWalls(px, py, dx, dy, walls, radius) {
    let nx = clamp(px + dx, 48, WORLD_SIZE - 48);
    for (const w of walls) {
      if (nx + radius > w.x && nx - radius < w.x + w.w && py + radius > w.y && py - radius < w.y + w.h) {
        nx = px;
        break;
      }
    }
    let ny = clamp(py + dy, 48, WORLD_SIZE - 48);
    for (const w of walls) {
      if (nx + radius > w.x && nx - radius < w.x + w.w && ny + radius > w.y && ny - radius < w.y + w.h) {
        ny = py;
        break;
      }
    }
    return { x: nx, y: ny };
  }

  // --- Mini Tetris Grid Helper ---
  function createGrid(w, h) {
    return { w, h, items: [], nextUid: 1 };
  }

  function canPlace(grid, tx, ty, iw, ih, ignoreUid) {
    if (tx < 0 || ty < 0 || tx + iw > grid.w || ty + ih > grid.h) return false;
    for (const it of grid.items) {
      if (it.uid === ignoreUid) continue;
      if (tx < it.x + it.w && tx + iw > it.x && ty < it.y + it.h && ty + ih > it.y) return false;
    }
    return true;
  }

  function autoInsert(grid, def) {
    for (let y = 0; y <= grid.h - def.h; y++) {
      for (let x = 0; x <= grid.w - def.w; x++) {
        if (canPlace(grid, x, y, def.w, def.h, -1)) {
          grid.items.push({
            uid: grid.nextUid++,
            id: def.id,
            name: def.name,
            sprite: def.sprite,
            x,
            y,
            w: def.w,
            h: def.h,
            unrotW: def.w,
            unrotH: def.h,
            rotated: false,
            count: def.count || 1
          });
          return true;
        }
      }
    }
    return false;
  }

  function resetRaid() {
    const walls = [
      { x: 520, y: 880, w: 190, h: 44 },
      { x: 860, y: 720, w: 44, h: 210 },
      { x: 1080, y: 1040, w: 220, h: 44 },
      { x: 1320, y: 680, w: 46, h: 220 },
      { x: 1480, y: 1180, w: 210, h: 44 },
      { x: 760, y: 1360, w: 210, h: 44 },
      { x: 1660, y: 820, w: 46, h: 210 }
    ];

    const covers = [
      { x: 430, y: 1060 },
      { x: 740, y: 980 },
      { x: 990, y: 860 },
      { x: 1240, y: 940 },
      { x: 1540, y: 980 }
    ];

    const barrels = [
      { x: 790, y: 900, hp: 45, exploded: false },
      { x: 920, y: 830, hp: 45, exploded: false },
      { x: 1390, y: 960, hp: 45, exploded: false },
      { x: 1510, y: 1040, hp: 45, exploded: false },
      { x: 1120, y: 1310, hp: 45, exploded: false }
    ];

    const bag = createGrid(6, 5);
    autoInsert(bag, { id: "k2c1", name: "K2C1 돌격소총", sprite: "itemRifle", w: 3, h: 2, count: 1 });
    autoInsert(bag, { id: "mag", name: "예비 탄창(30발)", sprite: "itemMag", w: 1, h: 2, count: 1 });
    autoInsert(bag, { id: "med", name: "야전 구급상자", sprite: "itemMed", w: 2, h: 2, count: 2 });

    const crate1 = createGrid(5, 4);
    autoInsert(crate1, { id: "nucleus", name: "백화 고순도 핵", sprite: "itemNuc", w: 1, h: 2, count: 1 });
    autoInsert(crate1, { id: "ammo", name: "5.56mm 철갑탄", sprite: "itemAmmo", w: 1, h: 1, count: 30 });

    state = {
      started: true,
      outcome: null, // "extracted" | "downed"
      elapsed: 0,
      player: {
        x: 320,
        y: 1120,
        hp: 160,
        maxHp: 160,
        stamina: 100,
        aimRad: 0,
        walkT: 0,
        secondWind: 1,
        fireModeIdx: 2, // 0: 단발, 1: 3점사, 2: 연발
        burstLeft: 0,
        burstTimer: 0,
        fireCd: 0,
        chamberRound: 1,
        activeMag: { label: "A탄창", rounds: 30, max: 30 },
        spareMags: [
          { label: "B탄창", rounds: 30, max: 30 },
          { label: "C탄창", rounds: 24, max: 30 }
        ],
        smokesLeft: 3
      },
      formation: { rp: 135, ra: 68 },
      allies: [
        { name: "한결 [소총]", x: 265, y: 1075, hp: 140, maxHp: 140, aimRad: 0, fireCd: 0.4, dodgeCd: 0, catchingUp: false },
        { name: "서윤 [엄호]", x: 265, y: 1165, hp: 140, maxHp: 140, aimRad: 0, fireCd: 0.7, dodgeCd: 0, catchingUp: false }
      ],
      walls,
      covers,
      barrels,
      trees: [
        { x: 240, y: 840 }, { x: 610, y: 680 }, { x: 1180, y: 620 },
        { x: 1680, y: 600 }, { x: 540, y: 1440 }, { x: 1420, y: 1480 }, { x: 1860, y: 1280 }
      ],
      enemies: [
        { id: 1, role: "rifle", label: "북방 소총병", x: 830, y: 920, hp: 95, maxHp: 95, exposure: 0, cd: 0.4, aimRad: Math.PI },
        { id: 2, role: "infected1", label: "백화 피식자", x: 740, y: 1160, hp: 70, maxHp: 70, exposure: 0, cd: 0, aimRad: Math.PI },
        { id: 3, role: "shotgun", label: "돌격 산탄병", x: 1160, y: 940, hp: 110, maxHp: 110, exposure: 0, cd: 0.6, aimRad: Math.PI },
        { id: 4, role: "sniper", label: "지정 저격수", x: 1440, y: 780, hp: 85, maxHp: 85, exposure: 0, cd: 1.1, aimRad: Math.PI },
        { id: 5, role: "infected2", label: "백화 외피체", x: 1260, y: 1220, hp: 115, maxHp: 115, exposure: 0, cd: 0, aimRad: Math.PI },
        { id: 6, role: "rifle", label: "북방 분대장", x: 1560, y: 1060, hp: 120, maxHp: 120, exposure: 0, cd: 0.5, aimRad: Math.PI },
        { id: 7, role: "boss", label: "백화군주 [T6]", x: 1780, y: 980, hp: 230, maxHp: 230, exposure: 0, cd: 0.8, aimRad: Math.PI }
      ],
      lootNodes: [
        { id: 1, title: "군용 무기고 상자", x: 600, y: 1020, isCrate: true, grid: crate1, revealed: 0, revTimer: 0 }
      ],
      activeLootIdx: -1,
      bag,
      invOpen: false,
      invOffset: { x: 0, y: 0 },
      draggingWin: null,
      draggingItem: null,
      bullets: [],
      casings: [],
      blood: [],
      blasts: [],
      smokes: [],
      popups: [],
      hitmarker: { ttl: 0, head: false, kill: false },
      shake: 0,
      extractPad: { x: 1920, y: 1020, r: 78, timer: 5.0, inside: false },
      kills: 0,
      headshots: 0,
      banner: "작전 목표: 적 거점 돌파 · 백화 핵 확보 후 동쪽 녹색 탈출 신호탄(1920,1020)으로 이동하세요",
      bannerTtl: 6.0
    };
  }

  function countNucleiInBag() {
    let n = 0;
    for (const it of state.bag.items) {
      if (it.id === "nucleus") n += it.count;
    }
    return n;
  }

  function fireBullet(x, y, rad, fromSquad, speed, dmg, spreadRad, pellets) {
    const cnt = pellets || 1;
    for (let i = 0; i < cnt; i++) {
      const a = rad + (Math.random() - 0.5) * spreadRad;
      state.bullets.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        fromSquad,
        dmg,
        ttl: 1.35
      });
    }
    const ej = rad + Math.PI * 0.58 + (Math.random() - 0.5) * 0.35;
    state.casings.push({
      x: x - Math.cos(rad) * 4,
      y: y - Math.sin(rad) * 4,
      vx: Math.cos(ej) * (55 + Math.random() * 35),
      vy: Math.sin(ej) * (55 + Math.random() * 35),
      ttl: 9.0
    });
    if (state.casings.length > 70) state.casings.shift();
  }

  function tryPlayerShot() {
    const p = state.player;
    if (p.fireCd > 0 || state.invOpen || state.outcome) return;
    if (p.chamberRound <= 0 && p.activeMag.rounds <= 0) {
      playSfx("click");
      state.banner = "약실 빈 탄창 — [R] 키를 눌러 예비 탄창(B/C)으로 순환 교체하세요";
      state.bannerTtl = 2.4;
      p.fireCd = 0.22;
      return;
    }
    if (p.activeMag.rounds > 0) {
      p.activeMag.rounds -= 1;
    } else {
      p.chamberRound = 0;
    }
    const spread = mouse.rmb ? 0.018 : p.fireModeIdx === 2 ? 0.065 : 0.032;
    fireBullet(p.x + Math.cos(p.aimRad) * 18, p.y + Math.sin(p.aimRad) * 18, p.aimRad, true, 980, 34, spread, 1);
    p.fireCd = p.fireModeIdx === 0 ? 0.16 : 0.105;
    state.shake = Math.min(state.shake + 2.4, 7.0);
    playSfx("shot");

    // Alert nearby enemies toward gunshot direction
    for (const e of state.enemies) {
      if (dist(p.x, p.y, e.x, e.y) <= 720) {
        e.aimRad = Math.atan2(p.y - e.y, p.x - e.x);
      }
    }
  }

  function swapMagazine() {
    const p = state.player;
    if (p.spareMags.length === 0) return;
    let bestIdx = 0;
    for (let i = 1; i < p.spareMags.length; i++) {
      if (p.spareMags[i].rounds > p.spareMags[bestIdx].rounds) bestIdx = i;
    }
    const nextMag = p.spareMags.splice(bestIdx, 1)[0];
    p.spareMags.push(p.activeMag);
    p.activeMag = nextMag;
    if (p.chamberRound === 0 && p.activeMag.rounds > 0) {
      p.activeMag.rounds -= 1;
      p.chamberRound = 1;
    }
    playSfx("reload");
    state.banner = `실물 탄창 순환 교체 완료 -> [${p.activeMag.label} ${p.activeMag.rounds}+${p.chamberRound}발]`;
    state.bannerTtl = 2.5;
  }

  function detonateBarrel(b) {
    if (b.exploded) return;
    b.exploded = true;
    playSfx("explosion");
    state.shake = 13.0;
    state.blasts.push({ x: b.x, y: b.y, r: 12, maxR: 155, ttl: 0.42 });
    state.popups.push({ x: b.x - 24, y: b.y - 18, text: "연료통 유폭!", col: "#f6ad55", ttl: 1.1 });

    for (const e of state.enemies) {
      const d = dist(b.x, b.y, e.x, e.y);
      if (d <= 165) {
        const dmg = Math.round(165 * (1 - d / 195));
        e.hp -= dmg;
        state.popups.push({ x: e.x, y: e.y - 24, text: `-${dmg}`, col: "#f6ad55", ttl: 0.9 });
      }
    }
    for (const ob of state.barrels) {
      if (!ob.exploded && dist(b.x, b.y, ob.x, ob.y) <= 158) {
        ob.hp = 0;
        detonateBarrel(ob);
      }
    }
  }

  function spawnCorpseLoot(e) {
    const g = createGrid(5, 4);
    if (e.role === "boss" || e.role === "infected2") {
      autoInsert(g, { id: "nucleus", name: "백화 고순도 핵", sprite: "itemNuc", w: 1, h: 2, count: 1 });
      autoInsert(g, { id: "inj", name: "백화 중화 주사기", sprite: "itemInj", w: 1, h: 2, count: 1 });
    } else {
      autoInsert(g, { id: "mag", name: "노획 탄창(30발)", sprite: "itemMag", w: 1, h: 2, count: 1 });
      autoInsert(g, { id: "ammo", name: "5.56mm 탄환", sprite: "itemAmmo", w: 1, h: 1, count: 25 });
      if (Math.random() < 0.55) {
        autoInsert(g, { id: "nucleus", name: "백화 고순도 핵", sprite: "itemNuc", w: 1, h: 2, count: 1 });
      }
    }
    state.lootNodes.push({
      id: Date.now() + Math.random(),
      title: `${e.label} 전리품 배낭`,
      x: e.x,
      y: e.y,
      isCrate: false,
      grid: g,
      revealed: 0,
      revTimer: 0
    });
  }

  function currentCameraFocus() {
    const p = state.player;
    if (mouse.rmb && !state.invOpen) {
      const dx = clamp((mouse.x - VIEW_W * 0.5) * 0.45, -210, 210);
      const dy = clamp((mouse.y - VIEW_H * 0.5) * 0.45, -140, 140);
      return { x: p.x + dx, y: p.y + dy };
    }
    return { x: p.x, y: p.y };
  }

  function worldToScreen(wx, wy, cam) {
    return { x: VIEW_W * 0.5 + (wx - cam.x), y: VIEW_H * 0.5 + (wy - cam.y) };
  }

  function screenToWorld(sx, sy, cam) {
    return { x: cam.x + (sx - VIEW_W * 0.5), y: cam.y + (sy - VIEW_H * 0.5) };
  }

  // --- Inventory Window Geometry & Drag-and-Drop ---
  const CELL_PX = 42;
  function invRect() {
    return {
      x: clamp(130 + state.invOffset.x, 12, VIEW_W - 712),
      y: clamp(68 + state.invOffset.y, 12, VIEW_H - 412),
      w: 700,
      h: 400
    };
  }

  function bagOrigin() {
    const r = invRect();
    return { x: r.x + 28, y: r.y + 84 };
  }

  function lootOrigin() {
    const r = invRect();
    return { x: r.x + 436, y: r.y + 84 };
  }

  function tryOpenNearbyLoot() {
    const p = state.player;
    let best = -1;
    let bestD = 95;
    for (let i = 0; i < state.lootNodes.length; i++) {
      const d = dist(p.x, p.y, state.lootNodes[i].x, state.lootNodes[i].y);
      if (d <= bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      state.activeLootIdx = best;
      const ln = state.lootNodes[best];
      if (ln.revealed === 0 && ln.grid.items.length > 0) ln.revealed = 1;
      state.invOpen = true;
      playSfx("click");
      return true;
    }
    return false;
  }

  function applyQuickUseOrMag(it) {
    if (it.id === "mag") {
      state.player.spareMags.push({ label: "보급탄창", rounds: 30, max: 30 });
    } else if (it.id === "med" || it.id === "inj") {
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 45);
    }
  }

  function handleInvMouseDown(mx, my) {
    const r = invRect();
    // Close button
    if (mx >= r.x + r.w - 86 && mx <= r.x + r.w - 14 && my >= r.y + 8 && my <= r.y + 34) {
      state.invOpen = false;
      state.draggingItem = null;
      return true;
    }
    // Reset window offset button
    if (mx >= r.x + r.w - 188 && mx <= r.x + r.w - 94 && my >= r.y + 8 && my <= r.y + 34) {
      state.invOffset = { x: 0, y: 0 };
      return true;
    }
    // Title bar drag
    if (mx >= r.x && mx <= r.x + r.w - 190 && my >= r.y && my <= r.y + 38) {
      state.draggingWin = { dx: mx - state.invOffset.x, dy: my - state.invOffset.y };
      return true;
    }

    // Player bag pickup
    const bo = bagOrigin();
    const gx = Math.floor((mx - bo.x) / CELL_PX);
    const gy = Math.floor((my - bo.y) / CELL_PX);
    if (gx >= 0 && gy >= 0 && gx < state.bag.w && gy < state.bag.h) {
      const hit = state.bag.items.find((it) => gx >= it.x && gx < it.x + it.w && gy >= it.y && gy < it.y + it.h);
      if (hit) {
        state.draggingItem = { src: "bag", item: { ...hit } };
        playSfx("click");
        return true;
      }
    }

    // Secondary loot container pickup
    if (state.activeLootIdx >= 0) {
      const ln = state.lootNodes[state.activeLootIdx];
      const lo = lootOrigin();
      const lx = Math.floor((mx - lo.x) / CELL_PX);
      const ly = Math.floor((my - lo.y) / CELL_PX);
      if (lx >= 0 && ly >= 0 && lx < ln.grid.w && ly < ln.grid.h) {
        const idx = ln.grid.items.findIndex(
          (it, ii) => ii < ln.revealed && lx >= it.x && lx < it.x + it.w && ly >= it.y && ly < it.y + it.h
        );
        if (idx >= 0) {
          const hit = ln.grid.items[idx];
          if (mouse.ctrl) {
            if (autoInsert(state.bag, { id: hit.id, name: hit.name, sprite: hit.sprite, w: hit.unrotW, h: hit.unrotH, count: hit.count })) {
              applyQuickUseOrMag(hit);
              ln.grid.items.splice(idx, 1);
              playSfx("click");
            }
            return true;
          }
          state.draggingItem = { src: "loot", item: { ...hit } };
          playSfx("click");
          return true;
        }
      }
    }
    return mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h;
  }

  function handleInvMouseUp(mx, my) {
    state.draggingWin = null;
    if (!state.draggingItem) return;
    const drag = state.draggingItem;
    state.draggingItem = null;
    const it = drag.item;

    const bo = bagOrigin();
    const bwPx = state.bag.w * CELL_PX;
    const bhPx = state.bag.h * CELL_PX;
    if (mx >= bo.x && mx <= bo.x + bwPx && my >= bo.y && my <= bo.y + bhPx) {
      const tx = clamp(Math.floor((mx - bo.x - (it.w - 1) * CELL_PX * 0.3) / CELL_PX), 0, state.bag.w - 1);
      const ty = clamp(Math.floor((my - bo.y - (it.h - 1) * CELL_PX * 0.3) / CELL_PX), 0, state.bag.h - 1);
      if (drag.src === "bag") {
        if (canPlace(state.bag, tx, ty, it.w, it.h, it.uid)) {
          const orig = state.bag.items.find((x) => x.uid === it.uid);
          if (orig) {
            orig.x = tx;
            orig.y = ty;
            orig.w = it.w;
            orig.h = it.h;
            orig.rotated = it.rotated;
          }
        }
      } else if (state.activeLootIdx >= 0) {
        const ln = state.lootNodes[state.activeLootIdx];
        if (canPlace(state.bag, tx, ty, it.w, it.h, -1)) {
          const remIdx = ln.grid.items.findIndex((x) => x.uid === it.uid);
          if (remIdx >= 0) {
            ln.grid.items.splice(remIdx, 1);
            state.bag.items.push({ ...it, uid: state.bag.nextUid++, x: tx, y: ty });
            applyQuickUseOrMag(it);
          }
        }
      }
      playSfx("click");
      return;
    }

    if (state.activeLootIdx >= 0) {
      const ln = state.lootNodes[state.activeLootIdx];
      const lo = lootOrigin();
      if (mx >= lo.x && mx <= lo.x + ln.grid.w * CELL_PX && my >= lo.y && my <= lo.y + ln.grid.h * CELL_PX) {
        const tx = clamp(Math.floor((mx - lo.x) / CELL_PX), 0, ln.grid.w - 1);
        const ty = clamp(Math.floor((my - lo.y) / CELL_PX), 0, ln.grid.h - 1);
        if (drag.src === "bag" && canPlace(ln.grid, tx, ty, it.w, it.h, -1)) {
          const remIdx = state.bag.items.findIndex((x) => x.uid === it.uid);
          if (remIdx >= 0) {
            state.bag.items.splice(remIdx, 1);
            ln.grid.items.push({ ...it, uid: ln.grid.nextUid++, x: tx, y: ty });
            ln.revealed = ln.grid.items.length;
          }
        }
        playSfx("click");
      }
    }
  }

  // --- Simulation Step ---
  function step(dt) {
    if (!state || state.outcome) return;
    state.elapsed += dt;
    if (state.bannerTtl > 0) state.bannerTtl = Math.max(0, state.bannerTtl - dt);
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 24);
    if (state.hitmarker.ttl > 0) state.hitmarker.ttl = Math.max(0, state.hitmarker.ttl - dt);

    // Sequential loot reveal even while inventory is open
    if (state.invOpen && state.activeLootIdx >= 0) {
      const ln = state.lootNodes[state.activeLootIdx];
      if (ln.revealed < ln.grid.items.length) {
        ln.revTimer += dt;
        if (ln.revTimer >= 0.42) {
          ln.revTimer = 0;
          ln.revealed += 1;
          playSfx("click");
        }
      }
    }

    if (state.invOpen) return;

    const p = state.player;
    p.fireCd = Math.max(0, p.fireCd - dt);

    // Player movement
    let mx = 0;
    let my = 0;
    if (keys["KeyW"] || keys["ArrowUp"]) my -= 1;
    if (keys["KeyS"] || keys["ArrowDown"]) my += 1;
    if (keys["KeyA"] || keys["ArrowLeft"]) mx -= 1;
    if (keys["KeyD"] || keys["ArrowRight"]) mx += 1;
    const moving = mx !== 0 || my !== 0;
    if (moving) {
      const len = Math.hypot(mx, my);
      mx /= len;
      my /= len;
      p.walkT += dt * 9;
    }
    const sprinting = moving && (keys["ShiftLeft"] || keys["ShiftRight"]) && !mouse.rmb && p.stamina > 4;
    if (sprinting) p.stamina = Math.max(0, p.stamina - dt * 26);
    else p.stamina = Math.min(100, p.stamina + dt * 16);

    const spd = (sprinting ? 235 : 150) * (mouse.rmb ? 0.72 : 1.0);
    const moved = moveWithWalls(p.x, p.y, mx * spd * dt, my * spd * dt, state.walls, 13);
    p.x = moved.x;
    p.y = moved.y;

    const cam = currentCameraFocus();
    const wcur = screenToWorld(mouse.x, mouse.y, cam);
    p.aimRad = Math.atan2(wcur.y - p.y, wcur.x - p.x);

    // Firing (FullAuto hold or Burst)
    if (mouse.lmb && p.fireModeIdx === 2) {
      tryPlayerShot();
    }
    if (p.burstLeft > 0) {
      p.burstTimer -= dt;
      if (p.burstTimer <= 0) {
        p.burstLeft -= 1;
        p.burstTimer = 0.075;
        p.fireCd = 0;
        tryPlayerShot();
      }
    }

    // Dual-circle squad AI (overlap check + bullet dodge + autonomous cover fire)
    const maxOverlapDist = state.formation.rp + state.formation.ra;
    for (let idx = 0; idx < state.allies.length; idx++) {
      const al = state.allies[idx];
      al.fireCd = Math.max(0, al.fireCd - dt);
      al.dodgeCd = Math.max(0, al.dodgeCd - dt);
      const dToPlayer = dist(al.x, al.y, p.x, p.y);
      al.catchingUp = dToPlayer > maxOverlapDist;

      if (al.catchingUp) {
        // Separated from circle overlap -> stop all attacks and sprint straight back!
        const ang = Math.atan2(p.y - al.y, p.x - al.x);
        const stepP = moveWithWalls(al.x, al.y, Math.cos(ang) * 245 * dt, Math.sin(ang) * 245 * dt, state.walls, 12);
        al.x = stepP.x;
        al.y = stepP.y;
        al.aimRad = ang;
        continue;
      }

      // Predictive sideways bullet dodge inside circle
      let dodged = false;
      for (const b of state.bullets) {
        if (!b.fromSquad && dist(b.x, b.y, al.x, al.y) < 110) {
          const perp = Math.atan2(b.vy, b.vx) + (idx === 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
          const dp = moveWithWalls(al.x, al.y, Math.cos(perp) * 195 * dt, Math.sin(perp) * 195 * dt, state.walls, 12);
          al.x = dp.x;
          al.y = dp.y;
          dodged = true;
          break;
        }
      }

      if (!dodged) {
        const flankAng = p.aimRad + (idx === 0 ? -2.1 : 2.1);
        const goalX = p.x + Math.cos(flankAng) * (state.formation.rp * 0.72);
        const goalY = p.y + Math.sin(flankAng) * (state.formation.rp * 0.72);
        if (dist(al.x, al.y, goalX, goalY) > 14) {
          const ga = Math.atan2(goalY - al.y, goalX - al.x);
          const sp = moveWithWalls(al.x, al.y, Math.cos(ga) * 145 * dt, Math.sin(ga) * 145 * dt, state.walls, 12);
          al.x = sp.x;
          al.y = sp.y;
        }
      }

      // Engage visible enemies
      let bestE = null;
      let bestED = 620;
      for (const e of state.enemies) {
        const ed = dist(al.x, al.y, e.x, e.y);
        if (ed < bestED && !isLineBlocked(al.x, al.y, e.x, e.y, state.walls, state.smokes)) {
          bestED = ed;
          bestE = e;
        }
      }
      if (bestE) {
        al.aimRad = Math.atan2(bestE.y - al.y, bestE.x - al.x);
        if (al.fireCd <= 0) {
          fireBullet(al.x, al.y, al.aimRad, true, 900, 20, 0.05, 1);
          al.fireCd = 0.55 + idx * 0.12;
        }
      } else {
        al.aimRad = p.aimRad;
      }
    }

    // Enemies: Gunfire-range Squad Detection + 1.80s Exposure Delay!
    const friendlies = [{ x: p.x, y: p.y }, ...state.allies.map((a) => ({ x: a.x, y: a.y }))];
    for (const e of state.enemies) {
      e.cd = Math.max(0, e.cd - dt);
      const detectRange = e.role === "sniper" ? 780 : e.role.startsWith("infected") ? 560 : 690;
      let target = null;
      let bestD = detectRange;
      for (const f of friendlies) {
        const d = dist(e.x, e.y, f.x, f.y);
        if (d <= bestD && !isLineBlocked(e.x, e.y, f.x, f.y, state.walls, state.smokes)) {
          bestD = d;
          target = f;
        }
      }

      const neededDelay = e.role === "sniper" ? 2.0 : EXPOSURE_DELAY_S;
      if (target) {
        const prev = e.exposure;
        e.exposure = Math.min(neededDelay + 0.4, e.exposure + dt);
        e.lockedTarget = target;
        e.aimRad = Math.atan2(target.y - e.y, target.x - e.x);
        if (prev < 0.15 && e.exposure >= 0.15) playSfx("warn");

        if (e.exposure >= neededDelay) {
          if (e.role.startsWith("infected") || e.role === "boss") {
            const rushSpd = e.role === "boss" ? 132 : 162;
            const mv = moveWithWalls(e.x, e.y, Math.cos(e.aimRad) * rushSpd * dt, Math.sin(e.aimRad) * rushSpd * dt, state.walls, 14);
            e.x = mv.x;
            e.y = mv.y;
            if (dist(e.x, e.y, p.x, p.y) <= 28 && e.cd <= 0) {
              e.cd = 0.75;
              p.hp -= e.role === "boss" ? 24 : 14;
              state.shake = 6;
              state.popups.push({ x: p.x, y: p.y - 24, text: "-발톱 피격", col: "#fc8181", ttl: 0.8 });
            }
            if (e.role === "boss" && e.cd <= 0 && bestD > 90) {
              e.cd = 1.25;
              fireBullet(e.x, e.y, e.aimRad, false, 640, 22, 0.08, 3);
            }
          } else {
            // Human tactical roles: Rifleman / Shotgun rusher / Laser Sniper
            if (e.role === "shotgun" && bestD > 170) {
              const mv = moveWithWalls(e.x, e.y, Math.cos(e.aimRad) * 128 * dt, Math.sin(e.aimRad) * 128 * dt, state.walls, 13);
              e.x = mv.x;
              e.y = mv.y;
            }
            if (e.cd <= 0) {
              if (e.role === "shotgun") {
                fireBullet(e.x, e.y, e.aimRad, false, 700, 9, 0.18, 5);
                e.cd = 1.15;
              } else if (e.role === "sniper") {
                fireBullet(e.x, e.y, e.aimRad, false, 1180, 38, 0.008, 1);
                e.cd = 2.1;
              } else {
                fireBullet(e.x, e.y, e.aimRad, false, 840, 15, 0.045, 1);
                e.cd = 0.65;
              }
              playSfx("enemy_shot");
            }
          }
        }
      } else {
        e.exposure = Math.max(0, e.exposure - dt * 1.25);
        e.lockedTarget = null;
      }
    }

    // Bullets & 5x5 micro-tile zone hit calculation
    for (let i = state.bullets.length - 1; i >= 0; i--) {
      const b = state.bullets[i];
      const ox = b.x;
      const oy = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.ttl -= dt;
      if (b.ttl <= 0 || isLineBlocked(ox, oy, b.x, b.y, state.walls, [])) {
        state.bullets.splice(i, 1);
        continue;
      }

      // Check explosive barrels (segment sweep — zero tunneling!)
      let hitBarrel = false;
      for (const br of state.barrels) {
        if (!br.exploded && segmentHitsCircle(ox, oy, b.x, b.y, br.x, br.y, 18)) {
          br.hp -= b.dmg;
          if (br.hp <= 0) detonateBarrel(br);
          hitBarrel = true;
          break;
        }
      }
      if (hitBarrel) {
        state.bullets.splice(i, 1);
        continue;
      }

      if (b.fromSquad) {
        let hitEnemy = false;
        for (const e of state.enemies) {
          if (segmentHitsCircle(ox, oy, b.x, b.y, e.x, e.y, e.role === "boss" ? 22 : 15)) {
            const relY = b.y - e.y;
            const isHead = relY < -5;
            const mult = isHead ? 1.5 : Math.abs(b.x - e.x) > 9 ? 0.7 : 1.0;
            const finalDmg = Math.round(b.dmg * mult);
            e.hp -= finalDmg;
            const bAng = Math.atan2(b.vy, b.vx);
            state.blood.push({ x: e.x + Math.cos(bAng) * 12, y: e.y + Math.sin(bAng) * 12, r: isHead ? 7 : 4.5 });
            if (state.blood.length > 90) state.blood.shift();
            state.hitmarker = { ttl: 0.18, head: isHead, kill: e.hp <= 0 };
            if (isHead) {
              state.headshots += 1;
              playSfx("headshot");
              state.popups.push({ x: e.x - 16, y: e.y - 26, text: `-${finalDmg} HEAD`, col: "#f6e05e", ttl: 0.85 });
            } else {
              state.popups.push({ x: e.x - 10, y: e.y - 22, text: `-${finalDmg}`, col: "#e6edf5", ttl: 0.7 });
            }
            hitEnemy = true;
            break;
          }
        }
        if (hitEnemy) {
          state.bullets.splice(i, 1);
          continue;
        }
      } else if (segmentHitsCircle(ox, oy, b.x, b.y, p.x, p.y, 13)) {
        p.hp -= b.dmg;
        const bAng = Math.atan2(b.vy, b.vx);
        state.blood.push({ x: p.x + Math.cos(bAng) * 10, y: p.y + Math.sin(bAng) * 10, r: 5 });
        state.shake = Math.min(state.shake + 4.5, 10);
        state.popups.push({ x: p.x - 12, y: p.y - 24, text: `-${b.dmg}`, col: "#fc8181", ttl: 0.75 });
        state.bullets.splice(i, 1);
        continue;
      }
    }

    // Dead enemies -> spawn lootable corpse bags
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      if (state.enemies[i].hp <= 0) {
        spawnCorpseLoot(state.enemies[i]);
        state.kills += 1;
        state.enemies.splice(i, 1);
      }
    }

    // Second wind / Downed check
    if (p.hp <= 0) {
      if (p.secondWind > 0) {
        p.secondWind -= 1;
        p.hp = Math.round(p.maxHp * 0.4);
        state.banner = "기사회생 발동 (체력 40% 긴급 회복) — 엄폐물 뒤로 숨어 재정비하세요";
        state.bannerTtl = 3.2;
      } else {
        state.outcome = "downed";
      }
    }

    // Casings, smokes, blasts, popups
    for (let i = state.casings.length - 1; i >= 0; i--) {
      const c = state.casings[i];
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vx *= 0.88;
      c.vy *= 0.88;
      c.ttl -= dt;
      if (c.ttl <= 0) state.casings.splice(i, 1);
    }
    for (let i = state.smokes.length - 1; i >= 0; i--) {
      state.smokes[i].ttl -= dt;
      if (state.smokes[i].ttl <= 0) state.smokes.splice(i, 1);
    }
    for (let i = state.blasts.length - 1; i >= 0; i--) {
      const bl = state.blasts[i];
      bl.r += (bl.maxR - bl.r) * dt * 10;
      bl.ttl -= dt;
      if (bl.ttl <= 0) state.blasts.splice(i, 1);
    }
    for (let i = state.popups.length - 1; i >= 0; i--) {
      state.popups[i].y -= dt * 26;
      state.popups[i].ttl -= dt;
      if (state.popups[i].ttl <= 0) state.popups.splice(i, 1);
    }

    // Extraction zone check
    const pad = state.extractPad;
    if (dist(p.x, p.y, pad.x, pad.y) <= pad.r) {
      pad.inside = true;
      pad.timer -= dt;
      if (pad.timer <= 0) {
        state.outcome = "extracted";
      }
    } else {
      pad.inside = false;
      pad.timer = 5.0;
    }
  }

  // --- Rendering ---
  function drawOperator(sx, sy, aimRad, vestKey, wpnKey, tintCol) {
    const body = readyImg("body8");
    const vest = readyImg(vestKey);
    const wpn = readyImg(wpnKey);
    if (body) {
      const norm = ((aimRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const dir8 = Math.round((norm / (Math.PI * 2)) * 8) % 8;
      const fw = Math.floor(body.naturalWidth / 8);
      const fh = body.naturalHeight >= 72 ? Math.floor(body.naturalHeight / 4) : body.naturalHeight;
      ctx.drawImage(body, dir8 * fw, 0, fw, fh, sx - 18, sy - 27, 36, 54);
      if (vest) {
        const vfw = Math.floor(vest.naturalWidth / 8);
        const vfh = vest.naturalHeight >= 72 ? Math.floor(vest.naturalHeight / 4) : vest.naturalHeight;
        ctx.drawImage(vest, dir8 * vfw, 0, vfw, vfh, sx - 18, sy - 27, 36, 54);
      }
    } else {
      ctx.fillStyle = tintCol;
      ctx.fillRect(sx - 10, sy - 15, 20, 30);
      ctx.fillStyle = "#e6edf5";
      ctx.beginPath();
      ctx.arc(sx, sy - 12, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(sx, sy + 2);
    ctx.rotate(aimRad);
    if (Math.cos(aimRad) < 0) ctx.scale(1, -1);
    if (wpn) {
      ctx.drawImage(wpn, 2, -7, 34, 14);
    } else {
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(4, -2, 22, 4);
    }
    ctx.restore();
  }

  function render() {
    ctx.imageSmoothingEnabled = false;
    const shakeX = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;
    const shakeY = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;
    const baseCam = currentCameraFocus();
    const cam = { x: baseCam.x + shakeX, y: baseCam.y + shakeY };

    // 1) Ground tiles & roads
    ctx.fillStyle = "#161d24";
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    const tileSz = 48;
    const startTx = Math.floor((cam.x - VIEW_W * 0.5) / tileSz) - 1;
    const endTx = Math.ceil((cam.x + VIEW_W * 0.5) / tileSz) + 1;
    const startTy = Math.floor((cam.y - VIEW_H * 0.5) / tileSz) - 1;
    const endTy = Math.ceil((cam.y + VIEW_H * 0.5) / tileSz) + 1;

    for (let ty = startTy; ty <= endTy; ty++) {
      for (let tx = startTx; tx <= endTx; tx++) {
        const wx = tx * tileSz;
        const wy = ty * tileSz;
        const scr = worldToScreen(wx, wy, cam);
        const outBounds = wx < 0 || wy < 0 || wx >= WORLD_SIZE || wy >= WORLD_SIZE;
        if (outBounds) {
          ctx.fillStyle = "#0b0e13";
          ctx.fillRect(scr.x, scr.y, tileSz, tileSz);
          continue;
        }
        const isRoad = wy >= 960 && wy < 1152;
        if (isRoad) {
          ctx.fillStyle = "#222933";
          ctx.fillRect(scr.x, scr.y, tileSz, tileSz);
          if (ty === 21 && tx % 2 === 0) {
            ctx.fillStyle = "#b78938";
            ctx.fillRect(scr.x + 8, scr.y + 21, 32, 4);
          }
        } else {
          const hash = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;
          ctx.fillStyle = hash % 7 === 0 ? "#1e2730" : "#182128";
          ctx.fillRect(scr.x, scr.y, tileSz, tileSz);
          if (hash % 19 === 0) {
            // White infection mycelium patch
            ctx.fillStyle = "rgba(218, 230, 242, 0.14)";
            ctx.fillRect(scr.x + 10, scr.y + 12, 22, 16);
          }
        }
      }
    }

    // Hub shelter cabin & campervan at west spawn, extraction pad at east
    const cabScr = worldToScreen(190, 910, cam);
    const cabImg = readyImg("cabin");
    if (cabImg) ctx.drawImage(cabImg, cabScr.x - 72, cabScr.y - 54, 144, 108);
    const rvScr = worldToScreen(220, 1230, cam);
    const rvImg = readyImg("rv");
    if (rvImg) ctx.drawImage(rvImg, rvScr.x - 54, rvScr.y - 36, 108, 72);

    const pad = state.extractPad;
    const padScr = worldToScreen(pad.x, pad.y, cam);
    ctx.strokeStyle = "rgba(76, 201, 176, 0.65)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(padScr.x, padScr.y, pad.r, 0, Math.PI * 2);
    ctx.stroke();
    const flImg = readyImg("flare");
    if (flImg) ctx.drawImage(flImg, padScr.x - 24, padScr.y - 24, 48, 48);
    ctx.fillStyle = "#4cc9b0";
    ctx.font = "12px sans-serif";
    ctx.fillText("탈출 신호탄 구역", padScr.x - 44, padScr.y - pad.r - 8);

    // Blood & shell casings
    ctx.fillStyle = "rgba(175, 28, 36, 0.72)";
    for (const bl of state.blood) {
      const s = worldToScreen(bl.x, bl.y, cam);
      ctx.beginPath();
      ctx.arc(s.x, s.y, bl.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#d69e2e";
    for (const c of state.casings) {
      const s = worldToScreen(c.x, c.y, cam);
      ctx.fillRect(s.x, s.y, 4, 2);
    }

    // Concrete high walls & sandbag covers & trees
    for (const w of state.walls) {
      const s = worldToScreen(w.x, w.y, cam);
      ctx.fillStyle = "#313b49";
      ctx.fillRect(s.x, s.y, w.w, w.h);
      ctx.strokeStyle = "#526277";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(s.x, s.y, w.w, w.h);
    }
    const sbImg = readyImg("sandbag");
    for (const cv of state.covers) {
      const s = worldToScreen(cv.x, cv.y, cam);
      if (sbImg) ctx.drawImage(sbImg, s.x - 22, s.y - 14, 44, 28);
      else {
        ctx.fillStyle = "#6b5b3e";
        ctx.fillRect(s.x - 18, s.y - 8, 36, 16);
      }
    }
    const trImg = readyImg("treeWhite");
    for (const tr of state.trees) {
      const s = worldToScreen(tr.x, tr.y, cam);
      if (trImg) ctx.drawImage(trImg, s.x - 32, s.y - 44, 64, 64);
    }

    // Loot containers & dead enemy bags
    const p = state.player;
    for (const ln of state.lootNodes) {
      const s = worldToScreen(ln.x, ln.y, cam);
      const empty = ln.grid.items.length === 0;
      const key = ln.isCrate ? (empty ? "crateOpened" : "crateClosed") : empty ? "bagOpened" : "bagClosed";
      const im = readyImg(key);
      if (im) ctx.drawImage(im, s.x - 18, s.y - 18, 36, 36);
      else {
        ctx.fillStyle = empty ? "#4a5568" : "#d69e2e";
        ctx.fillRect(s.x - 12, s.y - 10, 24, 20);
      }
      if (!empty && dist(p.x, p.y, ln.x, ln.y) <= 98) {
        ctx.fillStyle = "#f6e05e";
        ctx.font = "12px sans-serif";
        ctx.fillText(`[E] ${ln.title} (${ln.grid.items.length})`, s.x - 56, s.y - 22);
      }
    }

    // Explosive red barrels
    const brImg = readyImg("barrel");
    for (const br of state.barrels) {
      const s = worldToScreen(br.x, br.y, cam);
      if (br.exploded) {
        ctx.fillStyle = "rgba(12, 14, 18, 0.72)";
        ctx.beginPath();
        ctx.arc(s.x, s.y, 22, 0, Math.PI * 2);
        ctx.fill();
      } else if (brImg) {
        ctx.drawImage(brImg, s.x - 16, s.y - 20, 32, 40);
      } else {
        ctx.fillStyle = "#c53030";
        ctx.fillRect(s.x - 10, s.y - 14, 20, 28);
      }
    }

    // Dual-circle formation rings
    const pScr = worldToScreen(p.x, p.y, cam);
    if (showFormationCircles) {
      ctx.strokeStyle = "rgba(76, 201, 176, 0.28)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pScr.x, pScr.y, state.formation.rp, 0, Math.PI * 2);
      ctx.stroke();

      for (const al of state.allies) {
        const as = worldToScreen(al.x, al.y, cam);
        ctx.strokeStyle = al.catchingUp ? "rgba(224, 164, 59, 0.55)" : "rgba(120, 190, 255, 0.24)";
        ctx.beginPath();
        ctx.arc(as.x, as.y, state.formation.ra, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Enemy 1.8s exposure sightlines & units
    for (const e of state.enemies) {
      const es = worldToScreen(e.x, e.y, cam);
      const needed = e.role === "sniper" ? 2.0 : EXPOSURE_DELAY_S;
      const ratio = clamp(e.exposure / needed, 0, 1);

      if (e.lockedTarget && e.exposure > 0.04) {
        const ts = worldToScreen(e.lockedTarget.x, e.lockedTarget.y, cam);
        ctx.strokeStyle =
          e.role === "sniper"
            ? `rgba(235, 58, 52, ${0.35 + ratio * 0.55})`
            : ratio >= 1
            ? "rgba(235, 68, 62, 0.62)"
            : `rgba(224, 164, 59, ${0.22 + ratio * 0.45})`;
        ctx.lineWidth = e.role === "sniper" ? 1.8 : 1.2;
        ctx.beginPath();
        ctx.moveTo(es.x, es.y);
        ctx.lineTo(ts.x, ts.y);
        ctx.stroke();
      }

      if (e.role.startsWith("infected") || e.role === "boss") {
        const ikey = e.role === "boss" ? "infBoss" : e.role === "infected2" ? "inf2" : "inf1";
        const im = readyImg(ikey);
        const sz = e.role === "boss" ? 68 : 44;
        if (im) {
          const frames = e.role === "boss" ? 6 : im.naturalWidth > 48 ? 4 : 1;
          const fw = Math.floor(im.naturalWidth / frames);
          const fIdx = Math.floor(state.elapsed * 7) % frames;
          ctx.drawImage(im, fIdx * fw, 0, fw, im.naturalHeight, es.x - sz * 0.5, es.y - sz * 0.6, sz, sz);
        } else {
          ctx.fillStyle = "#e2e8f0";
          ctx.fillRect(es.x - 12, es.y - 16, 24, 32);
        }
      } else {
        const wKey = e.role === "sniper" ? "wpnSniper" : e.role === "shotgun" ? "wpnShotgun" : "wpnRifle";
        drawOperator(es.x, es.y, e.aimRad, "vestNk", wKey, "#c53030");
      }

      // Enemy HP + 1.8s exposure gauge
      ctx.fillStyle = "rgba(11, 14, 19, 0.85)";
      ctx.fillRect(es.x - 24, es.y - 38, 48, 5);
      ctx.fillStyle = "#e05a54";
      ctx.fillRect(es.x - 24, es.y - 38, 48 * clamp(e.hp / e.maxHp, 0, 1), 5);

      if (e.exposure > 0.04) {
        ctx.fillStyle = "rgba(11, 14, 19, 0.88)";
        ctx.fillRect(es.x - 26, es.y - 46, 52, 5);
        ctx.fillStyle = ratio >= 1 ? "#e05a54" : "#e0a43b";
        ctx.fillRect(es.x - 26, es.y - 46, 52 * ratio, 5);
        ctx.font = "11px monospace";
        ctx.fillText(
          ratio >= 1 ? "교전개시" : `감지 ${e.exposure.toFixed(1)}/${needed.toFixed(1)}s`,
          es.x - 30,
          es.y - 50
        );
      }
    }

    // Allies & Player
    for (const al of state.allies) {
      const as = worldToScreen(al.x, al.y, cam);
      drawOperator(as.x, as.y, al.aimRad, "vestPmc", "wpnRifle", "#3182ce");
      ctx.fillStyle = al.catchingUp ? "#e0a43b" : "#9fb0c4";
      ctx.font = "11px sans-serif";
      ctx.fillText(al.catchingUp ? `${al.name} [합류중]` : al.name, as.x - 28, as.y - 32);
    }
    drawOperator(pScr.x, pScr.y, p.aimRad, "vestRok", "wpnRifle", "#38a169");

    // Bullets, blasts, smokes, floating popups
    for (const b of state.bullets) {
      const s = worldToScreen(b.x, b.y, cam);
      ctx.strokeStyle = b.fromSquad ? "#f6e05e" : "#fc8181";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - b.vx * 0.018, s.y - b.vy * 0.018);
      ctx.stroke();
    }
    for (const bl of state.blasts) {
      const s = worldToScreen(bl.x, bl.y, cam);
      ctx.strokeStyle = `rgba(246, 173, 85, ${clamp(bl.ttl * 2.2, 0, 1)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(s.x, s.y, bl.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const sm of state.smokes) {
      const s = worldToScreen(sm.x, sm.y, cam);
      ctx.fillStyle = "rgba(203, 213, 225, 0.48)";
      ctx.beginPath();
      ctx.arc(s.x, s.y, sm.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "11px sans-serif";
      ctx.fillText(`연막 차폐 ${sm.ttl.toFixed(0)}s`, s.x - 32, s.y);
    }
    for (const pp of state.popups) {
      const s = worldToScreen(pp.x, pp.y, cam);
      ctx.fillStyle = pp.col;
      ctx.font = "bold 12px monospace";
      ctx.fillText(pp.text, s.x, s.y);
    }

    // Clean 4-Corner Tactical HUD
    drawHud(cam);

    // Hitmarker around cursor
    if (state.hitmarker.ttl > 0 && !state.invOpen) {
      ctx.strokeStyle = state.hitmarker.kill ? "#e05a54" : state.hitmarker.head ? "#f6e05e" : "#ffffff";
      ctx.lineWidth = 2;
      const cx = mouse.x;
      const cy = mouse.y;
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * 5, cy + dy * 5);
        ctx.lineTo(cx + dx * 11, cy + dy * 11);
        ctx.stroke();
      }
    }

    if (state.invOpen) drawInventoryModal();
    if (state.outcome) drawOutcomeOverlay();
  }

  function drawHud(cam) {
    const p = state.player;
    const modes = ["단발", "3점사", "연발"];

    // Top-left: Vitals & Magazine Rig
    ctx.fillStyle = "rgba(11, 14, 19, 0.84)";
    ctx.fillRect(14, 14, 258, 92);
    ctx.strokeStyle = "rgba(226, 232, 240, 0.14)";
    ctx.lineWidth = 1;
    ctx.strokeRect(14, 14, 258, 92);

    ctx.fillStyle = "#e6edf5";
    ctx.font = "12px sans-serif";
    ctx.fillText(`체력 ${Math.max(0, Math.round(p.hp))}/${p.maxHp}  |  기사회생 ${p.secondWind}회`, 24, 34);
    ctx.fillStyle = "#1e2736";
    ctx.fillRect(24, 40, 236, 7);
    ctx.fillStyle = p.hp > 55 ? "#4cc9b0" : "#e05a54";
    ctx.fillRect(24, 40, 236 * clamp(p.hp / p.maxHp, 0, 1), 7);

    ctx.fillStyle = "#e0a43b";
    ctx.font = "12px monospace";
    ctx.fillText(
      `K2C1 [${modes[p.fireModeIdx]}] ${p.activeMag.label}: ${p.activeMag.rounds}+${p.chamberRound}`,
      24,
      66
    );
    const spareTxt = p.spareMags.map((m) => `${m.label}(${m.rounds})`).join(" ");
    ctx.fillStyle = "#9fb0c4";
    ctx.fillText(`예비: ${spareTxt} | 연막[Q]: ${p.smokesLeft}`, 24, 86);

    // Top-right: Live Procedural Sector Bitmap Minimap (132x132)
    const mmX = VIEW_W - 148;
    const mmY = 14;
    const mmS = 132;
    ctx.fillStyle = "rgba(11, 14, 19, 0.9)";
    ctx.fillRect(mmX - 4, mmY - 4, mmS + 8, mmS + 26);
    ctx.strokeStyle = "rgba(76, 201, 176, 0.45)";
    ctx.strokeRect(mmX - 4, mmY - 4, mmS + 8, mmS + 26);

    ctx.fillStyle = "#141b24";
    ctx.fillRect(mmX, mmY, mmS, mmS);
    ctx.fillStyle = "#283240";
    ctx.fillRect(mmX, mmY + (960 / WORLD_SIZE) * mmS, mmS, (192 / WORLD_SIZE) * mmS);

    ctx.fillStyle = "#64748b";
    for (const w of state.walls) {
      ctx.fillRect(
        mmX + (w.x / WORLD_SIZE) * mmS,
        mmY + (w.y / WORLD_SIZE) * mmS,
        Math.max(2, (w.w / WORLD_SIZE) * mmS),
        Math.max(2, (w.h / WORLD_SIZE) * mmS)
      );
    }
    // Extraction pad on minimap
    ctx.fillStyle = "#4cc9b0";
    ctx.fillRect(mmX + (state.extractPad.x / WORLD_SIZE) * mmS - 3, mmY + (state.extractPad.y / WORLD_SIZE) * mmS - 3, 6, 6);
    // Remaining enemies on minimap
    ctx.fillStyle = "#e05a54";
    for (const e of state.enemies) {
      ctx.fillRect(mmX + (e.x / WORLD_SIZE) * mmS - 1.5, mmY + (e.y / WORLD_SIZE) * mmS - 1.5, 3, 3);
    }
    // Player dot
    ctx.fillStyle = "#f6e05e";
    ctx.beginPath();
    ctx.arc(mmX + (p.x / WORLD_SIZE) * mmS, mmY + (p.y / WORLD_SIZE) * mmS, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#9fb0c4";
    ctx.font = "11px monospace";
    ctx.fillText(`적 잔여:${state.enemies.length} | 백화핵:${countNucleiInBag()}`, mmX, mmY + mmS + 15);

    // Extraction countdown or top banner
    if (state.extractPad.inside) {
      ctx.fillStyle = "rgba(11, 14, 19, 0.88)";
      ctx.fillRect(VIEW_W * 0.5 - 150, 18, 300, 34);
      ctx.strokeStyle = "#4cc9b0";
      ctx.strokeRect(VIEW_W * 0.5 - 150, 18, 300, 34);
      ctx.fillStyle = "#4cc9b0";
      ctx.font = "bold 14px sans-serif";
      ctx.fillText(`탈출 신호탄 확보 중... ${state.extractPad.timer.toFixed(1)}초`, VIEW_W * 0.5 - 102, 40);
    } else if (state.bannerTtl > 0) {
      ctx.fillStyle = "rgba(11, 14, 19, 0.84)";
      ctx.fillRect(190, VIEW_H - 42, 580, 28);
      ctx.fillStyle = "#e6edf5";
      ctx.font = "12px sans-serif";
      ctx.fillText(state.banner, 204, VIEW_H - 24);
    }
    void cam;
  }

  function drawGrid(origin, grid, revealedLimit) {
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        ctx.fillStyle = "#141b26";
        ctx.fillRect(origin.x + x * CELL_PX, origin.y + y * CELL_PX, CELL_PX - 2, CELL_PX - 2);
      }
    }
    grid.items.forEach((it, idx) => {
      const ix = origin.x + it.x * CELL_PX;
      const iy = origin.y + it.y * CELL_PX;
      const iw = it.w * CELL_PX - 3;
      const ih = it.h * CELL_PX - 3;
      if (revealedLimit !== null && idx >= revealedLimit) {
        ctx.fillStyle = "#222b38";
        ctx.fillRect(ix, iy, iw, ih);
        ctx.strokeStyle = "#687a90";
        ctx.strokeRect(ix, iy, iw, ih);
        ctx.fillStyle = "#e0a43b";
        ctx.font = "11px sans-serif";
        ctx.fillText("탐색중...", ix + 6, iy + 22);
        return;
      }
      ctx.fillStyle = "#1d2c3a";
      ctx.fillRect(ix, iy, iw, ih);
      const im = readyImg(it.sprite);
      if (im) ctx.drawImage(im, ix + 5, iy + 5, iw - 10, ih - 10);
      ctx.strokeStyle = "rgba(226, 232, 240, 0.45)";
      ctx.strokeRect(ix, iy, iw, ih);
      ctx.fillStyle = "#e6edf5";
      ctx.font = "11px sans-serif";
      ctx.fillText(it.name.slice(0, 7), ix + 4, iy + 14);
    });
  }

  function drawInventoryModal() {
    const r = invRect();
    ctx.fillStyle = "rgba(11, 14, 19, 0.96)";
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = "#192231";
    ctx.fillRect(r.x, r.y, r.w, 38);
    ctx.strokeStyle = "rgba(224, 164, 59, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(r.x, r.y, r.w, r.h);

    ctx.fillStyle = "#e6edf5";
    ctx.font = "13px sans-serif";
    ctx.fillText("상단바 드래그 = 창 위치 이동  |  아이템 드래그 중 [R] = 90° 회전", r.x + 14, r.y + 24);

    // Reset & Close buttons
    ctx.fillStyle = "#232e40";
    ctx.fillRect(r.x + r.w - 188, r.y + 7, 92, 24);
    ctx.fillStyle = "#9fb0c4";
    ctx.font = "11px sans-serif";
    ctx.fillText("위치 초기화", r.x + r.w - 172, r.y + 23);

    ctx.fillStyle = "#3b2328";
    ctx.fillRect(r.x + r.w - 86, r.y + 7, 72, 24);
    ctx.fillStyle = "#e6edf5";
    ctx.fillText("닫기 [Tab]", r.x + r.w - 77, r.y + 23);

    const bo = bagOrigin();
    ctx.fillStyle = "#4cc9b0";
    ctx.font = "13px sans-serif";
    ctx.fillText("내 전술 가방 (6×5)", bo.x, bo.y - 10);
    drawGrid(bo, state.bag, null);

    const lo = lootOrigin();
    if (state.activeLootIdx >= 0) {
      const ln = state.lootNodes[state.activeLootIdx];
      ctx.fillStyle = "#e0a43b";
      ctx.fillText(`${ln.title} (드래그 / Ctrl+클릭)`, lo.x, lo.y - 10);
      drawGrid(lo, ln.grid, ln.revealed);
    } else {
      ctx.fillStyle = "#687a90";
      ctx.fillText("주변 시체·보급상자 근처에서 [E] 키로 개방", lo.x, lo.y + 24);
    }

    ctx.fillStyle = "#9fb0c4";
    ctx.font = "12px sans-serif";
    ctx.fillText(
      "전리품을 내 가방으로 옮기면 탄창/구급품이 즉시 보충되며 백화 고순도 핵이 정산됩니다",
      r.x + 28,
      r.y + r.h - 20
    );

    if (state.draggingItem) {
      const it = state.draggingItem.item;
      const gw = it.w * CELL_PX;
      const gh = it.h * CELL_PX;
      const gx = mouse.x - gw * 0.35;
      const gy = mouse.y - gh * 0.35;
      ctx.fillStyle = "rgba(76, 201, 176, 0.35)";
      ctx.fillRect(gx, gy, gw, gh);
      const im = readyImg(it.sprite);
      if (im) ctx.drawImage(im, gx + 4, gy + 4, gw - 8, gh - 8);
      ctx.strokeStyle = "#e0a43b";
      ctx.strokeRect(gx, gy, gw, gh);
      ctx.fillStyle = "#f6e05e";
      ctx.font = "11px monospace";
      ctx.fillText(`${it.name} (${it.w}x${it.h} · [R]회전)`, gx, gy - 6);
    }
  }

  function drawOutcomeOverlay() {
    ctx.fillStyle = "rgba(8, 11, 16, 0.86)";
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const ok = state.outcome === "extracted";
    ctx.fillStyle = "#141b26";
    ctx.fillRect(VIEW_W * 0.5 - 230, VIEW_H * 0.5 - 120, 460, 240);
    ctx.strokeStyle = ok ? "#4cc9b0" : "#e05a54";
    ctx.lineWidth = 2;
    ctx.strokeRect(VIEW_W * 0.5 - 230, VIEW_H * 0.5 - 120, 460, 240);

    ctx.fillStyle = ok ? "#4cc9b0" : "#e05a54";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText(ok ? "작전 성공 — 용산 제1대피소 무사 귀환" : "작전 실패 — 대피소 응급 후송", VIEW_W * 0.5 - 185, VIEW_H * 0.5 - 68);

    ctx.fillStyle = "#e6edf5";
    ctx.font = "14px monospace";
    ctx.fillText(`교전 시간 : ${state.elapsed.toFixed(1)}초`, VIEW_W * 0.5 - 160, VIEW_H * 0.5 - 22);
    ctx.fillText(`제압 적군 : ${state.kills}기 (헤드샷 ${state.headshots}회)`, VIEW_W * 0.5 - 160, VIEW_H * 0.5 + 6);
    ctx.fillText(`회수 백화핵 : ${countNucleiInBag()}개`, VIEW_W * 0.5 - 160, VIEW_H * 0.5 + 34);

    ctx.fillStyle = "#e0a43b";
    ctx.font = "14px sans-serif";
    ctx.fillText("화면을 클릭하거나 [Enter] 키를 누르면 즉시 재출격합니다", VIEW_W * 0.5 - 178, VIEW_H * 0.5 + 84);
  }

  // --- Event Listeners ---
  function updateCanvasCoords(ev) {
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * VIEW_W;
    mouse.y = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * VIEW_H;
    mouse.ctrl = ev.ctrlKey || ev.shiftKey;
  }

  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  canvas.addEventListener("mousemove", (ev) => {
    updateCanvasCoords(ev);
    if (state && state.draggingWin) {
      state.invOffset = {
        x: mouse.x - state.draggingWin.dx,
        y: mouse.y - state.draggingWin.dy
      };
    }
  });

  canvas.addEventListener("mousedown", (ev) => {
    ensureAudio();
    updateCanvasCoords(ev);
    canvas.focus();
    if (state.outcome) {
      resetRaid();
      return;
    }
    if (ev.button === 0) {
      mouse.lmb = true;
      if (state.invOpen) {
        handleInvMouseDown(mouse.x, mouse.y);
        return;
      }
      if (state.player.fireModeIdx === 1) {
        state.player.burstLeft = 2;
        state.player.burstTimer = 0.075;
      }
      tryPlayerShot();
    } else if (ev.button === 2) {
      mouse.rmb = true;
    }
  });

  window.addEventListener("mouseup", (ev) => {
    if (ev.button === 0) {
      mouse.lmb = false;
      if (state && state.invOpen) handleInvMouseUp(mouse.x, mouse.y);
    } else if (ev.button === 2) {
      mouse.rmb = false;
    }
  });

  window.addEventListener("keydown", (ev) => {
    const activeTag = document.activeElement ? document.activeElement.tagName : "";
    if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;

    if (["Tab", "Space"].includes(ev.code) && document.activeElement === canvas) {
      ev.preventDefault();
    }
    keys[ev.code] = true;
    if (!state) return;

    if (ev.code === "Enter" && state.outcome) {
      resetRaid();
      return;
    }
    if (ev.code === "Tab" || ev.code === "KeyI") {
      ev.preventDefault();
      state.invOpen = !state.invOpen;
      state.draggingItem = null;
      playSfx("click");
    } else if (ev.code === "KeyE" || ev.code === "KeyF") {
      if (state.invOpen) state.invOpen = false;
      else tryOpenNearbyLoot();
    } else if (ev.code === "KeyR") {
      if (state.draggingItem) {
        const it = state.draggingItem.item;
        if (it.unrotW !== it.unrotH) {
          it.rotated = !it.rotated;
          const tmp = it.w;
          it.w = it.h;
          it.h = tmp;
          playSfx("click");
        }
      } else if (!state.invOpen) {
        swapMagazine();
      }
    } else if (ev.code === "KeyB" && !state.invOpen) {
      state.player.fireModeIdx = (state.player.fireModeIdx + 1) % 3;
      const names = ["반자동 단발", "3점사", "완전자동 연발"];
      state.banner = `조정간 전환 [B] -> ${names[state.player.fireModeIdx]}`;
      state.bannerTtl = 2.0;
      playSfx("click");
    } else if (ev.code === "KeyQ" && !state.invOpen) {
      if (state.player.smokesLeft > 0) {
        state.player.smokesLeft -= 1;
        const cam = currentCameraFocus();
        const wt = screenToWorld(mouse.x, mouse.y, cam);
        state.smokes.push({ x: wt.x, y: wt.y, r: 95, ttl: 12.0 });
        state.banner = "전술 연막탄 전개 — 12초간 적 1.8초 노출 감지선을 완전히 차폐합니다";
        state.bannerTtl = 2.6;
        playSfx("reload");
      }
    } else if (ev.code === "BracketLeft") {
      state.formation.rp = Math.max(85, state.formation.rp - 16);
    } else if (ev.code === "BracketRight") {
      state.formation.rp = Math.min(210, state.formation.rp + 16);
    } else if (ev.code === "KeyO") {
      showFormationCircles = !showFormationCircles;
    }
  });

  window.addEventListener("keyup", (ev) => {
    keys[ev.code] = false;
  });

  // Toolbar controls hookup
  const btnRestart = document.getElementById("btn-mg-restart");
  const btnSound = document.getElementById("btn-mg-sound");
  const btnCircles = document.getElementById("btn-mg-circles");
  const btnFullscreen = document.getElementById("btn-mg-fullscreen");

  if (btnRestart) {
    btnRestart.addEventListener("click", () => {
      resetRaid();
      canvas.focus();
    });
  }
  if (btnSound) {
    btnSound.addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      btnSound.textContent = soundEnabled ? "사운드 켜짐" : "사운드 꺼짐";
    });
  }
  if (btnCircles) {
    btnCircles.addEventListener("click", () => {
      showFormationCircles = !showFormationCircles;
      btnCircles.textContent = showFormationCircles ? "포메이션 원 표시" : "포메이션 원 숨김";
    });
  }
  if (btnFullscreen) {
    btnFullscreen.addEventListener("click", () => {
      const wrap = canvas.parentElement;
      if (!document.fullscreenElement && wrap && wrap.requestFullscreen) {
        wrap.requestFullscreen().catch(() => {});
      } else if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    });
  }

  resetRaid();
  let lastTs = performance.now();
  function loop(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    step(dt);
    render();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
