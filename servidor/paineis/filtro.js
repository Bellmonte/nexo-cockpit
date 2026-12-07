// Filtro dos painéis (docs/design.md, seção 5.2): período e região, lidos da URL e conferidos
// contra o que a base tem. Os períodos relativos contam a partir do mês da data de corte, e nunca
// do relógio. O resultado é um intervalo de datas fechado e, opcionalmente, uma região.

export const PERIODOS_RELATIVOS = Object.freeze({ '3m': 3, '6m': 6, '12m': 12 });
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const ANO = /^\d{4}$/;

export class FiltroInvalido extends Error {
  constructor(mensagem, campo) {
    super(mensagem);
    this.name = 'FiltroInvalido';
    this.campo = campo;
  }
}

function ultimoDia(mes) {
  const [ano, m] = mes.split('-').map(Number);
  const dia = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  return `${mes}-${String(dia).padStart(2, '0')}`;
}

function texto(consulta, nome) {
  const valor = consulta[nome];
  if (valor === undefined || valor === '') return undefined;
  if (typeof valor !== 'string') throw new FiltroInvalido(`O parâmetro ${nome} veio repetido.`, nome);
  return valor;
}

// opcoes: { meses: ['2023-11', ...] em ordem, anos: [2026, ...], regioes: ['Centro-Oeste', ...] }
export function interpretarFiltro(consulta, opcoes) {
  const { meses, anos, regioes } = opcoes;
  if (meses.length === 0) throw new FiltroInvalido('A base não tem calendário.', 'periodo');
  const periodo = texto(consulta, 'periodo') ?? 'todo';
  const regiao = texto(consulta, 'regiao') ?? null;

  if (regiao !== null && !regioes.includes(regiao)) {
    throw new FiltroInvalido('Escolha uma das regiões da lista.', 'regiao');
  }

  let de;
  let ate;
  if (periodo === 'todo') {
    de = meses[0];
    ate = meses.at(-1);
  } else if (Object.hasOwn(PERIODOS_RELATIVOS, periodo)) {
    const ultimos = meses.slice(-PERIODOS_RELATIVOS[periodo]);
    de = ultimos[0];
    ate = ultimos.at(-1);
  } else if (ANO.test(periodo)) {
    if (!anos.includes(Number(periodo))) throw new FiltroInvalido('Esse ano não está na base.', 'periodo');
    const doAno = meses.filter((m) => m.startsWith(`${periodo}-`));
    de = doAno[0];
    ate = doAno.at(-1);
  } else if (periodo === 'personalizado') {
    de = texto(consulta, 'de') ?? meses[0];
    ate = texto(consulta, 'ate') ?? meses.at(-1);
    if (!MES.test(de) || !meses.includes(de)) throw new FiltroInvalido('Escolha o mês inicial entre os meses da base.', 'de');
    if (!MES.test(ate) || !meses.includes(ate)) throw new FiltroInvalido('Escolha o mês final entre os meses da base.', 'ate');
    if (ate < de) throw new FiltroInvalido('O mês final precisa ser igual ou posterior ao inicial.', 'ate');
  } else {
    throw new FiltroInvalido('Escolha um dos períodos da lista.', 'periodo');
  }

  return Object.freeze({
    periodo,
    de,
    ate,
    regiao,
    inicio: `${de}-01`,
    fim: ultimoDia(ate),
  });
}

// Condição sobre o fato, com os valores ligados por parâmetro. Nenhum valor do filtro entra no
// texto da consulta.
export function condicaoDoFiltro(filtro, alias = 'f', { comRegiao = true } = {}) {
  const partes = [`${alias}.data BETWEEN $1::DATE AND $2::DATE`];
  const valores = [filtro.inicio, filtro.fim];
  if (comRegiao && filtro.regiao) {
    partes.push(`${alias}.regiao = $3`);
    valores.push(filtro.regiao);
  }
  return { where: partes.join(' AND '), valores };
}
