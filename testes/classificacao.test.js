// Regras puras da carga e do monitoramento, testadas isoladas: classificação do desfecho, situação
// da base, atraso pela tolerância, próxima verificação fora da janela de publicação e repetição.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  baseAtrasada,
  classificarCarga,
  deveRepetir,
  origemExibida,
  proximaVerificacao,
  resultadoDoRegistro,
  situacaoDaBase,
} from '../servidor/base-analitica/classificacao.js';
import { CargaFalhou, tipoDaFalha } from '../servidor/base-analitica/erros.js';

describe('classificação da carga', () => {
  test('base trocada é dado novo', () => {
    assert.equal(classificarCarga({ trocouBase: true }), 'dado_novo');
  });

  test('mesmo manifesto da base em uso é sem alteração', () => {
    assert.equal(classificarCarga({ hashNovo: 'abc', hashAtivo: 'abc' }), 'sem_alteracao');
  });

  test('erro é falha, mesmo com a base trocada', () => {
    assert.equal(classificarCarga({ erro: new Error('x'), trocouBase: true }), 'falha');
  });

  test('o desconhecido vira falha', () => {
    assert.equal(classificarCarga(), 'falha');
    assert.equal(classificarCarga({}), 'falha');
    assert.equal(classificarCarga({ hashNovo: 'abc', hashAtivo: 'def' }), 'falha');
    assert.equal(classificarCarga({ hashNovo: null, hashAtivo: null }), 'falha');
    assert.equal(classificarCarga({ hashNovo: '', hashAtivo: '' }), 'falha');
    assert.equal(classificarCarga({ trocouBase: 'sim' }), 'falha');
  });

  test('o resultado lido do registro: sem fim é em andamento, valor estranho é falha', () => {
    assert.equal(resultadoDoRegistro({ fim: null, resultado: null }), 'em_andamento');
    assert.equal(resultadoDoRegistro({ fim: '2026-11-18T06:20:00Z', resultado: 'dado_novo' }), 'dado_novo');
    assert.equal(resultadoDoRegistro({ fim: '2026-11-18T06:20:00Z', resultado: null }), 'falha');
    assert.equal(resultadoDoRegistro({ fim: '2026-11-18T06:20:00Z', resultado: 'talvez' }), 'falha');
  });

  test('o tipo da falha vem da falha esperada, e o resto é interna', () => {
    assert.equal(tipoDaFalha(new CargaFalhou('sem rede', 'rede')), 'rede');
    assert.equal(tipoDaFalha(new CargaFalhou('sem tipo')), 'origem');
    assert.equal(tipoDaFalha(new CargaFalhou('tipo estranho', 'qualquer')), 'origem');
    assert.equal(tipoDaFalha(new TypeError('x')), 'interna');
  });
});

describe('repetição depois de divergência', () => {
  test('só a divergência repete, e uma vez', () => {
    const divergiu = { resultado: 'falha', tipoFalha: 'divergencia' };
    assert.equal(deveRepetir(divergiu), true);
    assert.equal(deveRepetir(divergiu, { eraRepeticao: true }), false);
    assert.equal(deveRepetir({ resultado: 'falha', tipoFalha: 'rede' }), false);
    assert.equal(deveRepetir({ resultado: 'falha', tipoFalha: 'origem' }), false);
    assert.equal(deveRepetir({ resultado: 'dado_novo', tipoFalha: null }), false);
    assert.equal(deveRepetir(undefined), false);
  });
});

describe('próxima verificação', () => {
  test('é o intervalo a partir de agora', () => {
    const alvo = proximaVerificacao({ agora: new Date('2026-11-18T10:00:00Z'), intervaloMinutos: 60 });
    assert.equal(alvo.toISOString(), '2026-11-18T11:00:00.000Z');
  });

  test('pula a janela de publicação de 06:00 a 06:15 UTC', () => {
    for (const agora of ['2026-11-18T05:00:00Z', '2026-11-18T05:14:59Z', '2026-11-18T05:05:00Z']) {
      const alvo = proximaVerificacao({ agora: new Date(agora), intervaloMinutos: 60 });
      assert.equal(alvo.toISOString(), '2026-11-18T06:15:00.000Z', agora);
    }
  });

  test('fora da janela, nada muda', () => {
    const antes = proximaVerificacao({ agora: new Date('2026-11-18T04:59:00Z'), intervaloMinutos: 60 });
    assert.equal(antes.toISOString(), '2026-11-18T05:59:00.000Z');
    const depois = proximaVerificacao({ agora: new Date('2026-11-18T05:15:00Z'), intervaloMinutos: 60 });
    assert.equal(depois.toISOString(), '2026-11-18T06:15:00.000Z');
    const longe = proximaVerificacao({ agora: new Date('2026-11-18T05:16:00Z'), intervaloMinutos: 60 });
    assert.equal(longe.toISOString(), '2026-11-18T06:16:00.000Z');
  });
});

