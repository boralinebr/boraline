
const CAPITULOS = [
  "maratona-sp",
  "two-oceans",
  "delta-parnaiba",
  "saara",
  "la-mision"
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

export async function onRequestPost() {

  return resposta({
    erro: "Envio de comentários ainda não habilitado."
  }, 503);

}
