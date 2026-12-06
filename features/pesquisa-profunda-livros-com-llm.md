# Feature futura: pesquisa bibliografica aprofundada com LLM (opt-in)

## Objetivo e posicao no roadmap

Oferecer uma tentativa **manual e opcional** de encontrar dados bibliograficos de um livro quando a busca normal por ISBN/titulo/autor em Open Library e Google Books nao trouxe resultado confiavel ou deixou campos importantes vazios. Antes de qualquer chamada paga, perguntar se a pessoa quer usar seu provedor de LLM e explicar que a pesquisa pode consumir muitos tokens e gerar cobranca. **Nao ha prioridade numerada para esta feature.** Implementar primeiro todas as prioridades atuais de `features/ordem-de-implementacao.md` (1 a 5); so depois decidir quando planejar esta entrega. Criar este Markdown nao autoriza implementa-la agora.

## Regras inegociaveis

- Nao chamar LLM automaticamente ao abrir o app, durante o enriquecimento em segundo plano, no scan/importacao em lote ou em retentativas. A pesquisa normal e sem LLM continua sendo a primeira opcao e deve funcionar sem chave ou consentimento de IA.
- Pedir confirmacao **para cada livro e cada nova tentativa**; nao inferir permissao de consentimento anterior ou de uma chave configurada para o scan de reels. Negar/fechar a janela nao chama API e nao altera dados.
- Antes do botao de confirmacao, exibir provedor/modelo, o que sera enviado, estimativa conservadora de tokens (entrada/saida), limite planejado por tentativa e aviso de que o custo em dinheiro depende do preco atual do provedor. Se nao houver base confiavel para estimar o valor em moeda, nao inventar preco; deixar claro que pode haver cobranca e exigir confirmacao explicita. Mostrar consumo real quando a API informar `usage`, distinguindo-o da estimativa.
- Nunca afirmar que o LLM "pesquisou na web" por conta propria. Usar apenas fontes acessiveis por meios permitidos (APIs bibliograficas, endpoints autorizados, paginas publicas quando termos e acesso permitirem) e passar ao modelo trechos curtos com URL/titulo/ISBN da fonte. Se nao houver fonte consultavel, apresentar "sem verificacao externa" e nao salvar um ISBN/capa/paginas sugeridos pela IA como fatos.
- Nao inventar ISBN, capa, editora, autor, traducao, numero de paginas ou edicao. Validar digitos de ISBN, compatibilidade entre titulo/autor/idioma/formato e evidencias da **edicao exata**; valores conflitantes ou fontes sem edicao identificavel ficam marcados para revisao. Nunca usar uma sinopse, outra obra da serie ou resultado por ISBN de autor diferente como prova.
- Exibir candidatos com fonte clicavel, campos propostos e divergencias frente ao livro salvo; a pessoa escolhe explicitamente cada campo a aplicar. Nunca substituir dados preenchidos, progresso, status, `filaPosicao`, `readingEpoch`, resenhas, citacoes ou diario sem edicao manual separada. Nao salvar automaticamente ao concluir a pesquisa.
- Manter o scan de reels com LLM como funcionalidade principal de adicao. Esta feature nao substitui o scan e nao altera a regra "sem LLM" de `features/resenhas-externas-sem-spoilers.md` nem o uso exclusivo do LanguageTool para gramatica.

## Fluxo proposto

