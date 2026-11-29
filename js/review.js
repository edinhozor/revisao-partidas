// Classificação de lances, precisão e explicações em português.
import { Chess } from '../vendor/chess.js';

export const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const NAMES = { p: 'peão', n: 'cavalo', b: 'bispo', r: 'torre', q: 'dama', k: 'rei' };
const FEM = { r: true, q: true };
export const pieceName = (t) => NAMES[t];
const art = (t) => (FEM[t] ? 'a' : 'o'); // artigo
const Art = (t) => art(t).toUpperCase();
const pn = (t) => `${art(t)} ${NAMES[t]}`; // "o cavalo"
const dele = (t) => (FEM[t] ? 'a' : 'o');

export const CLASSES = {
  unico: { label: '!!', name: 'Ótimo', color: '#4aa3df', order: 0 },
  melhor: { label: '★', name: 'Melhor', color: '#81b64c', order: 1 },
  excelente: { label: '👍', name: 'Excelente', color: '#96bc4b', order: 2 },
  bom: { label: '✓', name: 'Bom', color: '#97af8b', order: 3 },
  imprecisao: { label: '?!', name: 'Imprecisão', color: '#f7c045', order: 4 },
  perdida: { label: '✕', name: 'Chance perdida', color: '#ee7b4d', order: 5 },
  erro: { label: '?', name: 'Erro', color: '#ffa459', order: 6 },
  capivarada: { label: '??', name: 'Capivarada', color: '#fa412d', order: 7 },
};

export const TAGS = {
  peca_pendurada: {
    name: 'Peça deixada sem defesa',
    tip: 'Antes de soltar a peça, faça o "check de segurança": a casa para onde vou está atacada? A peça que saiu deixava alguma outra protegida? Se a resposta for sim, procure outro lance.',
  },
  garfo_permitido: {
    name: 'Garfo / ataque duplo permitido',
    tip: 'Repare em cavalos adversários a dois saltos das suas peças grandes (dama, torres, rei). Peças na mesma "linha" de ataque viram alvo de garfo.',
  },
  mate_permitido: {
    name: 'Mate permitido',
    tip: 'Depois de cada lance do adversário, pergunte: "ele tem algum xeque?" Olhe todos os xeques possíveis contra o seu rei antes de jogar.',
  },
  mate_perdido: {
    name: 'Mate não visto',
    tip: 'Quando o rei adversário estiver com poucas casas, procure xeques primeiro. Pense: Xeques, Capturas, Ameaças (nessa ordem).',
  },
  material_nao_ganho: {
    name: 'Material de graça não capturado',
    tip: 'A cada lance do adversário, olhe o que ele deixou para trás: tem alguma peça dele sem defesa? Capturas grátis valem muito nesse nível.',
  },
  garfo_perdido: {
    name: 'Garfo/tática não aproveitada',
    tip: 'Procure casas onde uma peça sua ataca duas peças dele ao mesmo tempo, principalmente com o cavalo e a dama.',
  },
  posicional: {
    name: 'Ameaça do adversário não vista / posição',
    tip: 'Antes de jogar, pergunte "o que o adversário quer fazer com o último lance dele?". Depois, desenvolva as peças, roque cedo e controle o centro.',
  },
  pressa: {
    name: 'Erro com pouco tempo no relógio',
    tip: 'Muitos erros aconteceram com o relógio baixo. Gaste tempo nos momentos críticos do meio-jogo e jogue a abertura mais rápido; experimente partidas mais lentas (rapid 10|5 ou 15|10).',
  },
};

// ---------- utilidades de avaliação ----------

export function winPct(ev, color = 'w') {
  let w;
  if (!ev) return 50;
  if (ev.mate !== null && ev.mate !== undefined) {
    if (ev.mate === 0) w = ev.mated === 'w' ? 0 : 100;
    else w = ev.mate > 0 ? 100 : 0;
  } else {
    const cp = Math.max(-1500, Math.min(1500, ev.cp));
    w = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
  }
  return color === 'w' ? w : 100 - w;
}

