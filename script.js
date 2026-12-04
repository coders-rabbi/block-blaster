// বিজ্ঞাপনের সেটিংস (Adsterra নেটিভ ব্যানার)
const ADS = {
  enabled: true,     // false করলে বিজ্ঞাপন বন্ধ
  every: 1,          // প্রতি কয়বার বাটন ক্লিকে একবার বিজ্ঞাপন (১ = প্রতিবার, ৩ = প্রতি তিনবারে একবার)
  countdown: 5,      // কত সেকেন্ড পরে "চালিয়ে যান" বাটন সক্রিয় হবে
  height: 320,       // বিজ্ঞাপনের ফ্রেমের উচ্চতা (px)
  src: "https://bicea.org/21/a9f8edcccd05e377d261fee79a2b7ea8",
  containerId: "container-a9f8edcccd05e377d261fee79a2b7ea8",
};

const SIZE = 8;
const COLORS = ['cyan', 'blue', 'purple', 'green', 'yellow', 'pink', 'orange'];

// Each shape: rows of the piece, "#" = block. w = easy / normal / hard weight.
const SHAPES = [
  { rows: ['#'], w: [6, 3, 1] },
  { rows: ['##'], w: [6, 4, 2] },
  { rows: ['#', '#'], w: [6, 4, 2] },
  { rows: ['###'], w: [5, 4, 3] },
  { rows: ['#', '#', '#'], w: [5, 4, 3] },
  { rows: ['####'], w: [2, 3, 3] },
  { rows: ['#', '#', '#', '#'], w: [2, 3, 3] },
  { rows: ['#####'], w: [1, 2, 3] },
  { rows: ['#', '#', '#', '#', '#'], w: [1, 2, 3] },
  { rows: ['##', '##'], w: [4, 4, 3] },
  { rows: ['###', '###', '###'], w: [1, 2, 3] },
  { rows: ['###', '###'], w: [1, 2, 3] },
  { rows: ['##', '##', '##'], w: [1, 2, 3] },
  // small corners (4 rotations)
  { rows: ['##', '#.'], w: [3, 2, 2] },
  { rows: ['##', '.#'], w: [3, 2, 2] },
  { rows: ['#.', '##'], w: [3, 2, 2] },
  { rows: ['.#', '##'], w: [3, 2, 2] },
  // big corners
  { rows: ['###', '#..', '#..'], w: [0.5, 1, 2] },
  { rows: ['###', '..#', '..#'], w: [0.5, 1, 2] },
  { rows: ['#..', '#..', '###'], w: [0.5, 1, 2] },
  { rows: ['..#', '..#', '###'], w: [0.5, 1, 2] },
  // L
  { rows: ['#.', '#.', '##'], w: [1, 2, 2] },
  { rows: ['.#', '.#', '##'], w: [1, 2, 2] },
  { rows: ['###', '#..'], w: [1, 2, 2] },
  { rows: ['###', '..#'], w: [1, 2, 2] },
  // T
  { rows: ['###', '.#.'], w: [1, 2, 2] },
  { rows: ['.#.', '###'], w: [1, 2, 2] },
  // S / Z
  { rows: ['.##', '##.'], w: [1, 1.5, 3] },
  { rows: ['##.', '.##'], w: [1, 1.5, 3] },
  // diagonals
  { rows: ['#.', '.#'], w: [2, 1.5, 2] },
  { rows: ['.#', '#.'], w: [2, 1.5, 2] },
  { rows: ['#..', '.#.', '..#'], w: [1, 1, 2] },
  { rows: ['..#', '.#.', '#..'], w: [1, 1, 2] },
].map((shape) => {
  const cells = [];
  shape.rows.forEach((row, r) => [...row].forEach((ch, c) => ch === '#' && cells.push([r, c])));
  return { cells, h: shape.rows.length, width: shape.rows[0].length, w: shape.w };
});

const MODES = { easy: 0, normal: 1, hard: 2 };

const $ = (id) => document.getElementById(id);
const boardEl = $('board');
const slots = [...document.querySelectorAll('.slot')];

