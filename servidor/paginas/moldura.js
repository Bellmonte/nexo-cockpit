// Montagem das páginas: documento, moldura comum (cabeçalho, menu, conteúdo e rodapé), entrada,
// acesso negado e página não encontrada. Sem atributo style nem bloco <style>, por causa da
// política de segurança de conteúdo: todo estilo vem dos arquivos de publico/css.
import fs from 'node:fs';
import { AREAS, pode, rotuloDoPerfil } from '../acesso/matriz.js';
import { estatico, estaticos } from '../estaticos.js';
import { MENU, TELAS } from './catalogo.js';
import { escapar, icone, iniciais } from './html.js';

const AVISO_AUTENTICACAO = 'Autenticação simulada, não usar em produção';
const RODAPE = 'Dados fictícios, gerados para demonstração · Nexo, por B&amp;B Vector';

function lerTela(arquivo) {
  return fs.readFileSync(new URL(`./telas/${arquivo}`, import.meta.url), 'utf8');
}

// O conteúdo de cada tela é lido uma vez, quando o app é montado. A barra de filtros é a mesma nos
// dois painéis e entra no lugar da marca <!-- filtros -->.
export function carregarTelas() {
  const filtros = lerTela('_filtros.html');
  const conteudos = new Map();
  for (const tela of TELAS) {
    const html = lerTela(tela.arquivo).replace('<!-- filtros -->\n', filtros);
    // Todo caminho de estático escrito na tela sai com o nome com hash.
    conteudos.set(tela.rota, estaticos().reescreverHtml(html));
  }
  return conteudos;
}

function documento({ titulo, classeCorpo, perfil, estilos, scripts = [], classicos = [], preCarregarFonte = false, corpo }) {
  const preload = preCarregarFonte
    ? `\n  <link rel="preload" as="font" type="font/woff2" href="${estatico('/fontes/inter-var-latin.woff2')}" crossorigin>`
    : '';
  const folhas = ['/css/fontes.css', '/css/tokens.css', '/css/base.css', ...estilos]
    .map((href) => `\n  <link rel="stylesheet" href="${escapar(estatico(href))}">`)
    .join('');
  // Biblioteca de terceiro em script clássico com defer: roda antes dos módulos, na ordem do documento.
  const vendor = classicos.map((src) => `\n  <script defer src="${escapar(estatico(src))}"></script>`).join('');
  const js = vendor + scripts.map((src) => `\n  <script type="module" src="${escapar(estatico(src))}"></script>`).join('');
  const atributoPerfil = perfil ? ` data-perfil="${escapar(perfil)}"` : '';
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapar(titulo)} · Nexo</title>
  <link rel="icon" href="${estatico('/img/marca-nexo.svg')}" type="image/svg+xml">${preload}${folhas}${js}
</head>
<body class="${escapar(classeCorpo)}"${atributoPerfil}>
${corpo}
</body>
</html>
`;
}

// Nome acessível e contador do sino (docs/design.md, seção 3.1). O mesmo texto é refeito no
// navegador por publico/js/comum/notificacao-texto.js quando o número muda.
export function rotuloDoSino(naoLidas) {
  if (!naoLidas || naoLidas <= 0) return 'Notificações, nenhuma não lida';
  return `Notificações, ${naoLidas} ${naoLidas === 1 ? 'não lida' : 'não lidas'}`;
}

export function contadorDoSino(naoLidas) {
  return naoLidas > 99 ? '99+' : String(naoLidas);
}

// Sino com lista suspensa das notificações recentes. naoLidas null quer dizer que o servidor não
// contou (páginas de aviso), e o script do sino consulta assim que a página abre.
function sino(naoLidas, menuAtual) {
  const contou = Number.isInteger(naoLidas);
  const n = contou ? naoLidas : 0;
  const atual = menuAtual === 'notificacoes' ? ' data-atual="true"' : '';
  const dado = contou ? ` data-nao-lidas="${n}"` : '';
  const contador = `<span class="sino-contador" id="sino-contador" aria-hidden="true"${n > 0 ? '' : ' hidden'}>${n > 0 ? contadorDoSino(n) : ''}</span>`;
  return `<div class="sino" id="sino"${dado}>
      <button class="botao-icone" type="button" id="abrir-sino" aria-label="${rotuloDoSino(n)}" aria-expanded="false" aria-controls="sino-painel"${atual}>${icone('sino')}${contador}</button>
      <div class="sino-painel" id="sino-painel" hidden>
        <p class="sino-titulo">Notificações recentes</p>
        <div class="sino-conteudo" id="sino-conteudo"></div>
        <a class="sino-ver-todas" href="/notificacoes">Ver todas as notificações</a>
      </div>
    </div>`;
}

function cabecalho(usuario, menuAtual, naoLidas) {
  const nome = escapar(usuario.nome);
  const perfil = escapar(rotuloDoPerfil(usuario.perfil));
  const sigla = escapar(iniciais(usuario.nome));
  const botaoSair = `<button class="botao botao-secundario" type="submit">${icone('sair')}Sair</button>`;
  return `<a class="pular" href="#conteudo">Pular para o conteúdo</a>
