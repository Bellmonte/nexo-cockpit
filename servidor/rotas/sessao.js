// Entrada simulada pela API: lista de usuários ativos, abrir, consultar e encerrar a sessão.
//
// GET    /api/entrada/usuarios  pública; só os ativos, com id, nome e perfil
// POST   /api/sessao            pública; corpo { "usuarioId": 3 }; abre a sessão e grava o cookie
// GET    /api/sessao            quem está na sessão e as áreas do perfil; 401 sem sessão
// DELETE /api/sessao            encerra a sessão; 204 mesmo sem sessão aberta
import express, { Router } from 'express';
import { registrarEvento } from '../app-db/log-acesso.js';
import { abrirSessao, buscarUsuario, encerrarSessao } from '../app-db/sessoes.js';
import { listarUsuariosAtivos } from '../app-db/usuarios.js';
import { areasDoPerfil, perfilConhecido, rotuloDoPerfil } from '../acesso/matriz.js';
import {
  COOKIE_SESSAO,
  MENSAGEM_PERFIL_INDEFINIDO,
  MENSAGEM_SESSAO_ENCERRADA,
  OPCOES_COOKIE,
  registrarNegacao,
} from '../middleware/acesso.js';

function usuarioPublico(u) {
  return { id: u.id, nome: u.nome, perfil: u.perfil, perfilRotulo: rotuloDoPerfil(u.perfil) };
}

// Encerra a sessão da requisição, grava a saída no log e apaga o cookie. Serve à API e ao
// formulário "Sair" das páginas.
// O cookie sai mesmo que a base falhe, para que sair sempre funcione do lado de quem clicou.
export function sair(appDb, req, res, rota) {
  const { identificador, usuario } = req.acesso ?? {};
  res.clearCookie(COOKIE_SESSAO, OPCOES_COOKIE);
  try {
    if (identificador) encerrarSessao(appDb, identificador);
    if (usuario) registrarEvento(appDb, { evento: 'saida', usuario, rota });
  } catch (erro) {
    console.error('[acesso] não foi possível encerrar a sessão na base:', erro.message);
  }
}

export function rotaSessao({ appDb }) {
  const rota = Router();

  rota.get('/entrada/usuarios', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ usuarios: listarUsuariosAtivos(appDb).map(usuarioPublico) });
  });

  rota.post('/sessao', express.json({ limit: '1kb' }), (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = req.body?.usuarioId;
    if (!Number.isSafeInteger(id) || id <= 0) {
      res.status(400).json({ erro: 'Escolha um usuário da lista para entrar.', codigo: 'pedido_invalido' });
      return;
    }
    const usuario = buscarUsuario(appDb, id);
    if (!usuario) {
      res.status(404).json({ erro: 'Este usuário não existe mais. Escolha outro.', codigo: 'usuario_inexistente' });
      return;
    }
    if (usuario.ativo !== 1) {
      res.status(409).json({ erro: 'Este usuário foi desativado. Escolha outro.', codigo: 'usuario_inativo' });
      return;
    }
    if (!perfilConhecido(usuario.perfil)) {
      req.acesso = { ...req.acesso, usuario };
      registrarNegacao(appDb, req, '/api/sessao');
      res.status(403).json({ erro: MENSAGEM_PERFIL_INDEFINIDO, codigo: 'perfil_indefinido' });
      return;
    }

    // Quem já estava numa sessão troca de usuário: a anterior é encerrada antes.
    if (req.acesso?.identificador) encerrarSessao(appDb, req.acesso.identificador);
    const identificador = abrirSessao(appDb, usuario.id);
    registrarEvento(appDb, { evento: 'entrada', usuario, rota: '/api/sessao' });
    res.cookie(COOKIE_SESSAO, identificador, OPCOES_COOKIE);
    res.status(201).json({ usuario: usuarioPublico(usuario) });
  });

  rota.get('/sessao', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (req.acesso?.falha) {
      registrarNegacao(appDb, req, '/api/sessao');
      res.status(403).json({ erro: MENSAGEM_PERFIL_INDEFINIDO });
      return;
    }
    const { usuario } = req.acesso ?? {};
    if (!usuario) {
      res.status(401).json({ erro: MENSAGEM_SESSAO_ENCERRADA });
      return;
    }
    res.json({ usuario: usuarioPublico(usuario), areas: areasDoPerfil(usuario.perfil) });
  });

  rota.delete('/sessao', (req, res) => {
    sair(appDb, req, res, '/api/sessao');
    res.set('Cache-Control', 'no-store');
    res.status(204).end();
  });

  return rota;
}
