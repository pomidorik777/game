'use strict';

/* ============================================================
   NEON BREACH — браузерный FPS (raycasting) с чит-меню на Tab
   ============================================================ */

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const W = canvas.width;   // 960
const H = canvas.height;  // 540

const ui = {
  start: $('startOverlay'), pause: $('pauseOverlay'), gameOver: $('gameOverOverlay'),
  menu: $('debugMenu'), crosshair: $('crosshair'), hitMarker: $('hitMarker'),
  reload: $('reloadLabel'), vignette: $('damageVignette'),
  hp: $('hpLabel'), health: $('healthFill'), ammo: $('ammoLabel'), ammoMax: $('ammoMax'),
  wave: $('waveLabel'), enemies: $('enemyLabel'), fps: $('fpsLabel'),
  score: $('scoreMenu'), toast: $('toast'),
  finalWave: $('finalWave'), finalScore: $('finalScore')
};

/* ---------- настройки / баланс ---------- */
const FOV = Math.PI / 3;               // 60°
const PLANE = Math.tan(FOV / 2);        // длина плоскости камеры
const MAG_SIZE = 12;
const RELOAD_TIME = 1.0;
const FIRE_RATE = 0.16;                 // сек на выстрел
const PLAYER_SPEED = 3.4;               // клеток в секунду
const SPRINT_MULT = 1.35;
const TURN_SPEED = 2.4;                 // рад/с (стрелки / Q E)
const MOUSE_SENS = 0.0024;
const ATTACK_RANGE = 9.5;
const ENEMY_RADIUS = 0.34;
const SPRITE_SIZE = 128;

const settings = { aimAssist: false, wallVision: false, triggerBot: false, infiniteAmmo: false, godMode: false };
const CHEAT_NAMES = {
  aimAssist: 'AIMBOT', wallVision: 'WALLHACK', triggerBot: 'TRIGGERBOT',
  infiniteAmmo: 'INFINITE AMMO', godMode: 'GOD MODE'
};

/* ---------- карта 24x24 ('1'..'4' — стены, '.' — пол) ---------- */
const MAP = [
  '111111111111111111111111',
  '1..........2...........1',
  '1..22......2......33...1',
  '1..22......2......33...1',
  '1......................1',
  '1....44444444444444....1',
  '1....4............4....1',
  '1....4..22222.....4....1',
  '1....4..2...2.....4....1',
  '1....4..2...2.....4....1',
  '1....4..2...2.....4....1',
  '1....4..22222.....4....1',
  '1....4............4....1',
  '1....44444....44444....1',
  '1......................1',
  '1..33......2......22...1',
  '1..33......2......22...1',
  '1..........2...........1',
  '1....22222222222222....1',
  '1....2............2....1',
  '1....2............2....1',
  '1..........2...........1',
  '1..........2...........1',
  '111111111111111111111111'
];
const MW = MAP[0].length, MH = MAP.length;

const WALL_STYLE = {
  '1': { base: [22, 34, 58], accent: [105, 245, 229] },
  '2': { base: [34, 30, 72], accent: [143, 124, 255] },
  '3': { base: [62, 22, 54], accent: [255, 77, 141] },
  '4': { base: [16, 48, 56], accent: [105, 245, 229] }
};

function isWall(cx, cy) {
  return cx < 0 || cy < 0 || cx >= MW || cy >= MH || MAP[cy][cx] !== '.';
}

/* ---------- состояние ---------- */
const keys = {};
const mouse = { down: false };
const player = { x: 12.5, y: 2.5, angle: Math.PI / 2, hp: 100, ammo: MAG_SIZE };
let running = false, paused = false, reloading = false, reloadTimer = 0;
let last = 0, time = 0, fireTimer = 0, wave = 1, score = 0, waveCooldown = 0;
let hitFlash = 0, muzzle = 0, recoil = 0, shake = 0, hitMarkerTime = 0;
let bobPhase = 0, moveBlend = 0, toastTimer = 0;
let enemies = [], fx = [];
let aimbotTarget = null;

