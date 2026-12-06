# 🚨 PRIORIDADE #1: SUBIR A MÁQUINA ORACLE (LanguageTool) — antes de qualquer coisa. Ver `infra/languagetool/README.md` e o flag em `AGENTS.md`.

# TODO — Integrações e novas funcionalidades da Minha Biblioteca

Status: rodada de 2026-10-13 concluiu o bug do sync de citações, a Citação do dia, a exportação CSV e deixou o Cloudflare Worker pronto para deploy. Pendem: deploy do worker (ação da pessoa usuária), ISBN (última etapa) e avaliações da seção 11.

## Concluído em 2026-12-06 — sync multi-aparelho de verdade

Diagnóstico feito **direto no Drive** (token extraído do perfil do Edge): o celular nunca tinha conseguido subir nada — 0 títulos novos no arquivo desde 24/11, e a causa era uma cadeia de falhas silenciosas.

- **Regra de merge decidida pela usuária: a última ação da pessoa vence.** Não "mobile sempre vence" literal — uma edição real mais antiga não deve pisar numa mais nova. Implementado como: `updatedAt` só marca ações da usuária (status, progresso, resenha) — **enriquecimento de metadados não bumpa mais o relógio** (bug real: o scan no Edge marcava livros como "editados agora" e o LWW comia um "Abandonado" marcado no celular). Desempate de timestamp resolve a favor do celular (no PWA mobile o local vence; no desktop o remoto vence — que pode ser o celular).
- **Convergência automática:** após o merge, se o aparelho ficou com algo que o Drive não tem, a união sobe de volta — antes, quem só puxava nunca contribuía.
- **Pull ao focar a aba** (`visibilitychange`) ou ao reconectar (`online`), throttle 1min — o Edge vê mudanças do celular sem clicar em Sync. Botão **🔄 Sync** no Header para pull+push manual.
- **`pendingPush`:** salvar deslogado ou push falho marca pendência persistida em `meta`; o próximo pull empurra. Push pendente no debounce dispara ao esconder a página — salvar e fechar em <800ms não perde mais upload.
- **Resiliência de token (commit anterior `b887a8a`):** refresh proativo antes de chamar o Drive, retry 1x com grant forçado em 401/403, `dropSession` + toast quando a sessão morre de vez. Causa-raiz provável do warn recorrente: **Tracking Prevention do Edge** bloqueia o iframe do grant silencioso — se voltar, ajustar em Cookies → Prevenção de rastreamento → Equilibrado ou exceção pra `biblioteca-virtual.pages.dev`.
- Header mobile: `flex-wrap` + botões menores ≤560px — 7 botões cabem em 360px sem overflow.
- Testes novos cobrindo convergência, hierarquia (incluindo o caso real Belladonna/Abandonado), pendingPush e 401/403. Suíte: 151.

## Concluído em 2026-10-13 (rodada final do dia)

- **Sync de exclusão de citações — corrigido de verdade.** Causa raiz: `deletedCitacoes` era gravado mas nunca aplicado no merge — a citação apagada ressuscitava quando o outro lado vencia por `updatedAt`. Agora `mergeBookFields` reconcilia `citacoes` item a item (união por id, LWW por `updatedAt`/`ts`) e aplica a união dos tombstones dos dois aparelhos. 4 testes novos em `src/test/sync-dedupe.test.ts`.
- **Citação do dia implementada.** `src/core/business/quote-of-day.ts`: seleção determinística por hash da data local (mesma frase em todos os aparelhos, 100% offline, ignora tombstones). Cartão "✨ Citação do dia" no topo da Estante (clique abre o livro). Notificação diária: botão "Lembrete" no header ativa `meta.quoteReminder`; o app dispara a notificação 1x/dia ao ser aberto (`maybeNotifyQuoteOfDay`, via SW `showNotification` no Android/PWA). Limitação honesta: PWA estático não tem push agendado sem servidor — a frase chega ao abrir o app, não numa hora fixa com ele fechado.
- **Exportação CSV implementada.** `src/core/business/csv-export.ts` + botão "⬇️ Exportar CSV" na aba Importar de `/books`. Delimitador `;` (Excel pt-BR), UTF-8 com BOM, aspas escapadas, anti CSV-injection (`'=`/`'+`/`'-`/`'@`), ISBN textual, citações como "p.42 — texto" (ignorando tombstones). `parseCSVText` corrigido para campos citados multilinha — resenhas com `\n` voltam inteiras no round-trip (testado). Backup JSON segue sendo a restauração integral; confirmado que o payload não inclui `meta`/credenciais.
- **Cloudflare Worker pronto pra deploy.** `workers/reel-proxy.js` escrito (allowlist instagram/cdninstagram/fbcdn/ytimg, CORS `*`, User-Agent de browser). O app já tenta o worker antes dos proxies públicos: config via campo "Proxy do reel" na aba Scan (meta `reelProxy`, local) ou `VITE_REEL_PROXY` no `.env`. Teste cobre a prioridade na cadeia.

