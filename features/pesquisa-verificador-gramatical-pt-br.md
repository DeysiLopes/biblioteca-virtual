# Pesquisa: verificador gramatical open source para pt-BR

Consulta as fontes oficiais em 2026-12-06. Objetivo: escolher o mecanismo de sugestoes para o ditado/escrita compartilhados entre Diario e Citacoes. Esta pesquisa **nao** provisiona servicos nem envia textos reais.

## Recomendacao: LanguageTool Core auto-hospedado

- O [repositorio oficial](https://github.com/languagetool-org/languagetool) descreve o core como open source sob LGPL 2.1 ou posterior e como verificador de gramatica/estilo alem de ortografia. O [catalogo oficial de idiomas](https://dev.languagetool.org/languages) lista a variante brasileira de portugues e regras para portugues. Isso confirma suporte, **nao** garante acertar toda frase ou corrigir estilo informal.
- A [documentacao oficial do servidor](https://dev.languagetool.org/http-server.html) ensina a executar uma instancia Java e enviar `POST /v2/check`. Ela informa que a instancia basica nao contem regras premium/IA, que existem no servico em nuvem. A aplicacao pode enviar `language=pt-BR` e `text=<trecho>` e converter os erros/sugestoes do [contrato HTTP oficial](https://languagetool.org/http-api/swagger-ui/) em intervalo, original, substituicao e motivo.
- O app atual e um PWA Vite publicado no Cloudflare Pages; nao ha runtime Java nesse deploy. Para funcionar com o PWA em aparelhos diferentes, o LanguageTool precisaria rodar em **servico separado** com endpoint HTTPS, controle de acesso/abuso, limites de tamanho/frequencia e CORS restrito a origem do app. O Cloudflare Worker atual de reels nao executa o servidor Java. Esta e uma consequencia da arquitetura atual, nao uma infraestrutura ja disponivel.
- Manter o cliente web consumindo somente uma interface `GrammarChecker` do core; adaptador HTTP separado envia trechos estabilizados em `POST /v2/check`, valida intervalos e descarta respostas antigas. O contrato do core tambem permite trocar a infraestrutura sem mudar as telas. O auto-hospedado evita enviar texto ao servidor da LanguageTool, **mas envia texto ao operador do servidor escolhido**: informar isso a pessoa e exigir escolha explicita antes da transmissao.

## Restricao decisiva: nao usar a API publica para tempo real

- A [politica oficial da API publica](https://dev.languagetool.org/public-http-api.html) diz **"Do not send automated requests"**; recomenda hospedar instancia propria ou obter conta Enterprise. Correcoes automaticas por pausa/debounce sao requisicoes automatizadas. O endpoint publico gratuito `api.languagetool.org/v2/check` **nao pode ser a base** dessa feature, mesmo que responda a um teste manual. A pagina tambem informa limites, ausencia de garantia de disponibilidade e dever de informar sobre tratamento dos textos.
- Nao usar scraping do site nem servicos de terceiros nao avaliados para contornar essa restricao.

## Decisao: apenas LanguageTool

- Usar somente uma instancia propria do LanguageTool Core para sugestoes gramaticais. Nao integrar segundo verificador nem tentar a API publica gratuita como alternativa quando a instancia falhar.

## Comportamento quando o LanguageTool falhar

1. Diante de timeout, falha de rede, 5xx ou 429, cancelar a requisicao e pausar novas verificacoes por um intervalo de retentativa; nao consultar outro provedor.
2. Manter o texto e a revisao atuais; descartar respostas atrasadas e validar intervalo/original antes de oferecer uma sugestao.
3. Sem servidor, sem consentimento ou durante falha, manter digitacao/ditado quando o navegador permitir e sinalizar "Sugestoes gramaticais indisponiveis". Correcao ortografica nativa pode ajudar, mas **nao** substitui o verificador gramatical.

## Validacoes antes da implementacao completa

1. Medir com textos sinteticos pt-BR (concordancia, acentos, pontuacao, nomes proprios e citacoes literais) a qualidade, falsos positivos, tempo de resposta e tamanho de cada requisicao do LanguageTool.
2. Escolher hospedagem Java HTTPS da instancia, custo, protecao contra abuso, politicas de logs/retencao e consentimento para resenhas/citacoes; testar CORS em `biblioteca-virtual.pages.dev` e em dispositivos reais. Nenhuma credencial privada deve ir ao bundle Vite.
3. Verificar no contrato/resposta da versao instalada o mapeamento de posicoes em texto Unicode e a qualidade com `language=pt-BR` antes de aplicar substituicoes em um `textarea`.
4. Testar indisponibilidade, timeout, 429 e retomada sem perder texto ou bloquear o editor; nao enviar textos pessoais da biblioteca real durante a validacao.

## Resultado

Unico verificador escolhido: **LanguageTool Core auto-hospedado**, sem LLM. Sem ele, editor e ditado continuam operantes, mas gramatica em tempo real fica indisponivel. Pendente: hospedagem, consentimento e validacao pratica com amostra pt-BR. Nao usar a API publica gratuita como backend de producao.