let state = null;   // { mode, grid, tray, score, combo, over }
let drag = null;
let overTimer = null;

/* ---------- Storage ---------- */
const store = {
  get(key, fallback) {
    try {
      const value = localStorage.getItem('bb:' + key);
      return value === null ? fallback : JSON.parse(value);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('bb:' + key, JSON.stringify(value)); } catch { /* storage blocked */ }
  },
};

const getBest = (mode) => store.get('best:' + mode, 0);
const saveGame = () => store.set('save:' + state.mode, state.over ? null : state);

/* ---------- Sound ---------- */
let soundOn = store.get('sound', true);
let audio = null;

function beep(freq, duration = 0.09, delay = 0, type = 'triangle') {
  if (!soundOn) return;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.15, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + duration);
  } catch { /* audio unavailable */ }
}

const sfx = {
  pick: () => beep(420, 0.05),
  place: () => beep(240, 0.1, 0, 'sine'),
  clear: (n) => { for (let i = 0; i < 3 + n; i++) beep(440 * 1.19 ** i, 0.14, i * 0.06); },
  over: () => [330, 262, 196, 147].forEach((f, i) => beep(f, 0.25, i * 0.16, 'sawtooth')),
};

/* ---------- Game logic ---------- */
const emptyGrid = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(null));

function canPlace(grid, shape, row, col) {
  return SHAPES[shape].cells.every(([r, c]) => {
    const y = row + r, x = col + c;
    return y >= 0 && y < SIZE && x >= 0 && x < SIZE && !grid[y][x];
  });
}

function fitsAnywhere(grid, shape) {
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++)
      if (canPlace(grid, shape, r, c)) return true;
  return false;
}

function randomShape(modeIndex) {
  let roll = Math.random() * SHAPES.reduce((sum, s) => sum + s.w[modeIndex], 0);
  const index = SHAPES.findIndex((s) => (roll -= s.w[modeIndex]) < 0);
  return index < 0 ? 0 : index;
}

function newTray() {
  const modeIndex = MODES[state.mode];
  const random = () => ({
    shape: randomShape(modeIndex),
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
  });
  const tray = [random(), random(), random()];

  // Easy & Normal: make sure at least one new piece can be placed
  if (state.mode !== 'hard' && !tray.some((p) => fitsAnywhere(state.grid, p.shape))) {
    const options = SHAPES.map((_, i) => i).filter((i) => fitsAnywhere(state.grid, i));
    if (options.length) tray[0].shape = options[Math.floor(Math.random() * options.length)];
  }
  return tray;
}

function fullLines(grid) {
  const rows = [], cols = [];
  for (let i = 0; i < SIZE; i++) {
    if (grid[i].every(Boolean)) rows.push(i);
    if (grid.every((row) => row[i])) cols.push(i);
  }
  return { rows, cols };
}

function lineCells({ rows, cols }) {
  const set = new Set();
  rows.forEach((r) => { for (let c = 0; c < SIZE; c++) set.add(r * SIZE + c); });
  cols.forEach((c) => { for (let r = 0; r < SIZE; r++) set.add(r * SIZE + c); });
  return [...set];
}

