// Tabuleiro em HTML/CSS + SVG para setas. Sem dependências.

const FILES = 'abcdefgh';

export class Board {
  constructor(el) {
    this.el = el;
    this.flipped = false;
    this.onMove = null;
    this.selected = null;
    this.chess = null;
    this.interactive = false;
    el.classList.add('board');
    this.squaresEl = document.createElement('div');
    this.squaresEl.className = 'squares';
    el.appendChild(this.squaresEl);
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('viewBox', '0 0 8 8');
    this.svg.classList.add('arrows');
    el.appendChild(this.svg);
    this.squaresEl.addEventListener('click', (e) => this._click(e));
  }

  squareAt(row, col) {
    // row 0 = topo da tela
    return this.flipped ? FILES[7 - col] + (row + 1) : FILES[col] + (8 - row);
  }

  coords(sq) {
    const f = FILES.indexOf(sq[0]);
    const r = +sq[1];
    return this.flipped ? { x: 7 - f + 0.5, y: r - 1 + 0.5 } : { x: f + 0.5, y: 8 - r + 0.5 };
  }

  /**
   * opts: { lastMove:{from,to}, badge:{square, cls, label}, arrows:[{from,to,color}], interactive }
   */
  render(chess, opts = {}) {
    this.chess = chess;
    this.opts = opts;
    this.interactive = !!opts.interactive;
    if (!this.interactive) this.selected = null;
    const targets = new Set();
    if (this.selected) {
      for (const m of chess.moves({ square: this.selected, verbose: true })) targets.add(m.to);
    }
    const checkSq = chess.inCheck() ? this._kingSquare(chess, chess.turn()) : null;
    let html = '';
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const sq = this.squareAt(row, col);
        const light = (FILES.indexOf(sq[0]) + +sq[1]) % 2 === 1;
        const cls = ['sq', light ? 'light' : 'dark'];
        if (opts.lastMove && (opts.lastMove.from === sq || opts.lastMove.to === sq)) cls.push('last');
        if (this.selected === sq) cls.push('selected');
        if (checkSq === sq) cls.push('check');
        const p = chess.get(sq);
        let inner = '';
        if (p) inner += `<img class="piece" src="pieces/${p.color}${p.type.toUpperCase()}.svg" alt="" draggable="false">`;
        if (targets.has(sq)) inner += `<span class="${p ? 'capture-ring' : 'dot'}"></span>`;
        if (col === 0) inner += `<span class="coord rank">${sq[1]}</span>`;
        if (row === 7) inner += `<span class="coord file">${sq[0]}</span>`;
        if (opts.badge && opts.badge.square === sq) {
          inner += `<span class="badge cls-${opts.badge.cls}" title="${opts.badge.title || ''}">${opts.badge.label}</span>`;
        }
        html += `<div class="${cls.join(' ')}" data-sq="${sq}">${inner}</div>`;
      }
    }
    this.squaresEl.innerHTML = html;
    this.el.classList.toggle('interactive', this.interactive);
    this._drawArrows(opts.arrows || []);
  }

  _kingSquare(chess, color) {
    for (const row of chess.board()) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
    return null;
  }

  _drawArrows(arrows) {
    let s = `<defs>`;
    const colors = { green: '#5fb85f', red: '#e0584b', blue: '#4f8fd6', yellow: '#e8b83a' };
    for (const [name, c] of Object.entries(colors)) {
      s += `<marker id="ah-${name}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${c}"/></marker>`;
    }
    s += `</defs>`;
    for (const a of arrows) {
      const p1 = this.coords(a.from);
      const p2 = this.coords(a.to);
      const dx = p2.x - p1.x, dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy);
      const ex = p2.x - (dx / len) * 0.38, ey = p2.y - (dy / len) * 0.38;
      const color = colors[a.color] || colors.green;
      s += `<line x1="${p1.x}" y1="${p1.y}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="0.17" stroke-linecap="round" opacity="0.85" marker-end="url(#ah-${a.color || 'green'})"/>`;
    }
    this.svg.innerHTML = s;
  }

  _click(e) {
    if (!this.interactive || !this.chess) return;
    const el = e.target.closest('.sq');
    if (!el) return;
    const sq = el.dataset.sq;
    const p = this.chess.get(sq);
    if (this.selected) {
      const legal = this.chess.moves({ square: this.selected, verbose: true }).find((m) => m.to === sq);
      if (legal) {
        const from = this.selected;
        this.selected = null;
        this.onMove?.({ from, to: sq, promotion: legal.promotion ? 'q' : undefined });
        return;
      }
    }
    this.selected = p && p.color === this.chess.turn() ? (this.selected === sq ? null : sq) : null;
    this.render(this.chess, this.opts);
  }
}
