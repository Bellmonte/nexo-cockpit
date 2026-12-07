// Notificações (docs/design.md, seção 5.6; PRD, RF-21 e RNF-15). Lista paginada de 50 com as abas
// "Não lidas" e "Todas", filtro e página na URL. Marcar uma ou todas é otimista: a tela muda na hora,
// o sino desce, e o aviso flutuante oferece "Desfazer". Se o servidor recusar, a tela volta e o aviso
// diz o que houve. A lista consulta o servidor a cada 60 segundos com If-None-Match, para quando a
// aba fica oculta, e anuncia a notificação nova que entrar no topo.
import { avisar } from '/js/comum/aviso.js';
import { el } from '/js/comum/dom.js';
import { formatarDataHora } from '/js/comum/formato.js';
import { etiquetaDaNotificacao, temLinkDeMonitoramento, textoDaNotificacao } from '/js/comum/notificacao-texto.js';
import { aoMudarNaoLidas, consultarAgora, definirNaoLidas, INTERVALO_MS } from '/js/comum/sino.js';

const abas = [...document.querySelectorAll('.aba[data-filtro]')];
const abaContagem = document.getElementById('aba-contagem');
const botaoTodas = document.getElementById('marcar-todas');
const anuncio = document.getElementById('notif-anuncio');
const faixaErro = document.getElementById('notif-erro');
const bloco = document.getElementById('notif-bloco');
const titulo = document.getElementById('notif-titulo');
const lista = document.getElementById('notif-lista');
const vazio = document.getElementById('notif-vazio');
const vazioTitulo = document.getElementById('notif-vazio-titulo');
const paginacao = document.getElementById('notif-paginacao');
const faixaPaginas = document.getElementById('paginacao-faixa');
const anterior = document.getElementById('pagina-anterior');
const proxima = document.getElementById('pagina-proxima');

const FILTROS = ['nao_lidas', 'todas'];

let estado = lerUrl();
let dados = null; // última resposta: { filtro, total, pagina, porPagina, itens, naoLidas, verMonitoramento }
let etag = null;
let maiorIdVisto = 0;
let pendentes = 0; // marcações em voo: a consulta de fundo não redesenha por cima delas
let timer = null;
let controlador = null;

function lerUrl() {
  const p = new URLSearchParams(window.location.search);
  const filtro = FILTROS.includes(p.get('filtro')) ? p.get('filtro') : 'nao_lidas';
  const pagina = Math.max(1, Number.parseInt(p.get('pagina') ?? '1', 10) || 1);
  return { filtro, pagina };
}

function endereco({ filtro, pagina }) {
  const p = new URLSearchParams();
  if (filtro !== 'nao_lidas') p.set('filtro', filtro);
  if (pagina > 1) p.set('pagina', String(pagina));
  const busca = p.toString();
  return `/notificacoes${busca ? `?${busca}` : ''}`;
}

function irPara(novo, { focarTitulo = false } = {}) {
  estado = novo;
  window.history.pushState(null, '', endereco(estado));
  etag = null;
  // A aba muda na hora; a lista anterior fica na tela até a nova chegar, sem voltar ao esqueleto.
  mostrarCabecalho();
  bloco.setAttribute('aria-busy', 'true');
  carregar({ focarTitulo });
}

// Cabeçalho da tela: abas, contagem e o botão de marcar todas.
function mostrarCabecalho() {
  for (const aba of abas) {
    if (aba.dataset.filtro === estado.filtro) aba.setAttribute('aria-current', 'page');
    else aba.removeAttribute('aria-current');
  }
  const n = dados?.naoLidas ?? 0;
  if (dados) titulo.textContent = textoDoTitulo();
  // Espaço inseparável: dentro do link em flex, o espaço comum do começo sumiria.
  abaContagem.textContent = dados ? `\u00a0(${n})` : '';
  botaoTodas.setAttribute('aria-disabled', n > 0 ? 'false' : 'true');
}

