# Feature compartilhada: Ditado e correcao gramatical em tempo real

## Objetivo e alcance

Oferecer uma unica capacidade reutilizavel de ditado em pt-BR com sugestoes gramaticais durante a escrita, consumida pelo caderno de resenhas no Diario e pelo editor de Citacoes. A regra de processamento do texto pertence ao core; as telas sao apenas clientes dessa capacidade. Ver `features/resenha-por-voz-correcao.md` e `features/citacoes-por-voz.md` para os fluxos especificos.

## Regras obrigatorias

- Nao implementar regras independentes de transcricao, deduplicacao ou correcao em `ReviewNotebook` e `CitacoesModal`. Ambas as telas devem usar o mesmo modulo do core para organizar trechos finais, solicitar sugestoes e aceitar/ignorar correcoes.
- "Em tempo real" significa sugerir correcoes enquanto a pessoa escreve/dita, apos a finalizacao de trechos ou breve pausa; nao alterar automaticamente o texto nem interromper a captura. A pessoa pode sempre editar manualmente e salva apenas com confirmacao.
- Em citacoes, especialmente, correcoes podem mudar a redacao literal do livro: mostrar original e sugestao e exigir aceite individual. Nunca reescrever uma citacao automaticamente.
- Microfone so liga por gesto da pessoa; resultados tardios de outro livro, editor ou versao do texto nao podem ser aplicados. Falha da verificacao gramatical nao bloqueia escrita, ditado disponivel ou salvamento.
- Nao reutilizar a chave de LLM do scan de reels, nem modificar seu funcionamento. Nao enviar audio/texto para um servico de gramatica sem informar a pessoa e obter sua escolha explicita; avisar que o reconhecimento do navegador pode processar audio remotamente.

## Fronteiras tecnicas

1. `src/core/business/` contem tipos e funcoes testaveis sem DOM: estado de revisao do texto, acumulacao de trechos finais sem duplicatas, selecao de trecho estabilizado, contrato de sugestoes (`intervalo`, `original`, `substituicao`, `motivo`) e aplicacao de sugestao apenas se a revisao/texto-base ainda corresponder. A mesma regra serve para resenha e citacao; nao inclui validacao de pagina ou spoiler.
2. O core define a interface do verificador gramatical (`check(text, language, signal)`), mas `SpeechRecognition`/`webkitSpeechRecognition`, permissao de microfone e ciclo de vida do browser ficam num hook/adaptador web compartilhado em `src/hooks/` (ou camada equivalente), nunca em funcoes puras do core. Adaptador de rede do verificador fica separado do dominio. Se reutilizado em `mobile/`, criar adapter apropriado para Expo sem importar APIs de navegador.
3. O orquestrador compartilhado em `src/core/business/`, com relogio e verificador injetaveis para teste, controla debounce, cancelamento e geracao/revisao por editor; descarta respostas fora de ordem. O hook web encerra o microfone quando a tela fecha. Cada tela mantem seu proprio texto controlado e usa os metodos compartilhados, sem compartilhar estado entre livros ou modais.
4. Usar **somente LanguageTool Core auto-hospedado** como verificador gramatical, via adaptador HTTP separado e `POST /v2/check` (`language=pt-BR`). Em falha (timeout, rede, 5xx/429), pausar verificacoes por um intervalo e informar que as sugestoes estao indisponiveis, sem trocar de provedor; ver `features/pesquisa-verificador-gramatical-pt-br.md`. Nao usar a API publica gratuita: ela proibe requisicoes automatizadas. `spellcheck` nativo nao substitui gramatica. Sem servidor validado, entregar ditado separadamente, sem declarar a feature completa pronta.
5. Persistencia continua nos fluxos existentes: resenha em `book.resenha`/`resenhaSpoilers`, citacao via `saveQuoteToBook`. Nao persistir audio, hipoteses parciais de reconhecimento nem sugestoes; o texto final so vai ao Drive apos salvar.

## Criterios de aceite compartilhados

- Diario/resenha e Citacoes usam o mesmo processamento do core: resultado parcial nao entra no texto salvo; resultado final entra uma vez; sugestoes aparecem para trechos estabilizados em ambas as telas.
- Aceitar uma sugestao altera apenas o intervalo ainda valido; ignorar preserva o texto. Uma resposta atrasada apos edicao, troca de livro ou fechamento nao altera o editor seguinte.
- Desligar a gramatica, negar permissao de microfone ou ficar offline mantem digitacao e salvamento operantes, com aviso do recurso indisponivel. Nada e salvo automaticamente.
- Se o LanguageTool falhar ou estiver indisponivel, nao chamar outro verificador: informar a indisponibilidade, manter o texto intacto e permitir editar/salvar sem aplicar resposta tardia.
- O core tem testes unitarios com transcricoes/sugestoes mockadas; testes de integracao verificam as duas telas e o fluxo Diario -> contracapa; `npm test` e `npm run build` passam.

## Decisao e dependencias pendentes

- Escolha tecnica confirmada: somente LanguageTool Core auto-hospedado, documentado em `features/pesquisa-verificador-gramatical-pt-br.md`. Pendem validacao pt-BR, hospedagem Java/HTTPS fora do Cloudflare Pages e consentimento para enviar texto a instancia. Nenhum endpoint remoto existe no app hoje; sem ele, nao declarar a correcao em tempo real pronta.

## Estado da implementacao (dez/2025)

Entregue: core compartilhado `src/core/business/dictation.ts` (acumulo de finais sem duplicata, parcial nunca compromete, contrato de sugestao com intervalo/original/substituicao/motivo, aplicacao validada, orquestrador com debounce+revisao+pausa em falha); adaptador `language-tool.ts` (`POST /v2/check`, endpoint via `meta` `ltEndpoint` ou `VITE_LT_ENDPOINT`, nunca a API publica); hook web `useDictation` (SpeechRecognition, mic por gesto, morre com a tela); `VoiceAssistant` compartilhado plugado no `ReviewNotebook` e no `CitacoesModal`. Ditado funciona onde o navegador oferece reconhecimento. **Pendente**: provisionar a instancia LanguageTool HTTPS e configurar `ltEndpoint` — ate la a UI mostra "Sugestoes gramaticais indisponiveis" e a correcao em tempo real fica declarada como dependente de infra, nao pronta.
