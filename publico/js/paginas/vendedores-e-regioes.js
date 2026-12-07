// Vendedores e regiões (P2, docs/design.md, seção 5.4): barras agrupadas por região, a tabela de
// regiões contra o peso de mercado e o ranking de vendedores ordenável no próprio navegador.
import { el } from '../comum/dom.js';
import { BlocoDeGrafico, configBarrasHorizontais, resumoDeBarras } from '../comum/graficos.js';
import { moedaCompleta, moedaCurta, percentual, pontosPercentuais, quantidade } from '../comum/formato.js';
import { iniciarPainel } from '../comum/painel.js';

const tabelaRegioes = document.getElementById('tabela-regioes');
const tabelaRanking = document.getElementById('tabela-ranking');
const cabecalhosOrdenaveis = [...tabelaRanking.querySelectorAll('th[data-ordenar]')];

let painel;
const barras = new BlocoDeGrafico(document.querySelector('[data-visual="regioes-barras"]'), {
  aoTentarDeNovo: () => painel?.recarregar(),
});

let vendedores = [];
let ordem = { coluna: 'receitaLiquida', direcao: 'descending' };

function celula(texto, classe) {
  return el('td', { classe }, texto);
}

// Dinheiro em tabela: o valor cheio, e o abreviado que o CSS mostra no lugar dele no celular.
function dinheiro(valor) {
  return [
    el('span', { classe: 'valor-cheio' }, moedaCompleta(valor)),
    el('span', { classe: 'valor-curto', atributos: { 'aria-hidden': 'true' } }, moedaCurta(valor)),
  ];
}

function desenharBarras(regioes) {
  const receita = regioes.map((r) => Number(r.receitaLiquida));
  const margem = regioes.map((r) => Number(r.margem));
  barras.mostrar({
    config: configBarrasHorizontais({
      rotulos: regioes.map((r) => r.nome),
      series: [
        { nome: 'Receita líquida', valores: receita, textos: regioes.map((r) => moedaCurta(r.receitaLiquida)) },
        { nome: 'Margem', valores: margem, textos: regioes.map((r) => moedaCurta(r.margem)) },
      ],
    }),
    resumo: resumoDeBarras(
      'Receita líquida e margem por região',
      regioes.map((r) => `${r.nome}, receita ${moedaCurta(r.receitaLiquida)} e margem ${moedaCurta(r.margem)}`),
    ),
    tabela: {
      colunas: [{ titulo: 'Região' }, { titulo: 'Receita líquida', numero: true }, { titulo: 'Margem', numero: true }],
      linhas: regioes.map((r) => [r.nome, moedaCompleta(r.receitaLiquida), moedaCompleta(r.margem)]),
    },
  });
}

function celulaDiferenca(participacao, peso) {
  const diferenca = participacao === null || peso === null ? null : participacao - peso;
  const { texto, direcao } = pontosPercentuais(diferenca);
  const classe = { acima: 'variacao-acima', abaixo: 'variacao-abaixo' }[direcao];
  return el('td', { classe: 'num' }, classe ? el('span', { classe }, texto) : texto);
}

function linhaDeRegiao(r, { total = false } = {}) {
  const nome = el('th', { atributos: { scope: 'row' } }, total ? 'Total' : r.nome);
  return el(
    'tr',
    {},
    nome,
    el('td', { classe: 'num' }, ...dinheiro(r.receitaLiquida)),
    celula(moedaCompleta(r.margem), 'num col-opcional'),
    celula(percentual(r.margemPct), 'num col-opcional'),
    celula(percentual(r.participacao), 'num'),
    celula(percentual(r.pesoMercado), 'num col-opcional'),
    celulaDiferenca(r.participacao, r.pesoMercado),
  );
}

function desenharRegioes(regioes, total) {
  tabelaRegioes.tBodies[0].replaceChildren(...regioes.map((r) => linhaDeRegiao(r)));
  tabelaRegioes.tFoot.replaceChildren(linhaDeRegiao(total, { total: true }));
}

function valorParaOrdenar(vendedor, coluna) {
  const v = vendedor[coluna];
  return v === null || v === undefined ? -Infinity : Number(v);
}

function desenharRanking() {
  const corpo = tabelaRanking.tBodies[0];
  if (vendedores.length === 0) {
    corpo.replaceChildren(
      el('tr', { classe: 'tabela-vazia' }, el('td', { atributos: { colspan: '7' } }, 'Nenhum vendedor com venda neste filtro.')),
    );
    return;
  }
  const sentido = ordem.direcao === 'descending' ? -1 : 1;
  const lista = [...vendedores].sort((a, b) => {
    const diferenca = valorParaOrdenar(a, ordem.coluna) - valorParaOrdenar(b, ordem.coluna);
    return diferenca !== 0 ? sentido * diferenca : a.nome.localeCompare(b.nome, 'pt-BR');
  });
  const maior = Math.max(...vendedores.map((v) => Number(v.receitaLiquida)), 0);
  corpo.replaceChildren(
    ...lista.map((v, i) => {
      const proporcao = maior > 0 ? Math.max(0, Number(v.receitaLiquida)) / maior : 0;
      const barra = el('span', { classe: 'barra-dado', atributos: { 'aria-hidden': 'true' } });
      barra.style.setProperty('--proporcao', proporcao.toFixed(4));
      return el(
        'tr',
        {},
        celula(String(i + 1), 'num'),
        el('th', { atributos: { scope: 'row' } }, v.nome, el('span', { classe: 'vendedor-regiao' }, v.regiao)),
        celula(v.regiao, 'col-opcional'),
        el('td', { classe: 'num celula-barra' }, barra, ...dinheiro(v.receitaLiquida)),
        celula(moedaCompleta(v.margem), 'num col-opcional'),
        celula(percentual(v.margemPct), 'num'),
        celula(quantidade(v.quantidade, { completa: true }), 'num col-opcional'),
      );
    }),
  );
}

function marcarOrdem() {
  for (const th of cabecalhosOrdenaveis) {
    if (th.dataset.ordenar === ordem.coluna) th.setAttribute('aria-sort', ordem.direcao);
    else th.removeAttribute('aria-sort');
  }
}

// Primeiro toque ordena do maior para o menor; o segundo, na mesma coluna, inverte.
for (const th of cabecalhosOrdenaveis) {
  th.querySelector('button').addEventListener('click', () => {
    const coluna = th.dataset.ordenar;
    const direcao = ordem.coluna === coluna && ordem.direcao === 'descending' ? 'ascending' : 'descending';
    ordem = { coluna, direcao };
    marcarOrdem();
    desenharRanking();
  });
}

function desenhar(dados) {
  desenharBarras(dados.regioes);
  desenharRegioes(dados.regioes, dados.totalRegioes);
  vendedores = dados.vendedores;
  desenharRanking();
}

function desenharVazio() {
  barras.mostrarVazio('Sem vendas neste filtro');
  tabelaRegioes.tBodies[0].replaceChildren();
  tabelaRegioes.tFoot.replaceChildren(
    linhaDeRegiao({ receitaLiquida: null, margem: null, margemPct: null, participacao: null, pesoMercado: null }, { total: true }),
  );
  vendedores = [];
  desenharRanking();
}

painel = iniciarPainel({ endpoint: '/api/paineis/vendedores-e-regioes', desenhar, desenharVazio });
