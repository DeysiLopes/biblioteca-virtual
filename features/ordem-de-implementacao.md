# Ordem de implementacao das novas features

Esta e a fonte de verdade para a prioridade das features propostas em `features/`. Os numeros indicam **ordem de entrega**, nao quais arquivos Markdown ler primeiro. Prioridades 1 e 2 foram definidas pela pessoa usuaria; as restantes foram ordenadas pela complexidade estimada de entrega, da menor para a maior.

| Prioridade | Entrega | Complexidade relativa | Especificacao |
| --- | --- | --- | --- |
| 1 | Estante com secoes por status e faixas horizontais por genero | Media: reorganizacao da UI, filtros e preservacao da fila | [Estante por genero](estante-generos.md) |
| 2 | Adicao unificada e enriquecimento automatico | Alta: fluxos existentes, fila de metadados e sync | [Adicionar livros](adicionar-unificado-enriquecimento.md) |
| 3 | Indicacoes da fila e perfil de leitura por genero | Media: regras locais usando diario/fila e ordenacao visual das faixas da prioridade 1 | [Indicacoes e perfil](indicacoes-perfil-leitura.md) |
| 4 | Resenhas externas sem spoilers na pagina do livro | Media/alta: busca sob demanda e leitor condicionado a fonte autorizada | [Resenhas externas](resenhas-externas-sem-spoilers.md) |
| 5 | Ditado com sugestoes gramaticais em resenhas e citacoes | Muito alta: core compartilhado, microfone e instancia LanguageTool separada | [Core compartilhado](ditado-correcao-compartilhados.md), [Citacoes](citacoes-por-voz.md), [Resenhas do Diario](resenha-por-voz-correcao.md) |

## Regras da sequencia

1. Preservar o scan de reels com IA como funcionalidade principal do app em todas as prioridades. A prioridade 2 melhora o acesso ao scan e as alternativas de cadastro; nao o substitui por ISBN/titulo.
2. Na prioridade 1, a pagina ainda rola verticalmente entre Lendo agora, Quero ler, Lidos e Abandonados. Dentro de cada status, as faixas de genero rolam horizontalmente; em Quero ler, preservar a fila global.
3. Na prioridade 3, usar o diario e os livros ja presentes em Quero ler para recomendar e ordenar faixas visualmente. Nao persistir perfil nem substituir a fila manual; esta etapa depende das faixas da prioridade 1 e do genero preenchido quando possivel na prioridade 2.
4. Na prioridade 4, validar fonte, permissao de exibicao e possibilidade real de leitura embutida antes de prometer resenha completa no app. Se a fonte nao permitir embed/texto, entregar somente trecho autorizado/link **nao** satisfaz o criterio de leitura embutida; registrar a limitacao e seguir para a proxima prioridade sem bloquear o restante do trabalho.
5. Na prioridade 5, entregar em sequencia tecnica: regras compartilhadas em `src/core/business/` -> adaptador web de microfone e LanguageTool -> editor de Citacoes -> caderno de resenhas no Diario e em `/caderno/:livroId`. Essa ordem interna representa dependencias de implementacao, nao prioridades independentes nem permissoes para declarar a feature completa antes de funcionar nas duas telas.
6. `features/pesquisa-verificador-gramatical-pt-br.md` fundamenta a prioridade 5: usar somente LanguageTool Core auto-hospedado. Sem servidor validado, ditado/digitacao continuam possiveis, mas a correcao gramatical em tempo real permanece pendente.

## Criterio de conclusao

Concluir uma prioridade quando os criterios de aceite da especificacao correspondente estiverem verificados. Para a prioridade 5, verificar tanto Citacoes quanto resenhas do Diario; nao contar a pesquisa do verificador nem o ditado isolado como entrega completa.

## Evolucao a priorizar: sagas e sequencia

- [Sagas, volumes seguintes e escolhas Sim/Nao](sagas-sequencia-leitura.md) complementa cadastro e indicacoes (prioridades 2 e 3), mas **nao faz parte dos criterios de conclusao atuais dessas prioridades** e ainda nao recebeu numero/posicao de entrega. Definir essa posicao quando houver fonte confiavel de serie/edicoes; sem fonte, oferecer associacao manual. A logica de continuacao e variacao usa perguntas binarias e nao requer LLM. Nao alterar a ordem 1 a 5 nem mover o backlog de baixa prioridade por presumir uma posicao para esta evolucao.

## Backlog de baixa prioridade (apos 1 a 5)

- Primeiro, [pesquisa bibliografica aprofundada com LLM](pesquisa-profunda-livros-com-llm.md): **nao e prioridade 6 nem parte das prioridades 1 a 5**. Implementar primeiro todas as entregas numeradas acima; somente depois discutir prioridade e planejar essa feature. Mesmo futuramente, cada pesquisa exigira consentimento por livro com aviso de consumo de tokens e possivel custo. Nao incluir chamadas pagas na fila automatica de metadados.
- Depois, [posse, links de compra e Kindle+](compra-posse-livros.md): baixa prioridade, sem numero; vem **apos** a pesquisa profunda anterior e depois das entregas 1 a 5. Compra/link e ranking de livros ja possuidos usam somente regras deterministicas e fontes permitidas, **sem LLM**. A pesquisa profunda com LLM permanece a excecao opt-in; o scan de reels com LLM continua sendo a funcionalidade principal do app.

## Ideias exploratorias (sem prioridade)

Estas ideias ficam **abaixo de todas as prioridades 1 a 5 e de todo o backlog de baixa prioridade acima**. Nao representam ordem de entrega, compromisso de implementar, nem desbloqueiam trabalho agora: so avancam se houver interesse futuro **e** uma via oficial, autorizada e tecnicamente viavel. Se nao houver, podem ser descartadas sem bloquear nenhuma feature existente.

- [Conta Kindle+, resenhas do Goodreads e do Skoob](ideias-integracoes-kindle-resenhas.md): investigar autorizacao real de acesso a conta e de uso de resenhas/sinais agregados no algoritmo deterministico; nao confundir links comerciais ou paginas publicas com uma API de conta.
- [Aba de audiobooks com possibilidade de integracao Audible](ideias-audiobooks-audible.md): mapear categoria e metricas de escuta separadas de paginas/Diario e verificar se e permitido sincronizar biblioteca/progresso; sem API oficial, apenas considerar mais tarde cadastro manual e link externo.
