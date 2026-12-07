// Notificações (RF-20, RF-21 e RNF-15): geração pelos eventos da carga sem repetição, alvo pela
// matriz e só usuário ativo, isolamento entre usuários, ETag com 304, marcar e desfazer, paginação,
// o sino na página e a restauração da demonstração. Nenhum teste sai para a rede: o feed aponta para
// uma porta local onde nada escuta.
import assert from 'node:assert/strict';
import { after, afterEach, before, describe, test } from 'node:test';
import { lerBaseAtiva } from '../servidor/app-db/cargas.js';
import { restaurarDemo } from '../servidor/app-db/demo.js';
import { POR_PAGINA, criarEvento } from '../servidor/app-db/notificacoes.js';
import { pode } from '../servidor/acesso/matriz.js';
import { eventosDaCarga } from '../servidor/notificacoes/eventos.js';
import { criarContextoTeste, entrarComo, limparRaiz, pedir, prepararRaiz, subirPortal } from './apoio.js';
import { estatico } from '../servidor/estaticos.js';

const TOLERANCIA = '08:00';

function contar(db, tabela) {
  return Number(db.prepare(`SELECT count(*) AS n FROM ${tabela}`).get().n);
}

function destinatarios(db) {
  return db
    .prepare('SELECT DISTINCT usuario_id FROM notificacoes ORDER BY usuario_id')
    .all()
    .map((l) => l.usuario_id);
}

describe('regra dos eventos (pura)', () => {
  const agora = new Date('2026-11-18T10:00:00Z');

  test('dado novo gera uma notificação com a data de corte na chave', () => {
    const eventos = eventosDaCarga({
      desfecho: { id: 7, resultado: 'dado_novo', dataCorte: '2026-11-18' },
      modo: 'feed',
      ativa: { data_corte: '2026-11-18' },
      agora,
      toleranciaUtc: TOLERANCIA,
    });
    assert.deepEqual(
      eventos.map((e) => e.chave),
      ['dado_novo:2026-11-18'],
    );
  });

  test('sem alteração e em dia não gera nada', () => {
    const eventos = eventosDaCarga({
      desfecho: { id: 8, resultado: 'sem_alteracao', dataCorte: '2026-11-18' },
      modo: 'feed',
      ativa: { data_corte: '2026-11-18' },
      agora,
      toleranciaUtc: TOLERANCIA,
    });
    assert.deepEqual(eventos, []);
  });

  test('falha leva a data da base que segue em uso, ou sem_base', () => {
    const comBase = eventosDaCarga({
      desfecho: { id: 9, resultado: 'falha', tipoFalha: 'divergencia' },
      modo: 'feed',
      ativa: { data_corte: '2026-11-17' },
      agora: new Date('2026-11-18T06:20:00Z'),
      toleranciaUtc: TOLERANCIA,
    });
    assert.equal(comBase[0].chave, 'falha:2026-11-17');
    assert.equal(comBase[0].tipoFalha, 'divergencia');
    assert.equal(comBase[0].baseEmUso, '2026-11-17');

    const semBase = eventosDaCarga({
      desfecho: { id: 10, resultado: 'falha', tipoFalha: 'rede' },
      modo: 'feed',
      ativa: null,
      agora,
      toleranciaUtc: TOLERANCIA,
    });
    assert.deepEqual(
      semBase.map((e) => e.chave),
      ['falha:sem_base'],
    );
  });

  test('base atrasada só no modo feed e só depois da tolerância', () => {
    const base = { desfecho: { id: 11, resultado: 'sem_alteracao' }, ativa: { data_corte: '2026-11-16' }, toleranciaUtc: TOLERANCIA };
    assert.deepEqual(
      eventosDaCarga({ ...base, modo: 'feed', agora }).map((e) => e.chave),
      ['atraso:2026-11-16'],
    );
    assert.deepEqual(eventosDaCarga({ ...base, modo: 'snapshot', agora }), []);
    // Às 07:00 UTC a base de 17/11 ainda conta como em dia.
    const cedo = eventosDaCarga({
      ...base,
      ativa: { data_corte: '2026-11-17' },
      modo: 'feed',
      agora: new Date('2026-11-18T07:00:00Z'),
    });
    assert.deepEqual(cedo, []);
  });
});

