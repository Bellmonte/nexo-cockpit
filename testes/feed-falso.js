// Feed falso para os testes: um servidor HTTP local, em 127.0.0.1 e porta livre, que serve uma
// pasta com os seis CSVs e o manifesto, do jeito que o feed publica. Nenhum teste sai para a rede.
// Os ajustes permitem simular arquivo ausente, resposta lenta e manifesto adulterado, e cada pedido
// fica registrado para conferir o que foi baixado.
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

export async function subirFeedFalso(pasta) {
  const pedidos = [];
  const ajustes = { status: new Map(), atrasoMs: new Map(), conteudo: new Map() };

  const servidor = http.createServer(async (req, res) => {
    const nome = decodeURIComponent(new URL(req.url, 'http://local').pathname.split('/').pop());
    pedidos.push(nome);
    const atraso = ajustes.atrasoMs.get(nome);
    if (atraso) await new Promise((ok) => setTimeout(ok, atraso));
    if (res.destroyed) return;
    const status = ajustes.status.get(nome);
    if (status) {
      res.writeHead(status, { 'content-type': 'text/plain' });
      res.end('erro simulado');
      return;
    }
    let corpo = ajustes.conteudo.get(nome);
    if (corpo === undefined) {
      try {
        corpo = await fsp.readFile(path.join(pasta, path.basename(nome)));
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('não encontrado');
        return;
      }
    }
    res.writeHead(200, { 'content-type': nome.endsWith('.json') ? 'application/json' : 'text/csv' });
    res.end(corpo);
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${servidor.address().port}/comercial/`;

  return {
    url,
    pedidos,
    ajustes,
    csvsBaixados: () => pedidos.filter((n) => n.endsWith('.csv')).length,
    limparPedidos: () => pedidos.splice(0),
    async derrubar() {
      servidor.closeAllConnections();
      await new Promise((ok) => servidor.close(ok));
    },
  };
}