function place(slot, row, col) {
  const piece = state.tray[slot];
  const shape = SHAPES[piece.shape];
  const placed = shape.cells.map(([r, c]) => (row + r) * SIZE + (col + c));
  shape.cells.forEach(([r, c]) => (state.grid[row + r][col + c] = piece.color));
  state.tray[slot] = null;

  let gained = shape.cells.length;
  const lines = fullLines(state.grid);
  const count = lines.rows.length + lines.cols.length;

  if (count) {
    state.combo++;
    const bonus = count * (count + 1) * 5 * state.combo;
    gained += bonus;
    const cleared = lineCells(lines);
    cleared.forEach(explode);   // effects first, while the colors are still known
    cleared.forEach((i) => (state.grid[Math.floor(i / SIZE)][i % SIZE] = null));

    let text = count > 1 ? ['', '', 'DOUBLE!', 'TRIPLE!'][count] || 'AMAZING!' : 'NICE!';
    if (state.combo > 1) text += `\nCOMBO x${state.combo}`;
    if (state.grid.every((r) => r.every((v) => !v))) {
      gained += 100;
      text = 'ALL CLEAR!';
    }
    showToast(`${text}\n+${bonus}`);
    sfx.clear(count);
    navigator.vibrate?.(30 * count);
  } else {
    state.combo = 0;
    sfx.place();
  }

  state.score += gained;
  if (state.score > getBest(state.mode)) store.set('best:' + state.mode, state.score);
  if (state.tray.every((p) => !p)) state.tray = newTray();

  renderBoard();
  placed.forEach((i) => state.grid[Math.floor(i / SIZE)][i % SIZE] && boardEl.children[i].classList.add('placed'));
  renderTray();
  renderScore(true);
  checkGameOver();
  saveGame();
}

function checkGameOver() {
  if (state.tray.some((p) => p && fitsAnywhere(state.grid, p.shape))) return;
  state.over = true;
  overTimer = setTimeout(() => {
    boardEl.classList.add('over');
    sfx.over();
    overTimer = setTimeout(showGameOver, 800);
  }, 500);
}

/* ---------- Rendering ---------- */
for (let i = 0; i < SIZE * SIZE; i++) boardEl.appendChild(document.createElement('div'));

function renderBoard() {
  [...boardEl.children].forEach((el, i) => {
    const color = state.grid[Math.floor(i / SIZE)][i % SIZE];
    el.className = color ? `cell block-tile c-${color}` : 'cell';
  });
}

function buildPiece(piece, size) {
  const shape = SHAPES[piece.shape];
  const el = document.createElement('div');
  el.className = 'piece';
  el.style.setProperty('--s', size + 'px');
  el.style.gridTemplateColumns = `repeat(${shape.width}, ${size}px)`;
  shape.cells.forEach(([r, c]) => {
    const block = document.createElement('span');
    block.className = `block-tile c-${piece.color}`;
    block.style.gridArea = `${r + 1} / ${c + 1}`;
    el.appendChild(block);
  });
  return el;
}

function renderTray() {
  slots.forEach((slot, i) => {
    const piece = state.tray[i];
    slot.className = 'slot';
    // keep the element (and avoid replaying its animation) if nothing changed
    const key = piece ? `${piece.shape}-${piece.color}` : '';
    if (slot.dataset.key !== key) {
      slot.dataset.key = key;
      slot.replaceChildren();
      if (piece) {
        const { width, h } = SHAPES[piece.shape];
        const room = Math.min(slot.clientWidth || 100, 112) - 14;
        slot.appendChild(buildPiece(piece, Math.min(22, Math.floor(room / Math.max(width, h)))));
      }
    }
    if (piece && !fitsAnywhere(state.grid, piece.shape)) slot.classList.add('unfit');
  });
}

function renderScore(animate) {
  const scoreEl = $('score');
  if (animate) {
    scoreEl.classList.remove('bump');
    void scoreEl.offsetWidth;
    scoreEl.classList.add('bump');
  }
  scoreEl.textContent = state.score;
  $('best').textContent = getBest(state.mode);
}

/* ---------- Effects ---------- */
function explode(index) {
  const cell = boardEl.children[index];
  const rect = cell.getBoundingClientRect();
  const color = state.grid[Math.floor(index / SIZE)][index % SIZE];

  const burst = document.createElement('div');
  burst.className = `burst block-tile c-${color}`;
  Object.assign(burst.style, {
    left: rect.left + 'px', top: rect.top + 'px',
    width: rect.width + 'px', height: rect.height + 'px',
    animationDelay: (index % SIZE + Math.floor(index / SIZE)) * 15 + 'ms',
  });
  document.body.appendChild(burst);
  setTimeout(() => burst.remove(), 800);

  for (let i = 0; i < 3; i++) {
    const p = document.createElement('div');
    p.className = `particle c-${color}`;
    p.style.left = rect.left + rect.width / 2 + 'px';
    p.style.top = rect.top + rect.height / 2 + 'px';
    p.style.setProperty('--x', (Math.random() - 0.5) * 140 + 'px');
    p.style.setProperty('--y', (Math.random() - 0.5) * 140 + 'px');
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 700);
  }
}

