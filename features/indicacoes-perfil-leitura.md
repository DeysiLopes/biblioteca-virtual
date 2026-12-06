# Feature: Indicacoes da fila e perfil de leitura por genero

## Objetivo

Ajudar a escolher o proximo livro entre os que ja estao em "Quero ler". Usar a leitura recente para priorizar livros e ordenar as faixas de genero da Estante; quando houver concentracao prolongada em um genero, sugerir tambem livros de generos pouco lidos para variar. As recomendacoes sao da propria biblioteca, nao de um catalogo externo.

## Estado atual e dependencias

- `src/hooks/useLibrary.ts` fornece `books` e `diary`; `src/core/models/diary.ts` registra `bookId`, `date`, `pages`, `ts` e `readingEpoch`. `src/core/business/dashboard.ts` expoe `getDashboardEntries`, que limita paginas ao progresso atual e ignora epochs anteriores.
- `src/core/business/queue.ts` ordena "Quero ler" por `filaPosicao`; arrastar um livro para a fila o coloca no topo. A feature `features/estante-generos.md` (prioridade 1) cria faixas de genero dentro das secoes de status. Esta feature e uma evolucao dessas faixas, nao uma mudanca nos quatro status.
- `Book.genero` pode estar vazio; a feature `features/adicionar-unificado-enriquecimento.md` (prioridade 2) melhora o preenchimento. Sem genero confiavel, nao inventar categoria nem conclusoes sobre o gosto da pessoa.

## Experiencia proposta

- No topo da secao "Quero ler", mostrar "Sua proxima leitura" com 1 a 3 livros da propria fila, uma justificativa curta (por exemplo, "Voce leu Fantasia recentemente" ou "Para variar: Historia ainda pouco lida") e acesso ao modal do livro. Nao mudar status por sugerir ou abrir.
- Oferecer um campo pesquisavel "Escolha um livro da sua fila" que so liste livros `status: 'Quero ler'`; selecionar um livro mostra outras opcoes **da mesma fila**, nunca o proprio livro. Alternar entre "Parecidos" (mesmo genero, quando disponivel) e "Para variar" (generos menos lidos com livros disponiveis).
- Mostrar perfil calculado localmente, de forma discreta e explicavel: ultimo genero lido, generos mais presentes na atividade recente e, quando aplicavel, convite para variar. Nao exibir diagnosticos pessoais nem dizer que um genero e "favorito" com historico insuficiente.
- Dentro de cada secao de status, reordenar **as faixas de genero** de maior para menor atividade recente, sem mover os grupos de status (Lendo agora -> Quero ler -> Lidos -> Abandonados). Livros de Quero ler ficam em faixas do proprio status; "Sem genero" permanece acessivel.
- Ordem sugerida dos livros em "Quero ler": primeiro os que a pessoa colocou manualmente no topo (prioridade explicita em `filaPosicao`), depois os candidatos por afinidade com a ultima leitura, com desempate estavel pela fila. O atalho global "Proximos da fila" acompanha a ordem exibida. Nao regravar `filaPosicao` automaticamente; a pessoa pode continuar alterando sua fila manualmente. Se essa precedencia nao refletir o desejado, confirmar antes da implementacao.
- Evitar que faixas saltem durante um gesto de rolagem ou enquanto um livro esta aberto: aplicar reordenacao apos registro/sync na proxima entrada na Estante (ou acao explicita "Atualizar indicacoes"), nao no meio da interacao.

## Regra proposta (sem LLM e sem rede)

