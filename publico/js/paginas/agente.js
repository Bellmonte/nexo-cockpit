// Tela do agente (docs/design.md, seção 5.7; RF-23 a RF-31). A pergunta vai em POST e a resposta
// chega em SSE pelo fetch: o texto cresce num nó de texto só, sem redesenhar o resto da conversa, e
// o leitor de tela ouve a etapa e o fim, nunca trecho a trecho. O voto é otimista, com desfazer, e
// a conversa da sessão é remontada ao recarregar a página.
import { avisar } from '../comum/aviso.js';
import { el, icone } from '../comum/dom.js';
import { formatarData, moedaCompleta } from '../comum/formato.js';
import { descrever, etiqueta } from '../comum/selo-base.js';
import { IDIOMA, juntarTexto, mensagemDeErroDeVoz, reconhecimentoDisponivel, transcricaoDoEvento } from '../comum/voz.js';

const LIMITE = 1000;
const CONTADOR_A_PARTIR = 900;
const LINHAS_MAXIMAS = 5;

const ETAPAS = Object.freeze({
  lendo: 'Lendo a pergunta',
  escrevendo: 'Escrevendo a resposta',
});

// Mensagens por classe de erro (docs/design.md, 5.7). Classe sem texto próprio usa a do servidor.
const ERROS = Object.freeze({
  limite: { texto: 'O provedor recusou por excesso de pedidos. Espere um minuto e reenvie.', reenviar: true },
  chave: { texto: 'A chave configurada foi recusada pelo provedor. Confira LLM_CHAVE no arquivo .env e reinicie o portal.', reenviar: false },
  tempo: { texto: 'O provedor demorou demais para responder.', reenviar: true },
  conexao: { texto: 'A conexão com o servidor caiu.', reenviar: true },
  servidor: { texto: 'O servidor do portal não respondeu.', reenviar: true },
  em_andamento: { texto: 'Já há uma pergunta em andamento nesta sessão, talvez em outra aba. Espere ela terminar e reenvie.', reenviar: true },
  cancelada: { texto: 'Você parou a resposta.', reenviar: true },
});

const raiz = document.getElementById('agente');
const contexto = document.getElementById('agente-contexto');
const semChave = document.getElementById('agente-sem-chave');
const faixaErro = document.getElementById('agente-erro');
const conversa = document.getElementById('agente-conversa');
const inicio = document.getElementById('conversa-inicio');
const lista = document.getElementById('mensagens');
const anuncio = document.getElementById('agente-anuncio');
const caixa = document.getElementById('agente-caixa');
const form = document.getElementById('form-pergunta');
const campo = document.getElementById('pergunta');
const botao = document.getElementById('enviar');
const botaoVoz = document.getElementById('falar');
const dica = document.getElementById('caixa-dica');
const contador = document.getElementById('caixa-contador');
const irAoFim = document.getElementById('ir-ao-fim');
const novaConversa = document.getElementById('nova-conversa');
const dialogoNova = document.getElementById('dialogo-nova');

const estado = { modelo: null, dataCorte: null, emAndamento: false, controle: null, seguirFim: true };

class SessaoEncerrada extends Error {}

function irParaEntrada() {
  window.location.assign('/entrada?motivo=sessao');
}

async function pedirJson(url, opcoes = {}) {
  const resposta = await fetch(url, { cache: 'no-store', ...opcoes, headers: { Accept: 'application/json', ...(opcoes.headers ?? {}) } });
  if (resposta.status === 401) throw new SessaoEncerrada();
  const corpo = resposta.status === 204 ? null : await resposta.json().catch(() => null);
  return { status: resposta.status, ok: resposta.ok, corpo };
}

function anunciar(texto) {
  anuncio.textContent = '';
  // Troca em dois tempos para o leitor de tela anunciar mesmo quando o texto se repete.
  requestAnimationFrame(() => {
    anuncio.textContent = texto;
  });
}

// ---- Formato das linhas retornadas (docs/design.md, seção 8) ----

