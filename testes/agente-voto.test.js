// Voto nas respostas do agente (RF-31) e a conversa da sessão (RF-30), contra o provedor falso local:
// criar, trocar e desfazer o voto; pergunta, resposta, SQL e modelo saem do registro do servidor e
// nunca do corpo; resposta de outra sessão é recusada; o voto aparece na administração; a conversa
// é remontada e apagada pela nova conversa. E a tela do agente servida com o que ela precisa.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { estatico } from '../servidor/estaticos.js';
import { entrarComo, limparRaiz, pedir, prepararRaiz, subirPortal } from './apoio.js';
import { lerSse, subirProvedorFalso } from './provedor-falso.js';

const CHAVE = 'chave-de-teste-nexo-0002';
const MODELO = 'modelo-de-teste';

let raiz;
let portal;
let provedor;

before(async () => {
  provedor = await subirProvedorFalso();
  raiz = await prepararRaiz();
  portal = await subirPortal(raiz, { LLM_BASE_URL: provedor.baseUrl, LLM_MODELO: MODELO, LLM_CHAVE: CHAVE });
  await portal.ctx.carga.executar({ gatilho: 'comando' });
});

beforeEach(() => {
  portal.ctx.appDb.exec('DELETE FROM feedbacks');
});

after(async () => {
  await portal.derrubar();
  await provedor.derrubar();
  await limparRaiz(raiz);
});

async function perguntar(cookie, pergunta, passos) {
  provedor.roteiro(passos);
  const r = await fetch(`${portal.base}/api/agente/perguntar`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ pergunta }),
  });
  const { eventos } = lerSse(await r.text());
  return eventos.find((e) => e.evento === 'fim').dados;
}

function votar(cookie, respostaId, corpo, metodo = 'PUT') {
  return fetch(`${portal.base}/api/agente/respostas/${encodeURIComponent(respostaId)}/voto`, {
    method: metodo,
    headers: { cookie, 'content-type': 'application/json' },
    body: metodo === 'PUT' ? JSON.stringify(corpo) : undefined,
  });
}

function linhas() {
  return portal.ctx.appDb.prepare('SELECT resposta_id, usuario_id, perfil, voto, pergunta, resposta, sql, modelo, momento FROM feedbacks ORDER BY id').all().map((l) => ({ ...l }));
}

const SQL = 'SELECT count(*) AS vendas FROM fato_vendas';

test('criar, trocar e desfazer: uma linha por pessoa e resposta, com o retrato vindo do servidor', async () => {
  const analista = await entrarComo(portal.base, 3);
  const fim = await perguntar(analista, 'Quantas vendas há?', [{ ferramenta: 'consultar_base', argumentos: { sql: SQL } }, { texto: ['São 48.000 vendas.'] }]);

  // O corpo tenta trocar pergunta, resposta, SQL, modelo, usuário e perfil: só o voto vale.
  const r1 = await votar(analista, fim.respostaId, {
    voto: 'util',
    pergunta: 'inventada',
    resposta: 'inventada',
    sql: 'DROP TABLE x',
    modelo: 'outro',
    usuarioId: 5,
    perfil: 'administrador',
  });
  assert.equal(r1.status, 200);
  assert.deepEqual(await r1.json(), { respostaId: fim.respostaId, voto: 'util' });
  let [linha] = linhas();
  assert.deepEqual(
    { ...linha, momento: undefined },
    { resposta_id: fim.respostaId, usuario_id: 3, perfil: 'analista', voto: 'util', pergunta: 'Quantas vendas há?', resposta: 'São 48.000 vendas.', sql: SQL, modelo: MODELO, momento: undefined },
  );
  const primeiroMomento = linha.momento;

  // Trocar atualiza só voto e momento, sem linha nova.
  await new Promise((ok) => setTimeout(ok, 5));
  const r2 = await votar(analista, fim.respostaId, { voto: 'nao_util' });
  assert.deepEqual(await r2.json(), { respostaId: fim.respostaId, voto: 'nao_util' });
  const depois = linhas();
  assert.equal(depois.length, 1);
  [linha] = depois;
  assert.equal(linha.voto, 'nao_util');
  assert.ok(linha.momento > primeiroMomento);
  assert.equal(linha.pergunta, 'Quantas vendas há?');

  // Votar igual de novo é idempotente.
  await votar(analista, fim.respostaId, { voto: 'nao_util' });
  assert.equal(linhas().length, 1);

  // Desfazer apaga a linha.
  const r3 = await votar(analista, fim.respostaId, null, 'DELETE');
  assert.deepEqual(await r3.json(), { respostaId: fim.respostaId, voto: null });
  assert.deepEqual(linhas(), []);
});

test('voto inválido, resposta inexistente e resposta de outra sessão são recusados', async () => {
  const gestor = await entrarComo(portal.base, 1);
  const outro = await entrarComo(portal.base, 2);
  const fim = await perguntar(gestor, 'Oi?', [{ texto: ['Olá.'] }]);

  assert.equal((await votar(gestor, fim.respostaId, { voto: 'talvez' })).status, 400);
  assert.equal((await votar(gestor, fim.respostaId, {})).status, 400);
  assert.equal((await votar(gestor, 'nao-existe', { voto: 'util' })).status, 404);
  assert.equal((await votar(gestor, 'x'.repeat(300), { voto: 'util' })).status, 404);

  // Outra pessoa não vota na resposta que não é da sessão dela, nem desfaz.
  const alheio = await votar(outro, fim.respostaId, { voto: 'util' });
  assert.equal(alheio.status, 404);
  assert.equal((await votar(outro, fim.respostaId, null, 'DELETE')).status, 404);
  // A mesma pessoa, em outra sessão, também não.
  const gestorDeNovo = await entrarComo(portal.base, 1);
  assert.equal((await votar(gestorDeNovo, fim.respostaId, { voto: 'util' })).status, 404);
  assert.deepEqual(linhas(), []);

  // Sem sessão, 401.
  const semSessao = await fetch(`${portal.base}/api/agente/respostas/${fim.respostaId}/voto`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"voto":"util"}' });
  assert.equal(semSessao.status, 401);
});

