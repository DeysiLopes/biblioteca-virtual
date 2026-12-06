/**
 * reel-proxy — Cloudflare Worker do Minha Biblioteca
 *
 * Resolve o CORS do scan de reels: o app não pode buscar instagram.com
 * direto do navegador, então este worker faz a ponte. Recebe ?url=, busca
 * o conteúdo com User-Agent de browser e devolve com CORS liberado.
 * Um allowlist de hosts impede que ele vire um proxy aberto.
 *
 * Deploy: automático via Workers Builds conectado ao repo (push na main).
 * A URL entra no app via VITE_REEL_PROXY (secret do GitHub no build; .env
 * local em dev) ou meta reelProxy (override por aparelho). Não é segredo —
 * é só um endereço de proxy; o allowlist abaixo impede uso aberto.
 */
const ALLOWED_HOSTS =
  /(^|\.)(instagram\.com|cdninstagram\.com|fbcdn\.net|ytimg\.com|kkinstagram\.com)$/;

const UA_BROWSER =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
// kkinstagram só libera o mp4 (302 → scontent.cdninstagram.com) para UAs de
// crawler — é o mecanismo do embed de vídeo no Discord/Telegram.
const UA_CRAWLER =
  'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Bib-Token',
};

const MAX_CHECK_BODY = 8 * 1024; // gramática é texto curto — 8KB sobra

/**
 * POST /v2/check — ponte HTTPS para o LanguageTool auto-hospedado
 * (Oracle VM, env LT_ORIGIN = http://IP:8081). O app não pode chamar
 * HTTP direto (mixed content), então o worker recebe aqui e repassa.
 * Proteção: token X-Bib-Token (env LT_TOKEN) + teto de 8KB; o security
 * list da OCI só aceita tráfego dos IPs do Cloudflare na 8081.
 */
async function handleGrammarCheck(req, env) {
  if (req.method !== 'POST') {
    return new Response('método não permitido', { status: 405, headers: CORS_HEADERS });
  }
  if (!env.LT_ORIGIN) {
    return new Response('gramática não configurada', { status: 503, headers: CORS_HEADERS });
  }
  if (env.LT_TOKEN && req.headers.get('X-Bib-Token') !== env.LT_TOKEN) {
    return new Response('não autorizado', { status: 401, headers: CORS_HEADERS });
  }
  const body = await req.text();
  if (body.length > MAX_CHECK_BODY) {
    return new Response('texto grande demais', { status: 413, headers: CORS_HEADERS });
  }
  const res = await fetch(`${env.LT_ORIGIN.replace(/\/+$/, '')}/v2/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  return new Response(res.body, {
    status: res.status,
    headers: {
      ...CORS_HEADERS,
      'content-type': res.headers.get('content-type') ?? 'application/json',
    },
  });
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(req.url);
    if (url.pathname === '/v2/check') {
      return handleGrammarCheck(req, env);
    }
    const raw = url.searchParams.get('url');
    if (!raw) {
      return new Response('faltou ?url=', { status: 400, headers: CORS_HEADERS });
    }
    let target;
    try {
      target = new URL(raw);
    } catch {
      return new Response('url inválida', { status: 400, headers: CORS_HEADERS });
    }
    if (target.protocol !== 'https:' || !ALLOWED_HOSTS.test(target.hostname)) {
      return new Response('host não permitido', { status: 403, headers: CORS_HEADERS });
    }
    const res = await fetch(target.toString(), {
      headers: {
        'User-Agent': /(^|\.)kkinstagram\.com$/.test(target.hostname)
          ? UA_CRAWLER
          : UA_BROWSER,
      },
      redirect: 'follow',
    });
    return new Response(res.body, {
      status: res.status,
      headers: {
        ...CORS_HEADERS,
        'content-type':
          res.headers.get('content-type') ?? 'application/octet-stream',
      },
    });
  },
};