export function evalText(ev) {
  if (!ev) return '';
  if (ev.mate !== null && ev.mate !== undefined) {
    if (ev.mate === 0) return ev.mated === 'w' ? '0-1' : '1-0';
    return (ev.mate > 0 ? '' : '-') + 'M' + Math.abs(ev.mate);
  }
  const v = ev.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

// visão "humana" da avaliação para o jogador da cor `color`
function evalHuman(ev, color) {
  const wp = winPct(ev, color);
  if (ev.mate !== null && ev.mate !== undefined && ev.mate !== 0) {
    const mine = (ev.mate > 0) === (color === 'w');
    return mine ? `você tinha mate em ${Math.abs(ev.mate)}` : `o adversário tinha mate em ${Math.abs(ev.mate)}`;
  }
  if (wp >= 85) return 'você estava ganhando';
  if (wp >= 65) return 'você estava melhor';
  if (wp > 35) return 'a posição estava equilibrada';
  if (wp > 15) return 'você estava pior';
  return 'você estava perdendo';
}

const moveAcc = (loss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

export function uciToMove(uci) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined };
}

export function material(chess, color) {
  let m = 0;
  for (const row of chess.board()) for (const p of row) if (p) m += (p.color === color ? 1 : -1) * VALUES[p.type];
  return m;
}

export function pvToSan(fen, pv, max = 6) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, max)) {
    try {
      out.push(c.move(uciToMove(u)).san);
    } catch {
      break;
    }
  }
  return out;
}

// Joga uma linha e mede o saldo material para `color` (estendendo enquanto há capturas)
function lineMaterial(fen, pv, color, base = 8) {
  const c = new Chess(fen);
  const start = material(c, color);
  const moves = [];
  for (let i = 0; i < pv.length && i < 12; i++) {
    if (i >= base) {
      const last = moves[moves.length - 1];
      if (!last || !last.captured) break;
    }
    try {
      moves.push(c.move(uciToMove(pv[i])));
    } catch {
      break;
    }
  }
  return { delta: material(c, color) - start, moves };
}

// Peças atacadas por uma peça em `sq` (alvos valiosos)
function forkTargets(chess, sq) {
  const p = chess.get(sq);
  if (!p) return [];
  const enemy = p.color === 'w' ? 'b' : 'w';
  const targets = [];
  for (const row of chess.board()) {
    for (const t of row) {
      if (!t || t.color !== enemy) continue;
      if (!chess.attackers(t.square, p.color).includes(sq)) continue;
      const defended = chess.attackers(t.square, enemy).length > 0;
      if (t.type === 'k' || VALUES[t.type] > VALUES[p.type] || (!defended && t.type !== 'p')) targets.push(t);
    }
  }
  return targets.length >= 2 ? targets : [];
}

function listTargets(ts) {
  const names = ts.map((t) => (t.type === 'k' ? 'o rei' : `${pn(t.type)} em ${t.square}`));
  return names.length > 1 ? names.slice(0, -1).join(', ') + ' e ' + names.at(-1) : names[0];
}

// ---------- análise de uma partida ----------

