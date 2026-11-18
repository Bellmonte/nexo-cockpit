// Apoio dos testes. Cada teste trabalha numa raiz temporária própria, com uma cópia do snapshot,
// para poder adulterar arquivo sem tocar no que está versionado.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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

export function criarContextoTeste(raiz, env = {}) {
  const log = logSilencioso();
  const ctx = criarContexto({ raiz, config: lerConfig({ BASE_MODO: 'snapshot', ...env }), log });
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