const NB = ' ';
const inteiros = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const decimais = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const umaCasa = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const DINHEIRO = /receita|margem(?!_?pct)|custo|desconto(?!_?pct)|valor|preco|faturamento|ticket/i;
const CODIGO = /(^|_)(id|ano|mes|trimestre|codigo)$/i;
const PERCENTUAL = /pct|percentual|participacao|peso_mercado/i;

function casasDoDecimal(tipo) {
  const m = /DECIMAL\(\d+,(\d+)\)/i.exec(tipo);
  return m ? Number(m[1]) : 2;
}

function formatarCelula(valor, tipo = '', coluna = '') {
  if (valor === null || valor === undefined || valor === '') return { texto: '-', numero: false };
  const t = String(tipo).toUpperCase();
  if (t === 'DATE') return { texto: formatarData(valor), numero: false };
  if (t.startsWith('TIMESTAMP')) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(valor));
    return { texto: m ? `${m[3]}/${m[2]}/${m[1]} às ${m[4]}:${m[5]}` : String(valor), numero: false };
  }
  if (t === 'BOOLEAN') return { texto: valor ? 'sim' : 'não', numero: false };
  if (t.startsWith('DECIMAL')) {
    if (PERCENTUAL.test(coluna)) return { texto: `${umaCasa.format(Number(valor) * 100)}%`, numero: true };
    if (DINHEIRO.test(coluna)) return { texto: moedaCompleta(valor), numero: true };
    const casas = casasDoDecimal(t);
    const fmt = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
    return { texto: fmt.format(Number(valor)), numero: true };
  }
  if (/^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT)$/.test(t)) {
    if (CODIGO.test(coluna)) return { texto: String(valor), numero: true };
    return { texto: inteiros.format(Number(valor)), numero: true };
  }
  if (t === 'DOUBLE' || t === 'FLOAT') {
    if (PERCENTUAL.test(coluna)) return { texto: `${umaCasa.format(Number(valor) * 100)}%`, numero: true };
    if (DINHEIRO.test(coluna)) return { texto: moedaCompleta(valor), numero: true };
    return { texto: decimais.format(Number(valor)), numero: true };
  }
  return { texto: typeof valor === 'object' ? JSON.stringify(valor) : String(valor), numero: false };
}

function tabelaDeLinhas(consulta, rotulo) {
  const cabeca = el('tr', {}, ...consulta.colunas.map((c, i) => {
    const numero = /INT|DECIMAL|DOUBLE|FLOAT/i.test(consulta.tipos?.[i] ?? '');
    return el('th', { classe: numero ? 'num' : undefined, atributos: { scope: 'col' } }, c);
  }));
  const corpo = consulta.linhas.map((linha) =>
    el('tr', {}, ...linha.map((valor, i) => {
      const { texto, numero } = formatarCelula(valor, consulta.tipos?.[i], consulta.colunas[i]);
      return el('td', { classe: numero ? 'num' : undefined }, texto);
    })),
  );
  const tabela = el('table', { classe: 'tabela' }, el('caption', { classe: 'so-leitor' }, rotulo), el('thead', {}, cabeca), el('tbody', {}, ...corpo));
  return el('div', { classe: 'linhas-rolagem', atributos: { tabindex: '0', role: 'region', 'aria-label': rotulo } }, tabela);
}

