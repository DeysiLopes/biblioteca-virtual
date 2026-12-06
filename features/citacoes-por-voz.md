# Feature: Ditar citacoes com sugestoes gramaticais

## Objetivo

Adicionar uma alternativa ao teclado para criar ou editar citacoes: falar o trecho e revisar a transcricao, com sugestoes gramaticais durante a escrita antes de salvar. Esta tela consome a mesma capacidade compartilhada de `features/ditado-correcao-compartilhados.md` usada pelo Diario; nao implementa regras proprias de reconhecimento ou correcao.

## Estado atual

- `src/components/quotes/CitacoesModal.tsx` oferece um `textarea` e campo de pagina na tela de edicao, e salva por `saveQuoteToBook` (`src/core/business/quotes.ts`).
- Texto nao pode ficar vazio e a pagina deve ser maior que zero. Edicao preserva `id` e `ts`; exclusao usa tombstones. Essas regras nao mudam.

## Experiencia proposta

- Adicionar botao "Ditar citacao" perto do `textarea` do caderno. Clique/tap inicia reconhecimento quando o navegador suporta; o botao alterna para "Parar", com indicador visual de escuta e texto de status acessivel.
- Idioma padrao `pt-BR`; inserir apenas resultados finais na posicao escolhida do texto (ou ao fim se a selecao nao estiver disponivel), com separacao apropriada, sem repetir resultados parciais. Mostrar sugestoes gramaticais em tempo real para trechos finalizados, tambem durante digitacao; a pessoa aceita ou ignora cada uma. Citacoes podem ser transcricoes literais: nunca corrigir automaticamente a redacao do livro. A pagina continua manual e obrigatoria.
- Nao iniciar microfone automaticamente; pedir permissao somente por gesto da pessoa. Ao parar, cancelar, fechar o modal ou trocar de livro, encerrar captura e descartar resultados tardios. Nao salvar automaticamente a transcricao.
- Se API nao existir, permissao for negada ou houver erro, manter digitacao normal e exibir mensagem clara. Nao sugerir que voz funcione offline: alguns navegadores enviam audio para o provedor de reconhecimento.

## Caminho tecnico

1. Usar a camada de regras do core e o adaptador web descritos em `features/ditado-correcao-compartilhados.md`; nao duplicar deduplicacao de resultados, controle de revisoes nem aplicacao de sugestoes no componente.
2. Conectar o editor compartilhado apenas ao `editText` de `CitacoesModal`, sem novo formato de `Citacao` e sem mudar a ordenacao por pagina, animacao ou som opcional. Permitir ditado adicional ao editar texto existente.
3. Validar suporte real por navegador/PWA, permissao e comportamento ao perder foco. O verificador escolhido para gramatica pt-BR e o LanguageTool Core auto-hospedado (`features/pesquisa-verificador-gramatical-pt-br.md`); exige servidor separado e consentimento para enviar texto. Nao usar API publica gratuita nem reaproveitar chave de LLM do scan. Se nao houver instancia validada, informar que ditado sozinho nao conclui esta feature.
4. Nao registrar audio, transcricao parcial nem sugestoes em logs/Drive. Somente texto confirmado pelo botao Salvar segue o fluxo normal de persistencia/sync.

## Criterios de aceite

- Em navegador compativel, ativar ditado preenche o campo sem apagar texto existente nem duplicar resultados parciais; texto pode ser editado e so e salvo com pagina valida apos confirmar.
- Ao finalizar um trecho com erro coberto pelo verificador, uma sugestao aparece durante a escrita; aceitar altera so o trecho correspondente e ignorar mantem a citacao literal. Sugestoes antigas nao sobrescrevem edicoes posteriores.
- Parar ou fechar impede que resultados atrasados alterem outra citacao/livro; nenhum audio e persistido.
- Em navegador sem suporte ou com permissao negada, o campo de digitacao e os botoes de salvar/cancelar continuam funcionais.
- Edicao por voz preserva `id`/`ts`; exclusao e ordenacao por pagina seguem iguais.
- Testes com API mockada cobrem resultado final, erro, cleanup e salvamento manual; `npm test` e `npm run build` passam. Teste manual em navegador/PWA alvo confirma permissao e fallback.
