// Selo da base (docs/design.md, seção 3.4): de qual base vêm os números, com a etiqueta de status
// e, quando a situação pede, a faixa de aviso no topo do conteúdo. Lê /api/saude.
import { el, icone } from './dom.js';
import { formatarData } from './formato.js';

const ORIGENS = Object.freeze({
  snapshot: 'snapshot',
  feed: 'feed',
  ultima_carga_valida: 'última carga válida',
});

// Perfis que leem o monitoramento recebem o atalho na faixa. O servidor continua decidindo o acesso.
const PERFIS_COM_MONITORAMENTO = new Set(['analista', 'administrador']);

// Etiqueta e faixa de cada situação da base (docs/design.md, seção 3.4). A situação vem pronta do
// servidor, que decide pelas mesmas regras do monitoramento.
export function descrever(saude) {
  const data = formatarData(saude?.base?.dataCorte);
  switch (saude?.situacao) {
    case 'atualizando':
    case 'carregando':
      return { tipo: 'neutra', icone: 'carregando', girando: true, texto: 'Atualizando a base' };
    case 'demonstracao_data_fixa':
      return { tipo: 'info', icone: 'informacao', texto: 'Base de demonstração, data fixa' };
    case 'em_dia':
      return { tipo: 'sucesso', icone: 'sucesso', texto: 'Em dia' };
    case 'atrasada':
      return {
        tipo: 'atencao',
        icone: 'alerta',
        texto: 'Atrasada',
        faixa: `A base está atrasada. A data de corte ainda é ${data}.`,
      };
    case 'falha':
      return {
        tipo: 'atencao',
        icone: 'alerta',
        texto: 'Usando a última carga válida',
        faixa: `A última atualização falhou. Os números vêm da carga de ${data}.`,
      };
    case 'offline':
      return {
        tipo: 'atencao',
        icone: 'alerta',
        texto: 'Modo offline',
        faixa: `Modo offline. Sem acesso ao feed, o portal usa a última carga válida, de ${data}.`,
      };
    default:
      return { tipo: 'erro', icone: 'erro', texto: 'Base indisponível' };
  }
}

function linhaDeOrigem(saude) {
  const base = saude?.base;
  if (base) return `Data de corte ${formatarData(base.dataCorte)} · origem: ${ORIGENS[base.origem] ?? base.origem}`;
  return saude?.cargaEmAndamento ? 'A primeira carga está em andamento.' : 'Nenhuma carga válida até agora.';
}

export function etiqueta({ tipo, icone: nomeIcone, girando, texto }) {
  return el('span', { classe: `etiqueta etiqueta-${tipo}` }, icone(nomeIcone, girando ? 'icone-pequeno girando' : 'icone-pequeno'), texto);
}

function mostrarFaixa(faixa, texto) {
  if (!faixa) return;
  if (!texto) {
    faixa.hidden = true;
    faixa.replaceChildren();
    return;
  }
  const conteudo = [texto];
  const naPropriaTela = window.location.pathname.startsWith('/monitoramento');
  if (PERFIS_COM_MONITORAMENTO.has(document.body.dataset.perfil) && !naPropriaTela) {
    conteudo.push(el('a', { atributos: { href: '/monitoramento' } }, 'Ver monitoramento'));
  }
  faixa.replaceChildren(
    el('div', { classe: 'aviso aviso-atencao' }, icone('alerta', 'icone-pequeno'), el('p', {}, ...conteudo)),
  );
  faixa.hidden = false;
}

export async function mostrarSeloDaBase(raiz = document) {
  const selo = raiz.querySelector('[data-selo-base]');
  const faixa = raiz.querySelector('[data-faixa-base]');
  if (!selo) return;

  let saude;
  try {
    const resposta = await fetch('/api/saude', { headers: { Accept: 'application/json' } });
    saude = await resposta.json();
  } catch {
    selo.replaceChildren(
      etiqueta({ tipo: 'erro', icone: 'erro', texto: 'Estado da base desconhecido' }),
      el('span', {}, 'Não foi possível consultar o servidor do portal.'),
    );
    mostrarFaixa(faixa, null);
    return;
  }

  const estado = descrever(saude);
  selo.replaceChildren(etiqueta(estado), el('span', {}, linhaDeOrigem(saude)));
  mostrarFaixa(faixa, estado.faixa);
  // Enquanto a carga roda, o selo se atualiza sozinho.
  if (saude.cargaEmAndamento) setTimeout(() => mostrarSeloDaBase(raiz), 2000);
}