function detalhesDaConsulta(consulta, indice, total) {
  const sufixo = total > 1 ? ` (${indice + 1} de ${total})` : '';
  const copiar = el('button', { classe: 'copiar-sql', atributos: { type: 'button' } }, icone('copiar', 'icone-pequeno'), el('span', {}, 'Copiar SQL'));
  copiar.addEventListener('click', async () => {
    const rotulo = copiar.querySelector('span');
    try {
      await navigator.clipboard.writeText(consulta.sql);
      rotulo.textContent = 'Copiada';
      setTimeout(() => {
        rotulo.textContent = 'Copiar SQL';
      }, 2000);
    } catch {
      avisar('Não foi possível copiar a consulta.', { tipo: 'erro' });
    }
  });
  const sql = el('details', { classe: 'detalhe' }, el('summary', {}, `Ver a consulta SQL${sufixo}`), el('div', { classe: 'sql-bloco' }, copiar, el('pre', { classe: 'sql' }, el('code', {}, consulta.sql))));
  const n = consulta.linhas.length;
  const rotuloLinhas = `Linhas retornadas pela consulta${sufixo}`;
  const conteudoLinhas = [el('summary', {}, `Ver as linhas retornadas (${n})${sufixo}`)];
  if (consulta.truncado) {
    conteudoLinhas.push(el('p', { classe: 'aviso aviso-atencao linhas-aviso' }, icone('alerta', 'icone-pequeno'), el('span', {}, 'Mostrando as primeiras 200 linhas. A consulta trouxe mais que isso.')));
  }
  conteudoLinhas.push(n ? tabelaDeLinhas(consulta, rotuloLinhas) : el('p', { classe: 'linhas-vazias' }, 'A consulta não trouxe nenhuma linha.'));
  return [sql, el('details', { classe: 'detalhe' }, ...conteudoLinhas)];
}

// ---- Voto (RF-31, RNF-15) ----

function avaliacao(respostaId, votoInicial) {
  let atual = votoInicial;
  let fila = Promise.resolve();
  const util = el('button', { classe: 'botao-voto', atributos: { type: 'button', 'data-voto': 'util', 'aria-pressed': 'false' } }, icone('polegar-cima', 'icone-pequeno'), el('span', {}, 'Útil'));
  const naoUtil = el('button', { classe: 'botao-voto', atributos: { type: 'button', 'data-voto': 'nao_util', 'aria-pressed': 'false' } }, icone('polegar-baixo', 'icone-pequeno'), el('span', {}, 'Não útil'));

  const mostrar = (voto) => {
    util.setAttribute('aria-pressed', String(voto === 'util'));
    naoUtil.setAttribute('aria-pressed', String(voto === 'nao_util'));
  };

  const enviarAoServidor = (voto) => {
    const url = `/api/agente/respostas/${encodeURIComponent(respostaId)}/voto`;
    return voto === null
      ? pedirJson(url, { method: 'DELETE' })
      : pedirJson(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voto }) });
  };

  // Marca na hora, confirma no servidor depois; os pedidos saem em fila, na ordem dos toques.
  function mudar(novo, { comDesfazer = true } = {}) {
    const anterior = atual;
    atual = novo;
    mostrar(novo);
    fila = fila.then(async () => {
      try {
        const r = await enviarAoServidor(novo);
        if (!r.ok) throw new Error(`status ${r.status}`);
        if (!comDesfazer) return;
        avisar(novo === null ? 'Avaliação removida.' : 'Avaliação registrada.', {
          acao: { rotulo: 'Desfazer', aoTocar: () => mudar(anterior, { comDesfazer: false }) },
        });
      } catch (erro) {
        if (erro instanceof SessaoEncerrada) return irParaEntrada();
        atual = anterior;
        mostrar(anterior);
        avisar('Não foi possível registrar a avaliação.', { tipo: 'erro' });
      }
      return undefined;
    });
  }

  for (const b of [util, naoUtil]) {
    b.addEventListener('click', () => {
      const escolhido = b.dataset.voto;
      mudar(atual === escolhido ? null : escolhido);
    });
  }
  mostrar(atual);
  return el('div', { classe: 'avaliacao', atributos: { role: 'group', 'aria-label': 'Avaliação da resposta' } }, el('p', {}, 'Esta resposta ajudou?'), el('div', { classe: 'avaliacao-botoes' }, util, naoUtil));
}

// ---- Mensagens ----

function itemPergunta(texto) {
  return el('li', { classe: 'mensagem mensagem-pergunta' }, el('p', { classe: 'balao' }, texto));
}

function cabecaDaResposta(modelo) {
  return el('div', { classe: 'resposta-cabeca' }, el('strong', {}, 'Nexo'), el('span', { classe: 'etiqueta etiqueta-neutra' }, `Gerada por IA · ${modelo ?? 'modelo'}`));
}

function linhaDeCorte(dataCorte) {
  return dataCorte ? el('p', { classe: 'resposta-corte' }, `Base com data de corte ${formatarData(dataCorte)}`) : null;
}