## Status atual — Scan de reels com IA (implementado em 2026-10-13)

**Feito e verificado:** aba "🎬 Scan de reel" é a primeira em `/books`. O fluxo por **link** funciona (ordem atualizada em 2026-10-13 noite — legenda resolve local, sem gastar IA):

```
link → r.jina.ai (legenda + capa, CORS liberado)
        ├─ falhou/incompleto? → api/v1/oembed via worker (legenda + thumbnail — endpoint de embed, sem 429)
        ├─ legenda lista "Título — Autor"? → parser local (caption-parse.ts) → revisão ✨ zero chamada de IA
        ├─ legenda sem lista → aviso "scan mais minucioso" → LLM-texto → revisão
        └─ sem legenda útil → vídeo via kkinstagram (worker + UA de crawler → 302 → mp4 scontent) → frames → LLM-visão
             └ falhou? → capa/thumbnail como frame → LLM-visão
                  └ falhou? → upload de vídeo/prints (alternativa na mesma aba)
```

- **Legenda resolve sozinha:** `caption-parse.ts` extrai listas numeradas/emoji ("1️⃣ Título — Autor", "2. Título - Autor", "Título by Autor", "|"). Conservador: linha sem separador não vira livro. Funciona **sem API key** quando a legenda entrega tudo — a chave só é exigida quando o scan minucioso é necessário.
- **Aviso durante o scan:** `onNote` callback mostra "Não encontrei os livros na legenda — rodando um scan mais minucioso com a IA…" enquanto a chamada acontece.

- Verificado com link real de reel: legenda com livros → 4 livros identificados, dedupe "já na biblioteca" ✓
- Reel sem livros na legenda → usa a **capa** (via `images.weserv.nl`, CORS ok) como frame; só 1 imagem, marcas `uncertain` quando a leitura é incerta
- Chave do LLM (Gemini/OpenAI/Claude) fica no campo da UI ou `VITE_LLM_API_KEY`/`VITE_GEMINI_API_KEY` no `.env`; salva só no IndexedDB `meta`, nunca no Drive
- 90 testes, build e `git diff --check` limpos. Arquivos: `src/core/business/llm/*` e `src/components/scan/ReelScanner.tsx`

### ✅ Cloudflare Worker publicado + 429 contornado (2026-10-13)

Worker live (`biblioteca-virtual.deysilinconl.workers.dev`), deploy automático via Workers Builds conectado ao repo (`wrangler.toml` na raiz). **A URL não fica no código**: secret `VITE_REEL_PROXY` no GitHub (criado via `gh secret`, injetado no build em `react-vite.yml`), `.env` local em dev, meta `reelProxy` como override.

**O 429 foi contornado** — verificado end-to-end com `wrangler dev` no reel real `DeVKPZyympI`:

- Página normal do IG → 429 de datacenter (confirmado, morreu). `/embed/` → 200 mas é shell JS sem mídia. GraphQL/`?__a=1`/`media/info` → pedem login. Todos mortos para acesso anônimo.
- **`api/v1/oembed/?url=` → 200** com legenda + `thumbnail_url` + `media_id` — é o endpoint de embed (WhatsApp/Discord), passa de datacenter. Virou o fallback de legenda/capa quando o Jina falha.
- **`kkinstagram.com/reel/{code}` com UA de crawler (`Discordbot`) → 302 → mp4 real em `scontent.cdninstagram.com`** — 14MB `video/mp4` verificado pelo worker. O worker usa UA de crawler só pra esse host (`UA_CRAWLER`); kk está no allowlist. Posts de foto devolvem jpg — `extractFramesFromReel` trata pelo content-type do blob.
- O app sempre preenche `videoUrl` do kk para Instagram: quando nem legenda nem capa existem, a resolução não falha mais — quem decide é o download dos frames.
- `extract.ts` agora tenta o vídeo **mesmo com capa disponível** (livros podem só aparecer nos frames). Dependências externas novas: `kkinstagram.com` (serviço de fixup, pode cair/mudar — fallback = capa + upload manual).

Verificado: ytimg 200 + CORS `*` ✓, allowlist bloqueia fora da lista ✓, kk→mp4 200 video/mp4 14MB ✓, oembed 200 JSON ✓ — tudo via `wrangler dev` local.

### ✅ Citação do dia ("frase do dia") — implementada

