// Feedbacks (docs/design.md, seção 5.8; PRD, RF-37), área do administrador. Filtro de voto e
// período, resumo do filtro e um cartão por avaliação, com pergunta, resposta e SQL num details.
// Os votos nascem na interface do agente; até lá a lista mostra o estado vazio do design.
import { iniciarListaFiltrada } from '/restrito/js/comum/administracao.js';
import { el, icone } from '/js/comum/dom.js';
import { formatarDataHora } from '/js/comum/formato.js';

const ROTULOS_PERFIL = { gestor: 'Gestor', analista: 'Analista', administrador: 'Administrador' };

const lista = document.getElementById('lista-feedbacks');
const resumo = document.getElementById('resumo-feedbacks');
const titulo = document.getElementById('lista-titulo');
const vazio = document.getElementById('lista-vazia');
const vazioTexto = document.getElementById('vazio-texto');
const vazioAgente = document.getElementById('vazio-agente');
const vazioLimpar = document.getElementById('vazio-limpar');

function plural(n, um, varios) {
  return n === 1 ? `1 ${um}` : `${n} ${varios}`;
}

function etiquetaDoVoto(voto) {
  return voto === 'util'
    ? el('span', { classe: 'etiqueta etiqueta-sucesso' }, icone('polegar-cima', 'icone-pequeno'), 'Útil')
    : el('span', { classe: 'etiqueta etiqueta-erro' }, icone('polegar-baixo', 'icone-pequeno'), 'Não útil');
}

function cartao(item) {
  const quem = `${item.usuario.nome ?? `Usuário nº ${item.usuario.id}`} · ${ROTULOS_PERFIL[item.perfil] ?? item.perfil}`;
  const partes = [
    el('h3', {}, 'Pergunta'),
    el('p', { classe: 'feedback-texto' }, item.pergunta),
    el('h3', {}, 'Resposta'),
    el('p', { classe: 'feedback-texto' }, item.resposta),
    el('h3', {}, 'SQL'),
    item.sql ? el('pre', { classe: 'feedback-sql' }, el('code', {}, item.sql)) : el('p', {}, 'A resposta não usou consulta.'),
  ];
  return el(
    'article',
    { classe: 'feedback', atributos: { 'aria-label': `Avaliação de ${formatarDataHora(item.momento)}` } },
    el(
      'div',
      { classe: 'feedback-topo' },
      etiquetaDoVoto(item.voto),
      el('time', { classe: 'feedback-quando', atributos: { datetime: item.momento } }, formatarDataHora(item.momento)),
      el('span', { classe: 'feedback-quem' }, quem),
      item.modelo ? el('span', { classe: 'feedback-modelo' }, `Modelo ${item.modelo}`) : null,
    ),
    el('p', { classe: 'feedback-pergunta' }, item.pergunta),
    el('details', { classe: 'feedback-detalhe' }, el('summary', {}, 'Ver pergunta, resposta e SQL'), ...partes),
  );
}

function desenhar(dados, { filtrado }) {
  // O número fica no resumo logo abaixo, para não repetir.
  titulo.textContent = dados.total === 0 ? 'Nenhuma avaliação' : 'Avaliações';
  if (dados.total === 0) {
    resumo.hidden = true;
    lista.replaceChildren();
    lista.hidden = true;
    vazio.hidden = false;
    vazioTexto.textContent = filtrado
      ? 'Nenhuma avaliação neste filtro.'
      : 'Ainda não há avaliações. Elas aparecem quando alguém marca uma resposta do agente como útil ou não útil.';
    vazioAgente.hidden = filtrado;
    vazioLimpar.hidden = !filtrado;
    return;
  }
  vazio.hidden = true;
  resumo.hidden = false;
  resumo.textContent = `${plural(dados.total, 'avaliação', 'avaliações')} neste filtro: ${plural(dados.uteis, 'útil', 'úteis')} e ${plural(dados.naoUteis, 'não útil', 'não úteis')}.`;
  lista.hidden = false;
  lista.replaceChildren(...dados.itens.map(cartao));
}

iniciarListaFiltrada({ campos: ['voto'], endpoint: '/api/administracao/feedbacks', desenhar }).carregar();
