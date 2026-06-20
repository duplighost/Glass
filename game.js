"use strict";
/* =====================================================================
   SHARD — The Bell Spine
   A side-view momentum action game. You are a living shard of stained
   glass, slinging between anchors, slicing enemies mid-flight, and
   chaining kills before you touch the ground.
   Single-file HTML5 Canvas prototype.
   ===================================================================== */

/* ----------------------------- Canvas ------------------------------ */
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const WORLD_W = 1280;          // world is exactly this wide (no horizontal scroll)
let scale = 1;                 // canvasW / WORLD_W
let viewW = 0, viewH = 0;      // visible world size
let dpr = Math.min(window.devicePixelRatio || 1, 2);

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth, h = window.innerHeight;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  scale = (w * dpr) / WORLD_W;
  viewW = WORLD_W;
  viewH = canvas.height / scale;
}
window.addEventListener("resize", resize);
resize();

/* ----------------------------- Math -------------------------------- */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
const len = (x, y) => Math.hypot(x, y);
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const choice = arr => arr[Math.floor(Math.random() * arr.length)];

/* ----------------------------- Colors ------------------------------ */
const COL = {
  red: "#ff3b5c", blue: "#4cc9ff", gold: "#ffcf4d",
  purple: "#b06bff", white: "#ffffff", ink: "#05060a",
  iron: "#15161f", iron2: "#0c0d14", stone: "#23202c",
};

/* ----------------------------- Input ------------------------------- */
const keys = {};
const mouse = { x: WORLD_W / 2, y: 0, down: false, rdown: false };
let braking = false;

addEventListener("keydown", e => {
  keys[e.code] = true;
  if (e.code === "Space") { e.preventDefault(); requestDash(); }
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") braking = true;
  if (e.code === "KeyR") restart();
});
addEventListener("keyup", e => {
  keys[e.code] = false;
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") braking = false;
});

function screenToWorld(px, py) {
  return { x: (px * dpr) / scale, y: (py * dpr) / scale + cam.y };
}

canvas.addEventListener("mousemove", e => {
  const r = canvas.getBoundingClientRect();
  const w = screenToWorld(e.clientX - r.left, e.clientY - r.top);
  mouse.x = w.x; mouse.y = w.y;
});
canvas.addEventListener("mousedown", e => {
  e.preventDefault();
  if (e.button === 0) { mouse.down = true; startTether(); }
  if (e.button === 2) { requestDash(); }
});
addEventListener("mouseup", e => {
  if (e.button === 0) { mouse.down = false; releaseTether(); }
});
canvas.addEventListener("contextmenu", e => e.preventDefault());

/* ----- Touch (mobile): left half aims/tethers, right half dash/brake ----- */
let leftTouchId = null, rightTouchId = null;
let leftStart = { x: 0, y: 0 }, rightStartTime = 0, rightMoved = false;

canvas.addEventListener("touchstart", e => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  for (const t of e.changedTouches) {
    const sx = t.clientX - r.left;
    const half = (window.innerWidth) / 2;
    if (sx < half && leftTouchId === null) {
      leftTouchId = t.identifier;
      leftStart = { x: sx, y: t.clientY - r.top };
      const w = screenToWorld(sx, t.clientY - r.top);
      mouse.x = w.x; mouse.y = w.y;
      mouse.down = true;
      startTether();
    } else if (sx >= half && rightTouchId === null) {
      rightTouchId = t.identifier;
      rightStartTime = performance.now();
      rightMoved = false;
      braking = true; // hold = brake; quick release = dash
    }
  }
}, { passive: false });

canvas.addEventListener("touchmove", e => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  for (const t of e.changedTouches) {
    if (t.identifier === leftTouchId) {
      const sx = t.clientX - r.left, sy = t.clientY - r.top;
      // aim = drag direction from the touch origin
      const dx = sx - leftStart.x, dy = sy - leftStart.y;
      if (len(dx, dy) > 6 && player) {
        mouse.x = player.x + dx; mouse.y = player.y + dy;
      }
    } else if (t.identifier === rightTouchId) {
      rightMoved = true;
    }
  }
}, { passive: false });

function endTouch(t) {
  if (t.identifier === leftTouchId) {
    leftTouchId = null; mouse.down = false; releaseTether();
  } else if (t.identifier === rightTouchId) {
    rightTouchId = null; braking = false;
    const quick = performance.now() - rightStartTime < 220;
    if (quick && !rightMoved) requestDash();
  }
}
canvas.addEventListener("touchend", e => { e.preventDefault(); for (const t of e.changedTouches) endTouch(t); }, { passive: false });
canvas.addEventListener("touchcancel", e => { for (const t of e.changedTouches) endTouch(t); }, { passive: false });

/* ----------------------------- World ------------------------------- */
const GRAV = 2050;
const LEVEL_H = 5600;        // total world height (player climbs from bottom to top)
const FINISH_Y = 230;        // reaching above this = victory
const WALL = 36;             // side wall thickness

let platforms = [];   // {x,y,w,h,break?,broken?}
let anchors = [];      // {x,y,r,used?,temp?,life?}
let moths = [];
let hounds = [];
let nuns = [];
let bells = [];
let panels = [];       // breakable glass panels {x,y,w,h,color,broken,kind}
let pendulums = [];    // {px,py,len,ang,sw,t}
let candles = [];      // {x,y,w} floor burn zones
let heals = [];        // {x,y,taken}
let particles = [];
let flashes = [];      // impact flashes {x,y,r,t,col}
let floaters = [];     // floating text {x,y,t,txt,col}

let cam = { y: 0, shake: 0 };
let player = null;
let game = { state: "menu", time: 0, score: 0, combo: 0, bestCombo: 0,
             heat: 0, kills: 0, started: 0, slowmo: 1 };
let rites = { saintRebound: false, choirHook: false, blackRosary: false };

/* ----------------------------- Player ------------------------------ */
function makePlayer() {
  return {
    x: WORLD_W / 2, y: LEVEL_H - 140,
    vx: 0, vy: 0,
    r: 15,
    layers: 3,            // 3=clear,2=cracked,1=splinter,0=one-shard ; hit at 0 = death
    grounded: false,
    angle: 0,
    // tether
    tethering: false, anchor: null, charge: 0,
    // dash
    dashT: 0, dashCD: 0, dashDir: { x: 0, y: -1 },
    // status
    invuln: 0, hitFlash: 0,
    trail: [],
    spin: 0,
    airborneKills: 0,
    aliveTime: 0,
  };
}

/* crack-state helpers */
function crackName() {
  switch (player.layers) {
    case 3: return "CLEAR GLASS";
    case 2: return "CRACKED";
    case 1: return "SPLINTER";
    default: return "ONE-SHARD";
  }
}
function dmgMult() {
  // damage rises as you crack: clear=1, cracked=1.4, splinter=2, one-shard=3
  let m = ({ 3: 1, 2: 1.4, 1: 2, 0: 3 })[player.layers];
  if (rites.blackRosary) m *= (1 + (3 - player.layers) * 0.22);
  return m;
}
function slashRadius() {
  let s = player.r + 8;
  s += (dmgMult() - 1) * 14;          // wider, deadlier arc as you crack (and via Black Rosary)
  if (player.dashT > 0) s += 26;
  return s;
}
function isLethalContact() {
  return player.dashT > 0 || len(player.vx, player.vy) > 360 || player.layers === 0;
}

