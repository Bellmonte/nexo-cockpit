// Visão geral comercial (P1, docs/design.md, seção 5.3): sete indicadores e cinco visuais, todos
// vindos de uma chamada só a /api/paineis/visao-geral, com o filtro de período e região.
import { BlocoDeGrafico, configBarrasHorizontais, configMensal, configPonte, resumoDeBarras } from '../comum/graficos.js';
import { formatarMes, moedaCompleta, moedaCurta, percentual, quantidade } from '../comum/formato.js';
import { iniciarPainel } from '../comum/painel.js';

const TEXTO_VAZIO = 'Sem vendas neste filtro';

const indicadores = new Map(
  [...document.querySelectorAll('[data-indicador]')].map((li) => [
    li.dataset.indicador,
    {
      valor: li.querySelector('.valor'),
      exato: li.querySelector('[data-exato]'),
      referencia: li.querySelector('[data-referencia]'),
      referenciaOriginal: li.querySelector('[data-referencia]').textContent,
      rotulo: li.querySelector('.rotulo').textContent,
    },
  ]),
);

let painel;
const blocos = Object.fromEntries(
  [...document.querySelectorAll('[data-visual]')].map((secao) => [
    secao.dataset.visual,
    new BlocoDeGrafico(secao, { aoTentarDeNovo: () => painel?.recarregar() }),
  ]),
);

// Razão entre dois valores em texto decimal; nula quando o divisor é zero.
function razao(parte, todo) {
  const t = Number(todo);
  return t ? Number(parte) / t : null;
}

function escreverIndicador(nome, { visivel, exato, referencia }) {
  const item = indicadores.get(nome);
  item.valor.textContent = visivel;
  item.exato.textContent = exato && exato !== visivel ? `Valor exato: ${exato}` : '';
  item.referencia.textContent = referencia ?? item.referenciaOriginal;
}

function desenharIndicadores(ind) {
  const moeda = (valor) => ({ visivel: moedaCurta(valor), exato: moedaCompleta(valor) });
  escreverIndicador('receitaLiquida', moeda(ind.receitaLiquida));
  escreverIndicador('margem', moeda(ind.margem));
  escreverIndicador('margemPct', { visivel: percentual(ind.margemPct) });
  escreverIndicador('receitaBruta', moeda(ind.receitaBruta));
  escreverIndicador('desconto', {
    ...moeda(ind.desconto),
    referencia: `${percentual(razao(ind.desconto, ind.receitaBruta))} da receita bruta`,
  });
  escreverIndicador('custo', {
    ...moeda(ind.custo),
    referencia: `${percentual(razao(ind.custo, ind.receitaLiquida))} da receita líquida`,
  });
  escreverIndicador('quantidade', {
    visivel: quantidade(ind.quantidade),
    exato: quantidade(ind.quantidade, { completa: true }),
  });
}

function desenharMensal(mensal, filtro) {
  const receita = mensal.map((m) => Number(m.receitaLiquida));
  const margem = mensal.map((m) => Number(m.margem));
  const iMaior = receita.indexOf(Math.max(...receita));
  const iMenor = receita.indexOf(Math.min(...receita));
  const ultimo = mensal.at(-1);
  const periodo = filtro.de === filtro.ate ? `em ${formatarMes(filtro.de)}` : `de ${formatarMes(filtro.de)} a ${formatarMes(filtro.ate)}`;
  const resumo =
    `Receita líquida e margem por mês, ${periodo}. ` +
    `Maior receita em ${formatarMes(mensal[iMaior].mes)}, ${moedaCurta(receita[iMaior])}. ` +
    `Menor em ${formatarMes(mensal[iMenor].mes)}, ${moedaCurta(receita[iMenor])}. ` +
    `Último mês, ${formatarMes(ultimo.mes)}: receita de ${moedaCurta(ultimo.receitaLiquida)} e margem de ${moedaCurta(ultimo.margem)}.`;
  blocos.mensal.mostrar({
    config: configMensal({ rotulos: mensal.map((m) => formatarMes(m.mes, { curto: true })), receita, margem }),
    resumo,
    tabela: {
      colunas: [{ titulo: 'Mês' }, { titulo: 'Receita líquida', numero: true }, { titulo: 'Margem', numero: true }],
      linhas: mensal.map((m) => [formatarMes(m.mes), moedaCompleta(m.receitaLiquida), moedaCompleta(m.margem)]),
    },
  });
}

