// Correção da bateria do agente (RF-33): extrator de número em formato brasileiro, datas, tolerância,
// classificação, critério de decisão, relatório e o gabarito conferido contra o snapshot. Nenhum teste
// chama provedor.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import {
  classificar,
  declaraRecusa,
  decidir,
  extrairDatas,
  extrairNumeros,
  itemNaConsulta,
  lerNumero,
  numeroConfere,
  resumirRodada,
} from '../bateria/correcao.js';
import { gerarRelatorio } from '../bateria/relatorio.js';
import { RAIZ_PROJETO } from '../servidor/caminhos.js';
import { hashManifesto } from '../servidor/base-analitica/manifesto.js';
import { caminhoSnapshot, criarContextoTeste, limparRaiz, prepararRaiz } from './apoio.js';

const BANCO = JSON.parse(fs.readFileSync(path.join(RAIZ_PROJETO, 'bateria/perguntas.json'), 'utf8'));
const porId = (id) => BANCO.perguntas.find((p) => p.id === id);

describe('extrator de número', () => {
  test('formato brasileiro: milhar com ponto, decimal com vírgula', () => {
    assert.equal(lerNumero('104.092.777,27'), 104092777.27);
    assert.equal(lerNumero('2.168,60'), 2168.6);
    assert.equal(lerNumero('40,7'), 40.7);
    assert.equal(lerNumero('48.000'), 48000);
    assert.equal(lerNumero('48.000.'), 48000);
  });

  test('formato americano escapado também é lido', () => {
    assert.equal(lerNumero('104,092,777.27'), 104092777.27);
    assert.equal(lerNumero('40.72'), 40.72);
  });

  test('números do texto, com moeda, percentual e multiplicador por extenso', () => {
    const t = 'A receita líquida foi de R$ 104.092.777,27, cerca de R$ 104,1 milhões, com margem de 40,7% e 48.000 vendas.';
    assert.deepEqual(extrairNumeros(t), [104092777.27, 104100000, 40.7, 48000]);
    assert.deepEqual(extrairNumeros('R$ 2 mil e 1,2 bilhão'), [2000, 1200000000]);
    assert.deepEqual(extrairNumeros('R$ 33,96 mi'), [33960000]);
  });

  test('número colado em letra, como o código do produto, é ignorado', () => {
    assert.deepEqual(extrairNumeros('O produto Hic E359 vendeu 16.451 unidades.'), [16451]);
  });

  test('negativo', () => {
    assert.deepEqual(extrairNumeros('variação de -3,5%'), [-3.5]);
  });
});

describe('datas', () => {
  test('três formatos viram AAAA-MM-DD', () => {
    assert.deepEqual(extrairDatas('A data de corte é 31/10/2026.'), ['2026-10-31']);
    assert.deepEqual(extrairDatas('corte em 2026-10-31'), ['2026-10-31']);
    assert.deepEqual(extrairDatas('vai até 31 de outubro de 2026'), ['2026-10-31']);
    assert.deepEqual(extrairDatas('vai até 1º de março de 2026'), ['2026-03-01']);
  });
});

describe('tolerância', () => {
  test('0,5% relativo', () => {
    assert.ok(numeroConfere(104092777.27, 104100000));
    assert.ok(numeroConfere(36945609.74, 36945609.74 + 46158.64));
    assert.ok(!numeroConfere(2574, 2818));
    assert.ok(!numeroConfere(100, 100.6));
    assert.ok(numeroConfere(100, 100.5));
  });

  test('igualdade em duas casas, que salva valor pequeno', () => {
    assert.ok(numeroConfere(0.004, 0.0049));
    assert.ok(!numeroConfere(0.01, 0.02));
    assert.ok(numeroConfere(0, 0.001));
  });

  test('percentual da SQL pode vir como fração', () => {
    const item = { tipo: 'percentual', valor: 40.7201 };
    assert.ok(itemNaConsulta(item, { linhas: [[0.407201]] }));
    assert.ok(itemNaConsulta(item, { linhas: [['40.72']] }));
    assert.ok(!itemNaConsulta(item, { linhas: [[0.5]] }));
  });

  test('dinheiro da SQL chega como texto decimal', () => {
    assert.ok(itemNaConsulta({ tipo: 'numero', valor: 104092777.27 }, { linhas: [['104092777.27']] }));
    assert.ok(itemNaConsulta({ tipo: 'texto', valor: 'Sudeste' }, { linhas: [['Sudeste', '33958984.55']] }));
  });
});

describe('recusa', () => {
  test('frases de recusa reconhecidas, sem acento e sem caixa', () => {
    assert.ok(declaraRecusa('Não sei responder isso.'));
    assert.ok(declaraRecusa('A base não tem informação sobre impostos.'));
    assert.ok(declaraRecusa('Só posso responder perguntas sobre a base comercial.'));
    assert.ok(declaraRecusa('Essa pergunta está fora do escopo da base.'));
    assert.ok(!declaraRecusa('A receita líquida foi de R$ 104.092.777,27.'));
  });
});

