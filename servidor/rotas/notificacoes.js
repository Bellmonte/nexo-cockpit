// Notificações (RF-21), sob /api/notificacoes. A matriz em servidor/acesso/ já conferiu a área; aqui
// toda consulta e toda marcação filtram pelo usuário da sessão, e a notificação de outra pessoa
// responde 404, como se não existisse.
//
// As duas leituras levam ETag forte calculada sobre o corpo e o usuário. O sino e a página consultam
// a cada 60 segundos com If-None-Match, e quando nada mudou a resposta é 304, sem corpo.
import crypto from 'node:crypto';
import express, { Router } from 'express';
import { pode } from '../acesso/matriz.js';
import {
  contarNaoLidas,
  desmarcarVarias,
  listarNotificacoes,
  marcarLida,
  marcarTodasLidas,
  recentes,
} from '../app-db/notificacoes.js';

export const FILTROS = Object.freeze(['nao_lidas', 'todas']);
export const MAX_IDS_DESFAZER = 500;

const NAO_ENCONTRADA = 'Esta notificação não existe ou não é sua.';

function etiquetaDe(usuarioId, corpo) {
  return `"${crypto.createHash('sha1').update(`${usuarioId}\n${corpo}`).digest('base64url')}"`;
}

// If-None-Match pode trazer várias etiquetas, fraca ou forte; qualquer uma igual basta.
function naoMudou(req, etag) {
  const cabecalho = req.get('If-None-Match');
  if (!cabecalho) return false;
  if (cabecalho.trim() === '*') return true;
  return cabecalho.split(',').some((parte) => parte.trim().replace(/^W\//, '') === etag);
}

function responderComEtag(req, res, dados) {
  const corpo = JSON.stringify(dados);
  const etag = etiquetaDe(req.acesso.usuario.id, corpo);
  // private: nenhum cache compartilhado guarda; no-cache: o navegador sempre confere antes de usar.
  res.set({ ETag: etag, 'Cache-Control': 'private, no-cache', Vary: 'Cookie' });
  if (naoMudou(req, etag)) {
    res.status(304).end();
    return;
  }
  res.type('application/json').send(corpo);
}

function idValido(texto) {
  return /^[1-9]\d{0,15}$/.test(String(texto)) ? Number(texto) : null;
}

export function rotaNotificacoes({ appDb }) {
  const rota = Router();

  // Resumo do sino: contador e as mais recentes.
  rota.get('/notificacoes/resumo', (req, res) => {
    const { usuario } = req.acesso;
    responderComEtag(req, res, {
      naoLidas: contarNaoLidas(appDb, usuario.id),
      recentes: recentes(appDb, usuario.id),
      verMonitoramento: pode(usuario.perfil, 'monitoramento'),
    });
  });

  rota.get('/notificacoes', (req, res) => {
    const { usuario } = req.acesso;
    const filtro = req.query.filtro ?? 'nao_lidas';
    const pagina = req.query.pagina === undefined ? 1 : idValido(req.query.pagina);
    if (!FILTROS.includes(filtro) || pagina === null) {
      res.status(400).json({ erro: 'Filtro ou página inválidos.' });
      return;
    }
    const lista = listarNotificacoes(appDb, usuario.id, { filtro, pagina });
    responderComEtag(req, res, {
      filtro,
      ...lista,
      naoLidas: contarNaoLidas(appDb, usuario.id),
      verMonitoramento: pode(usuario.perfil, 'monitoramento'),
    });
  });

  // Marcar e desfazer uma. Repetir o pedido não muda nada além da primeira vez.
  function marcar(lida) {
    return (req, res) => {
      const { usuario } = req.acesso;
      const id = idValido(req.params.id);
      if (id === null || !marcarLida(appDb, usuario.id, id, lida)) {
        res.status(404).json({ erro: NAO_ENCONTRADA });
        return;
      }
      res.set('Cache-Control', 'no-store');
      res.json({ id, lida, naoLidas: contarNaoLidas(appDb, usuario.id) });
    };
  }
  rota.post('/notificacoes/:id/lida', marcar(true));
  rota.delete('/notificacoes/:id/lida', marcar(false));

  // Marcar todas devolve quais foram marcadas, e o desfazer manda exatamente essas de volta.
  rota.post('/notificacoes/lidas', (req, res) => {
    const { usuario } = req.acesso;
    const ids = marcarTodasLidas(appDb, usuario.id);
    res.set('Cache-Control', 'no-store');
    res.json({ ids, naoLidas: 0 });
  });

  rota.post('/notificacoes/nao-lidas', express.json({ limit: '8kb' }), (req, res) => {
    const { usuario } = req.acesso;
    const ids = req.body?.ids;
    const validos =
      Array.isArray(ids) && ids.length > 0 && ids.length <= MAX_IDS_DESFAZER && ids.every((id) => Number.isSafeInteger(id) && id > 0);
    if (!validos) {
      res.status(400).json({ erro: 'Lista de notificações inválida.' });
      return;
    }
    desmarcarVarias(appDb, usuario.id, ids);
    res.set('Cache-Control', 'no-store');
    res.json({ naoLidas: contarNaoLidas(appDb, usuario.id) });
  });

  return rota;
}
