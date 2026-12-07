// Monta as peças que o servidor e os scripts compartilham: base da aplicação, origem dos dados,
// serviço de carga com as notificações, agendador e leitor da base analítica, todos presos à mesma
// raiz de projeto.
import { PASTAS, absolutoDaRaiz } from './caminhos.js';
import { abrirAppDb } from './app-db/banco.js';
import { criarServicoDeCarga } from './base-analitica/carga.js';
import { criarLeitorDaBase } from './base-analitica/leitor.js';
import { criarOrigem } from './base-analitica/origens.js';
import { notificarCarga } from './notificacoes/eventos.js';
import { criarAgendador } from './tarefas/agendador.js';

// feed: { buscar, timeoutMs } troca o fetch e o tempo máximo por arquivo, para os testes apontarem
// para um servidor local. relogio troca o relógio e os timers do agendador.
export function criarContexto({ raiz, config, pastas = {}, log = console, feed = {}, relogio }) {
  const p = { ...PASTAS, ...pastas };
  const appDb = abrirAppDb(absolutoDaRaiz(raiz, p.appDb));
  const origem = criarOrigem({
    modo: config.base.modo,
    raiz,
    pastaSnapshot: p.snapshot,
    feedUrl: config.base.feedUrl,
    ...feed,
  });
  // No modo feed o snapshot versionado é a reserva para quando não há rede nem base (RF-16).
  const origemReserva = config.base.modo === 'feed' ? criarOrigem({ modo: 'snapshot', raiz, pastaSnapshot: p.snapshot }) : null;
  const carga = criarServicoDeCarga({
    raiz,
    appDb,
    origem,
    origemReserva,
    pastaAnalitica: p.analitica,
    log,
    aoConcluir: (desfecho) =>
      notificarCarga(appDb, desfecho, {
        modo: config.base.modo,
        toleranciaUtc: config.base.toleranciaUtc,
        agora: relogio?.agora() ?? new Date(),
      }),
  });
  const agendador = criarAgendador({
    carga,
    modo: config.base.modo,
    intervaloMinutos: config.base.intervaloMinutos,
    log,
    ...(relogio ? { relogio } : {}),
  });
  const leitor = criarLeitorDaBase({ appDb, raiz });
  return {
    raiz,
    config,
    appDb,
    carga,
    agendador,
    leitor,
    fechar() {
      agendador.parar();
      leitor.fechar();
      appDb.close();
    },
  };
}