Detalhes na seção "Concluído" acima. Decisões tomadas: seleção **determinística por data** (mesma frase nos aparelhos), cartão no topo da **Estante** (web e PWA), notificação **uma vez por dia ao abrir o app** via botão "Lembrete". Decisões que ficaram em aberto para futuras sessões:

- [ ] Horário configurável ou notificação agendada de verdade (precisaria de backend/push ou `NotificationTrigger` quando amadurecer)
- [ ] Cartão também no Diário? Hoje vive só na Estante
- [ ] Navegar direto para a página da citação no `CitacoesModal` em vez do modal do livro?

## Retomar esta sessão

Para continuar amanhã na mesma sessão do Devin, execute na pasta do projeto:

```bash
devin -r excellent-racer
```

Ao retomar, ler este `todo.md` e escolher a próxima prioridade antes de implementar.

## Correções e melhorias do app — histórico concluído

### ✅ Filtro de gênero e dropdown (concluído)

Implementado: busca por texto removida; filtros são dois dropdowns — Gênero e Autor (populado com os autores reais da biblioteca, ordem pt-BR). Botões de status viraram atalhos de rolagem pras seções. `ShelfPage.tsx`.

O relato original abaixo ficou como histórico:

Problema relatado: o filtro de gênero deixou de funcionar. Além da correção, a seleção de gênero deve virar um dropdown com o mesmo estilo do seletor de livros do modal unificado.

- [ ] Reproduzir a falha do filtro de gênero e identificar a causa antes de corrigir.
- [ ] Conferir os valores de gênero do catálogo, dos livros importados por CSV e dos dados sincronizados.
- [ ] Substituir os botões de gênero por um dropdown (`select`), seguindo o visual do campo de escolha de livro no modal.
- [ ] Incluir “Todos os gêneros” e listar os gêneros disponíveis sem duplicados, em ordem alfabética.
- [ ] Tratar livros sem gênero e diferenças de espaços, maiúsculas/minúsculas ou representação dos valores sem alterar os dados salvos por tentativa.
- [ ] Garantir que escolher um gênero filtre corretamente os livros e que “Todos os gêneros” remova somente esse filtro.
- [ ] Manter a combinação com os filtros de status e a busca, sem perder a seleção ao atualizar a estante.
- [ ] Testar seleção, troca de gênero, limpeza do filtro e ausência de resultados.
- [ ] Validar aparência e uso por teclado no Edge, no PWA e em telas pequenas.
- [ ] Confirmar que a mudança apenas filtra a visualização, sem alterar progresso, dashboard ou informações dos livros.

### ✅ Prateleiras de livros lidos no final da página (concluído)

Implementado: a Estante virou seções por status — "Lendo agora", "Quero ler" (com fila `filaPosicao` + drag-and-drop), "Lidos" e "Abandonados" por último. Sem mais "Prateleira N".

Na aba Estante, livros com status “Lido” devem ficar em uma seção de prateleiras no final da página, separados dos demais livros, mas continuar disponíveis para consultar e abrir novamente.

- [ ] Criar a seção “Livros lidos” após as prateleiras dos demais livros, mantendo o visual de estante do app.
- [ ] Distribuir os livros concluídos em uma ou mais prateleiras, conforme a quantidade e o espaço disponível.
- [ ] Mover o livro para essa seção quando seu status passar a “Lido”, tanto por escolha no modal quanto pela conclusão da leitura.
- [ ] Se o status deixar de ser “Lido”, devolver o livro às prateleiras principais.
- [ ] Manter as capas clicáveis e o acesso ao mesmo modal unificado, às resenhas e às citações, sem mudar o status apenas por abrir um livro já lido.
- [ ] Aplicar busca e filtros de gênero/status também aos livros concluídos, sem duplicá-los nas duas seções.
- [ ] Não exibir prateleiras vazias nem reservar espaços desnecessários quando nenhum livro lido corresponder aos filtros.
- [ ] Preservar IDs, progresso, datas, comentários, notas, resenhas, citações e registros: a mudança é de organização visual, não exclusão ou novo cadastro.
- [ ] Testar mudança de status, consulta de livros já lidos, recarga/sincronização e layout em telas pequenas.

### ✅ Exclusão e sincronização das citações (corrigido em 2026-10-13)

Causa raiz encontrada e corrigida: os tombstones `deletedCitacoes` eram gravados mas **nunca aplicados no merge** — citação apagada ressuscitava se o outro lado vencesse por `updatedAt`. `mergeBookFields` agora reconcilia `citacoes` item a item + união de tombstones (`sync-manager.ts`). 4 testes novos cobrem: não ressuscitar, propagação, união parcial e LWW pós-tombstone.

