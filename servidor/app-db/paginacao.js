// Paginação por limite e deslocamento, comum às listas da administração. Valor fora do intervalo é
// grampeado, e não recusado: limite entre 1 e 100 (padrão 50), deslocamento entre 0 e um teto
// alto, e depois puxado para o começo da última página quando passa do total.
export const LIMITE_PADRAO = 50;
export const LIMITE_MAXIMO = 100;
export const DESLOCAMENTO_MAXIMO = 1_000_000;

function inteiro(texto, padrao) {
  if (typeof texto !== 'string' || !/^-?\d{1,12}$/.test(texto)) return padrao;
  return Number(texto);
}

function entre(valor, minimo, maximo) {
  return Math.min(Math.max(valor, minimo), maximo);
}

export function lerPaginacao(query = {}) {
  return {
    limite: entre(inteiro(query.limite, LIMITE_PADRAO), 1, LIMITE_MAXIMO),
    deslocamento: entre(inteiro(query.deslocamento, 0), 0, DESLOCAMENTO_MAXIMO),
  };
}

export function ajustarAoTotal({ limite, deslocamento }, total) {
  if (total <= 0) return { limite, deslocamento: 0 };
  const ultimaPagina = Math.floor((total - 1) / limite) * limite;
  return { limite, deslocamento: Math.min(deslocamento, ultimaPagina) };
}
