// Monitoramento (RF-18 e RF-19) e o "atualizar agora": estado para analista e administrador,
// histórico das últimas 7 execuções, 403 com evento no log para quem não pode, carga manual em
// segundo plano, a tela servida só a quem tem o perfil e o selo com os estados do modo feed.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { entrarComo, limparRaiz, pedir, prepararRaiz, subirPortal } from './apoio.js';
import { estatico } from '../servidor/estaticos.js';

const ESTADO = '/api/monitoramento/estado';
const ATUALIZAR = '/api/monitoramento/atualizar';

let raiz;
let portal;
let gestor;
let analista;
let administrador;

async function json(caminho, cookie, metodo = 'GET') {
  const r = await pedir(portal.base, caminho, { cookie, metodo });
  return { status: r.status, corpo: await r.json() };
}

function ultimoNegado() {
  return portal.ctx.appDb
    .prepare("SELECT usuario_id, perfil, rota FROM log_acesso WHERE evento = 'acesso_negado' ORDER BY id DESC LIMIT 1")
    .get();
}

async function esperarFimDaCarga(cookie) {
  for (let i = 0; i < 100; i++) {
    const { corpo } = await json(ESTADO, cookie);
    if (!corpo.cargaEmAndamento) return corpo;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  throw new Error('a carga não terminou a tempo');
}

before(async () => {
  raiz = await prepararRaiz();
  portal = await subirPortal(raiz);
  gestor = await entrarComo(portal.base, 1);
  analista = await entrarComo(portal.base, 3);
  administrador = await entrarComo(portal.base, 5);
});

after(async () => {
  await portal?.derrubar();
  await limparRaiz(raiz);
});

describe('monitoramento', () => {
  test('antes de qualquer carga: base indisponível e histórico vazio', async () => {
    const { status, corpo } = await json(ESTADO, analista);
    assert.equal(status, 200);
    assert.equal(corpo.situacao, 'sem_base');
    assert.equal(corpo.base, null);
    assert.deepEqual(corpo.historico, []);
    assert.equal(corpo.ultimaBemSucedida, null);
  });

  test('o analista lê o estado, sem o botão de atualizar', async () => {
    const r = await portal.ctx.carga.executar({ gatilho: 'subida' });
    assert.equal(r.resultado, 'dado_novo', r.motivo);
    const { status, corpo } = await json(ESTADO, analista);
    assert.equal(status, 200);
    assert.ok(!Number.isNaN(Date.parse(corpo.geradoEm)), 'carimbo de gerado em');
    assert.equal(corpo.modo, 'snapshot');
    assert.equal(corpo.situacao, 'demonstracao_data_fixa');
    assert.equal(corpo.base.dataCorte, '2026-10-31');
    assert.equal(corpo.base.origem, 'snapshot');
    assert.equal(corpo.ultimaBemSucedida.resultado, 'dado_novo');
    assert.equal(corpo.proximaVerificacao, null, 'no snapshot não há verificação periódica');
    assert.equal(corpo.toleranciaUtc, null);
    assert.equal(corpo.podeAtualizar, false);
    const [execucao] = corpo.historico;
    assert.equal(execucao.gatilho, 'subida');
    assert.equal(execucao.resultado, 'dado_novo');
    assert.equal(execucao.dataCorte, '2026-10-31');
    assert.ok(execucao.duracaoMs >= 0);
    assert.ok(!JSON.stringify(corpo).includes('.duckdb'), 'a API não expõe o arquivo');
  });

  test('o gestor recebe 403 no estado, com o evento no log', async () => {
    const { status } = await json(ESTADO, gestor);
    assert.equal(status, 403);
    assert.deepEqual({ ...ultimoNegado() }, { usuario_id: 1, perfil: 'gestor', rota: ESTADO });
  });

  test('o analista recebe 403 no atualizar agora, com o evento no log, e nenhuma carga roda', async () => {
    const antes = (await json(ESTADO, analista)).corpo.historico.length;
    const { status, corpo } = await json(ATUALIZAR, analista, 'POST');
    assert.equal(status, 403);
    assert.equal(corpo.erro, 'Esta área não faz parte do seu perfil.');
    assert.deepEqual({ ...ultimoNegado() }, { usuario_id: 3, perfil: 'analista', rota: ATUALIZAR });
    assert.equal((await json(ESTADO, analista)).corpo.historico.length, antes);
    assert.equal((await json(ATUALIZAR, gestor, 'POST')).status, 403);
    assert.equal((await pedir(portal.base, ATUALIZAR, { metodo: 'POST' })).status, 401);
  });

  test('o administrador atualiza agora: 202 e a carga manual roda em segundo plano', async () => {
    const { corpo: estado } = await json(ESTADO, administrador);
    assert.equal(estado.podeAtualizar, true);
    const { status, corpo } = await json(ATUALIZAR, administrador, 'POST');
    assert.equal(status, 202);
    assert.equal(corpo.iniciada, true);
    const fim = await esperarFimDaCarga(administrador);
    assert.equal(fim.historico[0].gatilho, 'manual');
    assert.equal(fim.historico[0].resultado, 'sem_alteracao');
  });

  test('o histórico mostra só as últimas 7 execuções, da mais recente para a mais antiga', async () => {
    for (let i = 0; i < 8; i++) await portal.ctx.carga.executar({ gatilho: 'comando' });
    const { corpo } = await json(ESTADO, analista);
    assert.equal(corpo.historico.length, 7);
    const ids = corpo.historico.map((h) => h.id);
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
  });

  test('a tela abre para analista e administrador, com o código restrito, e é negada ao gestor', async () => {
    for (const cookie of [analista, administrador]) {
      const r = await pedir(portal.base, '/monitoramento', { cookie });
      assert.equal(r.status, 200);
      const html = await r.text();
      assert.match(html, /<h1>Monitoramento<\/h1>/);
      assert.ok(html.includes(estatico('/restrito/js/paginas/monitoramento.js')));
      assert.match(html, /id="aviso-flutuante" role="status"/);
      assert.match(html, /Últimas 7 execuções/);
    }
    const negada = await pedir(portal.base, '/monitoramento', { cookie: gestor });
    assert.equal(negada.status, 403);
    assert.doesNotMatch(await negada.text(), /restrito\/js/);
    assert.equal((await pedir(portal.base, '/restrito/js/paginas/monitoramento.js', { cookie: gestor })).status, 403);
  });
});

describe('selo no modo feed', () => {
  let outraRaiz;
  let outro;

  before(async () => {
    outraRaiz = await prepararRaiz();
    // Feed numa porta local sem ninguém: sem base, o snapshot entra como reserva em modo offline.
    outro = await subirPortal(outraRaiz, { BASE_MODO: 'feed' });
  });

  after(async () => {
    await outro?.derrubar();
    await limparRaiz(outraRaiz);
  });

  test('sem rede, /api/saude e o monitoramento dizem modo offline com a reserva do snapshot', async () => {
    const r = await outro.ctx.carga.executar({ gatilho: 'subida' });
    assert.equal(r.tipoFalha, 'rede');
    const saude = await (await fetch(`${outro.base}/api/saude`)).json();
    assert.equal(saude.modo, 'feed');
    assert.equal(saude.situacao, 'offline');
    assert.equal(saude.base.origem, 'snapshot');

    const cookie = await entrarComo(outro.base, 5);
    const corpo = await (await pedir(outro.base, ESTADO, { cookie })).json();
    assert.equal(corpo.situacao, 'offline');
    assert.equal(corpo.toleranciaUtc, '08:00');
    assert.equal(corpo.intervaloMinutos, 60);
    assert.match(corpo.historico.find((h) => h.modo === 'feed').motivo, /sem acesso ao feed/);
  });
});
