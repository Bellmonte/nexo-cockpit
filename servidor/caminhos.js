// Resolução de caminhos. Tudo o que o portal grava ou lê mora dentro da raiz do projeto e é
// guardado como caminho relativo a ela, para que nenhum caminho absoluto da máquina apareça em
// registro, resposta de API ou mensagem de erro da base analítica.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ_PROJETO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Pastas padrão, sempre relativas à raiz.
export const PASTAS = Object.freeze({
  snapshot: 'dados/snapshot/comercial',
  execucao: 'var',
  analitica: 'var/analitica',
  appDb: 'var/aplicacao.sqlite',
});

// Caminho relativo à raiz, com barra normal em qualquer sistema.
export function relativoARaiz(raiz, absoluto) {
  return path.relative(raiz, absoluto).split(path.sep).join('/');
}

export function absolutoDaRaiz(raiz, relativo) {
  return path.resolve(raiz, relativo);
}

// O DuckDB guarda o caminho com que o arquivo foi aberto e o devolve em erro e em metadado. Por
// isso o arquivo é aberto pelo caminho relativo ao diretório de trabalho do processo, que o
// servidor fixa na raiz do projeto ao subir.
export function caminhoParaDuckdb(absoluto) {
  const relativo = path.relative(process.cwd(), absoluto);
  if (!relativo || path.isAbsolute(relativo)) return absoluto.split(path.sep).join('/');
  return relativo.split(path.sep).join('/');
}
