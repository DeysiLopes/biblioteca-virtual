# Feature: Sagas, volumes seguintes e escolhas de leitura

## Objetivo e estado

Ao adicionar um livro que pertence a uma saga, identificar os demais volumes **confirmados** e inclui-los junto dele em "Quero ler" sem precisar cadastra-los um a um. Ao ler um volume, perguntar se a pessoa quer continuar a saga; se nao quiser, perguntar **"Quer variar de genero?"** para indicar outro livro do mesmo genero ou de outro. As respostas sao escolhas simples (Sim/Nao), nao inferencias feitas por IA ou pela quantidade de paginas lidas.

O codigo atual so conhece `Book.genero`, status, `filaPosicao` e entradas de diario: `src/core/business/reading-recommendations.ts` nao sabe o que e uma saga, `src/core/models/book.ts` nao guarda serie/volume/preferencia e `src/pages/AddBookPage.tsx` salva o livro detectado sem buscar outros volumes. Sua prioridade nao foi definida; depende do fluxo de adicao e das indicacoes atuais, sem mudar a ordem ja decidida em `features/ordem-de-implementacao.md`.

**Estado da implementacao (dez/2026):** entregue a **associacao manual + algoritmo de perguntas** — `Book.serieNome/serieOrdem/serieTipo`, `meta.sagaChoices` (Sim/Nao/null por saga+livro+epoch, merge por updatedAt no sync), `core/business/saga.ts` (nextVolume, prevVolume, eligibleQueue, continueSagaSuggestions, routeAfterRefusal), card `SagaPrompt` na ficha e integracao em `nextRecommendations`.

**Onde mora cada coisa (refinado pela usuaria):** livro **Lido** de saga nao recebe pergunta — a ficha oferece "Recapitular a historia" (resenhas COM spoiler, `searchSagaRecap`); a pergunta "Quer continuar a saga com este volume?" mora no livro **Quero ler** quando um volume anterior ja foi Lido/Lendo ("sabendo que ja li algum livro da saga"); livro **Lendo** mantem a pergunta sobre o proximo volume. "Nao" exclui das sugestoes o volume da recusa e os posteriores. **Auto-inclusao de volumes NAO entregue:** validacao de fonte — Google Books com quota diaria esgotada (429) e `seriesInfo` irregular; Open Library so expoe nome de serie via subject, sem ordem nem vinculo de edicao. Pela regra da spec ("sem fonte confiavel, oferecer associacao manual"), a inclusao em lote espera fonte licenciada de serie+ordem+edicao.

## Regras inegociaveis

- O scan de reels com LLM continua sendo a entrada principal de cadastro. A associacao de saga, a inclusao de volumes e as indicacoes funcionam com metadados verificaveis e regras deterministicas, **sem chamar um LLM para adivinhar sequencias ou decidir a proxima leitura**.
- Nao transformar o nome da saga em volume, nem deduzir a sequencia apenas por titulo parecido, autor, numero na capa, genero ou link de loja. Confirmar identidade da obra/serie, ordem do volume, idioma e formato da edicao; um mesmo volume pode ter capa, ISBN e ASIN diferentes em impresso, e-book e audio.
- A URL de exemplo `https://www.amazon.com.br/dp/B0DGHYJFW5?binding=audio_download` aponta para uma **apresentacao da serie em audio**, nao e ISBN nem prova de que todos os volumes ja sairam em portugues ou no formato impresso. Nao fazer scraping da Amazon, contornar bloqueios ou usar API de conta privada para montar a lista.
- Nao criar livros/volumes ficticios ou futuros sem edicao publicada e confirmada. Nao duplicar um volume ja presente, nem regravar status, progresso, diario, resenhas, citacoes, posse ou prioridade manual de livros existentes.
- Ao responder **Nao** para continuar, nenhum volume seguinte da mesma saga entra nas sugestoes da proxima leitura ate a pessoa mudar de ideia; os volumes permanecem na estante. Recusar uma continuacao nao muda automaticamente seu status para `Abandonado` nem apaga paginas lidas.
- As perguntas nao bloqueiam salvar progresso nem aparecem em loop. Sem resposta e um terceiro **estado de dados** (`null`/ausente), nao um "Nao" presumido; na interface ha apenas Sim/Nao, mais fechar/adiar sem escolher.