/* ----------------------------- Tether ------------------------------ */
const TETHER_RANGE = 560;
function aimVec() {
  let dx = mouse.x - player.x, dy = mouse.y - player.y;
  const l = len(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
}
function findAnchor() {
  const a = aimVec();
  let best = null, bestScore = -Infinity;
  for (const an of anchors) {
    if (an.dead) continue;
    const dx = an.x - player.x, dy = an.y - player.y;
    const d = len(dx, dy);
    if (d > TETHER_RANGE || d < 8) continue;
    const dot = (dx / d) * a.x + (dy / d) * a.y;   // alignment with aim
    if (dot < 0.25) continue;                       // must be roughly toward aim
    const score = dot * 2 - d / TETHER_RANGE;       // prefer aligned & near
    if (score > bestScore) { bestScore = score; best = an; }
  }
  return best;
}
function startTether() {
  if (game.state !== "playing") return;
  const an = findAnchor();
  if (an) {
    player.tethering = true;
    player.anchor = an;
    player.charge = 0;
    player.grounded = false;
  }
}
function releaseTether() {
  if (!player || !player.tethering) return;
  player.tethering = false;
  const an = player.anchor;
  player.anchor = null;
  if (!an) return;
  // sling: keep swing momentum + charged burst in aim direction
  const a = aimVec();
  const boost = 240 + player.charge * 1180;
  // unstable launch when splintered
  let jitter = player.layers <= 1 ? rand(-0.12, 0.12) : 0;
  const ca = Math.cos(jitter), sa = Math.sin(jitter);
  const bx = a.x * ca - a.y * sa, by = a.x * sa + a.y * ca;
  player.vx += bx * boost;
  player.vy += by * boost;
  // cap
  const sp = len(player.vx, player.vy), MAX = 2600;
  if (sp > MAX) { player.vx *= MAX / sp; player.vy *= MAX / sp; }
  player.charge = 0;
  hint.fire("slung");
  spawnBurst(player.x, player.y, COL.gold, 8, 260);
}

/* ----------------------------- Dash -------------------------------- */
function requestDash() {
  if (game.state !== "playing" || !player) return;
  if (player.dashCD > 0) return;
  const a = aimVec();
  player.dashDir = a;
  player.dashT = 0.17;
  player.dashCD = 0.42;
  const DASH = 1180;
  player.vx = a.x * DASH;
  player.vy = a.y * DASH;
  player.invuln = Math.max(player.invuln, 0.18);
  spawnTrailBurst(COL.red);
  flashes.push({ x: player.x, y: player.y, r: 30, t: 0.18, max: 0.18, col: COL.red });
  hint.fire("dash");
}

/* ----------------------------- Damage ------------------------------ */
function damagePlayer(srcx, srcy) {
  if (player.invuln > 0) return;
  player.layers -= 1;
  player.invuln = 1.0;
  player.hitFlash = 0.5;
  cam.shake = Math.min(cam.shake + 16, 26);
  spawnBurst(player.x, player.y, COL.white, 22, 420);
  flashes.push({ x: player.x, y: player.y, r: 60, t: 0.25, max: 0.25, col: COL.white });
  // small knockback away from source
  if (srcx !== undefined) {
    const dx = player.x - srcx, dy = player.y - srcy, l = len(dx, dy) || 1;
    player.vx += (dx / l) * 260; player.vy += (dy / l) * 260;
  }
  game.combo = 0;
  if (player.layers < 0) die();
  else floater(player.x, player.y - 30, player.layers === 0 ? "ONE-SHARD!" : "CRACK", player.layers === 0 ? COL.red : COL.white);
}
function die() {
  player.layers = -1;
  endGame(false);
  // explode into shards
  for (let i = 0; i < 60; i++) spawnBurst(player.x, player.y, choice([COL.blue, COL.gold, COL.red, COL.purple]), 1, 600);
  cam.shake = 30;
}

/* ----------------------------- Kills ------------------------------- */
function addStyle(x, y, base, label) {
  game.combo += 1;
  game.bestCombo = Math.max(game.bestCombo, game.combo);
  game.kills += 1;
  const mult = 1 + game.combo * 0.25;
  const pts = Math.round(base * mult * dmgMult()); // cracked glass cuts for more
  game.score += pts;
  game.heat = clamp(game.heat + 0.16, 0, 1);
  floater(x, y, (label ? label + " " : "") + "+" + pts, COL.gold);
  if (rites.choirHook) {
    anchors.push({ x, y, r: 12, temp: true, life: 3.0 });
  }
}
function ricochet() {
  // ricochets feed Style Heat and score without breaking the chain
  game.heat = clamp(game.heat + 0.05, 0, 1);
  game.score += 8;
}

/* killing test against an enemy circle; returns true if killed */
function tryKill(ex, ey, er) {
  if (dist2(player.x, player.y, ex, ey) <= (slashRadius() + er) * (slashRadius() + er)) {
    if (isLethalContact()) return true;
  }
  return false;
}

/* ----------------------------- Particles --------------------------- */
function spawnBurst(x, y, col, n, spd) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), s = rand(spd * 0.3, spd);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life: rand(0.3, 0.7), max: 0.7, col, size: rand(3, 8), spin: rand(-10, 10), rot: rand(0, TAU) });
  }
}
function spawnTrailBurst(col) {
  for (let i = 0; i < 6; i++) {
    particles.push({ x: player.x, y: player.y, vx: -player.vx * 0.1 + rand(-60, 60),
      vy: -player.vy * 0.1 + rand(-60, 60), life: 0.4, max: 0.4, col, size: rand(2, 6), spin: rand(-8, 8), rot: rand(0, TAU) });
  }
}
function floater(x, y, txt, col) { floaters.push({ x, y, txt, col, t: 0, max: 0.9 }); }

/* ----------------------------- Level build ------------------------- */
function plat(x, y, w, h, opts = {}) { platforms.push(Object.assign({ x, y, w, h }, opts)); }
function anchor(x, y) { anchors.push({ x, y, r: 12 }); }

