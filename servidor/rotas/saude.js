// GET /api/saude: estado da base analítica em uso, para o selo de todas as telas e para quem sobe o
// projeto conferir que a carga deu certo. A situação segue classificacao.js.
import { Router } from 'express';
import { ultimasCargas } from '../app-db/cargas.js';
import { estadoDaBase } from '../base-analitica/estado.js';
import { resultadoDoRegistro } from '../base-analitica/classificacao.js';

export function rotaSaude({ appDb, config, carga }) {
  const rota = Router();
  rota.get('/saude', (req, res) => {
    const estado = estadoDaBase({ appDb, config, carga });
    const [ultima] = ultimasCargas(appDb, 1);
    res.set('Cache-Control', 'no-store');
    res.status(estado.ativa ? 200 : 503).json({
      status: estado.ativa ? 'ok' : 'indisponivel',
      modo: estado.modo,
      situacao: estado.situacao,
      cargaEmAndamento: estado.emAndamento,
      base: estado.base,
      ultimaCarga: ultima
        ? {
            resultado: resultadoDoRegistro(ultima),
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
