// Administração (RF-35, RF-36 e RF-37), sob /api/administracao. A matriz em servidor/acesso/ já
// barrou quem não é administrador, com 403 e evento no log; as regras de usuário (último
// administrador, o próprio usuário) são conferidas de novo dentro da transação, em app-db/usuarios.js.
import express, { Router } from 'express';
import { VOTOS, consultarFeedbacks } from '../app-db/feedbacks.js';
import { EVENTOS, consultarLog } from '../app-db/log-acesso.js';
import { lerPaginacao } from '../app-db/paginacao.js';
import {
  RegraDeUsuario,
  contarAdministradoresAtivos,
  criarUsuario,
  definirAtivo,
  listarParaAdministracao,
  mudarPerfil,
  opcoesDeUsuario,
} from '../app-db/usuarios.js';

const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const STATUS_DA_REGRA = Object.freeze({
  nome_curto: 400,
  nome_longo: 400,
  perfil_invalido: 400,
  nao_encontrado: 404,
  ultimo_administrador: 409,
  proprio_usuario: 409,
});
const CAMPO_DA_REGRA = Object.freeze({ nome_curto: 'nome', nome_longo: 'nome', perfil_invalido: 'perfil' });

// Criar usuário aceita a chave de idempotência do diálogo: o mesmo pedido repetido (toque duplo,
// reenvio depois de a rede cair) devolve o usuário já criado, em vez de criar outro.
const VALIDADE_CHAVE_MS = 10 * 60 * 1000;
const MAXIMO_CHAVES = 500;

class FiltroInvalido extends Error {}

function idValido(texto) {
  return /^[1-9]\d{0,15}$/.test(String(texto)) ? Number(texto) : null;
}

// Período em instantes ISO: de inclusivo, ate exclusivo. A tela converte as datas do dia local.
function lerPeriodo(query) {
  const periodo = {};
  for (const nome of ['de', 'ate']) {
    const valor = query[nome];
    if (valor === undefined || valor === '') continue;
    if (typeof valor !== 'string' || !INSTANTE.test(valor) || Number.isNaN(Date.parse(valor))) {
      throw new FiltroInvalido('Data inválida no filtro.');
    }
    periodo[nome] = new Date(valor).toISOString();
  }
  if (periodo.de && periodo.ate && periodo.de >= periodo.ate) {
    throw new FiltroInvalido('A data final precisa ser igual ou posterior à inicial.');
  }
  return periodo;
}

function lerOpcao(query, nome, permitidos) {
  const valor = query[nome];
  if (valor === undefined || valor === '') return null;
  if (typeof valor !== 'string' || !permitidos.includes(valor)) throw new FiltroInvalido('Filtro inválido.');
  return valor;
}

function usuarioPublico(linha, { administradoresAtivos, euId }) {
  const ativo = linha.ativo === 1;
  return {
    id: linha.id,
    nome: linha.nome,
    perfil: linha.perfil,
    ativo,
    criadoEm: linha.criado_em,
    ultimoAdministrador: ativo && linha.perfil === 'administrador' && administradoresAtivos <= 1,
    voce: linha.id === euId,
  };
}

function responderRegra(res, erro) {
  const status = STATUS_DA_REGRA[erro.codigo] ?? 400;
  res.status(status).json({ erro: erro.message, codigo: erro.codigo, campo: CAMPO_DA_REGRA[erro.codigo] ?? null });
}

