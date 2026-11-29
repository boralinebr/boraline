const CAPITULOS = {
  "maratona-sp": "Maratona Internacional de SP",
  "two-oceans": "Two Oceans",
  "delta-parnaiba": "Delta do Parnaíba",
  "saara": "Deserto do Saara",
  "la-mision": "La Mision"
};

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
};

function escapar(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function autorizado(request, env) {
  if (!env.ADMIN_PASSWORD) return false;

  const auth = request.headers.get("Authorization");

  if (!auth || !auth.startsWith("Basic ")) {
    return false;
  }

  try {
    const bytes = Uint8Array.from(
      atob(auth.slice(6)),
      c => c.charCodeAt(0)
    );

    const credenciais = new TextDecoder().decode(bytes);
    const esperado = "admin:" + env.ADMIN_PASSWORD;

    const encoder = new TextEncoder();

    const recebidoHash = await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(credenciais)
    );

    const esperadoHash = await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(esperado)
    );

    const a = new Uint8Array(recebidoHash);
    const b = new Uint8Array(esperadoHash);

    let diferenca = 0;

    for (let i = 0; i < a.length; i++) {
      diferenca |= a[i] ^ b[i];
    }

    return diferenca === 0;

  } catch {
    return false;
  }
}

function exigirSenha() {
  return new Response("Acesso restrito.", {
    status: 401,
    headers: {
      ...HEADERS,
      "WWW-Authenticate":
        'Basic realm="Boraline Admin", charset="UTF-8"'
    }
  });
}

