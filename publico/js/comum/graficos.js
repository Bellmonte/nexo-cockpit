// Gráficos dos painéis (docs/design.md, seção 6), com o Chart.js servido pelo próprio portal em
// /js/vendor/. Sem animação, altura fixa pelo CSS, resumo escrito em aria-label e tabela alternável
// no mesmo espaço. O rótulo na ponta da barra é desenhado pelo plugin "rotulos", escrito aqui.
import { el } from './dom.js';
import { moedaCompleta, moedaEixo } from './formato.js';

const estilo = getComputedStyle(document.documentElement);
const token = (nome) => estilo.getPropertyValue(nome).trim();

export const CORES = Object.freeze({
  serie1: token('--grafico-serie-1'),
  serie2: token('--grafico-serie-2'),
  deducao: token('--grafico-deducao'),
  eixo: token('--grafico-eixo'),
  grade: token('--grafico-grade'),
  tinta: token('--cor-tinta'),
  tintaSecundaria: token('--cor-tinta-secundaria'),
});
const FAMILIA = token('--fonte-texto') || 'system-ui, sans-serif';
const FONTE_ROTULO = `600 12px ${FAMILIA}`;
const ALTURA_LINHA_ROTULO = 14;

function chartDisponivel() {
  return typeof window.Chart === 'function';
}

// Rótulo escrito na ponta de cada barra, vindo de dataset.rotulos. Na barra horizontal fica depois
// da ponta; na vertical, acima do topo.
const pluginRotulos = {
  id: 'rotulos',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const horizontal = chart.options.indexAxis === 'y';
    ctx.save();
    ctx.font = FONTE_ROTULO;
    ctx.fillStyle = CORES.tinta;
    chart.data.datasets.forEach((conjunto, i) => {
      if (!Array.isArray(conjunto.rotulos)) return;
      const meta = chart.getDatasetMeta(i);
      if (meta.hidden) return;
      meta.data.forEach((barra, j) => {
        const texto = conjunto.rotulos[j];
        if (!texto) return;
        if (horizontal) {
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(texto, Math.max(barra.x, barra.base) + 6, barra.y);
        } else {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          const topo = Math.min(barra.y, barra.base) - 4;
          // Rótulo mais largo que a vaga da barra quebra em duas linhas depois do "R$", para não
          // invadir o vizinho nas larguras estreitas.
          const vaga = chart.chartArea.width / Math.max(1, meta.data.length);
          const quebra = texto.search(/\s/);
          if (ctx.measureText(texto).width > vaga - 4 && quebra > 0) {
            ctx.fillText(texto.slice(quebra + 1), barra.x, topo);
            ctx.fillText(texto.slice(0, quebra), barra.x, topo - ALTURA_LINHA_ROTULO);
          } else {
            ctx.fillText(texto, barra.x, topo);
          }
        }
      });
    });
    ctx.restore();
  },
};

if (chartDisponivel()) {
  const { Chart } = window;
  Chart.register(pluginRotulos);
  Chart.defaults.font.family = FAMILIA;
  Chart.defaults.font.size = 12;
  Chart.defaults.color = CORES.eixo;
  Chart.defaults.animation = false;
  Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.plugins.legend.display = false;
}

let medidor;
function larguraMaxima(textos, fonte) {
  medidor ??= document.createElement('canvas').getContext('2d');
  medidor.font = fonte;
  return Math.ceil(Math.max(0, ...textos.filter(Boolean).map((t) => medidor.measureText(t).width)));
}

// Largura do maior rótulo, para reservar o espaço à direita das barras horizontais.
export function larguraDosRotulos(textos) {
  return larguraMaxima(textos, FONTE_ROTULO);
}

const dicaMoeda = {
  callbacks: {
    label: (contexto) => {
      const bruto = contexto.raw;
      const valor = Array.isArray(bruto) ? bruto[1] - bruto[0] : bruto;
      return `${contexto.dataset.label ?? contexto.label}: ${moedaCompleta(valor)}`;
    },
  },
};

// Colunas de receita com a linha de margem, por mês.
export function configMensal({ rotulos, receita, margem }) {
  return {
    type: 'bar',
    data: {
      labels: rotulos,
      datasets: [
        { type: 'bar', label: 'Receita líquida', data: receita, backgroundColor: CORES.serie1, order: 2, maxBarThickness: 24 },
        {
          type: 'line',
          label: 'Margem',
          data: margem,
          borderColor: CORES.serie2,
          backgroundColor: CORES.serie2,
          borderWidth: 2,
          pointRadius: 3,
          pointHoverRadius: 4,
          order: 1,
        },
      ],
    },
    options: {
      plugins: { tooltip: dicaMoeda },
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } },
        y: { beginAtZero: true, grid: { color: CORES.grade }, border: { display: false }, ticks: { callback: (v) => moedaEixo(v), maxTicksLimit: 6 } },
      },
    },
  };
}

