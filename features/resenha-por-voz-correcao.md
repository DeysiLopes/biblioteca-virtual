# Feature: Ditar resenhas com sugestoes gramaticais durante a escrita

## Objetivo

Permitir escrever e editar a resenha pessoal de um livro por voz, com sugestoes de correcao gramatical em pt-BR enquanto o texto e produzido. A pessoa decide quais sugestoes aplicar antes de salvar. O Diario consome a mesma capacidade do core que o editor de Citacoes, especificada em `features/ditado-correcao-compartilhados.md`.

## Requisitos essenciais

- Ditado e digitacao convivem no mesmo caderno. Reconhecimento de voz nao substitui edicao manual e nao salva automaticamente.
- "Correcao em tempo real" significa analisar trechos **finalizados** pelo reconhecimento ou pausas de digitacao e exibir sugestoes no caderno sem bloquear a escrita. Nao modificar palavras enquanto a pessoa ainda fala nem trocar todo o texto silenciosamente.
- Preservar a voz, opiniao e nomes proprios da pessoa. Cada sugestao mostra trecho original e substituicao; aceitar/ignorar individualmente. O texto salvo e somente o que estiver visivel no editor ao confirmar Salvar.
- Nao enviar texto da resenha a um servico externo de gramatica sem informar a pessoa e obter uma escolha explicita. Informar tambem que o reconhecimento de voz do navegador pode processar audio remotamente, mesmo sem integracao de gramatica. O LLM do scan de reels continua sendo a funcionalidade principal do app; nao alterar, desativar ou reaproveitar automaticamente sua chave/configuracao para correcao de resenhas.

## Estado atual

- `src/components/review/ReviewNotebook.tsx` contem o `textarea` controlado por `reviewText`, o marcador `resenhaSpoilers`, o som opcional e os botoes de salvar/fechar.
- O mesmo caderno e usado no fluxo Diario -> capa -> contracapa -> caderno (`src/pages/DiaryPage.tsx`) e na rota `/caderno/:livroId` (`src/pages/ReviewPage.tsx`). Salvar/fechar no Diario volta a contracapa; so fechar a contracapa retorna ao Diario.
- `Book.resenha` e `Book.resenhaSpoilers` sao dados pessoais persistidos via `useLibrary`/`syncManager`. Resenhas externas em `features/resenhas-externas-sem-spoilers.md` sao outra funcionalidade e nao entram neste editor.

## Experiencia proposta

- Incluir "Ditar resenha" ao lado do editor; ao iniciar por toque/clique, mostrar estado "Ouvindo" e opcao "Parar". Idioma padrao pt-BR. Mostrar transcricao provisoria separada do texto confirmado e inserir apenas resultados finais, sem duplicar palavras ao receber eventos repetidos.
- Enquanto a pessoa dita ou digita, mostrar sugestoes gramaticais para o ultimo trecho estabilizado (por exemplo, apos pausa breve ou fim de frase). Aplicar somente a sugestao selecionada; manter a escrita liberada enquanto a verificacao ocorre.
- Se o texto mudar antes da resposta, descartar sugestoes antigas; ao trocar de livro, fechar o caderno ou desligar o ditado, interromper a captura e ignorar resultados tardios.
- Permitir editar e corrigir manualmente com ou sem microfone. Quando navegador nao suportar reconhecimento ou a permissao for negada, informar a limitacao e manter o caderno inteiramente funcional.
- Se a verificacao gramatical estiver indisponivel, indicar "Sugestoes indisponiveis" sem impedir ditado, revisao manual e salvamento; nao anunciar `spellcheck` do browser como garantia de correcao gramatical.

## Caminho tecnico

1. Usar as regras compartilhadas de ditado **e correcao gramatical** em `src/core/business/` e o adaptador web de microfone descritos em `features/ditado-correcao-compartilhados.md`. Nao implementar regras paralelas de sugestao dentro do caderno.
2. Conectar o ditado ao `ReviewNotebook`, nao as paginas que o abrem. Usar referencia de livro/sessao e cleanup no fechamento/desmontagem; inserir texto final sem sobrescrever a resenha existente e controlar a posicao do cursor.
3. Usar o verificador compartilhado com entrada `texto + idioma` e saida `intervalo + sugestao + motivo`. Enviar apenas trechos estabilizados, com debounce/cancelamento e numero de revisao para descartar respostas fora de ordem. Aplicar a correcao por intervalo **somente se o texto-base ainda for o mesmo**.
4. Usar o LanguageTool Core auto-hospedado indicado em `features/ditado-correcao-compartilhados.md` e `features/pesquisa-verificador-gramatical-pt-br.md`. A instancia Java requer servidor separado do PWA; validar qualidade pt-BR, consentimento, privacidade, CORS, limites e custo antes de integrar. `spellcheck` nativo pode complementar, mas nao comprova o requisito de gramatica. Permitir desligar a verificacao.
5. Nao armazenar audio, texto provisorio nem sugestoes em Drive/logs. Salvar somente `resenha` e `resenhaSpoilers` pelo fluxo atual; nao tocar em citacoes, progresso, diario ou na resenha externa.

## Criterios de aceite

- Na tela do Diario e na rota `/caderno/:livroId`, ditar acrescenta trechos finais a resenha existente sem duplicacoes; digitacao e edicao continuam disponiveis.
- Ao estabilizar um trecho com erro gramatical coberto pelo verificador escolhido, uma sugestao aparece durante a edicao com original/substituicao; aceitar altera so o trecho correspondente, ignorar nao altera o texto. Resultado atrasado de um texto anterior nao modifica a versao atual.
- Nenhuma correcao e aplicada automaticamente enquanto a pessoa fala. Somente Salvar persiste o texto revisado e a opcao de spoilers; fechar ou salvar no Diario preserva a navegacao capa -> contracapa -> caderno -> contracapa.
- Sem microfone, permissao ou verificador gramatical, o editor permite digitar e salvar normalmente e explica qual recurso esta indisponivel.
- Se a verificacao depender de rede, o texto nao e enviado sem escolha explicita; recusa ou perda de conexao nao impede o ditado suportado pelo navegador nem o salvamento.
- Testes mockados cobrem texto parcial/final, sugestao aceita/ignorada, resposta fora de ordem, cleanup e retorno ao Diario; `npm test -- src/test/diary-review.test.tsx`, `npm test` e `npm run build` passam, alem de teste manual de microfone em navegador/PWA alvo.

## Decisao antes de implementar

- Verificador definido: LanguageTool Core auto-hospedado. Falta validar qualidade pt-BR, definir servidor HTTPS e consentimento para verificacao remota de resenhas. Sem instancia validada, entregar ditado + edicao manual como etapa separada, mas **nao** marcar a correcao gramatical em tempo real como concluida.
