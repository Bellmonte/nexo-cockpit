// Log de acesso (docs/design.md, seção 5.8; PRD, RF-36), área do administrador. Filtros de evento,
// usuário e período na URL, lista de 50 do mais recente para o mais antigo, e cada linha abre o
// detalhe do evento. Nenhum endereço de rede é gravado, e por isso nenhum aparece.
import { iniciarListaFiltrada, pedirJson, SessaoEncerrada } from '/restrito/js/comum/administracao.js';
import { el, icone } from '/js/comum/dom.js';
import { formatarDataHora } from '/js/comum/formato.js';

const ROTULOS_EVENTO = { entrada: 'Entrada', saida: 'Saída', pagina: 'Página', acesso_negado: 'Acesso negado' };
const ROTULOS_PERFIL = { gestor: 'Gestor', analista: 'Analista', administrador: 'Administrador' };

const corpo = document.querySelector('#tabela-log tbody');
const tabela = document.getElementById('tabela-log');
const vazio = document.getElementById('lista-vazia');
const titulo = document.getElementById('lista-titulo');
const selectUsuario = document.getElementById('filtro-usuario');

function nomeDoUsuario(item) {
  if (!item.usuario) return 'Sem sessão';
  return item.usuario.nome ?? `Usuário nº ${item.usuario.id}`;
}

function etiquetaDoEvento(evento) {
  const texto = ROTULOS_EVENTO[evento] ?? evento;
  if (evento === 'acesso_negado') {
    return el('span', { classe: 'etiqueta etiqueta-erro' }, icone('erro', 'icone-pequeno'), texto);
  }
  return el('span', { classe: 'etiqueta etiqueta-neutra' }, texto);
}

// "18/11/2026 às 06:12:31", com segundos, para o detalhe.
function comSegundos(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return `${formatarDataHora(iso)}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function detalhe(item) {
  const usuario = item.usuario
    ? `${nomeDoUsuario(item)}, nº ${item.usuario.id}, hoje ${item.usuario.ativo ? 'ativo' : 'inativo'}`
    : 'Nenhum usuário com sessão no momento do evento';
  const linhas = [
    ['Evento', `${ROTULOS_EVENTO[item.evento] ?? item.evento}, registro nº ${item.id}`],
    ['Data e hora', `${comSegundos(item.momento)} no fuso deste computador`],
    ['Usuário', usuario],
    ['Perfil no momento do evento', ROTULOS_PERFIL[item.perfil] ?? 'Não identificado'],
    ['Rota', el('code', {}, item.rota)],
    ['Endereço de rede', 'Não é registrado'],
  ];
  return el(
    'dl',
    { classe: 'detalhe-log' },
    ...linhas.map(([rotulo, valor]) => el('div', {}, el('dt', {}, rotulo), el('dd', {}, valor))),
  );
}

function linhas(item) {
  const idDetalhe = `detalhe-${item.id}`;
  const quando = formatarDataHora(item.momento);
  const botao = el(
    'button',
    {
      classe: 'botao-icone botao-detalhe',
      atributos: {
        type: 'button',
        'aria-expanded': 'false',
        'aria-controls': idDetalhe,
        'aria-label': `Detalhe do evento de ${quando}`,
      },
    },
    icone('seta-baixo'),
  );
  const linhaDetalhe = el(
    'tr',
    { classe: 'linha-detalhe', atributos: { id: idDetalhe, hidden: '' } },
    el('td', { atributos: { colspan: '6' } }, detalhe(item)),
  );
  botao.addEventListener('click', () => {
    const aberto = botao.getAttribute('aria-expanded') === 'true';
    botao.setAttribute('aria-expanded', aberto ? 'false' : 'true');
    linhaDetalhe.hidden = aberto;
  });
  const principal = el(
    'tr',
    {},
    el('td', { classe: 'quando' }, el('time', { atributos: { datetime: item.momento } }, quando)),
    el('td', {}, nomeDoUsuario(item)),
    el('td', { classe: 'col-opcional' }, ROTULOS_PERFIL[item.perfil] ?? '-'),
    el('td', {}, etiquetaDoEvento(item.evento), el('code', { classe: 'rota-celular so-celular' }, item.rota)),
    el('td', { classe: 'col-opcional' }, el('code', { classe: 'rota' }, item.rota)),
    el('td', { classe: 'acao' }, botao),
  );
  return [principal, linhaDetalhe];
}

function desenhar(dados) {
  titulo.textContent = dados.total === 0 ? 'Nenhum evento' : dados.total === 1 ? '1 evento' : `${dados.total} eventos`;
  if (dados.total === 0) {
    tabela.hidden = true;
    vazio.hidden = false;
    corpo.replaceChildren();
    return;
  }
  vazio.hidden = true;
  tabela.hidden = false;
  corpo.replaceChildren(...dados.itens.flatMap(linhas));
}

// O filtro de usuário traz todos, inclusive os inativos, antes de a URL ser lida.
async function preencherUsuarios() {
  try {
    const r = await pedirJson('/api/administracao/usuarios/opcoes');
    if (r.status !== 200) return;
    for (const u of r.corpo.usuarios) {
      selectUsuario.append(el('option', { atributos: { value: String(u.id) } }, u.ativo ? u.nome : `${u.nome} (inativo)`));
    }
  } catch (erro) {
    if (erro instanceof SessaoEncerrada) throw erro;
    // Sem a lista, o filtro fica só com "Todos" e o log continua utilizável.
  }
}

preencherUsuarios()
  .then(() => iniciarListaFiltrada({ campos: ['evento', 'usuario'], endpoint: '/api/administracao/log', desenhar }).carregar())
  .catch(() => {});
