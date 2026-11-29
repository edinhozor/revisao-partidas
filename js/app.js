import { Chess } from '../vendor/chess.js';
import { Engine } from './engine.js';
import { Board } from './board.js';
import {
  CLASSES, TAGS, winPct, evalText, parseGame, terminalEval, classify, explain, summarize,
  uciToMove, pvToSan, pieceName,
} from './review.js';

// ---------------- estado ----------------
const $ = (s) => document.querySelector(s);
const DEFAULT_USER = 'desirebv';
const state = {
  user: localStorage.getItem('cr:user') || DEFAULT_USER,
  depth: +(localStorage.getItem('cr:depth') || 14),
  archives: [],
  loadedMonths: 0,
  games: [],
  cur: null, // { g, game, pos, moves, myColor, ply, summary }
  showBest: true,
  tryMode: null,
  analysisToken: null,
};
let engine = null; // análise de partidas
let engine2 = null; // tentativas / treino
const getEngine = () => (engine ||= new Engine());
const getEngine2 = () => (engine2 ||= new Engine());

const board = new Board($('#board'));
const trainBoard = new Board($('#trainBoard'));

// ---------------- armazenamento ----------------
const CACHE_V = 1;
const cacheKey = (url) => `cr:a:${url}`;
function loadAnalysis(url) {
  try {
    const d = JSON.parse(localStorage.getItem(cacheKey(url)));
    return d && d.v === CACHE_V ? d : null;
  } catch {
    return null;
  }
}
function saveAnalysis(g, pos, depth) {
  const meta = {
    url: g.url, pgn: g.pgn, end_time: g.end_time, time_class: g.time_class, eco: g.eco,
    white: { username: g.white.username, rating: g.white.rating, result: g.white.result },
    black: { username: g.black.username, rating: g.black.rating, result: g.black.result },
  };
  const data = { v: CACHE_V, depth, pos, meta };
  try {
    localStorage.setItem(cacheKey(g.url), JSON.stringify(data));
  } catch (e) {
    // cheio: apaga as análises mais antigas
    const keys = Object.keys(localStorage).filter((k) => k.startsWith('cr:a:'));
    keys.slice(0, 20).forEach((k) => localStorage.removeItem(k));
    try { localStorage.setItem(cacheKey(g.url), JSON.stringify(data)); } catch {}
  }
}
function allAnalyses() {
  const out = [];
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith('cr:a:')) continue;
    try {
      const d = JSON.parse(localStorage.getItem(k));
      if (d?.v === CACHE_V) out.push(d);
    } catch {}
  }
  return out;
}

