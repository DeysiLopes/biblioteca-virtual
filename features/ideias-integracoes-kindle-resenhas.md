# Ideias exploratorias: Kindle+, Goodreads e Skoob

## Status

**Sem prioridade, sem compromisso de implementacao e abaixo de todas as features e do backlog de baixa prioridade** de `features/ordem-de-implementacao.md`. Este documento serve para avaliar viabilidade, nao para iniciar integracoes. As tres possibilidades podem ser descartadas separadamente se nao houver acesso autorizado. Nenhuma delas e requisito da compra por link, das indicacoes locais ou da busca de resenhas externas ja planejadas.

## Ideias a investigar

- **Conta Kindle+**: verificar se existe integracao oficialmente autorizada que permita a pessoa conectar sua conta e consultar os titulos disponiveis/emprestados (ou marcar disponibilidade), sem a Minha Biblioteca executar emprestimos nem acessar credenciais. A pagina de produto/link da feature `features/compra-posse-livros.md` nao e acesso a conta Kindle+.
- **Goodreads e Skoob**: buscar resenhas de leitores para a secao separada da resenha pessoal; quando permitido pela fonte, usar sinais **licenciados** como notas agregadas ou marcacoes de genero como insumo secundario para o ranking deterministico de `features/indicacoes-perfil-leitura.md`. Nao enviar o texto de resenhas a um LLM para inferir gostos, nem usar uma resenha como se fosse preferencia pessoal da leitora.
- Em qualquer fonte, combinar ISBN/edicao com titulo/autor, distinguir resenhas de sinopses, atribuir fonte e link, respeitar spoilers e remover dados vencidos se a fonte exigir. A atividade do diario e os livros ja possuidos continuam mais relevantes que sinais publicos para sugerir o proximo livro da biblioteca.

## Condicoes para sequer planejar uma integracao

1. Confirmar em documentacao oficial ou acordo escrito **API ou embed**, permissoes para uso em PWA/app Android, autenticacao consentida (quando necessaria), cobertura pt-BR, termos de exibicao/cache/ranking e limites. Uma pagina publica ou uma biblioteca nao oficial nao comprovam permissao de acesso programatico.
2. Com conta de usuario, aceitar apenas fluxo oficial de autorizacao com escopos minimos e revogacao; nunca pedir senha, cookie, codigo de dois fatores, token privado da Amazon/Goodreads/Skoob nem registrar o app como dispositivo para imitar cliente oficial. Nao usar endpoint privado, engenharia reversa, scraping autenticado nem proxy para contornar CORS/antibot. Conta Google Drive existente nao autoriza acesso a essas plataformas.
3. Se API nao oferecer resenhas reutilizaveis, manter somente links externos de busca na secao ja existente; nao copiar textos de terceiros para `UserLibraryData`/Drive. Nunca prometer "sem spoilers" sem classificacao verificavel da fonte. Se notas agregadas nao puderem ser usadas no ranking, continuar com o algoritmo local inalterado.
4. Se Kindle+ nao oferecer acesso oficialmente autorizado a catalogo da conta, manter apenas link externo para verificar a disponibilidade na loja. Nao prometer que um livro foi adicionado a biblioteca Kindle nem sincronizar posse com base em URL de produto.

## Evidencias iniciais e limites

- [Goodreads: termos oficiais da API](https://www.goodreads.com/api/terms): a propria plataforma informa que parou de emitir novas chaves publicas em 2020 e planejou aposentar essas ferramentas; termos restringem exibicao, armazenamento e redistribuicao. Documentacao historica nao equivale a acesso novo. **Bloqueado ate existir via oficial atual ou acordo.**
- [Skoob: ajuda oficial sobre resenhas](https://ajuda.skoob.com.br/hc/pt-br/articles/39577551961627-O-que-s%C3%A3o-resenhas-e-para-que-servem) e [marcacao de spoiler](https://ajuda.skoob.com.br/hc/pt-br/articles/39578313436187-Como-fazer-um-resenha-no-Skoob) comprovam que resenhas existem, mas **nao** concedem API/licenca para copia ou uso algoritmico. Localizar fonte/contato oficial antes de especificar integracao.
- [Amazon: ajuda Kindle+](https://www.amazon.com.br/gp/help/customer/display.html?nodeId=GTQEND3RFAFNLKU5) informa que o catalogo varia. A [Creators API da Amazon](https://associados.amazon.com.br/creatorsapi/docs/en-us/introduction) descreve acesso de parceiros a **produtos**, com requisitos de programa, nao acesso demonstrado a emprestimos ou leituras da conta Kindle+. Ate validar outro programa oficial, nao assumir que a integracao de conta seja possivel.

## Decisoes futuras

- Que permissoes cada empresa realmente oferece para esta aplicacao, seu pais e seus termos atuais?
- Que sinais agregados podem ser exibidos/usados no ranking sem armazenar texto de resenha e sem reduzir a importancia das escolhas da pessoa?
- Se nenhuma parceria/API for viavel, **encerrar estas ideias sem bloquear** resenhas externas por link, recomendacoes locais e compra por link, que funcionam de forma independente e sem LLM.
