# LanguageTool Core — Oracle Cloud Always Free

Instância própria do verificador gramatical pt-BR para o ditado/correção
(`src/core/business/language-tool.ts`). Arquitetura:

```
PWA (HTTPS) → Worker biblioteca-virtual /v2/check (token + 8KB máx)
            → VM Oracle http://IP:8081 (só aceita IPs do Cloudflare)
```

Recursos Always Free **não geram cobrança** — só o tier pago (recursos
marcados sem o selo "Always Free") pode cobrar. Este guia usa apenas
Always Free.

## Passos no console da Oracle (única parte manual)

1. **Conta**: https://cloud.oracle.com → Sign Up (região Brazil
   East/São Paulo se disponível). Pede cartão só pra verificação.
2. **VM**: Menu → Compute → Instances → **Create instance**
   - Name: `languagetool`
   - Image: **Ubuntu 24.04** (aarch64)
   - Shape: **Change shape → Ampere → VM.Standard.A1.Flex** — 1 OCPU,
     6 GB RAM (o LT roda folgado; até 4 OCPU/24GB é Always Free)
   - Networking: VCN padrão nova, **Assign a public IPv4 address** ✓
   - SSH: gere um par de chaves na própria tela e baixe a privada (ou
     cole uma pública sua) — só precisa se quiser entrar na VM depois
   - **Show advanced options → Cloud-init**: cole o conteúdo de
     `cloud-init.yaml` desta pasta → **Create**
3. **Security list — travar a 8081 só pro Cloudflare**: na página da
   instância → *Subnet* → *Default Security List* → **Add Ingress Rules**,
   uma regra por faixa abaixo (Source CIDR), Stateless=No,
   Destination Port Range = **8081**, Protocol TCP:

   ```
   173.245.48.0/20   103.21.244.0/22   103.22.200.0/22   103.31.4.0/22
   141.101.64.0/18   108.162.192.0/18  190.93.240.0/20   188.114.96.0/20
   197.234.240.0/22  198.41.128.0/17   162.158.0.0/15    104.16.0.0/13
   104.24.0.0/14     172.64.0.0/13     131.0.72.0/22
   ```

   (Fonte: https://www.cloudflare.com/ips-v4 — liste as atuais se mudar.)
   Deixe a regra de SSH (22) como está.
4. **Testar** (~3 min após criar, cloud-init instala tudo):

   ```bash
   curl -X POST http://SEU_IP:8081/v2/check -d 'language=pt-BR&text=eu foi na escola ontem a noite'
   # deve devolver JSON com "matches" (e alguma sugestão)
   ```

   ⚠️ Esse curl só funciona **dentro do allowance do security list** —
   do seu PC vai dar timeout mesmo, é o esperado (a porta está trancada
   pro Cloudflare). Pra testar do PC, libere temporariamente seu IP ou
   teste pelo passo 5.
5. **Me mandar o IP público da VM** — eu configuro `LT_ORIGIN` no
   Worker, o `ltEndpoint`/`ltToken` do app e valido a ponta a ponta.

## Variáveis que eu configuro depois

- Worker (`LT_ORIGIN`, `LT_TOKEN`): `wrangler secret put` / vars no
  dashboard — sem segredo no código.
- Build do Pages: `VITE_LT_ENDPOINT` (URL do worker) e `VITE_LT_TOKEN`
  (identificador anti-abuso, não segredo real — fica no bundle).
- Override por aparelho: `meta` `ltEndpoint`/`ltToken` (ex.: testar
  instância local `http://localhost:8081`).

## Operacional

- Logs/status na VM: `sudo systemctl status languagetool`,
  `journalctl -u languagetool -f`
- Atualizar o LT: baixar o zip novo em `/opt/languagetool` e
  `systemctl restart languagetool`
- Sem n-grams: já cobre concordância/acentos/pontuação comuns. O
  dataset pt-BR de n-grams (~GB) pode ser adicionado depois apontando
  `languageModel=/caminho` no `server.cfg`.