export function parseGame(pgn) {
  const c = new Chess();
  c.loadPgn(pgn);
  const hist = c.history({ verbose: true });
  const clocks = [...pgn.matchAll(/\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => +m[1] * 3600 + +m[2] * 60 + +m[3]);
  const plies = hist.map((m, i) => ({
    san: m.san,
    uci: m.from + m.to + (m.promotion || ''),
    from: m.from,
    to: m.to,
    color: m.color,
    piece: m.piece,
    captured: m.captured,
    before: m.before,
    after: m.after,
    clock: clocks[i] ?? null,
  }));
  const fens = [hist.length ? hist[0].before : c.fen(), ...plies.map((p) => p.after)];
  return { plies, fens, headers: c.getHeaders() };
}

export function terminalEval(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { cp: null, mate: 0, mated: c.turn() };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { cp: 0, mate: null };
  return null;
}

/**
 * pos[i] = { ev, pv, ev2 } da posição fens[i] (antes do lance i)
 * Retorna lista de lances classificados.
 */
export function classify(game, pos) {
  const { plies } = game;
  const out = [];
  for (let i = 0; i < plies.length; i++) {
    const p = plies[i];
    const a = pos[i], b = pos[i + 1];
    if (!a || !b) break;
    const color = p.color;
    const wpBefore = winPct(a.ev, color);
    const wpAfter = winPct(b.ev, color);
    const loss = Math.max(0, wpBefore - wpAfter);
    const isBest = a.pv?.[0] === p.uci;
    let cls;
    if (isBest || loss < 1) cls = 'melhor';
    else if (loss < 2.5) cls = 'excelente';
    else if (loss < 6) cls = 'bom';
    else if (loss < 12) cls = 'imprecisao';
    else if (loss < 22) cls = 'erro';
    else cls = 'capivarada';

    // "Ótimo": único lance bom (a segunda opção era bem pior) e não era uma recaptura óbvia
    if (isBest && a.ev2 && wpBefore - winPct(a.ev2, color) >= 18 && wpBefore > 30) {
      const prev = plies[i - 1];
      const obviousRecapture = prev && prev.captured && p.captured && prev.to === p.to;
      const onlyMoveInCheck = new Chess(p.before).moves().length <= 2;
      if (!obviousRecapture && !onlyMoveInCheck) cls = 'unico';
    }
    // "Chance perdida": o adversário errou feio no lance anterior e você não aproveitou
    const prevOut = out[i - 1];
    if ((cls === 'erro' || cls === 'capivarada' || cls === 'imprecisao') && prevOut && (prevOut.cls === 'capivarada' || prevOut.cls === 'erro') && loss >= 10 && wpAfter > 25) {
      cls = 'perdida';
    }
    // Jogo já decidido: não pune tanto
    if (wpBefore > 97 && wpAfter > 90 && ['erro', 'capivarada', 'imprecisao'].includes(cls)) cls = 'bom';
    if (wpBefore < 3 && ['erro', 'capivarada', 'imprecisao'].includes(cls)) cls = 'bom';

    out.push({ i, color, loss, wpBefore, wpAfter, cls, acc: moveAcc(loss), isBest });
  }
  return out;
}

export function phaseOf(fen, ply) {
  if (ply < 20) return 'abertura';
  const c = new Chess(fen);
  let nonPawn = 0;
  for (const row of c.board()) for (const p of row) if (p && p.type !== 'p' && p.type !== 'k') nonPawn += VALUES[p.type];
  return nonPawn <= 20 ? 'final' : 'meio';
}

/**
 * Explica o lance i. Retorna { text, tag, arrows }
 */
export function explain(game, pos, moves, i) {
  const p = game.plies[i];
  const m = moves[i];
  const a = pos[i], b = pos[i + 1];
  const color = p.color;
  const enemy = color === 'w' ? 'b' : 'w';
  const best = a.pv?.[0];
  const bestSan = best ? pvToSan(p.before, [best], 1)[0] : null;
  const arrows = [];
  if (best && best !== p.uci && !['melhor', 'unico'].includes(m.cls)) {
    const bm = uciToMove(best);
    arrows.push({ from: bm.from, to: bm.to, color: 'green' });
  }
  const reply = b.pv?.[0];
  const replySanLine = reply ? pvToSan(p.after, b.pv, 4) : [];
  const bestLineSan = a.pv ? pvToSan(p.before, a.pv, 4) : [];

  // ----- lances bons -----
  if (m.cls === 'unico') {
    return { text: `Ótimo lance! ${p.san} era o único lance que mantinha a posição — as outras opções eram bem piores.`, tag: null, arrows };
  }
  if (m.cls === 'melhor') {
    const extra = p.captured ? ` Capturou ${pn(p.captured)}.` : '';
    if (terminalEval(p.after)?.mate === 0) return { text: `Xeque-mate! 🎉`, tag: null, arrows };
    return { text: `${p.san} é o melhor lance segundo o computador.${extra}`, tag: null, arrows };
  }
  if (m.cls === 'excelente' || m.cls === 'bom') {
    const alt = bestSan && best !== p.uci ? ` O computador preferia ${bestSan}, mas a diferença é pequena.` : '';
    return { text: `${p.san} é um lance ${m.cls === 'excelente' ? 'excelente' : 'bom'}.${alt}`, tag: null, arrows };
  }

  // ----- erros -----
  const parts = [];
  let tag = 'posicional';
  const ctx = evalHuman(a.ev, color);

  // 1) Mate que existia e foi perdido
  const hadMate = a.ev.mate !== null && a.ev.mate !== 0 && (a.ev.mate > 0) === (color === 'w');
  const keptMate = b.ev.mate !== null && b.ev.mate !== 0 && (b.ev.mate > 0) === (color === 'w');
  // 2) Permitiu mate
  const allowsMate = b.ev.mate !== null && b.ev.mate !== 0 && (b.ev.mate > 0) !== (color === 'w');
  const alreadyMated = a.ev.mate !== null && a.ev.mate !== 0 && (a.ev.mate > 0) !== (color === 'w');

  if (hadMate && !keptMate) {
    tag = 'mate_perdido';
    parts.push(`Você tinha mate em ${Math.abs(a.ev.mate)}! Começava com ${bestLineSan.join(' ')}.`);
  } else if (allowsMate && !alreadyMated) {
    tag = 'mate_permitido';
    parts.push(`Esse lance permite mate em ${Math.abs(b.ev.mate)}: ${replySanLine.join(' ')}.`);
    const rm = uciToMove(reply);
    arrows.push({ from: rm.from, to: rm.to, color: 'red' });
  } else {
    // 3) Perdeu material: a resposta do adversário ganha material
    const rLine = reply ? lineMaterial(p.after, b.pv, enemy) : { delta: 0, moves: [] };
    const bLine = best ? lineMaterial(p.before, a.pv, color) : { delta: 0, moves: [] };
    const playedNow = new Chess(p.after);
    const playedNet = lineMaterial(p.before, [p.uci, ...(b.pv || [])], color, 9).delta;
    const bestNet = bLine.delta;
    if (rLine.delta >= 2 && rLine.moves.length && bestNet - playedNet >= 2) {
      const first = rLine.moves[0];
      const rm = uciToMove(reply);
      arrows.push({ from: rm.from, to: rm.to, color: 'red' });
      const afterReply = new Chess(first.after);
      const fork = forkTargets(afterReply, first.to);
      const firstCapture = rLine.moves.find((mv, k) => k % 2 === 0 && mv.captured);
      if (first.captured && first.to === p.to) {
        tag = 'peca_pendurada';
        parts.push(`${Art(p.piece)} ${NAMES[p.piece]} que você jogou para ${p.to} pode ser capturad${dele(p.piece)}: o adversário responde ${first.san} e ganha material.`);
      } else if (first.captured) {
        tag = 'peca_pendurada';
        parts.push(`Depois de ${p.san}, ${pn(first.captured)} em ${first.to} fica sem defesa suficiente — o adversário joga ${first.san} e ganha material.`);
      } else if (fork.length) {
        tag = 'garfo_permitido';
        parts.push(`Isso permite ${first.san}, ${pn(first.piece) === 'o rei' ? 'um ataque' : 'um ataque duplo (garfo)'} ${art(first.piece) === 'a' ? 'da' : 'do'} ${NAMES[first.piece]} em ${listTargets(fork)}.`);
      } else if (firstCapture) {
        tag = 'peca_pendurada';
        parts.push(`O adversário tem ${replySanLine.join(' ')}, e você acaba perdendo ${pn(firstCapture.captured)}.`);
      } else {
        tag = 'peca_pendurada';
        parts.push(`O adversário responde ${replySanLine.join(' ')} e ganha material.`);
      }
      if (first.flags?.includes('c') === false && first.san.includes('+')) parts.push('Olhe sempre os xeques que o adversário pode dar!');
    }
    // 4) Deixou de ganhar material
    if (!parts.length && bestNet - playedNet >= 2 && bestNet > 0 && bLine.moves.length) {
      const bm = bLine.moves[0];
      const afterBest = new Chess(bm.after);
      const fork = forkTargets(afterBest, bm.to);
      if (bm.captured && chessIsFree(p.before, bm)) {
        tag = 'material_nao_ganho';
        parts.push(`${Art(bm.captured)} ${NAMES[bm.captured]} do adversário em ${bm.to} estava sem defesa — dava para capturar com ${bm.san}.`);
      } else if (fork.length) {
        tag = 'garfo_perdido';
        parts.push(`Havia ${bm.san}, atacando ${listTargets(fork)} ao mesmo tempo.`);
      } else {
        tag = bm.captured ? 'material_nao_ganho' : 'garfo_perdido';
        const caps = bLine.moves.filter((mv) => mv.color === color && mv.captured).sort((x, y) => VALUES[y.captured] - VALUES[x.captured]);
        const prize = caps[0] ? ` — nessa sequência você acaba ganhando ${pn(caps[0].captured)} em ${caps[0].to}` : '';
        const attacked = new Chess(p.before).attackers(bm.from, enemy).length > 0;
        const save = !bm.captured && attacked ? ` (${bm.san} também tira ${pn(bm.piece)} do ataque)` : '';
        parts.push(`Você podia ganhar material com ${bLine.moves.slice(0, 8).map((mv) => mv.san).join(' ')}${prize}.${save}`);
      }
    }
    // 5) Genérico
    if (!parts.length) {
      const pb = Math.round(winPct(a.ev, color)), pa = Math.round(winPct(b.ev, color));
      parts.push(`Antes deste lance ${ctx}. Com ${p.san}, sua chance de vitória caiu de ${pb}% para ${pa}%.`);
      if (replySanLine.length) {
        const rm = uciToMove(reply);
        arrows.push({ from: rm.from, to: rm.to, color: 'red' });
        parts.push(`A resposta forte do adversário é ${replySanLine.slice(0, 3).join(' ')}${playedNet <= -2 ? ', e você acaba perdendo material mais adiante' : playedNet === -1 ? ', e você acaba perdendo um peão' : ''}.`);
      }
      parts.push(`O melhor era ${bestSan}${bestLineSan.length > 1 ? ` (linha: ${bestLineSan.join(' ')})` : ''}.`);
      if (playedNet <= -2) tag = 'peca_pendurada';
      else if (bestNet >= 2) tag = 'material_nao_ganho';
      const castle = p.before.split(' ')[2];
      const hadCastle = color === 'w' ? /[KQ]/.test(castle) : /[kq]/.test(castle);
      if (p.piece === 'k' && hadCastle && !p.san.startsWith('O-O')) parts.push('Mover o rei cedo costuma tirar o direito de roque.');
      if (i < 20 && p.piece === 'q') parts.push('Na abertura, evite levar a dama cedo demais — ela vira alvo e você perde tempo.');
    } else if (best && best !== p.uci && tag !== 'mate_perdido' && tag !== 'material_nao_ganho' && tag !== 'garfo_perdido') {
      parts.push(`Melhor era ${bestSan}.`);
    }
  }

  if (m.cls === 'perdida') parts.unshift('O adversário tinha acabado de errar, mas a chance escapou.');
  return { text: parts.join(' '), tag, arrows };
}

function chessIsFree(fenBefore, mv) {
  const c = new Chess(fenBefore);
  const defenders = c.attackers(mv.to, mv.color === 'w' ? 'b' : 'w');
  return defenders.length === 0 || VALUES[mv.captured] > VALUES[mv.piece];
}

// ---------- resumo ----------

export function summarize(game, pos, moves, myColor) {
  const sides = { w: { acc: [], counts: {} }, b: { acc: [], counts: {} } };
  const phases = { abertura: [], meio: [], final: [] };
  const tags = {};
  const key = [];
  const startClock = game.plies.find((p) => p.color === myColor)?.clock ?? null;
  let pressureErrors = 0, totalErrors = 0;
  for (const m of moves) {
    const s = sides[m.color];
    s.acc.push(m.acc);
    s.counts[m.cls] = (s.counts[m.cls] || 0) + 1;
    if (m.color === myColor) {
      phases[phaseOf(game.fens[m.i], m.i)].push(m.acc);
      if (['erro', 'capivarada', 'perdida'].includes(m.cls)) {
        totalErrors++;
        const ex = explain(game, pos, moves, m.i);
        tags[ex.tag] = (tags[ex.tag] || 0) + 1;
        const clk = game.plies[m.i].clock;
        if (clk !== null && startClock && (clk < 30 || clk < startClock * 0.1)) pressureErrors++;
        key.push({ i: m.i, loss: m.loss, cls: m.cls, tag: ex.tag });
      }
    }
  }
  if (pressureErrors >= 2 || (totalErrors && pressureErrors / totalErrors >= 0.5 && pressureErrors > 0)) tags.pressa = pressureErrors;
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return {
    accuracy: { w: avg(sides.w.acc), b: avg(sides.b.acc) },
    counts: { w: sides.w.counts, b: sides.b.counts },
    phases: Object.fromEntries(Object.entries(phases).map(([k, v]) => [k, avg(v)])),
    tags,
    key: key.sort((x, y) => y.loss - x.loss),
    pressureErrors,
  };
}
