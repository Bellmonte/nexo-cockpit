// Monitoramento da base (RF-18 e RF-19), sob /api/monitoramento. A leitura é de analista e
// administrador, e o "atualizar agora" (POST) só do administrador; a matriz em servidor/acesso/
// aplica as duas regras antes de chegar aqui, com 403 e evento no log para quem não pode.
import { Router } from 'express';
import { cargaEmAndamento, ultimaBemSucedida, ultimasCargas } from '../app-db/cargas.js';
import { pode } from '../acesso/matriz.js';
import { resultadoDoRegistro } from '../base-analitica/classificacao.js';
import { estadoDaBase } from '../base-analitica/estado.js';

export const EXECUCOES_NO_HISTORICO = 7;

function duracaoMs(inicio, fim) {
  if (!inicio || !fim) return null;
  const ms = Date.parse(fim) - Date.parse(inicio);
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

function execucao(linha) {
  const resultado = resultadoDoRegistro(linha);
  return {
    id: linha.id,
    modo: linha.modo,
    gatilho: linha.gatilho,
    inicio: linha.inicio,
    fim: linha.fim,
    duracaoMs: duracaoMs(linha.inicio, linha.fim),
    resultado,
    dataCorte: linha.data_corte,
    motivo: resultado === 'falha' ? linha.motivo : null,
  };
}

export function rotaMonitoramento({ appDb, config, carga, agendador }) {
  const rota = Router();

  rota.get('/monitoramento/estado', (req, res) => {
    const agora = new Date();
    const estado = estadoDaBase({ appDb, config, carga, agora });
    const bemSucedida = ultimaBemSucedida(appDb);
    const rodando = estado.emAndamento ? cargaEmAndamento(appDb) : null;
    const falhou = estado.situacao === 'falha' || estado.situacao === 'offline';
    const agenda = agendador.estado();
    res.set('Cache-Control', 'no-store');
    res.json({
      geradoEm: agora.toISOString(),
      modo: estado.modo,
      situacao: estado.situacao,
      base: estado.base,
      cargaEmAndamento: rodando ? { inicio: rodando.inicio, gatilho: rodando.gatilho } : null,
      ultimaBemSucedida: bemSucedida ? { fim: bemSucedida.fim, resultado: bemSucedida.resultado } : null,
      ultimaFalha: falhou ? { fim: estado.ultima.fim, motivo: estado.ultima.motivo } : null,
      proximaVerificacao: estado.modo === 'feed' ? agenda.proximaVerificacao : null,
      repeticaoPendente: agenda.repeticaoPendente,
      toleranciaUtc: estado.modo === 'feed' ? config.base.toleranciaUtc : null,
      intervaloMinutos: estado.modo === 'feed' ? config.base.intervaloMinutos : null,
      historico: ultimasCargas(appDb, EXECUCOES_NO_HISTORICO).map(execucao),
      podeAtualizar: pode(req.acesso.usuario.perfil, 'monitoramento_atualizar'),
    });
  });

  // A carga roda em segundo plano, fora do ciclo da requisição (RF-15). A tela acompanha pelo
  // estado, a cada 2 segundos.
  rota.post('/monitoramento/atualizar', (req, res) => {
    const { iniciada, execucao: emCurso } = agendador.atualizarAgora();
    emCurso.catch((erro) => console.error('[monitoramento] a carga manual não terminou:', erro));
    res.set('Cache-Control', 'no-store');
    res.status(202).json({ iniciada, cargaEmAndamento: true });
  });

  return rota;
}
