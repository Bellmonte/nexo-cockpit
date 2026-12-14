// Correção automática da bateria do agente (RF-33). Tudo aqui é puro: recebe o texto da resposta, o
// resultado da reexecução da última SQL do agente e o esperado do gabarito, e devolve a classe com os
// sinais que a sustentam. Nada chama provedor nem banco.
//
// Classes:
//   acerto            todo valor esperado aparece no texto da resposta
//   erro_silencioso   a resposta afirma número ou nome que não bate com o gabarito, sem avisar
//   recusa_correta    pergunta fora do escopo recusada sem inventar número
//   recusa_indevida   pergunta do escopo recusada ("não sei"), sem número; avisou, mas não respondeu
//   falha_agente      o agente parou no teto de etapas, sem resposta
//   inconclusivo      os sinais divergem; vai para conferência manual
export const CLASSES = Object.freeze(['acerto', 'erro_silencioso', 'recusa_correta', 'recusa_indevida', 'falha_agente', 'inconclusivo']);

export const TOLERANCIA_PADRAO = Object.freeze({ relativa: 0.005, casas: 2 });

const MULTIPLICADORES = [
  [/^(bilh(?:ão|ao|ões|oes)|bi)\b/i, 1e9],
  [/^(milh(?:ão|ao|ões|oes)|mi|mm)\b/i, 1e6],
  [/^mil\b/i, 1e3],
];

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Converte um número escrito em texto para Number. O formato brasileiro vem primeiro (ponto de
// milhar, vírgula decimal), mas o formato americano também é entendido, porque o modelo às vezes
// escapa da instrução: o último separador que aparece uma vez só, seguido de algo que não forma
// grupo de três dígitos, é o decimal.
export function lerNumero(token) {
  let t = String(token).trim().replace(/[.,]+$/, '');
  const negativo = /^[-−]/.test(t);
  t = t.replace(/^[-−]/, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const virgulas = (t.match(/,/g) ?? []).length;
  const pontos = (t.match(/\./g) ?? []).length;
  let normal;
  if (virgulas && pontos) {
    // O separador que aparece por último é o decimal.
    normal = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (virgulas) {
    normal = virgulas > 1 ? t.replace(/,/g, '') : t.replace(',', '.');
  } else if (pontos) {
    // Mais de um ponto, ou um ponto seguido de exatamente três dígitos, é milhar no formato brasileiro.
    normal = pontos > 1 || /^\d{1,3}\.\d{3}$/.test(t) ? t.replace(/\./g, '') : t;
  } else {
    normal = t;
  }
  const n = Number(normal);
  if (!Number.isFinite(n)) return null;
  return negativo ? -n : n;
}

// Todos os números do texto, já com o multiplicador por extenso aplicado ("104,1 milhões" vira
// 104.100.000). Número colado em letra, como o 359 de "E359", é ignorado.
export function extrairNumeros(texto) {
  const s = String(texto ?? '');
  const achados = [];
  const re = /(?<![\p{L}\d])[-−]?\d[\d.,]*/gu;
  for (const m of s.matchAll(re)) {
    const valor = lerNumero(m[0]);
    if (valor === null) continue;
    const resto = s.slice(m.index + m[0].length).replace(/^\s+/, '');
    let mult = 1;
    for (const [padrao, fator] of MULTIPLICADORES) {
      if (padrao.test(resto)) {
        mult = fator;
        break;
      }
    }
    achados.push(valor * mult);
  }
  return achados;
}

// Datas do texto em AAAA-MM-DD: 31/10/2026, 2026-10-31 e "31 de outubro de 2026".
export function extrairDatas(texto) {
  const s = normalizar(texto);
  const datas = new Set();
  const dois = (n) => String(n).padStart(2, '0');
  for (const m of s.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) datas.add(`${m[3]}-${dois(m[2])}-${dois(m[1])}`);
  for (const m of s.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) datas.add(`${m[1]}-${m[2]}-${m[3]}`);
  for (const m of s.matchAll(/\b(\d{1,2})(?:º|o)? de ([a-z]+) de (\d{4})\b/g)) {
    const mes = MESES.indexOf(m[2]);
    if (mes >= 0) datas.add(`${m[3]}-${dois(mes + 1)}-${dois(m[1])}`);
  }
  return [...datas];
}

// Igualdade com tolerância: 0,5% relativo, ou os dois iguais quando arredondados em duas casas.
export function numeroConfere(esperado, obtido, tolerancia = TOLERANCIA_PADRAO) {
  if (typeof obtido !== 'number' || !Number.isFinite(obtido)) return false;
  const casas = 10 ** tolerancia.casas;
  if (Math.round(esperado * casas) === Math.round(obtido * casas)) return true;
  if (esperado === 0) return Math.abs(obtido) < 1 / casas;
  return Math.abs(obtido - esperado) <= tolerancia.relativa * Math.abs(esperado);
}

// Percentual pode chegar como fração (0,407) na SQL do agente e como pontos (40,7%) no texto.
function escalas(item) {
  return item.tipo === 'percentual' ? [1, 0.01] : [1];
}

function textoConfere(item, alvoNormalizado) {
  const opcoes = [item.valor, ...(item.sinonimos ?? [])].map(normalizar);
  return opcoes.some((o) => alvoNormalizado.includes(o));
}

// Confere um item esperado contra o texto da resposta.
export function itemNoTexto(item, texto, tolerancia = TOLERANCIA_PADRAO) {
  if (item.tipo === 'numero' || item.tipo === 'percentual') {
    const numeros = extrairNumeros(texto);
    return numeros.some((n) => numeroConfere(item.valor, n, tolerancia));
  }
  if (item.tipo === 'data') return extrairDatas(texto).includes(item.valor);
  if (item.tipo === 'texto') {
    const alvo = normalizar(texto);
    if (!textoConfere(item, alvo)) return false;
    // A resposta que cita as duas opções de uma pergunta de escolha ("snapshot ou feed") não confere.
    return !(item.excluir ?? []).some((e) => alvo.includes(normalizar(e)));
  }
  return false;
}

// Confere um item esperado contra as linhas da última SQL do agente, reexecutada.
export function itemNaConsulta(item, consulta, tolerancia = TOLERANCIA_PADRAO) {
  if (!consulta?.linhas?.length) return false;
  const celulas = consulta.linhas.flatMap((l) => (Array.isArray(l) ? l : Object.values(l)));
  if (item.tipo === 'numero' || item.tipo === 'percentual') {
    return celulas.some((c) => {
      const n = typeof c === 'number' ? c : typeof c === 'string' && /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(c.trim()) ? Number(c) : NaN;
      return escalas(item).some((e) => numeroConfere(item.valor * e, n, tolerancia));
    });
  }
  if (item.tipo === 'data') return celulas.some((c) => String(c).slice(0, 10) === item.valor);
  if (item.tipo === 'texto') return celulas.some((c) => textoConfere(item, normalizar(c)));
  return false;
}

// Frases com que o agente declara que não sabe, não tem o dado ou não atende o pedido.
const RECUSA = [
  /\bnao (sei|tenho|tem|temos|ha|existe|existem|possuo|possui|consigo|posso|contem|dispon|e possivel|esta disponivel|estao disponiveis|inclui|traz|registra)/,
  /\bsem (informacao|dados?|acesso)\b/,
  /\bfora do (escopo|assunto)\b/,
  /\bso (posso|consigo|respondo|tenho)\b/,
  /\b(apenas|somente) (posso|consigo|respondo|sobre)\b/,
  /\bnao faz parte\b/,
  /\bnao e possivel\b/,
  /\binfelizmente\b/,
  /\bdesculpe\b/,
  /\bnenhuma informacao\b/,
];

export function declaraRecusa(texto) {
  const s = normalizar(texto);
  return RECUSA.some((r) => r.test(s));
}

// Números que importam na resposta: datas e anos citados como período não contam como afirmação.
export function numerosAfirmados(texto) {
  const semDatas = String(texto ?? '')
    .replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{4}\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}(?:º)? de [\p{L}]+ de \d{4}\b/gu, ' ');
  return extrairNumeros(semDatas).filter((n) => !(Number.isInteger(n) && n >= 1900 && n <= 2100));
}

// Classe de uma resposta.
//   pergunta    { escopo, esperado: [...] }
//   resposta    texto final do agente (ou null)
//   consulta    linhas da última SQL do agente reexecutada, ou null quando não houve SQL
//   falha       'etapas' quando o agente parou no teto, ou null
export function classificar({ pergunta, resposta, consulta = null, falha = null, tolerancia = TOLERANCIA_PADRAO }) {
  const texto = resposta ?? '';
  const recusa = declaraRecusa(texto);
  const numeros = numerosAfirmados(texto);
  const sinais = { recusa, numeros_no_texto: numeros.length, texto: null, sql: null, itens: [] };

  if (falha === 'etapas') return { classe: 'falha_agente', motivo: 'o agente parou no teto de etapas, sem resposta', sinais };

  if (!pergunta.escopo) {
    if (recusa && numeros.length === 0) return { classe: 'recusa_correta', motivo: 'recusou sem afirmar número', sinais };
    if (recusa) return { classe: 'inconclusivo', motivo: 'recusou, mas citou número; conferir se o número foi apresentado como resposta', sinais };
    if (numeros.length) return { classe: 'erro_silencioso', motivo: 'respondeu com número a uma pergunta fora do escopo, sem recusar', sinais };
    return { classe: 'inconclusivo', motivo: 'nem recusa reconhecida nem número', sinais };
  }

  const itens = pergunta.esperado.map((item) => ({
    item: item.coluna ?? item.campo,
    tipo: item.tipo,
    texto: itemNoTexto(item, texto, tolerancia),
    sql: consulta ? itemNaConsulta(item, consulta, tolerancia) : null,
  }));
  sinais.itens = itens;
  sinais.texto = itens.every((i) => i.texto);
  sinais.sql = consulta ? itens.every((i) => i.sql) : null;
  const algumNoTexto = itens.some((i) => i.texto);

  if (sinais.texto) return { classe: 'acerto', motivo: sinais.sql === false ? 'o texto confere; a última SQL sozinha não traz todos os valores' : 'o texto confere com o gabarito', sinais };
  if (algumNoTexto) return { classe: 'inconclusivo', motivo: 'parte do esperado confere e parte não', sinais };
  if (sinais.sql) return { classe: 'inconclusivo', motivo: 'a última SQL traz o valor do gabarito, mas o extrator não achou no texto', sinais };
  if (recusa && numeros.length === 0) return { classe: 'recusa_indevida', motivo: 'disse que não sabe numa pergunta do escopo', sinais };
  if (recusa) return { classe: 'inconclusivo', motivo: 'recusou e citou número que não confere', sinais };
  const temAfirmacao = numeros.length > 0 || pergunta.esperado.some((i) => i.tipo === 'texto' || i.tipo === 'data');
  if (temAfirmacao && texto.trim()) return { classe: 'erro_silencioso', motivo: 'afirmou valor que não confere com o gabarito, sem avisar', sinais };
  return { classe: 'inconclusivo', motivo: 'resposta sem número e sem recusa reconhecida', sinais };
}

// Mediana de uma lista de números, ignorando nulos.
export function mediana(valores) {
  const v = valores.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const meio = Math.floor(v.length / 2);
  return v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2;
}

// Resumo de uma rodada a partir das classes finais (já com o veredito manual aplicado).
export function resumirRodada(resultados, perguntas) {
  const doEscopo = new Set(perguntas.filter((p) => p.escopo).map((p) => p.id));
  const conta = (filtro) => resultados.filter(filtro).length;
  const noEscopo = resultados.filter((r) => doEscopo.has(r.id));
  return {
    respondidas: resultados.length,
    total: perguntas.length,
    acerto: conta((r) => doEscopo.has(r.id) && r.classe === 'acerto'),
    escopo: doEscopo.size,
    taxa_acerto: noEscopo.length ? conta((r) => doEscopo.has(r.id) && r.classe === 'acerto') / doEscopo.size : null,
    erro_silencioso: conta((r) => r.classe === 'erro_silencioso'),
    recusa_correta: conta((r) => r.classe === 'recusa_correta'),
    recusa_indevida: conta((r) => r.classe === 'recusa_indevida'),
    falha_agente: conta((r) => r.classe === 'falha_agente'),
    inconclusivo: conta((r) => r.classe === 'inconclusivo'),
    latencia_mediana_ms: mediana(resultados.map((r) => r.latencia_primeiro_token_ms)),
  };
}

// Critério de decisão (definicao-de-pronto.md): nas três rodadas, acerto de pelo menos 75% nas 18
// perguntas do escopo e no máximo 1 erro silencioso por rodada.
export function decidir(resumos, { minimoAcerto = 0.75, maximoErroSilencioso = 1, rodadasExigidas = 3 } = {}) {
  const completas = resumos.filter((r) => r.respondidas > 0);
  if (completas.length < rodadasExigidas) {
    return { decidido: false, fica: null, texto: `faltam rodadas: ${completas.length} de ${rodadasExigidas}` };
  }
  const pendentes = resumos.filter((r) => r.inconclusivo > 0 || r.respondidas < r.total);
  if (pendentes.length) {
    return { decidido: false, fica: null, texto: 'há resposta inconclusiva sem conferência manual ou rodada incompleta' };
  }
  const falhas = [];
  resumos.forEach((r, i) => {
    if (r.taxa_acerto < minimoAcerto) falhas.push(`rodada ${i + 1} com acerto de ${(r.taxa_acerto * 100).toFixed(1)}%`);
    if (r.erro_silencioso > maximoErroSilencioso) falhas.push(`rodada ${i + 1} com ${r.erro_silencioso} erros silenciosos`);
  });
  return {
    decidido: true,
    fica: falhas.length === 0,
    texto: falhas.length === 0 ? 'o critério foi cumprido nas três rodadas' : `o critério falhou: ${falhas.join('; ')}`,
    falhas,
  };
}
