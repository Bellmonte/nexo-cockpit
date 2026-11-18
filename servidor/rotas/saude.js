// GET /api/saude: estado da base analítica em uso, para o portal e para quem sobe o projeto
// conferir que a carga deu certo.
import { Router } from 'express';
import { lerBaseAtiva, ultimasCargas } from '../app-db/cargas.js';

// Origem exibida ao usuário: a base ativa veio do feed ou do snapshot, e quando a tentativa mais
// recente falhou o portal está mostrando a última carga válida.
function origemExibida(ativa, ultima) {
  if (!ativa) return null;
  if (ultima?.resultado === 'falha') return 'ultima_carga_valida';
  return ativa.origem;
}

function situacao(modo, ativa, emAndamento) {
  if (!ativa) return emAndamento ? 'carregando' : 'sem_base';
  // No modo snapshot a data é fixa de propósito e a base nunca fica atrasada.
  if (modo === 'snapshot') return 'demonstracao_data_fixa';
  return 'em_construcao';
}

export function rotaSaude({ appDb, config, carga }) {
  const rota = Router();
  rota.get('/saude', (req, res) => {
    const ativa = lerBaseAtiva(appDb);
    const [ultima] = ultimasCargas(appDb, 1);
    const emAndamento = carga.emAndamento();
    res.set('Cache-Control', 'no-store');
    res.status(ativa ? 200 : 503).json({
      status: ativa ? 'ok' : 'indisponivel',
      modo: config.base.modo,
      situacao: situacao(config.base.modo, ativa, emAndamento),
      cargaEmAndamento: emAndamento,
      base: ativa
        ? {
            origem: origemExibida(ativa, ultima),
            dataCorte: ativa.data_corte,
            ativadaEm: ativa.ativada_em,
          }
        : null,
      ultimaCarga: ultima
        ? {
            resultado: ultima.resultado ?? 'em_andamento',
            inicio: ultima.inicio,
            fim: ultima.fim,
            dataCorte: ultima.data_corte,
            motivo: ultima.motivo,
          }
        : null,
    });
  });
  return rota;
}
