// O servidor sobe, serve a página estática, responde /api/saude com a base em uso e manda a política
// de segurança de conteúdo sem nenhuma origem de terceiro.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { criarApp } from '../servidor/app.js';
import { RAIZ_PROJETO } from '../servidor/caminhos.js';
import { criarContextoTeste, gravarManifestoJson, lerManifestoJson, limparRaiz, prepararRaiz } from './apoio.js';

let raiz;
let ctx;
let servidor;
let base;

before(async () => {
  raiz = await prepararRaiz();
  ctx = criarContextoTeste(raiz);
  // A página estática vem do projeto; só os dados ficam na raiz temporária.
  const app = criarApp({ ...ctx, raiz: RAIZ_PROJETO });
  await new Promise((ok) => {
    servidor = app.listen(0, '127.0.0.1', ok);
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((ok) => servidor.close(ok));
  ctx.fechar();
  await limparRaiz(raiz);
});

test('sem carga válida, /api/saude responde indisponível', async () => {
  const r = await fetch(`${base}/api/saude`);
  assert.equal(r.status, 503);
  const corpo = await r.json();
  assert.equal(corpo.status, 'indisponivel');
  assert.equal(corpo.base, null);
});

test('depois da carga, /api/saude mostra data de corte, origem e situação', async () => {
  const carga = await ctx.carga.executar({ gatilho: 'subida' });
  assert.equal(carga.resultado, 'dado_novo', carga.motivo);

  const r = await fetch(`${base}/api/saude`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const corpo = await r.json();
  assert.equal(corpo.status, 'ok');
  assert.equal(corpo.modo, 'snapshot');
  assert.equal(corpo.situacao, 'demonstracao_data_fixa');
  assert.equal(corpo.base.dataCorte, '2026-10-31');
  assert.equal(corpo.base.origem, 'snapshot');
  assert.equal(corpo.ultimaCarga.resultado, 'dado_novo');
  assert.ok(!JSON.stringify(corpo).includes('.duckdb'), 'a API não expõe o arquivo');
});

test('depois de uma falha, a origem exibida é a última carga válida', async () => {
  const manifesto = lerManifestoJson(raiz);
  manifesto.somas.fato_vendas.margem += 5;
  gravarManifestoJson(raiz, manifesto);
  const carga = await ctx.carga.executar({ gatilho: 'manual' });
  assert.equal(carga.resultado, 'falha');

  const corpo = await (await fetch(`${base}/api/saude`)).json();
  assert.equal(corpo.status, 'ok');
  assert.equal(corpo.base.origem, 'ultima_carga_valida');
  assert.equal(corpo.base.dataCorte, '2026-10-31');
  assert.equal(corpo.ultimaCarga.resultado, 'falha');
  assert.match(corpo.ultimaCarga.motivo, /margem divergente/);
});

test('a política de segurança de conteúdo não libera origem de terceiro', async () => {
  const r = await fetch(`${base}/`);
  const csp = r.headers.get('content-security-policy');
  const diretivas = Object.fromEntries(
    csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
      const [nome, ...valores] = d.split(/\s+/);
      return [nome, valores.join(' ')];
    }),
  );
  assert.equal(diretivas['default-src'], "'self'");
  assert.equal(diretivas['script-src'], "'self'");
  assert.equal(diretivas['connect-src'], "'self'");
  assert.equal(diretivas['frame-src'], "'none'");
  assert.doesNotMatch(csp, /https?:|unsafe-inline|unsafe-eval|\*/);
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('a página inicial é servida como estático', async () => {
  const r = await fetch(`${base}/`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  const html = await r.text();
  assert.match(html, /<html lang="pt-BR">/);
  assert.match(html, /Dados fictícios/);

  const js = await fetch(`${base}/js/paginas/inicio.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
});

test('rota de API inexistente responde 404 em JSON', async () => {
  const r = await fetch(`${base}/api/nada-aqui`);
  assert.equal(r.status, 404);
  assert.ok((await r.json()).erro);
});
