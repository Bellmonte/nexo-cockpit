// Agendador da carga, dentro do próprio processo e sem broker (RNF-08 e seção 7 do PRD).
//
// Ao subir, encerra a carga que um processo anterior deixou pela metade e dispara a primeira carga
// em segundo plano; essa carga também recupera o ciclo que se perdeu enquanto o portal estava
// fora do ar. No modo feed, depois de cada execução, a próxima verificação é marcada num horário de
// relógio, e um setTimeout encadeado, nunca setInterval, confere esse horário a cada minuto. Assim,
// quando a máquina volta de uma suspensão, o ciclo perdido roda no minuto seguinte, sem esperar o
// intervalo inteiro de novo.
//
// A trava única é a do serviço de carga: enquanto uma carga roda, qualquer outro pedido (agendado,
// botão do administrador ou comando) recebe a mesma execução, e nunca duas rodam juntas.
import { REPETICAO_MS, deveRepetir, proximaVerificacao } from '../base-analitica/classificacao.js';

export const TIQUE_MS = 60_000;

const RELOGIO_DO_SISTEMA = Object.freeze({
  agora: () => new Date(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (t) => clearTimeout(t),
});

export function criarAgendador({ carga, modo, intervaloMinutos, relogio = RELOGIO_DO_SISTEMA, log = console }) {
  const periodico = modo === 'feed';
  let alvo = null;
  let motivoDoAlvo = null;
  let timer = null;
  let parado = false;

  function armar() {
    if (timer) relogio.clearTimeout(timer);
    timer = null;
    if (parado || !alvo) return;
    const falta = Math.max(0, alvo.getTime() - relogio.agora().getTime());
    timer = relogio.setTimeout(tique, Math.min(TIQUE_MS, falta));
    timer?.unref?.();
  }

  function tique() {
    timer = null;
    if (parado || !alvo) return;
    if (relogio.agora().getTime() < alvo.getTime()) {
      armar();
      return;
    }
    const eraRepeticao = motivoDoAlvo === 'repeticao';
    alvo = null;
    motivoDoAlvo = null;
    disparar('agendada', { eraRepeticao }).catch((erro) => log.error?.('[agendador] a carga agendada não terminou:', erro));
  }

  // Marca a próxima execução a partir do desfecho da que acabou.
  function agendarDepois(desfecho, { eraRepeticao }) {
    if (parado || !periodico) return;
    const agora = relogio.agora();
    if (deveRepetir(desfecho, { eraRepeticao })) {
      alvo = new Date(agora.getTime() + REPETICAO_MS);
      motivoDoAlvo = 'repeticao';
      log.warn?.('[agendador] a validação divergiu; uma nova tentativa roda em 10 minutos');
    } else {
      alvo = proximaVerificacao({ agora, intervaloMinutos });
      motivoDoAlvo = 'periodica';
    }
    armar();
  }

  // Uma execução por vez também do lado do agendador: quem chega durante uma execução recebe a
  // mesma, e só ela marca a próxima.
  let atual = null;
  function disparar(gatilho, { eraRepeticao = false } = {}) {
    if (atual) return atual;
    atual = carga
      .executar({ gatilho })
      .then((desfecho) => {
        agendarDepois(desfecho, { eraRepeticao });
        return desfecho;
      })
      .finally(() => {
        atual = null;
      });
    return atual;
  }

  return {
    // Subida: recuperação e primeira carga, que o chamador não precisa esperar.
    async iniciar() {
      await carga.recuperar();
      return disparar('subida');
    },
    // Botão do administrador. Se já há carga rodando, junta-se a ela em vez de abrir outra.
    atualizarAgora() {
      const jaRodando = atual !== null || carga.emAndamento();
      const execucao = disparar('manual');
      return { iniciada: !jaRodando, execucao };
    },
    estado() {
      return {
        periodico,
        proximaVerificacao: alvo ? alvo.toISOString() : null,
        repeticaoPendente: motivoDoAlvo === 'repeticao',
      };
    },
    parar() {
      parado = true;
      if (timer) relogio.clearTimeout(timer);
      timer = null;
    },
  };
}
