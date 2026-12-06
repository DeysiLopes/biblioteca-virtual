# Feature: Adicionar livros em um fluxo unico e completar metadados automaticamente

## Objetivo

Reduzir as cinco escolhas visuais da pagina `/books` a um fluxo de adicao compreensivel, mantendo o scan de reels com IA como entrada principal. ISBN, foto, cadastro manual e importacao sao alternativas complementares. Completar ISBN, genero e capa automaticamente quando houver correspondencia confiavel, sem exigir "Forcar capas e ISBN".

## Requisito inegociavel: preservar o scan de reels com IA

- O scan de reels com LLM e a funcionalidade principal do app e deve continuar sendo a acao de maior destaque em `/books`, visivel logo ao abrir a pagina. Nao o esconder em submenu secundario, nao o desativar, nao substituir sua identificacao por uma busca simples por ISBN/titulo e nao exigir ISBN para iniciar o scan.
- Preservar o fluxo atual: link de reel -> extracao da legenda sem IA quando suficiente -> LLM para texto/frames quando necessario -> revisao dos livros encontrados -> inclusao na fila Quero ler via `saveBatch` -> enriquecimento bibliografico em segundo plano. Preservar tambem upload de video/prints e a configuracao local da chave de LLM.
- A unificacao muda apenas como a pessoa encontra os caminhos de adicao e como os metadados sao completados. Qualquer refatoracao deve manter ou melhorar a capacidade do scan; ISBN, cadastro manual, foto e importacao apoiam o fluxo principal, nao o substituem.

## Estado atual

- `src/pages/AddBookPage.tsx` tem abas Scan de reel, Buscar por ISBN, Entrada Manual, Importar CSV/JSON e Capas & ISBN. O scan e a entrada principal; foto ja existe dentro do cadastro manual.
- `src/core/business/book-metadata.ts` consulta Open Library e Google Books; `open-library.ts` expoe `needsMetadata` e `applyMetadata`. O scan e a importacao ja iniciam enriquecimento em segundo plano na pagina, mas a varredura da estante ainda depende de acao explicita; o cadastro manual faz consulta antes de salvar.
- `src/core/storage/cover-cache.ts` cuida de download/cache/upload das capas. `useLibrary`/`syncManager` centralizam a persistencia, inclusive `saveBatch` para scan/importacao. `todo-isbn.md` registra riscos de edicao, correspondencia e cotas ainda nao encerrados.

## Experiencia proposta

- Em `/books`, apresentar o scan de reels com IA como bloco principal e primeira acao. Abaixo, oferecer entrada compacta por titulo/autor ou ISBN com deteccao local do formato, foto e importacao como alternativas visiveis sem competir com o scan; exibicao progressiva em vez de cinco abas concorrentes.
- Titulo/autor e ISBN conduzem a uma tela de revisao unica com capa, edicao e campos preenchidos; manual continua possivel mesmo sem rede. Scan de reel continua oferecendo revisao dos candidatos antes de adicionar e segue com `saveBatch` + deduplicacao existente.
- Salvar o livro primeiro, sem aguardar chamadas opcionais de metadados. Indicar discretamente "Completando dados..." e depois "Capa/ISBN encontrados" ou "Nao foi possivel completar agora"; nunca bloquear cadastro offline.
- A lista existente com lacunas entra em fila de enriquecimento quando o app esta aberto e online, em pequenos lotes. Consulta manual de ISBN para revisar uma edicao permanece disponivel; a aba exclusiva "Capas & ISBN" pode sair da navegacao principal apos o fluxo automatico ter observabilidade e retentativa.

## Caminho tecnico

1. Mover a fila/retry de enriquecimento da `AddBookPage` para servico compartilhado em `src/core/` (nao num componente montado apenas em `/books`), acionado depois do carregamento inicial e apos novos livros. Centralizar concorrencia entre cadastros, importacao e varredura; nao duplicar regras de busca/dedupe.
2. Fazer varredura incremental usando `needsMetadata`; buscar ISBN valido da edicao primeiro e titulo + autor apenas quando seguro. Conferir correspondencia/edicao antes de aplicar ISBN, capa ou paginas; resultados ambiguos ficam para revisao, nunca preencher por chute.
3. Aplicar metadados com `applyMetadata` sobre a versao **mais recente** do livro imediatamente antes de `syncManager.saveBook`; jamais substituir campos preenchidos ou progresso, status, resenhas, citacoes, diario, `readingEpoch` e `filaPosicao`. Capas vao pelo cache atual; evitar download/upload repetido.
4. Persistir somente estado minimo de tentativa se necessario (por exemplo ultima tentativa e proxima retentativa em `meta` local). Limitar concorrencia, intervalos, retries e 429 conforme limites documentados; pausar offline e quando o app fechar/ficar inativo, retomar na proxima abertura. Nao depender de `setInterval` permanente nem prometer que o PWA rodara com navegador fechado.
5. Exibir estado agregado de progresso/erros sem console com dados pessoais e manter acao de "Tentar novamente" para falhas, com pausa apos 429. Manter a chave publica de Google Books restrita; nao transferir chave de LLM ou tokens para a fila.
6. Ao refatorar a pagina, preservar importacao/exportacao CSV e todos os campos manuais existentes. Android Expo usa core compartilhado: nao importar `window`, IndexedDB ou `import.meta.env` em novo modulo compartilhado sem adapter.
7. Manter a orquestracao do scan em `src/core/business/llm/` e a interface em `src/components/scan/ReelScanner.tsx`; nao migrar a chamada ao LLM para a fila de enriquecimento nem apagar os fallbacks existentes.

## Criterios de aceite

- Ao abrir `/books`, a acao principal e o scan de reels com IA. Um reel com legenda simples usa o parser local; quando a legenda e insuficiente, o fluxo ainda pode acionar o LLM e revisar candidatos antes de salvar via `saveBatch`, sem exigir ISBN. Entrada por titulo/autor, ISBN, foto e importacao continuam disponiveis e nao duplicam livros.
- Novo livro incompleto e livro antigo incompleto recebem tentativa automatica durante uma sessao online sem visitar `/books`; retorno da API apos uma edicao manual nao apaga a edicao.
- Livro com metadados completos ou tentativa recente sem resultado nao provoca nova busca em toda renderizacao/abertura; 429 pausa a fila e permite retomar depois.
- Campos pessoais e dados de leitura permanecem intactos, incluindo quando a capa e salva no Drive e ha sync concorrente.
- Com navegador fechado nao ha promessa de execucao; na proxima abertura a fila elegivel retoma sem bloquear a Estante.
- Testes com mocks cobrem cadastro offline, importacao/scan, corrida de edicao, fila e 429; `npm test`, `npm run build` e, se tocar no core usado pelo mobile, `cd mobile && npx tsc --noEmit` passam.

## Decisao de produto pendente

- A pesquisa por titulo/autor pode encontrar varias edicoes. Definir limiar de confianca para preenchimento automatico e quais campos exigem revisao (especialmente paginas e ISBN); seguir `todo-isbn.md` antes de automatizar associacoes incertas.
- Evolucao separada a priorizar em `features/sagas-sequencia-leitura.md`: ao identificar uma serie com fonte confiavel, oferecer inclusao em lote dos volumes confirmados, preservando o scan e o salvamento imediato do primeiro livro. Nao tratar essa evolucao como criterio de aceite da prioridade 2.