function textoDoTitulo() {
  const { total, naoLidas } = dados;
  // Em "Não lidas" o título acompanha o contador: a marcada continua na tela até a próxima leitura.
  if (estado.filtro === 'nao_lidas') {
    if (naoLidas === 0) return 'Nenhuma notificação não lida';
    return naoLidas === 1 ? '1 notificação não lida' : `${naoLidas} notificações não lidas`;
  }
  if (total === 0) return 'Nenhuma notificação';
  return total === 1 ? '1 notificação' : `${total} notificações`;
}

function linhaDoItem(item) {
  const texto = el('p', { classe: 'notif-texto' }, textoDaNotificacao(item));
  if (temLinkDeMonitoramento(item, dados.verMonitoramento)) {
    texto.append(' ', el('a', { atributos: { href: '/monitoramento' } }, 'Ver monitoramento'));
  }
  const quando = el(
    'p',
    { classe: 'notif-quando' },
    el('time', { atributos: { datetime: item.momento } }, formatarDataHora(item.momento)),
  );
  const li = el(
    'li',
    { classe: item.lida ? 'notif-item' : 'notif-item nao-lida', atributos: { 'data-id': String(item.id), tabindex: '-1' } },
    el('div', { classe: 'notif-corpo' }, etiquetaDaNotificacao(item), texto, quando),
  );
  if (!item.lida) {
    const botao = el('button', { classe: 'botao botao-secundario notif-marcar', atributos: { type: 'button' } }, 'Marcar como lida');
    botao.addEventListener('click', () => marcarUma(item.id));
    li.append(botao);
  }
  return li;
}

// Redesenha a lista guardando onde estava o foco: no mesmo botão ou item, se ainda existir, ou no
// título da lista, para o foco nunca cair no começo da página.
function desenhar() {
  const focado = document.activeElement;
  const itemFocado = focado?.closest?.('.notif-item')?.dataset.id ?? null;
  const focoNoBotao = focado?.classList?.contains('notif-marcar') === true;
  const focoNaLista = lista.contains(focado);

  mostrarCabecalho();
  titulo.textContent = textoDoTitulo();
  bloco.removeAttribute('aria-busy');
  faixaErro.hidden = true;
  bloco.hidden = false;

  if (dados.itens.length === 0) {
    lista.replaceChildren();
    lista.hidden = true;
    vazio.hidden = false;
    vazioTitulo.textContent = estado.filtro === 'nao_lidas' ? 'Tudo lido.' : 'Nenhuma notificação ainda.';
  } else {
    vazio.hidden = true;
    lista.hidden = false;
    lista.replaceChildren(...dados.itens.map(linhaDoItem));
  }
  mostrarPaginacao();

  if (focoNaLista) {
    const li = itemFocado ? lista.querySelector(`.notif-item[data-id="${itemFocado}"]`) : null;
    const alvo = (focoNoBotao && li?.querySelector('.notif-marcar')) || li || titulo;
    alvo.focus();
  }
}

function mostrarPaginacao() {
  const { total, pagina, porPagina } = dados;
  if (total <= porPagina) {
    paginacao.hidden = true;
    return;
  }
  paginacao.hidden = false;
  const de = (pagina - 1) * porPagina + 1;
  const ate = Math.min(pagina * porPagina, total);
  faixaPaginas.textContent = `${de} a ${ate} de ${total}`;
  anterior.setAttribute('aria-disabled', pagina <= 1 ? 'true' : 'false');
  proxima.setAttribute('aria-disabled', ate >= total ? 'true' : 'false');
}

function mostrarErro() {
  bloco.removeAttribute('aria-busy');
  bloco.hidden = true;
  faixaErro.hidden = false;
}

function anunciarNovas(itens) {
  const novas = itens.filter((item) => item.id > maiorIdVisto).length;
  if (maiorIdVisto > 0 && novas > 0) {
    anuncio.textContent = novas === 1 ? '1 notificação nova' : `${novas} notificações novas`;
  }
  for (const item of itens) maiorIdVisto = Math.max(maiorIdVisto, item.id);
}

