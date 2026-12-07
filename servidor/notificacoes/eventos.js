// Quais notificações uma execução da carga gera (RF-20): dado novo, falha e base atrasada, cada uma
// com chave estável de tipo e data de corte, para nunca repetir.
//   dado_novo:<data de corte carregada>
//   falha:<data de corte da base que segue em uso>, ou falha:sem_base quando não há nenhuma
//   atraso:<data de corte da base em uso>, só no modo feed
// A carga de reserva pelo snapshot não gera "base atualizada": quem fala é a falha do feed.
import { lerBaseAtiva } from '../app-db/cargas.js';
import { criarEvento } from '../app-db/notificacoes.js';
import { baseAtrasada } from '../base-analitica/classificacao.js';

// Regra pura, testável sem banco.
export function eventosDaCarga({ desfecho, modo, ativa, agora, toleranciaUtc }) {
  const eventos = [];
  const momento = agora.toISOString();
  if (desfecho?.resultado === 'dado_novo' && desfecho.dataCorte) {
    eventos.push({ chave: `dado_novo:${desfecho.dataCorte}`, tipo: 'dado_novo', dataCorte: desfecho.dataCorte, cargaId: desfecho.id, momento });
  } else if (desfecho?.resultado === 'falha') {
    const base = ativa?.data_corte ?? null;
    eventos.push({
      chave: `falha:${base ?? 'sem_base'}`,
      tipo: 'falha',
      dataCorte: base,
      cargaId: desfecho.id,
      tipoFalha: desfecho.tipoFalha ?? 'interna',
      baseEmUso: base,
      momento,
    });
  }
  if (modo === 'feed' && ativa && baseAtrasada({ dataCorte: ativa.data_corte, agora, toleranciaUtc })) {
    eventos.push({ chave: `atraso:${ativa.data_corte}`, tipo: 'atraso', dataCorte: ativa.data_corte, baseEmUso: ativa.data_corte, momento });
  }
  return eventos;
}

export function notificarCarga(appDb, desfecho, { modo, toleranciaUtc, agora = new Date() }) {
  const ativa = lerBaseAtiva(appDb);
  return eventosDaCarga({ desfecho, modo, ativa, agora, toleranciaUtc }).map((evento) => ({
    chave: evento.chave,
    ...criarEvento(appDb, evento),
  }));
}
