// Carga atômica: em qualquer falha o ponteiro e a base anterior ficam intactos e abríveis, inclusive
// quando o arquivo anterior está aberto por um leitor durante a troca. No Windows, arquivo aberto não
// pode ser apagado, e é esse o caso que o teste do leitor aberto exercita.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { PASTAS, absolutoDaRaiz } from '../servidor/caminhos.js';
import { lerBaseAtiva, ultimasCargas } from '../servidor/app-db/cargas.js';
import { abrirBaseAtiva, abrirLeitura } from '../servidor/base-analitica/leitura.js';
import {
  arquivosAnaliticos,
  caminhoSnapshot,
  contarLinhas,
  criarContextoTeste,
  gravarManifestoJson,
  hashArquivo,
  lerManifestoJson,
  limparRaiz,
  prepararRaiz,
} from './apoio.js';

let raiz;
let ctx;
const abertos = [];

beforeEach(async () => {
  raiz = await prepararRaiz();
  ctx = criarContextoTeste(raiz);
});

afterEach(async () => {
  while (abertos.length) abertos.pop().fechar();
  ctx.fechar();
  await limparRaiz(raiz);
});

async function cargaInicial() {
  const r = await ctx.carga.executar({ gatilho: 'comando' });
  assert.equal(r.resultado, 'dado_novo', r.motivo);
  const ativa = lerBaseAtiva(ctx.appDb);
  return { ativa, absoluto: absolutoDaRaiz(raiz, ativa.arquivo) };
}

// O que tem de valer depois de toda falha: ponteiro igual, arquivo anterior byte a byte igual e
// abrível, nenhum arquivo novo deixado para trás e o registro da execução completo.
async function conferirBaseAnteriorIntacta({ ativa, absoluto, hash, arquivosAntes }, desfecho) {
  assert.equal(desfecho.resultado, 'falha');
  assert.ok(desfecho.motivo, 'a falha tem motivo');
  assert.ok(!desfecho.motivo.includes(raiz), 'o motivo não traz caminho absoluto');

  assert.deepEqual(lerBaseAtiva(ctx.appDb), ativa, 'o ponteiro não mudou');
  assert.equal(hashArquivo(absoluto), hash, 'o arquivo anterior não foi alterado');
  assert.deepEqual(arquivosAnaliticos(raiz), arquivosAntes, 'nenhum arquivo novo ficou para trás');

  const nova = await abrirBaseAtiva(ctx.appDb, raiz);
  try {
    assert.equal(await contarLinhas(nova.conexao, 'fato_vendas'), 48000);
  } finally {
    nova.fechar();
  }

  const [registro] = ultimasCargas(ctx.appDb, 1);
  assert.equal(registro.resultado, 'falha');
  assert.ok(registro.inicio && registro.fim, 'início e fim registrados');
  assert.equal(registro.motivo, desfecho.motivo);
}

async function estadoAntes() {
  const { ativa, absoluto } = await cargaInicial();
  return { ativa, absoluto, hash: hashArquivo(absoluto), arquivosAntes: arquivosAnaliticos(raiz) };
}

