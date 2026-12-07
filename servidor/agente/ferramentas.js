// As duas ferramentas do agente (RF-22): SQL somente leitura sobre a base analítica e status da
// atualização. Cada uma tem a definição que vai ao modelo, o rótulo da etapa mostrado ao usuário e a
// execução. O laço despacha pelo nome; nome desconhecido e argumento ilegível voltam ao modelo como
// resultado de erro.
import { resultadoDoRegistro } from '../base-analitica/classificacao.js';
import { estadoDaBase } from '../base-analitica/estado.js';
import { executarSql, RecusaDeSql, resultadoParaModelo, textoDoErroDoBanco } from './sql.js';

function definicao(name, description, properties = {}, required = []) {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } } };
}

export function criarFerramentas({ leitor, appDb, config, carga }) {
  const ferramentas = {
    consultar_base: {
      definicao: definicao(
        'consultar_base',
        'Roda uma consulta SQL de leitura (SELECT, dialeto DuckDB) sobre a base comercial e devolve colunas e linhas.',
        { sql: { type: 'string', description: 'Uma única instrução SELECT.' } },
        ['sql'],
      ),
      etapa: 'Consultando a base',
      async executar({ sql }) {
        try {
          const r = await executarSql(leitor, sql);
          return { ok: true, sql: sql.trim(), consulta: r, paraModelo: resultadoParaModelo(r) };
        } catch (erro) {
          const mensagem = erro instanceof RecusaDeSql ? erro.message : `O banco recusou a consulta: ${textoDoErroDoBanco(erro)}`;
          return { ok: false, sql: typeof sql === 'string' ? sql.trim() : null, paraModelo: { erro: mensagem } };
        }
      },
    },
    status_da_base: {
      definicao: definicao('status_da_base', 'Informa a situação da base: modo, data de corte, origem, se há carga em andamento e a última carga.'),
      etapa: 'Conferindo a atualização da base',
      async executar() {
        const e = estadoDaBase({ appDb, config, carga });
        return {
          ok: true,
          paraModelo: {
            modo: e.modo,
            situacao: e.situacao,
            data_corte: e.base?.dataCorte ?? null,
            origem: e.base?.origem ?? null,
            carga_em_andamento: e.emAndamento,
            ultima_carga: e.ultima
              ? { fim: e.ultima.fim, resultado: resultadoDoRegistro(e.ultima), data_corte: e.ultima.data_corte, motivo: e.ultima.motivo ?? null }
              : null,
          },
        };
      },
    },
  };
  return {
    definicoes: Object.values(ferramentas).map((f) => f.definicao),
    etapa: (nome) => (Object.hasOwn(ferramentas, nome) ? ferramentas[nome].etapa : 'Usando uma ferramenta'),
    // Despacho por nome. Nunca lança: o erro vira resultado para o modelo corrigir o rumo.
    async executar(nome, argumentosJson) {
      const ferramenta = Object.hasOwn(ferramentas, nome) ? ferramentas[nome] : null;
      if (!ferramenta) return { ok: false, paraModelo: { erro: `Ferramenta inexistente: ${String(nome).slice(0, 60)}.` } };
      let argumentos = {};
      if (argumentosJson && String(argumentosJson).trim()) {
        try {
          argumentos = JSON.parse(argumentosJson);
        } catch {
          return { ok: false, paraModelo: { erro: 'Os argumentos da ferramenta não são um JSON válido.' } };
        }
      }
      if (argumentos === null || typeof argumentos !== 'object' || Array.isArray(argumentos)) argumentos = {};
      try {
        return await ferramenta.executar(argumentos);
      } catch (erro) {
        console.error(`[agente] a ferramenta ${nome} falhou:`, erro?.message);
        return { ok: false, paraModelo: { erro: 'A ferramenta falhou. Tente outra abordagem ou diga que não sabe.' } };
      }
    },
  };
}