function desenharPonte(ind) {
  const bruta = Number(ind.receitaBruta);
  const liquida = Number(ind.receitaLiquida);
  const margem = Number(ind.margem);
  const passos = [
    { rotulo: ['Receita', 'bruta'], intervalo: [0, bruta], deducao: false, valor: ind.receitaBruta },
    { rotulo: 'Desconto', intervalo: [liquida, bruta], deducao: true, valor: ind.desconto },
    { rotulo: ['Receita', 'líquida'], intervalo: [0, liquida], deducao: false, valor: ind.receitaLiquida },
    { rotulo: 'Custo', intervalo: [margem, liquida], deducao: true, valor: ind.custo },
    { rotulo: 'Margem', intervalo: [0, margem], deducao: false, valor: ind.margem },
  ];
  const resumo =
    `Da receita bruta à margem: receita bruta de ${moedaCurta(ind.receitaBruta)}, menos ${moedaCurta(ind.desconto)} de desconto, ` +
    `dá receita líquida de ${moedaCurta(ind.receitaLiquida)}; menos ${moedaCurta(ind.custo)} de custo, dá margem de ${moedaCurta(ind.margem)}.`;
  blocos.ponte.mostrar({
    config: configPonte({
      rotulos: passos.map((p) => p.rotulo),
      intervalos: passos.map((p) => p.intervalo),
      deducao: passos.map((p) => p.deducao),
      textos: passos.map((p) => (p.deducao ? `-${moedaCurta(p.valor)}` : moedaCurta(p.valor))),
    }),
    resumo,
    tabela: {
      colunas: [{ titulo: 'Etapa' }, { titulo: 'Valor', numero: true }],
      linhas: passos.map((p) => [
        Array.isArray(p.rotulo) ? p.rotulo.join(' ') : p.rotulo,
        p.deducao ? `-${moedaCompleta(p.valor)}` : moedaCompleta(p.valor),
      ]),
    },
  });
}

// Barras de uma série com a margem % (ou a participação) escrita depois do valor.
function desenharBarras(bloco, titulo, itens, { complemento, tituloComplemento, falaComplemento }) {
  const textos = itens.map((i) => `${moedaCurta(i.receitaLiquida)} · ${percentual(complemento(i))}`);
  bloco.mostrar({
    config: configBarrasHorizontais({
      rotulos: itens.map((i) => i.nome),
      series: [{ nome: 'Receita líquida', valores: itens.map((i) => Number(i.receitaLiquida)), textos }],
    }),
    resumo: resumoDeBarras(
      titulo,
      itens.map((i) => `${i.nome}, ${moedaCurta(i.receitaLiquida)}, ${falaComplemento} ${percentual(complemento(i))}`),
    ),
    tabela: {
      colunas: [{ titulo: 'Categoria' }, { titulo: 'Receita líquida', numero: true }, { titulo: tituloComplemento, numero: true }],
      linhas: itens.map((i) => [i.nome, moedaCompleta(i.receitaLiquida), percentual(complemento(i))]),
    },
  });
}

function desenhar(dados) {
  desenharIndicadores(dados.indicadores);
  desenharMensal(dados.mensal, dados.filtro);
  desenharPonte(dados.indicadores);
  desenharBarras(blocos.linha, 'Receita líquida por linha de produto', dados.linhaDeProduto, {
    complemento: (i) => i.margemPct,
    tituloComplemento: 'Margem %',
    falaComplemento: 'margem de',
  });
  desenharBarras(blocos.porte, 'Receita líquida por porte de cliente', dados.porte, {
    complemento: (i) => i.margemPct,
    tituloComplemento: 'Margem %',
    falaComplemento: 'margem de',
  });
  desenharBarras(blocos.regiao, 'Receita líquida por região', dados.regiao, {
    complemento: (i) => i.participacao,
    tituloComplemento: 'Participação',
    falaComplemento: 'participação de',
  });
}

function desenharVazio() {
  for (const nome of indicadores.keys()) {
    escreverIndicador(nome, { visivel: '-', referencia: TEXTO_VAZIO });
  }
  for (const bloco of Object.values(blocos)) bloco.mostrarVazio(TEXTO_VAZIO);
}

painel = iniciarPainel({ endpoint: '/api/paineis/visao-geral', desenhar, desenharVazio });
