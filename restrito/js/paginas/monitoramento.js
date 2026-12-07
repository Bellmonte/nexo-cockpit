// Monitoramento (docs/design.md, seção 5.5), área de analista e administrador. Este arquivo não
// mora em publico/: o servidor só o entrega a quem tem o perfil. O botão "Atualizar agora" só é
// montado para quem o servidor diz que pode, e o servidor confere de novo no POST.
import { avisar } from '/js/comum/aviso.js';
import { el, icone } from '/js/comum/dom.js';
import { formatarData } from '/js/comum/formato.js';
import { mostrarSeloDaBase } from '/js/comum/selo-base.js';

const ESPERA_MS = 2000;

const conteudo = document.getElementById('monitor-conteudo');
const faixaErro = document.getElementById('monitor-erro');
const geradoEm = document.getElementById('gerado-em');
const etiquetaStatus = document.getElementById('status-etiqueta');
const explicacao = document.getElementById('status-explicacao');
const dataCorte = document.getElementById('status-data-corte');
const dadoUltima = document.getElementById('dado-ultima');
const linhaProxima = document.getElementById('linha-proxima');
const dadoProxima = document.getElementById('dado-proxima');
const dadoTolerancia = document.getElementById('dado-tolerancia');
const dadoModo = document.getElementById('dado-modo');
const acao = document.getElementById('acao-atualizar');
const corpoHistorico = document.querySelector('#tabela-historico tbody');

const GATILHOS = { subida: 'Subida', manual: 'Manual', agendada: 'Agendada', comando: 'Comando' };
const RESULTADOS = {
  dado_novo: { tipo: 'sucesso', icone: 'sucesso', texto: 'Dado novo' },
  sem_alteracao: { tipo: 'neutra', icone: 'informacao', texto: 'Sem alteração' },
  falha: { tipo: 'erro', icone: 'erro', texto: 'Falha' },
  em_andamento: { tipo: 'neutra', icone: 'carregando', texto: 'Em andamento', girando: true },
};

const doisDigitos = (n) => String(n).padStart(2, '0');

// "18/11/2026 às 06:12", no fuso deste computador.
function dataHora(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()} às ${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
}

