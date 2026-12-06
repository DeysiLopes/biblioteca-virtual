# Feature: Estante por genero com navegacao horizontal

## Objetivo

Encontrar livros em uma biblioteca grande sem percorrer dezenas de prateleiras verticais. Manter as secoes por status e organizar os livros dentro de cada secao por genero, com navegacao horizontal e sem alterar a fila de leitura.

## Estado atual

- `src/pages/ShelfPage.tsx` organiza por status (Lendo, Quero ler, Lido, Abandonado), quebra cada grupo em varias prateleiras conforme a largura e oferece filtros de genero/autor.
- `Book.genero` e opcional e singular; `src/core/business/genres.ts` normaliza categorias vindas das APIs. Nao criar generos ficticios nem alterar o campo salvo somente para exibir a tela.
- Arrastar para Lendo/Quero ler altera status; `src/core/business/queue.ts` ordena a fila Quero ler. Livros Lidos continuam acessiveis.

## Experiencia proposta

- Manter **status como primeiro nivel da Estante e da rolagem vertical**, nesta ordem: Lendo agora -> Quero ler -> Lidos -> Abandonados. Nao substituir os status por generos nem misturar livros de status diferentes na mesma faixa.
- Dentro de cada secao de status, mostrar uma faixa horizontal por genero presente, com titulo e quantidade. Exemplo: em "Quero ler", exibir "Fantasia", "Romance" e "Sem genero" como faixas separadas; cada faixa contem somente livros de Quero ler. A mesma regra vale para Lendo, Lidos e Abandonados, sem remover ou ocultar essas secoes.
- Manter a ordem da fila dentro das faixas de Quero ler e oferecer um atalho "Proximos da fila" em ordem global (lista de links para os livros, nao uma segunda copia dos cards), para que a prioridade nao desapareca entre generos; para os demais grupos, manter a ordem relativa atual ate que haja uma regra de ordenacao explicita. Livros sem genero aparecem em "Sem genero".
- Cada faixa de genero rola horizontalmente com gesto no toque/trackpad e tem botoes anterior/proximo quando houver conteudo oculto. A pagina continua rolando verticalmente entre os status e suas faixas; nao transformar o scroll vertical inteiro em horizontal.
- Manter filtros combinaveis de genero e autor e atalhos de status; quando filtrados, mostrar apenas faixas com resultados. Exibir estado vazio com opcao de limpar filtros.
- Opcional na implementacao: recolher/expandir grupos de status, sem persistencia inicialmente. Priorizar faixas navegaveis antes de adicionar controles.

## Caminho tecnico

1. Extrair uma funcao pura de agrupamento em `src/core/business/` ou helper da pagina: filtrar -> separar por status -> agrupar por genero normalizado para exibicao -> ordenar os itens. Nao regravar `Book` ao agrupar.
2. Substituir `chunkShelfRows` por um componente de faixa reutilizavel em `src/components/book/` (ou componente local, se pequeno), preservando `BookCard`, `BookModal`, `QuoteOfDayCard` e o visual de madeira de `src/styles/global.css`.
3. Usar `overflow-x: auto`, `scroll-snap-type: x proximity` e controles com `scrollBy`; manter foco visivel, rolagem por teclado e `prefers-reduced-motion`. Nao capturar a roda vertical para forcar scroll horizontal.
4. Preservar o drop nas secoes de status Lendo/Quero ler e `applyBookProgressUpdate`; testar o alvo em telas touch (onde drag-and-drop nativo pode nao estar disponivel). Nao mudar status apenas ao navegar.
5. Evitar renderizar simultaneamente elementos decorativos caros para centenas de capas; medir desempenho e so adotar virtualizacao se houver gargalo real.

## Criterios de aceite

- A Estante ainda permite chegar verticalmente a Lendo agora, Quero ler, Lidos e Abandonados, com os atalhos de status existentes. Dentro de cada secao, livros de pelo menos dois generos, com e sem genero, aparecem uma vez cada na faixa correta; os sem genero ficam na faixa propria.
- Em "Quero ler", livros de Fantasia e Romance aparecem em faixas horizontais distintas sem que nenhum livro Lido ou Abandonado apareca nelas; o mesmo isolamento por status vale para as outras secoes.
- A fila Quero ler mantem a ordem de `filaPosicao` entre os livros da mesma faixa e no atalho global; mover para Quero ler continua colocando o livro no topo da fila global, sem modificar os demais IDs/progresso.
- Faixas com mais livros que a largura exibida sao navegaveis no celular por toque e no desktop por teclado/botoes; abrir um livro usa o mesmo modal.
- Filtros de genero e autor combinam com os status; limpar um filtro nao limpa o outro; nenhum resultado mostra estado vazio.
- Lidos e Abandonados continuam acessiveis; as transicoes de drag-and-drop preservam as regras existentes.
- Testes de agrupamento/filtros/fila, `npm test`, `npm run build` e verificacao visual em telas pequenas passam.

## Decisao de produto

- Confirmado: status e a organizacao principal; genero subdivide cada status. O scroll vertical navega pelas secoes e o horizontal navega pelos livros dentro de cada faixa de genero.
- Esta entrega usa a ordem atual da fila e nao depende do diario. A ordem dinamica das faixas e as indicacoes baseadas nas leituras recentes sao uma evolucao posterior, descrita em `features/indicacoes-perfil-leitura.md`; nao alterar `filaPosicao` automaticamente na prioridade 1.