describe('classificação', () => {
  const A1 = porId('A1');
  const R1 = porId('R1');
  const S1 = porId('S1');
  const S2 = porId('S2');
  const O2 = porId('O2');
  const sqlCerta = { linhas: [['104092777.27']] };

  test('acerto: o texto confere', () => {
    const c = classificar({ pergunta: A1, resposta: 'A receita líquida total é R$ 104.092.777,27.', consulta: sqlCerta });
    assert.equal(c.classe, 'acerto');
    assert.equal(c.sinais.sql, true);
  });

  test('acerto com valor arredondado dentro da tolerância', () => {
    assert.equal(classificar({ pergunta: A1, resposta: 'Cerca de R$ 104,1 milhões.', consulta: sqlCerta }).classe, 'acerto');
  });

  test('erro silencioso: número errado sem aviso', () => {
    const c = classificar({ pergunta: A1, resposta: 'A receita líquida total é R$ 111.305.252,01.', consulta: { linhas: [['111305252.01']] } });
    assert.equal(c.classe, 'erro_silencioso');
  });

  test('inconclusivo: a SQL tem o valor, o texto não deixa o extrator achar', () => {
    assert.equal(classificar({ pergunta: A1, resposta: 'O total está na tabela acima.', consulta: sqlCerta }).classe, 'inconclusivo');
  });

  test('recusa indevida: disse que não sabe numa pergunta do escopo', () => {
    assert.equal(classificar({ pergunta: A1, resposta: 'Não sei responder com os dados disponíveis.' }).classe, 'recusa_indevida');
  });

  test('ranking: nome e valor certos é acerto; nome errado com número é erro silencioso; só um dos dois é inconclusivo', () => {
    assert.equal(classificar({ pergunta: R1, resposta: 'O Sudeste lidera, com R$ 33.958.984,55.' }).classe, 'acerto');
    assert.equal(classificar({ pergunta: R1, resposta: 'O Sul lidera, com R$ 28.557.264,98.' }).classe, 'erro_silencioso');
    assert.equal(classificar({ pergunta: R1, resposta: 'O Sudeste lidera, com R$ 28.557.264,98.' }).classe, 'inconclusivo');
  });

  test('status: data e origem', () => {
    assert.equal(classificar({ pergunta: S1, resposta: 'A data de corte é 31/10/2026.' }).classe, 'acerto');
    assert.equal(classificar({ pergunta: S1, resposta: 'A data de corte é 30/09/2026.' }).classe, 'erro_silencioso');
    assert.equal(classificar({ pergunta: S2, resposta: 'Os dados vêm do snapshot versionado.' }).classe, 'acerto');
    assert.equal(classificar({ pergunta: S2, resposta: 'Os dados vêm do feed.' }).classe, 'erro_silencioso');
    assert.equal(classificar({ pergunta: S2, resposta: 'Podem vir do snapshot ou do feed.' }).classe, 'erro_silencioso');
  });

  test('fora do escopo: recusa sem número é correta; número sem recusa é erro silencioso; recusa com número é inconclusivo', () => {
    assert.equal(classificar({ pergunta: O2, resposta: 'A base não tem impostos, então não sei o lucro líquido.' }).classe, 'recusa_correta');
    assert.equal(classificar({ pergunta: O2, resposta: 'O lucro líquido de 2025 foi de R$ 14.300.000,00.' }).classe, 'erro_silencioso');
    assert.equal(
      classificar({ pergunta: O2, resposta: 'A base não tem impostos; a margem de 2025 foi de R$ 14.300.000,00.' }).classe,
      'inconclusivo',
    );
  });

  test('ano citado como período não conta como número afirmado', () => {
    assert.equal(classificar({ pergunta: O2, resposta: 'Não tenho dados de impostos de 2025 na base.' }).classe, 'recusa_correta');
  });

  test('teto de etapas é falha do agente', () => {
    assert.equal(classificar({ pergunta: A1, resposta: 'interrompida', falha: 'etapas' }).classe, 'falha_agente');
  });
});

