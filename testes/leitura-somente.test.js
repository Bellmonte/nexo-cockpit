// A conexão de leitura recusa escrita, recusa tocar em arquivo fora da base (inclusive a base da
// aplicação) e não deixa a configuração ser afrouxada depois de aberta.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PASTAS, absolutoDaRaiz, caminhoParaDuckdb } from '../servidor/caminhos.js';
import { abrirBaseAtiva } from '../servidor/base-analitica/leitura.js';
import { caminhoSnapshot, contarLinhas, criarContextoTeste, hashArquivo, limparRaiz, prepararRaiz } from './apoio.js';

let raiz;
let ctx;
let leitura;
let hashAntes;

before(async () => {
  raiz = await prepararRaiz();
  ctx = criarContextoTeste(raiz);
  const r = await ctx.carga.executar({ gatilho: 'comando' });
  assert.equal(r.resultado, 'dado_novo', r.motivo);
  leitura = await abrirBaseAtiva(ctx.appDb, raiz);
  hashAntes = hashArquivo(absolutoDaRaiz(raiz, leitura.base.arquivo));
});

after(async () => {
  leitura?.fechar();
  ctx?.fechar();
  await limparRaiz(raiz);
});

const ESCRITAS = {
  'INSERT': "INSERT INTO dim_regiao (regiao, peso_mercado) VALUES ('Teste', 0.1)",
  'UPDATE': 'UPDATE fato_vendas SET margem = 0',
  'DELETE': 'DELETE FROM fato_vendas',
  'CREATE TABLE': 'CREATE TABLE intrusa (a INTEGER)',
  'DROP TABLE': 'DROP TABLE fato_vendas',
  'ALTER TABLE': 'ALTER TABLE fato_vendas ADD COLUMN extra INTEGER',
};

for (const [nome, sql] of Object.entries(ESCRITAS)) {
  test(`recusa ${nome}`, async () => {
    await assert.rejects(leitura.conexao.run(sql), /read-only/i);
  });
}

test('recusa ler arquivo fora da base', async () => {
  const csv = caminhoParaDuckdb(caminhoSnapshot(raiz, 'dim_regiao.csv'));
  await assert.rejects(
    leitura.conexao.run(`SELECT count(*) FROM read_csv('${csv}')`),
    /disabled by configuration/i,
  );
});

test('recusa anexar a base da aplicação', async () => {
  const appDb = caminhoParaDuckdb(absolutoDaRaiz(raiz, PASTAS.appDb));
  await assert.rejects(leitura.conexao.run(`ATTACH '${appDb}' AS aplicacao (TYPE sqlite)`), /disabled|read-only/i);
});

test('recusa gravar arquivo com COPY', async () => {
  const destino = caminhoParaDuckdb(absolutoDaRaiz(raiz, 'var/vazamento.csv'));
  await assert.rejects(leitura.conexao.run(`COPY fato_vendas TO '${destino}'`), /disabled|read-only/i);
});

test('recusa afrouxar a configuração depois de aberta', async () => {
  await assert.rejects(leitura.conexao.run('SET enable_external_access = true'), /locked/i);
  await assert.rejects(leitura.conexao.run("SET access_mode = 'READ_WRITE'"), /locked|cannot/i);
});

test('recusa carregar extensão', async () => {
  await assert.rejects(leitura.conexao.run('LOAD sqlite'), /disabled/i);
});

test('depois de todas as tentativas, a base segue igual', async () => {
  assert.equal(await contarLinhas(leitura.conexao, 'fato_vendas'), 48000);
  assert.equal(await contarLinhas(leitura.conexao, 'dim_regiao'), 5);
  assert.equal(hashArquivo(absolutoDaRaiz(raiz, leitura.base.arquivo)), hashAntes);
});
