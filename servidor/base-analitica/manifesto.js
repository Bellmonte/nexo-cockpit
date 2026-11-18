// Leitura e conferência do manifesto que acompanha os CSVs. O manifesto traz a contagem de linhas
// por tabela e as somas das colunas de valor do fato, e a data de corte é parametros.hoje.
import { createHash } from 'node:crypto';
import { NOMES_TABELAS, SOMAS_FATO } from './esquema.js';
import { CargaFalhou } from './erros.js';

export function hashManifesto(bruto) {
  return createHash('sha256').update(bruto).digest('hex');
}

function exigir(condicao, motivo) {
  if (!condicao) throw new CargaFalhou(`manifesto inválido: ${motivo}`);
}

export function interpretarManifesto(bruto) {
  let dado;
  try {
    dado = JSON.parse(Buffer.isBuffer(bruto) ? bruto.toString('utf8') : bruto);
  } catch {
    throw new CargaFalhou('manifesto inválido: o arquivo não é um JSON legível');
  }
  exigir(dado && typeof dado === 'object', 'conteúdo vazio');

  const hoje = dado.parametros?.hoje;
  exigir(typeof hoje === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(hoje), 'parametros.hoje ausente ou fora do formato AAAA-MM-DD');

  const linhas = dado.linhas ?? {};
  for (const tabela of NOMES_TABELAS) {
    exigir(Number.isInteger(linhas[tabela]) && linhas[tabela] >= 0, `contagem de ${tabela} ausente`);
  }
  for (const tabela of Object.keys(linhas)) {
    exigir(NOMES_TABELAS.includes(tabela), `tabela desconhecida ${tabela}`);
  }

  const somas = dado.somas?.fato_vendas ?? {};
  for (const coluna of Object.keys(SOMAS_FATO)) {
    exigir(typeof somas[coluna] === 'number' && Number.isFinite(somas[coluna]), `soma de fato_vendas.${coluna} ausente`);
  }
  for (const coluna of Object.keys(somas)) {
    exigir(coluna in SOMAS_FATO, `soma de coluna desconhecida fato_vendas.${coluna}`);
  }

  return Object.freeze({
    dataCorte: hoje,
    linhas: Object.freeze({ ...linhas }),
    somasFato: Object.freeze({ ...somas }),
  });
}

// Dinheiro comparado em centavos inteiros, sem ponto flutuante no meio.
export function centavosDeTexto(texto) {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(texto));
  if (!m) throw new CargaFalhou(`valor monetário ilegível: ${texto}`);
  const centavos = BigInt(m[2]) * 100n + BigInt((m[3] ?? '').padEnd(2, '0'));
  return m[1] === '-' ? -centavos : centavos;
}

export function centavosDeNumero(numero) {
  return BigInt(Math.round(numero * 100));
}