/* ---------- спрайты дронов ---------- */
function makeDroneSprite(flash) {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE_SIZE;
  const g = c.getContext('2d');
  const cx = SPRITE_SIZE / 2, cy = SPRITE_SIZE / 2;
  const main = flash ? '255,255,255' : '255,77,141';
  const glow = g.createRadialGradient(cx, cy, 6, cx, cy, 62);
  glow.addColorStop(0, `rgba(${main},1)`);
  glow.addColorStop(0.32, `rgba(${main},.55)`);
  glow.addColorStop(0.7, `rgba(${main},.12)`);
  glow.addColorStop(1, `rgba(${main},0)`);
  g.fillStyle = glow;
  g.beginPath(); g.arc(cx, cy, 62, 0, Math.PI * 2); g.fill();

  g.strokeStyle = flash ? 'rgba(255,255,255,.95)' : 'rgba(255,209,223,.95)';
  g.lineWidth = 3;
  g.beginPath(); g.arc(cx, cy, 38, 0, Math.PI * 2); g.stroke();

  g.strokeStyle = `rgba(${main},.9)`;
  g.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * 42, cy + Math.sin(a) * 42);
    g.lineTo(cx + Math.cos(a) * 53, cy + Math.sin(a) * 53);
    g.stroke();
  }

  g.fillStyle = flash ? '#e9fffb' : '#0a0f19';
  g.beginPath(); g.arc(cx, cy, 28, 0, Math.PI * 2); g.fill();

  g.fillStyle = flash ? '#ffffff' : '#ff4d8d';
  g.beginPath(); g.ellipse(cx, cy, 17, 10, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#080b12';
  g.beginPath(); g.ellipse(cx, cy, 6, 8, 0, 0, Math.PI * 2); g.fill();
  if (!flash) {
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.beginPath(); g.arc(cx - 7, cy - 4, 3, 0, Math.PI * 2); g.fill();
  }

  g.fillStyle = `rgba(${main},.85)`;
  g.beginPath(); g.moveTo(12, 64); g.lineTo(30, 52); g.lineTo(30, 76); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(116, 64); g.lineTo(98, 52); g.lineTo(98, 76); g.closePath(); g.fill();
  return c;
}
const sprites = { drone: makeDroneSprite(false), flash: makeDroneSprite(true) };

/* ---------- звук (WebAudio, без файлов) ---------- */
let audioCtx = null;
function ensureAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { audioCtx = null; }
}
function tone(freq, dur, type = 'square', vol = 0.035, slide = 0.5) {
  if (!audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  } catch (e) { /* ignore */ }
}
const sfx = {
  shoot() { tone(230, 0.09, 'square', 0.045, 0.35); tone(95, 0.13, 'sawtooth', 0.04, 0.5); },
  hit() { tone(880, 0.05, 'triangle', 0.04, 1.4); },
  frag() { tone(520, 0.18, 'triangle', 0.05, 2.1); tone(180, 0.22, 'sawtooth', 0.04, 0.4); },
  hurt() { tone(110, 0.2, 'sawtooth', 0.055, 0.4); },
  reload() { tone(300, 0.07, 'square', 0.025, 1.7); },
  ready() { tone(640, 0.06, 'square', 0.03, 1.3); },
  toggle(on) { tone(on ? 660 : 330, 0.07, 'square', 0.03, on ? 1.5 : 0.7); }
};

/* ---------- волновое поле (BFS от игрока) ---------- */
const flow = new Float32Array(MW * MH);
let flowCell = -1, flowTimer = 0;

function computeFlow() {
  flow.fill(Infinity);
  const sx = Math.floor(player.x), sy = Math.floor(player.y);
  if (isWall(sx, sy)) return;
  const q = [sy * MW + sx];
  flow[sy * MW + sx] = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const idx = q[qi], x = idx % MW, y = (idx / MW) | 0, d = flow[idx] + 1;
    if (x + 1 < MW && !isWall(x + 1, y) && flow[idx + 1] > d) { flow[idx + 1] = d; q.push(idx + 1); }
    if (x - 1 >= 0 && !isWall(x - 1, y) && flow[idx - 1] > d) { flow[idx - 1] = d; q.push(idx - 1); }
    if (y + 1 < MH && !isWall(x, y + 1) && flow[idx + MW] > d) { flow[idx + MW] = d; q.push(idx + MW); }
    if (y - 1 >= 0 && !isWall(x, y - 1) && flow[idx - MW] > d) { flow[idx - MW] = d; q.push(idx - MW); }
  }
  flowCell = sy * MW + sx;
}

/* ---------- геометрия / коллизии ---------- */
function collides(x, y, r) {
  const minX = Math.floor(x - r), maxX = Math.floor(x + r);
  const minY = Math.floor(y - r), maxY = Math.floor(y + r);
  for (let cy = minY; cy <= maxY; cy++) {
    for (let cx = minX; cx <= maxX; cx++) {
      if (!isWall(cx, cy)) continue;
      const nx = Math.max(cx, Math.min(x, cx + 1));
      const ny = Math.max(cy, Math.min(y, cy + 1));
      if ((x - nx) ** 2 + (y - ny) ** 2 < r * r) return true;
    }
  }
  return false;
}

function movePlayer(dx, dy) {
  if (!collides(player.x + dx, player.y, 0.28)) player.x += dx;
  if (!collides(player.x, player.y + dy, 0.28)) player.y += dy;
}

function hasLOS(x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
  if (d < 0.001) return true;
  const steps = Math.ceil(d / 0.05);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isWall(Math.floor(x1 + dx * t), Math.floor(y1 + dy * t))) return false;
  }
  return true;
}

function angleDiff(a, b) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

