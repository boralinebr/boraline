
const CAPITULOS = {
  "maratona-sp": "Maratona Internacional de SP",
  "two-oceans": "Two Oceans",
  "delta-parnaiba": "Delta do Parnaíba",
  "saara": "Deserto do Saara",
  "la-mision": "La Mision"
};

function escapar(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
};

function autorizado(request, senha) {
  if (!senha) return false;

  try {
    const auth = request.headers.get("Authorization") || "";

    if (!auth.startsWith("Basic ")) return false;

    const bytes = Uint8Array.from(
      atob(auth.slice(6)),
      c => c.charCodeAt(0)
    );

    const credenciais = new TextDecoder().decode(bytes);

    const separador = credenciais.indexOf(":");

    if (separador < 0) return false;

    const usuario = credenciais.slice(0, separador);
    const recebida = credenciais.slice(separador + 1);

    return usuario === "admin" && recebida === senha;

  } catch {
    return false;
  }
}

export async function onRequest(context) {

  const { request, env } = context;

  if (!env.ADMIN_PASSWORD) {
    return new Response(
      "Painel indisponível. Configure a senha administrativa.",
      { status: 503, headers }
    );
  }

  if (!autorizado(request, env.ADMIN_PASSWORD)) {
    return new Response(
      "Acesso restrito.",
      {
        status: 401,
        headers: {
          ...headers,
          "WWW-Authenticate":
            'Basic realm="Boraline Admin", charset="UTF-8"'
        }
      }
    );
  }

  try {

    if (request.method === "POST") {

      const origem = request.headers.get("Origin");

      if (origem !== new URL(request.url).origin) {
        return new Response(
          "Solicitação não autorizada.",
          { status: 403, headers }
        );
      }

      const form = await request.formData();

      const id = Number(form.get("id"));
      const acao = form.get("acao");

      if (!Number.isSafeInteger(id) || id <= 0) {
        return new Response(
          "Comentário inválido.",
          { status: 400, headers }
        );
      }

      if (acao === "excluir") {

        await env.DB.prepare(
          "DELETE FROM comentarios WHERE id = ?"
        ).bind(id).run();

      } else if (
        acao === "aprovado" ||
        acao === "rejeitado" ||
        acao === "pendente"
      ) {

        await env.DB.prepare(
          "UPDATE comentarios SET status = ? WHERE id = ?"
        ).bind(acao, id).run();

      } else {

        return new Response(
          "Ação inválida.",
          { status: 400, headers }
        );

      }

      return new Response(null, {
        status: 303,
        headers: {
          ...headers,
          "Location": "/admin"
        }
      });

    }

    if (request.method !== "GET") {
      return new Response(
        "Método não permitido.",
        { status: 405, headers }
      );
    }

    const resultado = await env.DB.prepare(`
      SELECT *
      FROM comentarios
      ORDER BY
        CASE WHEN status = 'pendente' THEN 0 ELSE 1 END,
        id DESC
      LIMIT 200
    `).all();

    const comentarios = resultado.results;

    const totais = await env.DB.prepare(`
      SELECT status, COUNT(*) AS total
      FROM comentarios
      GROUP BY status
    `).all();

    const contagem = {
      pendente: 0,
      aprovado: 0,
      rejeitado: 0
    };

    for (const item of totais.results) {
      contagem[item.status] = item.total;
    }

    const lista = comentarios.map(c => `

      <article class="comentario">

        <div class="capitulo">
          ${escapar(CAPITULOS[c.capitulo] || c.capitulo)}
        </div>

        <div class="linha">
          <strong>${escapar(c.nome)}</strong>
          <span class="status ${escapar(c.status)}">
            ${escapar(c.status)}
          </span>
        </div>

        <div class="data">
          ${escapar(c.data_criacao)} UTC
        </div>

        <p class="mensagem">${escapar(c.comentario)}</p>

        <form method="POST" action="/admin">

          <input type="hidden" name="id" value="${c.id}">

          <button name="acao" value="aprovado">
            Aprovar
          </button>

          <button name="acao" value="rejeitado" class="rejeitar">
            Rejeitar
          </button>

          <button name="acao" value="pendente" class="neutro">
            Pendente
          </button>

          <button name="acao" value="excluir" class="excluir">
            Excluir definitivamente
          </button>

        </form>

      </article>

    `).join("");

    return new Response(`

<!DOCTYPE html>
<html lang="pt-BR">

<head>

  <meta charset="UTF-8">

  <meta name="viewport"
    content="width=device-width, initial-scale=1">

  <meta name="robots" content="noindex, nofollow">

  <title>Administração | Boraline</title>

  <style>

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      padding: 35px 20px;
      background: #FAF9F6;
      color: #343434;
      font-family: Georgia, serif;
    }

    main {
      max-width: 850px;
      margin: auto;
    }

    header {
      text-align: center;
      margin-bottom: 35px;
    }

    .marca {
      color: #5E6F5A;
      letter-spacing: 6px;
      font-size: 19px;
    }

    h1 {
      font-weight: normal;
      color: #5E6F5A;
      font-size: 32px;
    }

    .resumo {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 30px;
    }

    .resumo div {
      background: #EFECE6;
      padding: 20px 8px;
      text-align: center;
      border-radius: 4px;
      font-family: Arial, sans-serif;
      font-size: 12px;
    }

    .resumo strong {
      display: block;
      font-size: 28px;
      color: #5E6F5A;
      margin-bottom: 8px;
    }

    .comentario {
      background: white;
      border: 1px solid #D8D5CF;
      border-radius: 4px;
      padding: 22px;
      margin-bottom: 18px;
    }

    .capitulo {
      color: #5E6F5A;
      font-size: 21px;
      margin-bottom: 15px;
    }

    .linha {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }

    .status {
      font-family: Arial, sans-serif;
      font-size: 11px;
      padding: 6px 9px;
      border-radius: 3px;
    }

    .pendente {
      background: #F3E7CA;
      color: #775C22;
    }

    .aprovado {
      background: #E2EBDE;
      color: #405B38;
    }

    .rejeitado {
      background: #F1DEDE;
      color: #934848;
    }

    .data {
      font-size: 12px;
      color: #777;
      margin-top: 8px;
    }

    .mensagem {
      font-size: 18px;
      line-height: 1.6;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }

    form {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    button {
      border: none;
      background: #5E6F5A;
      color: white;
      padding: 10px 14px;
      border-radius: 3px;
      cursor: pointer;
      font-size: 12px;
    }

    .rejeitar {
      background: #967C66;
    }

    .neutro {
      background: #777;
    }

    .excluir {
      background: #A05C5C;
    }

    .vazio {
      text-align: center;
      color: #777;
      padding: 35px 10px;
      font-style: italic;
    }

    footer {
      text-align: center;
      margin-top: 40px;
      color: #5E6F5A;
    }

    footer a {
      color: #5E6F5A;
    }

  </style>

</head>

<body>

  <main>

    <header>

      <div class="marca">BORALINE</div>

      <h1>Administração de comentários</h1>

      <p>correr com coração</p>

    </header>

    <div class="resumo">

      <div>
        <strong>${contagem.pendente}</strong>
        Pendentes
      </div>

      <div>
        <strong>${contagem.aprovado}</strong>
        Aprovados
      </div>

      <div>
        <strong>${contagem.rejeitado}</strong>
        Rejeitados
      </div>

    </div>

    ${lista || '<p class="vazio">Nenhum comentário recebido ainda.</p>'}

    <footer>
      <a href="/">Voltar ao Boraline</a>
    </footer>

  </main>

</body>
</html>

    `, { headers });

  } catch {

    return new Response(
      "Não foi possível acessar o painel administrativo.",
      { status: 500, headers }
    );

  }

}
