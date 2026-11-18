// Paridade da carga: a base carregada bate com o manifesto em contagem e em soma, com diferença
// máxima de R$ 0,01, e bate com o CSV somado linha a linha fora do banco.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { absolutoDaRaiz } from '../servidor/caminhos.js';
import { abrirBaseAtiva } from '../servidor/base-analitica/leitura.js';
import { NOMES_TABELAS, SOMAS_FATO } from '../servidor/base-analitica/esquema.js';
import { centavosDeNumero, centavosDeTexto } from '../servidor/base-analitica/manifesto.js';
import { caminhoSnapshot, contarLinhas, criarContextoTeste, lerManifestoJson, limparRaiz, prepararRaiz } from './apoio.js';

let raiz;
let ctx;
let leitura;
let manifesto;

before(async () => {
  raiz = await prepararRaiz();
  ctx = criarContextoTeste(raiz);
  const r = await ctx.carga.executar({ gatilho: 'comando' });
  assert.equal(r.resultado, 'dado_novo', r.motivo);
  leitura = await abrirBaseAtiva(ctx.appDb, raiz);
  manifesto = lerManifestoJson(raiz);
});

after(async () => {
  leitura?.fechar();
  ctx?.fechar();
  await limparRaiz(raiz);
});

test('a contagem de cada tabela é a do manifesto', async () => {
  for (const tabela of NOMES_TABELAS) {
    assert.equal(await contarLinhas(leitura.conexao, tabela), manifesto.linhas[tabela], tabela);
  }
});

test('as somas do fato batem com o manifesto, com diferença máxima de R$ 0,01', async () => {
  const colunas = Object.keys(SOMAS_FATO);
  const r = await leitura.conexao.runAndReadAll(
    `SELECT ${colunas.map((c) => `sum(${c})::VARCHAR AS ${c}`).join(', ')} FROM fato_vendas`,
  );
  const somas = r.getRowObjectsJS()[0];
  for (const coluna of colunas) {
    const esperado = manifesto.somas.fato_vendas[coluna];
    if (SOMAS_FATO[coluna] === 'inteiro') {
      assert.equal(BigInt(somas[coluna]), BigInt(esperado), coluna);
    } else {
      const diferenca = centavosDeTexto(somas[coluna]) - centavosDeNumero(esperado);
      assert.ok(diferenca <= 1n && diferenca >= -1n, `${coluna}: base ${somas[coluna]}, manifesto ${esperado}`);
    }
  }
});

test('a soma da base é exata frente ao CSV somado fora do banco', async () => {
  const linhas = fs.readFileSync(caminhoSnapshot(raiz, 'fato_vendas.csv'), 'utf8').trim().split(/\r?\n/);
  const cabecalho = linhas[0].split(',');
  const indice = cabecalho.indexOf('receita_liquida');
  let centavos = 0n;
  for (const linha of linhas.slice(1)) centavos += centavosDeTexto(linha.split(',')[indice]);

  const r = await leitura.conexao.runAndReadAll('SELECT sum(receita_liquida)::VARCHAR AS total FROM fato_vendas');
  assert.equal(centavosDeTexto(r.getRowObjectsJS()[0].total), centavos);
});

test('dinheiro é DECIMAL(18,2) e nenhuma coluna ficou com tipo inferido', async () => {
  const r = await leitura.conexao.runAndReadAll(
    `SELECT table_name, column_name, data_type FROM information_schema.columns ORDER BY table_name, ordinal_position`,
  );
  const tipos = Object.fromEntries(r.getRowObjectsJS().map((l) => [`${l.table_name}.${l.column_name}`, l.data_type]));
  for (const coluna of ['receita_bruta', 'receita_liquida', 'custo_total', 'margem']) {
    assert.equal(tipos[`fato_vendas.${coluna}`], 'DECIMAL(18,2)', coluna);
  }
  assert.equal(tipos['dim_produto.preco_tabela'], 'DECIMAL(18,2)');
  assert.equal(tipos['dim_produto.custo_unitario'], 'DECIMAL(18,2)');
  assert.equal(tipos['fato_vendas.data'], 'DATE');
  assert.ok(!Object.values(tipos).includes('DOUBLE'), 'nenhuma coluna em ponto flutuante');
});

test('a data de corte registrada é parametros.hoje do manifesto', () => {
  assert.equal(leitura.base.data_corte, manifesto.parametros.hoje);
  assert.equal(leitura.base.origem, 'snapshot');
  assert.ok(!leitura.base.arquivo.includes(':'), 'o ponteiro guarda caminho relativo');
  assert.ok(fs.existsSync(absolutoDaRaiz(raiz, leitura.base.arquivo)));
});