1. No livro com dados ausentes/duvidosos, oferecer acao secundaria "Pesquisar mais a fundo com IA". Se uma edicao estiver ambigua, primeiro permitir corrigir titulo/autor/ISBN manualmente e repetir a busca gratuita; nao induzir uso pago como unica saida.
2. Mostrar janela de consentimento com exemplo: "Vamos consultar fontes bibliograficas e enviar titulo, autor, ISBN (se houver) e trechos das fontes ao provedor [nome/modelo]. Esta tentativa pode consumir ate [limite estimado] tokens e gerar cobranca na sua conta. Continuar?" Botoes "Agora nao" e "Pesquisar com IA". Sem chave local configurada, mostrar instrucao de configuracao e nao iniciar chamada.
3. Limitar a uma tentativa ativa por livro e a um livro por confirmacao; aplicar teto de tamanho ao contexto e de tokens de saida, limitar etapas/fontes e interromper no teto/cancelamento/erro/429. Se nao for possivel garantir um teto real para todos os provedores, informar claramente a limitacao e impedir lancar chamadas adicionais sem novo consentimento. Nao usar ciclo autonomo ilimitado.
4. Coletar somente evidencias bibliograficas necessarias, via adaptador de fontes com timeout e URLs rastreaveis; separar busca/coleta (sem LLM) de analise/comparacao pelo modelo. O modelo recebe apenas dados do livro necessarios e fontes selecionadas, **nunca** backup completo, outros livros, anotacoes, resenhas pessoais, diario, citacoes, chaves ou tokens.
5. Exigir resposta estruturada com campos opcionais, justificativas e URLs das fontes; validar o formato, revalidar ISBN/titulo/autor e descartar URLs/citacoes inventadas ou nao presentes nas fontes coletadas. Nao tratar resposta do modelo como fonte independente.
6. Mostrar comparacao e custos/uso informados; confirmar selecao de campos e salvar sobre a versao mais recente do livro por `useLibrary`/`syncManager`, usando regra que preenche apenas o que a pessoa aprovou. Se o livro mudou durante a consulta ou foi excluido, descartar proposta obsoleta e pedir revisao.

## Caminho tecnico sugerido

- Reutilizar configuracao local de provedor/chave de `src/core/business/llm/extract.ts`, sem copiar chave para `Book`, `UserLibraryData`, Drive, backup ou logs. Criar orquestracao separada dentro de `src/core/business/llm/` e adaptador de fontes em `src/core/business/`; nao colocar LLM na fila `enrich-queue.ts` nem duplicar o scan de reels.
- Definir tipos de `Evidence` (fonte, URL, edicao, campos e trecho autorizado), `ProposedMetadata` (campo, valor, evidencia, avisos) e resultado de uso/estimativa. Regras puras de correspondencia e aplicacao testaveis em `src/core/business/`; acesso a rede no adaptador. Verificar compartilhamento com mobile: nao importar APIs browser-only no core consumido pelo Expo.
- Tratar falha de rede, falta de fonte, resposta sem citacao, quota, interrupcao, resultado parcial e ausencia de `usage` sem quebrar a edicao manual nem o enriquecimento gratuito. Nao persistir texto de paginas terceiras ou prompts completos no Drive; evitar logs com titulos pessoais ou dados do provedor.

## Criterios de aceite

- Um livro que Open Library/Google Books nao completaram ainda pode ser corrigido manualmente, offline e sem chave de LLM; nao ha chamada paga sem clicar no botao e confirmar a janela com custo/limite visiveis.
- Cancelar, negar, trocar de livro, fechar o modal ou ficar offline impede novas chamadas e descarta respostas tardias. A nova tentativa pede nova confirmacao; nunca dispara para os 34 livros pendentes de uma vez.
- Resultado com ISBN de outra obra, edicao diferente, fonte inexistente ou pagina sem evidencia e rejeitado/marcado para revisao, nao aplicado; se a busca so encontrar fontes contraditorias, pode terminar sem nenhuma sugestao valida.
- Aceitar apenas um campo aprovado altera somente esse campo na versao mais recente do livro; nenhum progresso, anotacao, status ou ordem da fila se perde. O resultado nao e salvo sem confirmacao de aplicacao.
- Testes com provedores/fontes mockados cobrem consentimento, teto, erro/429, campos divergentes, respostas tardias, salvamento concorrente e ausencia de fonte. Antes da entrega, executar `npm test`, `npm run build` e, se o core compartilhado mudar, `cd mobile && npx tsc --noEmit`.

## Decisoes e riscos a validar depois das prioridades 1 a 5

- Escolher fontes autorizadas e avaliar cobertura para livros brasileiros/edicoes independentes; o LLM nao compensa a ausencia de fontes.
- Definir modelo/precos vigentes, estimador, politica de teto por provedor e mensagem de privacidade; chave de scan configurada nao equivale a consentimento para esta pesquisa.
- Definir se a acao aparece apenas para livros pendentes de enriquecimento ou tambem para registros com dados potencialmente errados. Em ambos os casos, a chamada e individual e opt-in.