<header class="cabecalho">
  <button class="botao-icone so-celular" type="button" id="abrir-menu" aria-label="Abrir menu" aria-expanded="false" aria-controls="menu-principal">${icone('menu')}</button>
  <a class="marca" href="/"><img src="${estatico('/img/marca-nexo.svg')}" width="28" height="28" alt=""><span>Nexo</span></a>
  <span class="etiqueta etiqueta-atencao aviso-auth">${icone('alerta', 'icone-pequeno')}${AVISO_AUTENTICACAO}</span>
  <div class="cabecalho-acoes">
    ${sino(naoLidas, menuAtual)}
    <div class="usuario-celular so-celular">
      <button class="botao-icone" type="button" id="abrir-usuario" aria-expanded="false" aria-controls="menu-usuario"><span class="iniciais" aria-hidden="true">${sigla}</span><span class="so-leitor">${nome}, ${perfil}. Abrir opções do usuário</span></button>
      <div class="menu-usuario" id="menu-usuario" hidden>
        <p class="menu-usuario-nome">${nome}</p>
        <p class="menu-usuario-perfil">${perfil}</p>
        <form method="post" action="/sair">${botaoSair}</form>
      </div>
    </div>
    <div class="usuario so-largo">
      <span class="iniciais" aria-hidden="true" title="${nome}">${sigla}</span>
      <span class="usuario-texto"><strong>${nome}</strong><span>${perfil}</span></span>
    </div>
    <form class="sair so-largo" method="post" action="/sair">${botaoSair}</form>
  </div>
</header>
<div class="faixa-aviso so-celular" role="region" aria-label="Aviso de autenticação">${icone('alerta', 'icone-pequeno')}${AVISO_AUTENTICACAO}</div>`;
}

function menu(usuario, menuAtual) {
  const secoes = MENU.map(({ secao, itens }) => {
    const visiveis = itens.filter((item) => pode(usuario.perfil, item.area));
    if (visiveis.length === 0) return '';
    const lis = visiveis
      .map((item) => {
        const atual = item.id === menuAtual ? ' aria-current="page"' : '';
        return `\n        <li><a class="menu-item" href="${escapar(item.rota)}"${atual}>${icone(item.icone)}${escapar(item.rotulo)}</a></li>`;
      })
      .join('');
    return `\n    <p class="menu-secao">${escapar(secao)}</p>\n    <ul>${lis}\n    </ul>`;
  }).join('');
  return `<div class="sobreposicao" id="sobreposicao-menu" hidden></div>
  <nav class="menu" id="menu-principal" aria-label="Menu principal">
    <div class="gaveta-topo so-celular">
      <span class="gaveta-titulo">Menu</span>
      <button class="botao-icone" type="button" id="fechar-menu" aria-label="Fechar menu">${icone('fechar')}</button>
    </div>${secoes}
  </nav>`;
}

// Página com a moldura comum, para quem tem sessão.
export function paginaComMoldura({
  usuario,
  titulo,
  menuAtual = null,
  conteudo,
  scripts = [],
  classicos = [],
  estilos = [],
  preCarregarFonte = false,
  naoLidas = null,
}) {
  const corpo = `${cabecalho(usuario, menuAtual, naoLidas)}
<div class="corpo">
  ${menu(usuario, menuAtual)}
  <main class="conteudo" id="conteudo" tabindex="-1">
${conteudo}
  </main>
</div>
<footer class="rodape">${RODAPE}</footer>
<div class="aviso-flutuante" id="aviso-flutuante" role="status" aria-live="polite"></div>`;
  return documento({
    titulo,
    classeCorpo: 'pagina-portal',
    perfil: usuario.perfil,
    estilos: ['/css/moldura.css', ...estilos],
    scripts: ['/js/comum/moldura.js', ...scripts],
    classicos,
    preCarregarFonte,
    corpo,
  });
}

// Página sem moldura, para quando não há usuário a mostrar (falha ao resolver o perfil, endereço
// inexistente sem sessão). Usa o mesmo cartão da entrada.
function paginaAvulsa({ titulo, conteudo }) {
  const corpo = `<main class="entrada" id="conteudo">
  <div class="entrada-cartao">
    <p class="entrada-marca"><img src="${estatico('/img/marca-nexo.svg')}" width="28" height="28" alt=""><span>Nexo</span></p>
${conteudo}
  </div>
