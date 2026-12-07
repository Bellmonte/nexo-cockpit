// Usuários (docs/design.md, seção 5.8; PRD, RF-35), área do administrador. Lista paginada com
// criar, mudar perfil, desativar e reativar. Criar e mudar perfil passam por um diálogo nativo;
// desativar e reativar agem na hora, com "Desfazer" no aviso flutuante. O servidor confere de novo
// as duas travas: o último administrador ativo não é desativado nem rebaixado, e ninguém desativa
// o próprio usuário.
import { criarPaginacao, paginaDaUrl, partesDaLista, pedirJson, POR_PAGINA, SessaoEncerrada } from '/restrito/js/comum/administracao.js';
import { avisar } from '/js/comum/aviso.js';
import { el, icone } from '/js/comum/dom.js';
import { formatarData } from '/js/comum/formato.js';

const ROTULOS_PERFIL = { gestor: 'Gestor', analista: 'Analista', administrador: 'Administrador' };
const NOTA_ULTIMO = 'Último administrador ativo: não pode ser desativado nem deixar de ser administrador.';
const NOTA_PROPRIO = 'Este é o seu usuário: ele não pode ser desativado por você.';

const corpo = document.querySelector('#tabela-usuarios tbody');
const { bloco, titulo, carregando, faixaErro, tentar } = partesDaLista();
const botaoNovo = document.getElementById('novo-usuario');

const dialogo = document.getElementById('dialogo-usuario');
const form = document.getElementById('form-usuario');
const dialogoTitulo = document.getElementById('dialogo-titulo');
const alerta = document.getElementById('dialogo-alerta');
const alertaTexto = document.getElementById('dialogo-alerta-texto');
const campoNome = document.getElementById('campo-nome');
const nome = document.getElementById('usuario-nome');
const erroNome = document.getElementById('erro-nome');
const erroNomeTexto = document.getElementById('erro-nome-texto');
const confirmar = document.getElementById('dialogo-confirmar');
const cancelar = document.getElementById('dialogo-cancelar');

let pagina = paginaDaUrl();
let dados = null; // { total, limite, deslocamento, itens }
const errosDaLinha = new Map(); // id -> mensagem do servidor mostrada na própria linha
let controlador = null;

const paginacao = criarPaginacao({
  aoTrocar(nova) {
    pagina = nova;
    window.history.pushState(null, '', nova > 1 ? `/administracao?pagina=${nova}` : '/administracao');
    carregar({ focarTitulo: true });
  },
});

// Pedido de escrita. Devolve o corpo, ou lança { status, corpo } quando o servidor recusa.
async function escrever(caminho, opcoes) {
  const r = await pedirJson(caminho, opcoes);
  if (r.status >= 200 && r.status < 300) return r.corpo;
  throw r;
}

// --- Lista ---------------------------------------------------------------------------------------

function etiquetaDaSituacao(ativo) {
  return ativo
    ? el('span', { classe: 'etiqueta etiqueta-sucesso' }, icone('sucesso', 'icone-pequeno'), 'Ativo')
    : el('span', { classe: 'etiqueta etiqueta-neutra' }, 'Inativo');
}

function botaoDaLinha(texto, usuario, acao, { desabilitado = false, descricao = null, classe = 'botao-secundario' } = {}) {
  const atributos = { type: 'button', 'data-id': String(usuario.id), 'data-acao': acao };
  if (desabilitado) atributos['aria-disabled'] = 'true';
  if (descricao) atributos['aria-describedby'] = descricao;
  return el('button', { classe: `botao ${classe}`, atributos }, texto, el('span', { classe: 'so-leitor' }, ` ${usuario.nome}`));
}

