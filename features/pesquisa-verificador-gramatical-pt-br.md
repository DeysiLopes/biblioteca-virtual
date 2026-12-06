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

## Alternativa avaliada

- [CoGrOO 4](https://github.com/cogroo/cogroo4) e um verificador de gramatica para portugues do OpenOffice/LibreOffice sob Apache 2.0, com nucleo e recursos pt-BR em Java. O README descreve integracao voltada a add-on/Java, nao um endpoint HTTP pronto para o PWA. Exigiria desenvolver e operar um servico adaptador alem do verificador; por isso nao e a primeira escolha. Antes de inverter a decisao, validar manutencao e qualidade com a mesma amostra.

## Validacoes antes da implementacao completa

1. Medir com textos sinteticos pt-BR (concordancia, acentos, pontuacao, nomes proprios e citacoes literais) a qualidade, falsos positivos, tempo de resposta e tamanho de cada requisicao do LanguageTool open source.
2. Escolher hospedagem Java HTTPS, custo, protecao contra abuso, politicas de logs/retencao e consentimento para resenhas/citacoes; testar CORS em `biblioteca-virtual.pages.dev` e em dispositivos reais. Nenhuma credencial privada deve ir ao bundle Vite.
3. Verificar no contrato/resposta da versao instalada o mapeamento de posicoes em texto Unicode e a qualidade com `language=pt-BR` antes de aplicar substituicoes em um `textarea`.
4. Definir fallback: sem servidor ou sem consentimento, continuar digitando/ditando quando o navegador permitir; mostrar que as sugestoes gramaticais estao indisponiveis. Nao chamar isso de correcao em tempo real concluida.

## Resultado

Verificador escolhido para a especificacao: **LanguageTool Core, auto-hospedado em servidor separado**, sem LLM. Pendente: hospedagem, consentimento e validacao pratica com amostra pt-BR. Nao usar a API publica gratuita como backend de producao.