/* ---------- враги / волны ---------- */
function spawnWave() {
  const count = Math.min(16, 3 + wave * 2);          // волна 1 → 5 дронов
  const hp = 2 + Math.floor((wave - 1) / 2);
  const candidates = [];
  for (let y = 1; y < MH - 1; y++) {
    for (let x = 1; x < MW - 1; x++) {
      if (MAP[y][x] !== '.') continue;
      const d = flow[y * MW + x];
      if (d === Infinity || d < 7) continue;
      candidates.push([x + 0.5, y + 0.5]);
    }
  }
  let placed = 0, tries = 0;
  while (placed < count && tries++ < 800 && candidates.length) {
    const c = candidates[(Math.random() * candidates.length) | 0];
    if (enemies.some(e => Math.hypot(e.x - c[0], e.y - c[1]) < 1.2)) continue;
    enemies.push({
      x: c[0], y: c[1], r: ENEMY_RADIUS, hp, maxHp: hp,
      speed: Math.min(2.7, 1.45 + Math.random() * 0.45 + wave * 0.06),
      flash: 0.55, attack: 1 + Math.random() * 1.5, alive: true, visible: false,
      bob: Math.random() * Math.PI * 2
    });
    placed++;
  }
  showToast(`WAVE ${wave} — ${placed} HOSTILES`);
  tone(180, 0.18, 'sawtooth', 0.035, 1.8);
}

function resetGame() {
  player.x = 12.5; player.y = 2.5; player.angle = Math.PI / 2;
  player.hp = 100; player.ammo = MAG_SIZE;
  paused = false; reloading = false; reloadTimer = 0; fireTimer = 0;
  wave = 1; score = 0; waveCooldown = 0;
  hitFlash = 0; muzzle = 0; recoil = 0; shake = 0; hitMarkerTime = 0;
  bobPhase = 0; moveBlend = 0; time = 0;
  enemies = []; fx = []; aimbotTarget = null;
  mouse.down = false;
  flowTimer = 0; flowCell = -1;
  computeFlow();
  spawnWave();
  updateHud();
}

/* ---------- экранные частицы ---------- */
function screenPosOf(e) {
  const dirX = Math.cos(player.angle), dirY = Math.sin(player.angle);
  const planeX = -dirY * PLANE, planeY = dirX * PLANE;
  const relX = e.x - player.x, relY = e.y - player.y;
  const invDet = 1 / (planeX * dirY - dirX * planeY);
  const tx = invDet * (dirY * relX - dirX * relY);
  const ty = invDet * (-planeY * relX + planeX * relY);
  if (ty <= 0.2) return null;
  return { x: (W / 2) * (1 + tx / ty), y: H / 2 - 0.15 * H / ty, size: H / ty * 0.9 };
}

function spawnFx(pos, n, colors, power = 1) {
  if (!pos) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = (70 + Math.random() * 260) * power;
    fx.push({
      x: pos.x, y: pos.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 50,
      life: 0.25 + Math.random() * 0.35, maxLife: 0.6,
      color: colors[(Math.random() * colors.length) | 0], size: 2 + Math.random() * 3
    });
  }
}

function startReload() {
  if (reloading || settings.infiniteAmmo || player.ammo >= MAG_SIZE || !running || paused) return;
  reloading = true; reloadTimer = RELOAD_TIME;
  sfx.reload();
}

function killEnemy(e) {
  e.alive = false;
  score += 100;
  spawnFx(screenPosOf(e), 22, ['#ff4d8d', '#ffd1df', '#69f5e5', '#ffffff'], 1.25);
  sfx.frag();
}

function findReticleTarget() {
  let best = null, bestDiff = Infinity;
  for (const e of enemies) {
    if (!e.alive || !e.visible) continue;
    const dx = e.x - player.x, dy = e.y - player.y;
    const d = Math.hypot(dx, dy) || 0.0001;
    const diff = Math.abs(angleDiff(Math.atan2(dy, dx), player.angle));
    const half = Math.atan2(e.r + 0.04, d);
    if (diff <= Math.max(half, 0.014) && diff < bestDiff) { best = e; bestDiff = diff; }
  }
  return best;
}

function tryShoot() {
  if (!running || paused || reloading || fireTimer > 0) return;
  if (!settings.infiniteAmmo && player.ammo <= 0) { startReload(); return; }

  fireTimer = FIRE_RATE;
  if (!settings.infiniteAmmo) player.ammo--;
  muzzle = 1; recoil = 1;
  sfx.shoot();

  const target = findReticleTarget();
  if (target) {
    target.hp--;
    target.flash = 0.12;
    score += 20;
    hitMarkerTime = 0.16;
    spawnFx(screenPosOf(target), 9, ['#ff4d8d', '#ffd1df', '#ffffff'], 0.8);
    sfx.hit();
    if (target.hp <= 0) killEnemy(target);
  }
  if (!settings.infiniteAmmo && player.ammo <= 0) startReload();
}