</main>
<footer class="rodape">${RODAPE}</footer>`;
  return documento({ titulo, classeCorpo: 'pagina-entrada', estilos: ['/css/entrada.css'], corpo });
}

function botaoTrocarUsuario(classe = 'botao botao-secundario') {
  return `<form class="acao-form" method="post" action="/sair"><button class="${classe}" type="submit">Trocar de usuário</button></form>`;
}

export function paginaNegada({ usuario, area }) {
  const regra = AREAS[area]?.regra ?? 'Esta área não está aberta ao seu perfil.';
  const conteudo = `    <div class="pagina-aviso">
      <h1>Esta área não faz parte do seu perfil</h1>
      <p>Você entrou como ${escapar(usuario.nome)}, perfil ${escapar(rotuloDoPerfil(usuario.perfil))}. ${escapar(regra)} O acesso foi registrado.</p>
      <div class="acoes">
        <a class="botao botao-primario" href="/">Voltar para a Visão geral</a>
        ${botaoTrocarUsuario()}
      </div>
    </div>`;
  return paginaComMoldura({ usuario, titulo: 'Acesso negado', conteudo });
}

export function paginaPerfilIndefinido() {
  const conteudo = `    <h1>Não foi possível confirmar o seu perfil</h1>
    <p class="entrada-texto">Por segurança, o acesso foi negado. Entre de novo escolhendo um usuário de demonstração.</p>
    <div class="acoes">${botaoTrocarUsuario('botao botao-primario')}</div>`;
  return paginaAvulsa({ titulo: 'Acesso negado', conteudo });
}

export function paginaNaoEncontrada({ usuario }) {
  if (!usuario) {
    const conteudo = `    <h1>Página não encontrada</h1>
    <p class="entrada-texto">O endereço aberto não existe no portal.</p>
    <div class="acoes"><a class="botao botao-primario" href="/entrada">Ir para a entrada</a></div>`;
    return paginaAvulsa({ titulo: 'Página não encontrada', conteudo });
  }
  const conteudo = `    <div class="pagina-aviso">
      <h1>Página não encontrada</h1>
      <p>O endereço aberto não existe no portal. Confira o endereço ou volte pelo menu.</p>
      <div class="acoes"><a class="botao botao-primario" href="/">Voltar para a Visão geral</a></div>
    </div>`;
  return paginaComMoldura({ usuario, titulo: 'Página não encontrada', conteudo });
}

const MOTIVOS_ENTRADA = Object.freeze({
  saiu: 'Você saiu do portal.',
  sessao: 'Sua sessão terminou. Escolha um usuário para entrar de novo.',
});

const GRUPOS_ENTRADA = Object.freeze([
  { perfil: 'gestor', titulo: 'Gestor', linha: 'Painéis, agente e notificações.' },
  { perfil: 'analista', titulo: 'Analista', linha: 'Tudo do gestor, mais o monitoramento e a página de Power BI.' },
  { perfil: 'administrador', titulo: 'Administrador', linha: 'Tudo do analista, mais atualizar a base e administrar usuários.' },
]);

// Entrada: os grupos já chegam escritos, com dois botões de esqueleto em cada, e o script troca o
// esqueleto pelos usuários ativos.
export function paginaEntrada({ motivo } = {}) {
  const textoMotivo = Object.hasOwn(MOTIVOS_ENTRADA, motivo) ? MOTIVOS_ENTRADA[motivo] : null;
  const avisoMotivo = textoMotivo
    ? `\n    <p class="aviso aviso-info" role="status">${icone('informacao', 'icone-pequeno')}<span>${escapar(textoMotivo)}</span></p>`
    : '';
  const grupos = GRUPOS_ENTRADA.map(
    (g) => `      <section class="grupo-perfil" aria-labelledby="grupo-${g.perfil}" data-grupo="${g.perfil}">
        <h2 id="grupo-${g.perfil}">${g.titulo}</h2>
        <p class="grupo-linha">${g.linha}</p>
        <ul class="lista-usuarios">
          <li><span class="botao-usuario esqueleto" aria-hidden="true"></span></li>
          <li><span class="botao-usuario esqueleto" aria-hidden="true"></span></li>
        </ul>
      </section>`,
  ).join('\n');
  const corpo = `<main class="entrada" id="conteudo">
  <div class="entrada-cartao">
    <p class="entrada-marca"><img src="${estatico('/img/marca-nexo.svg')}" width="28" height="28" alt=""><span>Nexo</span></p>
    <div class="aviso aviso-atencao">${icone('alerta', 'icone-pequeno')}<p><strong>${AVISO_AUTENTICACAO}.</strong> Qualquer pessoa com acesso a este endereço entra como qualquer usuário.</p></div>${avisoMotivo}
    <h1>Escolha um usuário de demonstração</h1>
    <p class="aviso aviso-erro" id="entrada-alerta" role="alert" hidden></p>
    <div class="entrada-grupos" id="entrada-grupos" aria-busy="true">
      <p class="so-leitor" id="entrada-carregando">Carregando os usuários de demonstração</p>
${grupos}
    </div>
    <div class="entrada-estado" id="entrada-estado" hidden>
      <p id="entrada-estado-texto"></p>
      <button class="botao botao-secundario" type="button" id="entrada-estado-botao"></button>
    </div>
  </div>
</main>
<footer class="rodape">${RODAPE}</footer>`;
  return documento({
    titulo: 'Entrada',
    classeCorpo: 'pagina-entrada',
    estilos: ['/css/entrada.css'],
    scripts: ['/js/paginas/entrada.js'],
    preCarregarFonte: true,
    corpo,
  });
}