test('o voto de cada pessoa é dela: dois usuários, duas linhas, e cada um desfaz só o seu', async () => {
  const a = await entrarComo(portal.base, 3);
  const b = await entrarComo(portal.base, 4);
  const fimA = await perguntar(a, 'Pergunta de A', [{ texto: ['Resposta de A.'] }]);
  const fimB = await perguntar(b, 'Pergunta de B', [{ texto: ['Resposta de B.'] }]);
  await votar(a, fimA.respostaId, { voto: 'util' });
  await votar(b, fimB.respostaId, { voto: 'nao_util' });
  assert.equal(linhas().length, 2);
  await votar(b, fimB.respostaId, null, 'DELETE');
  assert.deepEqual(linhas().map((l) => [l.usuario_id, l.voto]), [[3, 'util']]);
});

test('o voto aparece na aba Feedbacks da administração', async () => {
  const analista = await entrarComo(portal.base, 3);
  const fim = await perguntar(analista, 'Quantas vendas há?', [{ ferramenta: 'consultar_base', argumentos: { sql: SQL } }, { texto: ['São 48.000.'] }]);
  await votar(analista, fim.respostaId, { voto: 'util' });
  const admin = await entrarComo(portal.base, 5);
  const corpo = await (await pedir(portal.base, '/api/administracao/feedbacks', { cookie: admin })).json();
  assert.equal(corpo.total, 1);
  assert.equal(corpo.uteis, 1);
  const [item] = corpo.itens;
  assert.equal(item.pergunta, 'Quantas vendas há?');
  assert.equal(item.sql, SQL);
  assert.equal(item.modelo, MODELO);
  assert.equal(item.perfil, 'analista');
});

test('a conversa volta ao recarregar, com consultas e voto, e a nova conversa apaga tudo', async () => {
  const gestor = await entrarComo(portal.base, 1);
  const fim = await perguntar(gestor, 'Quantas vendas?', [{ ferramenta: 'consultar_base', argumentos: { sql: SQL } }, { texto: ['48.000.'] }]);
  await votar(gestor, fim.respostaId, { voto: 'util' });

  const conversa = await (await pedir(portal.base, '/api/agente/conversa', { cookie: gestor })).json();
  assert.equal(conversa.mensagens.length, 1);
  const [m] = conversa.mensagens;
  assert.equal(m.respostaId, fim.respostaId);
  assert.equal(m.pergunta, 'Quantas vendas?');
  assert.equal(m.resposta, '48.000.');
  assert.equal(m.modelo, MODELO);
  assert.equal(m.dataCorte, '2026-10-31');
  assert.equal(m.voto, 'util');
  assert.deepEqual(m.consultas[0].colunas, ['vendas']);
  assert.deepEqual(m.consultas[0].tipos, ['BIGINT']);
  assert.deepEqual(m.consultas[0].linhas, [['48000']]);

  // Outra pessoa não vê essa conversa.
  const outro = await entrarComo(portal.base, 2);
  assert.deepEqual((await (await pedir(portal.base, '/api/agente/conversa', { cookie: outro })).json()).mensagens, []);

  const apagar = await fetch(`${portal.base}/api/agente/conversa`, { method: 'DELETE', headers: { cookie: gestor } });
  assert.equal(apagar.status, 204);
  assert.deepEqual((await (await pedir(portal.base, '/api/agente/conversa', { cookie: gestor })).json()).mensagens, []);
  // A resposta saiu da conversa e não pode mais ser avaliada; o voto já dado continua registrado.
  assert.equal((await votar(gestor, fim.respostaId, { voto: 'nao_util' })).status, 404);
  assert.equal(linhas().length, 1);
  // O histórico também saiu: a próxima pergunta vai sozinha ao modelo.
  await perguntar(gestor, 'Nova', [{ texto: ['Ok.'] }]);
  assert.equal(provedor.recebidos[0].corpo.messages.length, 2);
});

test('a tela do agente carrega o script e a folha dela, e traz a caixa, os exemplos e o aviso sem chave', async () => {
  const gestor = await entrarComo(portal.base, 1);
  const html = await (await pedir(portal.base, '/agente', { cookie: gestor })).text();
  assert.ok(html.includes(`src="${estatico('/js/paginas/agente.js')}"`));
  assert.ok(html.includes(`href="${estatico('/css/agente.css')}"`));
  assert.match(html, /<label class="so-leitor" for="pergunta">Pergunta sobre os dados<\/label>/);
  assert.match(html, /maxlength="1000"/);
  assert.equal((html.match(/data-exemplo/g) ?? []).length, 4);
  assert.match(html, /id="agente-anuncio" role="status"/);
  assert.match(html, /O agente ainda não foi configurado/);
  assert.match(html, /<code>LLM_BASE_URL<\/code>, <code>LLM_MODELO<\/code> e <code>LLM_CHAVE<\/code>/);
  assert.match(html, /Começar uma conversa nova\?/);
  assert.doesNotMatch(html, /style=/);
  assert.ok(!html.includes(CHAVE) && !html.includes(provedor.baseUrl));
  const js = await (await pedir(portal.base, estatico('/js/paginas/agente.js'))).text();
  assert.match(js, /\/api\/agente\/perguntar/);
  assert.doesNotMatch(js, /innerHTML/);
});