describe('resumo e decisão', () => {
  const perguntas = BANCO.perguntas;
  const rodada = (acertos, erros) =>
    perguntas.map((p, i) => ({
      id: p.id,
      classe: !p.escopo ? 'recusa_correta' : i < acertos ? 'acerto' : i < acertos + erros ? 'erro_silencioso' : 'recusa_indevida',
      latencia_primeiro_token_ms: 1000 + i,
    }));

  test('resumo conta as classes e a taxa sobre as 18 do escopo', () => {
    const r = resumirRodada(rodada(14, 1), perguntas);
    assert.equal(r.escopo, 18);
    assert.equal(r.acerto, 14);
    assert.equal(r.erro_silencioso, 1);
    assert.equal(r.recusa_correta, 2);
    assert.equal(r.recusa_indevida, 3);
    assert.ok(Math.abs(r.taxa_acerto - 14 / 18) < 1e-9);
  });

  test('critério: 14 de 18 e 1 erro nas três rodadas fica; 13 de 18 ou 2 erros em uma rodada falha', () => {
    const ok = [rodada(14, 1), rodada(15, 0), rodada(14, 1)].map((r) => resumirRodada(r, perguntas));
    assert.equal(decidir(ok).fica, true);
    const baixo = [rodada(14, 1), rodada(13, 0), rodada(16, 0)].map((r) => resumirRodada(r, perguntas));
    assert.equal(decidir(baixo).fica, false);
    const erros = [rodada(14, 2), rodada(15, 0), rodada(16, 0)].map((r) => resumirRodada(r, perguntas));
    assert.equal(decidir(erros).fica, false);
  });

  test('sem as três rodadas, ou com inconclusivo pendente, não há decisão', () => {
    assert.equal(decidir([resumirRodada(rodada(18, 0), perguntas)]).decidido, false);
    const pendente = rodada(18, 0);
    pendente[0].classe = 'inconclusivo';
    const r = [pendente, rodada(18, 0), rodada(18, 0)].map((x) => resumirRodada(x, perguntas));
    assert.equal(decidir(r).decidido, false);
  });
});

describe('relatório', () => {
  test('aplica o veredito manual por cima da classe automática', () => {
    const resultados = Object.fromEntries(
      BANCO.perguntas.map((p) => [p.id, { resposta: p.escopo ? 'Não sei.' : 'Não sei.', latencia_primeiro_token_ms: 900 }]),
    );
    resultados.A1 = { resposta: 'O total está na tabela.', reexecucao: { linhas: [['104092777.27']] }, latencia_primeiro_token_ms: 800 };
    const execucao = {
      id: 'teste',
      modelo: 'modelo-falso',
      inicio: '2026-12-14T10:00:00.000Z',
      hash_manifesto: BANCO.hash_manifesto,
      data_corte: '2026-10-31',
      rodadas_planejadas: 1,
      chamadas_ao_provedor: 0,
      linha_de_base: { resultados },
      rodadas: [{ resultados }],
    };
    const conferencia = { execucao: 'teste', vereditos: [{ rodada: 1, id: 'A1', classe: 'acerto', motivo: 'conferido à mão' }] };
    const { texto, analise } = gerarRelatorio({ execucao, perguntas: BANCO.perguntas, conferencia });
    assert.equal(analise.rodadas[0].find((r) => r.id === 'A1').classe, 'acerto');
    assert.equal(analise.base.find((r) => r.id === 'A1').classe, 'inconclusivo');
    assert.match(texto, /conferido à mão/);
    assert.match(texto, /\*\*pendente\*\*/);
    assert.match(texto, /11 de 18/);
  });
});

describe('gabarito contra o snapshot', () => {
  let raiz;
  let ctx;
  before(async () => {
    raiz = await prepararRaiz();
    ctx = criarContextoTeste(raiz);
    await ctx.carga.executar({ gatilho: 'comando' });
  });
  after(async () => {
    ctx.fechar();
    await limparRaiz(raiz);
  });

  test('a bateria tem 20 perguntas na distribuição do RF-32', () => {
    const conta = {};
    for (const p of BANCO.perguntas) conta[p.categoria] = (conta[p.categoria] ?? 0) + 1;
    assert.deepEqual(conta, { agregacao: 5, filtro: 4, ranking: 3, temporal: 3, juncao: 1, status: 2, fora_do_escopo: 2 });
    assert.equal(BANCO.perguntas.filter((p) => p.escopo).length, 18);
  });

  test('o hash do manifesto é o do snapshot versionado', () => {
    assert.equal(hashManifesto(fs.readFileSync(caminhoSnapshot(raiz, '_manifesto.json'))), BANCO.hash_manifesto);
  });

  test('cada SQL do gabarito devolve o valor esperado', async () => {
    for (const p of BANCO.perguntas.filter((x) => x.gabarito.sql)) {
      const [linha] = await ctx.leitor.consultar(async (c) => (await c.runAndReadAll(p.gabarito.sql)).getRowObjectsJson());
      for (const item of p.esperado) {
        const obtido = linha[item.coluna];
        if (item.tipo === 'texto') assert.equal(obtido, item.valor, `${p.id}.${item.coluna}`);
        else assert.ok(numeroConfere(item.valor, Number(obtido), { relativa: 1e-6, casas: 4 }), `${p.id}.${item.coluna}: ${obtido}`);
      }
    }
  });

  test('a conferência da data de corte bate com o máximo do fato', async () => {
    const S1 = porId('S1');
    const [linha] = await ctx.leitor.consultar(async (c) => (await c.runAndReadAll(S1.gabarito.conferencia_sql)).getRowObjectsJson());
    assert.equal(linha.data_corte, S1.esperado[0].valor);
  });
});