async function carregar({ focarTitulo = false, deFundo = false } = {}) {
  controlador?.abort();
  controlador = new AbortController();
  const { signal } = controlador;
  const cabecalhos = { Accept: 'application/json' };
  if (etag) cabecalhos['If-None-Match'] = etag;
  const busca = new URLSearchParams({ filtro: estado.filtro, pagina: String(estado.pagina) });

  let resposta;
  let corpo;
  try {
    resposta = await fetch(`/api/notificacoes?${busca}`, { headers: cabecalhos, cache: 'no-store', signal });
    if (resposta.status === 401) {
      window.location.assign('/entrada?motivo=sessao');
      return;
    }
    if (resposta.status === 304) return;
    if (!resposta.ok) throw new Error(`status ${resposta.status}`);
    corpo = await resposta.json();
  } catch (erro) {
    if (erro.name === 'AbortError') return;
    // A consulta de fundo que falha deixa a lista como está; só a primeira carga mostra o erro.
    if (!deFundo || !dados) mostrarErro();
    return;
  }
  if (signal.aborted) return;
  // Uma marcação em voo vale mais que a foto que o servidor tirou antes dela.
  if (deFundo && pendentes > 0) return;

  etag = resposta.headers.get('ETag');
  if (deFundo) anunciarNovas(corpo.itens);
  else for (const item of corpo.itens) maiorIdVisto = Math.max(maiorIdVisto, item.id);
  dados = corpo;
  // O servidor corrige página além da última; a URL acompanha.
  if (corpo.pagina !== estado.pagina) {
    estado = { ...estado, pagina: corpo.pagina };
    window.history.replaceState(null, '', endereco(estado));
  }
  definirNaoLidas(corpo.naoLidas);
  desenhar();
  if (focarTitulo) titulo.focus();
}

function programar() {
  clearTimeout(timer);
  timer = null;
  if (document.hidden) return;
  timer = setTimeout(async () => {
    await carregar({ deFundo: true });
    programar();
  }, INTERVALO_MS);
}

// Pedido de marcação. Devolve o corpo da resposta, ou lança quando o servidor recusa.
async function pedir(metodo, caminho, corpo) {
  const opcoes = { method: metodo, headers: { Accept: 'application/json' } };
  if (corpo) {
    opcoes.headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(corpo);
  }
  const resposta = await fetch(caminho, opcoes);
  if (resposta.status === 401) {
    window.location.assign('/entrada?motivo=sessao');
    throw new Error('sessão encerrada');
  }
  if (!resposta.ok) throw new Error(`status ${resposta.status}`);
  return resposta.json();
}

// Troca o estado de lida de itens na foto local e redesenha. Devolve como estava, para voltar atrás.
function aplicarLocal(ids, lida) {
  const antes = new Map();
  for (const item of dados.itens) {
    if (ids.includes(item.id) && item.lida !== lida) {
      antes.set(item.id, item.lida);
      item.lida = lida;
    }
  }
  return antes;
}

function ajustarContagem(delta) {
  dados.naoLidas = Math.max(0, dados.naoLidas + delta);
  definirNaoLidas(dados.naoLidas);
}

async function marcarUma(id) {
  const mudou = aplicarLocal([id], true);
  if (mudou.size === 0) return;
  ajustarContagem(-1);
  // O botão some com a marcação; desenhar() leva o foco para o próprio item.
  desenhar();
  pendentes += 1;
  try {
    const resposta = await pedir('POST', `/api/notificacoes/${id}/lida`);
    dados.naoLidas = resposta.naoLidas;
    definirNaoLidas(resposta.naoLidas);
    mostrarCabecalho();
    avisar('Notificação marcada como lida', { acao: { rotulo: 'Desfazer', aoTocar: () => desfazerUma(id) } });
  } catch {
    aplicarLocal([id], false);
    ajustarContagem(1);
    desenhar();
    avisar('Não foi possível marcar como lida.', { tipo: 'erro' });
  } finally {
    pendentes -= 1;
    etag = null;
  }
}