## Inclusao da saga no fluxo de adicao

1. Resolver o livro escolhido pelo scan, titulo/autor, ISBN, foto ou entrada manual; salvar o livro principal normalmente, sem esperar uma consulta longa de serie. Buscar serie/volumes por **fonte bibliografica permitida** que exponha explicitamente vinculo e ordem (ou associacao manual confirmada). Open Library/Google Books nao garantem lista de serie em todos os titulos; validar cobertura/licenca antes de prometer inclusao automatica.
2. Se houver vinculo e edicoes verificadas, apresentar resumo "Este e o volume N de [saga]. Adicionar tambem os outros volumes encontrados?" com uma unica escolha Sim/Nao (Sim pode vir preselecionado no fluxo, mas deve ser visivel antes de salvar os extras). Ao confirmar Sim, incluir os volumes restantes **em lote**, em ordem, somente os nao cadastrados, como `Quero ler`. Nao exigir uma confirmacao por volume. Preservar a posicao manual de livros antigos e nao colocar todos os novos volumes acima de livros fixados pela pessoa.
3. Quando a identificacao da serie chegar depois do salvamento (como no scan de reels/enriquecimento), mostrar convite nao bloqueante para incluir os volumes; nao atrasar nem desfazer a inclusao do primeiro livro. Se faltar fonte segura ou edicao compativel, manter o primeiro livro e oferecer associar a saga/adicionar volumes manualmente, sem inventar ISBN/capa.
4. Validar deduplicacao por identidade do volume (serie + ordem + obra, ou ISBN da mesma edicao), incluindo busca por titulos traduzidos e variantes de formato; nunca tratar a saga inteira como um unico `Book`. Distinguir volumes principais de contos/extras e confirmar a ordem destes antes de recomenda-los como "livro 2".

## Perguntas e algoritmo (regras do core)

Contexto: livro de saga marcado `Lendo` ou acabado de virar `Lido`, com proximo volume principal **confirmado**. Mostrar convite contextual na ficha/indicacoes, sem popup repetido a cada render. Responder mais tarde continua possivel na ficha. Se o proximo volume nao esta na fila, tentar o fluxo de descoberta/inclusao acima; se nao ha volume confirmado, nao dizer que existe livro 2.

| Pergunta/condicao | Resposta | Proxima indicacao |
| --- | --- | --- |
| "Quer continuar a saga com o proximo volume?" | **Sim (1)** | Sugerir o proximo volume elegivel em "Quero ler" como primeira indicacao, com motivo "Continuar [saga]: volume N". Nao mudar `filaPosicao`. |
| "Quer continuar a saga com o proximo volume?" | **Nao (0)** | Nao sugerir os volumes posteriores da mesma saga; perguntar "Quer variar de genero?" |
| "Quer variar de genero?" (so depois de Nao) | **Sim (1)** | Sugerir livro de "Quero ler" de **genero diferente** do livro atual, excluindo a saga recusada; usar desempate da fila e, se aplicavel, historico de generos pouco lidos. |
| "Quer variar de genero?" (so depois de Nao) | **Nao (0)** | Sugerir livro de "Quero ler" do **mesmo genero**, mas **de outra saga ou avulso**. |
| Alguma pergunta sem resposta | `null`/adiado | Manter indicacoes atuais da fila sem presumir preferencia; nao exibir recomendacao de continuacao como decisao tomada. |

- Se a pessoa **comecou o volume 2 e nao gostou**, oferecer a mesma escolha "Quer continuar esta saga? Nao" na ficha do volume 2, mesmo antes de termina-lo. Essa resposta mais recente cancela a antiga escolha Sim feita apos o volume 1 e impede recomendar o volume 3. Nao deduzir desgosto so porque a leitura esta lenta, foi pausada ou marcada `Abandonado`.
- Se a pessoa mudar de ideia, permitir trocar Sim/Nao; o ranking reage a escolha mais recente do volume/epoch relevante. Se nao houver livro elegivel no genero escolhido, mostrar "Nenhuma opcao confirmada nesse genero" e deixar acesso a fila sem escolher um substituto enganoso.
- Perguntas tem rotulos explicitos; **"Sim" para variar significa buscar outro genero**, nao "continuar no mesmo". Nao repetir perguntas para cada renderizacao, troca de filtro ou abertura da Estante; aplicar respostas com identidade de livro/saga para nao vazar decisao entre series diferentes.
- As escolhas mudam apenas as **sugestoes** e a justificativa. A fila global manual `filaPosicao`, a ordem das secoes por status e as faixas da Estante continuam intactas; uma preferencia explicita por continuar pode aparecer em primeiro nas sugestoes mesmo que outro livro esteja fixado no topo da fila manual, sem regravar essa fila.