export function rotaAdministracao({ appDb }) {
  const rota = Router();
  const chaves = new Map();

  rota.use('/administracao', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Erro de filtro vira 400 com a mensagem; o resto segue para o tratador geral.
  function comFiltro(manipulador) {
    return (req, res, next) => {
      try {
        manipulador(req, res);
      } catch (erro) {
        if (erro instanceof FiltroInvalido) {
          res.status(400).json({ erro: erro.message });
          return;
        }
        next(erro);
      }
    };
  }

  function comRegra(manipulador) {
    return (req, res, next) => {
      try {
        manipulador(req, res);
      } catch (erro) {
        if (erro instanceof RegraDeUsuario) {
          responderRegra(res, erro);
          return;
        }
        next(erro);
      }
    };
  }

  // Usuário como a tela precisa dele, com as duas marcas que decidem o que a linha deixa fazer.
  function paraTela(linha, euId) {
    return usuarioPublico(linha, { administradoresAtivos: contarAdministradoresAtivos(appDb), euId });
  }

  rota.get('/administracao/usuarios', (req, res) => {
    const euId = req.acesso.usuario.id;
    const r = listarParaAdministracao(appDb, lerPaginacao(req.query));
    res.json({
      total: r.total,
      limite: r.limite,
      deslocamento: r.deslocamento,
      administradoresAtivos: r.administradoresAtivos,
      itens: r.itens.map((l) => usuarioPublico(l, { administradoresAtivos: r.administradoresAtivos, euId })),
    });
  });

  rota.get('/administracao/usuarios/opcoes', (req, res) => {
    res.json({ usuarios: opcoesDeUsuario(appDb).map((u) => ({ id: u.id, nome: u.nome, ativo: u.ativo === 1 })) });
  });

  rota.post(
    '/administracao/usuarios',
    express.json({ limit: '2kb' }),
    comRegra((req, res) => {
      const euId = req.acesso.usuario.id;
      const chave = req.get('Idempotency-Key');
      const chaveValida = typeof chave === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(chave) ? `${euId}:${chave}` : null;
      const agora = Date.now();
      for (const [k, v] of chaves) if (v.expira <= agora) chaves.delete(k);
      if (chaveValida && chaves.has(chaveValida)) {
        res.status(201).json(chaves.get(chaveValida).corpo);
        return;
      }
      const criado = criarUsuario(appDb, { nome: req.body?.nome, perfil: req.body?.perfil });
      const corpo = { usuario: paraTela(criado, euId) };
      if (chaveValida) {
        if (chaves.size >= MAXIMO_CHAVES) chaves.delete(chaves.keys().next().value);
        chaves.set(chaveValida, { corpo, expira: agora + VALIDADE_CHAVE_MS });
      }
      res.status(201).json(corpo);
    }),
  );

  rota.patch(
    '/administracao/usuarios/:id',
    express.json({ limit: '1kb' }),
    comRegra((req, res) => {
      const id = idValido(req.params.id);
      if (id === null) throw new RegraDeUsuario('nao_encontrado');
      const eu = req.acesso.usuario;
      const usuario = mudarPerfil(appDb, id, req.body?.perfil);
      // Quem se rebaixa perde a administração no próximo pedido; a tela leva a pessoa para fora.
      res.json({
        usuario: paraTela(usuario, eu.id),
        perdeuAcesso: id === eu.id && usuario.perfil !== 'administrador',
      });
    }),
  );

  function ativar(ativo) {
    return comRegra((req, res) => {
      const id = idValido(req.params.id);
      if (id === null) throw new RegraDeUsuario('nao_encontrado');
      const usuario = definirAtivo(appDb, id, ativo, { porUsuarioId: req.acesso.usuario.id });
      res.json({ usuario: paraTela(usuario, req.acesso.usuario.id) });
    });
  }
  rota.post('/administracao/usuarios/:id/desativar', ativar(false));
  rota.post('/administracao/usuarios/:id/reativar', ativar(true));

  rota.get(
    '/administracao/log',
    comFiltro((req, res) => {
      const evento = lerOpcao(req.query, 'evento', EVENTOS);
      const usuarioTexto = req.query.usuario;
      let usuarioId = null;
      if (usuarioTexto !== undefined && usuarioTexto !== '') {
        usuarioId = idValido(usuarioTexto);
        if (usuarioId === null) throw new FiltroInvalido('Filtro inválido.');
      }
      const periodo = lerPeriodo(req.query);
      res.json(consultarLog(appDb, { evento, usuarioId, ...periodo }, lerPaginacao(req.query)));
    }),
  );

  rota.get(
    '/administracao/feedbacks',
    comFiltro((req, res) => {
      const voto = lerOpcao(req.query, 'voto', VOTOS);
      const periodo = lerPeriodo(req.query);
      res.json(consultarFeedbacks(appDb, { voto, ...periodo }, lerPaginacao(req.query)));
    }),
  );

  return rota;
}