1. Criar funcoes puras em `src/core/business/reading-recommendations.ts` (nome sugerido) que recebam `books`, `diary` e uma data de referencia injetada. Reusar `getDashboardEntries`; contar apenas registros com paginas validas no epoch atual de livros ainda existentes. Nao usar `book.updatedAt` como data de leitura nem resenhas/citacoes como atividade.
2. Identificar a ultima leitura pelo registro valido de maior `ts`; usar seu genero normalizado apenas se estiver presente. Agregar os dias de leitura (e paginas, como desempate) por genero nos ultimos 30 dias para ordenar as faixas; faixas empatadas usam nome pt-BR, e a fila continua estavel dentro de cada faixa. Comparar generos sem diferenca de grafia/capitalizacao sem modificar livros gravados.
3. Detectar concentracao prolongada por criterio inicial testavel: um mesmo genero em pelo menos 14 **dias distintos de leitura** nos ultimos 30 dias e em pelo menos 70% dos dias com leitura nesse periodo. Esses numeros sao parametros da regra, nao verdades sobre habitos; ajustar so depois de validar com dados sinteticos. Contar varios registros do mesmo dia uma unica vez por genero.
4. Para "Para variar", dentre generos presentes em Quero ler diferentes do dominante, priorizar os com menos dias lidos nos ultimos 90 dias, usando a fila manual para desempate. Nunca inventar livros fora de Quero ler nem recomendar sem opcoes elegiveis. Para "Parecidos", preferir o genero do livro selecionado; sem selecao, o da ultima leitura. Sem genero/historico suficiente, mostrar livros na ordem manual da fila e explicar a ausencia de perfil.
5. Calcular classificacao apenas para visualizacao, sem gravar perfil, pontuacao, novas categorias ou nova ordem em `Book`/Drive. Recalcular a partir de `books`/`diary` atuais apos sync, livro excluido, reset de progresso ou mudanca de genero; preservar todas as regras de diario, dashboard e citacoes.

## Criterios de aceite

- Com livros em Quero ler de pelo menos dois generos e registros recentes validos, a Estante continua separada por status; dentro de cada status, faixas de generos mais lidos aparecem antes das menos lidas. O atalho da fila e as indicacoes exibem livros elegiveis com justificativas condizentes.
- Selecionar um livro de Quero ler no campo mostra outras opcoes da propria fila em "Parecidos" e, quando houver, generos diferentes em "Para variar"; nunca sugere o livro selecionado, livro Lido ou Abandonado.
- Apos ler o mesmo genero em 14 dias distintos (pelo menos 70% dos dias com leitura nos 30 dias), aparece indicacao de variedade para genero da fila menos lido; com periodo menor, sem outros generos ou sem candidato, nao aparece convite enganoso.
- Um registro zerado/invalido ou de `readingEpoch` antigo nao muda o perfil; exclusao de livro e sync atualizam os resultados sem resgatar atividade descartada.
- Arrastar um livro para o topo de Quero ler continua tendo precedencia visivel; recomendacoes e reordenacao de faixas nao alteram `filaPosicao`, status, progresso ou dados sincronizados. Durante rolagem/modal aberto, nenhuma faixa muda de lugar sozinha.
- Sem diario, sem genero ou offline, livros permanecem visiveis na ordem da fila e o campo continua utilizavel; testes unitarios de ranking, limites temporais, empate, fila e epochs, testes de UI com muitos livros, `npm test` e `npm run build` passam.

## Escopo e decisoes

- Fora do escopo: comprar livros, buscar catalogos externos, gerar sinopses com IA, inferir genero a partir de texto pessoal, notificacoes e pontuacoes persistidas na nuvem. O scan de reels com IA permanece a feature principal de adicao; esta feature nao usa nem desativa o LLM do scan.
- Decisao a confirmar ao implementar: prioridade manual (`filaPosicao`) antes da sugestao automatica e criterio inicial de "muito tempo" (14 dias/70%). A proposta preserva escolhas explicitas e evita reordenacoes persistidas, mas a ordenacao visual da fila pode ser ajustada conforme preferencia da pessoa.
- Evolucao posterior, sem alterar a entrega da prioridade 3: `features/compra-posse-livros.md` adiciona marcacao de posse e mostra primeiro livros ja disponiveis **nas indicacoes**. Esta evolucao nao usa LLM nem regrava a fila manual.
- Evolucao a priorizar: `features/sagas-sequencia-leitura.md` identifica volumes de uma mesma saga e pergunta se a pessoa quer continuar; caso nao, pergunta explicitamente se quer variar de genero. O algoritmo atual da prioridade 3 ainda nao guarda serie nem respostas Sim/Nao; esta evolucao nao muda a fila manual automaticamente.
