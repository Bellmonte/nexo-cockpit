// Páginas do portal. A autorização acontece aqui, antes de qualquer conteúdo, pela mesma matriz
// da API: sem sessão vai para a entrada, fora do perfil recebe 403 com a página de acesso negado e
// o evento no log, e falha ao descobrir o perfil também nega.
import { Router } from 'express';
import { registrarEvento } from '../app-db/log-acesso.js';
import { contarNaoLidas } from '../app-db/notificacoes.js';
import { pode } from '../acesso/matriz.js';
import { areaDaPagina, normalizarCaminho } from '../acesso/rotas.js';
import { registrarNegacao } from '../middleware/acesso.js';
import { arquivoNaoEncontrado, estaticos } from '../estaticos.js';
import { ARQUIVOS_RESTRITOS, TELAS } from '../paginas/catalogo.js';
import {
  carregarTelas,
  paginaComMoldura,
  paginaEntrada,
  paginaNaoEncontrada,
  paginaNegada,
  paginaPerfilIndefinido,
} from '../paginas/moldura.js';
import { sair } from './sessao.js';

const TELA_POR_ROTA = new Map(TELAS.map((t) => [t.rota, t]));
const COM_EXTENSAO = /\.[a-z0-9]{1,8}$/;

function enviarHtml(res, status, html) {
  // A página leva o nome de quem está na sessão, então não fica em cache.
  res.set('Cache-Control', 'no-store');
  res.status(status).type('html').send(html);
}

// O contador do sino chega escrito na página. Se a contagem falhar, a página abre do mesmo jeito e
// o script do sino consulta a API.
function contarNaoLidasSemQuebrar(appDb, usuarioId) {
  try {
    return contarNaoLidas(appDb, usuarioId);
  } catch (erro) {
    console.error('[notificacoes] não foi possível contar as não lidas:', erro.message);
    return null;
  }
}

function irParaEntrada(req, res) {
  res.set('Cache-Control', 'no-store');
  res.redirect(302, req.acesso?.tinhaCookie ? '/entrada?motivo=sessao' : '/entrada');
}

export function rotaPaginas({ appDb }) {
  const conteudos = carregarTelas();
  const rota = Router();

  rota.post('/sair', (req, res) => {
    sair(appDb, req, res, '/sair');
    res.set('Cache-Control', 'no-store');
    res.redirect(303, '/entrada?motivo=saiu');
  });

  // Script de área restrita: mesma regra da página da área. O gestor não baixa o código do
  // monitoramento, por exemplo.
  // O endereço pode vir com o hash no nome: a regra é a do arquivo sem hash, e o conteúdo sai da
  // memória, já com os imports apontando para os nomes com hash.
  rota.get('/restrito/*caminho', (req, res, next) => {
    const normalizado = normalizarCaminho(req.path);
    const caminho = normalizado === null ? null : estaticos().semHash(normalizado);
    const restrito = caminho === null ? undefined : ARQUIVOS_RESTRITOS.get(caminho);
    if (!restrito) {
      next();
      return;
    }
    res.set('Cache-Control', 'no-store');
    if (req.acesso?.falha || (req.acesso?.usuario && !pode(req.acesso.usuario.perfil, restrito.area))) {
      registrarNegacao(appDb, req, caminho);
      res.status(403).type('text').send('Acesso negado.');
      return;
    }
    if (!req.acesso?.usuario) {
      res.status(401).type('text').send('Sessão encerrada.');
      return;
    }
    res.type('text/javascript').send(estaticos().achar(caminho).conteudo);
  });

  rota.get('/{*caminho}', (req, res, next) => {
    const caminho = normalizarCaminho(req.path);
    if (caminho === null) {
      res.status(400).type('text').send('Endereço inválido.');
      return;
    }
    // Endereço com extensão que não é estático conhecido nem página (RNF-26): 404 curto, sem montar a
    // página de não encontrado e sem cache.
    if (COM_EXTENSAO.test(caminho)) {
      arquivoNaoEncontrado(res);
      return;
    }
    const { usuario, falha } = req.acesso ?? {};

    if (caminho === '/entrada') {
      if (usuario) {
        res.set('Cache-Control', 'no-store');
        res.redirect(302, '/');
        return;
      }
      const motivo = typeof req.query.motivo === 'string' ? req.query.motivo : undefined;
      enviarHtml(res, 200, paginaEntrada({ motivo }));
      return;
    }

    const tela = TELA_POR_ROTA.get(caminho);
    const area = tela?.area ?? areaDaPagina(caminho);

    if (falha) {
      if (tela || area) {
        registrarNegacao(appDb, req, caminho);
        enviarHtml(res, 403, paginaPerfilIndefinido());
        return;
      }
      next();
      return;
    }
    if (!usuario) {
      if (tela || area) {
        irParaEntrada(req, res);
        return;
      }
      next();
      return;
    }
    if (area && !pode(usuario.perfil, area)) {
      registrarNegacao(appDb, req, caminho);
      enviarHtml(res, 403, paginaNegada({ usuario, area }));
      return;
    }
    if (!tela) {
      next();
      return;
    }

    try {
      registrarEvento(appDb, { evento: 'pagina', usuario, rota: caminho });
    } catch (erro) {
      console.error('[acesso] não foi possível gravar a página aberta no log:', erro.message);
    }
    enviarHtml(
      res,
      200,
      paginaComMoldura({
        usuario,
        titulo: tela.titulo,
        menuAtual: tela.menu,
        conteudo: conteudos.get(tela.rota),
        scripts: tela.scripts,
        classicos: tela.classicos ?? [],
        estilos: tela.estilos ?? [],
        preCarregarFonte: tela.preCarregarFonte === true,
        naoLidas: contarNaoLidasSemQuebrar(appDb, usuario.id),
      }),
    );
  });

  return rota;
}

// Fim da cadeia para o navegador: endereço que não é API, arquivo nem página.
export function paginaInexistente(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(404).json({ erro: 'Recurso não encontrado.' });
    return;
  }
  enviarHtml(res, 404, paginaNaoEncontrada({ usuario: req.acesso?.usuario ?? null }));
}