describe('geração pela carga', () => {
  let raiz;
  let ctx;

  afterEach(async () => {
    ctx?.fechar();
    ctx = null;
    await limparRaiz(raiz);
  });

  test('carga com dado novo notifica cada usuário ativo uma vez, e repetir não notifica de novo', async () => {
    raiz = await prepararRaiz();
    ctx = criarContextoTeste(raiz);
    // Um usuário desativado não recebe.
    ctx.appDb.prepare('UPDATE usuarios SET ativo = 0 WHERE id = 6').run();

    const primeira = await ctx.carga.executar({ gatilho: 'subida' });
    assert.equal(primeira.resultado, 'dado_novo');
    const corte = lerBaseAtiva(ctx.appDb).data_corte;
    const eventos = ctx.appDb.prepare('SELECT chave, tipo FROM eventos_notificacao').all();
    assert.deepEqual(
      eventos.map((e) => ({ ...e })),
      [{ chave: `dado_novo:${corte}`, tipo: 'dado_novo' }],
    );
    assert.deepEqual(destinatarios(ctx.appDb), [1, 2, 3, 4, 5]);

    // A mesma base de novo: sem alteração, nenhuma notificação nova.
    const segunda = await ctx.carga.executar({ gatilho: 'manual' });
    assert.equal(segunda.resultado, 'sem_alteracao');
    assert.equal(contar(ctx.appDb, 'eventos_notificacao'), 1);
    assert.equal(contar(ctx.appDb, 'notificacoes'), 5);
  });

  test('o alvo é quem a matriz deixa ver notificações, nos três perfis', async () => {
    raiz = await prepararRaiz();
    ctx = criarContextoTeste(raiz);
    const r = criarEvento(ctx.appDb, { chave: 'dado_novo:2026-11-18', tipo: 'dado_novo', dataCorte: '2026-11-18' });
    assert.equal(r.criado, true);
    const esperado = ctx.appDb
      .prepare('SELECT id, perfil FROM usuarios WHERE ativo = 1 ORDER BY id')
      .all()
      .filter((u) => pode(u.perfil, 'notificacoes'))
      .map((u) => u.id);
    assert.deepEqual(destinatarios(ctx.appDb), esperado);
    assert.equal(r.notificados, esperado.length);
  });

  test('a chave é única no banco: o mesmo evento gravado duas vezes vira um só', async () => {
    raiz = await prepararRaiz();
    ctx = criarContextoTeste(raiz);
    const evento = { chave: 'falha:2026-11-17', tipo: 'falha', dataCorte: '2026-11-17', tipoFalha: 'rede', baseEmUso: '2026-11-17' };
    assert.equal(criarEvento(ctx.appDb, evento).criado, true);
    assert.deepEqual(criarEvento(ctx.appDb, evento), { criado: false, notificados: 0 });
    assert.equal(contar(ctx.appDb, 'eventos_notificacao'), 1);
    assert.equal(contar(ctx.appDb, 'notificacoes'), 6);
    assert.throws(() =>
      ctx.appDb
        .prepare("INSERT INTO eventos_notificacao (chave, tipo, momento) VALUES ('falha:2026-11-17', 'falha', 'x')")
        .run(),
    );
  });

  test('no modo feed sem rede: notifica a falha uma vez, e não a carga de reserva como base nova', async () => {
    raiz = await prepararRaiz();
    // 18/11 às 10:00 UTC, depois da tolerância: a base do snapshot (31/10) está atrasada.
    const agora = new Date('2026-11-18T10:00:00Z');
    ctx = criarContextoTeste(
      raiz,
      { BASE_MODO: 'feed', FEED_TOLERANCIA_UTC: TOLERANCIA },
      { relogio: { agora: () => agora, setTimeout, clearTimeout } },
    );
    const desfecho = await ctx.carga.executar({ gatilho: 'subida' });
    assert.equal(desfecho.resultado, 'falha');
    assert.equal(desfecho.reserva?.resultado, 'dado_novo');
    const corte = lerBaseAtiva(ctx.appDb).data_corte;
    const chaves = () =>
      ctx.appDb
        .prepare('SELECT chave FROM eventos_notificacao ORDER BY id')
        .all()
        .map((l) => l.chave);
    assert.deepEqual(chaves(), [`falha:${corte}`, `atraso:${corte}`]);
    const falha = ctx.appDb.prepare("SELECT tipo_falha, base_em_uso FROM eventos_notificacao WHERE tipo = 'falha'").get();
    assert.equal(falha.tipo_falha, 'rede');
    assert.equal(falha.base_em_uso, corte);

    // A próxima tentativa falha de novo com a mesma base: nada se repete.
    await ctx.carga.executar({ gatilho: 'agendada' });
    assert.deepEqual(chaves(), [`falha:${corte}`, `atraso:${corte}`]);
    assert.equal(contar(ctx.appDb, 'notificacoes'), 12);
  });

  test('erro ao gravar a notificação fica no log e não derruba a carga', async () => {
    raiz = await prepararRaiz();
    ctx = criarContextoTeste(raiz);
    ctx.appDb.exec('DROP TABLE notificacoes');
    const desfecho = await ctx.carga.executar({ gatilho: 'subida' });
    assert.equal(desfecho.resultado, 'dado_novo');
    assert.ok(ctx.log.linhas.some((l) => l.startsWith('error:') && l.includes('notificações')));
  });
});

