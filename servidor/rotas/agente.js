// Rota do agente sob /api/agente (RF-22 a RF-30). A matriz de acesso libera os três perfis, e o
// app monta esta rota antes da compressão, para cada evento do SSE sair na hora.
//
//   GET  /agente/estado     se o agente está configurado e com qual modelo, sem valor de variável
//   POST /agente/perguntar  { pergunta } e a resposta em SSE:
//     token       { texto }                         pedaço da resposta
//     ferramenta  { nome, etapa }                   etapa em curso, antes de cada ferramenta
//     sql         { sql }                           consulta que vai rodar
//     resultado   { colunas, linhas, truncado } ou { erro }
//     fim         { respostaId, modelo, resposta, consultas, dataCorte, uso }
//     erro        { classe, mensagem, podeReenviar }
//   e um comentário de keepalive enquanto nada acontece. Todo fluxo termina em fim ou em erro.
//
//   GET    /agente/conversa                as respostas guardadas na sessão, com o voto de quem pede
//   DELETE /agente/conversa                nova conversa: apaga histórico e respostas da sessão
//   PUT    /agente/respostas/:id/voto      { voto } grava ou troca o voto (RF-31)
//   DELETE /agente/respostas/:id/voto      desfaz o voto
//
// O voto busca pergunta, resposta, SQL e modelo no registro da sessão, pelo identificador da
// resposta. Do corpo do pedido sai só o voto.
import express, { Router } from 'express';
import { apagarVoto, registrarVoto, VOTOS, votosDe } from '../app-db/feedbacks.js';
import { estadoDaBase } from '../base-analitica/estado.js';
import { criarFerramentas } from '../agente/ferramentas.js';
import { ErroDoAgente, executarAgente } from '../agente/laco.js';
import { criarMemoriaDoAgente } from '../agente/memoria.js';
import { mensagemDeSistema } from '../agente/prompt.js';
import { criarProvedor, ErroDoProvedor } from '../agente/provedor.js';

export const MAX_CARACTERES_PERGUNTA = 2000;
export const KEEPALIVE_MS = 15_000;

export const MENSAGEM_NAO_CONFIGURADO =
  'O agente não está configurado neste portal. Quem administra precisa preencher as variáveis do provedor no arquivo .env do servidor. O resto do portal funciona normalmente.';
const MENSAGEM_INTERNA = 'Não foi possível responder agora. Envie a pergunta de novo.';

function estadoDeConfiguracao(llm) {
  return {
    configurado: llm.configurado,
    modelo: llm.configurado ? llm.modelo : null,
    faltando: [...llm.faltando],
    invalidas: [...llm.invalidas],
  };
}