/* ---------- аимбот ---------- */
function updateAimbot(dt) {
  aimbotTarget = null;
  if (!settings.aimAssist) return;
  let best = null, bestCost = Infinity;
  for (const e of enemies) {
    if (!e.alive || !e.visible) continue;
    const dx = e.x - player.x, dy = e.y - player.y;
    const d = Math.hypot(dx, dy);
    if (d > 30) continue;
    const diff = Math.abs(angleDiff(Math.atan2(dy, dx), player.angle));
    if (diff > 0.95) continue;                 // берём цель в пределах ~54° от прицела
    const cost = diff + d * 0.002;
    if (cost < bestCost) { bestCost = cost; best = e; }
  }
  aimbotTarget = best;
  if (!best) return;
  const targetAngle = Math.atan2(best.y - player.y, best.x - player.x);
  const diff = angleDiff(targetAngle, player.angle);
  const maxStep = 18 * dt;                     // быстрый довод прицела
  player.angle += Math.max(-maxStep, Math.min(maxStep, diff));
}

/* ---------- враги ---------- */
function moveEnemy(e, nx, ny) {
  if (!collides(nx, e.y, e.r)) e.x = nx;
  if (!collides(e.x, ny, e.r)) e.y = ny;
}

function updateEnemies(dt) {
  for (const e of enemies) {
    if (!e.alive) continue;
    e.flash = Math.max(0, e.flash - dt);
    e.bob += dt * 2;
    const dx = player.x - e.x, dy = player.y - e.y;
    const d = Math.hypot(dx, dy) || 0.0001;

    // если враг близко, но за стеной — продолжаем обходить по полю пути
    if (d > 2.6 || !hasLOS(player.x, player.y, e.x, e.y)) {
      const cx = Math.floor(e.x), cy = Math.floor(e.y);
      const curIdx = cy * MW + cx;
      const curD = flow[curIdx];
      let bx = -1, by = -1, bd = curD;
      if (curD !== Infinity) {
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
          if (isWall(nx, ny)) continue;
          const nd = flow[ny * MW + nx];
          if (nd < bd) { bd = nd; bx = nx; by = ny; }
        }
      }
      const tx = bx >= 0 ? bx + 0.5 : player.x;
      const ty = by >= 0 ? by + 0.5 : player.y;
      const mdx = tx - e.x, mdy = ty - e.y, md = Math.hypot(mdx, mdy);
      if (md > 0.03) {
        const sp = e.speed * dt;
        moveEnemy(e, e.x + mdx / md * sp, e.y + mdy / md * sp);
      }
    }

    e.visible = hasLOS(player.x, player.y, e.x, e.y);
    const nd = Math.hypot(player.x - e.x, player.y - e.y);
    if (e.visible && nd < ATTACK_RANGE) {
      e.attack -= dt;
      if (e.attack <= 0) {
        e.attack = 1.2 + Math.random() * 0.9;
        e.flash = 0.1;
        if (!settings.godMode) damagePlayer(8 + Math.min(4, wave - 1));
        else hitFlash = Math.max(hitFlash, 0.1);
      }
    } else if (e.attack < 0.45) {
      e.attack = 0.45;
    }
  }

  // лёгкое расталкивание, чтобы дроны не слипались в одну точку
  for (let i = 0; i < enemies.length; i++) {
    for (let j = i + 1; j < enemies.length; j++) {
      const a = enemies[i], b = enemies[j];
      if (!a.alive || !b.alive) continue;
      let dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.0001 && d < 0.75) {
        const push = (0.75 - d) * 0.5;
        dx /= d; dy /= d;
        moveEnemy(a, a.x - dx * push, a.y - dy * push);
        moveEnemy(b, b.x + dx * push, b.y + dy * push);
      }
    }
  }

  enemies = enemies.filter(e => e.alive);
}

function damagePlayer(amount) {
  if (settings.godMode || !running) return;
  player.hp -= amount;
  hitFlash = 0.45;
  shake = 0.6;
  sfx.hurt();
  if (player.hp <= 0) {
    player.hp = 0;
    running = false;
    paused = false;
    if (document.pointerLockElement) document.exitPointerLock();
    ui.menu.classList.add('hidden');
    ui.pause.classList.add('hidden');
    ui.finalWave.textContent = wave;
    ui.finalScore.textContent = String(score).padStart(6, '0');
    ui.gameOver.classList.remove('hidden');
    updateHud();
  }
}

