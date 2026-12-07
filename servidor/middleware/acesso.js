// Sessão e autorização no servidor. A sessão é resolvida uma vez por requisição e fica em
// req.acesso; a autorização da API acontece aqui, e a das páginas na rota de páginas, as duas pela
// mesma matriz. Em qualquer falha ao descobrir o perfil, a resposta é negar.
import { registrarEvento } from '../app-db/log-acesso.js';
import { resolverSessao } from '../app-db/sessoes.js';
import { pode } from '../acesso/matriz.js';
import { areaDaApi, normalizarCaminho } from '../acesso/rotas.js';

export const COOKIE_SESSAO = 'nexo_sessao';

// O portal roda em http://localhost, então o cookie não leva Secure. HttpOnly tira o
// identificador do alcance do JavaScript e SameSite=Lax impede outro site de usá-lo num POST.
export const OPCOES_COOKIE = Object.freeze({ httpOnly: true, sameSite: 'lax', path: '/' });

export const MENSAGEM_NEGADO = 'Esta área não faz parte do seu perfil.';
export const MENSAGEM_PERFIL_INDEFINIDO = 'Não foi possível confirmar o seu perfil, e por isso o acesso foi negado.';
export const MENSAGEM_SESSAO_ENCERRADA = 'Sua sessão terminou. Escolha um usuário para entrar de novo.';

export function lerCookie(req, nome) {
  const cabecalho = req.headers.cookie;
  if (typeof cabecalho !== 'string') return null;
  for (const parte of cabecalho.split(';')) {
    const igual = parte.indexOf('=');
    if (igual < 0) continue;
    if (parte.slice(0, igual).trim() !== nome) continue;
    const valor = parte.slice(igual + 1).trim();
    try {
      return decodeURIComponent(valor) || null;
    } catch {
      return null;
    }
  }
  return null;
}

export function carregarSessao({ appDb }) {
  return (req, res, next) => {
    req.acesso = { usuario: null, identificador: null, tinhaCookie: false, falha: null };
    const identificador = lerCookie(req, COOKIE_SESSAO);
    if (!identificador) return next();
    req.acesso.tinhaCookie = true;
    req.acesso.identificador = identificador;
    try {
      req.acesso.usuario = resolverSessao(appDb, identificador);
      if (!req.acesso.usuario) res.clearCookie(COOKIE_SESSAO, OPCOES_COOKIE);
    } catch (erro) {
      req.acesso.falha = erro;
      console.error('[acesso] não foi possível resolver a sessão:', erro.message);
    }
    next();
  };
}

// Grava o acesso negado. Se nem o log puder ser gravado, a negação continua valendo.
export function registrarNegacao(appDb, req, rota) {
  try {
    registrarEvento(appDb, { evento: 'acesso_negado', usuario: req.acesso?.usuario ?? null, rota });
  } catch (erro) {
    console.error('[acesso] não foi possível gravar o acesso negado no log:', erro.message);
  }
}

function negarApi(appDb, req, res, rota, mensagem = MENSAGEM_NEGADO) {
  registrarNegacao(appDb, req, rota);
  res.set('Cache-Control', 'no-store');
  res.status(403).json({ erro: mensagem });
}

// Aplica a matriz às rotas de API protegidas, existam elas ou não ainda. Montado em /api, então o
// caminho completo é a base da montagem mais o resto.
export function protegerApi({ appDb }) {
  return (req, res, next) => {
    let caminho;
    try {
      caminho = normalizarCaminho(`${req.baseUrl}${req.path}`);
      if (caminho === null) {
        res.status(400).json({ erro: 'Endereço inválido.' });
        return;
      }
      const area = areaDaApi(caminho, req.method);
      if (!area) {
        next();
        return;
      }
      if (req.acesso?.falha) {
        negarApi(appDb, req, res, caminho, MENSAGEM_PERFIL_INDEFINIDO);
        return;
      }
      if (!req.acesso?.usuario) {
        res.set('Cache-Control', 'no-store');
        res.status(401).json({ erro: MENSAGEM_SESSAO_ENCERRADA });
        return;
      }
      if (!pode(req.acesso.usuario.perfil, area)) {
        negarApi(appDb, req, res, caminho);
        return;
      }
    } catch (erro) {
      console.error('[acesso] falha ao autorizar, acesso negado:', erro.message);
      negarApi(appDb, req, res, caminho ?? req.path, MENSAGEM_PERFIL_INDEFINIDO);
      return;
    }
    next();
  };
}
