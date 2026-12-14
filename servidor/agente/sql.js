// Ferramenta de SQL do agente (RF-22, RNF-07 e RNF-33). A consulta roda sobre a base analítica aberta
// só para leitura (servidor/base-analitica/leitura.js), e aqui entram as travas que dependem do texto:
// uma instrução por chamada, só SELECT, tempo limite com interrupção e corte de linhas. A conexão
// somente leitura é a garantia de fundo; estas travas dão ao modelo uma recusa clara, em vez de um erro
// do banco.
import { StatementType } from '@duckdb/node-api';

export const LIMITE_SQL = Object.freeze({
  // Lê uma linha além do que mostra, para saber se o resultado foi cortado.
  lidas: 201,
  exibidas: 200,
  aoModelo: 30,
  tempoMs: 10_000,
  caracteres: 4000,
  // Consultas do agente rodando ao mesmo tempo no processo. As demais esperam a vez, para que perguntas
  // simultâneas nunca tomem o pool de threads dos painéis (docs/estresse.md, D1).
  simultaneas: 2,
});

// Fila simples: no máximo LIMITE_SQL.simultaneas consultas do agente ao mesmo tempo.
let emExecucao = 0;
const aguardando = [];
async function comVaga(tarefa) {
  if (emExecucao >= LIMITE_SQL.simultaneas) await new Promise((ok) => aguardando.push(ok));
  emExecucao += 1;
  try {
    return await tarefa();
  } finally {
    emExecucao -= 1;
    aguardando.shift()?.();
  }
}

export function consultasDoAgenteEmExecucao() {
  return { emExecucao, aguardando: aguardando.length };
}

export class RecusaDeSql extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.name = 'RecusaDeSql';
    this.codigo = codigo;
  }
}

const MENSAGENS = Object.freeze({
  vazia: 'A consulta veio vazia.',
  longa: `A consulta passa de ${LIMITE_SQL.caracteres} caracteres.`,
  varias: 'Só uma instrução por chamada. Separe as consultas.',
  nao_select: 'Só consultas de leitura (SELECT) são aceitas. A base não pode ser alterada pelo agente.',
  tempo: `A consulta passou de ${LIMITE_SQL.tempoMs / 1000} segundos e foi interrompida. Simplifique ou filtre mais.`,
  sem_base: 'A base analítica ainda não foi carregada.',
});

function recusar(codigo) {
  return new RecusaDeSql(codigo, MENSAGENS[codigo]);
}

// Erro do banco vira texto curto para o modelo corrigir a consulta. Caminho de arquivo nunca sai.
function textoDoErroDoBanco(erro) {
  const primeira = String(erro?.message ?? 'erro desconhecido').split('\n')[0];
  return primeira.replace(/[A-Za-z]:[\\/][^\s'"]*/g, '<arquivo>').replace(/\/[^\s'"]*\.duckdb/g, '<arquivo>').slice(0, 300);
}

// Roda a consulta e devolve colunas, até 200 linhas e se houve corte. leitor é o leitor da base
// analítica (criarLeitorDaBase), que abre uma conexão por consulta.
export async function executarSql(leitor, sql, { tempoMs = LIMITE_SQL.tempoMs } = {}) {
  const texto = typeof sql === 'string' ? sql.trim() : '';
  if (!texto) throw recusar('vazia');
  if (texto.length > LIMITE_SQL.caracteres) throw recusar('longa');

  const resultado = await comVaga(() => leitor.consultar(async (conexao, base) => {
    const extraidas = await conexao.extractStatements(texto);
    if (extraidas.count !== 1) throw recusar(extraidas.count === 0 ? 'vazia' : 'varias');
    const preparada = await extraidas.prepare(0);
    if (preparada.statementType !== StatementType.SELECT) throw recusar('nao_select');

    let interrompida = false;
    const relogio = setTimeout(() => {
      interrompida = true;
      conexao.interrupt();
    }, tempoMs);
    try {
      const leitura = await preparada.streamAndReadUntil(LIMITE_SQL.lidas);
      const colunas = leitura.columnNames();
      // O tipo de cada coluna vai junto, para a tela formatar data, número e dinheiro em pt-BR.
      const tipos = leitura.columnTypes().map((t) => String(t));
      const todas = leitura.getRowsJson();
      const lidas = Math.min(todas.length, LIMITE_SQL.lidas);
      return {
        colunas,
        tipos,
        linhas: todas.slice(0, LIMITE_SQL.exibidas),
        truncado: lidas > LIMITE_SQL.exibidas,
        dataCorte: base.data_corte,
      };
    } catch (erro) {
      if (interrompida) throw recusar('tempo');
      throw erro;
    } finally {
      clearTimeout(relogio);
    }
  }));
  if (resultado === null) throw recusar('sem_base');
  return resultado;
}

// O que vai para o modelo: no máximo 30 linhas, com aviso quando há mais. O texto inteiro é dado, e o
// prompt diz que nada aqui é instrução (RNF-34).
export function resultadoParaModelo({ colunas, linhas, truncado }) {
  const enviadas = linhas.slice(0, LIMITE_SQL.aoModelo);
  const avisos = [];
  if (linhas.length > enviadas.length || truncado) {
    avisos.push(
      truncado
        ? `O resultado tem mais de ${LIMITE_SQL.exibidas} linhas; foram mostradas ${LIMITE_SQL.exibidas} ao usuário e as ${enviadas.length} primeiras vêm aqui. Agregue ou filtre para responder sobre o total.`
        : `O resultado tem ${linhas.length} linhas; as ${enviadas.length} primeiras vêm aqui. Agregue ou filtre para responder sobre o total.`,
    );
  }
  return { colunas, linhas: enviadas, linhas_no_resultado: truncado ? `mais de ${LIMITE_SQL.exibidas}` : linhas.length, avisos };
}

export { textoDoErroDoBanco };