function buildLevel() {
  platforms = []; anchors = []; moths = []; hounds = []; nuns = [];
  bells = []; panels = []; pendulums = []; candles = []; heals = [];
  particles = []; flashes = []; floaters = [];

  // side walls
  plat(0, 0, WALL, LEVEL_H, { wall: true });
  plat(WORLD_W - WALL, 0, WALL, LEVEL_H, { wall: true });

  // ===== Bottom: training area (anchors + moths) =====
  plat(0, LEVEL_H - 60, WORLD_W, 60, {});                 // ground floor
  plat(WALL, LEVEL_H - 320, 220, 26, {});
  plat(WORLD_W - WALL - 220, LEVEL_H - 460, 220, 26, {});
  anchor(330, LEVEL_H - 240);
  anchor(640, LEVEL_H - 360);
  anchor(950, LEVEL_H - 280);
  anchor(WORLD_W / 2, LEVEL_H - 540);
  anchor(420, LEVEL_H - 560);
  anchor(880, LEVEL_H - 600);
  moths.push(mkMoth(640, LEVEL_H - 460));
  moths.push(mkMoth(420, LEVEL_H - 360));
  moths.push(mkMoth(900, LEVEL_H - 500));

  // ===== Section 2: bell bounce + hounds =====
  let base = LEVEL_H - 900;
  plat(WALL, base, 260, 24, {});
  plat(WORLD_W - WALL - 260, base - 140, 260, 24, {});
  hounds.push(mkHound(WALL + 40, base, 260));
  hounds.push(mkHound(WORLD_W - WALL - 250, base - 140, 250));
  bells.push(mkBell(WORLD_W / 2, base - 90, 46));
  bells.push(mkBell(380, base - 280, 38));
  bells.push(mkBell(900, base - 300, 38));
  anchor(WORLD_W / 2, base - 240);
  anchor(250, base - 160);
  anchor(1030, base - 220);
  moths.push(mkMoth(WORLD_W / 2, base - 360));

  // ===== Section 3: glass panels + candle floors =====
  base = LEVEL_H - 1700;
  plat(WALL, base, 300, 24, { break: true });
  plat(WORLD_W - WALL - 300, base - 160, 300, 24, { break: true });
  candles.push({ x: WALL, y: base, w: 300 });
  candles.push({ x: WORLD_W - WALL - 300, y: base - 160, w: 300 });
  panels.push(mkPanel(520, base - 90, 240, 20, COL.blue, "platform"));
  panels.push(mkPanel(WORLD_W / 2 - 60, base - 320, 120, 160, COL.purple, "explode"));
  panels.push(mkPanel(760, base - 200, 20, 200, COL.red, "shortcut"));
  anchor(620, base - 160);
  anchor(420, base - 320);
  anchor(860, base - 360);
  anchor(WORLD_W / 2, base - 480);
  hounds.push(mkHound(WALL + 20, base, 300));
  moths.push(mkMoth(700, base - 420));
  moths.push(mkMoth(500, base - 520));
  heals.push({ x: 200, y: base - 240, taken: false });

  // pendulum blades sweeping the gap
  pendulums.push(mkPendulum(WORLD_W / 2, base - 700, 260, 1.1, rand(0, TAU)));
  pendulums.push(mkPendulum(420, base - 880, 210, 1.4, rand(0, TAU)));
  anchor(WORLD_W / 2, base - 620);
  anchor(820, base - 760);
  anchor(300, base - 760);

  // ===== Section 4: sniper balcony (Glass Nuns) =====
  base = LEVEL_H - 3100;
  plat(WALL, base, 240, 24, {});
  plat(WORLD_W - WALL - 240, base, 240, 24, {});
  plat(WORLD_W / 2 - 150, base - 220, 300, 24, {});
  nuns.push(mkNun(WALL + 60, base - 30));
  nuns.push(mkNun(WORLD_W - WALL - 60, base - 30));
  nuns.push(mkNun(WORLD_W / 2, base - 250));
  anchor(420, base - 120);
  anchor(860, base - 120);
  anchor(WORLD_W / 2, base - 380);
  anchor(WORLD_W / 2, base - 600);
  bells.push(mkBell(WORLD_W / 2, base - 480, 42));
  hounds.push(mkHound(WORLD_W / 2 - 150, base - 220, 300));
  heals.push({ x: WORLD_W / 2, y: base - 320, taken: false });

  // ===== Top approach: gauntlet to the gate =====
  base = LEVEL_H - 4300;
  plat(WALL, base, 200, 24, {});
  plat(WORLD_W - WALL - 200, base - 120, 200, 24, {});
  nuns.push(mkNun(WALL + 50, base - 30));
  nuns.push(mkNun(WORLD_W - WALL - 50, base - 150));
  pendulums.push(mkPendulum(WORLD_W / 2, base - 260, 280, 1.6, rand(0, TAU)));
  anchor(360, base - 180);
  anchor(920, base - 220);
  anchor(WORLD_W / 2, base - 420);
  anchor(WORLD_W / 2, base - 640);
  anchor(440, base - 760);
  anchor(840, base - 760);
  moths.push(mkMoth(WORLD_W / 2, base - 540));
  bells.push(mkBell(360, base - 560, 40));
  bells.push(mkBell(920, base - 560, 40));

  // ===== Summit gate =====
  anchor(WORLD_W / 2, FINISH_Y + 160);
  anchor(WORLD_W / 2 - 240, FINISH_Y + 280);
  anchor(WORLD_W / 2 + 240, FINISH_Y + 280);
  plat(WORLD_W / 2 - 220, FINISH_Y + 80, 440, 24, {});
}

/* ----------------------------- Enemies ----------------------------- */
function mkMoth(x, y) {
  return { x, y, r: 16, baseX: x, baseY: y, phase: rand(0, TAU), dead: false, drift: rand(40, 80) };
}
function mkHound(x, y, range) {
  return { x: x + range / 2, y: y - 18, r: 18, px: x, range, dir: choice([-1, 1]),
    platY: y, leaping: false, vy: 0, dead: false, leapCD: 0 };
}
function mkNun(x, y) {
  return { x, y, r: 20, dead: false, t: rand(0, 2.5), state: "idle",
    fireT: 0, beam: null, aim: { x: 0, y: 0 } };
}
function mkBell(x, y, r) { return { x, y, r, ring: 0, swing: 0 }; }
function mkPanel(x, y, w, h, color, kind) { return { x, y, w, h, color, kind, broken: false }; }
function mkPendulum(px, py, length, sw, t) { return { px, py, len: length, amp: 1.05, sw, t, bx: px, by: py + length, r: 24 }; }

/* ----------------------------- Update ------------------------------ */
function update(dt) {
  if (game.state !== "playing") return;
  game.time += dt;
  player.aliveTime += dt;

  updatePlayer(dt);
  updateEnemies(dt);
  updateHazards(dt);
  updatePickups(dt);
  updateParticles(dt);
  updateCamera(dt);

  // heat decays slowly; combo decays if grounded long
  game.heat = clamp(game.heat - dt * 0.12, 0, 1);

  // win check
  if (player.y < FINISH_Y && game.state === "playing") winReached();
}

function updatePlayer(dt) {
  const p = player;
  p.dashCD = Math.max(0, p.dashCD - dt);
  p.invuln = Math.max(0, p.invuln - dt);
  p.hitFlash = Math.max(0, p.hitFlash - dt);
  if (p.dashT > 0) p.dashT -= dt;

  // air lean (WASD) — subtle
  const lean = 720;
  if (keys.KeyA) p.vx -= lean * dt;
  if (keys.KeyD) p.vx += lean * dt;
  if (keys.KeyW) p.vy -= lean * dt;
  if (keys.KeyS) p.vy += lean * dt;

  // brake / slow-aim
  if (braking) {
    p.vx *= Math.pow(0.02, dt);
    p.vy *= Math.pow(0.02, dt);
    game.slowmo = 0.45;
  } else {
    game.slowmo = 1;
  }

  if (p.tethering && p.anchor) {
    p.charge = clamp(p.charge + dt * 1.1, 0, 1);
    const an = p.anchor;
    const dx = an.x - p.x, dy = an.y - p.y;
    const d = len(dx, dy) || 1;
    const nx = dx / d, ny = dy / d;
    // reel-in acceleration (pendulum-ish swing)
    const PULL = 3200;
    p.vx += nx * PULL * dt;
    p.vy += ny * PULL * dt;
    // reduced gravity while tethered
    p.vy += GRAV * 0.25 * dt;
    // keep a minimum orbit radius so you swing around rather than slam in
    if (d < 64) {
      // remove inward radial component to orbit
      const radial = p.vx * nx + p.vy * ny;
      if (radial > 0) { p.vx -= radial * nx; p.vy -= radial * ny; }
    }
  } else {
    p.vy += GRAV * dt;
  }

  // integrate
  p.x += p.vx * dt;
  p.y += p.vy * dt;

  // facing angle from velocity
  const sp = len(p.vx, p.vy);
  if (sp > 40) p.angle = Math.atan2(p.vy, p.vx);
  p.spin += dt * (2 + sp * 0.002);

  // collisions
  collidePlatforms(dt);
  collidePanels();

  // trail
  let tcol = COL.blue;
  if (p.dashT > 0) tcol = COL.red;
  else if (game.combo >= 8) tcol = COL.gold;
  else if (p.layers === 0) tcol = COL.red;
  else if (sp > 700) tcol = COL.gold;
  p.trail.push({ x: p.x, y: p.y, col: tcol, t: 0 });
  if (p.trail.length > 26) p.trail.shift();
  for (const tp of p.trail) tp.t += dt;

  // one-shard cutting trail: trail damages enemies it crosses
  if (p.layers === 0) {
    for (const m of moths) if (!m.dead && dist2(p.x, p.y, m.x, m.y) < (m.r + p.r + 6) ** 2) killMoth(m);
  }

  // fell off bottom (shouldn't happen due to floor) safety
  if (p.y > LEVEL_H + 200) damagePlayer();
}