// Ponte da receita bruta à margem: barras flutuantes, totais na cor da série e deduções em cinza.
export function configPonte({ rotulos, intervalos, deducao, textos }) {
  return {
    type: 'bar',
    data: {
      labels: rotulos,
      datasets: [
        {
          label: 'Valor',
          data: intervalos,
          backgroundColor: deducao.map((d) => (d ? CORES.deducao : CORES.serie1)),
          rotulos: textos,
          maxBarThickness: 48,
        },
      ],
    },
    options: {
      // Espaço para o rótulo acima da barra mais alta, inclusive quando ele quebra em duas linhas.
      layout: { padding: { top: 34 } },
      plugins: {
        tooltip: {
          callbacks: { label: (c) => `${c.label.toString().replaceAll(',', ' ')}: ${moedaCompleta(c.raw[1] - c.raw[0])}` },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: CORES.eixo, maxRotation: 0, autoSkip: false } },
        y: { display: false, beginAtZero: true },
      },
    },
  };
}

// Nome acima da barra, para o bloco estreito. Quando o nome e o rótulo da ponta juntos tomariam mais
// que esta fração da largura do gráfico, o nome sai da esquerda e sobe para cima da barra, e a barra
// fica com toda a largura que o rótulo deixa. Acontece nos blocos de 4 de 12 colunas a 1280, no tablet
// e no celular; a 1920 o nome continua à esquerda.
const FRACAO_NOMES_AO_LADO = 0.55;
const RESPIRO_NOME = 3;

function pluginNomeAcima(decidir) {
  return {
    id: 'nomeAcima',
    beforeLayout(chart) {
      chart.$nomeAcima = decidir(chart);
    },
    // Com o nome acima, cada vaga de categoria guarda uma linha de texto além da barra: com muitas
    // categorias (as cinco regiões), a barra afina em vez de o nome encostar na barra de cima.
    afterLayout(chart) {
      const conjuntos = chart.data.datasets;
      const vaga = chart.chartArea.height / Math.max(1, chart.data.labels.length);
      const livre = Math.floor((vaga - ALTURA_LINHA_ROTULO - RESPIRO_NOME * 2) / Math.max(1, conjuntos.length));
      for (const conjunto of conjuntos) {
        conjunto.$espessura ??= conjunto.maxBarThickness;
        conjunto.maxBarThickness = chart.$nomeAcima ? Math.max(6, Math.min(conjunto.$espessura, livre)) : conjunto.$espessura;
      }
    },
    afterDatasetsDraw(chart) {
      if (!chart.$nomeAcima) return;
      const { ctx } = chart;
      ctx.save();
      ctx.font = `12px ${FAMILIA}`;
      ctx.fillStyle = CORES.tintaSecundaria;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      chart.data.labels.forEach((nome, j) => {
        let topo = Infinity;
        chart.data.datasets.forEach((_, i) => {
          const meta = chart.getDatasetMeta(i);
          const barra = meta.hidden ? undefined : meta.data[j];
          if (barra) topo = Math.min(topo, barra.y - barra.height / 2);
        });
        if (Number.isFinite(topo)) ctx.fillText(nome, chart.chartArea.left, topo - RESPIRO_NOME);
      });
      ctx.restore();
    },
  };
}

// Barras horizontais com uma ou duas séries e o rótulo escrito na ponta.
export function configBarrasHorizontais({ rotulos, series }) {
  const reserva = larguraDosRotulos(series.flatMap((s) => s.textos)) + 12;
  // Com o nome ao lado, o eixo fica com a largura do maior nome e quem encolhe é a barra; o Chart.js
  // cortaria o nome se decidisse sozinho.
  const larguraDosNomes = larguraMaxima(rotulos, `12px ${FAMILIA}`) + 12;
  const nomeAcima = (chart) => larguraDosNomes + reserva > chart.width * FRACAO_NOMES_AO_LADO;
  return {
    type: 'bar',
    data: {
      labels: rotulos,
      datasets: series.map((s, i) => ({
        label: s.nome,
        data: s.valores,
        backgroundColor: i === 0 ? CORES.serie1 : CORES.serie2,
        rotulos: s.textos,
        maxBarThickness: series.length > 1 ? 16 : 24,
      })),
    },
    plugins: [pluginNomeAcima(nomeAcima)],
    options: {
      indexAxis: 'y',
      // Com o nome acima, a primeira barra precisa de uma linha livre em cima.
      layout: { padding: (c) => ({ right: reserva, top: c.chart.$nomeAcima ? 16 : 0 }) },
      plugins: { tooltip: dicaMoeda },
      scales: {
        x: { display: false, beginAtZero: true },
        y: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: CORES.tintaSecundaria,
            callback(valor) {
              return this.chart.$nomeAcima ? '' : this.getLabelForValue(valor);
            },
          },
          afterFit: (escala) => {
            escala.width = escala.chart.$nomeAcima ? 0 : larguraDosNomes;
          },
        },
      },
    },
  };
}