describe('atraso pela tolerância', () => {
  const tol = '08:00';
  test('depois da tolerância, a base precisa ter a data de hoje', () => {
    const agora = new Date('2026-11-18T09:00:00Z');
    assert.equal(baseAtrasada({ dataCorte: '2026-11-18', agora, toleranciaUtc: tol }), false);
    assert.equal(baseAtrasada({ dataCorte: '2026-11-17', agora, toleranciaUtc: tol }), true);
  });

  test('antes da tolerância, a data de ontem ainda está em dia', () => {
    const agora = new Date('2026-11-18T07:59:00Z');
    assert.equal(baseAtrasada({ dataCorte: '2026-11-17', agora, toleranciaUtc: tol }), false);
    assert.equal(baseAtrasada({ dataCorte: '2026-11-16', agora, toleranciaUtc: tol }), true);
  });

  test('na virada do mês e do ano, o dia anterior é o certo', () => {
    const agora = new Date('2027-01-01T03:00:00Z');
    assert.equal(baseAtrasada({ dataCorte: '2026-12-31', agora, toleranciaUtc: tol }), false);
  });
});

describe('situação da base', () => {
  const agora = new Date('2026-11-18T09:00:00Z');
  const toleranciaUtc = '08:00';
  const ativaFeed = { origem: 'feed', data_corte: '2026-11-18' };
  const ok = { fim: '2026-11-18T06:20:00Z', resultado: 'dado_novo', tipo_falha: null };
  const falhaRede = { fim: '2026-11-18T07:20:00Z', resultado: 'falha', tipo_falha: 'rede' };
  const falhaDivergente = { fim: '2026-11-18T07:20:00Z', resultado: 'falha', tipo_falha: 'divergencia' };
  const base = { agora, toleranciaUtc, emAndamento: false };

  test('carga rodando vem primeiro', () => {
    assert.equal(situacaoDaBase({ ...base, modo: 'feed', ativa: ativaFeed, ultima: falhaRede, emAndamento: true }), 'atualizando');
    assert.equal(situacaoDaBase({ ...base, modo: 'feed', ativa: null, ultima: null, emAndamento: true }), 'carregando');
  });

  test('sem base', () => {
    assert.equal(situacaoDaBase({ ...base, modo: 'feed', ativa: null, ultima: falhaRede }), 'sem_base');
  });

  test('feed em dia, atrasado, offline e com falha', () => {
    assert.equal(situacaoDaBase({ ...base, modo: 'feed', ativa: ativaFeed, ultima: ok }), 'em_dia');
    const velha = { ...ativaFeed, data_corte: '2026-11-17' };
    assert.equal(situacaoDaBase({ ...base, modo: 'feed', ativa: velha, ultima: ok }), 'atrasada');
    assert.equal(situacaoDaBase({ ...base, modo: 'feed', ativa: ativaFeed, ultima: falhaRede }), 'offline');
    assert.equal(situacaoDaBase({ ...base, modo: 'feed', ativa: ativaFeed, ultima: falhaDivergente }), 'falha');
  });

  test('snapshot nunca fica atrasado, mas mostra a falha', () => {
    const ativa = { origem: 'snapshot', data_corte: '2026-10-31' };
    assert.equal(situacaoDaBase({ ...base, modo: 'snapshot', ativa, ultima: ok }), 'demonstracao_data_fixa');
    assert.equal(situacaoDaBase({ ...base, modo: 'snapshot', ativa, ultima: falhaDivergente }), 'falha');
  });

  test('a origem exibida separa a última carga válida da reserva pelo snapshot', () => {
    assert.equal(origemExibida({ modo: 'feed', ativa: ativaFeed, ultima: ok }), 'feed');
    assert.equal(origemExibida({ modo: 'feed', ativa: ativaFeed, ultima: falhaRede }), 'ultima_carga_valida');
    const reserva = { origem: 'snapshot', data_corte: '2026-10-31' };
    assert.equal(origemExibida({ modo: 'feed', ativa: reserva, ultima: falhaRede }), 'snapshot');
    assert.equal(origemExibida({ modo: 'feed', ativa: null, ultima: falhaRede }), null);
  });
});