function collidePlatforms(dt) {
  const p = player;
  p.grounded = false;
  for (const pl of platforms) {
    if (pl.broken) continue;
    // closest point on AABB
    const cx = clamp(p.x, pl.x, pl.x + pl.w);
    const cy = clamp(p.y, pl.y, pl.y + pl.h);
    const dx = p.x - cx, dy = p.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 < p.r * p.r) {
      const d = Math.sqrt(d2) || 0.001;
      let nx = dx / d, ny = dy / d;
      // if center inside, push along smallest axis
      if (d2 < 0.001) {
        const left = p.x - pl.x, right = pl.x + pl.w - p.x;
        const top = p.y - pl.y, bot = pl.y + pl.h - p.y;
        const m = Math.min(left, right, top, bot);
        if (m === left) { nx = -1; ny = 0; } else if (m === right) { nx = 1; ny = 0; }
        else if (m === top) { nx = 0; ny = -1; } else { nx = 0; ny = 1; }
      }
      // resolve position
      const pen = p.r - d;
      p.x += nx * pen; p.y += ny * pen;
      // velocity along normal
      const vn = p.vx * nx + p.vy * ny;
      const speed = len(p.vx, p.vy);
      const landingTop = ny < -0.6;

      // heavy landing crack / break stone
      if (landingTop && vn < -0 && speed > 1500 && p.dashT <= 0 && !braking) {
        if (pl.break) { pl.broken = true; spawnBurst(p.x, p.y, COL.stone, 18, 360); }
        else { damagePlayer(); }
      } else if (pl.break && landingTop && speed > 900) {
        pl.broken = true; spawnBurst(p.x, p.y, COL.stone, 14, 320);
      }

      if (vn < 0) {
        if (speed > 240 && !braking) {
          // bounce / ricochet
          let rest = 0.66;
          if (rites.saintRebound && game.recentKill > 0) { rest = 1.15; game.recentKill = 0; }
          p.vx -= (1 + rest) * vn * nx;
          p.vy -= (1 + rest) * vn * ny;
          // friction along tangent
          const tx = -ny, ty = nx;
          const vt = p.vx * tx + p.vy * ty;
          p.vx -= vt * 0.08 * tx; p.vy -= vt * 0.08 * ty;
          ricochet();
          spawnBurst(p.x, p.y, COL.blue, 6, 200);
          flashes.push({ x: cx, y: cy, r: 18, t: 0.15, max: 0.15, col: COL.blue });
        } else {
          // settle / rest -> grounded
          p.vx -= vn * nx; p.vy -= vn * ny;
          p.vx *= Math.pow(0.0001, dt);
          if (landingTop) {
            p.grounded = true;
            if (game.combo > 0) { /* landing ends the chain */ game.combo = 0; }
          }
        }
      }
    }
  }
}

function collidePanels() {
  const p = player;
  for (const pa of panels) {
    if (pa.broken) continue;
    const cx = clamp(p.x, pa.x, pa.x + pa.w);
    const cy = clamp(p.y, pa.y, pa.y + pa.h);
    const dx = p.x - cx, dy = p.y - cy;
    if (dx * dx + dy * dy < p.r * p.r) {
      const speed = len(p.vx, p.vy);
      if (pa.kind === "platform" && speed < 280 && p.vy > 0 && dy < 0) {
        // act as a soft platform when landing slowly from above
        p.y = pa.y - p.r; p.vy = 0; p.grounded = true;
        continue;
      }
      if (speed > 300 || p.dashT > 0) {
        pa.broken = true;
        spawnBurst(pa.x + pa.w / 2, pa.y + pa.h / 2, pa.color, 26, 420);
        flashes.push({ x: p.x, y: p.y, r: 36, t: 0.2, max: 0.2, col: pa.color });
        ricochet();
        game.score += 20;
        if (pa.kind === "explode") {
          // explosion kills nearby enemies
          flashes.push({ x: pa.x + pa.w / 2, y: pa.y + pa.h / 2, r: 130, t: 0.3, max: 0.3, col: COL.purple });
          explodeAt(pa.x + pa.w / 2, pa.y + pa.h / 2, 150);
        }
      }
    }
  }
}

function explodeAt(x, y, radius) {
  const r2 = radius * radius;
  for (const m of moths) if (!m.dead && dist2(x, y, m.x, m.y) < r2) killMoth(m, "BLAST");
  for (const h of hounds) if (!h.dead && dist2(x, y, h.x, h.y) < r2) killHound(h, "BLAST");
  for (const n of nuns) if (!n.dead && dist2(x, y, n.x, n.y) < r2) killNun(n, "BLAST");
  spawnBurst(x, y, COL.purple, 24, 480);
  cam.shake = Math.min(cam.shake + 12, 26);
}

/* ----------------------------- Enemy logic ------------------------- */
function killMoth(m, label) { m.dead = true; spawnBurst(m.x, m.y, COL.blue, 16, 360); addStyle(m.x, m.y, 100, label); markKill(); }
function killHound(h, label) { h.dead = true; spawnBurst(h.x, h.y, COL.red, 18, 380); addStyle(h.x, h.y, 150, label); markKill(); }
function killNun(n, label) { n.dead = true; n.beam = null; spawnBurst(n.x, n.y, COL.purple, 22, 420); addStyle(n.x, n.y, 220, label); markKill(); }
function markKill() {
  game.recentKill = 0.4;
  if (!player.grounded) player.airborneKills++;
  flashes.push({ x: player.x, y: player.y, r: 26, t: 0.16, max: 0.16, col: COL.gold });
}