function showToast(text) {
  const toast = $('toast');
  toast.textContent = text;
  toast.classList.remove('show');
  void toast.offsetWidth;
  toast.classList.add('show');
}

/* ---------- Drag & drop ---------- */
slots.forEach((slot, i) => {
  slot.addEventListener('pointerdown', (e) => {
    if (drag || !state || state.over || !state.tray[i] || e.button > 0) return;
    e.preventDefault();

    const a = boardEl.children[0].getBoundingClientRect();
    const b = boardEl.children[1].getBoundingClientRect();
    const el = buildPiece(state.tray[i], a.width);
    el.classList.add('floating');
    el.style.gap = b.left - a.right + 'px';
    document.body.appendChild(el);
    slot.classList.add('dragging');

    drag = { slot: i, el, pointer: e.pointerId, pitch: b.left - a.left, touch: e.pointerType !== 'mouse', target: null };
    sfx.pick();
    moveDrag(e);
  });
});

function moveDrag(e) {
  if (!drag || e.pointerId !== drag.pointer) return;
  const { el, pitch, touch } = drag;
  const w = el.offsetWidth, h = el.offsetHeight;
  const left = e.clientX - w / 2;
  // on touch screens keep the piece above the finger
  const top = touch ? e.clientY - h - 55 : e.clientY - h / 2;
  el.style.transform = `translate(${left}px, ${top}px)`;

  const origin = boardEl.children[0].getBoundingClientRect();
  const row = Math.round((top - origin.top) / pitch);
  const col = Math.round((left - origin.left) / pitch);
  const piece = state.tray[drag.slot];
  const target = canPlace(state.grid, piece.shape, row, col) ? { row, col } : null;

  if (target?.row === drag.target?.row && target?.col === drag.target?.col) return;
  drag.target = target;
  renderBoard();
  if (target) preview(piece, row, col);
}

function preview(piece, row, col) {
  const next = state.grid.map((r) => [...r]);
  SHAPES[piece.shape].cells.forEach(([r, c]) => {
    next[row + r][col + c] = piece.color;
    boardEl.children[(row + r) * SIZE + col + c].className = `cell ghost c-${piece.color}`;
  });
  // highlight lines that would be cleared
  lineCells(fullLines(next)).forEach((i) => {
    boardEl.children[i].className = `cell block-tile will-clear c-${piece.color}`;
  });
}

function cancelDrag() {
  if (!drag) return;
  drag.el.remove();
  slots[drag.slot].classList.remove('dragging');
  drag = null;
}

window.addEventListener('pointermove', moveDrag);
window.addEventListener('pointerup', (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  moveDrag(e);
  const { slot, target } = drag;
  cancelDrag();
  if (target) place(slot, target.row, target.col);
  else renderBoard();
});
window.addEventListener('pointercancel', (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  cancelDrag();
  renderBoard();
});
window.addEventListener('resize', () => {
  if (!state) return;
  cancelDrag();
  slots.forEach((s) => delete s.dataset.key);
  renderBoard();
  renderTray();
});

/* ---------- Ads ---------- */
let adTimer = null;

