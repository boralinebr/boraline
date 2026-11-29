
const CAPITULOS = [
  "maratona-sp",
  "two-oceans",
  "delta-parnaiba",
  "saara",
  "la-mision"
];

const HOSTS = [
  "boraline.com.br",
  "www.boraline.com.br",
  "boraline.pages.dev"
];

function resposta(dados, status = 200) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

// CONSULTAR COMENTÁRIOS APROVADOS

export async function onRequestGet(context) {

  try {

    const url = new URL(context.request.url);
    const capitulo = url.searchParams.get("capitulo");

    if (!CAPITULOS.includes(capitulo)) {
      return resposta({
        erro: "Capítulo inválido."
      }, 400);
    }

    const resultado = await context.env.DB
      .prepare(`
        SELECT id, nome, comentario, data_criacao
        FROM comentarios
        WHERE capitulo = ?
        AND status = 'aprovado'
        ORDER BY id DESC
        LIMIT 100
      `)
      .bind(capitulo)
      .all();

    return resposta({
      comentarios: resultado.results
    });

  } catch {

    return resposta({
      erro: "Não foi possível consultar os comentários."
    }, 500);

  }

}

// RECEBER NOVOS COMENTÁRIOS

export async function onRequestPost(context) {

  const { request, env } = context;

  try {

    const url = new URL(request.url);

    if (
      !HOSTS.includes(url.hostname) ||
      request.headers.get("Origin") !== url.origin
    ) {
      return resposta({
        erro: "Origem não autorizada."
      }, 403);
    }

    if (!env.TURNSTILE_SECRET_KEY) {
      return resposta({
        erro: "Envio temporariamente indisponível."
      }, 503);
    }

    const tipo = request.headers.get("Content-Type") || "";

    if (!tipo.includes("application/json")) {
      return resposta({
        erro: "Formato inválido."
      }, 415);
    }

    const corpo = await request.text();

    if (corpo.length > 16000) {
      return resposta({
        erro: "Mensagem muito extensa."
      }, 413);
    }

    let dados;

    try {
      dados = JSON.parse(corpo);
    } catch {
      return resposta({
        erro: "Dados inválidos."
      }, 400);
    }

    if (!dados || typeof dados !== "object") {
      return resposta({
        erro: "Dados inválidos."
      }, 400);
    }

    const capitulo = dados.capitulo;

    const nome = typeof dados.nome === "string"
      ? dados.nome.trim()
      : "";

    const comentario = typeof dados.comentario === "string"
      ? dados.comentario.trim()
      : "";

    const token = typeof dados.token === "string"
      ? dados.token
      : "";

    if (!CAPITULOS.includes(capitulo)) {
      return resposta({
        erro: "Capítulo inválido."
      }, 400);
    }

    if (!nome || nome.length > 80) {
      return resposta({
        erro: "Informe um nome válido."
      }, 400);
    }

    if (!comentario || comentario.length > 2000) {
      return resposta({
        erro: "Informe um comentário de até 2000 caracteres."
      }, 400);
    }

    if (!token || token.length > 2048) {
      return resposta({
        erro: "Complete a verificação de segurança."
      }, 400);
    }

    // VERIFICAÇÃO CONTRA ROBÔS E SPAM

    const verificacao = new URLSearchParams();

    verificacao.set(
      "secret",
      env.TURNSTILE_SECRET_KEY
    );

    verificacao.set("response", token);

    const ip = request.headers.get("CF-Connecting-IP");

    if (ip) {
      verificacao.set("remoteip", ip);
    }

    const validacao = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: verificacao
      }
    );

    const resultado = await validacao.json();

    if (
      !resultado.success ||
      resultado.hostname !== url.hostname ||
      resultado.action !== "comentario"
    ) {
      return resposta({
        erro: "Verificação de segurança inválida. Tente novamente."
      }, 403);
    }

    // SALVAR COMENTÁRIO COMO PENDENTE

    await env.DB.prepare(`
      INSERT INTO comentarios
        (capitulo, nome, comentario, status)
      VALUES (?, ?, ?, 'pendente')
    `)
    .bind(capitulo, nome, comentario)
    .run();

    return resposta({
      sucesso: true,
      mensagem: "Obrigada pelo carinho! Seu comentário foi enviado e aguarda aprovação."
    }, 201);

  } catch {

    return resposta({
      erro: "Não foi possível enviar o comentário. Tente novamente."
    }, 500);

  }

}