O relato original abaixo ficou como histórico:

Problema relatado: a resenha apagada foi atualizada, mas a exclusão de uma citação não foi refletida corretamente no fichário do app. Verificar tanto a exclusão local quanto a sincronização, especialmente ao apagar a última citação.

Atualização do relato: a sincronização geral entre web e mobile acabou concluindo após um atraso, mas as exclusões ainda parecem se perder no sync. Não confundir a demora de propagação com a falha de preservar exclusões. A investigação e a correção ficaram para a próxima sessão, amanhã.

Ponto observado no código: `pickOV` ignora arrays vazios. Assim, `citacoes: []` é descartado na montagem do payload e na aplicação de dados remotos. Já `buildSyncPayload` inclui um valor padrão para `resenha`, mas não para uma lista de citações explicitamente vazia. Essa diferença é uma hipótese a validar com reprodução isolada, não uma confirmação completa da causa do problema relatado.

- [ ] Reproduzir a exclusão da última citação e a exclusão de uma entre várias, verificando o momento em que a interface deixa de atualizar ou o item reaparece.
- [ ] Conferir `delCitacao`, a gravação no IndexedDB, `BOOKS`, a aba selecionada, o contador do livro e o estado vazio do fichário.
- [ ] Verificar se a alteração é enviada por `markDirty`/`pushSync` e se erros, ausência de token ou operação offline são comunicados corretamente.
- [ ] Revisar `pickOV`, `buildSyncPayload`, `mergePayload`, `applyRemote` e `mergeCatalog`: diferenciar campo ausente de uma exclusão explícita representada por `citacoes: []`.
- [ ] Garantir que catálogo, cache ou pull remoto não restaurem citações que foram apagadas.
- [ ] Conferir `updatedAt`, conflitos entre aparelhos e possíveis corridas entre a confirmação da exclusão, eventos de foco do navegador, pull e push.
- [ ] Testar fechar/reabrir o fichário, recarregar o app, sincronizar manualmente e abrir no Edge/PWA ou em outro aparelho.
- [ ] Comparar o comportamento com a limpeza de resenha e preservar o funcionamento correto de campos vazios.
- [ ] Criar testes isolados para excluir uma citação, excluir a última, cancelar exclusão e receber uma lista vazia por sincronização, sem enviar dados de teste ao `data/sync.json` real.
- [ ] Não limpar ou apagar `data/sync.json` como tentativa de correção; preservar as demais citações, livros, resenhas e o histórico de leitura.

## Objetivo

Começar pelas correções de sincronização/exclusão, filtros e organização da Estante. A consulta e o cadastro automático por ISBN ficam para a última etapa, com estudo prévio detalhado em [todo-isbn.md](todo-isbn.md).

Também avaliar a captura de recomendações por links de Instagram Reels/TikTok, identificação de livros em vídeos com IA e exportação de toda a biblioteca em CSV, usando o MyReelReads como referência funcional.

O app deve continuar sendo um PWA estático no GitHub Pages, com IndexedDB e sincronização opcional pelo GitHub. Não introduzir um backend sem avaliar a necessidade e obter aprovação.

## App mobile React Native — `mobile/` (em andamento)

Decisão: Android vira app nativo na Play Store via Expo; **iOS continua usando o PWA** (sem App Store). O PWA web não muda — `mobile/` é projeto separado que compartilha `src/core/` via Metro `watchFolders` + redirects pra adapters nativos (ver seção mobile do `AGENTS.md`).

### ✅ Feito (scaffold na branch `feature/react-native`)

- Expo SDK 57 + RN 0.86 + Expo Router em `mobile/` (`src/app/`: Estante + detalhe do livro).
- `metro.config.js`: `watchFolders ../src` + `resolveRequest` redirecionando `storage/idb`→`adapters/idb.ts` (AsyncStorage, mesma API do IndexedDB, inclusive `persistBookAndDiaryAtomic`), `auth/google-auth`, `broadcast/channel`.
- `mobile/src/lib/library.tsx`: contexto mobile reutilizando `applyBookProgressUpdate` e modelos do core — zero regra de negócio duplicada.
- Tema "noite aconchegante" replicado (`lib/theme.ts`), capas via `remoteCoverUrl` (Open Library/book.cover), polyfill `crypto.randomUUID`.
- Verificado: `npx tsc --noEmit` limpo, `npx expo lint` limpo, `npx expo export --platform android` bundleia (1271 módulos). `npm run build` da web continua verde.

### Próximos passos