/* ---------- обновление ---------- */
function update(dt) {
  if (!running || paused) return;
  time += dt;
  fireTimer = Math.max(0, fireTimer - dt);
  muzzle = Math.max(0, muzzle - dt * 7);
  recoil = Math.max(0, recoil - dt * 6);
  hitFlash = Math.max(0, hitFlash - dt * 1.6);
  shake = Math.max(0, shake - dt * 2.2);
  hitMarkerTime = Math.max(0, hitMarkerTime - dt);

  if (reloading) {
    reloadTimer -= dt;
    if (reloadTimer <= 0) { reloading = false; player.ammo = MAG_SIZE; sfx.ready(); }
  }

  // движение игрока
  let forward = 0, strafe = 0;
  if (keys.KeyW || keys.ArrowUp) forward += 1;
  if (keys.KeyS || keys.ArrowDown) forward -= 1;
  if (keys.KeyD) strafe += 1;
  if (keys.KeyA) strafe -= 1;
  if (keys.ArrowLeft || keys.KeyQ) player.angle -= TURN_SPEED * dt;
  if (keys.ArrowRight || keys.KeyE) player.angle += TURN_SPEED * dt;

  const moving = forward !== 0 || strafe !== 0;
  if (moving) {
    const len = Math.hypot(forward, strafe) || 1;
    forward /= len; strafe /= len;
    const sprint = keys.ShiftLeft || keys.ShiftRight;
    const speed = PLAYER_SPEED * (sprint ? SPRINT_MULT : 1);
    const dirX = Math.cos(player.angle), dirY = Math.sin(player.angle);
    movePlayer((dirX * forward - dirY * strafe) * speed * dt, (dirY * forward + dirX * strafe) * speed * dt);
    bobPhase += dt * (sprint ? 12 : 9);
    moveBlend = Math.min(1, moveBlend + dt * 8);
  } else {
    moveBlend = Math.max(0, moveBlend - dt * 8);
  }

  // пересчёт поля пути
  flowTimer -= dt;
  const pIdx = Math.floor(player.y) * MW + Math.floor(player.x);
  if (pIdx !== flowCell || flowTimer <= 0) { computeFlow(); flowTimer = 0.2; }

  // враги, прицел, стрельба
  updateEnemies(dt);
  updateAimbot(dt);
  const reticle = findReticleTarget();
  ui.crosshair.classList.toggle('locked', !!reticle);

  if (!reloading && (mouse.down || (settings.triggerBot && reticle))) tryShoot();

  // волны
  if (enemies.length === 0) {
    if (waveCooldown <= 0) {
      waveCooldown = 2.0;
      score += 250;
      showToast('WAVE CLEARED // +250');
    } else {
      waveCooldown -= dt;
      if (waveCooldown <= 0) {
        wave++;
        computeFlow();
        spawnWave();
      }
    }
  }

  // частицы
  for (const p of fx) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt; p.vx *= 0.97; p.life -= dt;
  }
  fx = fx.filter(p => p.life > 0);
}

/* ---------- HUD / уведомления ---------- */
function updateHud() {
  ui.hp.textContent = Math.max(0, Math.ceil(player.hp));
  ui.health.style.width = Math.max(0, Math.min(100, player.hp)) + '%';
  const low = player.hp <= 30;
  ui.health.style.background = low ? '#ff4d8d' : '';
  ui.health.style.boxShadow = low ? '0 0 12px #ff4d8d' : '';
  ui.ammo.textContent = settings.infiniteAmmo ? '∞' : reloading ? '--' : String(player.ammo);
  ui.ammoMax.textContent = settings.infiniteAmmo ? '' : '/ ' + MAG_SIZE;
  ui.reload.classList.toggle('hidden', !reloading);
  ui.wave.textContent = 'WAVE ' + wave;
  ui.enemies.textContent = 'HOSTILES ' + enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0);
  ui.score.textContent = 'SCORE ' + String(score).padStart(6, '0');
  ui.vignette.style.opacity = String(Math.min(1, hitFlash * 2.2));
  ui.hitMarker.style.opacity = String(Math.min(1, hitMarkerTime / 0.16));
}

function showToast(text) {
  ui.toast.textContent = text;
  ui.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 1800);
}

/* ============================================================
   РЕНДЕР
   ============================================================ */
function drawBackground(horizon) {
  const ceil = ctx.createLinearGradient(0, 0, 0, horizon);
  ceil.addColorStop(0, '#04060c');
  ceil.addColorStop(1, '#0d1628');
  ctx.fillStyle = ceil;
  ctx.fillRect(0, 0, W, horizon);

  const floor = ctx.createLinearGradient(0, horizon, 0, H);
  floor.addColorStop(0, '#0a1322');
  floor.addColorStop(1, '#03050a');
  ctx.fillStyle = floor;
  ctx.fillRect(0, horizon, W, H - horizon);

  ctx.fillStyle = 'rgba(105,245,229,.07)';
  ctx.fillRect(0, horizon - 2, W, 4);
}

const zbuf = new Float32Array(W);

