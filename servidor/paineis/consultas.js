// Agregações dos painéis sobre o star schema comercial. Dinheiro é somado em DECIMAL e sai como
// texto, para não passar por ponto flutuante; razão (margem %, participação, peso de mercado) sai
// como número. Cada consulta lista as colunas que usa e liga os valores do filtro por parâmetro.
import { condicaoDoFiltro } from './filtro.js';

async function linhas(conexao, sql, valores = []) {
  const r = await conexao.runAndReadAll(sql, valores);
  return r.getRowObjectsJS();
}

function numero(valor) {
  return valor === null || valor === undefined ? null : Number(valor);
}

// Meses, anos e regiões que a base tem, para montar e conferir o filtro.
export async function opcoesDaBase(conexao) {
  const meses = await linhas(conexao, 'SELECT DISTINCT ano_mes FROM dim_calendario ORDER BY ano_mes');
  const regioes = await linhas(conexao, 'SELECT regiao FROM dim_regiao ORDER BY regiao');
  const listaMeses = meses.map((l) => l.ano_mes);
  const anos = [...new Set(listaMeses.map((m) => Number(m.slice(0, 4))))].sort((a, b) => b - a);
  return { meses: listaMeses, anos, regioes: regioes.map((l) => l.regiao) };
}

async function indicadores(conexao, filtro) {
  const { where, valores } = condicaoDoFiltro(filtro);
  const [l] = await linhas(
    conexao,
    `SELECT count(*)::BIGINT AS vendas,
            sum(f.receita_bruta)::VARCHAR AS receita_bruta,
            (sum(f.receita_bruta) - sum(f.receita_liquida))::VARCHAR AS desconto,
            sum(f.receita_liquida)::VARCHAR AS receita_liquida,
            sum(f.custo_total)::VARCHAR AS custo,
            sum(f.margem)::VARCHAR AS margem,
            (sum(f.margem) / nullif(sum(f.receita_liquida), 0))::DOUBLE AS margem_pct,
            sum(f.quantidade)::BIGINT AS quantidade
       FROM fato_vendas f
      WHERE ${where}`,
    valores,
  );
  return {
    vendas: Number(l.vendas),
    receitaBruta: l.receita_bruta,
    desconto: l.desconto,
    receitaLiquida: l.receita_liquida,
    custo: l.custo,
    margem: l.margem,
    margemPct: numero(l.margem_pct),
    quantidade: numero(l.quantidade),
  };
}

// Todos os meses do período aparecem, inclusive os sem venda no filtro, com zero.
async function mensal(conexao, filtro) {
  const { where, valores } = condicaoDoFiltro(filtro);
  const resultado = await linhas(
    conexao,
    `WITH meses AS (
       SELECT DISTINCT ano_mes FROM dim_calendario WHERE data BETWEEN $1::DATE AND $2::DATE
     ), vendas AS (
       SELECT c.ano_mes, sum(f.receita_liquida) AS receita_liquida, sum(f.margem) AS margem
         FROM fato_vendas f JOIN dim_calendario c ON c.data = f.data
        WHERE ${where}
        GROUP BY c.ano_mes
     )
     SELECT m.ano_mes,
            coalesce(v.receita_liquida, 0)::VARCHAR AS receita_liquida,
            coalesce(v.margem, 0)::VARCHAR AS margem
       FROM meses m LEFT JOIN vendas v ON v.ano_mes = m.ano_mes
      ORDER BY m.ano_mes`,
    valores,
  );
  return resultado.map((l) => ({ mes: l.ano_mes, receitaLiquida: l.receita_liquida, margem: l.margem }));
}

async function porDimensao(conexao, filtro, { tabela, chave, coluna, ordem }) {
  const { where, valores } = condicaoDoFiltro(filtro);
  const resultado = await linhas(
    conexao,
    `SELECT d.${coluna} AS nome,
            sum(f.receita_liquida)::VARCHAR AS receita_liquida,
            (sum(f.margem) / nullif(sum(f.receita_liquida), 0))::DOUBLE AS margem_pct
       FROM fato_vendas f JOIN ${tabela} d ON d.${chave} = f.${chave}
      WHERE ${where}
      GROUP BY d.${coluna}
      ORDER BY ${ordem}`,
    valores,
  );
  return resultado.map((l) => ({ nome: l.nome, receitaLiquida: l.receita_liquida, margemPct: numero(l.margem_pct) }));
}

// Receita do período em todas as regiões. A participação de cada região é medida contra ela, para
// que, com uma região filtrada, a comparação com o peso de mercado continue fazendo sentido.
async function receitaDoPeriodo(conexao, filtro) {
  const { where, valores } = condicaoDoFiltro(filtro, 'f', { comRegiao: false });
  const [l] = await linhas(conexao, `SELECT sum(f.receita_liquida)::VARCHAR AS total FROM fato_vendas f WHERE ${where}`, valores);
  return l.total;
}