function updateEnemies(dt) {
  game.recentKill = Math.max(0, (game.recentKill || 0) - dt);

  // Moths
  for (const m of moths) {
    if (m.dead) continue;
    m.phase += dt * 1.2;
    m.x = m.baseX + Math.sin(m.phase) * m.drift;
    m.y = m.baseY + Math.cos(m.phase * 0.7) * 26;
    if (tryKill(m.x, m.y, m.r)) killMoth(m);
  }

  // Hounds
  for (const h of hounds) {
    if (h.dead) continue;
    h.leapCD = Math.max(0, h.leapCD - dt);
    if (!h.leaping) {
      h.x += h.dir * 120 * dt;
      if (h.x < h.px + 20) { h.x = h.px + 20; h.dir = 1; }
      if (h.x > h.px + h.range - 20) { h.x = h.px + h.range - 20; h.dir = -1; }
      h.y = h.platY - 18;
      // leap at player if near and player above/around
      if (h.leapCD === 0 && Math.abs(player.x - h.x) < 280 && player.y < h.platY + 40 && player.y > h.platY - 360) {
        h.leaping = true; h.vy = -780; h.vx = clamp(player.x - h.x, -300, 300);
        h.leapCD = 2.2;
      }
    } else {
      h.vy += GRAV * 0.8 * dt;
      h.x += (h.vx || 0) * dt;
      h.y += h.vy * dt;
      if (h.y >= h.platY - 18 && h.vy > 0) { h.y = h.platY - 18; h.leaping = false; h.vy = 0; }
    }
    if (dist2(player.x, player.y, h.x, h.y) < (h.r + slashRadius()) ** 2) {
      // ricocheting downward (hitting from above) or any lethal contact kills
      const fromAbove = player.vy > 120 && player.y < h.y;
      if (isLethalContact() || fromAbove) killHound(h, fromAbove ? "STOMP" : "");
      else damagePlayer(h.x, h.y);
    }
  }

  // Nuns
  for (const n of nuns) {
    if (n.dead) continue;
    n.t += dt;
    if (n.state === "idle") {
      if (n.t > 2.2 && distToPlayer(n) < 760) {
        n.state = "telegraph"; n.t = 0;
        const dx = player.x - n.x, dy = player.y - n.y, l = len(dx, dy) || 1;
        n.aim = { x: dx / l, y: dy / l };
      }
    } else if (n.state === "telegraph") {
      if (n.t > 0.7) { n.state = "fire"; n.t = 0; n.beam = { x: n.aim.x, y: n.aim.y, life: 0.45, max: 0.45 }; }
    } else if (n.state === "fire") {
      n.beam.life -= dt;
      // beam hit test (segment from nun along aim, length 1400)
      const seg = beamHit(n, 1400);
      if (seg.hit) {
        if (player.dashT > 0) {
          // reflect: kill the nun
          killNun(n, "REFLECT");
          flashes.push({ x: player.x, y: player.y, r: 50, t: 0.25, max: 0.25, col: COL.gold });
          continue;
        } else if (player.invuln <= 0) {
          damagePlayer(n.x, n.y);
        }
      }
      if (n.beam.life <= 0) { n.state = "idle"; n.t = 0; n.beam = null; }
    }
    // body contact
    if (!n.dead && dist2(player.x, player.y, n.x, n.y) < (n.r + slashRadius()) ** 2 && isLethalContact()) {
      killNun(n);
    }
  }
}
function distToPlayer(e) { return len(player.x - e.x, player.y - e.y); }

/* distance from player to nun beam segment */
function beamHit(n, length) {
  const ax = n.x, ay = n.y;
  const bx = n.x + n.aim.x * length, by = n.y + n.aim.y * length;
  const abx = bx - ax, aby = by - ay;
  const apx = player.x - ax, apy = player.y - ay;
  const t = clamp((apx * abx + apy * aby) / (abx * abx + aby * aby), 0, 1);
  const px = ax + abx * t, py = ay + aby * t;
  const d = len(player.x - px, player.y - py);
  return { hit: d < player.r + 7, px, py };
}

/* ----------------------------- Hazards ----------------------------- */
function updateHazards(dt) {
  // Bells
  for (const b of bells) {
    b.ring = Math.max(0, b.ring - dt * 2.4);
    b.swing *= Math.pow(0.1, dt);
    const d = len(player.x - b.x, player.y - b.y);
    if (d < b.r + player.r) {
      const nx = (player.x - b.x) / (d || 1), ny = (player.y - b.y) / (d || 1);
      const speed = len(player.vx, player.vy);
      // reflect with extra kick
      const vn = player.vx * nx + player.vy * ny;
      player.vx -= 1.9 * vn * nx;
      player.vy -= 1.9 * vn * ny;
      player.x = b.x + nx * (b.r + player.r + 1);
      player.y = b.y + ny * (b.r + player.r + 1);
      b.ring = clamp(speed / 1400, 0.3, 1.4);
      b.swing = clamp(speed / 900, 0.2, 1) * (nx > 0 ? 1 : -1);
      ricochet();
      spawnBurst(b.x, b.y, COL.gold, 10, 280);
      flashes.push({ x: b.x, y: b.y, r: b.r + 30 * b.ring, t: 0.3, max: 0.3, col: COL.gold });
      cam.shake = Math.min(cam.shake + speed / 220, 18);
      // shockwave kills nearby enemies if loud
      if (b.ring > 0.7) explodeAt(b.x, b.y, b.r + 90 * b.ring);
    }
  }

  // Pendulums
  for (const pd of pendulums) {
    pd.t += dt * pd.sw;
    // pivot at (px,py); blade swings below it like a hanging pendulum
    const ang = Math.PI / 2 + Math.sin(pd.t) * pd.amp;
    pd.bx = pd.px + Math.cos(ang) * pd.len;
    pd.by = pd.py + Math.sin(ang) * pd.len;
    const d = len(player.x - pd.bx, player.y - pd.by);
    if (d < pd.r + player.r) {
      if (player.invuln <= 0 && player.dashT <= 0) damagePlayer(pd.bx, pd.by);
    }
    // pendulum kills enemies it sweeps
    for (const m of moths) if (!m.dead && dist2(pd.bx, pd.by, m.x, m.y) < (pd.r + m.r) ** 2) killMoth(m, "SWEPT");
    for (const h of hounds) if (!h.dead && dist2(pd.bx, pd.by, h.x, h.y) < (pd.r + h.r) ** 2) killHound(h, "SWEPT");
  }

  // Candle floors
  for (const c of candles) {
    if (player.y > c.y - player.r - 4 && player.y < c.y + 30 &&
        player.x > c.x && player.x < c.x + c.w && player.grounded) {
      if (player.invuln <= 0) damagePlayer(player.x, c.y);
    }
  }
}

function updatePickups(dt) {
  for (const h of heals) {
    if (h.taken) continue;
    h.bob = (h.bob || 0) + dt * 3;
    if (dist2(player.x, player.y, h.x, h.y) < (player.r + 22) ** 2) {
      if (player.layers < 3) {
        h.taken = true;
        player.layers = Math.min(3, player.layers + 1);
        spawnBurst(h.x, h.y, COL.blue, 22, 340);
        floater(h.x, h.y, "REPAIRED", COL.blue);
      }
    }
  }
  // temp anchors (Choir Hook) decay, then get culled
  for (const a of anchors) {
    if (a.temp) { a.life -= dt; if (a.life <= 0) a.dead = true; }
  }
  anchors = anchors.filter(a => !a.dead);
}

function updateParticles(dt) {
  for (const p of particles) {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    p.vy += GRAV * 0.4 * dt; p.vx *= Math.pow(0.4, dt); p.rot += p.spin * dt;
  }
  particles = particles.filter(p => p.life > 0);
  for (const f of flashes) f.t -= dt;
  flashes = flashes.filter(f => f.t > 0);
  for (const f of floaters) { f.t += dt; f.y -= 40 * dt; }
  floaters = floaters.filter(f => f.t < f.max);
}

function updateCamera(dt) {
  const target = player.y - viewH * 0.5;
  cam.y = lerp(cam.y, target, clamp(dt * 6, 0, 1));
  cam.y = clamp(cam.y, 0, LEVEL_H - viewH);
  cam.shake = Math.max(0, cam.shake - dt * 60);
}

/* ----------------------------- Render ------------------------------ */
function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // background gradient (depth -> lighter at top = the sky/light)
  const topFrac = clamp(1 - cam.y / (LEVEL_H - viewH), 0, 1);
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, `rgb(${18 + topFrac * 40},${16 + topFrac * 30},${30 + topFrac * 40})`);
  g.addColorStop(1, "#04050a");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // camera transform (+shake)
  const sx = (Math.random() - 0.5) * cam.shake;
  const sy = (Math.random() - 0.5) * cam.shake;
  ctx.setTransform(scale, 0, 0, scale, sx * scale, (-cam.y + sy) * scale);

  drawBackdrop();
  drawCandles();
  drawPlatforms();
  drawPanels();
  drawBells();
  drawPendulums();
  drawAnchors();
  drawHeals();
  drawEnemies();
  drawNunBeams();
  drawParticles();
  drawPlayer();
  drawTether();
  drawFlashes();
  drawFloaters();
  drawFinishGate();
}

