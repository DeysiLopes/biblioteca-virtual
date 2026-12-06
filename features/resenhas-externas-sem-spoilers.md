# Feature: Descobrir resenhas externas na pagina do livro

## Objetivo

Permitir consultar uma resenha de terceiros para decidir se um livro interessa, idealmente sem spoilers e sem sair da pagina do livro quando a fonte permitir. Nao confundir a resenha externa com `book.resenha`, que e a resenha pessoal da biblioteca. Esta feature complementa o scan de reels com IA, funcionalidade principal do app; "sem LLM" aqui se aplica somente a busca de resenhas externas e nao desativa nem altera o scan.

## Estado atual e limites

- `src/components/book/BookModal.tsx` apresenta o livro; `FlipBook.tsx` mostra a resenha pessoal e permite revelar spoilers. Essas areas nao devem ser sobrescritas pela busca externa.
- O app e um PWA estatico. Pesquisa geral do Google no browser nao fornece automaticamente texto reutilizavel: scraping de resultados, bypass de CORS e copia integral de paginas externas nao sao uma solucao aceitavel. `iframe` tambem pode ser bloqueado pela fonte (`X-Frame-Options`/CSP).
- Nenhum metadado bibliografico (inclusive sinopse do Google Books/Open Library) prova que o texto e uma resenha sem spoilers. Rotulo de terceiros nao e garantia editorial.

## Experiencia proposta

- No painel do livro, adicionar secao "Resenhas de leitores" separada de "Minha resenha". Buscar apenas quando a pessoa abrir a secao, nunca para cada capa da Estante.
- Pesquisar usando ISBN quando confiavel para identificar a edicao; caso contrario, titulo + autor. Mostrar fonte, titulo, idioma, link original e aviso "Pode conter spoilers; classificacao nao verificada" quando nao houver sinalizacao explicita da fonte.
- Quando uma fonte autorizada disponibilizar texto de resenha e permissao de exibicao, mostrar o texto em um leitor dentro do app, com atribuicao e link para a origem. Usar `iframe` apenas se a fonte oferecer embed oficial e autorizar a incorporacao.
- Se houver apenas trecho permitido ou link, mostrar o trecho identificado como tal e "Ler na fonte"; nunca prometer que um link externo sera exibido integralmente no app.
- Falha, rede offline, nenhum resultado ou fonte indisponivel nao bloqueiam o restante do livro. A resenha pessoal continua sempre acessivel.

## Estrategia de obtencao (sem LLM)

1. Fazer uma curta validacao de fontes antes de codificar: API publica/documentada que entregue **resenhas de leitores**, termo de uso que permita exibir texto, atribuicao, idiomas, CORS no PWA e eventual embed. Nao usar descricao/sinopse como se fosse resenha.
2. Preferir uma fonte autorizada com API e texto exibivel. Se nenhuma atender, entregar somente busca externa explicita com URL de pesquisa codificada por titulo + autor + "resenha sem spoilers" e abrir a fonte em nova aba; manter a interface preparada para um provedor real depois. Nao implementar crawler/proxy para contornar bloqueios.
3. Criar adaptador de busca em `src/core/business/` (tipos: `source`, `title`, `url`, `excerpt?`, `body?`, `spoilerLabel?`, `language?`) e componente de leitura no `BookModal`. Usar `AbortController`/timeout, ignorar respostas de livro anterior e renderizar texto externo como texto, nunca HTML arbitrario.
4. Nao gravar textos externos em `UserLibraryData`/Drive. Se for necessario cache, usar cache local com expiracao e somente para campos permitidos pela fonte; nao criar store nova sem necessidade.
5. Testar tambem quando a fonte bloqueia embed ou remove a resenha: link de origem deve continuar funcional.

## Criterios de aceite

- Abrir a secao para um livro dispara a busca por identificadores desse livro; abrir outro nao mostra resultados atrasados do primeiro.
- Se existir resenha com licenca/permissao para exibicao, o leitor embutido mostra texto, fonte e link; se nao existir, aparece fallback de busca/link externo sem conteudo inventado.
- Resenha pessoal, `resenhaSpoilers`, progresso e citacoes nao sao alterados pela consulta externa.
- Textos de terceiros sem classificacao verificavel exibem aviso de possiveis spoilers; nunca sao anunciados como comprovadamente livres de spoilers.
- Sem conexao ou erro da fonte, o painel do livro segue utilizavel; a busca nao envia dados pessoais da biblioteca nem chaves privadas.
- Testes com respostas mockadas (resultado, nenhum, erro, corrida entre livros), `npm test` e `npm run build` passam.

## Decisao pendente antes da implementacao

- Escolher e validar uma fonte licenciada para texto/trechos. A exigencia "resenha completa embutida em todos os livros" depende de direitos e suporte externo e nao pode ser garantida por uma busca generica.

## Validacao de fonte (registrada na implementacao)

Verificado em dez/2025: **nao existe API publica/licenciada que entregue texto de resenhas de leitores embutivel num PWA estatico** — Open Library expoe apenas notas agregadas (`ratings.json`, sem corpo); Goodreads encerrou a API publica em 2020; Google Books devolve `averageRating`/`ratingsCount` sem resenhas; StoryGraph nao tem API publica. Por isso a entrega segue o caminho de fallback da propria spec: adaptador `src/core/business/external-reviews.ts` com provedores de **link de busca identificado** (StoryGraph — com ISBN quando disponivel, Goodreads, busca geral), secao "Resenhas de leitores" sob demanda no `BookModal`, aviso permanente de possiveis spoilers e renderizacao de `body`/`excerpt` como texto puro caso um provedor licenciado real entre depois. O criterio de leitura embutida fica pendente ate surgir fonte autorizada — limitacao externa, nao do app.

## Variante: recapitulacao COM spoilers (sagas)

Entregue em dez/2026 junto com `features/sagas-sequencia-leitura.md`: para livros de saga, o `BookModal` mostra "📖 Recapitular a historia" — **o inverso das resenhas**, aqui spoiler e o objetivo. Alvo da recapitulacao: o proprio livro quando ja Lido, ou o volume anterior (`prevVolume` em `saga.ts`) quando e o proximo da fila. Provedores em `searchSagaRecap` (`external-reviews.ts`): Wikipedia (resumo de enredo completo), The Recaptains (recaps de series, ingles) e busca "resumo completo". Mesma regra dos links identificados — sem crawler nem conteudo embutido ate fonte licenciada.