function renderWalls(dirX, dirY, planeX, planeY, horizon) {
  const px = player.x, py = player.y;
  for (let x = 0; x < W; x++) {
    const cameraX = 2 * x / W - 1;
    const rayDirX = dirX + planeX * cameraX;
    const rayDirY = dirY + planeY * cameraX;

    let mapX = Math.floor(px), mapY = Math.floor(py);
    const deltaDistX = rayDirX === 0 ? 1e30 : Math.abs(1 / rayDirX);
    const deltaDistY = rayDirY === 0 ? 1e30 : Math.abs(1 / rayDirY);
    let stepX, stepY, sideDistX, sideDistY;
    if (rayDirX < 0) { stepX = -1; sideDistX = (px - mapX) * deltaDistX; }
    else { stepX = 1; sideDistX = (mapX + 1 - px) * deltaDistX; }
    if (rayDirY < 0) { stepY = -1; sideDistY = (py - mapY) * deltaDistY; }
    else { stepY = 1; sideDistY = (mapY + 1 - py) * deltaDistY; }

    let side = 0, hit = false, guard = 0, cell = '1';
    while (!hit && guard++ < 128) {
      if (sideDistX < sideDistY) { sideDistX += deltaDistX; mapX += stepX; side = 0; }
      else { sideDistY += deltaDistY; mapY += stepY; side = 1; }
      if (isWall(mapX, mapY)) { hit = true; cell = MAP[mapY][mapX]; }
    }

    let perp = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
    if (perp < 0.02) perp = 0.02;
    zbuf[x] = perp;

    const lineH = Math.floor(H / perp);
    const top = horizon - lineH / 2;
    const pal = WALL_STYLE[cell] || WALL_STYLE['1'];
    let wallX = side === 0 ? py + perp * rayDirY : px + perp * rayDirX;
    wallX -= Math.floor(wallX);

    const shade = Math.max(0.12, 1 - perp / 24) * (side === 1 ? 0.72 : 1);
    const fog = Math.min(1, perp / 30);
    const r = Math.round(pal.base[0] * shade + 4 * fog);
    const g = Math.round(pal.base[1] * shade + 6 * fog);
    const b = Math.round(pal.base[2] * shade + 10 * fog);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, top, 1, lineH);

    if (lineH > 6) {
      const dWall = Math.abs(wallX - 0.5);
      if (dWall < 0.04) {
        const core = dWall < 0.014;
        const k = Math.max(0.25, shade * 1.25) * (core ? 1 : 0.6);
        ctx.fillStyle = `rgb(${Math.round(pal.accent[0] * k)},${Math.round(pal.accent[1] * k)},${Math.round(pal.accent[2] * k)})`;
        ctx.fillRect(x, top + lineH * 0.16, 1, lineH * 0.68);
      }
      const trim = Math.max(1, Math.min(3, lineH * 0.02));
      ctx.fillStyle = `rgba(${pal.accent[0]},${pal.accent[1]},${pal.accent[2]},${Math.min(0.55, shade * 0.6)})`;
      ctx.fillRect(x, top, 1, trim);
      ctx.fillRect(x, top + lineH - trim, 1, trim);
    }
  }
}

function projectEnemy(e, dirX, dirY, planeX, planeY, horizon) {
  const relX = e.x - player.x, relY = e.y - player.y;
  const invDet = 1 / (planeX * dirY - dirX * planeY);
  const tx = invDet * (dirY * relX - dirX * relY);
  const ty = invDet * (-planeY * relX + planeX * relY);
  if (ty <= 0.15) return null;
  const size = Math.abs(H / ty) * 0.9;
  const sx = (W / 2) * (1 + tx / ty);
  if (sx + size / 2 < -60 || sx - size / 2 > W + 60) return null;
  const hover = 0.22;
  const bob = Math.sin(e.bob) * 0.03;
  const cy = horizon + (0.5 - hover - 0.45 + bob) * H / ty;
  return { e, sx, cy, size, depth: ty, left: sx - size / 2, top: cy - size / 2 };
}

function drawSprite(p) {
  const sprite = p.e.flash > 0 ? sprites.flash : sprites.drone;
  const x0 = Math.max(0, Math.floor(p.left));
  const x1 = Math.min(W, Math.ceil(p.left + p.size));
  for (let x = x0; x < x1; x++) {
    if (zbuf[x] <= p.depth) continue;
    let u = Math.floor((x - p.left) / p.size * SPRITE_SIZE);
    if (u < 0) u = 0; else if (u >= SPRITE_SIZE) u = SPRITE_SIZE - 1;
    ctx.drawImage(sprite, u, 0, 1, SPRITE_SIZE, x, p.top, 1, p.size);
  }
}

function drawGhost(p) {
  const sprite = p.e.flash > 0 ? sprites.flash : sprites.drone;
  ctx.save();
  ctx.globalAlpha = 0.34;
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(sprite, p.left, p.top, p.size, p.size);
  ctx.restore();
}

function drawCornerBox(x, y, w, h, len) {
  ctx.beginPath();
  ctx.moveTo(x, y + len); ctx.lineTo(x, y); ctx.lineTo(x + len, y);
  ctx.moveTo(x + w - len, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + len);
  ctx.moveTo(x + w, y + h - len); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - len, y + h);
  ctx.moveTo(x + len, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - len);
  ctx.stroke();
}