function hora(iso) {
  const d = new Date(iso);
  return `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
}

function duracao(ms) {
  if (ms === null || ms === undefined) return '-';
  const segundos = Math.max(0, Math.round(ms / 1000));
  if (segundos < 60) return `${segundos} s`;
  const minutos = Math.floor(segundos / 60);
  const resto = segundos % 60;
  return resto ? `${minutos} min ${resto} s` : `${minutos} min`;
}

// "05:00 no seu horário (08:00 UTC)".
function tolerancia(utc) {
  if (!utc) return 'Não se aplica no modo snapshot';
  const [h, m] = utc.split(':').map(Number);
  const local = new Date();
  local.setUTCHours(h, m, 0, 0);
  return `${hora(local.toISOString())} no seu horário (${utc} UTC)`;
}

function etiqueta({ tipo, icone: nome, texto, girando }, classeExtra = '') {
  return el(
    'span',
    { classe: `etiqueta etiqueta-${tipo}${classeExtra}` },
    icone(nome, girando ? 'icone-pequeno girando' : 'icone-pequeno'),
    texto,
  );
}

// Etiqueta e linha de explicação do cartão, pela tabela de status do design.
function status(estado) {
  const corte = formatarData(estado.base?.dataCorte);
  switch (estado.situacao) {
    case 'atualizando':
    case 'carregando':
      return {
        etiqueta: { tipo: 'neutra', icone: 'carregando', texto: 'Atualizando a base', girando: true },
        texto: estado.cargaEmAndamento ? `Começou às ${hora(estado.cargaEmAndamento.inicio)}.` : '',
      };
    case 'em_dia':
      return { etiqueta: { tipo: 'sucesso', icone: 'sucesso', texto: 'Em dia' }, texto: 'A base tem os dados de hoje.' };
    case 'atrasada':
      return {
        etiqueta: { tipo: 'atencao', icone: 'alerta', texto: 'Atrasada' },
        texto: 'Passou da tolerância e a data de corte ainda é anterior a hoje.',
      };
    case 'falha':
      return {
        etiqueta: { tipo: 'erro', icone: 'erro', texto: 'Última tentativa falhou' },
        motivo: estado.ultimaFalha?.motivo,
        texto: `Os painéis seguem com a carga de ${corte}.`,
      };
    case 'offline':
      return {
        etiqueta: { tipo: 'atencao', icone: 'alerta', texto: 'Modo offline' },
        texto: 'Sem acesso ao feed. O portal usa a última carga válida.',
      };
    case 'demonstracao_data_fixa':
      return {
        etiqueta: { tipo: 'info', icone: 'informacao', texto: 'Base de demonstração, data fixa' },
        texto: 'Neste modo a data de corte é fixa e a base nunca fica atrasada.',
      };
    default:
      return {
        etiqueta: { tipo: 'erro', icone: 'erro', texto: 'Base indisponível' },
        texto: 'Nenhuma carga válida até agora.',
      };
  }
}

function desenharCartao(estado) {
  const s = status(estado);
  etiquetaStatus.replaceChildren(etiqueta(s.etiqueta, ' etiqueta-grande'));
  explicacao.replaceChildren(...(s.motivo ? [el('span', { classe: 'motivo' }, s.motivo)] : []), s.texto);
  dataCorte.textContent = formatarData(estado.base?.dataCorte);
  dadoUltima.textContent = dataHora(estado.ultimaBemSucedida?.fim);
  linhaProxima.hidden = estado.modo !== 'feed';
  if (estado.modo === 'feed') {
    const quando = dataHora(estado.proximaVerificacao);
    dadoProxima.textContent = estado.repeticaoPendente && estado.proximaVerificacao ? `${quando}, nova tentativa depois de divergência` : quando;
  }
  dadoTolerancia.textContent = tolerancia(estado.toleranciaUtc);
  dadoModo.textContent = estado.modo === 'feed' ? 'Feed diário do gerador' : 'Snapshot de demonstração';
  geradoEm.textContent = `Gerado em ${dataHora(estado.geradoEm)}`;
}

function linhaDoHistorico(execucao) {
  const resultado = RESULTADOS[execucao.resultado] ?? RESULTADOS.falha;
  const celulaResultado = el('td', {}, etiqueta(resultado));
  if (execucao.motivo) celulaResultado.append(el('span', { classe: 'motivo-linha' }, execucao.motivo));
  return el(
    'tr',
    {},
    el('td', {}, dataHora(execucao.inicio)),
    el('td', { classe: 'col-opcional' }, dataHora(execucao.fim)),
    el('td', { classe: 'num col-opcional' }, duracao(execucao.duracaoMs)),
    el('td', { classe: 'col-opcional' }, GATILHOS[execucao.gatilho] ?? execucao.gatilho),
    celulaResultado,
    el('td', {}, formatarData(execucao.dataCorte)),
  );
}

function desenharHistorico(historico) {
  if (historico.length === 0) {
    corpoHistorico.replaceChildren(
      el(
        'tr',
        { classe: 'historico-vazio' },
        el('td', { atributos: { colspan: '6' } }, 'Nenhuma carga registrada ainda. A primeira roda quando o portal sobe.'),
      ),
    );
    return;
  }
  corpoHistorico.replaceChildren(...historico.map(linhaDoHistorico));
}

// Botão "Atualizar agora". Durante a carga ele fica com aria-disabled, e não com disabled, para o
// foco de quem tocou continuar nele.
let botao = null;
function desenharBotao(estado) {
  if (!estado.podeAtualizar) {
    acao.hidden = true;
    return;
  }
  if (!botao) {
    botao = el('button', { classe: 'botao botao-primario', atributos: { type: 'button' } });
    botao.addEventListener('click', atualizarAgora);
    acao.replaceChildren(botao);
    acao.hidden = false;
  }
  const rodando = Boolean(estado.cargaEmAndamento);
  botao.replaceChildren(
    icone(rodando ? 'carregando' : 'atualizar', rodando ? 'icone-pequeno girando' : 'icone-pequeno'),
    rodando ? 'Atualizando' : 'Atualizar agora',
  );
  if (rodando) botao.setAttribute('aria-disabled', 'true');
  else botao.removeAttribute('aria-disabled');
}

let espera = null;
let acompanhando = false;

async function lerEstado() {
  const resposta = await fetch('/api/monitoramento/estado', { headers: { Accept: 'application/json' } });
  if (resposta.status === 401) {
    window.location.assign('/entrada?motivo=sessao');
    return null;
  }
  if (!resposta.ok) throw new Error(`estado respondeu ${resposta.status}`);
  return resposta.json();
}

// Fim de uma carga acompanhada: o aviso flutuante diz o desfecho; na falha, o cartão já mostra.
function anunciarFim(estado) {
  const ultima = estado.historico[0];
  if (!ultima) return;
  if (ultima.resultado === 'dado_novo') avisar(`Carga concluída: dados até ${formatarData(ultima.dataCorte)}`);
  else if (ultima.resultado === 'sem_alteracao') avisar('Carga concluída: nada mudou desde a última');
}

async function carregar() {
  clearTimeout(espera);
  let estado;
  try {
    estado = await lerEstado();
  } catch {
    faixaErro.hidden = false;
    return;
  }
  if (!estado) return;
  faixaErro.hidden = true;
  desenharCartao(estado);
  desenharHistorico(estado.historico);
  desenharBotao(estado);
  conteudo.removeAttribute('aria-busy');

  if (estado.cargaEmAndamento) {
    acompanhando = true;
    espera = setTimeout(carregar, ESPERA_MS);
  } else if (acompanhando) {
    acompanhando = false;
    anunciarFim(estado);
    mostrarSeloDaBase();
  }
}

async function atualizarAgora() {
  if (botao.getAttribute('aria-disabled') === 'true') return;
  botao.setAttribute('aria-disabled', 'true');
  botao.replaceChildren(icone('carregando', 'icone-pequeno girando'), 'Atualizando');
  try {
    const resposta = await fetch('/api/monitoramento/atualizar', { method: 'POST', headers: { Accept: 'application/json' } });
    if (resposta.status === 401) {
      window.location.assign('/entrada?motivo=sessao');
      return;
    }
    if (!resposta.ok) throw new Error(`atualizar respondeu ${resposta.status}`);
  } catch {
    avisar('Não foi possível iniciar a atualização.', { tipo: 'erro' });
    botao.removeAttribute('aria-disabled');
    botao.replaceChildren(icone('atualizar', 'icone-pequeno'), 'Atualizar agora');
    return;
  }
  acompanhando = true;
  mostrarSeloDaBase();
  carregar();
}

faixaErro.querySelector('button').addEventListener('click', () => carregar());
mostrarSeloDaBase();
carregar();
