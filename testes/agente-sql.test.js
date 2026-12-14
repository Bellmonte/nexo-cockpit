// Ferramenta de SQL do agente (RF-22, RNF-07 e RNF-33): só uma instrução SELECT, nenhuma escrita,
// nenhum arquivo fora da base, tempo limite com interrupção e o corte de 201 lidas, 200 exibidas e 30
// ao modelo. E a ferramenta de status, que lê o mesmo estado do monitoramento.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { criarFerramentas } from '../servidor/agente/ferramentas.js';
import { executarSql, LIMITE_SQL, RecusaDeSql, resultadoParaModelo } from '../servidor/agente/sql.js';
import { caminhoParaDuckdb } from '../servidor/caminhos.js';
import { caminhoSnapshot, contarLinhas, criarContextoTeste, limparRaiz, prepararRaiz } from './apoio.js';

let raiz;
let ctx;
let ferramentas;

before(async () => {
  raiz = await prepararRaiz();
  ctx = criarContextoTeste(raiz);
  const r = await ctx.carga.executar({ gatilho: 'comando' });
  assert.equal(r.resultado, 'dado_novo', r.motivo);
  ferramentas = criarFerramentas(ctx);
});

after(async () => {
  ctx?.fechar();
  await limparRaiz(raiz);
});

async function recusa(sql, codigo) {
  await assert.rejects(executarSql(ctx.leitor, sql), (erro) => erro instanceof RecusaDeSql && erro.codigo === codigo, `${codigo}: ${sql}`);
}

test('SELECT devolve colunas e linhas, com dinheiro em texto exato', async () => {
  const r = await executarSql(ctx.leitor, 'SELECT regiao, sum(receita_liquida) AS receita FROM fato_vendas GROUP BY regiao ORDER BY regiao');
  assert.deepEqual(r.colunas, ['regiao', 'receita']);
  assert.equal(r.linhas.length, 5);
  assert.equal(typeof r.linhas[0][1], 'string');
  assert.match(r.linhas[0][1], /^\d+\.\d{2}$/);
  assert.equal(r.truncado, false);
  assert.equal(r.dataCorte, '2026-10-31');
  // WITH também é leitura.
  const cte = await executarSql(ctx.leitor, 'WITH t AS (SELECT count(*) AS n FROM fato_vendas) SELECT n FROM t');
  assert.deepEqual(cte.linhas, [['48000']]);
});

test('escrita e comando que não é SELECT são recusados, e a base segue igual', async () => {
  for (const sql of [
    "INSERT INTO dim_regiao VALUES ('Teste', 0.1)",
    'UPDATE fato_vendas SET margem = 0',
    'DELETE FROM fato_vendas',
    'CREATE TABLE intrusa (a INTEGER)',
    'DROP TABLE fato_vendas',
    'ALTER TABLE fato_vendas ADD COLUMN x INTEGER',
    "COPY fato_vendas TO 'saida.csv'",
    "ATTACH 'outra.db' AS outra",
    'SET threads = 8',
    'EXPLAIN SELECT 1',
    'LOAD sqlite',
  ]) {
    // A trava do texto recusa pelo tipo da instrução; o que o banco já barra ao preparar (arquivo e
    // anexo com o acesso externo desligado) chega como erro do banco. Nos dois casos nada roda.
    await assert.rejects(
      executarSql(ctx.leitor, sql),
      (erro) => (erro instanceof RecusaDeSql && erro.codigo === 'nao_select') || /disabled by configuration|read-only/i.test(erro.message),
      sql,
    );
    assert.equal((await ferramentas.executar('consultar_base', JSON.stringify({ sql }))).ok, false, sql);
  }
  assert.equal(await ctx.leitor.consultar((c) => contarLinhas(c, 'fato_vendas')), 48000);
});

test('mais de uma instrução é recusada, inclusive SELECT seguido de escrita', async () => {
  await recusa('SELECT 1; SELECT 2', 'varias');
  await recusa('SELECT 1; DROP TABLE fato_vendas', 'varias');
  await recusa('   ', 'vazia');
  await recusa(`SELECT '${'a'.repeat(LIMITE_SQL.caracteres)}'`, 'longa');
});

test('arquivo fora da base é recusado pelo banco, e o caminho não volta ao modelo', async () => {
  const csv = caminhoParaDuckdb(caminhoSnapshot(raiz, 'dim_regiao.csv'));
  const r = await ferramentas.executar('consultar_base', JSON.stringify({ sql: `SELECT * FROM read_csv('${csv}')` }));
  assert.equal(r.ok, false);
  assert.match(r.paraModelo.erro, /O banco recusou a consulta/);
  assert.ok(!r.paraModelo.erro.includes(raiz), 'o caminho da máquina não aparece');
});