function linha(usuario) {
  const notas = [];
  const idNota = `nota-${usuario.id}`;
  if (usuario.ultimoAdministrador) notas.push(NOTA_ULTIMO);
  else if (usuario.voce && usuario.ativo) notas.push(NOTA_PROPRIO);
  const erro = errosDaLinha.get(usuario.id);

  const celulaNome = el(
    'th',
    { atributos: { scope: 'row', role: 'rowheader' }, classe: 'celula-nome' },
    el('span', { classe: 'usuario-nome' }, usuario.nome, usuario.voce ? el('span', { classe: 'marca-voce' }, ' (você)') : null),
    notas.length ? el('span', { classe: 'nota-linha', atributos: { id: idNota } }, notas.join(' ')) : null,
    erro ? el('span', { classe: 'nota-linha nota-erro', atributos: { role: 'alert' } }, icone('erro', 'icone-pequeno'), erro) : null,
  );

  const mudar = botaoDaLinha('Mudar perfil', usuario, 'perfil', {
    desabilitado: usuario.ultimoAdministrador,
    descricao: usuario.ultimoAdministrador ? idNota : null,
  });
  const alternar = usuario.ativo
    ? botaoDaLinha('Desativar', usuario, 'ativo', {
        desabilitado: usuario.ultimoAdministrador || usuario.voce,
        descricao: notas.length ? idNota : null,
        classe: 'botao-destrutivo',
      })
    : botaoDaLinha('Reativar', usuario, 'ativo');

  // Papéis explícitos: no celular a linha vira cartão por CSS, e a tabela continua tabela para o
  // leitor de tela.
  const celula = { role: 'cell' };
  return el(
    'tr',
    { atributos: { 'data-id': String(usuario.id), role: 'row' } },
    celulaNome,
    el('td', { classe: 'celula-perfil', atributos: celula }, el('span', { classe: 'etiqueta etiqueta-neutra' }, ROTULOS_PERFIL[usuario.perfil] ?? usuario.perfil)),
    el('td', { classe: 'celula-situacao', atributos: celula }, etiquetaDaSituacao(usuario.ativo)),
    el('td', { classe: 'col-opcional', atributos: celula }, formatarData(usuario.criadoEm)),
    el('td', { classe: 'celula-acoes', atributos: celula }, el('div', { classe: 'acoes-linha' }, mudar, alternar)),
  );
}

// Redesenha guardando o foco no mesmo botão da mesma linha, que pode ter trocado de texto.
function desenhar() {
  const focado = document.activeElement;
  const foco = corpo.contains(focado) && focado.dataset?.id ? { id: focado.dataset.id, acao: focado.dataset.acao } : null;
  titulo.textContent = dados.total === 1 ? '1 usuário' : `${dados.total} usuários`;
  corpo.replaceChildren(...dados.itens.map(linha));
  paginacao.mostrar(dados);
  if (foco) corpo.querySelector(`button[data-id="${foco.id}"][data-acao="${foco.acao}"]`)?.focus();
}

async function carregar({ focarTitulo = false } = {}) {
  controlador?.abort();
  controlador = new AbortController();
  const { signal } = controlador;
  bloco.setAttribute('aria-busy', 'true');
  const busca = new URLSearchParams({ limite: String(POR_PAGINA), deslocamento: String((pagina - 1) * POR_PAGINA) });
  let r;
  try {
    r = await pedirJson(`/api/administracao/usuarios?${busca}`, { signal });
  } catch (erro) {
    if (erro.name === 'AbortError' || erro instanceof SessaoEncerrada) return;
    r = { status: 0 };
  }
  if (signal.aborted) return;
  bloco.removeAttribute('aria-busy');
  carregando.hidden = true;
  if (r.status !== 200 || !r.corpo) {
    bloco.hidden = true;
    faixaErro.hidden = false;
    return;
  }
  faixaErro.hidden = true;
  bloco.hidden = false;
  dados = r.corpo;
  const paginaReal = Math.floor(dados.deslocamento / dados.limite) + 1;
  if (paginaReal !== pagina) {
    pagina = paginaReal;
    window.history.replaceState(null, '', pagina > 1 ? `/administracao?pagina=${pagina}` : '/administracao');
  }
  desenhar();
  if (focarTitulo) titulo.focus();
}

function acharUsuario(id) {
  return dados?.itens.find((u) => u.id === id) ?? null;
}

// --- Desativar e reativar: na hora, com desfazer ------------------------------------------------