// ---------------- utilidades ----------------
function toast(msg, ms = 2500) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
function resultFor(g, user) {
  const me = g.white.username.toLowerCase() === user.toLowerCase() ? g.white : g.black;
  if (me.result === 'win') return 'W';
  if (DRAWS.includes(me.result)) return 'D';
  return 'L';
}
const myColorOf = (g, user) => (g.white.username.toLowerCase() === user.toLowerCase() ? 'w' : 'b');
const fmtClock = (s) => {
  if (s === null || s === undefined) return '';
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
function openingName(g) {
  const url = g.eco || '';
  const seg = url.split('/').pop() || '';
  if (!seg) return 'Desconhecida';
  const words = [];
  for (const w of seg.split('-')) {
    if (/^\d/.test(w) || /\.\.\./.test(w)) break;
    words.push(w);
  }
  return words.join(' ') || seg;
}
function openingFamily(name) {
  const w = name.split(' ');
  const idx = w.findIndex((x) => /^(Opening|Defense|Game|Gambit|Attack|System|Variation)$/.test(x));
  return idx >= 0 ? w.slice(0, idx + 1).join(' ') : w.slice(0, 3).join(' ');
}
const TC_ICON = { bullet: '⚡', blitz: '🔥', rapid: '⏱', daily: '☀️' };
const RESULT_TXT = {
  win: 'venceu', checkmated: 'levou mate', resigned: 'abandonou', timeout: 'perdeu no tempo', abandoned: 'abandonou',
  agreed: 'empate combinado', repetition: 'empate por repetição', stalemate: 'afogamento', insufficient: 'material insuficiente',
  '50move': 'regra dos 50 lances', timevsinsufficient: 'tempo x material insuficiente', lose: 'perdeu',
};

// ---------------- chess.com ----------------
async function fetchJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function loadUser(user) {
  state.user = user;
  localStorage.setItem('cr:user', user);
  $('#username').value = user;
  $('#gameList').innerHTML = '<p class="muted pad">Buscando partidas no chess.com…</p>';
  try {
    const { archives } = await fetchJSON(`https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/archives`);
    state.archives = archives.slice().reverse();
    state.games = [];
    state.loadedMonths = 0;
    await loadMoreMonths(2);
  } catch (e) {
    $('#gameList').innerHTML = `<p class="pad">Não consegui buscar as partidas de <b>${esc(user)}</b>. Confira o usuário. (${esc(e.message)})</p>`;
  }
}
async function loadMoreMonths(n = 1) {
  const next = state.archives.slice(state.loadedMonths, state.loadedMonths + n);
  for (const url of next) {
    const { games } = await fetchJSON(url);
    state.games.push(...games.filter((g) => g.rules === 'chess' && g.pgn));
    state.loadedMonths++;
  }
  state.games.sort((a, b) => b.end_time - a.end_time);
  renderGameList();
  if (activeTab() === 'progresso') renderProgress();
}

function renderGameList() {
  const filter = $('#filterClass').value;
  const list = state.games.filter((g) => !filter || g.time_class === filter);
  if (!list.length) {
    $('#gameList').innerHTML = '<p class="muted pad">Nenhuma partida encontrada.</p>';
    return;
  }
  let html = '';
  let lastMonth = '';
  for (const g of list) {
    const d = new Date(g.end_time * 1000);
    const month = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    if (month !== lastMonth) {
      html += `<div class="month">${month}</div>`;
      lastMonth = month;
    }
    const color = myColorOf(g, state.user);
    const opp = color === 'w' ? g.black : g.white;
    const res = resultFor(g, state.user);
    const cached = loadAnalysis(g.url);
    let accHtml = '';
    if (cached) {
      const game = parseGame(g.pgn);
      const moves = classify(game, cached.pos);
      const mine = moves.filter((m) => m.color === color);
      const acc = mine.reduce((s, m) => s + m.acc, 0) / (mine.length || 1);
      accHtml = `<span class="acc" title="Sua precisão">${acc.toFixed(0)}%</span>`;
    }
    const active = state.cur?.g.url === g.url ? ' active' : '';
    html += `<div class="game${active}" data-url="${esc(g.url)}">
      <span class="res ${res}">${res === 'W' ? 'V' : res === 'L' ? 'D' : '='}</span>
      <span class="opp">${color === 'w' ? '⚪' : '⚫'} vs ${esc(opp.username)} (${opp.rating})</span>
      ${accHtml}
      <span class="meta">${TC_ICON[g.time_class] || ''} ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} · ${esc(openingName(g))}</span>
    </div>`;
  }
  $('#gameList').innerHTML = html;
}

// ---------------- análise ----------------
async function analyzeGame(g, onProgress, token) {
  const game = parseGame(g.pgn);
  const eng = getEngine();
  await eng.newGame();
  const pos = [];
  for (let i = 0; i < game.fens.length; i++) {
    if (token.cancelled) return null;
    const fen = game.fens[i];
    const t = terminalEval(fen);
    if (t) pos.push({ ev: t, pv: [], ev2: null });
    else {
      const r = await eng.analyze(fen, { depth: state.depth, multipv: 2 });
      const l = r.lines[0];
      pos.push({ ev: l.ev, pv: l.pv.slice(0, 8), ev2: r.lines[1]?.ev ?? null });
    }
    onProgress?.(i + 1, game.fens.length, pos);
  }
  saveAnalysis(g, pos, state.depth);
  return pos;
}

async function openGame(g) {
  stopAutoplay();
  if (state.analysisToken) state.analysisToken.cancelled = true;
  state.tryMode = null;
  const game = parseGame(g.pgn);
  const myColor = myColorOf(g, state.user);
  state.cur = { g, game, pos: [], moves: [], myColor, ply: 0, summary: null, analyzing: false };
  board.flipped = myColor === 'b';
  document.querySelectorAll('.game').forEach((el) => el.classList.toggle('active', el.dataset.url === g.url));
  const cached = loadAnalysis(g.url);
  if (cached) {
    state.cur.pos = cached.pos;
    finishAnalysis();
    goto(firstKeyPly() ?? 0);
    return;
  }
  render();
  const token = { cancelled: false };
  state.analysisToken = token;
  state.cur.analyzing = true;
  const cur = state.cur;
  const pos = await analyzeGame(g, (done, total, pos) => {
    if (state.cur !== cur) return;
    cur.pos = pos;
    cur.progress = { done, total };
    cur.moves = classify(cur.game, cur.pos);
    renderCoach();
    renderGraph();
    renderEval();
  }, token);
  if (!pos || state.cur !== cur) return;
  cur.analyzing = false;
  cur.pos = pos;
  finishAnalysis();
  renderGameList();
  goto(firstKeyPly() ?? 0);
}

function finishAnalysis() {
  const c = state.cur;
  c.moves = classify(c.game, c.pos);
  c.summary = summarize(c.game, c.pos, c.moves, c.myColor);
}

function firstKeyPly() {
  const c = state.cur;
  const m = c.moves.find((m) => m.color === c.myColor && ['erro', 'capivarada', 'perdida'].includes(m.cls));
  return m ? m.i + 1 : null;
}

// ---------------- render da partida ----------------
// ---- reprodução automática (botão ▶, como no chess.com) ----
let autoTimer = null;
function stopAutoplay() {
  clearInterval(autoTimer);
  autoTimer = null;
  $('#btnPlay').classList.remove('playing');
}
function toggleAutoplay() {
  const c = state.cur;
  if (!c) return;
  if (autoTimer) return stopAutoplay();
  if (c.ply >= c.game.plies.length) goto(0);
  $('#btnPlay').classList.add('playing');
  autoTimer = setInterval(() => {
    const cur = state.cur;
    if (!cur || cur.ply >= cur.game.plies.length) return stopAutoplay();
    goto(cur.ply + 1, true);
    if (cur.ply >= cur.game.plies.length) stopAutoplay();
  }, 1200);
}

function goto(ply, fromAutoplay = false) {
  const c = state.cur;
  if (!c) return;
  if (!fromAutoplay) stopAutoplay();
  state.tryMode = null;
  c.ply = Math.max(0, Math.min(c.game.plies.length, ply));
  render();
}

function render() {
  renderBoard();
  renderPlayers();
  renderEval();
  renderCoach();
  renderSummary();
  renderMoves();
  renderGraph();
}

function renderBoard() {
  const c = state.cur;
  if (!c) return;
  if (state.tryMode) {
    const t = state.tryMode;
    board.render(new Chess(t.fen), { interactive: !t.solved && !t.busy, lastMove: t.lastMove, arrows: t.arrows || [] });
    return;
  }
  const fen = c.game.fens[c.ply];
  const last = c.game.plies[c.ply - 1];
  const opts = {};
  if (last) {
    opts.lastMove = { from: last.from, to: last.to };
    const m = c.moves[c.ply - 1];
    if (m) {
      const k = CLASSES[m.cls];
      opts.badge = { square: last.to, cls: m.cls, label: k.label, title: k.name };
      if (state.showBest && c.pos[c.ply]) opts.arrows = explain(c.game, c.pos, c.moves, c.ply - 1).arrows;
    }
  }
  board.render(new Chess(fen), opts);
}

function renderPlayers() {
  const c = state.cur;
  const g = c.g;
  const clockAt = (color) => {
    for (let i = c.ply - 1; i >= 0; i--) if (c.game.plies[i].color === color) return c.game.plies[i].clock;
    return c.game.plies.find((p) => p.color === color)?.clock ?? null;
  };
  const line = (side, color) =>
    `<span>${color === 'w' ? '⚪' : '⚫'} ${esc(side.username)} (${side.rating}) <span class="muted">— ${RESULT_TXT[side.result] || side.result}</span></span><span class="clock">${fmtClock(clockAt(color))}</span>`;
  const top = board.flipped ? 'w' : 'b';
  $('#playerTop').innerHTML = line(top === 'w' ? g.white : g.black, top);
  $('#playerBottom').innerHTML = line(top === 'w' ? g.black : g.white, top === 'w' ? 'b' : 'w');
}

function renderEval() {
  const c = state.cur;
  const bar = $('#evalbar');
  const p = c?.pos[c.ply];
  bar.classList.toggle('flipped', board.flipped);
  if (!p) {
    $('#evalfill').style.height = '50%';
    $('#evaltext').textContent = '';
    return;
  }
  const wp = winPct(p.ev, 'w');
  $('#evalfill').style.height = `${wp}%`;
  bar.classList.toggle('black-adv', wp < 50);
  $('#evaltext').textContent = evalText(p.ev).replace('+', '');
}

function coachHead(m, p) {
  const k = CLASSES[m.cls];
  return `<div class="head"><span class="ico" style="background:${k.color}">${k.label}</span>
    <div><b>${esc(p.san)}</b> é ${['imprecisao', 'erro', 'capivarada', 'perdida'].includes(m.cls) ? (m.cls === 'erro' || m.cls === 'perdida' ? 'um' : m.cls === 'capivarada' ? 'uma' : 'uma') : 'um lance'} <b style="color:${k.color}">${k.name.toLowerCase()}</b></div></div>`;
}

function renderCoach() {
  const c = state.cur;
  const el = $('#coach');
  if (!c) return;
  if (c.analyzing && c.progress) {
    const pct = Math.round((c.progress.done / c.progress.total) * 100);
    el.innerHTML = `<h3>Analisando a partida…</h3><div class="progressbar"><div style="width:${pct}%"></div></div>
      <p class="muted">${c.progress.done} de ${c.progress.total} posições · o Stockfish está rodando no seu computador.</p>`;
    return;
  }
  if (c.analyzing) {
    el.innerHTML = `<h3>Iniciando o motor…</h3>`;
    return;
  }
  if (state.tryMode) return renderTry();
  if (c.ply === 0) {
    el.innerHTML = `<h3>Posição inicial</h3><p class="muted">Use ◀ ▶ (ou as setas do teclado) para navegar. "Próximo erro" pula direto para os seus erros.</p>`;
    return;
  }
  const i = c.ply - 1;
  const p = c.game.plies[i];
  const m = c.moves[i];
  if (!m) {
    el.innerHTML = `<p class="muted">Sem análise para este lance.</p>`;
    return;
  }
  const ex = explain(c.game, c.pos, c.moves, i);
  const mine = p.color === c.myColor;
  const who = mine ? 'Seu lance' : 'Lance do adversário';
  const isMistake = ['imprecisao', 'erro', 'capivarada', 'perdida'].includes(m.cls);
  const evBefore = evalText(c.pos[i].ev), evAfter = evalText(c.pos[i + 1].ev);
  el.innerHTML = `${coachHead(m, p)}
    <div class="muted" style="font-size:12px;margin:-4px 0 6px 38px">${who} · avaliação ${evBefore} → ${evAfter}</div>
    <p>${esc(ex.text)}</p>
    ${ex.tag && TAGS[ex.tag] && mine ? `<div class="tip"><b>💡 ${TAGS[ex.tag].name}</b>${TAGS[ex.tag].tip}</div>` : ''}
    <div class="actions">
      ${isMistake ? `<button class="primary" id="btnTry">Tentar achar o melhor lance</button>` : ''}
      <button id="btnToggleBest">${state.showBest ? 'Esconder setas' : 'Mostrar setas'}</button>
    </div>`;
  $('#btnTry')?.addEventListener('click', () => startTry(i));
  $('#btnToggleBest').addEventListener('click', () => {
    state.showBest = !state.showBest;
    render();
  });
}

function renderSummary() {
  const c = state.cur;
  const el = $('#summary');
  if (!c?.summary) return el.classList.add('hidden');
  el.classList.remove('hidden');
  const s = c.summary;
  const me = c.myColor, opp = me === 'w' ? 'b' : 'w';
  const meName = me === 'w' ? c.g.white.username : c.g.black.username;
  const oppName = me === 'w' ? c.g.black.username : c.g.white.username;
  const fmt = (x) => (x === null ? '–' : x.toFixed(1));
  let rows = '';
  for (const [k, v] of Object.entries(CLASSES).sort((a, b) => a[1].order - b[1].order)) {
    const a = s.counts[me][k] || 0, b = s.counts[opp][k] || 0;
    if (!a && !b && k === 'unico') continue;
    rows += `<tr><td><span class="mini" style="background:${v.color}">${v.label}</span>${v.name}</td><td class="num">${a}</td><td class="num">${b}</td></tr>`;
  }
  const tags = Object.entries(s.tags).filter(([t]) => TAGS[t]).sort((a, b) => b[1] - a[1]);
  const tips = tags.slice(0, 3).map(([t, n]) => `<div class="tip"><b>${TAGS[t].name} (${n}×)</b>${TAGS[t].tip}</div>`).join('');
  const keys = s.key.slice(0, 6).map((k) => {
    const p = c.game.plies[k.i];
    const num = Math.floor(k.i / 2) + 1 + (p.color === 'w' ? '.' : '...');
    return `<button data-ply="${k.i + 1}"><span class="mini" style="background:${CLASSES[k.cls].color}">${CLASSES[k.cls].label}</span>${num} ${esc(p.san)}</button>`;
  }).join('');
  el.innerHTML = `<h3>Resumo da partida</h3>
    <div class="acc-row">
      <div class="acc-box me"><div class="n">${fmt(s.accuracy[me])}</div><div class="l">Precisão · ${esc(meName)}</div></div>
      <div class="acc-box"><div class="n">${fmt(s.accuracy[opp])}</div><div class="l">Precisão · ${esc(oppName)}</div></div>
    </div>
    <table class="counts"><tr><td></td><td class="num muted">Você</td><td class="num muted">Adv.</td></tr>${rows}</table>
    <div class="phases">
      <div><b>${fmt(s.phases.abertura)}</b>Abertura</div>
      <div><b>${fmt(s.phases.meio)}</b>Meio-jogo</div>
      <div><b>${fmt(s.phases.final)}</b>Final</div>
    </div>
    ${keys ? `<h3 style="margin-top:14px">Seus momentos-chave</h3><div class="keylist">${keys}</div>` : '<p class="muted">Nenhum erro grave seu nesta partida. 👏</p>'}
    ${tips ? `<div class="tips"><h3>O que treinar a partir desta partida</h3>${tips}</div>` : ''}`;
  el.querySelectorAll('[data-ply]').forEach((b) => b.addEventListener('click', () => goto(+b.dataset.ply)));
}

function renderMoves() {
  const c = state.cur;
  const el = $('#moveList');
  if (!c) return;
  el.classList.remove('hidden');
  let html = '<div class="grid">';
  c.game.plies.forEach((p, i) => {
    if (i % 2 === 0) html += `<span class="num">${i / 2 + 1}.</span>`;
    const m = c.moves[i];
    const showMark = m && !['melhor', 'excelente', 'bom'].includes(m.cls);
    const mark = showMark ? `<span class="m" style="background:${CLASSES[m.cls].color}">${CLASSES[m.cls].label}</span>` : '';
    html += `<span class="mv${c.ply === i + 1 ? ' cur' : ''}" data-ply="${i + 1}">${esc(p.san)}${mark}</span>`;
  });
  if (c.game.plies.length % 2 === 1) html += '<span></span>';
  html += '</div>';
  el.innerHTML = html;
  el.querySelectorAll('[data-ply]').forEach((b) => b.addEventListener('click', () => goto(+b.dataset.ply)));
  const curEl = el.querySelector('.cur');
  if (curEl) {
    const top = curEl.offsetTop;
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - el.clientHeight / 2;
  }
}

function renderGraph() {
  const c = state.cur;
  const svg = $('#graph');
  if (!c || !c.pos.length) return (svg.innerHTML = '');
  const n = c.game.fens.length - 1 || 1;
  const W = 1000, H = 100;
  const pts = c.pos.map((p, i) => [(i / n) * W, H - (winPct(p.ev, 'w') / 100) * H]);
  const area = `M0,${H} ` + pts.map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join(' ') + ` L${pts.at(-1)[0].toFixed(1)},${H} Z`;
  let dots = '';
  c.moves.forEach((m) => {
    if (!['erro', 'capivarada', 'perdida'].includes(m.cls)) return;
    const [x, y] = pts[m.i + 1] || [];
    if (x === undefined) return;
    dots += `<circle cx="${x}" cy="${y}" r="${m.color === c.myColor ? 9 : 6}" fill="${CLASSES[m.cls].color}" stroke="#fff" stroke-width="${m.color === c.myColor ? 2 : 0}" vector-effect="non-scaling-stroke"/>`;
  });
  const cx = (c.ply / n) * W;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  // em tabuleiro girado, mostramos a vantagem da cor de baixo para cima
  const flip = board.flipped ? `transform="scale(1,-1) translate(0,-${H})"` : '';
  svg.innerHTML = `<g ${flip}><path d="${area}" fill="#f2f2f2"/><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#888" stroke-width="1" vector-effect="non-scaling-stroke" stroke-dasharray="4 4"/>
    <line x1="${cx}" x2="${cx}" y1="0" y2="${H}" stroke="#4f8fd6" stroke-width="2" vector-effect="non-scaling-stroke"/>${dots}</g>`;
}
$('#graph').addEventListener('click', (e) => {
  const c = state.cur;
  if (!c) return;
  const r = e.currentTarget.getBoundingClientRect();
  goto(Math.round(((e.clientX - r.left) / r.width) * (c.game.fens.length - 1)));
});

// ---------------- modo "tente achar o lance" ----------------
function startTry(i) {
  stopAutoplay();
  const c = state.cur;
  state.tryMode = { i, fen: c.game.fens[i], attempts: 0, solved: false, msg: null, arrows: [], source: 'game' };
  render();
}

async function judgeTry(t, ctx, mv, rerender) {
  // ctx = { bestEv, bestUci, color }
  const chess = new Chess(t.fen);
  let move;
  try {
    move = chess.move(mv);
  } catch {
    return;
  }
  t.attempts++;
  t.busy = true;
  t.lastMove = { from: move.from, to: move.to };
  const fenBefore = t.fen;
  t.fen = chess.fen();
  t.arrows = [];
  rerender();
  let loss;
  const uci = move.from + move.to + (move.promotion || '');
  if (uci === ctx.bestUci) loss = 0;
  else {
    const term = terminalEval(t.fen);
    let ev = term;
    if (!ev) ev = (await getEngine2().analyze(t.fen, { depth: Math.min(state.depth, 14), multipv: 1 })).lines[0].ev;
    loss = Math.max(0, winPct(ctx.bestEv, ctx.color) - winPct(ev, ctx.color));
  }
  t.busy = false;
  if (loss < 4) {
    t.solved = true;
    t.msg = { ok: true, text: uci === ctx.bestUci ? `Isso! ${move.san} é o melhor lance. 🎉` : `Boa! ${move.san} também funciona (quase tão bom quanto o melhor). 🎉` };
  } else {
    t.msg = { ok: false, text: `${move.san} não é o melhor. Tente de novo!` };
    t.fen = fenBefore;
    t.lastMove = null;
  }
  rerender();
  return t.solved;
}

function hintFor(fen, bestUci) {
  const c = new Chess(fen);
  const mv = uciToMove(bestUci);
  const p = c.get(mv.from);
  return `Mexa ${p.type === 'r' || p.type === 'q' ? 'a' : 'o'} ${pieceName(p.type)} que está em ${mv.from}.`;
}

function renderTry() {
  const c = state.cur;
  const t = state.tryMode;
  const p = c.game.plies[t.i];
  const best = c.pos[t.i].pv[0];
  const colorName = p.color === 'w' ? 'brancas' : 'pretas';
  let html = `<h3>🎯 Ache o melhor lance (${colorName} jogam)</h3>
    <p class="muted">Na partida foi jogado <b>${esc(p.san)}</b>. Clique na peça e depois na casa de destino.</p>`;
  if (t.msg) html += `<div class="try-msg ${t.msg.ok ? 'ok' : 'bad'}">${esc(t.msg.text)}</div>`;
  if (t.busy) html += `<p class="muted">Conferindo…</p>`;
  if (t.hint) html += `<div class="tip"><b>Dica</b>${esc(t.hint)}</div>`;
  if (t.revealed || t.solved) {
    const line = pvToSan(c.game.fens[t.i], c.pos[t.i].pv, 5).join(' ');
    html += `<p>Linha do computador: <b>${esc(line)}</b></p>`;
  }
  html += `<div class="actions">
    ${!t.solved ? `<button id="tryHint">Dica 💡</button><button id="tryShow">Mostrar resposta</button>` : ''}
    <button id="tryBack">Voltar à partida</button>
    <button id="tryNext">Próximo erro ▶</button></div>`;
  $('#coach').innerHTML = html;
  $('#tryHint')?.addEventListener('click', () => {
    t.hint = hintFor(c.game.fens[t.i], best);
    render();
  });
  $('#tryShow')?.addEventListener('click', () => {
    t.revealed = true;
    t.solved = true;
    t.fen = c.game.fens[t.i];
    const m = uciToMove(best);
    t.arrows = [{ from: m.from, to: m.to, color: 'green' }];
    t.msg = { ok: true, text: `A resposta era ${pvToSan(c.game.fens[t.i], [best], 1)[0]}.` };
    render();
  });
  $('#tryBack').addEventListener('click', () => goto(t.i + 1));
  $('#tryNext').addEventListener('click', nextError);
}

board.onMove = async (mv) => {
  const t = state.tryMode;
  const c = state.cur;
  if (!t || !c) return;
  const color = c.game.plies[t.i].color;
  await judgeTry(t, { bestEv: c.pos[t.i].ev, bestUci: c.pos[t.i].pv[0], color }, mv, () => { if (state.tryMode === t) render(); });
};

function nextError() {
  const c = state.cur;
  if (!c) return;
  const from = state.tryMode ? state.tryMode.i + 1 : c.ply;
  const m = c.moves.find((m) => m.i >= from && m.color === c.myColor && ['erro', 'capivarada', 'perdida', 'imprecisao'].includes(m.cls));
  if (!m) return toast('Sem mais erros seus nesta partida.');
  goto(m.i + 1);
}

// ---------------- progresso ----------------
let batchRunning = null;
function renderProgress() {
  const el = $('#progress');
  const user = state.user.toLowerCase();
  const analyses = allAnalyses().filter((d) => d.meta.white.username.toLowerCase() === user || d.meta.black.username.toLowerCase() === user);
  analyses.sort((a, b) => a.meta.end_time - b.meta.end_time);

  const per = analyses.map((d) => {
    const game = parseGame(d.meta.pgn);
    const color = myColorOf(d.meta, user);
    const moves = classify(game, d.pos);
    const s = summarize(game, d.pos, moves, color);
    return { d, s, color, mine: moves.filter((m) => m.color === color) };
  });
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const accs = per.map((x) => x.s.accuracy[x.color]).filter((x) => x !== null);
  const blunders = per.map((x) => x.s.counts[x.color].capivarada || 0);
  const errors = per.map((x) => (x.s.counts[x.color].erro || 0) + (x.s.counts[x.color].perdida || 0));
  const tagTotals = {};
  let pressure = 0, totalErr = 0;
  const phase = { abertura: [], meio: [], final: [] };
  for (const x of per) {
    for (const [t, n] of Object.entries(x.s.tags)) if (t !== 'pressa') tagTotals[t] = (tagTotals[t] || 0) + n;
    pressure += x.s.pressureErrors;
    totalErr += x.s.key.length;
    for (const k of Object.keys(phase)) if (x.s.phases[k] !== null) phase[k].push(x.s.phases[k]);
  }
  if (totalErr && pressure / totalErr >= 0.25) tagTotals.pressa = pressure;
  const tagList = Object.entries(tagTotals).sort((a, b) => b[1] - a[1]);
  const maxTag = tagList[0]?.[1] || 1;

  // aberturas (todas as partidas carregadas, sem precisar de análise)
  const ops = {};
  for (const g of state.games) {
    const color = myColorOf(g, state.user);
    const fam = openingFamily(openingName(g));
    const key = `${color}|${fam}`;
    const o = (ops[key] ||= { color, fam, W: 0, D: 0, L: 0 });
    o[resultFor(g, state.user)]++;
  }
  const opList = Object.values(ops).map((o) => ({ ...o, n: o.W + o.D + o.L })).sort((a, b) => b.n - a.n);
  const opRows = (color) => opList.filter((o) => o.color === color).slice(0, 7).map((o) => `<tr><td>${esc(o.fam)}</td><td>${o.n}</td>
      <td><div class="wdl"><span style="width:${(o.W / o.n) * 100}%"></span><span style="width:${(o.D / o.n) * 100}%"></span><span style="width:${(o.L / o.n) * 100}%"></span></div></td>
      <td>${Math.round(((o.W + o.D / 2) / o.n) * 100)}%</td></tr>`).join('');

  const tcRes = {};
  for (const g of state.games) {
    const r = (tcRes[g.time_class] ||= { W: 0, D: 0, L: 0 });
    r[resultFor(g, state.user)]++;
  }

  const unanalyzed = state.games.filter((g) => !loadAnalysis(g.url));
  const fmt = (x, d = 1) => (x === null ? '–' : x.toFixed(d));

  // tendência
  let trend = '<p class="muted">Analise algumas partidas para ver a evolução.</p>';
  if (accs.length >= 2) {
    const W = 1000, H = 160;
    const lo = 40, sy = (v) => H - ((Math.max(lo, v) - lo) / (100 - lo)) * H;
    const pts = accs.map((a, i) => [(i / (accs.length - 1)) * W, sy(a)]);
    const roll = accs.map((_, i) => avg(accs.slice(Math.max(0, i - 4), i + 1)));
    const rpts = roll.map((a, i) => [(i / (accs.length - 1)) * W, sy(a)]);
    trend = `<svg class="trend" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      ${[60, 80].map((v) => `<line x1="0" x2="${W}" y1="${sy(v)}" y2="${sy(v)}" stroke="#3d3b37" vector-effect="non-scaling-stroke"/>`).join('')}
      <polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#6e6a63" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
      <polyline points="${rpts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#81b64c" stroke-width="3" vector-effect="non-scaling-stroke"/>
    </svg><p class="muted" style="font-size:12px">Cinza: precisão de cada partida (da mais antiga para a mais nova). Verde: média das últimas 5. Linhas de referência em 60% e 80%.</p>`;
  }

  const focus = tagList.slice(0, 3).map(([t, n]) => `<li><b>${TAGS[t].name}</b> — ${n}× nas partidas analisadas.<br><span class="muted">${TAGS[t].tip}</span></li>`).join('');
  const worstPhase = Object.entries(phase).map(([k, v]) => [k, avg(v)]).filter(([, v]) => v !== null).sort((a, b) => a[1] - b[1])[0];

  el.innerHTML = `
    <div class="card batch">
      <div><b>${analyses.length}</b> partidas analisadas · <b>${state.games.length}</b> carregadas (${state.loadedMonths} meses) · ${unanalyzed.length} sem análise</div>
      <select id="batchN"><option value="5">5 partidas</option><option value="10" selected>10 partidas</option><option value="20">20 partidas</option></select>
      <button class="primary" id="batchGo">${batchRunning ? 'Parar' : 'Analisar as mais recentes'}</button>
      <div class="progressbar"><div id="batchBar"></div></div><span id="batchTxt" class="muted"></span>
    </div>
    <div class="card kpi span3"><div class="n">${fmt(avg(accs))}%</div><div class="l">Precisão média</div></div>
    <div class="card kpi span3"><div class="n">${fmt(avg(blunders))}</div><div class="l">Capivaradas por partida</div></div>
    <div class="card kpi span3"><div class="n">${fmt(avg(errors))}</div><div class="l">Erros por partida</div></div>
    <div class="card kpi span3"><div class="n">${totalErr ? Math.round((pressure / totalErr) * 100) : 0}%</div><div class="l">Erros com pouco tempo no relógio</div></div>
    <div class="card focus span6"><h3>🎯 Foco de treino</h3>${focus ? `<ol>${focus}</ol>` : '<p class="muted">Analise algumas partidas para gerar as recomendações.</p>'}
      ${worstPhase ? `<p class="muted">Fase com menor precisão: <b>${worstPhase[0] === 'meio' ? 'meio-jogo' : worstPhase[0]}</b> (${worstPhase[1].toFixed(1)}%).</p>` : ''}</div>
    <div class="card span6"><h3>Tipos de erro (seus erros graves)</h3>
      ${tagList.map(([t, n]) => `<div class="bar"><span>${TAGS[t].name}</span><div class="track"><div class="fill" style="width:${(n / maxTag) * 100}%"></div></div><b>${n}</b></div>`).join('') || '<p class="muted">—</p>'}
      <div class="phases"><div><b>${fmt(avg(phase.abertura))}</b>Abertura</div><div><b>${fmt(avg(phase.meio))}</b>Meio-jogo</div><div><b>${fmt(avg(phase.final))}</b>Final</div></div>
    </div>
    <div class="card"><h3>Evolução da precisão</h3>${trend}</div>
    <div class="card span6"><h3>Aberturas com as brancas</h3><table class="op"><tr><th>Abertura</th><th>Jogos</th><th>V / E / D</th><th>Pontos</th></tr>${opRows('w')}</table></div>
    <div class="card span6"><h3>Aberturas com as pretas</h3><table class="op"><tr><th>Defesa</th><th>Jogos</th><th>V / E / D</th><th>Pontos</th></tr>${opRows('b')}</table></div>
    <div class="card"><h3>Resultados por ritmo (partidas carregadas)</h3><table class="op"><tr><th>Ritmo</th><th>Jogos</th><th>V / E / D</th><th>Pontos</th></tr>
      ${Object.entries(tcRes).map(([tc, r]) => { const n = r.W + r.D + r.L; return `<tr><td>${TC_ICON[tc] || ''} ${tc}</td><td>${n}</td><td><div class="wdl"><span style="width:${(r.W / n) * 100}%"></span><span style="width:${(r.D / n) * 100}%"></span><span style="width:${(r.L / n) * 100}%"></span></div></td><td>${Math.round(((r.W + r.D / 2) / n) * 100)}%</td></tr>`; }).join('')}
    </table></div>`;

  $('#batchGo').addEventListener('click', () => {
    if (batchRunning) {
      batchRunning.cancelled = true;
      return;
    }
    runBatch(+$('#batchN').value);
  });
}

async function runBatch(n) {
  const list = state.games.filter((g) => !loadAnalysis(g.url)).slice(0, n);
  if (!list.length) return toast('Todas as partidas carregadas já foram analisadas.');
  const token = { cancelled: false };
  batchRunning = token;
  renderProgress();
  for (let k = 0; k < list.length; k++) {
    if (token.cancelled) break;
    await analyzeGame(list[k], (done, total) => {
      const bar = $('#batchBar');
      if (bar) bar.style.width = `${((k + done / total) / list.length) * 100}%`;
      const txt = $('#batchTxt');
      if (txt) txt.textContent = `partida ${k + 1} de ${list.length}`;
    }, token);
  }
  batchRunning = null;
  renderGameList();
  if (activeTab() === 'progresso') renderProgress();
  toast(token.cancelled ? 'Análise interrompida.' : 'Análise concluída!');
}

// ---------------- treino com os próprios erros ----------------
const train = { list: [], idx: 0, cur: null };
function buildPuzzles() {
  const user = state.user.toLowerCase();
  const solved = JSON.parse(localStorage.getItem('cr:solved') || '{}');
  const list = [];
  for (const d of allAnalyses()) {
    if (d.meta.white.username.toLowerCase() !== user && d.meta.black.username.toLowerCase() !== user) continue;
    const game = parseGame(d.meta.pgn);
    const color = myColorOf(d.meta, user);
    const moves = classify(game, d.pos);
    for (const m of moves) {
      if (m.color !== color || !['erro', 'capivarada', 'perdida'].includes(m.cls)) continue;
      if (!d.pos[m.i].pv?.length) continue;
      const id = `${d.meta.url}#${m.i}`;
      list.push({ id, d, game, moves, m, solved: !!solved[id] });
    }
  }
  // não resolvidos primeiro, depois aleatório
  list.sort((a, b) => a.solved - b.solved || Math.random() - 0.5);
  train.list = list;
  train.idx = 0;
}

function showPuzzle() {
  const info = $('#trainInfo');
  if (!train.list.length) {
    $('#trainHead').textContent = 'Nenhum exercício ainda';
    info.innerHTML = `<p>Os exercícios são montados a partir dos <b>seus erros</b> nas partidas analisadas.</p><p class="muted">Analise algumas partidas (aba "Partidas" ou "Meu progresso") e volte aqui.</p>`;
    trainBoard.render(new Chess(), {});
    return;
  }
  const z = train.list[train.idx % train.list.length];
  const fen = z.game.fens[z.m.i];
  train.cur = { z, t: { fen, attempts: 0, solved: false } };
  trainBoard.flipped = z.m.color === 'b';
  renderPuzzle();
}

function renderPuzzle() {
  const { z, t } = train.cur;
  const p = z.game.plies[z.m.i];
  const prev = z.game.plies[z.m.i - 1];
  const opp = z.m.color === 'w' ? z.d.meta.black : z.d.meta.white;
  const date = new Date(z.d.meta.end_time * 1000).toLocaleDateString('pt-BR');
  $('#trainHead').textContent = `${z.m.color === 'w' ? 'Brancas' : 'Pretas'} jogam — ache o melhor lance`;
  trainBoard.render(new Chess(t.fen), {
    interactive: !t.solved && !t.busy,
    lastMove: t.lastMove || (prev ? { from: prev.from, to: prev.to } : null),
    arrows: t.arrows || [],
  });
  const k = CLASSES[z.m.cls];
  let html = `<h3>Exercício ${(train.idx % train.list.length) + 1} de ${train.list.length}</h3>
    <p class="muted">Da sua partida contra <b>${esc(opp.username)}</b> (${date}). Lance ${Math.floor(z.m.i / 2) + 1}.</p>
    <p class="muted">Na partida você jogou <b>${esc(p.san)}</b> <span class="mini" style="background:${k.color}">${k.label}</span>${k.name.toLowerCase()}.</p>`;
  if (t.msg) html += `<div class="try-msg ${t.msg.ok ? 'ok' : 'bad'}">${esc(t.msg.text)}</div>`;
  if (t.busy) html += `<p class="muted">Conferindo…</p>`;
  if (t.hint) html += `<div class="tip"><b>Dica</b>${esc(t.hint)}</div>`;
  if (t.solved) {
    const ex = explain(z.game, z.d.pos, z.moves, z.m.i);
    const line = pvToSan(z.game.fens[z.m.i], z.d.pos[z.m.i].pv, 5).join(' ');
    html += `<p>Linha do computador: <b>${esc(line)}</b></p><p>${esc(ex.text)}</p>`;
    if (ex.tag && TAGS[ex.tag]) html += `<div class="tip"><b>💡 ${TAGS[ex.tag].name}</b>${TAGS[ex.tag].tip}</div>`;
  }
  $('#trainInfo').innerHTML = html;
}

trainBoard.onMove = async (mv) => {
  const cur = train.cur;
  if (!cur) return;
  const { z, t } = cur;
  const ok = await judgeTry(t, { bestEv: z.d.pos[z.m.i].ev, bestUci: z.d.pos[z.m.i].pv[0], color: z.m.color }, mv, () => { if (train.cur === cur) renderPuzzle(); });
  if (ok && t.attempts === 1) {
    const solved = JSON.parse(localStorage.getItem('cr:solved') || '{}');
    solved[z.id] = Date.now();
    localStorage.setItem('cr:solved', JSON.stringify(solved));
  }
};
$('#trainHint').addEventListener('click', () => {
  if (!train.cur) return;
  const { z, t } = train.cur;
  t.hint = hintFor(z.game.fens[z.m.i], z.d.pos[z.m.i].pv[0]);
  renderPuzzle();
});
$('#trainShow').addEventListener('click', () => {
  if (!train.cur) return;
  const { z, t } = train.cur;
  const best = z.d.pos[z.m.i].pv[0];
  t.fen = z.game.fens[z.m.i];
  t.solved = true;
  const m = uciToMove(best);
  t.arrows = [{ from: m.from, to: m.to, color: 'green' }];
  t.lastMove = null;
  t.msg = { ok: true, text: `A resposta era ${pvToSan(t.fen, [best], 1)[0]}.` };
  renderPuzzle();
});
$('#trainNext').addEventListener('click', () => {
  train.idx++;
  showPuzzle();
});

// ---------------- eventos gerais ----------------
const activeTab = () => document.querySelector('.tabs .active').dataset.tab;
document.querySelectorAll('.tabs button').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${b.dataset.tab}`));
    if (b.dataset.tab === 'progresso') renderProgress();
    if (b.dataset.tab === 'treino') {
      buildPuzzles();
      showPuzzle();
    }
  }),
);

$('#userForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const u = $('#username').value.trim();
  if (u) loadUser(u);
});
$('#depth').value = String(state.depth);
$('#depth').addEventListener('change', () => {
  state.depth = +$('#depth').value;
  localStorage.setItem('cr:depth', state.depth);
  toast('Vale para as próximas análises.');
});
$('#filterClass').addEventListener('change', renderGameList);
$('#moreGames').addEventListener('click', () => loadMoreMonths(1));
$('#gameList').addEventListener('click', (e) => {
  const el = e.target.closest('.game');
  if (!el) return;
  const g = state.games.find((x) => x.url === el.dataset.url);
  if (g) openGame(g);
});
$('#btnStart').addEventListener('click', () => goto(0));
$('#btnPrev').addEventListener('click', () => goto((state.cur?.ply ?? 0) - 1));
$('#btnNext').addEventListener('click', () => goto((state.cur?.ply ?? 0) + 1));
$('#btnEnd').addEventListener('click', () => goto(Infinity));
$('#btnPlay').addEventListener('click', toggleAutoplay);
// tira o foco dos botões depois do clique, para Espaço/setas não acionarem o botão de novo
document.querySelectorAll('.controls button').forEach((b) => b.addEventListener('click', () => b.blur()));
$('#btnNextErr').addEventListener('click', nextError);
$('#btnFlip').addEventListener('click', () => {
  board.flipped = !board.flipped;
  if (state.cur) render();
});
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select') || activeTab() !== 'partidas' || !state.cur) return;
  const c = state.cur;
  if (e.key === 'ArrowLeft') goto(c.ply - 1);
  else if (e.key === 'ArrowRight') goto(c.ply + 1);
  else if (e.key === 'ArrowUp') goto(0);
  else if (e.key === 'ArrowDown') goto(Infinity);
  else if (e.key === ' ') toggleAutoplay();
  else if (e.key.toLowerCase() === 'e') nextError();
  else if (e.key.toLowerCase() === 'f') $('#btnFlip').click();
  else return;
  e.preventDefault();
});

board.render(new Chess(), {});
loadUser(state.user);
