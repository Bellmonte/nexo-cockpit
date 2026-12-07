// Carga pelo feed contra um servidor HTTP falso local (feed-falso.js): dado novo, sem alteração
// olhando só o manifesto, manifesto divergente, rede fora com e sem base, resposta com erro, tempo
// esgotado e a recuperação ao subir. Nenhum teste sai para a rede.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import { absolutoDaRaiz } from '../servidor/caminhos.js';
import { iniciarCarga, lerBaseAtiva, ultimasCargas } from '../servidor/app-db/cargas.js';
import { estadoDaBase } from '../servidor/base-analitica/estado.js';
import { PASTA_FEED } from '../servidor/base-analitica/origens.js';
import { abrirBaseAtiva } from '../servidor/base-analitica/leitura.js';
import { SNAPSHOT_VERSIONADO, arquivosAnaliticos, contarLinhas, criarContextoTeste, hashArquivo, limparRaiz, prepararRaiz } from './apoio.js';
import { subirFeedFalso } from './feed-falso.js';

let pastaFeed;
let feed;
let raiz;
let ctx;

before(async () => {
  pastaFeed = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexo-feed-falso-'));
  await fsp.cp(SNAPSHOT_VERSIONADO, pastaFeed, { recursive: true });
  feed = await subirFeedFalso(pastaFeed);
});

after(async () => {
  await feed.derrubar();
  await fsp.rm(pastaFeed, { recursive: true, force: true });
});

beforeEach(async () => {
  raiz = await prepararRaiz();
  feed.ajustes.status.clear();
  feed.ajustes.atrasoMs.clear();
  feed.ajustes.conteudo.clear();
  feed.limparPedidos();
});

afterEach(async () => {
  ctx?.fechar();
  ctx = null;
  await limparRaiz(raiz);
});

function contextoFeed(env = {}, opcoes = {}) {
  ctx = criarContextoTeste(raiz, { BASE_MODO: 'feed', FEED_URL: feed.url, ...env }, opcoes);
  return ctx;
}

function manifestoDoFeed() {
  return JSON.parse(fs.readFileSync(path.join(pastaFeed, '_manifesto.json'), 'utf8'));
}

function estado(agora = new Date()) {
  return estadoDaBase({ appDb: ctx.appDb, config: ctx.config, carga: ctx.carga, agora });
}

function pastaDeTrabalhoVazia() {
  const pasta = absolutoDaRaiz(raiz, PASTA_FEED);
  return !fs.existsSync(pasta) || fs.readdirSync(pasta).length === 0;
}

async function cargaPeloFeed() {
  const r = await ctx.carga.executar({ gatilho: 'subida' });
  assert.equal(r.resultado, 'dado_novo', r.motivo);
  const ativa = lerBaseAtiva(ctx.appDb);
  const absoluto = absolutoDaRaiz(raiz, ativa.arquivo);
  return { ativa, absoluto, hash: hashArquivo(absoluto), arquivos: arquivosAnaliticos(raiz) };
}