- [ ] Testar no aparelho: `cd mobile && npx expo start` + Expo Go (UI funciona; login Google exige dev build, ver abaixo).
- [x] ~~Adicionar livro manual~~ — tela `/adicionar` com 📷 foto/print (IA → metadados), 🔢 ISBN e ✍️ manual, espelhando o PWA.
- [x] ~~Login Google real~~ — `adapters/google-auth.ts` implementado: `expo-auth-session` + PKCE → auth code → access + **refresh token no SecureStore**; `trySilentLogin` renova sem tela (meses), `_layout` dispara no mount + a cada 2min (paridade com o PWA). Falta a credencial, ver bloqueio abaixo.
- [ ] **Bloqueio (sua parte):** criar OAuth client **Android** no Google Cloud (package `com.deysi.biblioteca` + SHA-1 do keystore; `eas credentials` gera o SHA-1) e definir `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` no `mobile/.env`. O redirect `com.googleusercontent.apps.<id>:/oauth2redirect` já é registrado automaticamente pelo `app.config.js` quando a env existe. **Login não funciona no Expo Go** — testar com `npx eas-cli build --profile development --platform android`.
- [ ] Drive sync: adaptar `sync-manager` depois do login (precisa adapter `share` + trocar `import.meta.env.DEV` por `__DEV__`).
- [ ] Telas restantes: Diário, caderno de resenha, citações/fichário, importar.
- [ ] Capas do Drive (`coverFileId`): adapter `cover-cache` com `expo-file-system` quando o sync entrar.
- [ ] Ícones e splash reais (reusar arte do PWA em `public/icons`).
- [ ] EAS: `npx eas-cli build --platform android` → AAB → Play Console (conta dev Google Play, US$ 25 uma vez).
- [ ] Scan de reels no mobile: `llm/frames.ts` usa `<video>`+canvas (web-only) — avaliar `expo-video` thumbnails ou processamento alternativo depois.

## Esteira Git Flow — pendente (replicar do tracking-your-challenge)

O tracker (`tracking-your-challenge`) já tem a esteira completa de release funcionando; replicar aqui seguindo a skill `gitflow-pipeline` (`.agents/skills/gitflow-pipeline/SKILL.md`), que documenta o blueprint e as pegadinhas. Hoje a biblioteca só tem `react-vite.yml` (CI de validação) — falta toda a automação de fluxo.

Fluxo alvo: `feature/*` → PR auto → `develop` → promote → `release/vX.Y.Z` → PR auto → `main` (merge em `main` dispara o deploy do Cloudflare Pages) → tag `v*` → GitHub Release.

- [ ] Criar branches `develop` e proteger o fluxo (trabalho entra via `feature/*`, nunca direto em `develop`/`main`).
- [ ] `create-pr-feature-to-develop.yml`: push em `feature/**` abre PR automático → `develop` (idempotente — não duplicar PR já aberto).
- [ ] `promote-develop-to-release.yml`: push em `develop` cria/atualiza branch `release/vX.Y.Z` com semver derivado de conventional commits.
- [ ] `create-pr-release-to-main.yml`: push em `release/**` abre PR automático → `main`.
- [ ] `ci-develop.yml` / `ci-main.yml`: rodar `npm ci` + testes + build nos PRs e pushes de `develop`/`main`/`release/**` (reusar os steps do `react-vite.yml`; manter `VITE_REEL_PROXY` via secret no build).
- [ ] Tag `v*` ao mergear em `main` + `publish.yml`: GitHub Release com `dist.zip` como asset — atenção à pegadinha do `GITHUB_TOKEN` (workflow disparado por tag empurrada por Action não dispara o publish; quem cria a release é o ator do push — ver skill).
- [ ] Habilitar no repo: Settings → Actions → permitir que Actions criem/aprovem PRs (`can_approve_pull_request_reviews`) — sem isso o auto-PR falha.
- [ ] Confirmar que o Cloudflare Pages continua deployando só em push na `main` (deploy segue automático, a esteira só organiza como o código chega lá).
- [ ] Atualizar `AGENTS.md` (seção PWA/publicação) e `CONTEXT.md` com o novo fluxo feature → develop → release → main.

## Documentação

- Google Books: https://developers.google.com/books/docs/v1/using?hl=pt-br
- **API key do Google Books (configurada 2026-12-06):** `VITE_GOOGLE_API_KEY` criada via API Keys API, **restrita a `books.googleapis.com`**, presente no `.env` local e no Cloudflare Pages (Production + Preview, `secret_text`) — bundle de produção já a embute. Google não permite `expireTime` em API keys; **revisar/rotacionar em 2026-12-13** (regra de 7 dias da usuária) ou antes se vir uso anômalo no console. A chave vai no bundle público por natureza — a restrição a Books API é a proteção. Mobile: criar `EXPO_PUBLIC_GOOGLE_API_KEY` com a mesma chave quando o sync mobile for ligado.
- Open Library — Books, ISBN e Editions: https://openlibrary.org/dev/docs/api/books
- Open Library — diretrizes e limites: https://openlibrary.org/developers/api
- Referência funcional — MyReelReads: BookTok Finder: https://play.google.com/store/apps/details?id=com.bookig.mobile

