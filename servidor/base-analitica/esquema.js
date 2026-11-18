// Esquema da base analítica: o star schema comercial, com cada coluna declarada e tipada. Nada é
// inferido na leitura do CSV, e todo valor em dinheiro é DECIMAL(18,2), para que a soma seja exata.
// A ordem da lista é a ordem de carga, de modo que toda chave estrangeira encontra a linha de destino.

const DINHEIRO = 'DECIMAL(18,2)';
const RAZAO = 'DECIMAL(6,4)';

export const TABELAS = Object.freeze([
  {
    nome: 'dim_regiao',
    colunas: [
      ['regiao', 'VARCHAR'],
      ['peso_mercado', RAZAO],
    ],
    chave: ['regiao'],
    estrangeiras: [],
  },
  {
    nome: 'dim_calendario',
    colunas: [
      ['data', 'DATE'],
      ['ano', 'INTEGER'],
      ['mes', 'INTEGER'],
      ['nome_mes', 'VARCHAR'],
      ['ano_mes', 'VARCHAR'],
      ['trimestre', 'INTEGER'],
      ['dia_semana', 'VARCHAR'],
      ['fim_de_semana', 'BOOLEAN'],
    ],
    chave: ['data'],
    estrangeiras: [],
  },
  {
    nome: 'dim_produto',
    colunas: [
      ['produto_id', 'INTEGER'],
      ['produto', 'VARCHAR'],
      ['categoria', 'VARCHAR'],
      ['preco_tabela', DINHEIRO],
      ['custo_unitario', DINHEIRO],
    ],
    chave: ['produto_id'],
    estrangeiras: [],
  },
  {
    nome: 'dim_cliente',
    colunas: [
      ['cliente_id', 'INTEGER'],
      ['cliente', 'VARCHAR'],
      ['porte', 'VARCHAR'],
      ['regiao', 'VARCHAR'],
      ['cidade', 'VARCHAR'],
    ],
    chave: ['cliente_id'],
    estrangeiras: [['regiao', 'dim_regiao', 'regiao']],
  },
  {
    nome: 'dim_vendedor',
    colunas: [
      ['vendedor_id', 'INTEGER'],
      ['vendedor', 'VARCHAR'],
      ['regiao', 'VARCHAR'],
      ['fator_performance', RAZAO],
    ],
    chave: ['vendedor_id'],
    estrangeiras: [['regiao', 'dim_regiao', 'regiao']],
  },
  {
    nome: 'fato_vendas',
    colunas: [
      ['venda_id', 'INTEGER'],
      ['data', 'DATE'],
      ['produto_id', 'INTEGER'],
      ['cliente_id', 'INTEGER'],
      ['vendedor_id', 'INTEGER'],
      ['regiao', 'VARCHAR'],
      ['quantidade', 'INTEGER'],
      ['desconto_pct', RAZAO],
      ['receita_bruta', DINHEIRO],
      ['receita_liquida', DINHEIRO],
      ['custo_total', DINHEIRO],
      ['margem', DINHEIRO],
    ],
    chave: ['venda_id'],
    estrangeiras: [
      ['data', 'dim_calendario', 'data'],
      ['produto_id', 'dim_produto', 'produto_id'],
      ['cliente_id', 'dim_cliente', 'cliente_id'],
      ['vendedor_id', 'dim_vendedor', 'vendedor_id'],
      ['regiao', 'dim_regiao', 'regiao'],
    ],
  },
]);

export const NOMES_TABELAS = Object.freeze(TABELAS.map((t) => t.nome));

// Colunas do fato que o manifesto soma, com o jeito certo de comparar cada uma.
export const SOMAS_FATO = Object.freeze({
  quantidade: 'inteiro',
  receita_bruta: 'dinheiro',
  receita_liquida: 'dinheiro',
  custo_total: 'dinheiro',
  margem: 'dinheiro',
});

export function ddlTabela(tabela) {
  const linhas = tabela.colunas.map(([nome, tipo]) => `  ${nome} ${tipo} NOT NULL`);
  linhas.push(`  PRIMARY KEY (${tabela.chave.join(', ')})`);
  for (const [coluna, destino, colunaDestino] of tabela.estrangeiras) {
    linhas.push(`  FOREIGN KEY (${coluna}) REFERENCES ${destino} (${colunaDestino})`);
  }
  return `CREATE TABLE ${tabela.nome} (\n${linhas.join(',\n')}\n)`;
}

function literal(texto) {
  return `'${String(texto).replaceAll("'", "''")}'`;
}

// INSERT com a lista de colunas explícita, lendo o CSV com o tipo de cada coluna fixado e a
// detecção automática desligada.
export function sqlCargaTabela(tabela, caminhoCsv) {
  const nomes = tabela.colunas.map(([nome]) => nome).join(', ');
  const tipos = tabela.colunas.map(([nome, tipo]) => `${literal(nome)}: ${literal(tipo)}`).join(', ');
  return (
    `INSERT INTO ${tabela.nome} (${nomes})\n` +
    `SELECT ${nomes} FROM read_csv(${literal(caminhoCsv)}, header = true, auto_detect = false, ` +
    `delim = ',', quote = '"', escape = '"', strict_mode = true, columns = {${tipos}})`
  );
}
