// Wrapper simples do Stockfish (WASM, single-thread) rodando num Web Worker.
// Todas as avaliações retornadas estão do ponto de vista das BRANCAS.

const ENGINE_PATH = 'vendor/stockfish-19-lite-single.js';

export class Engine {
  constructor() {
    this.worker = new Worker(ENGINE_PATH);
    this.listeners = new Set();
    this.queue = Promise.resolve();
    this.worker.onmessage = (e) => {
      const line = String(e.data);
      for (const fn of [...this.listeners]) fn(line);
    };
    this.ready = this._send('uci', 'uciok')
      .then(() => this.worker.postMessage('setoption name Hash value 32'))
      .then(() => this._send('isready', 'readyok'));
  }

  _send(cmd, until) {
    return new Promise((resolve) => {
      const fn = (line) => {
        if (line.startsWith(until)) {
          this.listeners.delete(fn);
          resolve(line);
        }
      };
      this.listeners.add(fn);
      this.worker.postMessage(cmd);
    });
  }

  newGame() {
    this.queue = this.queue
      .then(() => this.ready)
      .then(() => {
        this.worker.postMessage('ucinewgame');
        return this._send('isready', 'readyok');
      })
      .catch(() => {});
    return this.queue;
  }

  /**
   * Analisa uma posição. Retorna { lines: [{ev:{cp,mate}, pv:[uci]}], depth }
   */
  analyze(fen, { depth = 14, multipv = 1 } = {}) {
    const job = async () => {
      await this.ready;
      const blackToMove = fen.split(' ')[1] === 'b';
      this.worker.postMessage(`setoption name MultiPV value ${multipv}`);
      this.worker.postMessage(`position fen ${fen}`);
      return new Promise((resolve) => {
        const lines = [];
        let reached = 0;
        const fn = (line) => {
          if (line.startsWith('info') && line.includes(' pv ') && line.includes(' score ')) {
            if (/ (upper|lower)bound/.test(line)) return;
            const d = +(/ depth (\d+)/.exec(line)?.[1] ?? 0);
            const mpv = +(/ multipv (\d+)/.exec(line)?.[1] ?? 1);
            const cp = / score cp (-?\d+)/.exec(line);
            const mate = / score mate (-?\d+)/.exec(line);
            const pv = line.split(' pv ')[1].trim().split(/\s+/);
            let ev;
            if (mate) ev = { cp: null, mate: +mate[1] };
            else ev = { cp: +cp[1], mate: null };
            if (blackToMove) {
              if (ev.mate !== null) ev.mate = -ev.mate;
              else ev.cp = -ev.cp;
            }
            reached = Math.max(reached, d);
            lines[mpv - 1] = { ev, pv, depth: d };
          } else if (line.startsWith('bestmove')) {
            this.listeners.delete(fn);
            resolve({ lines: lines.filter(Boolean), depth: reached });
          }
        };
        this.listeners.add(fn);
        this.worker.postMessage(`go depth ${depth}`);
      });
    };
    const p = this.queue.then(job);
    this.queue = p.catch(() => {});
    return p;
  }
}