describe('carga da base analítica', () => {
  test(`roda neste sistema: ${process.platform}`, () => {
    assert.ok(process.platform);
  });

  test('a primeira carga grava um arquivo novo e a segunda reconhece que não há alteração', async () => {
    const { ativa } = await cargaInicial();
    assert.match(path.basename(ativa.arquivo), /^analitica-[0-9TZ]+-[0-9a-f]{4}\.duckdb$/);
    assert.ok(ativa.arquivo.startsWith(`${PASTAS.analitica}/`), 'caminho relativo à raiz');

    const r = await ctx.carga.executar({ gatilho: 'subida' });
    assert.equal(r.resultado, 'sem_alteracao');
    assert.deepEqual(lerBaseAtiva(ctx.appDb), ativa);
    assert.equal(arquivosAnaliticos(raiz).length, 1);

    const [segunda, primeira] = ultimasCargas(ctx.appDb, 2);
    for (const registro of [primeira, segunda]) {
      assert.ok(registro.inicio && registro.fim);
      assert.equal(registro.data_corte, '2026-10-31');
      assert.equal(registro.motivo, null);
    }
    assert.equal(primeira.resultado, 'dado_novo');
    assert.equal(segunda.resultado, 'sem_alteracao');
  });

  test('manifesto adulterado falha, com a base anterior aberta por um leitor durante a carga', async () => {
    const antes = await estadoAntes();
    const leitor = await abrirLeitura(antes.absoluto);
    abertos.push(leitor);

    const manifesto = lerManifestoJson(raiz);
    manifesto.somas.fato_vendas.receita_liquida += 1;
    gravarManifestoJson(raiz, manifesto);

    const r = await ctx.carga.executar({ gatilho: 'manual' });
    assert.match(r.motivo, /receita_liquida divergente/);
    assert.equal(await contarLinhas(leitor.conexao, 'fato_vendas'), 48000, 'o leitor aberto segue lendo');
    await conferirBaseAnteriorIntacta(antes, r);
  });

  test('contagem adulterada no manifesto falha', async () => {
    const antes = await estadoAntes();
    const manifesto = lerManifestoJson(raiz);
    manifesto.linhas.dim_cliente += 1;
    gravarManifestoJson(raiz, manifesto);

    const r = await ctx.carga.executar({ gatilho: 'manual' });
    assert.match(r.motivo, /contagem de dim_cliente divergente/);
    await conferirBaseAnteriorIntacta(antes, r);
  });

  test('CSV truncado no meio de uma linha falha na leitura', async () => {
    const antes = await estadoAntes();
    const csv = caminhoSnapshot(raiz, 'fato_vendas.csv');
    const conteudo = fs.readFileSync(csv);
    fs.writeFileSync(csv, conteudo.subarray(0, Math.floor(conteudo.length / 2)));

    const r = await ctx.carga.executar({ gatilho: 'manual', forcar: true });
    assert.match(r.motivo, /fato_vendas/);
    await conferirBaseAnteriorIntacta(antes, r);
  });

  test('CSV com linhas a menos falha na contagem', async () => {
    const antes = await estadoAntes();
    const csv = caminhoSnapshot(raiz, 'fato_vendas.csv');
    const linhas = fs.readFileSync(csv, 'utf8').split('\n');
    fs.writeFileSync(csv, linhas.slice(0, 1001).join('\n') + '\n');

    const r = await ctx.carga.executar({ gatilho: 'manual', forcar: true });
    assert.match(r.motivo, /contagem de fato_vendas divergente/);
    await conferirBaseAnteriorIntacta(antes, r);
  });

  test('valor ilegível numa coluna de dinheiro falha', async () => {
    const antes = await estadoAntes();
    const csv = caminhoSnapshot(raiz, 'dim_produto.csv');
    const linhas = fs.readFileSync(csv, 'utf8').split('\n');
    const campos = linhas[1].split(',');
    campos[3] = 'abc';
    linhas[1] = campos.join(',');
    fs.writeFileSync(csv, linhas.join('\n'));

    const r = await ctx.carga.executar({ gatilho: 'manual', forcar: true });
    assert.match(r.motivo, /falha ao ler dim_produto\.csv/);
    await conferirBaseAnteriorIntacta(antes, r);
  });

  test('colunas trocadas de lugar no CSV falham antes da leitura', async () => {
    const antes = await estadoAntes();
    const csv = caminhoSnapshot(raiz, 'fato_vendas.csv');
    const texto = fs.readFileSync(csv, 'utf8');
    fs.writeFileSync(csv, texto.replace('receita_bruta,receita_liquida', 'receita_liquida,receita_bruta'));

    const r = await ctx.carga.executar({ gatilho: 'manual', forcar: true });
    assert.match(r.motivo, /cabeçalho de fato_vendas\.csv/);
    await conferirBaseAnteriorIntacta(antes, r);
  });

  test('manifesto ausente falha', async () => {
    const antes = await estadoAntes();
    fs.rmSync(caminhoSnapshot(raiz, '_manifesto.json'));
    const r = await ctx.carga.executar({ gatilho: 'manual' });
    assert.match(r.motivo, /manifesto não encontrado/);
    await conferirBaseAnteriorIntacta(antes, r);
  });

  test('falha depois da validação e antes da troca não move o ponteiro', async () => {
    const antes = await estadoAntes();
    const leitor = await abrirLeitura(antes.absoluto);
    abertos.push(leitor);

    const r = await ctx.carga.executar({
      gatilho: 'manual',
      forcar: true,
      antesDaTroca: async () => {
        throw new Error('queda simulada antes da troca');
      },
    });
    assert.match(r.motivo, /queda simulada/);
    await conferirBaseAnteriorIntacta(antes, r);
  });

  test('no modo feed sem rede, a falha não toca na base anterior', async () => {
    const antes = await estadoAntes();
    ctx.fechar();
    ctx = criarContextoTeste(raiz, { BASE_MODO: 'feed' });
    const r = await ctx.carga.executar({ gatilho: 'subida' });
    assert.equal(r.tipoFalha, 'rede');
    assert.match(r.motivo, /sem acesso ao feed ao baixar _manifesto\.json/);
    assert.equal(r.reserva, undefined, 'com base válida, o snapshot de reserva não entra');
    await conferirBaseAnteriorIntacta(antes, r);
  });

  test('trocas com o arquivo antigo aberto: a carga segue, a retenção espera e guarda três', async () => {
    const primeira = await cargaInicial();
    const leitor = await abrirLeitura(primeira.absoluto);
    abertos.push(leitor);

    for (let i = 0; i < 3; i++) {
      const r = await ctx.carga.executar({ gatilho: 'manual', forcar: true });
      assert.equal(r.resultado, 'dado_novo', r.motivo);
    }
    const ativa = lerBaseAtiva(ctx.appDb);
    assert.notEqual(ativa.arquivo, primeira.ativa.arquivo, 'o ponteiro foi para a carga mais nova');

    const nomePrimeira = path.basename(primeira.absoluto);
    if (process.platform === 'win32') {
      // O Windows recusa apagar arquivo aberto. A carga não pode falhar por isso.
      assert.ok(fs.existsSync(primeira.absoluto), 'o arquivo aberto continua no disco');
      assert.ok(ctx.log.linhas.some((l) => l.includes('em uso')), 'o adiamento foi registrado');
    }
    assert.equal(await contarLinhas(leitor.conexao, 'fato_vendas'), 48000, 'o leitor antigo segue lendo');

    const nova = await abrirBaseAtiva(ctx.appDb, raiz);
    abertos.push(nova);
    assert.equal(await contarLinhas(nova.conexao, 'fato_vendas'), 48000);

    abertos.shift().fechar();
    const limpeza = await ctx.carga.limparAntigas();
    assert.ok(!fs.existsSync(primeira.absoluto), 'fechado o leitor, o arquivo antigo sai');
    if (process.platform === 'win32') assert.ok(limpeza.removidos.includes(nomePrimeira));
    assert.equal(arquivosAnaliticos(raiz).length, 3, 'três cargas guardadas');
    assert.ok(arquivosAnaliticos(raiz).includes(path.basename(ativa.arquivo)));
  });

  test('duas cargas pedidas ao mesmo tempo viram uma só', async () => {
    const [a, b] = await Promise.all([
      ctx.carga.executar({ gatilho: 'manual' }),
      ctx.carga.executar({ gatilho: 'agendada' }),
    ]);
    assert.equal(a, b);
    assert.equal(ultimasCargas(ctx.appDb, 10).length, 1);
  });

  test('carga interrompida por queda do processo vira falha e o arquivo dela é limpo', async () => {
    const { ativa } = await cargaInicial();
    ctx.appDb
      .prepare("INSERT INTO cargas (modo, gatilho, inicio) VALUES ('snapshot', 'subida', ?)")
      .run(new Date().toISOString());
    const orfao = absolutoDaRaiz(raiz, `${PASTAS.analitica}/analitica-20260101T000000000Z-abcd.duckdb`);
    fs.writeFileSync(orfao, 'resto de carga interrompida');

    const { encerradas } = await ctx.carga.recuperar();
    assert.equal(encerradas, 1);
    assert.ok(!fs.existsSync(orfao));
    const [registro] = ultimasCargas(ctx.appDb, 1);
    assert.equal(registro.resultado, 'falha');
    assert.match(registro.motivo, /interrompida/);
    assert.deepEqual(lerBaseAtiva(ctx.appDb), ativa);
  });
});