async function alternarAtivo(id, ativo, { comDesfazer = true } = {}) {
  const usuario = acharUsuario(id);
  if (!usuario || usuario.ativo === ativo) return;
  const antes = { ...usuario };
  errosDaLinha.delete(id);
  Object.assign(usuario, { ativo, ultimoAdministrador: false });
  desenhar();
  try {
    const r = await escrever(`/api/administracao/usuarios/${id}/${ativo ? 'reativar' : 'desativar'}`, { metodo: 'POST' });
    Object.assign(usuario, r.usuario);
    desenhar();
    const texto = ativo
      ? `Usuário ${usuario.nome} reativado.`
      : `Usuário ${usuario.nome} desativado. As sessões abertas foram encerradas.`;
    avisar(texto, comDesfazer ? { acao: { rotulo: 'Desfazer', aoTocar: () => alternarAtivo(id, !ativo, { comDesfazer: false }) } } : {});
    // A trava do último administrador pode ter mudado para outra linha: relê a lista.
    carregar();
  } catch (erro) {
    if (erro instanceof SessaoEncerrada) return;
    Object.assign(usuario, antes);
    if (erro?.corpo?.erro && erro.status === 409) errosDaLinha.set(id, erro.corpo.erro);
    desenhar();
    avisar(`Não foi possível ${ativo ? 'reativar' : 'desativar'} ${usuario.nome}.`, { tipo: 'erro' });
  }
}

// --- Diálogo de novo usuário e de mudar perfil --------------------------------------------------

let modo = null; // { tipo: 'novo', chave } ou { tipo: 'perfil', usuario }
let quemAbriu = null;
let enviando = false;

function chaveNova() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function limparErros() {
  alerta.hidden = true;
  alertaTexto.textContent = '';
  erroNome.hidden = true;
  erroNomeTexto.textContent = '';
  nome.removeAttribute('aria-invalid');
}

function perfilMarcado() {
  return form.elements.namedItem('perfil').value;
}

function abrirDialogo(novoModo) {
  modo = novoModo;
  quemAbriu = document.activeElement;
  limparErros();
  if (modo.tipo === 'novo') {
    dialogoTitulo.textContent = 'Novo usuário';
    confirmar.textContent = 'Criar usuário';
    campoNome.hidden = false;
    nome.value = '';
    form.elements.namedItem('perfil').value = 'analista';
  } else {
    dialogoTitulo.textContent = `Mudar perfil de ${modo.usuario.nome}`;
    confirmar.textContent = 'Salvar perfil';
    campoNome.hidden = true;
    form.elements.namedItem('perfil').value = modo.usuario.perfil;
  }
  dialogo.showModal();
  if (modo.tipo === 'novo') nome.focus();
  else form.querySelector('input[name="perfil"]:checked')?.focus();
}

function fecharDialogo() {
  if (dialogo.open) dialogo.close();
}

// O foco volta a quem abriu. Se a linha foi redesenhada, volta ao botão equivalente da linha nova.
dialogo.addEventListener('close', () => {
  enviando = false;
  confirmar.removeAttribute('aria-disabled');
  const equivalente =
    quemAbriu && !quemAbriu.isConnected && quemAbriu.dataset?.id
      ? corpo.querySelector(`button[data-id="${quemAbriu.dataset.id}"][data-acao="${quemAbriu.dataset.acao}"]`)
      : null;
  (equivalente ?? (quemAbriu?.isConnected ? quemAbriu : botaoNovo)).focus();
});

function mostrarErroDoNome(texto) {
  erroNomeTexto.textContent = texto;
  erroNome.hidden = false;
  nome.setAttribute('aria-invalid', 'true');
  nome.focus();
}

function mostrarAlerta(texto) {
  alertaTexto.textContent = texto;
  alerta.hidden = false;
}

// A mesma regra do servidor, para o erro aparecer antes do envio. O servidor confere de novo.
function erroDoNome(texto) {
  const limpo = texto.trim().replace(/\s+/g, ' ');
  if ((limpo.match(/\p{L}/gu) ?? []).length < 2) return 'Escreva o nome com pelo menos 2 letras.';
  if (limpo.length > 60) return 'Escreva o nome com no máximo 60 caracteres.';
  return null;
}