function drawOverlays(projections) {
  for (const p of projections) {
    const isAim = settings.aimAssist && p.e === aimbotTarget;
    if (!settings.wallVision && !isAim) continue;
    const e = p.e;
    const blocked = !e.visible;
    if (blocked && !settings.wallVision) continue;
    const pad = Math.max(4, p.size * 0.08);
    const bx = p.left - pad, by = p.top - pad, bs = p.size + pad * 2;
    const color = settings.wallVision && blocked ? '#ff4d8d' : '#69f5e5';

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = blocked ? 0.95 : 0.75;
    drawCornerBox(bx, by, bs, bs, Math.max(8, bs * 0.16));

    if (settings.wallVision) {
      const bw = Math.max(36, p.size * 0.8);
      const barX = p.sx - bw / 2, barY = by - 11;
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = 'rgba(5,8,14,.82)';
      ctx.fillRect(barX, barY, bw, 5);
      ctx.fillStyle = color;
      ctx.fillRect(barX, barY, bw * Math.max(0, e.hp / e.maxHp), 5);
      const dist = Math.hypot(e.x - player.x, e.y - player.y);
      ctx.font = '10px "Space Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = blocked ? '#ff9cbd' : '#a9fff6';
      ctx.fillText((blocked ? 'THROUGH WALL · ' : '') + Math.round(dist) + 'm', p.sx, barY - 5);
    }
    ctx.restore();
  }
}

function drawFx() {
  for (const p of fx) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawWeapon() {
  const swayX = Math.cos(bobPhase) * 11 * moveBlend;
  const swayY = Math.abs(Math.sin(bobPhase)) * 9 * moveBlend + recoil * 22;
  const idle = Math.sin(time * 1.7) * 2;
  ctx.save();
  ctx.translate(W * 0.64 + swayX, H + 14 + swayY + idle * 0.4);
  ctx.rotate(-0.05 + Math.cos(bobPhase) * 0.012 * moveBlend + recoil * 0.035);

  if (muzzle > 0) {
    const fl = muzzle;
    const g = ctx.createRadialGradient(12, -238, 2, 12, -238, 115);
    g.addColorStop(0, `rgba(255,255,255,${0.95 * fl})`);
    g.addColorStop(0.25, `rgba(105,245,229,${0.75 * fl})`);
    g.addColorStop(1, 'rgba(105,245,229,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(12, -238, 115, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${0.9 * fl})`;
    ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + 0.3;
      const r1 = 16, r2 = 44 + Math.random() * 34;
      ctx.beginPath();
      ctx.moveTo(12 + Math.cos(a) * r1, -238 + Math.sin(a) * r1);
      ctx.lineTo(12 + Math.cos(a) * r2, -238 + Math.sin(a) * r2);
      ctx.stroke();
    }
  }

  // корпус
  ctx.fillStyle = '#0a111d';
  ctx.strokeStyle = '#69f5e5';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-38, 8); ctx.lineTo(-30, -118); ctx.lineTo(-12, -150); ctx.lineTo(-10, -235);
  ctx.lineTo(34, -235); ctx.lineTo(36, -150); ctx.lineTo(58, -112); ctx.lineTo(66, 8);
  ctx.closePath(); ctx.fill(); ctx.stroke();

  ctx.fillStyle = 'rgba(105,245,229,.16)';
  ctx.fillRect(-10, -235, 44, 32);
  ctx.fillStyle = '#69f5e5';
  ctx.fillRect(-6, -230, 36, 4);
  ctx.fillStyle = 'rgba(255,77,141,.9)';
  ctx.fillRect(-8, -194, 40, 3);

  ctx.strokeStyle = 'rgba(255,77,141,.65)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-24, -116); ctx.lineTo(-20, -44); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(40, -100); ctx.lineTo(46, -34); ctx.stroke();

  // рукоять
  ctx.fillStyle = '#0b1422';
  ctx.strokeStyle = 'rgba(105,245,229,.5)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(50, -40); ctx.lineTo(92, -6); ctx.lineTo(84, 14); ctx.lineTo(46, -8);
  ctx.closePath(); ctx.fill(); ctx.stroke();

  // прицел
  ctx.fillStyle = '#69f5e5';
  ctx.fillRect(6, -244, 8, 10);
  ctx.restore();
}

