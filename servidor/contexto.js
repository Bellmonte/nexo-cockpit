// Monta as peças que o servidor e os scripts compartilham: base da aplicação, origem dos dados,
// serviço de carga e leitor da base analítica, todos presos à mesma raiz de projeto.
import { PASTAS, absolutoDaRaiz } from './caminhos.js';
import { abrirAppDb } from './app-db/banco.js';
import { criarServicoDeCarga } from './base-analitica/carga.js';
import { criarLeitorDaBase } from './base-analitica/leitor.js';
import { criarOrigem } from './base-analitica/origens.js';

export function criarContexto({ raiz, config, pastas = {}, log = console }) {
  const p = { ...PASTAS, ...pastas };
  const appDb = abrirAppDb(absolutoDaRaiz(raiz, p.appDb));
  const origem = criarOrigem({
    modo: config.base.modo,
    raiz,
    pastaSnapshot: p.snapshot,
    feedUrl: config.base.feedUrl,
  });
  const carga = criarServicoDeCarga({ raiz, appDb, origem, pastaAnalitica: p.analitica, log });
  const leitor = criarLeitorDaBase({ appDb, raiz });
  return {
    raiz,
    config,
    appDb,
    carga,
    leitor,
    fechar() {
      leitor.fechar();
      appDb.close();
    },
  };
}