async function criar() {
  const problema = erroDoNome(nome.value);
  if (problema) {
    mostrarErroDoNome(problema);
    return;
  }
  const perfil = perfilMarcado();
  const r = await escrever('/api/administracao/usuarios', {
    metodo: 'POST',
    corpo: { nome: nome.value, perfil },
    cabecalhos: { 'Idempotency-Key': modo.chave },
  });
  fecharDialogo();
  avisar(`Usuário ${r.usuario.nome} criado com o perfil ${ROTULOS_PERFIL[r.usuario.perfil]}.`);
  // O mais novo fica no topo da primeira página.
  if (pagina !== 1) {
    pagina = 1;
    window.history.pushState(null, '', '/administracao');
  }
  await carregar();
}

async function salvarPerfil() {
  const { usuario } = modo;
  const perfil = perfilMarcado();
  if (perfil === usuario.perfil) {
    fecharDialogo();
    return;
  }
  const anterior = usuario.perfil;
  const r = await escrever(`/api/administracao/usuarios/${usuario.id}`, { metodo: 'PATCH', corpo: { perfil } });
  if (r.perdeuAcesso) {
    // Quem deixou de ser administrador não vê mais esta tela.
    window.location.assign('/');
    return;
  }
  fecharDialogo();
  errosDaLinha.delete(usuario.id);
  const alvo = acharUsuario(usuario.id);
  if (alvo) Object.assign(alvo, r.usuario);
  desenhar();
  avisar(`Perfil de ${usuario.nome} alterado para ${ROTULOS_PERFIL[perfil]}.`, {
    acao: { rotulo: 'Desfazer', aoTocar: () => voltarPerfil(usuario.id, anterior) },
  });
  carregar();
}

async function voltarPerfil(id, perfil) {
  try {
    await escrever(`/api/administracao/usuarios/${id}`, { metodo: 'PATCH', corpo: { perfil } });
    await carregar();
  } catch (erro) {
    if (erro instanceof SessaoEncerrada) return;
    if (erro?.status === 409 && erro.corpo?.erro) errosDaLinha.set(id, erro.corpo.erro);
    await carregar();
    avisar('Não foi possível desfazer a mudança de perfil.', { tipo: 'erro' });
  }
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (enviando) return;
  limparErros();
  enviando = true;
  confirmar.setAttribute('aria-disabled', 'true');
  try {
    if (modo.tipo === 'novo') await criar();
    else await salvarPerfil();
  } catch (erro) {
    if (erro instanceof SessaoEncerrada) return;
    // Nada do que foi digitado se perde: o diálogo continua aberto com o erro.
    if (erro?.corpo?.campo === 'nome') mostrarErroDoNome(erro.corpo.erro);
    else mostrarAlerta(erro?.corpo?.erro ?? 'Não foi possível salvar. Confira a conexão e tente de novo.');
  } finally {
    enviando = false;
    confirmar.removeAttribute('aria-disabled');
  }
});

nome.addEventListener('input', () => {
  if (!erroNome.hidden && !erroDoNome(nome.value)) {
    erroNome.hidden = true;
    nome.removeAttribute('aria-invalid');
  }
});
cancelar.addEventListener('click', fecharDialogo);

// --- Ações ---------------------------------------------------------------------------------------

botaoNovo.addEventListener('click', () => abrirDialogo({ tipo: 'novo', chave: chaveNova() }));

corpo.addEventListener('click', (evento) => {
  const botao = evento.target.closest('button[data-acao]');
  if (!botao || botao.getAttribute('aria-disabled') === 'true') return;
  const usuario = acharUsuario(Number(botao.dataset.id));
  if (!usuario) return;
  if (botao.dataset.acao === 'perfil') abrirDialogo({ tipo: 'perfil', usuario });
  else alternarAtivo(usuario.id, !usuario.ativo);
});

tentar.addEventListener('click', () => {
  faixaErro.hidden = true;
  bloco.hidden = false;
  carregar({ focarTitulo: true });
});

window.addEventListener('popstate', () => {
  pagina = paginaDaUrl();
  carregar();
});

carregar();