function render() {
  const horizon = H / 2 + Math.sin(bobPhase) * 3.5 * moveBlend + (Math.random() - 0.5) * shake * 12;
  drawBackground(horizon);

  const dirX = Math.cos(player.angle), dirY = Math.sin(player.angle);
  const planeX = -dirY * PLANE, planeY = dirX * PLANE;
  renderWalls(dirX, dirY, planeX, planeY, horizon);

  const projections = [];
  for (const e of enemies) {
    if (!e.alive) continue;
    const p = projectEnemy(e, dirX, dirY, planeX, planeY, horizon);
    if (p) projections.push(p);
  }
  projections.sort((a, b) => b.depth - a.depth);

  for (const p of projections) {
    if (!p.e.visible) {
      if (settings.wallVision) drawGhost(p);
      continue;
    }
    drawSprite(p);
  }

  drawOverlays(projections);
  drawFx();
  drawWeapon();
  updateHud();
}

let fpsTimer = 0, fpsFrames = 0;

function loop(t) {
  const raw = (t - last) / 1000;
  last = t;
  const dt = Math.min(0.05, raw > 0 ? raw : 0.016);
  if (running && !paused) update(dt);
  render();

  fpsTimer += raw || 0; fpsFrames++;
  if (fpsTimer >= 0.4) {
    ui.fps.textContent = Math.round(fpsFrames / fpsTimer) + ' FPS';
    fpsTimer = 0; fpsFrames = 0;
  }
  requestAnimationFrame(loop);
}

/* ============================================================
   УПРАВЛЕНИЕ / СТАРТ
   ============================================================ */
function requestLock() {
  try {
    const p = canvas.requestPointerLock && canvas.requestPointerLock();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (e) { /* pointer lock может быть недоступен */ }
}

function startGame() {
  ensureAudio();
  resetGame();
  running = true;
  paused = false;
  ui.start.classList.add('hidden');
  ui.gameOver.classList.add('hidden');
  ui.pause.classList.add('hidden');
  ui.menu.classList.add('hidden');
  last = performance.now();
  requestLock();
}

function resumeGame() {
  if (!running) return;
  ensureAudio();
  paused = false;
  ui.pause.classList.add('hidden');
  requestLock();
}

function toggleMenu() {
  if (!running) return;
  const isOpen = !ui.menu.classList.contains('hidden');
  if (!isOpen) {
    paused = true;
    ui.pause.classList.add('hidden');
    ui.menu.classList.remove('hidden');
    mouse.down = false;
    if (document.pointerLockElement) document.exitPointerLock();
    sfx.toggle(true);
  } else {
    ui.menu.classList.add('hidden');
    paused = false;
    ensureAudio();
    requestLock();
    sfx.toggle(false);
  }
}

/* ------ читы: загрузка/сохранение и переключатели ------ */
function saveSettings() {
  try { localStorage.setItem('neon-breach-cheats', JSON.stringify(settings)); } catch (e) {}
}
function loadSettings() {
  try {
    const raw = localStorage.getItem('neon-breach-cheats');
    if (!raw) return;
    const saved = JSON.parse(raw);
    for (const key of Object.keys(settings)) {
      if (typeof saved[key] === 'boolean') settings[key] = saved[key];
    }
  } catch (e) {}
}

loadSettings();
for (const key of Object.keys(settings)) {
  const el = $(key);
  if (!el) continue;
  el.checked = settings[key];
  el.addEventListener('change', () => {
    ensureAudio();
    settings[key] = el.checked;
    if (key === 'infiniteAmmo' && el.checked) {
      reloading = false; reloadTimer = 0; player.ammo = MAG_SIZE;
    }
    saveSettings();
    showToast(`${CHEAT_NAMES[key]} // ${el.checked ? 'ON' : 'OFF'}`);
    sfx.toggle(el.checked);
    updateHud();
  });
}

$('startButton').addEventListener('click', startGame);
$('restartButton').addEventListener('click', startGame);
ui.pause.addEventListener('click', resumeGame);

canvas.addEventListener('mousedown', () => {
  if (!running) return;
  ensureAudio();
  if (paused && ui.menu.classList.contains('hidden')) {
    resumeGame();
    mouse.down = true;
    return;
  }
  if (document.pointerLockElement !== canvas) requestLock();
  mouse.down = true;
});
window.addEventListener('mouseup', () => { mouse.down = false; });

canvas.addEventListener('mousemove', (e) => {
  if (!running || paused) return;
  if (document.pointerLockElement === canvas) {
    player.angle += e.movementX * MOUSE_SENS;
  }
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) {
    if (running && !paused) ui.pause.classList.add('hidden');
  } else if (running && !paused && ui.menu.classList.contains('hidden')) {
    paused = true;
    mouse.down = false;
    ui.pause.classList.remove('hidden');
  }
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Tab') {
    e.preventDefault();
    if (running) toggleMenu();
    return;
  }
  if (e.code === 'Escape') {
    if (running && !ui.menu.classList.contains('hidden')) toggleMenu();
    return;
  }
  if (e.code === 'Enter' && !running) { startGame(); return; }
  if (e.code === 'KeyR' && running && !paused) startReload();
  keys[e.code] = true;
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => {
  mouse.down = false;
  for (const k in keys) keys[k] = false;
});

requestAnimationFrame(loop);
