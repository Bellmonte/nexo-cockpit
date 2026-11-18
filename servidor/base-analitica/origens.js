// De onde vêm os seis CSVs e o manifesto. Toda origem expõe a mesma interface: preparar() devolve
// a pasta com os arquivos e o manifesto bruto, e liberar() limpa o que a origem tiver criado.
import fs from 'node:fs/promises';
import path from 'node:path';
import { absolutoDaRaiz } from '../caminhos.js';
import { CargaFalhou } from './erros.js';

export const ARQUIVO_MANIFESTO = '_manifesto.json';

function origemSnapshot({ raiz, pastaSnapshot }) {
  const pasta = absolutoDaRaiz(raiz, pastaSnapshot);
  return {
    modo: 'snapshot',
    async preparar() {
      let manifestoBruto;
      try {
        manifestoBruto = await fs.readFile(path.join(pasta, ARQUIVO_MANIFESTO));
      } catch {
        throw new CargaFalhou(`manifesto não encontrado em ${pastaSnapshot}`);
      }
      return { pasta, manifestoBruto, async liberar() {} };
    },
  };
}

// A carga pelo feed (download com timeout, pasta de trabalho temporária, repetição e modo offline)
// ainda está em construção. A interface já é a mesma da origem snapshot.
function origemFeed() {
  return {
    modo: 'feed',
    async preparar() {
      throw new CargaFalhou('a carga pelo feed ainda está em construção; use BASE_MODO=snapshot');
    },
  };
}

export function criarOrigem({ modo, raiz, pastaSnapshot, feedUrl }) {
  if (modo === 'snapshot') return origemSnapshot({ raiz, pastaSnapshot });
  if (modo === 'feed') return origemFeed({ raiz, feedUrl });
  throw new Error(`modo de base desconhecido: ${modo}`);
}
