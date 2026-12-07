// API dos painéis, um endpoint agregado por painel (RNF-17). Fica sob /api/paineis, que a matriz
// de acesso protege (servidor/acesso/rotas.js).
//
// GET /api/paineis/visao-geral           indicadores, evolução mensal, linha de produto, porte e região
// GET /api/paineis/vendedores-e-regioes  regiões com peso de mercado e ranking de vendedores
//
// Parâmetros, os mesmos da URL da página: periodo (todo, 3m, 6m, 12m, um ano, personalizado),
// de e ate (AAAA-MM, só com personalizado) e regiao.
import { Router } from 'express';
import { opcoesDaBase, vendedoresERegioes, visaoGeral } from '../paineis/consultas.js';
import { FiltroInvalido, interpretarFiltro } from '../paineis/filtro.js';

// As opções do filtro só mudam quando a base muda, então ficam guardadas pelo arquivo em uso.
function criarCacheDeOpcoes() {
  let guardado = null;
  return async (conexao, base) => {
    if (guardado?.arquivo !== base.arquivo) guardado = { arquivo: base.arquivo, opcoes: await opcoesDaBase(conexao) };
    return guardado.opcoes;
  };
}

export function rotaPaineis({ leitor, carga }) {
  const rota = Router();
  const opcoesDe = criarCacheDeOpcoes();

  function painel(consulta) {
    return async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const resposta = await leitor.consultar(async (conexao, base) => {
        const opcoes = await opcoesDe(conexao, base);
        let filtro;
        try {
          filtro = interpretarFiltro(req.query, opcoes);
        } catch (erro) {
          if (erro instanceof FiltroInvalido) return { status: 400, corpo: { erro: erro.message, campo: erro.campo } };
          throw erro;
        }
        const dados = await consulta(conexao, filtro);
        return {
          status: 200,
          corpo: {
            base: { dataCorte: base.data_corte, origem: base.origem },
            filtro: { periodo: filtro.periodo, de: filtro.de, ate: filtro.ate, regiao: filtro.regiao },
            opcoes,
            ...dados,
          },
        };
      });
      if (!resposta) {
        res.status(503).json({
          erro: 'A base ainda não foi carregada.',
          codigo: 'sem_base',
          cargaEmAndamento: carga.emAndamento(),
        });
        return;
      }
      res.status(resposta.status).json(resposta.corpo);
    };
  }

  rota.get('/paineis/visao-geral', painel(visaoGeral));
  rota.get('/paineis/vendedores-e-regioes', painel(vendedoresERegioes));
  return rota;
}
