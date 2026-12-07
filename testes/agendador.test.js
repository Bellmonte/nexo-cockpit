// Agendador da carga com relógio e serviço de carga falsos: disparo ao subir, verificação periódica
// só no modo feed, janela de publicação, repetição única depois de divergência, trava única e o
// ciclo perdido durante uma suspensão da máquina.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { REPETICAO_MS } from '../servidor/base-analitica/classificacao.js';
import { TIQUE_MS, criarAgendador } from '../servidor/tarefas/agendador.js';

const MINUTO = 60_000;
const proximoGiro = () => new Promise((ok) => setImmediate(ok));

function relogioFalso(inicio) {
  let agora = new Date(inicio).getTime();
  let seq = 0;
  const timers = new Map();
  return {
    agora: () => new Date(agora),
    setTimeout(fn, ms) {
      seq += 1;
      timers.set(seq, { fn, quando: agora + ms, ms });
      return seq;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    pendentes: () => [...timers.values()],
    // Avança o relógio disparando, em ordem, os timers que vencem no caminho.
    async avancar(ms) {
      const fim = agora + ms;
      for (;;) {
        const [proximo] = [...timers.entries()].sort((a, b) => a[1].quando - b[1].quando);
        if (!proximo || proximo[1].quando > fim) break;
        agora = Math.max(agora, proximo[1].quando);
        timers.delete(proximo[0]);
        proximo[1].fn();
        await proximoGiro();
      }
      agora = fim;
      await proximoGiro();
    },
    // O relógio de parede anda sem nenhum timer disparar, como numa suspensão da máquina.
    pular(ms) {
      agora += ms;
    },
  };
}

function cargaFalsa(respostas = []) {
  const chamadas = [];
  let recuperou = 0;
  let rodando = null;
  return {
    chamadas,
    recuperacoes: () => recuperou,
    async recuperar() {
      recuperou += 1;
    },
    emAndamento: () => rodando !== null,
    executar({ gatilho }) {
      if (rodando) return rodando;
      chamadas.push(gatilho);
      const resposta = respostas.shift() ?? { resultado: 'sem_alteracao', tipoFalha: null };
      rodando = (resposta instanceof Promise ? resposta : Promise.resolve(resposta)).finally(() => {
        rodando = null;
      });
      return rodando;
    },
  };
}

const silencioso = { info() {}, warn() {}, error() {} };

describe('agendador', () => {
  test('ao subir recupera e dispara a carga; no snapshot não agenda mais nada', async () => {
    const relogio = relogioFalso('2026-11-18T10:00:00Z');
    const carga = cargaFalsa();
    const ag = criarAgendador({ carga, modo: 'snapshot', intervaloMinutos: 60, relogio, log: silencioso });
    await ag.iniciar();
    assert.equal(carga.recuperacoes(), 1);
    assert.deepEqual(carga.chamadas, ['subida']);
    assert.equal(ag.estado().proximaVerificacao, null);
    assert.equal(relogio.pendentes().length, 0);
  });

  test('no feed, a verificação periódica roda no intervalo, com setTimeout encadeado de até um minuto', async () => {
    const relogio = relogioFalso('2026-11-18T10:00:00Z');
    const carga = cargaFalsa();
    const ag = criarAgendador({ carga, modo: 'feed', intervaloMinutos: 60, relogio, log: silencioso });
    await ag.iniciar();
    assert.equal(ag.estado().proximaVerificacao, '2026-11-18T11:00:00.000Z');
    const [timer] = relogio.pendentes();
    assert.ok(timer.ms <= TIQUE_MS, 'o timer nunca espera mais que um minuto');

    await relogio.avancar(59 * MINUTO);
    assert.deepEqual(carga.chamadas, ['subida'], 'antes do horário nada roda');
    await relogio.avancar(MINUTO);
    assert.deepEqual(carga.chamadas, ['subida', 'agendada']);
    assert.equal(ag.estado().proximaVerificacao, '2026-11-18T12:00:00.000Z');
    ag.parar();
    assert.equal(relogio.pendentes().length, 0, 'parar desarma o timer');
  });

  test('a verificação não cai entre 06:00 e 06:15 UTC', async () => {
    const relogio = relogioFalso('2026-11-18T05:10:00Z');
    const carga = cargaFalsa();
    const ag = criarAgendador({ carga, modo: 'feed', intervaloMinutos: 60, relogio, log: silencioso });
    await ag.iniciar();
    assert.equal(ag.estado().proximaVerificacao, '2026-11-18T06:15:00.000Z');
    ag.parar();
  });

  test('divergência repete uma vez depois de 10 minutos, e a repetição não repete de novo', async () => {
    const relogio = relogioFalso('2026-11-18T10:00:00Z');
    const divergiu = { resultado: 'falha', tipoFalha: 'divergencia' };
    const carga = cargaFalsa([divergiu, divergiu]);
    const ag = criarAgendador({ carga, modo: 'feed', intervaloMinutos: 60, relogio, log: silencioso });
    await ag.iniciar();
    assert.equal(ag.estado().repeticaoPendente, true);
    assert.equal(ag.estado().proximaVerificacao, new Date(Date.parse('2026-11-18T10:00:00Z') + REPETICAO_MS).toISOString());

    await relogio.avancar(10 * MINUTO);
    assert.deepEqual(carga.chamadas, ['subida', 'agendada']);
    assert.equal(ag.estado().repeticaoPendente, false);
    assert.equal(ag.estado().proximaVerificacao, '2026-11-18T11:10:00.000Z', 'volta ao intervalo normal');
    ag.parar();
  });

  test('falha de rede não repete: segue o intervalo normal', async () => {
    const relogio = relogioFalso('2026-11-18T10:00:00Z');
    const carga = cargaFalsa([{ resultado: 'falha', tipoFalha: 'rede' }]);
    const ag = criarAgendador({ carga, modo: 'feed', intervaloMinutos: 30, relogio, log: silencioso });
    await ag.iniciar();
    assert.equal(ag.estado().repeticaoPendente, false);
    assert.equal(ag.estado().proximaVerificacao, '2026-11-18T10:30:00.000Z');
    ag.parar();
  });

  test('trava única: o botão durante uma carga junta-se a ela e não abre outra', async () => {
    const relogio = relogioFalso('2026-11-18T10:00:00Z');
    let liberar;
    const demorada = new Promise((ok) => {
      liberar = () => ok({ resultado: 'dado_novo', tipoFalha: null });
    });
    const carga = cargaFalsa([demorada]);
    const ag = criarAgendador({ carga, modo: 'feed', intervaloMinutos: 60, relogio, log: silencioso });
    const primeira = ag.atualizarAgora();
    const segunda = ag.atualizarAgora();
    assert.equal(primeira.iniciada, true);
    assert.equal(segunda.iniciada, false);
    assert.equal(primeira.execucao, segunda.execucao, 'as duas recebem a mesma execução');
    liberar();
    await primeira.execucao;
    assert.deepEqual(carga.chamadas, ['manual']);
    assert.equal(relogio.pendentes().length, 1, 'só uma próxima verificação foi marcada');
    ag.parar();
  });

  test('ciclo perdido numa suspensão roda logo que a máquina volta', async () => {
    const relogio = relogioFalso('2026-11-18T10:00:00Z');
    const carga = cargaFalsa();
    const ag = criarAgendador({ carga, modo: 'feed', intervaloMinutos: 60, relogio, log: silencioso });
    await ag.iniciar();
    relogio.pular(3 * 60 * MINUTO);
    await relogio.avancar(0);
    assert.deepEqual(carga.chamadas, ['subida', 'agendada'], 'roda uma vez, sem rodar três');
    assert.equal(ag.estado().proximaVerificacao, '2026-11-18T14:00:00.000Z');
    ag.parar();
  });
});
