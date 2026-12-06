# Feature: Ditar texto de citacoes

## Objetivo

Adicionar uma alternativa ao teclado para criar ou editar citacoes: falar o trecho e revisar a transcricao antes de salvar.

## Estado atual

- `src/components/quotes/CitacoesModal.tsx` oferece um `textarea` e campo de pagina na tela de edicao, e salva por `saveQuoteToBook` (`src/core/business/quotes.ts`).
- Texto nao pode ficar vazio e a pagina deve ser maior que zero. Edicao preserva `id` e `ts`; exclusao usa tombstones. Essas regras nao mudam.

## Experiencia proposta

- Adicionar botao "Ditar citacao" perto do `textarea` do caderno. Clique/tap inicia reconhecimento quando o navegador suporta; o botao alterna para "Parar", com indicador visual de escuta e texto de status acessivel.
- Idioma padrao `pt-BR`; inserir apenas resultados finais na posicao escolhida do texto (ou ao fim se a selecao nao estiver disponivel), com separacao apropriada, sem repetir resultados parciais. A pessoa pode corrigir o texto e informar a pagina manualmente antes de salvar.
- Nao iniciar microfone automaticamente; pedir permissao somente por gesto da pessoa. Ao parar, cancelar, fechar o modal ou trocar de livro, encerrar captura e descartar resultados tardios. Nao salvar automaticamente a transcricao.
- Se API nao existir, permissao for negada ou houver erro, manter digitacao normal e exibir mensagem clara. Nao sugerir que voz funcione offline: alguns navegadores enviam audio para o provedor de reconhecimento.

## Caminho tecnico

1. Criar hook/adaptador de interface para reconhecimento de fala do browser (`SpeechRecognition`/`webkitSpeechRecognition` quando disponivel); proteger uso de `window` para nao quebrar testes/SSR. Desligar listeners e `stop`/`abort` no cleanup.
2. Conectar apenas ao `editText` de `CitacoesModal`, sem novo formato de `Citacao` e sem mudar a ordenacao por pagina, animacao ou som opcional. Atualizar o `textarea` controlado com resultados finais; permitir ditado adicional ao editar texto existente.
3. Validar suporte real por navegador/PWA e comportamento ao perder permissao/foco. Nao adicionar dependencia paga nem API key; se suporte for insuficiente para o publico-alvo, documentar fallback e avaliar solucao alternativa separadamente.
4. Nao registrar audio nem transcricao bruta em logs/Drive. Somente texto confirmado pelo botao Salvar segue o fluxo normal de persistencia/sync.

## Criterios de aceite

- Em navegador compativel, ativar ditado preenche o campo sem apagar texto existente nem duplicar resultados parciais; texto pode ser editado e so e salvo com pagina valida apos confirmar.
- Parar ou fechar impede que resultados atrasados alterem outra citacao/livro; nenhum audio e persistido.
- Em navegador sem suporte ou com permissao negada, o campo de digitacao e os botoes de salvar/cancelar continuam funcionais.
- Edicao por voz preserva `id`/`ts`; exclusao e ordenacao por pagina seguem iguais.
- Testes com API mockada cobrem resultado final, erro, cleanup e salvamento manual; `npm test` e `npm run build` passam. Teste manual em navegador/PWA alvo confirma permissao e fallback.