// Resposta já terminada, ao remontar a conversa.
function itemRespostaPronta(m) {
  const consultas = m.consultas ?? [];
  return el(
    'li',
    { classe: 'mensagem mensagem-resposta' },
    cabecaDaResposta(m.modelo),
    el('p', { classe: 'resposta-texto' }, m.resposta),
    consultas.length ? el('div', { classe: 'resposta-detalhes' }, ...consultas.flatMap((c, i) => detalhesDaConsulta(c, i, consultas.length))) : null,
    linhaDeCorte(m.dataCorte),
    avaliacao(m.respostaId, m.voto ?? null),
  );
}

// Resposta em andamento: devolve o item e as funções que o atualizam.
function itemRespostaNova() {
  const texto = document.createTextNode('');
  const etapaTexto = el('span', {}, ETAPAS.lendo);
  const etapa = el('p', { classe: 'resposta-etapa' }, icone('carregando', 'icone-pequeno girando'), etapaTexto);
  const corpo = el('p', { classe: 'resposta-texto', atributos: { hidden: '' } }, texto);
  const item = el('li', { classe: 'mensagem mensagem-resposta', atributos: { 'aria-busy': 'true' } }, cabecaDaResposta(estado.modelo), etapa, corpo);
  return {
    item,
    texto: () => texto.data,
    etapa(rotulo) {
      etapaTexto.textContent = rotulo;
    },
    acrescentar(trecho) {
      if (!etapa.hidden) {
        etapa.hidden = true;
        corpo.hidden = false;
      }
      texto.appendData(trecho);
    },
    concluir(fim) {
      etapa.hidden = true;
      corpo.hidden = false;
      if (!texto.data && fim.resposta) texto.data = fim.resposta;
      item.setAttribute('aria-busy', 'false');
      const consultas = fim.consultas ?? [];
      if (consultas.length) item.append(el('div', { classe: 'resposta-detalhes' }, ...consultas.flatMap((c, i) => detalhesDaConsulta(c, i, consultas.length))));
      const corte = linhaDeCorte(fim.dataCorte);
      if (corte) item.append(corte);
      item.append(avaliacao(fim.respostaId, null));
      item.querySelector('.etiqueta').textContent = `Gerada por IA · ${fim.modelo}`;
    },
    falhar({ texto: mensagem, reenviar }, aoReenviar) {
      etapa.hidden = true;
      item.setAttribute('aria-busy', 'false');
      if (texto.data) {
        corpo.hidden = false;
        item.append(el('p', { classe: 'resposta-interrompida' }, icone('alerta', 'icone-pequeno'), el('span', {}, 'Resposta interrompida')));
      }
      const caixaErro = el('div', { classe: 'aviso aviso-erro resposta-erro', atributos: { role: 'alert' } }, icone('erro', 'icone-pequeno'), el('p', {}, mensagem));
      if (reenviar) {
        const b = el('button', { classe: 'botao botao-secundario', atributos: { type: 'button' } }, 'Reenviar pergunta');
        b.addEventListener('click', aoReenviar);
        caixaErro.append(b);
      }
      item.append(caixaErro);
    },
  };
}

// ---- Rolagem ----

function pertoDoFim() {
  return conversa.scrollHeight - conversa.scrollTop - conversa.clientHeight < 48;
}

function acompanhar() {
  if (estado.seguirFim) conversa.scrollTop = conversa.scrollHeight;
  else if (estado.emAndamento) irAoFim.hidden = false;
}

conversa.addEventListener('scroll', () => {
  estado.seguirFim = pertoDoFim();
  if (estado.seguirFim) irAoFim.hidden = true;
});

irAoFim.addEventListener('click', () => {
  estado.seguirFim = true;
  irAoFim.hidden = true;
  conversa.scrollTop = conversa.scrollHeight;
  campo.focus();
});

// ---- Envio e transmissão ----

