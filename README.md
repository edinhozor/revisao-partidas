# Revisão de Partidas ♞

App local e gratuito para revisar partidas do chess.com (estilo "Game Review").

- Busca as partidas pela API pública do chess.com (sem login).
- Analisa com Stockfish 19 rodando **no navegador** (WASM), nada é enviado para servidores.
- Classifica os lances (Ótimo, Melhor, Excelente, Bom, Imprecisão, Chance perdida, Erro, Capivarada),
  calcula a precisão e explica os erros em português (peça pendurada, garfo, mate não visto…).
- "Tentar achar o melhor lance" em cada erro.
- **Meu progresso**: precisão ao longo do tempo, tipos de erro mais comuns, fases do jogo,
  erros com pouco tempo, aberturas com brancas/pretas.
- **Treino dos meus erros**: exercícios montados a partir dos erros da própria jogadora.

As análises ficam salvas no navegador (localStorage).

## Como rodar

Precisa ser servido por HTTP (o motor não roda abrindo o arquivo direto):

    python3 -m http.server 8765
    # abrir http://localhost:8765

Atalhos: ← → navegam, ↑ ↓ início/fim, E = próximo erro, F = girar tabuleiro.

Créditos: Stockfish (GPLv3), chess.js (BSD-2), peças cburnett (lichess, GPLv2+).
