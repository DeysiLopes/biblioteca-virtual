# Ideia exploratoria: aba de audiobooks e Audible

## Status

**Sem prioridade, sem compromisso de entrega e abaixo de todo o roadmap e backlog** de `features/ordem-de-implementacao.md`. Antes de especificar ou implementar, mapear a experiencia de audiobooks como categoria nova, independente da estante de leitura em paginas, e verificar se a Audible autoriza integracao para biblioteca e progresso. Se nao houver API/acordo oficial, nao prometer sincronizacao com a conta.

## Intencao de produto

- Uma aba propria "Audiobooks" para acompanhar titulos que a pessoa esta ouvindo, quer ouvir, concluiu ou abandonou. Se a mesma obra existir em livro impresso/e-book, permitir associar as edicoes **sem fundir** os registros nem presumir que ouvir equivale a ler as mesmas paginas.
- Dados conceituais a mapear: titulo, autor, narrador, idioma, edicao/ASIN (se confiavel), duracao total, tempo/posicao ou percentual ouvido, status, data da ultima escuta e origem do dado (manual/servico autorizado). Distinguir **tempo decorrido** de **tempo restante**, revisoes/reinicios e progresso por edicao.
- Perfil de escuta e recomendacoes sao tema de pesquisa futura: se fizer sentido, algoritmos locais poderao usar historico de audicao como sinal **separado e identificado**, sem adicionar minutos ao total de paginas lidas, streak do Diario ou `paginasLidas`. Nenhum LLM e necessario para essa organizacao.

## Mapeamento tecnico antes da decisao

1. Verificar com a Audible/Amazon se existe API publica ou parceria que autorize a este app leitura de **biblioteca, duracao e progresso do usuario**, com escopos, OAuth, termos, regiao, limites e revogacao. Catalogo/publicidade de audiobooks nao e prova de acesso a escutas privadas. Bibliotecas de terceiros que usem endpoints privados ou simulem um dispositivo Amazon **nao servem** como base.
2. Se existir acesso autorizado, desenhar adaptador somente-leitura e consentimento especifico; credenciais e tokens nao entram em `Book`, `UserLibraryData`, backup, logs nem em chave do Google Drive. Nao coletar senha/cookies nem alterar progresso na Audible. Testar resposta atrasada, ausencia de permissao, revogacao, offline e edicoes duplicadas antes de habilitar sync.
3. Explorar modelo separado de `Book`/`DiaryEntry` para audiobook e sessoes de escuta; compartilhar apenas identificacao de **obra** quando confirmado, nao `paginas`, `paginasLidas`, `readingEpoch`, fila ou status atuais. Avaliar persistencia/merge/exportacao com Drive e adaptador do mobile sem quebrar backups existentes. Preferir prova de conceito com dados sinteticos.
4. Se a conta nao puder ser integrada oficialmente, considerar no futuro apenas registro **manual** de escuta e link externo para abrir a Audible, se a pessoa ainda quiser a aba. Isso e alternativa de produto a validar, nao implementacao automaticamente autorizada por esta ideia.

## Evidencia inicial e criterio de parada

- A [Audible descreve os estados de escuta na propria biblioteca](https://www.audible.com/about/newsroom/audibles-new-app-library-makes-organizing-collections-easy), mas isso **nao** documenta uma API aberta para terceiros lerem progresso pessoal. Nenhuma API oficial apropriada foi confirmada nesta pesquisa; projetos nao oficiais nao autorizam o uso. Sem via oficial, **nao implementar sincronizacao de conta/progresso**.
- Uma eventual integracao de **catalogo**, inclusive um conector oficial limitado a sugestoes, nao satisfaz o objetivo de acompanhar a escuta. Se houver somente links, distinguir "Abrir no Audible" de "Progresso sincronizado".
- Esta ideia nao interfere na ordem de status da Estante, no scan de reels com IA nem na prioridade das features ja definidas.