async function* eventosDoSse(resposta) {
  const leitor = resposta.body.getReader();
  const decodificador = new TextDecoder();
  let resto = '';
  for (;;) {
    const { value, done } = await leitor.read();
    if (done) break;
    resto += decodificador.decode(value, { stream: true });
    let fim = resto.indexOf('\n\n');
    while (fim >= 0) {
      const bloco = resto.slice(0, fim);
      resto = resto.slice(fim + 2);
      fim = resto.indexOf('\n\n');
      if (!bloco || bloco.startsWith(':')) continue;
      let evento = 'message';
      let dados = '';
      for (const linha of bloco.split('\n')) {
        if (linha.startsWith('event: ')) evento = linha.slice(7);
        else if (linha.startsWith('data: ')) dados += linha.slice(6);
      }
      yield { evento, dados: dados ? JSON.parse(dados) : null };
    }
  }
}

function modoEmAndamento(ligado) {
  estado.emAndamento = ligado;
  campo.readOnly = ligado;
  campo.setAttribute('aria-readonly', String(ligado));
  botao.classList.toggle('botao-primario', !ligado);
  botao.classList.toggle('botao-secundario', ligado);
  botao.replaceChildren(icone(ligado ? 'parar' : 'enviar', 'icone-pequeno'), el('span', {}, ligado ? 'Parar' : 'Enviar'));
  botao.type = ligado ? 'button' : 'submit';
  // Pergunta enviada com o ditado aberto: descarta o resto da fala, para ela não voltar à caixa limpa.
  if (ligado) voz.ativo?.abort();
  botaoVoz.disabled = ligado;
  atualizarBotao();
}

function atualizarBotao() {
  const vazia = !campo.value.trim();
  botao.setAttribute('aria-disabled', String(!estado.emAndamento && (vazia || campo.disabled)));
}

function ajustarAltura() {
  campo.style.height = 'auto';
  const linha = parseFloat(getComputedStyle(campo).lineHeight) || 24;
  const extra = campo.offsetHeight - campo.clientHeight;
  campo.style.height = `${Math.min(campo.scrollHeight, linha * LINHAS_MAXIMAS + 16) + extra}px`;
}

function atualizarContador() {
  const n = campo.value.length;
  contador.textContent = n >= CONTADOR_A_PARTIR ? `${n} de ${LIMITE} caracteres` : '';
}

function mostrarConversa(temMensagens) {
  inicio.hidden = temMensagens;
  novaConversa.hidden = !lista.querySelector('.avaliacao');
}

async function perguntar(pergunta, itemExistente = null) {
  if (estado.emAndamento) return;
  modoEmAndamento(true);
  inicio.hidden = true;
  if (!itemExistente) lista.append(itemPergunta(pergunta));
  const resposta = itemRespostaNova();
  if (itemExistente) itemExistente.replaceWith(resposta.item);
  else lista.append(resposta.item);
  estado.seguirFim = true;
  acompanhar();
  anunciar(ETAPAS.lendo);

  const controle = new AbortController();
  estado.controle = controle;
  let terminou = false;
  const reenviar = () => perguntar(pergunta, resposta.item);
  try {
    const r = await fetch('/api/agente/perguntar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ pergunta }),
      signal: controle.signal,
      cache: 'no-store',
    });
    if (r.status === 401) return irParaEntrada();
    if (!r.ok) {
      const corpo = await r.json().catch(() => null);
      terminou = true;
      if (r.status === 503 && corpo?.codigo === 'nao_configurado') {
        resposta.item.previousElementSibling?.remove();
        resposta.item.remove();
        mostrarSemChave();
        return undefined;
      }
      if (r.status === 409) resposta.falhar(ERROS.em_andamento, reenviar);
      else if (r.status === 400) resposta.falhar({ texto: corpo?.erro ?? 'A pergunta não pôde ser enviada.', reenviar: false }, reenviar);
      else resposta.falhar(ERROS.servidor, reenviar);
      anunciar('A resposta não pôde ser gerada.');
      return undefined;
    }
    for await (const { evento, dados } of eventosDoSse(r)) {
      if (evento === 'token') {
        resposta.acrescentar(dados.texto);
        acompanhar();
      } else if (evento === 'ferramenta') {
        resposta.etapa(dados.etapa);
        anunciar(dados.etapa);
      } else if (evento === 'resultado') {
        resposta.etapa(ETAPAS.escrevendo);
      } else if (evento === 'fim') {
        terminou = true;
        resposta.concluir(dados);
        acompanhar();
        anunciar('Resposta concluída.');
      } else if (evento === 'erro') {
        terminou = true;
        resposta.falhar(ERROS[dados.classe] ?? { texto: dados.mensagem, reenviar: dados.podeReenviar !== false }, reenviar);
        anunciar('A resposta não pôde ser concluída.');
      }
    }
    if (!terminou) {
      terminou = true;
      resposta.falhar(resposta.texto() ? ERROS.conexao : ERROS.servidor, reenviar);
      anunciar('A resposta não pôde ser concluída.');
    }
  } catch (erro) {
    if (!terminou) {
      terminou = true;
      if (erro?.name === 'AbortError') {
        resposta.falhar(ERROS.cancelada, reenviar);
        anunciar('Resposta interrompida.');
      } else {
        resposta.falhar(resposta.texto() ? ERROS.conexao : ERROS.servidor, reenviar);
        anunciar('A resposta não pôde ser concluída.');
      }
    }
  } finally {
    estado.controle = null;
    modoEmAndamento(false);
    irAoFim.hidden = true;
    mostrarConversa(true);
    acompanhar();
    // Foco previsível: volta para a caixa, pronta para a próxima pergunta.
    if (!caixa.hidden) campo.focus();
  }
  return undefined;
}