function abrirSse(res) {
  res.status(200);
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  return (evento, dados) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`);
  };
}

export function rotaAgente({ appDb, config, carga, leitor, opcoes = {} }) {
  const rota = Router();
  const memoria = opcoes.memoria ?? criarMemoriaDoAgente();
  const keepaliveMs = opcoes.keepaliveMs ?? KEEPALIVE_MS;
  const provedor = config.llm.configurado ? criarProvedor(config.llm, { fetch: opcoes.fetch, tempos: opcoes.tempos }) : null;
  const ferramentas = criarFerramentas({ leitor, appDb, config, carga });

  rota.get('/estado', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(estadoDeConfiguracao(config.llm));
  });

  rota.post('/perguntar', express.json({ limit: '8kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!provedor) {
      res.status(503).json({ erro: MENSAGEM_NAO_CONFIGURADO, codigo: 'nao_configurado', ...estadoDeConfiguracao(config.llm) });
      return;
    }
    const pergunta = typeof req.body?.pergunta === 'string' ? req.body.pergunta.trim() : '';
    if (!pergunta || pergunta.length > MAX_CARACTERES_PERGUNTA) {
      res.status(400).json({ erro: `Escreva uma pergunta de até ${MAX_CARACTERES_PERGUNTA} caracteres.`, codigo: 'pergunta_invalida' });
      return;
    }
    const sessao = req.acesso.identificador;
    if (!memoria.comecar(sessao)) {
      res.status(409).json({ erro: 'Ainda há uma pergunta em andamento. Espere a resposta terminar.', codigo: 'em_andamento' });
      return;
    }

    const enviar = abrirSse(res);
    const cancelamento = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) cancelamento.abort();
    });
    const keepalive = setInterval(() => {
      if (!res.writableEnded) res.write(': keepalive\n\n');
    }, keepaliveMs);

    try {
      const estado = estadoDaBase({ appDb, config, carga });
      const situacao = { dataCorte: estado.base?.dataCorte ?? null, origem: estado.base?.origem ?? null, modo: estado.modo };
      const r = await executarAgente({
        provedor,
        ferramentas,
        sistema: mensagemDeSistema(situacao),
        historico: memoria.historico(sessao),
        pergunta,
        aoEvento: enviar,
        sinal: cancelamento.signal,
      });
      const ultima = r.consultas.at(-1);
      const registro = memoria.guardar(sessao, {
        pergunta,
        resposta: r.resposta,
        sql: ultima?.sql ?? null,
        modelo: provedor.modelo,
        consultas: r.consultas,
        dataCorte: situacao.dataCorte,
      });
      enviar('fim', {
        respostaId: registro.id,
        modelo: provedor.modelo,
        resposta: r.resposta,
        consultas: r.consultas,
        dataCorte: situacao.dataCorte,
        uso: r.uso,
      });
    } catch (erro) {
      if (erro instanceof ErroDoProvedor) {
        console.error(`[agente] o provedor recusou: classe=${erro.classe}${erro.status ? ` status=${erro.status}` : ''}`);
        enviar('erro', { classe: erro.classe, mensagem: erro.message, podeReenviar: true });
      } else if (erro instanceof ErroDoAgente) {
        if (erro.classe !== 'cancelado') enviar('erro', { classe: erro.classe, mensagem: erro.message, podeReenviar: true });
      } else {
        console.error('[agente] a pergunta não terminou:', erro?.name ?? 'erro');
        enviar('erro', { classe: 'interno', mensagem: MENSAGEM_INTERNA, podeReenviar: true });
      }
    } finally {
      clearInterval(keepalive);
      memoria.terminar(sessao);
      if (!res.writableEnded) res.end();
    }
  });

  rota.get('/conversa', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const registros = memoria.listar(req.acesso.identificador);
    const votos = votosDe(appDb, req.acesso.usuario.id, registros.map((r) => r.id));
    res.json({
      mensagens: registros.map((r) => ({
        respostaId: r.id,
        pergunta: r.pergunta,
        resposta: r.resposta,
        modelo: r.modelo,
        dataCorte: r.dataCorte,
        consultas: r.consultas,
        momento: r.momento,
        voto: votos.get(r.id) ?? null,
      })),
    });
  });

  rota.delete('/conversa', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!memoria.limpar(req.acesso.identificador)) {
      res.status(409).json({ erro: 'Ainda há uma pergunta em andamento. Espere a resposta terminar.', codigo: 'em_andamento' });
      return;
    }
    res.status(204).end();
  });

  function registroDoPedido(req, res) {
    const registro = memoria.buscar(req.acesso.identificador, req.params.id);
    if (!registro) {
      res.status(404).json({ erro: 'Esta resposta não está mais na conversa e não pode ser avaliada.', codigo: 'resposta_inexistente' });
      return null;
    }
    return registro;
  }

  rota.put('/respostas/:id/voto', express.json({ limit: '1kb' }), (req, res) => {
    res.set('Cache-Control', 'no-store');
    const voto = req.body?.voto;
    if (!VOTOS.includes(voto)) {
      res.status(400).json({ erro: 'Escolha útil ou não útil.', codigo: 'voto_invalido' });
      return;
    }
    const registro = registroDoPedido(req, res);
    if (!registro) return;
    const gravado = registrarVoto(appDb, { respostaId: registro.id, usuario: req.acesso.usuario, voto, registro });
    res.json({ respostaId: registro.id, voto: gravado });
  });

  rota.delete('/respostas/:id/voto', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const registro = registroDoPedido(req, res);
    if (!registro) return;
    apagarVoto(appDb, req.acesso.usuario.id, registro.id);
    res.json({ respostaId: registro.id, voto: null });
  });

  return rota;
}