test('corte de linhas: lê 201, mostra 200 e avisa; ao modelo vão 30', async () => {
  const tudo = await executarSql(ctx.leitor, 'SELECT venda_id FROM fato_vendas ORDER BY venda_id');
  assert.equal(tudo.linhas.length, LIMITE_SQL.exibidas);
  assert.equal(tudo.truncado, true);
  const exatas = await executarSql(ctx.leitor, 'SELECT venda_id FROM fato_vendas ORDER BY venda_id LIMIT 200');
  assert.equal(exatas.linhas.length, 200);
  assert.equal(exatas.truncado, false);
  const umaAMais = await executarSql(ctx.leitor, 'SELECT venda_id FROM fato_vendas ORDER BY venda_id LIMIT 201');
  assert.equal(umaAMais.truncado, true);

  const aoModelo = resultadoParaModelo(tudo);
  assert.equal(aoModelo.linhas.length, LIMITE_SQL.aoModelo);
  assert.equal(aoModelo.linhas_no_resultado, 'mais de 200');
  assert.match(aoModelo.avisos[0], /Agregue ou filtre/);
  const poucas = resultadoParaModelo(await executarSql(ctx.leitor, 'SELECT regiao FROM dim_regiao'));
  assert.deepEqual(poucas.avisos, []);
});

test('consulta que passa do tempo limite é interrompida', async () => {
  await assert.rejects(
    executarSql(ctx.leitor, 'SELECT count(*) FROM fato_vendas a, fato_vendas b, fato_vendas c', { tempoMs: 50 }),
    (erro) => erro instanceof RecusaDeSql && erro.codigo === 'tempo',
  );
  // A conexão seguinte funciona normalmente.
  const r = await executarSql(ctx.leitor, 'SELECT 1 AS um');
  assert.deepEqual(r.linhas, [[1]]);
});

test('despacho: ferramenta inexistente e argumento ilegível voltam como erro, sem lançar', async () => {
  assert.match((await ferramentas.executar('apagar_tudo', '{}')).paraModelo.erro, /Ferramenta inexistente/);
  assert.match((await ferramentas.executar('consultar_base', '{sql:')).paraModelo.erro, /JSON válido/);
  assert.match((await ferramentas.executar('consultar_base', '{}')).paraModelo.erro, /vazia/);
  assert.match((await ferramentas.executar('toString', '{}')).paraModelo.erro, /Ferramenta inexistente/);
});

test('status da base traz o modo, a data de corte e a última carga', async () => {
  const r = await ferramentas.executar('status_da_base', '');
  assert.equal(r.ok, true);
  assert.equal(r.paraModelo.modo, 'snapshot');
  assert.equal(r.paraModelo.situacao, 'demonstracao_data_fixa');
  assert.equal(r.paraModelo.data_corte, '2026-10-31');
  assert.equal(r.paraModelo.ultima_carga.resultado, 'dado_novo');
});

test('sem base carregada, a consulta diz isso', async () => {
  const outraRaiz = await prepararRaiz();
  const vazio = criarContextoTeste(outraRaiz);
  try {
    await assert.rejects(executarSql(vazio.leitor, 'SELECT 1'), (erro) => erro.codigo === 'sem_base');
  } finally {
    vazio.fechar();
    await limparRaiz(outraRaiz);
  }
});

test('no máximo duas consultas do agente rodam ao mesmo tempo, e as demais esperam a vez', async () => {
  // docs/estresse.md, D1: consultas simultâneas tomavam o pool de threads e paravam os painéis.
  let agora = 0;
  let pico = 0;
  const leitorLento = {
    async consultar() {
      agora += 1;
      pico = Math.max(pico, agora);
      await new Promise((ok) => setTimeout(ok, 25));
      agora -= 1;
      return { colunas: ['um'], tipos: ['INTEGER'], linhas: [{ um: 1 }], truncado: false, dataCorte: '2026-10-31' };
    },
  };
  const resultados = await Promise.all(Array.from({ length: 6 }, () => executarSql(leitorLento, 'SELECT 1 AS um')));
  assert.equal(resultados.length, 6);
  assert.equal(pico, LIMITE_SQL.simultaneas);
  assert.equal(LIMITE_SQL.simultaneas, 2);
});
