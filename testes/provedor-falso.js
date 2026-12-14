// Provedor falso local, no formato da API de chat da OpenAI, para os testes do agente. Sobe em
// 127.0.0.1 numa porta livre, segue um roteiro de respostas, uma por pedido, e guarda o que recebeu.
// Nenhum teste sai para a rede nem usa chave real.
//
// Passos do roteiro:
//   { texto: ['pedaço', ...] }                      resposta em texto, um pedaço por evento
//   { ferramenta: 'nome', argumentos: {...} }       pede uma ferramenta, com os argumentos em pedaços
//   { status: 429, corpo: {...} }                   erro HTTP com corpo JSON
//   { atrasoAntesMs: n }                            demora para começar a responder (junto de outro passo)
//   { pausaNoMeioMs: n }                            para no meio do texto (junto de texto)
import http from 'node:http';

function pedaco(delta, extra = {}) {
  return { id: 'falso', object: 'chat.completion.chunk', created: 0, model: 'modelo-falso', choices: [{ index: 0, delta, finish_reason: null }], ...extra };
}

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

export async function subirProvedorFalso(roteiro = []) {
  const recebidos = [];
  const fila = [...roteiro];
  let padrao = null;

  const servidor = http.createServer(async (req, res) => {
    let corpo = '';
    for await (const parte of req) corpo += parte;
    let json = null;
    try {
      json = JSON.parse(corpo);
    } catch {
      json = null;
    }
    recebidos.push({
      caminho: req.url,
      autorizacao: req.headers.authorization ?? null,
      organizacao: req.headers['openai-organization'] ?? null,
      projeto: req.headers['openai-project'] ?? null,
      corpo: json,
    });
    const passo = fila.length ? fila.shift() : padrao;
    if (!passo) {
      res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":{"message":"roteiro acabou"}}');
      return;
    }
    if (passo.atrasoAntesMs) await esperar(passo.atrasoAntesMs);
    if (res.destroyed) return;
    if (passo.status) {
      res.writeHead(passo.status, { 'content-type': 'application/json' }).end(JSON.stringify(passo.corpo ?? { error: { message: 'erro falso' } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const escrever = (dado) => {
      if (!res.destroyed) res.write(`data: ${JSON.stringify(dado)}\n\n`);
    };
    escrever(pedaco({ role: 'assistant', content: '' }));
    if (passo.texto) {
      for (const [i, t] of passo.texto.entries()) {
        if (passo.pausaNoMeioMs && i === 1) await esperar(passo.pausaNoMeioMs);
        escrever(pedaco({ content: t }));
      }
    }
    if (passo.ferramenta) {
      const args = JSON.stringify(passo.argumentos ?? {});
      const meio = Math.floor(args.length / 2);
      escrever(pedaco({ tool_calls: [{ index: 0, id: `chamada-${recebidos.length}`, type: 'function', function: { name: passo.ferramenta, arguments: args.slice(0, meio) }, ...(passo.extra ? { extra_content: passo.extra } : {}) }] }));
      escrever(pedaco({ tool_calls: [{ index: 0, function: { arguments: args.slice(meio) } }] }));
    }
    escrever({ id: 'falso', object: 'chat.completion.chunk', created: 0, model: 'modelo-falso', choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } });
    if (!res.destroyed) res.end('data: [DONE]\n\n');
  });

  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  return {
    baseUrl: `http://127.0.0.1:${servidor.address().port}/v1`,
    recebidos,
    roteiro(passos) {
      fila.splice(0, fila.length, ...passos);
      recebidos.length = 0;
    },
    // Passo repetido quando o roteiro acaba (para o teste do teto de voltas).
    repetirSempre(passo) {
      padrao = passo;
    },
    async derrubar() {
      servidor.closeAllConnections();
      await new Promise((ok) => servidor.close(ok));
    },
  };
}

// Lê um corpo SSE inteiro e devolve a lista de eventos { evento, dados } e os comentários.
export function lerSse(texto) {
  const eventos = [];
  let comentarios = 0;
  for (const bloco of texto.split('\n\n')) {
    if (!bloco.trim()) continue;
    if (bloco.startsWith(':')) {
      comentarios += 1;
      continue;
    }
    let evento = 'message';
    let dados = '';
    for (const linha of bloco.split('\n')) {
      if (linha.startsWith('event: ')) evento = linha.slice(7);
      else if (linha.startsWith('data: ')) dados += linha.slice(6);
    }
    eventos.push({ evento, dados: dados ? JSON.parse(dados) : null });
  }
  return { eventos, comentarios };
}
