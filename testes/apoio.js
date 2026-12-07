// Apoio dos testes. Cada teste trabalha numa raiz temporária própria, com uma cópia do snapshot,
// para poder adulterar arquivo sem tocar no que está versionado.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { criarApp } from '../servidor/app.js';
import { PASTAS, RAIZ_PROJETO, absolutoDaRaiz } from '../servidor/caminhos.js';
import { lerConfig } from '../servidor/config.js';
import { criarContexto } from '../servidor/contexto.js';

export const SNAPSHOT_VERSIONADO = absolutoDaRaiz(RAIZ_PROJETO, PASTAS.snapshot);

export async function prepararRaiz() {
  const raiz = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexo-teste-'));
  await fsp.cp(SNAPSHOT_VERSIONADO, path.join(raiz, PASTAS.snapshot), { recursive: true });
  return raiz;
}

export async function limparRaiz(raiz) {
  await fsp.rm(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

// Log que não polui a saída do teste e guarda o que foi dito, para conferir avisos.
export function logSilencioso() {
  const linhas = [];
  const gravar = (nivel) => (msg) => linhas.push(`${nivel}: ${msg}`);
  return { linhas, info: gravar('info'), warn: gravar('warn'), error: gravar('error') };
}

// Nenhum teste sai para a rede: o endereço padrão do feed nos testes é uma porta local onde nada
// escuta, e o teste que precisa de feed sobe o servidor falso de feed-falso.js.
export const FEED_SEM_REDE = 'http://127.0.0.1:1/';

export function criarContextoTeste(raiz, env = {}, opcoes = {}) {
  const log = logSilencioso();
  const ctx = criarContexto({
    raiz,
    config: lerConfig({ BASE_MODO: 'snapshot', FEED_URL: FEED_SEM_REDE, ...env }),
    log,
    ...opcoes,
  });
  return { ...ctx, log };
}

export function caminhoSnapshot(raiz, arquivo) {
  return path.join(raiz, PASTAS.snapshot, arquivo);
}

export function arquivosAnaliticos(raiz) {
  const pasta = absolutoDaRaiz(raiz, PASTAS.analitica);
  if (!fs.existsSync(pasta)) return [];
  return fs.readdirSync(pasta).filter((n) => n.startsWith('analitica-')).sort();
}

export function hashArquivo(absoluto) {
  return createHash('sha256').update(fs.readFileSync(absoluto)).digest('hex');
}

export function lerManifestoJson(raiz) {
  return JSON.parse(fs.readFileSync(caminhoSnapshot(raiz, '_manifesto.json'), 'utf8'));
}

export function gravarManifestoJson(raiz, dado) {
  fs.writeFileSync(caminhoSnapshot(raiz, '_manifesto.json'), JSON.stringify(dado, null, 2));
}

export async function contarLinhas(conexao, tabela) {
  const r = await conexao.runAndReadAll(`SELECT count(*)::INTEGER AS total FROM ${tabela}`);
  return r.getRowObjectsJS()[0].total;
}

// Portal de pé numa porta livre, com a página estática e os scripts restritos do projeto e os
// dados na raiz temporária. Devolve o endereço e uma função para derrubar tudo.
export async function subirPortal(raiz, env = {}, opcoes = {}) {
  const ctx = criarContextoTeste(raiz, env, opcoes);
  const app = criarApp({ ...ctx, raiz: RAIZ_PROJETO, agente: opcoes.agente });
  const servidor = await new Promise((ok) => {
    const s = app.listen(0, '127.0.0.1', () => ok(s));
  });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  return {
    ctx,
    base,
    async derrubar() {
      await new Promise((ok) => servidor.close(ok));
      ctx.fechar();
    },
  };
}

// Pedido sem seguir redirecionamento, com o cookie da sessão quando houver.
export function pedir(base, caminho, { cookie, metodo = 'GET', corpo, tipo } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (tipo) headers['content-type'] = tipo;
  return fetch(`${base}${caminho}`, { method: metodo, headers, body: corpo, redirect: 'manual' });
}

// Abre a sessão do usuário e devolve o cookie pronto para o próximo pedido.
export async function entrarComo(base, usuarioId) {
  const r = await pedir(base, '/api/sessao', {
    metodo: 'POST',
    tipo: 'application/json',
    corpo: JSON.stringify({ usuarioId }),
  });
  if (r.status !== 201) throw new Error(`a entrada como ${usuarioId} respondeu ${r.status}`);
  return r.headers.get('set-cookie').split(';')[0];
}