describe('carga pelo feed', () => {
  test('dado novo: baixa o manifesto e os seis CSVs, valida e passa a usar a base do feed', async () => {
    contextoFeed();
    await cargaPeloFeed();
    assert.equal(feed.pedidos[0], '_manifesto.json', 'o manifesto vem primeiro');
    assert.equal(feed.csvsBaixados(), 6);
    const ativa = lerBaseAtiva(ctx.appDb);
    assert.equal(ativa.origem, 'feed');
    assert.equal(ativa.data_corte, '2026-10-31');
    assert.ok(pastaDeTrabalhoVazia(), 'a pasta de download é apagada no fim');

    const leitura = await abrirBaseAtiva(ctx.appDb, raiz);
    try {
      assert.equal(await contarLinhas(leitura.conexao, 'fato_vendas'), 48000);
    } finally {
      leitura.fechar();
    }
    assert.equal(estado().base.origem, 'feed');
  });

  test('sem alteração: a verificação olha só o manifesto e não baixa nenhum CSV', async () => {
    contextoFeed();
    const antes = await cargaPeloFeed();
    feed.limparPedidos();
    const r = await ctx.carga.executar({ gatilho: 'agendada' });
    assert.equal(r.resultado, 'sem_alteracao');
    assert.deepEqual(feed.pedidos, ['_manifesto.json']);
    assert.deepEqual(lerBaseAtiva(ctx.appDb), antes.ativa);
  });

  test('manifesto publicado de novo vira dado novo', async () => {
    contextoFeed();
    const antes = await cargaPeloFeed();
    feed.ajustes.conteudo.set('_manifesto.json', JSON.stringify(manifestoDoFeed()));
    const r = await ctx.carga.executar({ gatilho: 'agendada' });
    assert.equal(r.resultado, 'dado_novo', r.motivo);
    assert.notEqual(lerBaseAtiva(ctx.appDb).arquivo, antes.ativa.arquivo);
  });

  test('manifesto divergente: falha do tipo divergência e a base anterior segue intacta', async () => {
    contextoFeed();
    const antes = await cargaPeloFeed();
    const adulterado = manifestoDoFeed();
    adulterado.somas.fato_vendas.receita_liquida += 10;
    feed.ajustes.conteudo.set('_manifesto.json', JSON.stringify(adulterado));

    const r = await ctx.carga.executar({ gatilho: 'agendada' });
    assert.equal(r.resultado, 'falha');
    assert.equal(r.tipoFalha, 'divergencia');
    assert.match(r.motivo, /receita_liquida divergente/);
    assert.deepEqual(lerBaseAtiva(ctx.appDb), antes.ativa, 'o ponteiro não mudou');
    assert.equal(hashArquivo(antes.absoluto), antes.hash, 'o arquivo anterior não foi alterado');
    assert.deepEqual(arquivosAnaliticos(raiz), antes.arquivos, 'nenhum arquivo novo ficou para trás');
    assert.ok(pastaDeTrabalhoVazia());

    const [registro] = ultimasCargas(ctx.appDb, 1);
    assert.equal(registro.tipo_falha, 'divergencia');
    const e = estado();
    assert.equal(e.situacao, 'falha');
    assert.equal(e.base.origem, 'ultima_carga_valida');
  });

  test('rede fora com base do feed: modo offline, última carga válida em uso, sem reserva', async () => {
    contextoFeed();
    const antes = await cargaPeloFeed();
    ctx.fechar();
    contextoFeed({ FEED_URL: 'http://127.0.0.1:1/comercial/' });

    const r = await ctx.carga.executar({ gatilho: 'agendada' });
    assert.equal(r.resultado, 'falha');
    assert.equal(r.tipoFalha, 'rede');
    assert.match(r.motivo, /sem acesso ao feed ao baixar _manifesto\.json/);
    assert.ok(!r.motivo.includes('127.0.0.1'), 'o motivo não traz o endereço do feed');
    assert.equal(r.reserva, undefined);
    assert.deepEqual(lerBaseAtiva(ctx.appDb), antes.ativa);

    const e = estado();
    assert.equal(e.situacao, 'offline');
    assert.equal(e.base.origem, 'ultima_carga_valida');
    assert.equal(e.base.dataCorte, '2026-10-31');
  });

  test('rede fora sem base nenhuma: o snapshot entra como reserva e o portal sobe em modo offline (H-03)', async () => {
    contextoFeed({ FEED_URL: 'http://127.0.0.1:1/comercial/' });
    const r = await ctx.carga.executar({ gatilho: 'subida' });
    assert.equal(r.resultado, 'falha');
    assert.equal(r.tipoFalha, 'rede');
    assert.equal(r.reserva.resultado, 'dado_novo', r.reserva.motivo);

    const ativa = lerBaseAtiva(ctx.appDb);
    assert.equal(ativa.origem, 'snapshot');
    const e = estado();
    assert.equal(e.situacao, 'offline');
    assert.equal(e.base.origem, 'snapshot');
    const modos = ultimasCargas(ctx.appDb, 2).map((l) => `${l.modo}:${l.resultado}`);
    assert.deepEqual(modos, ['snapshot:dado_novo', 'feed:falha'], 'as duas execuções ficam registradas');

    // A rede voltou: a carga seguinte troca a reserva pela base do feed, mesmo com o mesmo manifesto.
    ctx.fechar();
    contextoFeed();
    const volta = await ctx.carga.executar({ gatilho: 'agendada' });
    assert.equal(volta.resultado, 'dado_novo', volta.motivo);
    assert.equal(lerBaseAtiva(ctx.appDb).origem, 'feed');
    assert.equal(estado().base.origem, 'feed');
  });

  test('o feed responde erro num CSV: falha da origem, base anterior intacta e download apagado', async () => {
    contextoFeed();
    const antes = await cargaPeloFeed();
    feed.ajustes.conteudo.set('_manifesto.json', JSON.stringify(manifestoDoFeed()));
    feed.ajustes.status.set('fato_vendas.csv', 404);
    const r = await ctx.carga.executar({ gatilho: 'manual' });
    assert.equal(r.resultado, 'falha');
    assert.equal(r.tipoFalha, 'origem');
    assert.match(r.motivo, /o feed respondeu 404 ao baixar fato_vendas\.csv/);
    assert.deepEqual(lerBaseAtiva(ctx.appDb), antes.ativa);
    assert.ok(pastaDeTrabalhoVazia());
    assert.equal(estado().situacao, 'falha');
  });

  test('tempo esgotado por arquivo conta como falha de rede', async () => {
    contextoFeed({}, { feed: { timeoutMs: 150 } });
    feed.ajustes.atrasoMs.set('_manifesto.json', 1000);
    const r = await ctx.carga.executar({ gatilho: 'manual' });
    assert.equal(r.tipoFalha, 'rede');
    assert.match(r.motivo, /tempo esgotado/);
  });

  test('FEED_URL fora de http e https é recusada sem tentar baixar', async () => {
    contextoFeed({ FEED_URL: 'file:///etc/' });
    const r = await ctx.carga.executar({ gatilho: 'manual' });
    assert.equal(r.tipoFalha, 'origem');
    assert.match(r.motivo, /FEED_URL precisa começar com http/);
  });

  test('recuperação ao subir: carga interrompida vira falha, a sobra do download sai e a carga roda', async () => {
    contextoFeed();
    iniciarCarga(ctx.appDb, { modo: 'feed', gatilho: 'agendada' });
    const sobra = path.join(absolutoDaRaiz(raiz, PASTA_FEED), 'download-interrompido');
    fs.mkdirSync(sobra, { recursive: true });
    fs.writeFileSync(path.join(sobra, 'fato_vendas.csv'), 'pela metade');

    const r = await ctx.agendador.iniciar();
    assert.equal(r.resultado, 'dado_novo', r.motivo);
    ctx.agendador.parar();
    assert.ok(!fs.existsSync(sobra), 'a sobra foi apagada');

    const [atual, interrompida] = ultimasCargas(ctx.appDb, 2);
    assert.equal(atual.gatilho, 'subida');
    assert.equal(interrompida.resultado, 'falha');
    assert.equal(interrompida.tipo_falha, 'interna');
    assert.equal(interrompida.motivo, 'carga interrompida antes de terminar');
    assert.ok(interrompida.fim);
  });
});