function visible(y, pad = 200) { return y > cam.y - pad && y < cam.y + viewH + pad; }

function drawBackdrop() {
  // faint gothic pillars / arches as silhouettes
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = "#0a0a12";
  const cols = 6;
  for (let i = 0; i < cols; i++) {
    const x = WALL + 30 + i * ((WORLD_W - 2 * WALL - 60) / (cols - 1));
    ctx.fillRect(x - 6, cam.y, 12, viewH);
  }
  // arches
  ctx.strokeStyle = "rgba(40,36,60,0.5)";
  ctx.lineWidth = 8;
  const archStep = 360;
  const startY = Math.floor(cam.y / archStep) * archStep;
  for (let y = startY; y < cam.y + viewH + archStep; y += archStep) {
    for (let i = 0; i < cols - 1; i++) {
      const x0 = WALL + 30 + i * ((WORLD_W - 2 * WALL - 60) / (cols - 1));
      const x1 = WALL + 30 + (i + 1) * ((WORLD_W - 2 * WALL - 60) / (cols - 1));
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.quadraticCurveTo((x0 + x1) / 2, y - 70, x1, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCandles() {
  for (const c of candles) {
    if (!visible(c.y)) continue;
    ctx.fillStyle = "rgba(255,140,40,0.10)";
    ctx.fillRect(c.x, c.y - 36, c.w, 36);
    for (let i = 0; i < c.w; i += 28) {
      const fx = c.x + 14 + i;
      const fl = 10 + Math.sin(game.time * 8 + i) * 4;
      ctx.fillStyle = "rgba(255,180,60,0.9)";
      ctx.beginPath();
      ctx.ellipse(fx, c.y - 10, 3, fl, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(255,80,30,0.5)";
      ctx.beginPath();
      ctx.ellipse(fx, c.y - 6, 5, fl * 0.7, 0, 0, TAU);
      ctx.fill();
    }
  }
}

function drawPlatforms() {
  for (const pl of platforms) {
    if (pl.broken) continue;
    if (pl.wall) {
      ctx.fillStyle = COL.iron2;
      ctx.fillRect(pl.x, Math.max(pl.y, cam.y - 50), pl.w, Math.min(pl.h, viewH + 100));
      continue;
    }
    if (!visible(pl.y)) continue;
    ctx.fillStyle = pl.break ? "#2a2230" : COL.iron;
    ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
    // top edge highlight
    ctx.fillStyle = pl.break ? "rgba(255,120,90,0.5)" : "rgba(120,140,200,0.35)";
    ctx.fillRect(pl.x, pl.y, pl.w, 3);
    if (pl.break) {
      ctx.strokeStyle = "rgba(255,90,60,0.4)";
      ctx.lineWidth = 1.5;
      for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(pl.x + pl.w * i / 4, pl.y); ctx.lineTo(pl.x + pl.w * i / 4 + 8, pl.y + pl.h); ctx.stroke(); }
    }
  }
}

function drawPanels() {
  for (const pa of panels) {
    if (pa.broken || !visible(pa.y)) continue;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = pa.color;
    ctx.shadowColor = pa.color; ctx.shadowBlur = 20;
    ctx.fillRect(pa.x, pa.y, pa.w, pa.h);
    ctx.restore();
    // leading
    ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.lineWidth = 3;
    ctx.strokeRect(pa.x, pa.y, pa.w, pa.h);
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y + pa.h / 2); ctx.lineTo(pa.x + pa.w, pa.y + pa.h / 2);
    ctx.moveTo(pa.x + pa.w / 2, pa.y); ctx.lineTo(pa.x + pa.w / 2, pa.y + pa.h);
    ctx.stroke();
  }
}

function drawBells() {
  for (const b of bells) {
    if (!visible(b.y)) continue;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.swing * 0.2);
    // bell body silhouette
    ctx.fillStyle = "#1b1c26";
    ctx.strokeStyle = "rgba(255,207,77,0.6)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-b.r, b.r * 0.7);
    ctx.quadraticCurveTo(-b.r, -b.r, 0, -b.r);
    ctx.quadraticCurveTo(b.r, -b.r, b.r, b.r * 0.7);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#2a2a38";
    ctx.fillRect(-b.r * 0.2, b.r * 0.6, b.r * 0.4, b.r * 0.35);
    // ring glow
    if (b.ring > 0.01) {
      ctx.globalAlpha = b.ring * 0.6;
      ctx.strokeStyle = COL.gold; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, b.r + (1 - b.ring) * 80 + 20, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawPendulums() {
  for (const pd of pendulums) {
    if (!visible(pd.py) && !visible(pd.by)) continue;
    ctx.strokeStyle = "rgba(120,130,160,0.5)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(pd.px, pd.py); ctx.lineTo(pd.bx, pd.by); ctx.stroke();
    // pivot
    ctx.fillStyle = "#2a2a38"; ctx.beginPath(); ctx.arc(pd.px, pd.py, 8, 0, TAU); ctx.fill();
    // blade
    ctx.save();
    ctx.translate(pd.bx, pd.by);
    ctx.rotate(Math.atan2(pd.by - pd.py, pd.bx - pd.px) + Math.PI / 2);
    ctx.fillStyle = "#0c0d14";
    ctx.strokeStyle = COL.red; ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -pd.r); ctx.lineTo(pd.r, 0); ctx.lineTo(0, pd.r); ctx.lineTo(-pd.r, 0); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}

function drawAnchors() {
  const target = player && player.tethering ? player.anchor : (player ? findAnchor() : null);
  for (const a of anchors) {
    if (a.dead) continue;
    if (!visible(a.y)) continue;
    const isT = a === target;
    const pulse = 0.5 + 0.5 * Math.sin(game.time * 4 + a.x);
    ctx.save();
    ctx.globalAlpha = a.temp ? clamp(a.life, 0, 1) : 1;
    ctx.strokeStyle = a.temp ? COL.gold : (isT ? COL.gold : "rgba(120,200,255,0.7)");
    ctx.lineWidth = isT ? 3.5 : 2;
    ctx.shadowColor = isT ? COL.gold : COL.blue; ctx.shadowBlur = isT ? 18 : 8;
    ctx.beginPath(); ctx.arc(a.x, a.y, a.r + (isT ? 4 : 0), 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(a.x, a.y, 3 + pulse * 2, 0, TAU);
    ctx.fillStyle = isT ? COL.gold : COL.blue; ctx.fill();
    if (isT) { // range/aim hint
      ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.arc(a.x, a.y, a.r + 10, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawHeals() {
  for (const h of heals) {
    if (h.taken || !visible(h.y)) continue;
    const bob = Math.sin((h.bob || 0)) * 6;
    ctx.save();
    ctx.translate(h.x, h.y + bob);
    ctx.shadowColor = COL.blue; ctx.shadowBlur = 22;
    ctx.fillStyle = "rgba(120,210,255,0.9)";
    ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU - Math.PI / 2; const r = i % 2 ? 6 : 14; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function drawEnemies() {
  // Moths
  for (const m of moths) {
    if (m.dead || !visible(m.y)) continue;
    ctx.save(); ctx.translate(m.x, m.y);
    const w = Math.sin(game.time * 12 + m.phase) * 0.6;
    ctx.fillStyle = "#0c0d14"; ctx.strokeStyle = COL.blue; ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(s * 10, 0, 12, 7 + w * 4, s * 0.5, 0, TAU); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = COL.blue; ctx.shadowColor = COL.blue; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(0, 0, 5, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // Hounds
  for (const h of hounds) {
    if (h.dead || !visible(h.y)) continue;
    ctx.save(); ctx.translate(h.x, h.y);
    ctx.fillStyle = "#0c0d14"; ctx.strokeStyle = COL.red; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-18, 8); ctx.lineTo(-12, -10); ctx.lineTo(6, -12); ctx.lineTo(18, -2);
    ctx.lineTo(14, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = COL.red; ctx.shadowColor = COL.red; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(10, -4, 3, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // Nuns
  for (const n of nuns) {
    if (n.dead || !visible(n.y)) continue;
    ctx.save(); ctx.translate(n.x, n.y);
    const tele = n.state === "telegraph";
    ctx.fillStyle = "#0a0a10";
    ctx.strokeStyle = tele ? COL.white : COL.purple; ctx.lineWidth = 2.5;
    ctx.shadowColor = COL.purple; ctx.shadowBlur = tele ? 18 : 8;
    ctx.beginPath();
    ctx.moveTo(0, -n.r); ctx.lineTo(n.r * 0.8, n.r); ctx.lineTo(-n.r * 0.8, n.r); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = tele ? COL.white : COL.purple;
    ctx.beginPath(); ctx.arc(0, -2, 4, 0, TAU); ctx.fill();
    ctx.restore();
  }
}

function drawNunBeams() {
  for (const n of nuns) {
    if (n.dead) continue;
    if (n.state === "telegraph") {
      ctx.save();
      ctx.globalAlpha = 0.4 + 0.4 * Math.sin(game.time * 30);
      ctx.strokeStyle = COL.white; ctx.lineWidth = 1.5;
      ctx.setLineDash([10, 10]);
      ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(n.x + n.aim.x * 1400, n.y + n.aim.y * 1400); ctx.stroke();
      ctx.restore();
    } else if (n.state === "fire" && n.beam) {
      const a = clamp(n.beam.life / n.beam.max, 0, 1);
      ctx.save();
      ctx.strokeStyle = COL.purple; ctx.shadowColor = COL.purple; ctx.shadowBlur = 18;
      ctx.lineWidth = 4 + a * 6;
      ctx.globalAlpha = 0.5 + a * 0.5;
      ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(n.x + n.aim.x * 1400, n.y + n.aim.y * 1400); ctx.stroke();
      ctx.strokeStyle = COL.white; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(n.x + n.aim.x * 1400, n.y + n.aim.y * 1400); ctx.stroke();
      ctx.restore();
    }
  }
}

function drawParticles() {
  for (const p of particles) {
    const a = clamp(p.life / p.max, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.fillStyle = p.col; ctx.shadowColor = p.col; ctx.shadowBlur = 8;
    const s = p.size;
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.7, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.7, 0); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawPlayer() {
  if (!player || player.layers < 0) return;
  const p = player;
  // trail
  for (let i = 0; i < p.trail.length; i++) {
    const tp = p.trail[i];
    const a = (i / p.trail.length) * 0.5;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = tp.col; ctx.shadowColor = tp.col; ctx.shadowBlur = 14;
    const s = (i / p.trail.length) * p.r;
    ctx.beginPath(); ctx.arc(tp.x, tp.y, s, 0, TAU); ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle + p.spin * 0.15);

  // crack-state color
  let core = COL.blue;
  if (p.layers === 2) core = COL.gold;
  else if (p.layers === 1) core = COL.red;
  else if (p.layers === 0) core = COL.white;
  if (p.hitFlash > 0 && Math.floor(p.hitFlash * 30) % 2 === 0) core = COL.white;

  // glass shard polygon (kite/blade)
  const r = p.r;
  ctx.shadowColor = core; ctx.shadowBlur = 22;
  ctx.fillStyle = core;
  ctx.globalAlpha = p.invuln > 0 && Math.floor(p.invuln * 20) % 2 === 0 ? 0.4 : 0.95;
  ctx.beginPath();
  ctx.moveTo(r * 1.6, 0);
  ctx.lineTo(0, -r);
  ctx.lineTo(-r * 0.9, 0);
  ctx.lineTo(0, r);
  ctx.closePath();
  ctx.fill();
  // inner facets
  ctx.globalAlpha = 1;
  ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(r * 1.6, 0); ctx.lineTo(-r * 0.9, 0);
  ctx.moveTo(0, -r); ctx.lineTo(0, r);
  ctx.stroke();

  // crack lines based on damage
  if (p.layers <= 2) {
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-2, -r * 0.6); ctx.lineTo(4, 0); ctx.lineTo(-3, r * 0.5); ctx.stroke();
  }
  if (p.layers <= 1) {
    ctx.beginPath(); ctx.moveTo(r * 0.8, -3); ctx.lineTo(2, 2); ctx.lineTo(r * 0.4, 5); ctx.stroke();
  }
  if (p.layers === 0) {
    ctx.strokeStyle = COL.red; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, r + 4, 0, TAU); ctx.stroke();
  }
  ctx.restore();

  // charge ring while tethering
  if (p.tethering) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = COL.gold; ctx.lineWidth = 3;
    ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(0, 0, r + 12, -Math.PI / 2, -Math.PI / 2 + TAU * p.charge); ctx.stroke();
    ctx.restore();
  }
}

function drawTether() {
  if (!player) return;
  if (player.tethering && player.anchor) {
    const a = player.anchor;
    ctx.save();
    ctx.strokeStyle = COL.gold; ctx.lineWidth = 2.5;
    ctx.shadowColor = COL.gold; ctx.shadowBlur = 12;
    ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.moveTo(player.x, player.y); ctx.lineTo(a.x, a.y); ctx.stroke();
    ctx.restore();
  } else if (game.state === "playing") {
    // aim guide to candidate anchor
    const cand = findAnchor();
    const av = aimVec();
    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.strokeStyle = cand ? COL.gold : "rgba(180,180,200,0.6)";
    ctx.lineWidth = 1.5; ctx.setLineDash([6, 8]);
    ctx.beginPath(); ctx.moveTo(player.x, player.y);
    if (cand) ctx.lineTo(cand.x, cand.y);
    else ctx.lineTo(player.x + av.x * 120, player.y + av.y * 120);
    ctx.stroke();
    ctx.restore();
  }
}

function drawFlashes() {
  for (const f of flashes) {
    const a = clamp(f.t / f.max, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.strokeStyle = f.col; ctx.lineWidth = 3 * a; ctx.shadowColor = f.col; ctx.shadowBlur = 20;
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (1.3 - a), 0, TAU); ctx.stroke();
    ctx.globalAlpha = a * 0.5; ctx.fillStyle = f.col;
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (1.3 - a) * 0.3, 0, TAU); ctx.fill();
    ctx.restore();
  }
}

function drawFloaters() {
  for (const f of floaters) {
    const a = clamp(1 - f.t / f.max, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = f.col;
    ctx.font = "bold 22px Trebuchet MS, sans-serif";
    ctx.textAlign = "center";
    ctx.shadowColor = "#000"; ctx.shadowBlur = 6;
    ctx.fillText(f.txt, f.x, f.y);
    ctx.restore();
  }
}

function drawFinishGate() {
  const y = FINISH_Y;
  if (cam.y > y + 200) return;
  ctx.save();
  // rose window at the summit
  const cx = WORLD_W / 2, cy = y - 40;
  ctx.translate(cx, cy);
  const glow = 0.5 + 0.5 * Math.sin(game.time * 2);
  for (let ring = 3; ring >= 1; ring--) {
    ctx.strokeStyle = [COL.gold, COL.purple, COL.blue][ring - 1];
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 4;
    ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 20 * glow;
    ctx.beginPath(); ctx.arc(0, 0, ring * 34, 0, TAU); ctx.stroke();
  }
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * TAU;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 102, Math.sin(a) * 102); ctx.stroke();
  }
  ctx.restore();
  // light shaft
  ctx.save();
  ctx.globalAlpha = 0.15;
  const lg = ctx.createLinearGradient(0, y - 80, 0, y + 400);
  lg.addColorStop(0, COL.gold); lg.addColorStop(1, "rgba(255,207,77,0)");
  ctx.fillStyle = lg;
  ctx.fillRect(cx - 120, y - 80, 240, 480);
  ctx.restore();
}

/* ----------------------------- HUD --------------------------------- */
const hudLayers = document.getElementById("layers");
const hudRank = document.getElementById("rank");
const hudCombo = document.getElementById("combo");
const hudHeat = document.getElementById("heat-fill");
const hudScore = document.getElementById("score");
const hudHeight = document.getElementById("height");
const hudRiteList = document.getElementById("rite-list");

function rankLetter() {
  const c = game.combo;
  if (c >= 24) return "SS";
  if (c >= 16) return "S";
  if (c >= 10) return "A";
  if (c >= 6) return "B";
  if (c >= 3) return "C";
  return "D";
}
let lastRank = "";
function updateHUD() {
  // layers
  let html = "";
  for (let i = 0; i < 3; i++) {
    let cls = "layer-pip";
    if (i >= player.layers) cls += " lost";
    else if (player.layers === 2) cls += " cracked";
    else if (player.layers <= 1) cls += " splinter";
    html += `<div class="${cls}"></div>`;
  }
  if (player.layers === 0) html += `<div class="layer-pip splinter"></div>`;
  hudLayers.innerHTML = html;

  const rk = rankLetter();
  hudRank.textContent = rk;
  if (rk !== lastRank) { hudRank.style.transform = "scale(1.4)"; setTimeout(() => hudRank.style.transform = "scale(1)", 100); lastRank = rk; }
  hudCombo.textContent = "x" + game.combo;
  hudHeat.style.width = (game.heat * 100) + "%";
  hudScore.textContent = Math.round(game.score).toLocaleString();
  const m = Math.max(0, Math.round((LEVEL_H - player.y) / 50));
  hudHeight.textContent = m + " m / " + Math.round((LEVEL_H - FINISH_Y) / 50) + " m";
}

/* ----------------------------- Hints ------------------------------- */
const hintEl = document.getElementById("hint");
const hint = {
  shown: {}, timer: 0,
  fire(key) {
    if (this.shown[key]) return;
    let msg = "";
    if (key === "slung") msg = "Slung! Now slice an enemy before you land.";
    else if (key === "dash") msg = "Dash-slash! Dash through a Glass Nun's beam to reflect it.";
    if (!msg) return;
    this.shown[key] = true;
    this.show(msg, 3.2);
  },
  show(msg, t) { hintEl.textContent = msg; hintEl.classList.add("show"); this.timer = t; },
  update(dt) {
    if (this.timer > 0) { this.timer -= dt; if (this.timer <= 0) hintEl.classList.remove("show"); }
  },
};

/* ----------------------------- Rites ------------------------------- */
const RITES = [
  { id: "saintRebound", name: "Saint's Rebound", desc: "The first wall you strike after a kill launches you with savage extra force." },
  { id: "choirHook", name: "Choir Hook", desc: "Enemies you kill in midair briefly become tether anchors. Chain through the dead." },
  { id: "blackRosary", name: "Black Rosary", desc: "The more you crack, the harder you cut. Damage scales with every shattered layer." },
];
const riteScreen = document.getElementById("rite-screen");
const riteCards = document.getElementById("rite-cards");
function showRites() {
  game.state = "rite";
  riteCards.innerHTML = "";
  for (const r of RITES) {
    if (rites[r.id]) continue;
    const el = document.createElement("div");
    el.className = "rite-card";
    el.innerHTML = `<h4>${r.name}</h4><p>${r.desc}</p>`;
    el.onclick = () => chooseRite(r.id);
    riteCards.appendChild(el);
  }
  riteScreen.classList.remove("hidden");
}
function chooseRite(id) {
  rites[id] = true;
  riteScreen.classList.add("hidden");
  renderRiteList();
  endGame(true);
}
function renderRiteList() {
  let s = "";
  for (const r of RITES) if (rites[r.id]) s += `<div class="r">✦ ${r.name}</div>`;
  hudRiteList.innerHTML = s;
}

/* ----------------------------- Win / End --------------------------- */
let winHandled = false;
function winReached() {
  if (winHandled) return;
  winHandled = true;
  game.state = "rite";
  // celebratory burst
  for (let i = 0; i < 40; i++) spawnBurst(player.x, player.y, choice([COL.gold, COL.blue, COL.purple]), 1, 500);
  setTimeout(showRites, 600);
}

const endScreen = document.getElementById("end-screen");
const endTitle = document.getElementById("end-title");
const endSub = document.getElementById("end-sub");
const endStats = document.getElementById("end-stats");
function endGame(won) {
  game.state = "over";
  endTitle.textContent = won ? "THE SPIRE IS YOURS" : "SHATTERED";
  endSub.textContent = won
    ? "You reached the summit of the Bell Spine, sunlight made into a blade."
    : "Your last layer gave out against the dark iron. The cathedral keeps climbing without you.";
  const climbed = Math.max(0, Math.round((LEVEL_H - player.y) / 50));
  endStats.innerHTML =
    `<div>Score: <b>${Math.round(game.score).toLocaleString()}</b></div>` +
    `<div>Highest Chain: <b>x${game.bestCombo}</b></div>` +
    `<div>Enemies Cut: <b>${game.kills}</b></div>` +
    `<div>Height Climbed: <b>${climbed} m</b></div>` +
    `<div>Glass Remaining: <b>${won ? Math.max(0, player.layers + 1) : 0} layers</b></div>`;
  endScreen.classList.remove("hidden");
}

/* ----------------------------- Flow -------------------------------- */
const overlay = document.getElementById("overlay");
document.getElementById("start-btn").onclick = startGame;
document.getElementById("restart-btn").onclick = restart;

function startGame() {
  buildLevel();
  player = makePlayer();
  game.state = "playing";
  game.time = 0; game.score = 0; game.combo = 0; game.bestCombo = 0;
  game.heat = 0; game.kills = 0; game.recentKill = 0;
  cam.y = clamp(player.y - viewH * 0.5, 0, LEVEL_H - viewH);
  winHandled = false;
  hint.shown = {};
  renderRiteList();
  overlay.classList.add("hidden");
  endScreen.classList.add("hidden");
  riteScreen.classList.add("hidden");
  hint.show("Hold Left-Click toward a glowing anchor, charge, release to sling. Slice the moths!", 5);
}
function restart() {
  // keep earned rites across restarts (a "run" persists the climb's blessing)
  startGame();
}

/* ----------------------------- Loop -------------------------------- */
let lastT = performance.now();
function frame(now) {
  let dt = (now - lastT) / 1000;
  lastT = now;
  if (dt > 0.05) dt = 0.05; // clamp big steps
  const sdt = dt * (game.state === "playing" ? game.slowmo : 1);

  // sub-step physics for stability at high speed
  if (game.state === "playing") {
    const steps = 2;
    for (let i = 0; i < steps; i++) update(sdt / steps);
    hint.update(dt);
    updateHUD();
  } else {
    // keep particles alive on menus for ambiance
    updateParticles(dt);
  }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// expose a couple of things for debugging in console
window.SHARD = { game, get player() { return player; }, rites };
