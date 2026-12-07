// Abertura do arquivo analítico só para leitura. A configuração é travada na abertura: nenhuma
// escrita, nenhum acesso a arquivo ou rede fora da base, nenhuma extensão carregada e nenhum SET
// que desfaça isso depois.
import fs from 'node:fs';
import { DuckDBInstance } from '@duckdb/node-api';
import { absolutoDaRaiz, caminhoParaDuckdb } from '../caminhos.js';
import { lerBaseAtiva } from '../app-db/cargas.js';

export const OPCOES_LEITURA = Object.freeze({
  access_mode: 'READ_ONLY',
  enable_external_access: 'false',
  autoinstall_known_extensions: 'false',
  autoload_known_extensions: 'false',
  threads: '2',
  memory_limit: '512MB',
  lock_configuration: 'true',
});

// Instância só de leitura, para quem abre várias conexões sobre o mesmo arquivo.
export function abrirInstanciaLeitura(caminhoAbsoluto) {
  return DuckDBInstance.create(caminhoParaDuckdb(caminhoAbsoluto), { ...OPCOES_LEITURA });
}

export async function abrirLeitura(caminhoAbsoluto) {
  const instancia = await abrirInstanciaLeitura(caminhoAbsoluto);
  let conexao;
  try {
    conexao = await instancia.connect();
  } catch (erro) {
    instancia.closeSync();
    throw erro;
  }
  let aberta = true;
  return {
    conexao,
    fechar() {
      if (!aberta) return;
      aberta = false;
      conexao.closeSync();
      instancia.closeSync();
    },
  };
}

// Abre o arquivo apontado pelo ponteiro da base ativa. Devolve null quando ainda não há carga
// válida ou quando o arquivo sumiu do disco.
export async function abrirBaseAtiva(appDb, raiz) {
  const ativa = lerBaseAtiva(appDb);
  if (!ativa) return null;
  const absoluto = absolutoDaRaiz(raiz, ativa.arquivo);
  if (!fs.existsSync(absoluto)) return null;
  const leitura = await abrirLeitura(absoluto);
  return { ...leitura, base: ativa };
}