form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  if (estado.emAndamento || campo.disabled) return;
  const pergunta = campo.value.trim();
  if (!pergunta) return;
  campo.value = '';
  ajustarAltura();
  atualizarContador();
  atualizarBotao();
  perguntar(pergunta);
});

botao.addEventListener('click', (ev) => {
  if (!estado.emAndamento) return;
  ev.preventDefault();
  estado.controle?.abort();
});

campo.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
    ev.preventDefault();
    form.requestSubmit();
  }
});

campo.addEventListener('input', () => {
  ajustarAltura();
  atualizarContador();
  atualizarBotao();
});

for (const b of document.querySelectorAll('[data-exemplo]')) {
  b.addEventListener('click', () => perguntar(b.textContent.trim()));
}

// ---- Ditado por voz (README, "Ditado por voz") ----
// O navegador transcreve e o texto cai na caixa. Nada é enviado sozinho: a pessoa revisa e envia.

const DICA_PADRAO = dica.textContent;
const Reconhecimento = reconhecimentoDisponivel(window);
const voz = { ativo: null, base: '' };

function marcarOuvindo(ouvindo) {
  botaoVoz.setAttribute('aria-pressed', String(ouvindo));
  botaoVoz.setAttribute('aria-label', ouvindo ? 'Parar o ditado' : 'Ditar a pergunta');
  botaoVoz.title = ouvindo ? 'Parar o ditado' : 'Ditar a pergunta';
  botaoVoz.classList.toggle('ouvindo', ouvindo);
  dica.textContent = ouvindo ? 'Ouvindo… fale a pergunta. Esc ou o microfone param.' : DICA_PADRAO;
}

function pararDitado() {
  voz.ativo?.stop();
}

function iniciarDitado() {
  if (voz.ativo || estado.emAndamento || campo.disabled) return;
  const r = new Reconhecimento();
  r.lang = IDIOMA;
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  voz.ativo = r;
  voz.base = campo.value;
  let erro = null;
  r.addEventListener('result', (ev) => {
    if (estado.emAndamento) return;
    campo.value = juntarTexto(voz.base, transcricaoDoEvento(ev), LIMITE);
    ajustarAltura();
    atualizarContador();
    atualizarBotao();
  });
  r.addEventListener('error', (ev) => {
    erro = mensagemDeErroDeVoz(ev.error);
  });
  r.addEventListener('end', () => {
    voz.ativo = null;
    marcarOuvindo(false);
    if (erro) {
      avisar(erro, { tipo: 'erro' });
      anunciar(erro);
    } else if (campo.value.trim() && campo.value !== voz.base) {
      anunciar('Pergunta ditada. Revise e envie.');
    }
    if (estado.emAndamento) return;
    campo.focus();
    campo.setSelectionRange(campo.value.length, campo.value.length);
  });
  try {
    r.start();
    marcarOuvindo(true);
    anunciar('Ouvindo.');
  } catch {
    voz.ativo = null;
    marcarOuvindo(false);
  }
}