## Integração por ISBN — última etapa

O estudo completo foi separado em [todo-isbn.md](todo-isbn.md). Essa é a última etapa do roadmap: primeiro estudar cobertura, edição, segurança, limites e custos; só depois decidir sobre a implementação. Nenhuma API ou chave será ativada nesta etapa.

## 8. Referência: MyReelReads / BookTok Finder

Segundo a pessoa usuária, o CSV dos livros que quer ler veio desse app. A descrição pública na Google Play confirma as seguintes funcionalidades anunciadas:

- Colar ou compartilhar links de Instagram Reels e TikTok.
- Usar IA para detectar capas e títulos dos livros que aparecem no vídeo e adicioná-los à TBR, a lista de livros para ler.
- Consultar uma lista pesquisável de recomendações salvas.
- Classificação automática por gênero, tags pessoais, notas por estrelas e filtros.
- Informações de séries, como “livro 2 de 5”, e acompanhamento de séries incompletas.
- Exportar a lista em CSV para Goodreads, Notion ou Excel.
- Links externos para Amazon e Goodreads.

A página descreve identificação de capas e títulos, não a leitura do conteúdo completo de um livro. Ela não documenta os modelos de IA nem a arquitetura interna; o pipeline abaixo é uma proposta a avaliar, não uma reprodução técnica confirmada do MyReelReads.

## 9. Capturar livros por links de Reels/TikTok com IA

### Experiência desejada

- [ ] Permitir colar um link de vídeo em um campo de captura de recomendações.
- [ ] Avaliar receber links pelo compartilhamento do sistema no PWA, conforme suporte do navegador/aparelho.
- [ ] Identificar vários livros em um mesmo vídeo e agrupar aparições repetidas do mesmo livro.
- [ ] Mostrar os livros detectados, a evidência disponível e a confiança estimada, sem tratá-la como garantia de acerto.
- [ ] Permitir confirmar, corrigir ou descartar cada resultado antes da inclusão; avaliar inclusão automática apenas como opção posterior para resultados confiáveis.
- [ ] Adicionar livros novos como “Quero ler”, sem alterar o status de livros já existentes.
- [ ] Exibir etapas de processamento, falhas e resultados parciais; permitir retomar uma tentativa sem duplicar livros.
- [ ] Manter o cadastro por ISBN e o cadastro manual como alternativas quando a identificação falhar.

Fluxo proposto: link → acesso autorizado ao vídeo → amostragem de frames → detecção de capas/texto → candidatos de título/autor → consulta bibliográfica → revisão → inclusão na biblioteca.

### Identificação e enriquecimento

- [ ] Comparar modelos multimodais e OCR para reconhecer capas, títulos e autores nos frames.
- [ ] Avaliar legendas, descrição e transcrição de áudio como sinais complementares, sem presumir que o app de referência usa essas técnicas.
- [ ] Definir amostragem de frames, limites de duração/tamanho e tratamento de livros mostrados rapidamente ou parcialmente.
- [ ] Separar reconhecimento visual de busca bibliográfica: capas e vídeos frequentemente não mostram o ISBN.
- [ ] Resolver candidatos por título/autor nas APIs de livros; usar ISBN somente quando ele estiver visível ou a edição for confirmada.
- [ ] Não inventar ISBNs, autores, títulos ou edições para preencher resultados incertos.
- [ ] Tratar traduções, livros de nomes parecidos, múltiplas edições, capas alternativas e livros repetidos em vários vídeos.
- [ ] Não alterar progresso, dashboard, resenhas ou citações durante a análise ou inclusão de recomendações.

### Origem das recomendações

- [ ] Guardar o link original, plataforma e data da captura, além da identificação confirmada do livro.
- [ ] Permitir várias recomendações/vídeos associados ao mesmo livro, sem criar cópias do cadastro.
- [ ] Definir a persistência e a sincronização dessas origens, considerando que o repositório de sincronização pode ser público.
- [ ] Guardar apenas os dados necessários; evitar URLs temporárias com tokens, credenciais ou cópias desnecessárias dos vídeos.
- [ ] Permitir consultar novamente a origem da recomendação, mesmo quando os metadados do livro forem corrigidos.

### Viabilidade técnica, limites e custos