export async function onRequest(context) {

  const { request, env } = context;

  if (!env.ADMIN_PASSWORD) {
    return new Response(
      "Painel temporariamente indisponível.",
      {
        status: 503,
        headers: HEADERS
      }
    );
  }

  if (!(await autorizado(request, env))) {
    return exigirSenha();
  }

  try {

    if (request.method === "POST") {

      const url = new URL(request.url);

      if (request.headers.get("Origin") !== url.origin) {
        return new Response("Origem não autorizada.", {
          status: 403,
          headers: HEADERS
        });
      }

      const dados = await request.formData();

      const id = Number(dados.get("id"));
      const acao = dados.get("acao");

      if (!Number.isSafeInteger(id) || id <= 0) {
        return new Response("Comentário inválido.", {
          status: 400,
          headers: HEADERS
        });
      }

      if (acao === "aprovar") {

        await env.DB.prepare(`
          UPDATE comentarios
          SET status = 'aprovado'
          WHERE id = ?
        `).bind(id).run();

      } else if (acao === "rejeitar") {

        await env.DB.prepare(`
          UPDATE comentarios
          SET status = 'rejeitado'
          WHERE id = ?
        `).bind(id).run();

      } else if (acao === "pendente") {

        await env.DB.prepare(`
          UPDATE comentarios
          SET status = 'pendente'
          WHERE id = ?
        `).bind(id).run();

      } else if (acao === "excluir") {

        if (dados.get("confirmar") !== "sim") {
          return new Response(
            "Confirme a exclusão antes de continuar.",
            {
              status: 400,
              headers: HEADERS
            }
          );
        }

        await env.DB.prepare(`
          DELETE FROM comentarios
          WHERE id = ?
        `).bind(id).run();

      } else {

        return new Response("Ação inválida.", {
          status: 400,
          headers: HEADERS
        });

      }

      return new Response(null, {
        status: 303,
        headers: {
          ...HEADERS,
          "Location": "/admin"
        }
      });

    }

    if (request.method !== "GET") {
      return new Response("Método não permitido.", {
        status: 405,
        headers: HEADERS
      });
    }

    const consulta = await env.DB.prepare(`
      SELECT *
      FROM comentarios
      ORDER BY
        CASE status
          WHEN 'pendente' THEN 0
          WHEN 'aprovado' THEN 1
          ELSE 2
        END,
        id DESC
      LIMIT 200
    `).all();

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
      contagem[item.status] = Number(item.total);
    }

    const comentarios = consulta.results;

    const lista = comentarios.length
      ? comentarios.map(c => `

        <article class="comentario">

          <div class="topo">
            <span class="status ${escapar(c.status)}">
              ${escapar(c.status)}
            </span>

            <span class="data">
              ${escapar(c.data_criacao)} UTC
            </span>
          </div>

          <h2>
            ${escapar(CAPITULOS[c.capitulo] || c.capitulo)}
          </h2>

          <div class="nome">
            ${escapar(c.nome)}
          </div>

          <p class="mensagem">${escapar(c.comentario)}</p>

          <form method="POST" action="/admin">

            <input type="hidden"
              name="id"
              value="${escapar(c.id)}">

            <div class="acoes">

              <button class="aprovar"
                name="acao" value="aprovar">
                Aprovar
              </button>

              <button class="rejeitar"
                name="acao" value="rejeitar">
                Rejeitar
              </button>

              <button class="pendente-btn"
                name="acao" value="pendente">
                Voltar para pendente
              </button>

            </div>

            <div class="exclusao">

              <label>
                <input type="checkbox"
                  name="confirmar" value="sim">
                Confirmar exclusão definitiva
              </label>

              <button class="excluir"
                name="acao" value="excluir">
                Excluir
              </button>

            </div>

          </form>

        </article>

      `).join("")
      : '<p class="vazio">Nenhum comentário recebido.</p>';

    const html = `
<!DOCTYPE html>
<html lang="pt-BR">

<head>

<meta charset="UTF-8">

<meta name="viewport"
content="width=device-width, initial-scale=1">

<meta name="robots" content="noindex, nofollow">

<title>Boraline | Administração</title>

<style>

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: #F8F7F4;
  color: #343434;
  font-family: Arial, sans-serif;
}

header {
  background: #5E6F5A;
  color: white;
  text-align: center;
  padding: 30px 15px;
}

header h1 {
  font-family: Georgia, serif;
  font-weight: normal;
  letter-spacing: 5px;
  margin: 0;
  font-size: 30px;
}

header p {
  font-size: 12px;
  letter-spacing: 2px;
  margin: 8px 0 0;
}

main {
  max-width: 900px;
  margin: 35px auto;
  padding: 0 18px;
}

h2 {
  font-family: Georgia, serif;
  font-weight: normal;
  color: #5E6F5A;
}

.titulo {
  font-size: 28px;
  margin-bottom: 25px;
}

.resumo {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  margin-bottom: 30px;
}

.indicador {
  background: #EFECE6;
  padding: 20px 8px;
  text-align: center;
  border-radius: 4px;
}

.indicador strong {
  display: block;
  font-size: 30px;
  color: #5E6F5A;
  margin-bottom: 8px;
}

.indicador span {
  font-size: 12px;
}

.comentario {
  background: white;
  border: 1px solid #D5D2CB;
  padding: 22px;
  margin-bottom: 20px;
  border-radius: 4px;
}

.topo {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.status {
  padding: 6px 10px;
  font-size: 11px;
  text-transform: uppercase;
  border-radius: 3px;
}

.status.pendente {
  background: #F1E5C9;
  color: #80652E;
}

.status.aprovado {
  background: #DFE9DC;
  color: #486044;
}

.status.rejeitado {
  background: #F0DFDB;
  color: #914C43;
}

.data {
  color: #777;
  font-size: 11px;
}

.nome {
  font-size: 14px;
  font-weight: bold;
  overflow-wrap: anywhere;
}

.mensagem {
  font-size: 14px;
  line-height: 1.8;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.acoes {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 20px;
}

button {
  padding: 10px 14px;
  border: 0;
  border-radius: 3px;
  font-size: 12px;
  cursor: pointer;
}

.aprovar {
  background: #5E6F5A;
  color: white;
}

.rejeitar {
  background: #A4776C;
  color: white;
}

.pendente-btn {
  background: #EFECE6;
  color: #555;
}

.excluir {
  background: #F0DFDB;
  color: #914C43;
}

.exclusao {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 18px;
  padding-top: 15px;
  border-top: 1px solid #EFECE6;
  font-size: 11px;
  color: #777;
}

.vazio {
  text-align: center;
  padding: 35px;
  color: #777;
}

.observacao {
  font-size: 12px;
  color: #777;
}

footer {
  text-align: center;
  color: #5E6F5A;
  padding: 30px;
  font-family: Georgia, serif;
  font-style: italic;
}

@media (max-width: 600px) {

  main {
    margin-top: 25px;
  }

  .resumo {
    gap: 6px;
  }

  .indicador {
    padding: 15px 5px;
  }

  .comentario {
    padding: 16px;
  }

}

</style>

</head>

<body>

<header>
  <h1>BORALINE</h1>
  <p>correr com coração</p>
</header>

<main>

  <h2 class="titulo">Painel de comentários</h2>

  <div class="resumo">

    <div class="indicador">
      <strong>${contagem.pendente}</strong>
      <span>Pendentes</span>
    </div>

    <div class="indicador">
      <strong>${contagem.aprovado}</strong>
      <span>Aprovados</span>
    </div>

    <div class="indicador">
      <strong>${contagem.rejeitado}</strong>
      <span>Rejeitados</span>
    </div>

  </div>

  <p class="observacao">
    Somente os comentários aprovados são publicados.
    O painel exibe até 200 comentários, priorizando os pendentes.
  </p>

  ${lista}

</main>

<footer>
  correr com coração
</footer>

</body>
</html>
`;

    return new Response(html, {
      status: 200,
      headers: HEADERS
    });

  } catch {

    return new Response(
      "Não foi possível acessar os comentários. Tente novamente.",
      {
        status: 500,
        headers: HEADERS
      }
    );

  }

}
