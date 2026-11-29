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

  } catch (erro) {
    return resposta({
      erro: "Não foi possível consultar os comentários."
    }, 500);
  }
}

export async function onRequestPost(context) {
  try {
    const url = new URL(context.request.url);
    const origem = context.request.headers.get("Origin");

    if (
      !HOSTS.includes(url.hostname) ||
      origem !== url.origin
    ) {
      return resposta({
        erro: "Origem não autorizada."
      }, 403);
    }

    if (!context.env.TURNSTILE_SECRET_KEY) {
      return resposta({
        erro: "Verificação temporariamente indisponível."
      }, 503);
    }

    const tipo = context.request.headers.get("Content-Type") || "";

    if (!tipo.toLowerCase().startsWith("application/json")) {
      return resposta({
        erro: "Formato inválido."
      }, 415);
    }

    const leitor = context.request.body?.getReader();

    if (!leitor) {
      return resposta({
        erro: "Dados não recebidos."
      }, 400);
    }

    const decoder = new TextDecoder();
    let texto = "";
    let tamanho = 0;

    while (true) {
      const { done, value } = await leitor.read();

      if (done) break;

      tamanho += value.byteLength;

      if (tamanho > 16384) {
        await leitor.cancel();

        return resposta({
          erro: "Mensagem muito grande."
        }, 413);
      }

      texto += decoder.decode(value, {
        stream: true
      });
    }

    texto += decoder.decode();

    let dados;

    try {
      dados = JSON.parse(texto);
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

    const token =
      dados.token ||
      dados.turnstileToken ||
      dados.turnstile ||
      dados["cf-turnstile-response"];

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
        erro: "Informe um comentário válido."
      }, 400);
    }

    if (
      typeof token !== "string" ||
      !token ||
      token.length > 2048
    ) {
      return resposta({
        erro: "Complete a verificação de segurança."
      }, 400);
    }

    const verificacao = new URLSearchParams();

    verificacao.append(
      "secret",
      context.env.TURNSTILE_SECRET_KEY
    );

    verificacao.append("response", token);

    const ip = context.request.headers.get(
      "CF-Connecting-IP"
    );

    if (ip) {
      verificacao.append("remoteip", ip);
    }

    const resultadoCloudflare = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: verificacao
      }
    );

    if (!resultadoCloudflare.ok) {
      return resposta({
        erro: "Verificação temporariamente indisponível."
      }, 503);
    }

    const validacao = await resultadoCloudflare.json();

    if (
      validacao.success !== true ||
      validacao.hostname !== url.hostname
    ) {
      return resposta({
        erro: "Verificação de segurança inválida. Tente novamente."
      }, 403);
    }

    await context.env.DB
      .prepare(`
        INSERT INTO comentarios
        (capitulo, nome, comentario, status)
        VALUES (?, ?, ?, 'pendente')
      `)
      .bind(capitulo, nome, comentario)
      .run();

    return resposta({
      sucesso: true,
      mensagem: "Seu comentário foi enviado e será publicado após aprovação."
    }, 201);

  } catch (erro) {
    return resposta({
      erro: "Não foi possível enviar o comentário. Tente novamente."
    }, 500);
  }
}