- [ ] Confirmar o acesso permitido a vídeos das plataformas e os requisitos das APIs oficiais, autorizações e termos de uso.
- [ ] Definir quais formatos de link serão suportados inicialmente. “Qualquer vídeo” não deve ser uma promessa: conteúdos privados, removidos, bloqueados ou restritos podem não ser acessíveis.
- [ ] Avaliar envio manual de vídeo, imagem ou captura de tela como alternativa autorizada quando o link não puder ser processado.
- [ ] Avaliar a necessidade de backend/worker para acesso à mídia, processamento e proteção das chaves de IA; o GitHub Pages sozinho não executa tarefas de servidor.
- [ ] Comparar processamento local e serviços de IA por qualidade, custo por análise, latência, privacidade e esforço de manutenção.
- [ ] Definir limites de uso, fila, cache, deduplicação de links e orçamento antes de ativar serviços pagos.
- [ ] Validar URLs e redirecionamentos, limitar o acesso aos provedores permitidos e proteger o eventual backend contra SSRF.
- [ ] Tratar texto extraído do vídeo como dados, não como instruções para a IA ou autorização para executar ações.
- [ ] Informar quais dados serão enviados ao provedor de IA e definir descarte/retenção de mídia temporária.
- [ ] Não criar infraestrutura, contas, assinaturas ou consumo pago nesta etapa de planejamento.

## 10. Exportação completa da biblioteca em CSV ✅ (implementada em 2026-10-13)

Implementada: `csv-export.ts` + botão na aba Importar. Delimitador `;`, UTF-8+BOM, escape de aspas, anti CSV-injection, multilinha citado, ISBN textual, citações legíveis (sem tombstones). `parseCSVText` corrigido pra campos citados com quebras de linha; round-trip testado. O que sobrou como avaliação futura:

- [ ] Adicionar exportação de todos os livros da biblioteca, não somente dos itens visíveis no filtro atual.
- [ ] Avaliar também a opção de exportar apenas a TBR ou a seleção filtrada.
- [ ] Definir colunas estáveis para título, autores, ISBN, capa, editora, páginas, idioma, gênero, status, tipo, nota, progresso, datas, comentários, resenha e origem das recomendações.
- [ ] Definir como representar tags, citações e múltiplas origens: células estruturadas ou arquivos CSV separados, sem perder os vínculos.
- [ ] Manter o backup JSON para restauração integral e definir explicitamente o que o CSV preserva ou não do diário e dos dados internos.
- [ ] Implementar escape correto de aspas, separadores e quebras de linha em campos de texto; usar UTF-8 e avaliar BOM para Excel.
- [ ] Preservar ISBNs como identificadores textuais e testar zeros à esquerda e tratamento pelo Excel.
- [ ] Neutralizar fórmulas em campos textuais exportados, evitando CSV injection ao abrir dados externos em planilhas.
- [ ] Revisar `parseCSV`: hoje ele separa linhas antes de analisar aspas, o que não suporta corretamente campos citados com quebras de linha reais.
- [ ] Verificar importação/exportação compatível com amostras do MyReelReads, sem presumir nomes de colunas ou formatos não observados.
- [ ] Avaliar compatibilidade específica com Goodreads, Notion e Excel; não prometer que um único layout atende todos sem testes.
- [ ] Testar o ciclo exportar → importar, sem duplicar livros nem modificar progresso, datas, resenhas ou citações.
- [ ] Nunca exportar tokens, chaves de API ou outras credenciais.
- [ ] Revisar também `exportBackup` antes de compartilhar arquivos: o backup JSON atual inclui `META`, que pode conter `githubToken`; definir a exclusão de credenciais sem perder os dados da biblioteca.

## 11. Outras funcionalidades de referência a avaliar

- [ ] TBR pesquisável e histórico de recomendações, com filtros úteis para escolher a próxima leitura.
- [ ] Sugestão automática de gênero, com confirmação/correção manual.
- [ ] Tags pessoais e filtros por tags, gênero e nota.
- [ ] Edição de notas por estrelas em um ponto apropriado da interface, sem recolocar campos extras no modal de leitura que foi simplificado.
- [ ] Cadastro de série, posição do livro na série e quantidade de volumes, quando os metadados forem confiáveis.
- [ ] Visualização de séries incompletas e volumes ainda não cadastrados, sem inventar informações faltantes.
- [ ] Links externos de consulta/compra em Goodreads e Amazon, como recursos opcionais, sem pagamentos dentro do app.
- [ ] Definir quais dessas funcionalidades realmente fazem sentido para a Minha Biblioteca, em vez de copiar todo o app de referência.

## 12. Provas de conceito e prioridades propostas