if (Reconhecimento) {
  botaoVoz.hidden = false;
  botaoVoz.addEventListener('click', () => (voz.ativo ? pararDitado() : iniciarDitado()));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && voz.ativo) {
      ev.preventDefault();
      pararDitado();
    }
  });
}

// ---- Nova conversa ----

novaConversa.addEventListener('click', () => dialogoNova.showModal());

document.getElementById('dialogo-nova-confirmar').addEventListener('click', async () => {
  try {
    const r = await pedirJson('/api/agente/conversa', { method: 'DELETE' });
    if (r.status === 409) {
      dialogoNova.close();
      avisar('Espere a resposta em andamento terminar.', { tipo: 'erro' });
      return;
    }
    if (!r.ok) throw new Error(`status ${r.status}`);
    dialogoNova.close();
    lista.replaceChildren();
    mostrarConversa(false);
    anunciar('Conversa apagada. Comece uma nova.');
    campo.focus();
  } catch (erro) {
    if (erro instanceof SessaoEncerrada) return irParaEntrada();
    dialogoNova.close();
    avisar('Não foi possível apagar a conversa.', { tipo: 'erro' });
  }
  return undefined;
});

// ---- Carga inicial ----

function mostrarSemChave() {
  raiz.dataset.estado = 'sem-chave';
  semChave.hidden = false;
  conversa.hidden = true;
  caixa.hidden = true;
  contexto.replaceChildren('O agente ainda não está ligado neste portal.');
}

function mostrarContexto(saude) {
  const partes = [];
  const corte = saude?.base?.dataCorte;
  partes.push(corte ? `Responde pela base com data de corte ${formatarData(corte)} · modelo ` : 'Base ainda não carregada · modelo ');
  const linha = el('span', {}, ...partes, el('code', {}, estado.modelo ?? '-'));
  const situacao = saude?.situacao;
  contexto.replaceChildren(linha);
  if (situacao && situacao !== 'em_dia') contexto.append(' ', etiqueta(descrever(saude)));
}

async function carregar() {
  faixaErro.hidden = true;
  try {
    const [estadoAgente, saude] = await Promise.all([
      pedirJson('/api/agente/estado'),
      pedirJson('/api/saude').catch(() => ({ corpo: null })),
    ]);
    if (!estadoAgente.ok) throw new Error(`status ${estadoAgente.status}`);
    if (!estadoAgente.corpo.configurado) {
      mostrarSemChave();
      return;
    }
    estado.modelo = estadoAgente.corpo.modelo;
    estado.dataCorte = saude.corpo?.base?.dataCorte ?? null;
    mostrarContexto(saude.corpo);

    const historico = await pedirJson('/api/agente/conversa');
    if (!historico.ok) throw new Error(`status ${historico.status}`);
    const mensagens = historico.corpo.mensagens ?? [];
    lista.replaceChildren(...mensagens.flatMap((m) => [itemPergunta(m.pergunta), itemRespostaPronta(m)]));
    raiz.dataset.estado = mensagens.length ? 'conteudo' : 'vazio';
    conversa.hidden = false;
    caixa.hidden = false;
    campo.disabled = false;
    mostrarConversa(mensagens.length > 0);
    atualizarBotao();
    conversa.scrollTop = conversa.scrollHeight;
  } catch (erro) {
    if (erro instanceof SessaoEncerrada) return irParaEntrada();
    raiz.dataset.estado = 'erro';
    faixaErro.hidden = false;
    contexto.replaceChildren('Não foi possível carregar o agente.');
  }
  return undefined;
}

document.getElementById('agente-tentar').addEventListener('click', () => carregar());
carregar();