async function regioes(conexao, filtro) {
  const { where, valores } = condicaoDoFiltro(filtro);
  const total = await receitaDoPeriodo(conexao, filtro);
  const resultado = await linhas(
    conexao,
    `SELECT f.regiao AS nome,
            sum(f.receita_liquida)::VARCHAR AS receita_liquida,
            sum(f.margem)::VARCHAR AS margem,
            (sum(f.margem) / nullif(sum(f.receita_liquida), 0))::DOUBLE AS margem_pct,
            (sum(f.receita_liquida) / nullif($${valores.length + 1}::DECIMAL(38,2), 0))::DOUBLE AS participacao,
            any_value(r.peso_mercado)::DOUBLE AS peso_mercado
       FROM fato_vendas f JOIN dim_regiao r ON r.regiao = f.regiao
      WHERE ${where}
      GROUP BY f.regiao
      ORDER BY sum(f.receita_liquida) DESC, f.regiao`,
    [...valores, total ?? '0'],
  );
  return resultado.map((l) => ({
    nome: l.nome,
    receitaLiquida: l.receita_liquida,
    margem: l.margem,
    margemPct: numero(l.margem_pct),
    participacao: numero(l.participacao),
    pesoMercado: numero(l.peso_mercado),
  }));
}

async function vendedores(conexao, filtro) {
  const { where, valores } = condicaoDoFiltro(filtro);
  const resultado = await linhas(
    conexao,
    `SELECT v.vendedor_id, v.vendedor, v.regiao,
            sum(f.receita_liquida)::VARCHAR AS receita_liquida,
            sum(f.margem)::VARCHAR AS margem,
            (sum(f.margem) / nullif(sum(f.receita_liquida), 0))::DOUBLE AS margem_pct,
            sum(f.quantidade)::BIGINT AS quantidade
       FROM fato_vendas f JOIN dim_vendedor v ON v.vendedor_id = f.vendedor_id
      WHERE ${where}
      GROUP BY v.vendedor_id, v.vendedor, v.regiao
      ORDER BY sum(f.receita_liquida) DESC, v.vendedor`,
    valores,
  );
  return resultado.map((l) => ({
    id: l.vendedor_id,
    nome: l.vendedor,
    regiao: l.regiao,
    receitaLiquida: l.receita_liquida,
    margem: l.margem,
    margemPct: numero(l.margem_pct),
    quantidade: numero(l.quantidade),
  }));
}

// Linha de total da tabela de regiões: dinheiro somado no banco sobre as mesmas vendas, e o peso de
// mercado somado só das regiões que aparecem na tabela.
async function totalDasRegioes(conexao, filtro, lista) {
  const { where, valores } = condicaoDoFiltro(filtro);
  const total = await receitaDoPeriodo(conexao, filtro);
  const [l] = await linhas(
    conexao,
    `SELECT sum(f.receita_liquida)::VARCHAR AS receita_liquida,
            sum(f.margem)::VARCHAR AS margem,
            (sum(f.margem) / nullif(sum(f.receita_liquida), 0))::DOUBLE AS margem_pct,
            (sum(f.receita_liquida) / nullif($${valores.length + 1}::DECIMAL(38,2), 0))::DOUBLE AS participacao
       FROM fato_vendas f
      WHERE ${where}`,
    [...valores, total ?? '0'],
  );
  return {
    receitaLiquida: l.receita_liquida,
    margem: l.margem,
    margemPct: numero(l.margem_pct),
    participacao: numero(l.participacao),
    pesoMercado: lista.length ? lista.reduce((soma, r) => soma + r.pesoMercado, 0) : null,
  };
}

export async function visaoGeral(conexao, filtro) {
  const { vendas, ...ind } = await indicadores(conexao, filtro);
  return {
    vazio: vendas === 0,
    indicadores: ind,
    mensal: await mensal(conexao, filtro),
    linhaDeProduto: await porDimensao(conexao, filtro, {
      tabela: 'dim_produto',
      chave: 'produto_id',
      coluna: 'categoria',
      ordem: 'sum(f.receita_liquida) DESC, d.categoria',
    }),
    // Porte segue a ordem natural, e não a do valor.
    porte: await porDimensao(conexao, filtro, {
      tabela: 'dim_cliente',
      chave: 'cliente_id',
      coluna: 'porte',
      ordem: "CASE d.porte WHEN 'Grande' THEN 1 WHEN 'Médio' THEN 2 WHEN 'Pequeno' THEN 3 ELSE 4 END, d.porte",
    }),
    regiao: await regioes(conexao, filtro),
  };
}

export async function vendedoresERegioes(conexao, filtro) {
  const lista = await regioes(conexao, filtro);
  return {
    vazio: lista.length === 0,
    regioes: lista,
    totalRegioes: await totalDasRegioes(conexao, filtro, lista),
    vendedores: await vendedores(conexao, filtro),
  };
}