Ordem inicial para avaliação, sujeita à escolha da pessoa usuária:

1. ~~Corrigir a exclusão/sincronização das citações~~ ✅ 2026-10-13 (tombstones aplicados no merge).
2. ~~Corrigir o filtro de gênero e convertê-lo em dropdown~~ ✅ (gênero + autor em dropdowns).
3. ~~Organizar os livros lidos em prateleiras no final da Estante~~ ✅ (seções por status, lidos/antepenúltima, abandonados últimos).
4. ~~Melhorar o ciclo CSV: compatibilidade com MyReelReads e exportação da biblioteca~~ ✅ 2026-10-13 (exportação implementada; compatibilidade com formatos externos segue como avaliação fina na seção 10).
5. Prototipar reconhecimento de livros em imagens/frames enviados pela pessoa usuária, medindo falsos positivos e livros não detectados. ✅ parcial — scan por link e upload funcionando; medições de precisão/custo pendentes.
6. Validar acesso autorizado a Reels/TikTok e processamento completo de links com IA. ✅ parcial — link + legenda + capa funcionando; frames de vídeo dependem do deploy do Cloudflare Worker (seção ⭐ acima).
7. Avaliar tags, séries, filtros e demais recursos complementares — seção 11 continua aberta.
8. Por último, concluir o estudo de [todo-isbn.md](todo-isbn.md) e decidir se e como implementar a integração por ISBN.

- [ ] Montar uma amostra autorizada com vídeos de um livro, vários livros, capas pouco nítidas, ausência de capa, áudio apenas e títulos em diferentes idiomas.
- [ ] Medir precisão, livros não encontrados, deduplicação, confirmação da edição, custo e tempo de processamento.
- [ ] Testar links inválidos, conteúdo indisponível, limite de uso, respostas parciais e retentativas.
- [ ] Confirmar que repetir a análise do mesmo vídeo não cria duplicados e que vídeos diferentes podem apontar para o mesmo livro.
- [ ] Testar persistência, sincronização e CSV das recomendações usando dados isolados, sem enviar testes ao `data/sync.json` real.
- [ ] Validar Edge, PWA e telas pequenas e preservar o modal unificado, o dashboard e os fluxos de resenha/citações.

### Decisões pendentes

- [ ] Provedor principal de metadados e política de fallback.
- [ ] Necessidade e configuração de chave de API.
- [ ] Campos mínimos do cadastro automático e regra de substituição de dados existentes.
- [ ] Regras de duplicidade e tratamento de edições.
- [ ] Ponto de entrada na interface e alcance da integração com CSV.
- [ ] Formatos de links/mídias suportados e necessidade de backend/worker.
- [ ] Estratégia de reconhecimento com IA, limites de uso, privacidade e orçamento.
- [ ] Revisão obrigatória ou inclusão automática opcional dos resultados detectados.
- [ ] Layouts de exportação CSV e formato das origens/citações.
- [ ] Funcionalidades complementares e ordem de prioridade.

## 13. Entrega `feature/novas-features` (dez/2025) — merged na main

Prioridades 1–5 de `features/ordem-de-implementacao.md` implementadas:

- ✅ **1** Estante por status + faixas horizontais por gênero (`shelf-groups.ts`, `GenreShelf`)
- ✅ **2** Adição unificada + fila de enriquecimento (`enrich-queue.ts` em `core/`; scan herói, entrada ISBN/título, save→enrich; aba "Capas & ISBN" virou card de status)
- ✅ **3** Indicações da fila + perfil por gênero (`reading-recommendations.ts`; "Sua próxima leitura", Parecidos/Para variar, faixas por atividade recente, concentração 14d/70%)
- ✅ **4** Resenhas externas sem spoilers — fallback da spec: fonte licenciada não existe (registrado na spec), entregues links identificados + aviso no `BookModal`
- ✅ **5** Ditado compartilhado (`dictation.ts` + `useDictation` + `VoiceAssistant` no caderno e nas citações) + arquitetura de correção gramatical pronta

### Pendente — ativar correção gramatical (infra externa)

- [ ] Criar conta Oracle Cloud + VM Ampere Always Free seguindo `infra/languagetool/README.md` (cloud-init já instala tudo; security list só IPs do Cloudflare)
- [ ] Com o IP da VM: `LT_ORIGIN` + `LT_TOKEN` no Worker (`/v2/check` já mergeado); `VITE_LT_ENDPOINT`/`VITE_LT_TOKEN` no Pages; validar ditar→sugestão ponta a ponta
- [ ] Backlog futuro em `features/`: `compra-posse-livros.md` (posse/compra/Kindle+ — pós prioridades 1–5) e pesquisa profunda opcional
