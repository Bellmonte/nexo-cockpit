// Comportamento da moldura comum: gaveta do menu abaixo de 768 px e menu do usuário no celular.
// A gaveta prende o foco, fecha com Esc, com o botão "Fechar menu" e com clique na camada, e
// devolve o foco ao botão Menu. O menu do usuário fecha com Esc e devolve o foco às iniciais. O sino
// de notificações mora em sino.js.
import { iniciarSino } from './sino.js';

const largo = window.matchMedia('(min-width: 768px)');

function focaveis(raiz) {
  return [...raiz.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(
    (elemento) => elemento.getClientRects().length > 0,
  );
}

function iniciarGaveta() {
  const botaoMenu = document.getElementById('abrir-menu');
  const menu = document.getElementById('menu-principal');
  const botaoFechar = document.getElementById('fechar-menu');
  const sobreposicao = document.getElementById('sobreposicao-menu');
  if (!botaoMenu || !menu || !botaoFechar || !sobreposicao) return;
  // O resto da página fica inerte enquanto a gaveta está aberta.
  const fundo = [...document.querySelectorAll('.cabecalho, .faixa-aviso, .conteudo, .rodape, .pular')];

  function aoTeclar(evento) {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      fechar();
      return;
    }
    if (evento.key !== 'Tab') return;
    const itens = focaveis(menu);
    if (itens.length === 0) return;
    const primeiro = itens[0];
    const ultimo = itens.at(-1);
    if (!menu.contains(document.activeElement)) {
      evento.preventDefault();
      primeiro.focus();
    } else if (evento.shiftKey && document.activeElement === primeiro) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && document.activeElement === ultimo) {
      evento.preventDefault();
      primeiro.focus();
    }
  }

  function abrir() {
    menu.dataset.aberto = 'true';
    sobreposicao.hidden = false;
    botaoMenu.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('rolagem-travada');
    for (const elemento of fundo) elemento.inert = true;
    document.addEventListener('keydown', aoTeclar);
    botaoFechar.focus();
  }

  function fechar({ devolverFoco = true } = {}) {
    if (menu.dataset.aberto !== 'true') return;
    delete menu.dataset.aberto;
    sobreposicao.hidden = true;
    botaoMenu.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('rolagem-travada');
    for (const elemento of fundo) elemento.inert = false;
    document.removeEventListener('keydown', aoTeclar);
    if (devolverFoco) botaoMenu.focus();
  }

  botaoMenu.addEventListener('click', abrir);
  botaoFechar.addEventListener('click', () => fechar());
  sobreposicao.addEventListener('click', () => fechar());
  // Se a janela crescer com a gaveta aberta, o menu vira coluna fixa e a gaveta some.
  largo.addEventListener('change', (evento) => {
    if (evento.matches) fechar({ devolverFoco: false });
  });
}

function iniciarMenuDoUsuario() {
  const botao = document.getElementById('abrir-usuario');
  const painel = document.getElementById('menu-usuario');
  if (!botao || !painel) return;

  function aoTeclar(evento) {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      fechar();
    }
  }

  function aoClicarFora(evento) {
    if (!painel.contains(evento.target) && !botao.contains(evento.target)) fechar({ devolverFoco: false });
  }

  function abrir() {
    painel.hidden = false;
    botao.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', aoTeclar);
    document.addEventListener('click', aoClicarFora);
    focaveis(painel)[0]?.focus();
  }

  function fechar({ devolverFoco = true } = {}) {
    if (painel.hidden) return;
    painel.hidden = true;
    botao.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', aoTeclar);
    document.removeEventListener('click', aoClicarFora);
    if (devolverFoco) botao.focus();
  }

  botao.addEventListener('click', (evento) => {
    evento.stopPropagation();
    if (painel.hidden) abrir();
    else fechar();
  });
  largo.addEventListener('change', (evento) => {
    if (evento.matches) fechar({ devolverFoco: false });
  });
}

iniciarGaveta();
iniciarMenuDoUsuario();
iniciarSino();