async function desfazerUma(id) {
  aplicarLocal([id], false);
  ajustarContagem(1);
  desenhar();
  pendentes += 1;
  try {
    const resposta = await pedir('DELETE', `/api/notificacoes/${id}/lida`);
    dados.naoLidas = resposta.naoLidas;
    definirNaoLidas(resposta.naoLidas);
    mostrarCabecalho();
  } catch {
    aplicarLocal([id], true);
    ajustarContagem(-1);
    desenhar();
    avisar('Não foi possível desfazer. A notificação continua lida.', { tipo: 'erro' });
  } finally {
    pendentes -= 1;
    etag = null;
  }
}

async function marcarTodas() {
  if (botaoTodas.getAttribute('aria-disabled') === 'true' || !dados) return;
  const visiveis = dados.itens.filter((item) => !item.lida).map((item) => item.id);
  const antes = dados.naoLidas;
  aplicarLocal(visiveis, true);
  ajustarContagem(-antes);
  desenhar();
  pendentes += 1;
  try {
    const { ids } = await pedir('POST', '/api/notificacoes/lidas');
    avisar(ids.length === 1 ? '1 notificação marcada como lida' : `${ids.length} notificações marcadas como lidas`, {
      acao: { rotulo: 'Desfazer', aoTocar: () => desfazerTodas(ids) },
    });
  } catch {
    aplicarLocal(visiveis, false);
    ajustarContagem(antes);
    desenhar();
    avisar('Não foi possível marcar todas como lidas.', { tipo: 'erro' });
  } finally {
    pendentes -= 1;
    etag = null;
    consultarAgora();
  }
}

async function desfazerTodas(ids) {
  if (ids.length === 0) return;
  const mudou = aplicarLocal(ids, false);
  ajustarContagem(ids.length);
  desenhar();
  pendentes += 1;
  try {
    const resposta = await pedir('POST', '/api/notificacoes/nao-lidas', { ids });
    dados.naoLidas = resposta.naoLidas;
    definirNaoLidas(resposta.naoLidas);
    mostrarCabecalho();
  } catch {
    aplicarLocal([...mudou.keys()], true);
    ajustarContagem(-ids.length);
    desenhar();
    avisar('Não foi possível desfazer. As notificações continuam lidas.', { tipo: 'erro' });
  } finally {
    pendentes -= 1;
    etag = null;
    // Com a lista de não lidas, as que voltaram podem estar fora da página atual: relê.
    carregar();
  }
}

for (const aba of abas) {
  aba.addEventListener('click', (evento) => {
    if (evento.ctrlKey || evento.metaKey || evento.shiftKey || evento.button !== 0) return;
    evento.preventDefault();
    if (aba.dataset.filtro === estado.filtro && estado.pagina === 1) return;
    // Trocar de filtro volta à página 1.
    irPara({ filtro: aba.dataset.filtro, pagina: 1 });
  });
}

anterior.addEventListener('click', () => {
  if (anterior.getAttribute('aria-disabled') === 'true') return;
  irPara({ ...estado, pagina: estado.pagina - 1 }, { focarTitulo: true });
});
proxima.addEventListener('click', () => {
  if (proxima.getAttribute('aria-disabled') === 'true') return;
  irPara({ ...estado, pagina: estado.pagina + 1 }, { focarTitulo: true });
});
botaoTodas.addEventListener('click', marcarTodas);
document.getElementById('notif-tentar').addEventListener('click', () => {
  faixaErro.hidden = true;
  bloco.hidden = false;
  carregar({ focarTitulo: true });
});
window.addEventListener('popstate', () => {
  estado = lerUrl();
  etag = null;
  mostrarCabecalho();
  carregar();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(timer);
    timer = null;
    return;
  }
  carregar({ deFundo: true }).then(programar);
});
// O sino achou mudança no contador (outra aba marcou, ou chegou notificação): relê a lista.
aoMudarNaoLidas(() => {
  if (pendentes === 0) carregar({ deFundo: true });
});

mostrarCabecalho();
carregar().then(programar);