// Shows the ad popup (every ADS.every-th call), then runs `next`.
function withAd(next) {
  if (!ADS.enabled) return next();
  const clicks = store.get('adClicks', 0) + 1;
  store.set('adClicks', clicks);
  if (clicks % Math.max(1, ADS.every) !== 0) return next();

  hideModal();

  // A new frame each time, so the ad script runs again.
  // The sandbox stops the ad from redirecting the game page.
  const frame = document.createElement('iframe');
  frame.title = 'বিজ্ঞাপন';
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  frame.className = 'block w-full border-0';
  frame.style.height = `min(${ADS.height}px, 65vh)`;
  frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><base target="_blank"></head>
    <body style="margin:0">
      <script async data-cfasync="false" src="${ADS.src}"><\/script>
      <div id="${ADS.containerId}"></div>
    </body></html>`;
  $('adSlot').replaceChildren(frame);

  const button = $('adContinue');
  let left = ADS.countdown;
  const tick = () => {
    button.disabled = left > 0;
    button.textContent = left > 0 ? `অপেক্ষা করুন (${left})` : 'চালিয়ে যান ▶';
    if (left <= 0) clearInterval(adTimer);
    left--;
  };
  clearInterval(adTimer);
  adTimer = setInterval(tick, 1000);
  tick();

  button.onclick = () => {
    clearInterval(adTimer);
    $('adSlot').replaceChildren();
    $('adModal').classList.replace('flex', 'hidden');
    next();
  };
  $('adModal').classList.replace('hidden', 'flex');
}

/* ---------- Screens & modal ---------- */
function showScreen(name) {
  ['menu', 'game'].forEach((id) => {
    $(id).classList.toggle('hidden', id !== name);
    $(id).classList.toggle('flex', id === name);
  });
}

function startGame(mode, fresh = false) {
  clearTimeout(overTimer);
  cancelDrag();
  hideModal();

  const saved = fresh ? null : store.get('save:' + mode, null);
  if (saved?.grid && saved?.tray) {
    state = saved;
  } else {
    state = { mode, grid: emptyGrid(), tray: [], score: 0, combo: 0, over: false };
    state.tray = newTray();
  }

  $('modeLabel').textContent = mode.toUpperCase() + ' MODE';
  boardEl.classList.remove('over');
  $('toast').classList.remove('show');
  showScreen('game');
  slots.forEach((s) => delete s.dataset.key);
  renderBoard();
  renderTray();
  renderScore();
  saveGame();
}

function openMenu() {
  clearTimeout(overTimer);
  cancelDrag();
  hideModal();
  document.querySelectorAll('[data-best]').forEach((el) => (el.textContent = getBest(el.dataset.best)));
  showScreen('menu');
}

function showModal({ icon, title, text, score = '', primary, secondary, onPrimary, onSecondary }) {
  $('modalIcon').textContent = icon;
  $('modalTitle').textContent = title;
  $('modalText').textContent = text;
  $('modalScore').textContent = score;
  $('modalPrimary').textContent = primary;
  $('modalSecondary').textContent = secondary;
  $('modalPrimary').onclick = onPrimary;
  $('modalSecondary').onclick = onSecondary;
  $('modal').classList.replace('hidden', 'flex');
}

function hideModal() {
  $('modal').classList.replace('flex', 'hidden');
}

function showGameOver() {
  const isBest = state.score > 0 && state.score >= getBest(state.mode);
  showModal({
    icon: isBest ? '🏆' : '💥',
    title: isBest ? 'New Best!' : 'Game Over',
    text: 'আর কোনো block বসানোর জায়গা নেই',
    score: state.score,
    primary: 'Play Again',
    secondary: 'Menu',
    onPrimary: () => withAd(() => startGame(state.mode, true)),
    onSecondary: openMenu,
  });
}

document.querySelectorAll('[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => startGame(btn.dataset.mode));
});
$('backBtn').addEventListener('click', openMenu);
$('restartBtn').addEventListener('click', () => {
  if (state.over || state.score === 0) return startGame(state.mode, true);
  showModal({
    icon: '🔄',
    title: 'Restart?',
    text: 'এখনকার score হারিয়ে যাবে',
    primary: 'Restart',
    secondary: 'Cancel',
    onPrimary: () => startGame(state.mode, true),
    onSecondary: hideModal,
  });
});

function renderSound() {
  $('soundBtn').textContent = soundOn ? '🔊 Sound On' : '🔇 Sound Off';
}
$('soundBtn').addEventListener('click', () => {
  soundOn = !soundOn;
  store.set('sound', soundOn);
  renderSound();
});

renderSound();
openMenu();