function montarTabela({ legenda, colunas, linhas }) {
  const cabeca = el('tr', {}, ...colunas.map((c) => el('th', { classe: c.numero ? 'num' : undefined, atributos: { scope: 'col' } }, c.titulo)));
  const corpo = linhas.map((linha) =>
    el(
      'tr',
      {},
      ...linha.map((celula, i) =>
        i === 0 ? el('th', { atributos: { scope: 'row' } }, celula) : el('td', { classe: colunas[i].numero ? 'num' : undefined }, celula),
      ),
    ),
  );
  return el('table', { classe: 'tabela' }, el('caption', { classe: 'so-leitor' }, legenda), el('thead', {}, cabeca), el('tbody', {}, ...corpo));
}

// Um bloco de visual: gráfico, tabela alternável, vazio por filtro e erro, sempre no mesmo espaço.
export class BlocoDeGrafico {
  constructor(secao, { aoTentarDeNovo } = {}) {
    this.secao = secao;
    this.area = secao.querySelector('.grafico');
    this.botao = secao.querySelector('[data-alternar]');
    this.legenda = secao.querySelector('.legenda');
    this.titulo = secao.querySelector('h2')?.textContent ?? '';
    this.aoTentarDeNovo = aoTentarDeNovo;
    this.emTabela = false;
    this.grafico = null;
    this.ultimo = null;
    this.botao?.addEventListener('click', () => this.alternar());
  }

  alternar() {
    if (this.botao.getAttribute('aria-disabled') === 'true') return;
    this.emTabela = !this.emTabela;
    this.botao.setAttribute('aria-pressed', String(this.emTabela));
    this.botao.textContent = this.emTabela ? 'Ver gráfico' : 'Ver tabela';
    if (this.ultimo) this.mostrar(this.ultimo);
  }

  limparArea({ comLegenda = false } = {}) {
    this.area.classList.remove('esqueleto');
    this.area.removeAttribute('aria-hidden');
    if (this.legenda) this.legenda.hidden = !comLegenda;
  }

  // dados: { config, resumo, tabela: { colunas, linhas } }
  mostrar(dados) {
    this.ultimo = dados;
    this.limparArea({ comLegenda: !this.emTabela });
    this.botao?.removeAttribute('aria-disabled');
    if (this.emTabela) {
      this.destruir();
      const rolagem = el('div', { classe: 'tabela-alternavel', atributos: { tabindex: '0', role: 'region', 'aria-label': `Tabela: ${this.titulo}` } }, montarTabela({ legenda: this.titulo, ...dados.tabela }));
      this.area.replaceChildren(rolagem);
      return;
    }
    try {
      if (!chartDisponivel()) throw new Error('Chart.js não carregou');
      let canvas = this.area.querySelector('canvas');
      if (!canvas || !this.grafico) {
        this.destruir();
        canvas = el('canvas', { atributos: { role: 'img' } });
        this.area.replaceChildren(el('div', { classe: 'grafico-tela' }, canvas));
        this.grafico = new window.Chart(canvas, dados.config);
      } else {
        this.grafico.data = dados.config.data;
        this.grafico.options = dados.config.options;
        this.grafico.update('none');
      }
      canvas.setAttribute('aria-label', dados.resumo);
    } catch (erro) {
      console.error('[painel] não foi possível desenhar o gráfico:', erro);
      this.mostrarErro();
    }
  }

  mostrarVazio(texto = 'Sem vendas neste filtro') {
    this.ultimo = null;
    this.destruir();
    this.limparArea();
    this.botao?.setAttribute('aria-disabled', 'true');
    this.area.replaceChildren(el('p', { classe: 'grafico-aviso' }, texto));
  }

  mostrarErro() {
    this.destruir();
    this.limparArea();
    const botao = el('button', { classe: 'botao botao-secundario', atributos: { type: 'button' } }, 'Tentar de novo');
    botao.addEventListener('click', () => {
      if (this.ultimo && chartDisponivel()) this.mostrar(this.ultimo);
      else this.aoTentarDeNovo?.();
    });
    this.area.replaceChildren(el('div', { classe: 'grafico-aviso' }, el('p', {}, 'Não foi possível carregar este gráfico.'), botao));
  }

  destruir() {
    this.grafico?.destroy();
    this.grafico = null;
  }
}

// Resumo das barras: título e cada categoria com o valor, até seis; acima disso, cinco e "e mais N".
export function resumoDeBarras(titulo, itens) {
  const lista = itens.length > 6 ? itens.slice(0, 5) : itens;
  const resto = itens.length > 6 ? `; e mais ${itens.length - 5}` : '';
  return `${titulo}: ${lista.join('; ')}${resto}.`;
}