## Modelo e caminho tecnico propostos

- Acrescentar identificacao opcional e verificavel em `Book` (ex.: `serieId`, `serieNome`, `serieOrdem`, tipo principal/extra e fonte), com identidade estavel para volumes em idiomas/edicoes diferentes da mesma **obra**, sem confundir registros de formatacoes distintas. Dados de serie sao distintos do `genero` e de `formato`.
- Persistir resposta Sim/Nao (com estado ausente), associada a saga, livro de referencia e `readingEpoch`, com `updatedAt` para decidir trocas concorrentes entre clientes. Pode ser registro pequeno por livro ou entidade de preferencia separada; escolher no planejamento apos avaliar merge e backup/CSV/Expo. Nao armazenar perguntas em `resenha`/`comentarios` nem reusar `Book.status` como opiniao.
- Extrair funcoes puras em `src/core/business/` para validar/ordenar volumes, excluir duplicatas e calcular `proximoVolume`, `continuarSaga`, `variarGenero` e `mesmoGenero`. A busca de metadados e adaptador de fonte ficam separados do ranking; reaproveitar `useLibrary().saveBatch`/fila de metadados sem inserir consultas da saga no loop continuo de enriquecimento ou usar a chave do LLM.
- Integrar convite na entrada de `/books` e a decisao na ficha/Estante. Nao adicionar modal intrusivo durante a leitura. Atualizar formatos de importacao/exportacao e sincronizacao quando persistir os novos campos; ler backups antigos como "serie/preferencia nao informada". Verificar mobile: `cd mobile && npx tsc --noEmit`.

## Criterios de aceite

- Adicionar o volume 1 de uma saga com volumes 2 e 3 **confirmados** permite uma unica resposta Sim que salva os tres sem duplicar edicao ja existente; Nao salva apenas o volume 1. Scan de reel continua salvando o livro imediatamente enquanto a identificacao da saga e feita depois, sem LLM adicional.
- Livro sem vinculo de serie confiavel, pagina de serie em formato apenas audio ou edicao sem publicacao confirmada nao gera volumes impressos inventados; cadastro manual continua possivel.
- Apos ler volume 1, Sim para continuar sugere o volume 2 (nao o 3). Nao + Sim para variar sugere outro genero; Nao + Nao sugere mesmo genero, **fora da saga**. Resposta adiada nao equivale a Nao e nao altera a ordem manual da fila.
- Apos ler um pouco do volume 2, declarar "Nao gostei"/Nao para continuar impede indicar volume 3 sem zerar progresso ou alterar status; mudar para Sim permite retomar a saga. Filtros da Estante nao mudam o historico usado pela decisao.
- Livro sem genero, serie incompleta, volume repetido, outro idioma, novella intermediaria, fim da saga, reset de `readingEpoch` e sincronizacao concorrente nao levam a sequencia errada nem perdem decisoes pessoais. Testes das regras com dados sinteticos, `npm test`, `npm run build` e check mobile passam na implementacao.

## Decisoes a validar antes da implementacao

- Qual fonte autorizada realmente expoe serie + sequencia + edicoes por idioma/formato? Se nenhuma, entregar apenas associacao manual; nao prometer auto-inclusao.
- Como identificar volumes extras e obras com ordem nao inteira/sem numero, sem considerar qualquer titulo semelhante uma continuacao obrigatoria?
- Mostrar convite de saga no momento da adicao ou apos enriquecimento, mantendo o scan de reels imediatamente utilizavel. A inclusao em lote exige uma confirmacao visivel, nao um cadastro silencioso irreversivel.
