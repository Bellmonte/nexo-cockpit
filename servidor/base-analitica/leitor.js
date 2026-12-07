// Leitor da base analítica para as rotas do portal. Mantém aberta uma instância só de leitura do
// arquivo em uso e abre uma conexão por consulta. Quando uma carga troca o ponteiro, a próxima
// consulta abre o arquivo novo, e o anterior é fechado assim que a última consulta sobre ele termina,
// o que libera o arquivo para a retenção apagar.
import fs from 'node:fs';
import { absolutoDaRaiz } from '../caminhos.js';
import { lerBaseAtiva } from '../app-db/cargas.js';
import { abrirInstanciaLeitura } from './leitura.js';

export function criarLeitorDaBase({ appDb, raiz }) {
  let atual = null;
  let abrindo = null;

  function liberar(aberta) {
    if (aberta.aposentada && aberta.emUso === 0 && !aberta.fechada) {
      aberta.fechada = true;
      aberta.instancia.closeSync();
    }
  }

  async function abrir(ativa) {
    const absoluto = absolutoDaRaiz(raiz, ativa.arquivo);
    if (!fs.existsSync(absoluto)) return null;
    const instancia = await abrirInstanciaLeitura(absoluto);
    return { arquivo: ativa.arquivo, base: ativa, instancia, emUso: 0, aposentada: false, fechada: false };
  }

  async function obter() {
    const ativa = lerBaseAtiva(appDb);
    if (!ativa) return null;
    if (atual && atual.arquivo === ativa.arquivo) return atual;
    if (!abrindo) {
      abrindo = abrir(ativa).finally(() => {
        abrindo = null;
      });
    }
    const nova = await abrindo;
    if (!nova) return null;
    if (atual !== nova) {
      const anterior = atual;
      atual = nova;
      if (anterior) {
        anterior.aposentada = true;
        liberar(anterior);
      }
    }
    return atual;
  }

  return {
    // Roda fn(conexao, base) sobre a base em uso. Devolve null quando ainda não há base carregada.
    async consultar(fn) {
      const aberta = await obter();
      if (!aberta) return null;
      aberta.emUso += 1;
      let conexao;
      try {
        conexao = await aberta.instancia.connect();
        return await fn(conexao, aberta.base);
      } finally {
        conexao?.closeSync();
        aberta.emUso -= 1;
        liberar(aberta);
      }
    },
    fechar() {
      if (!atual) return;
      atual.aposentada = true;
      atual.emUso = 0;
      liberar(atual);
      atual = null;
    },
  };
}