describe('API e página', () => {
  let raiz;
  let portal;
  let gestor;
  let outroGestor;
  let analista;

  function db() {
    return portal.ctx.appDb;
  }

  async function json(caminho, cookie, opcoes = {}) {
    const r = await pedir(portal.base, caminho, { cookie, ...opcoes });
    const texto = await r.text();
    return { status: r.status, etag: r.headers.get('etag'), r, corpo: texto ? JSON.parse(texto) : null };
  }

  function idDe(usuarioId) {
    return Number(db().prepare('SELECT max(id) AS id FROM notificacoes WHERE usuario_id = ?').get(usuarioId).id);
  }

  function lidaNoBanco(id) {
    return db().prepare('SELECT lida_em FROM notificacoes WHERE id = ?').get(id).lida_em !== null;
  }

  before(async () => {
    raiz = await prepararRaiz();
    portal = await subirPortal(raiz);
    gestor = await entrarComo(portal.base, 1);
    outroGestor = await entrarComo(portal.base, 2);
    analista = await entrarComo(portal.base, 3);
    criarEvento(db(), { chave: 'dado_novo:2026-11-17', tipo: 'dado_novo', dataCorte: '2026-11-17' });
    criarEvento(db(), {
      chave: 'falha:2026-11-17',
      tipo: 'falha',
      dataCorte: '2026-11-17',
      tipoFalha: 'divergencia',
      baseEmUso: '2026-11-17',
    });
  });

  after(async () => {
    await portal?.derrubar();
    await limparRaiz(raiz);
  });

  test('sem sessão responde 401', async () => {
    for (const caminho of ['/api/notificacoes', '/api/notificacoes/resumo']) {
      const r = await pedir(portal.base, caminho);
      assert.equal(r.status, 401, caminho);
    }
    const marcar = await pedir(portal.base, `/api/notificacoes/${idDe(1)}/lida`, { metodo: 'POST' });
    assert.equal(marcar.status, 401);
  });

  test('cada um lê só as próprias, e o link de monitoramento segue o perfil', async () => {
    const doGestor = await json('/api/notificacoes', gestor);
    assert.equal(doGestor.status, 200);
    assert.equal(doGestor.corpo.naoLidas, 2);
    assert.equal(doGestor.corpo.verMonitoramento, false);
    assert.deepEqual(
      doGestor.corpo.itens.map((i) => i.tipo),
      ['falha', 'dado_novo'],
    );
    const proprios = db()
      .prepare('SELECT id FROM notificacoes WHERE usuario_id = 1')
      .all()
      .map((l) => l.id);
    for (const item of doGestor.corpo.itens) assert.ok(proprios.includes(item.id));

    const doAnalista = await json('/api/notificacoes', analista);
    assert.equal(doAnalista.corpo.verMonitoramento, true);
    assert.equal(
      doAnalista.corpo.itens.some((i) => proprios.includes(i.id)),
      false,
    );
  });

  test('um usuário não marca nem desmarca a notificação do outro: 404 e nada muda', async () => {
    const alheia = idDe(1);
    const marcar = await json(`/api/notificacoes/${alheia}/lida`, analista, { metodo: 'POST' });
    assert.equal(marcar.status, 404);
    assert.equal(lidaNoBanco(alheia), false);

    db().prepare('UPDATE notificacoes SET lida_em = ? WHERE id = ?').run('2026-11-18T10:00:00.000Z', alheia);
    const desmarcar = await json(`/api/notificacoes/${alheia}/lida`, analista, { metodo: 'DELETE' });
    assert.equal(desmarcar.status, 404);
    const emLote = await json('/api/notificacoes/nao-lidas', analista, {
      metodo: 'POST',
      tipo: 'application/json',
      corpo: JSON.stringify({ ids: [alheia] }),
    });
    assert.equal(emLote.status, 200);
    assert.equal(lidaNoBanco(alheia), true, 'o desfazer em lote ignora id de outro usuário');
    db().prepare('UPDATE notificacoes SET lida_em = NULL WHERE id = ?').run(alheia);

    for (const id of ['0', 'abc', '999999']) {
      const r = await json(`/api/notificacoes/${id}/lida`, gestor, { metodo: 'POST' });
      assert.equal(r.status, 404, id);
    }
  });

  test('ETag: a mesma consulta responde 304 sem corpo até algo mudar', async () => {
    for (const caminho of ['/api/notificacoes/resumo', '/api/notificacoes?filtro=todas']) {
      const primeira = await json(caminho, outroGestor);
      assert.equal(primeira.status, 200);
      assert.ok(primeira.etag);
      assert.match(primeira.r.headers.get('cache-control'), /no-cache/);

      const condicional = await fetch(`${portal.base}${caminho}`, { headers: { cookie: outroGestor, 'If-None-Match': primeira.etag } });
      assert.equal(condicional.status, 304, caminho);
      assert.equal((await condicional.text()).length, 0);

      // Outro usuário com a mesma etiqueta não recebe 304.
      const deOutro = await fetch(`${portal.base}${caminho}`, { headers: { cookie: gestor, 'If-None-Match': primeira.etag } });
      assert.equal(deOutro.status, 200);
      await deOutro.arrayBuffer();
    }

    const antes = await json('/api/notificacoes/resumo', outroGestor);
    await json(`/api/notificacoes/${idDe(2)}/lida`, outroGestor, { metodo: 'POST' });
    const depois = await fetch(`${portal.base}/api/notificacoes/resumo`, { headers: { cookie: outroGestor, 'If-None-Match': antes.etag } });
    assert.equal(depois.status, 200);
    assert.equal((await depois.json()).naoLidas, antes.corpo.naoLidas - 1);
    await json(`/api/notificacoes/${idDe(2)}/lida`, outroGestor, { metodo: 'DELETE' });
  });

  test('marcar uma e desfazer, sem efeito de repetir', async () => {
    const id = idDe(1);
    const marcar = await json(`/api/notificacoes/${id}/lida`, gestor, { metodo: 'POST' });
    assert.equal(marcar.status, 200);
    assert.deepEqual(marcar.corpo, { id, lida: true, naoLidas: 1 });
    const repetir = await json(`/api/notificacoes/${id}/lida`, gestor, { metodo: 'POST' });
    assert.equal(repetir.corpo.naoLidas, 1);

    const naoLidas = await json('/api/notificacoes', gestor);
    assert.equal(naoLidas.corpo.itens.some((i) => i.id === id), false);
    const todas = await json('/api/notificacoes?filtro=todas', gestor);
    assert.equal(todas.corpo.itens.find((i) => i.id === id).lida, true);

    const desfazer = await json(`/api/notificacoes/${id}/lida`, gestor, { metodo: 'DELETE' });
    assert.deepEqual(desfazer.corpo, { id, lida: false, naoLidas: 2 });
  });

  test('marcar todas e desfazer volta exatamente as que foram marcadas', async () => {
    const jaLida = db().prepare('SELECT min(id) AS id FROM notificacoes WHERE usuario_id = 1').get().id;
    db().prepare('UPDATE notificacoes SET lida_em = ? WHERE id = ?').run('2026-11-18T09:00:00.000Z', jaLida);

    const todas = await json('/api/notificacoes/lidas', gestor, { metodo: 'POST' });
    assert.equal(todas.status, 200);
    assert.deepEqual(todas.corpo.ids, [idDe(1)]);
    assert.equal((await json('/api/notificacoes/resumo', gestor)).corpo.naoLidas, 0);

    const desfazer = await json('/api/notificacoes/nao-lidas', gestor, {
      metodo: 'POST',
      tipo: 'application/json',
      corpo: JSON.stringify({ ids: todas.corpo.ids }),
    });
    assert.deepEqual(desfazer.corpo, { naoLidas: 1 });
    assert.equal(lidaNoBanco(jaLida), true, 'a que já estava lida continua lida');
    db().prepare('UPDATE notificacoes SET lida_em = NULL WHERE id = ?').run(jaLida);
  });

  test('pedido malformado responde 400', async () => {
    assert.equal((await json('/api/notificacoes?filtro=outro', gestor)).status, 400);
    assert.equal((await json('/api/notificacoes?pagina=0', gestor)).status, 400);
    for (const corpo of [{}, { ids: [] }, { ids: ['1'] }, { ids: [-1] }, { ids: Array.from({ length: 501 }, (_, i) => i + 1) }]) {
      const r = await json('/api/notificacoes/nao-lidas', gestor, { metodo: 'POST', tipo: 'application/json', corpo: JSON.stringify(corpo) });
      assert.equal(r.status, 400, JSON.stringify(corpo).slice(0, 40));
    }
  });

  test('a página traz o sino com o contador e o nome acessível', async () => {
    const r = await pedir(portal.base, '/notificacoes', { cookie: gestor });
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.match(html, /id="abrir-sino" aria-label="Notificações, 2 não lidas" aria-expanded="false" aria-controls="sino-painel" data-atual="true"/);
    assert.match(html, /<span class="sino-contador" id="sino-contador" aria-hidden="true">2<\/span>/);
    assert.ok(html.includes(`src="${estatico('/js/paginas/notificacoes.js')}"`));
    assert.match(html, /Marcar todas como lidas/);

    // Fora da página de Notificações o sino não fica marcado como atual.
    const inicio = await (await pedir(portal.base, '/', { cookie: gestor })).text();
    assert.match(inicio, /aria-label="Notificações, 2 não lidas" aria-expanded="false" aria-controls="sino-painel">/);
  });

  test('paginação de 50, teto "99+" no contador e página além da última', async () => {
    for (let i = 0; i < 110; i++) criarEvento(db(), { chave: `teste:${i}`, tipo: 'dado_novo', dataCorte: '2026-11-18' });
    const p1 = await json('/api/notificacoes', gestor);
    assert.equal(p1.corpo.total, 112);
    assert.equal(p1.corpo.itens.length, POR_PAGINA);
    const p3 = await json('/api/notificacoes?pagina=3', gestor);
    assert.equal(p3.corpo.itens.length, 12);
    const alem = await json('/api/notificacoes?pagina=9', gestor);
    assert.equal(alem.corpo.pagina, 3);

    const html = await (await pedir(portal.base, '/notificacoes', { cookie: gestor })).text();
    assert.match(html, /aria-label="Notificações, 112 não lidas"/);
    assert.match(html, />99\+<\/span>/);
  });

  test('restaurar a demonstração apaga as notificações e as chaves dos eventos', async () => {
    assert.ok(contar(db(), 'notificacoes') > 0);
    restaurarDemo(db());
    assert.equal(contar(db(), 'notificacoes'), 0);
    assert.equal(contar(db(), 'eventos_notificacao'), 0);
  });
});
