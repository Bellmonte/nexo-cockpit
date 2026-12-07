// Sino do cabeçalho (docs/design.md, seção 3.1; PRD, RF-21 e seção 7). Mostra o contador de não
// lidas e, ao tocar, uma lista suspensa com as cinco mais recentes e o link para a página. A lista
// fecha com Esc, que devolve o foco ao sino, com clique fora e quando o foco sai dela.
//
// O contador é consultado a cada 60 segundos com If-None-Match: quando nada mudou, o servidor
// responde 304 sem corpo. Com a aba oculta a consulta para, e volta na hora em que a aba reaparece.
import { el, icone } from './dom.js';
import { formatarDataHora } from './formato.js';
import { contadorDoSino, etiquetaDaNotificacao, rotuloDoSino, textoDaNotificacao } from './notificacao-texto.js';

export const INTERVALO_MS = 60_000;

const raiz = document.getElementById('sino');
const botao = document.getElementById('abrir-sino');
const painel = document.getElementById('sino-painel');
const conteudo = document.getElementById('sino-conteudo');
const contador = document.getElementById('sino-contador');

let naoLidas = Number.parseInt(raiz?.dataset.naoLidas ?? '', 10);
let etag = null;
let resumo = null;
let falhou = false;
let timer = null;
const ouvintes = new Set();

function mostrarNumero() {
  if (!botao) return;
  const n = Number.isFinite(naoLidas) ? naoLidas : 0;
  botao.setAttribute('aria-label', rotuloDoSino(n));
  contador.textContent = n > 0 ? contadorDoSino(n) : '';
  contador.hidden = n <= 0;
}

// A página de Notificações chama isto quando marca ou desmarca, para o sino descer na hora.
export function definirNaoLidas(n) {
  if (!Number.isFinite(n) || n === naoLidas) return;
  naoLidas = n;
  mostrarNumero();
}

// Avisa quem quiser saber (a página de Notificações) que o contador do servidor mudou.
export function aoMudarNaoLidas(funcao) {
  ouvintes.add(funcao);
}

function aberto() {
  return painel && !painel.hidden;
}

function desenharPainel() {
  if (!conteudo) return;
  if (!resumo && falhou) {
    const tentar = el('button', { classe: 'botao botao-secundario', atributos: { type: 'button' } }, 'Tentar de novo');
    tentar.addEventListener('click', () => {
      falhou = false;
      desenharPainel();
      consultar();
    });
    conteudo.replaceChildren(el('p', { classe: 'sino-erro' }, icone('erro', 'icone-pequeno'), 'Não foi possível carregar as notificações.'), tentar);
    return;
  }
  if (!resumo) {
    conteudo.replaceChildren(
      el('p', { classe: 'so-leitor' }, 'Carregando as notificações'),
      ...[1, 2, 3].map(() => el('span', { classe: 'esqueleto sino-esqueleto', atributos: { 'aria-hidden': 'true' } })),
    );
    return;
  }
  if (resumo.recentes.length === 0) {
    conteudo.replaceChildren(el('p', { classe: 'sino-vazio' }, 'Nenhuma notificação ainda.'));
    return;
  }
  const lista = el(
    'ul',
    { classe: 'sino-lista' },
    ...resumo.recentes.map((item) =>
      el(
        'li',
        { classe: item.lida ? 'sino-item' : 'sino-item nao-lida' },
        etiquetaDaNotificacao(item),
        el('p', { classe: 'sino-texto' }, textoDaNotificacao(item)),
        el('p', { classe: 'sino-quando' }, formatarDataHora(item.momento)),
      ),
    ),
  );
  conteudo.replaceChildren(lista);
}

async function consultar() {
  try {
    const cabecalhos = { Accept: 'application/json' };
    if (etag) cabecalhos['If-None-Match'] = etag;
    const resposta = await fetch('/api/notificacoes/resumo', { headers: cabecalhos, cache: 'no-store' });
    if (resposta.status === 401) {
      window.location.assign('/entrada?motivo=sessao');
      return;
    }
    if (resposta.status === 304) return;
    if (!resposta.ok) throw new Error(`status ${resposta.status}`);
    resumo = await resposta.json();
    etag = resposta.headers.get('ETag');
    falhou = false;
    const mudou = resumo.naoLidas !== naoLidas;
    definirNaoLidas(resumo.naoLidas);
    if (mudou) for (const funcao of ouvintes) funcao(resumo.naoLidas);
  } catch {
    // Consulta de fundo que falha não interrompe ninguém: o contador fica como estava e a lista
    // suspensa, se estiver aberta, mostra o erro com "Tentar de novo".
    falhou = true;
  }
  if (aberto()) desenharPainel();
}

// Pede uma consulta agora, por exemplo depois de a página marcar todas como lidas.
export function consultarAgora() {
  return consultar();
}

function programar() {
  clearTimeout(timer);
  timer = null;
  if (document.hidden) return;
  timer = setTimeout(async () => {
    await consultar();
    programar();
  }, INTERVALO_MS);
}

function aoTeclar(evento) {
  if (evento.key === 'Escape') {
    evento.preventDefault();
    fechar();
  }
}

function aoClicarFora(evento) {
  if (!raiz.contains(evento.target)) fechar({ devolverFoco: false });
}

function aoPerderFoco(evento) {
  if (evento.relatedTarget && !raiz.contains(evento.relatedTarget)) fechar({ devolverFoco: false });
}

function abrir() {
  painel.hidden = false;
  botao.setAttribute('aria-expanded', 'true');
  document.addEventListener('keydown', aoTeclar);
  document.addEventListener('click', aoClicarFora);
  raiz.addEventListener('focusout', aoPerderFoco);
  desenharPainel();
  consultar();
}

function fechar({ devolverFoco = true } = {}) {
  if (!aberto()) return;
  painel.hidden = true;
  botao.setAttribute('aria-expanded', 'false');
  document.removeEventListener('keydown', aoTeclar);
  document.removeEventListener('click', aoClicarFora);
  raiz.removeEventListener('focusout', aoPerderFoco);
  if (devolverFoco) botao.focus();
}

export function iniciarSino() {
  if (!raiz || !botao || !painel || !conteudo || !contador) return;
  botao.addEventListener('click', (evento) => {
    evento.stopPropagation();
    if (aberto()) fechar();
    else abrir();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(timer);
      timer = null;
      return;
    }
    consultar().then(programar);
  });
  // Página de aviso não traz a contagem escrita: consulta na abertura.
  if (Number.isFinite(naoLidas)) programar();
  else consultar().then(programar);
}
