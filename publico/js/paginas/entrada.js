// Entrada (docs/design.md, seção 5.1): lista os usuários ativos por perfil e abre a sessão ao
// tocar num deles. Os grupos e o esqueleto já chegam no HTML; aqui o esqueleto vira botão.
import { el, icone, iniciais } from '../comum/dom.js';

const ROTULOS = Object.freeze({ gestor: 'Gestor', analista: 'Analista', administrador: 'Administrador' });

const grupos = document.getElementById('entrada-grupos');
const carregando = document.getElementById('entrada-carregando');
const alerta = document.getElementById('entrada-alerta');
const estado = document.getElementById('entrada-estado');
const estadoTexto = document.getElementById('entrada-estado-texto');
const estadoBotao = document.getElementById('entrada-estado-botao');

let entrando = false;

// O aviso de saída ou de sessão encerrada vale para esta visita, e não volta ao recarregar.
if (window.location.search) window.history.replaceState(null, '', '/entrada');

function esqueleto() {
  return [1, 2].map(() => el('li', {}, el('span', { classe: 'botao-usuario esqueleto', atributos: { 'aria-hidden': 'true' } })));
}

function mostrarCarregando() {
  estado.hidden = true;
  grupos.hidden = false;
  grupos.setAttribute('aria-busy', 'true');
  carregando.hidden = false;
  for (const lista of grupos.querySelectorAll('.lista-usuarios')) lista.replaceChildren(...esqueleto());
  for (const vazio of grupos.querySelectorAll('.grupo-vazio')) vazio.remove();
}

function textoComCodigo(antes, codigo, depois) {
  return [antes, el('code', {}, codigo), depois];
}

function mostrarEstado(partes, rotuloBotao) {
  grupos.hidden = true;
  grupos.removeAttribute('aria-busy');
  estadoTexto.replaceChildren(...partes);
  estadoBotao.textContent = rotuloBotao;
  estado.hidden = false;
}

function mostrarAlerta(texto) {
  alerta.replaceChildren(icone('erro', 'icone-pequeno'), el('span', {}, texto));
  alerta.hidden = false;
}

function travarBotoes(travar) {
  for (const botao of grupos.querySelectorAll('button.botao-usuario')) {
    if (travar) botao.setAttribute('aria-disabled', 'true');
    else botao.removeAttribute('aria-disabled');
  }
}

async function entrar(botao, usuario, erro) {
  if (entrando) return;
  entrando = true;
  alerta.hidden = true;
  erro.hidden = true;
  travarBotoes(true);
  botao.setAttribute('aria-busy', 'true');
  const perfil = botao.querySelector('.botao-usuario-perfil');
  const perfilOriginal = [...perfil.childNodes];
  perfil.replaceChildren(icone('carregando', 'icone-pequeno girando'), 'Entrando');

  function desfazer() {
    entrando = false;
    travarBotoes(false);
    botao.removeAttribute('aria-busy');
    perfil.replaceChildren(...perfilOriginal);
  }

  try {
    const resposta = await fetch('/api/sessao', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ usuarioId: usuario.id }),
    });
    if (resposta.status === 201) {
      window.location.assign('/');
      return;
    }
    const corpo = await resposta.json().catch(() => ({}));
    desfazer();
    if (corpo.codigo === 'usuario_inativo' || corpo.codigo === 'usuario_inexistente') {
      mostrarAlerta('Este usuário foi desativado. Escolha outro.');
      await carregar();
      return;
    }
  } catch {
    desfazer();
  }
  erro.replaceChildren(icone('erro', 'icone-pequeno'), el('span', {}, `Não foi possível entrar como ${usuario.nome}. Tente de novo.`));
  erro.hidden = false;
}

function itemDoUsuario(usuario) {
  const idErro = `erro-usuario-${usuario.id}`;
  const botao = el(
    'button',
    { classe: 'botao-usuario', atributos: { type: 'button', 'aria-describedby': idErro } },
    el('span', { classe: 'iniciais', atributos: { 'aria-hidden': 'true' } }, iniciais(usuario.nome)),
    el(
      'span',
      { classe: 'botao-usuario-texto' },
      el('span', { classe: 'botao-usuario-nome' }, usuario.nome),
      el('span', { classe: 'botao-usuario-perfil' }, ROTULOS[usuario.perfil] ?? usuario.perfil),
    ),
  );
  const erro = el('p', { classe: 'erro-usuario', atributos: { id: idErro, role: 'alert' } });
  erro.hidden = true;
  botao.addEventListener('click', () => entrar(botao, usuario, erro));
  return el('li', {}, botao, erro);
}

function mostrarUsuarios(usuarios) {
  for (const secao of grupos.querySelectorAll('[data-grupo]')) {
    const lista = secao.querySelector('.lista-usuarios');
    const doGrupo = usuarios.filter((u) => u.perfil === secao.dataset.grupo);
    lista.replaceChildren(...doGrupo.map(itemDoUsuario));
    if (doGrupo.length === 0) lista.after(el('p', { classe: 'grupo-vazio' }, 'Nenhum usuário ativo com este perfil.'));
  }
  carregando.hidden = true;
  grupos.removeAttribute('aria-busy');
}

async function carregar() {
  mostrarCarregando();
  let usuarios;
  try {
    const resposta = await fetch('/api/entrada/usuarios', { headers: { Accept: 'application/json' } });
    if (!resposta.ok) throw new Error(`status ${resposta.status}`);
    const corpo = await resposta.json();
    usuarios = Array.isArray(corpo.usuarios) ? corpo.usuarios : [];
  } catch {
    mostrarEstado(
      textoComCodigo(
        'O servidor do portal não respondeu. Confira se o terminal onde você rodou ',
        'npm start',
        ' continua aberto.',
      ),
      'Tentar de novo',
    );
    return;
  }
  if (usuarios.length === 0) {
    mostrarEstado(
      textoComCodigo(
        'Nenhum usuário ativo. Para recriar os seis usuários de demonstração, rode ',
        'npm run restaurar-demo',
        ' no terminal e recarregue a página.',
      ),
      'Recarregar',
    );
    return;
  }
  mostrarUsuarios(usuarios);
}

estadoBotao.addEventListener('click', () => {
  alerta.hidden = true;
  carregar();
});

carregar();
