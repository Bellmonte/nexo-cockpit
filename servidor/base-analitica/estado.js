// Estado da base em uso, montado a partir do registro das cargas e das regras puras de
// classificacao.js. É a mesma leitura para o selo de todas as telas (/api/saude) e para o
// monitoramento, para as duas nunca discordarem.
import { lerBaseAtiva, ultimaConcluida } from '../app-db/cargas.js';
import { origemExibida, situacaoDaBase } from './classificacao.js';

export function estadoDaBase({ appDb, config, carga, agora = new Date() }) {
  const modo = config.base.modo;
  const ativa = lerBaseAtiva(appDb);
  const ultima = ultimaConcluida(appDb, modo);
  const emAndamento = carga.emAndamento();
  return {
    modo,
    ativa,
    ultima,
    emAndamento,
    situacao: situacaoDaBase({ modo, ativa, ultima, emAndamento, agora, toleranciaUtc: config.base.toleranciaUtc }),
    base: ativa
      ? { origem: origemExibida({ modo, ativa, ultima }), dataCorte: ativa.data_corte, ativadaEm: ativa.ativada_em }
      : null,
  };
}
