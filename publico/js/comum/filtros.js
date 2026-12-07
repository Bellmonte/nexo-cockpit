// Barra de filtros dos painéis (docs/design.md, seção 5.2). Aplica sozinha, 300 ms depois da última
// mudança; guarda o filtro na URL e numa cópia na sessão, para que recarregar, voltar no navegador
// e passar de um painel para o outro mantenham o filtro.
import { el, icone } from './dom.js';
import { formatarMes } from './formato.js';

const CHAVE_SESSAO = 'nexo.filtro.paineis';
const ESPERA_MS = 300;
export const PADRAO = Object.freeze({ periodo: 'todo', de: '', ate: '', regiao: '' });

function limpo(estado) {
  const e = { ...PADRAO, ...estado };
  if (e.periodo !== 'personalizado') {
    e.de = '';
    e.ate = '';
  }
  return e;
}

function lerDaUrl() {
  const p = new URLSearchParams(window.location.search);
  if (!['periodo', 'de', 'ate', 'regiao'].some((n) => p.has(n))) return null;
  return limpo({
    periodo: p.get('periodo') || 'todo',
    de: p.get('de') || '',
    ate: p.get('ate') || '',
    regiao: p.get('regiao') || '',
  });
}

function lerDaSessao() {
  try {
    const guardado = JSON.parse(window.sessionStorage.getItem(CHAVE_SESSAO) ?? 'null');
    return guardado && typeof guardado === 'object' ? limpo(guardado) : null;
  } catch {
    return null;
  }
}

// Parâmetros sem os valores padrão: "?periodo=12m&regiao=Sul".
export function paraParametros(estado) {
  const p = new URLSearchParams();
  if (estado.periodo !== 'todo') p.set('periodo', estado.periodo);
  if (estado.periodo === 'personalizado') {
    if (estado.de) p.set('de', estado.de);
    if (estado.ate) p.set('ate', estado.ate);
  }
  if (estado.regiao) p.set('regiao', estado.regiao);
  return p;
}

function ehPadrao(estado) {
  return estado.periodo === 'todo' && !estado.regiao;
}

function capitalizar(texto) {
  return texto.charAt(0).toLocaleUpperCase('pt-BR') + texto.slice(1);
}

// "Nov/2023 a out/2026, todas as regiões", a partir do intervalo que o servidor resolveu.
export function textoDoResumo({ de, ate, regiao }) {
  const periodo = de === ate ? formatarMes(de) : `${formatarMes(de)} a ${formatarMes(ate)}`;
  return `${capitalizar(periodo)}, ${regiao ? `região ${regiao}` : 'todas as regiões'}`;
}

function garantirOpcao(select, valor, rotulo) {
  if (!valor || [...select.options].some((o) => o.value === valor)) return;
  select.append(new Option(rotulo, valor));
}

export function iniciarFiltros({ aoMudar }) {
  const form = document.getElementById('filtros');
  const periodo = document.getElementById('filtro-periodo');
  const par = document.getElementById('filtro-personalizado');
  const de = document.getElementById('filtro-de');
  const ate = document.getElementById('filtro-ate');
  const erroAte = document.getElementById('erro-ate');
  const regiao = document.getElementById('filtro-regiao');
  const limpar = document.getElementById('filtro-limpar');
  const resumo = document.getElementById('resumo-filtro');

  let estado = lerDaUrl() ?? lerDaSessao() ?? { ...PADRAO };
  let resolvido = null;
  let espera = null;

  function guardar() {
    const parametros = paraParametros(estado).toString();
    const url = `${window.location.pathname}${parametros ? `?${parametros}` : ''}`;
    window.history.replaceState(null, '', url);
    try {
      window.sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(estado));
    } catch {
      // Sem armazenamento da sessão, o filtro continua valendo pela URL.
    }
  }

  function mostrarEstado() {
    garantirOpcao(periodo, estado.periodo, `Ano de ${estado.periodo}`);
    periodo.value = estado.periodo;
    garantirOpcao(de, estado.de, formatarMes(estado.de));
    garantirOpcao(ate, estado.ate, formatarMes(estado.ate));
    if (estado.de) de.value = estado.de;
    if (estado.ate) ate.value = estado.ate;
    garantirOpcao(regiao, estado.regiao, estado.regiao);
    regiao.value = estado.regiao;
    par.hidden = estado.periodo !== 'personalizado';
    // Controle fora do padrão ganha a marca visual, e o resumo escrito repete a informação.
    periodo.toggleAttribute('data-alterado', estado.periodo !== 'todo');
    regiao.toggleAttribute('data-alterado', Boolean(estado.regiao));
    if (ehPadrao(estado)) limpar.setAttribute('aria-disabled', 'true');
    else limpar.removeAttribute('aria-disabled');
  }

  function validar() {
    const invalido = estado.periodo === 'personalizado' && estado.de && estado.ate && estado.ate < estado.de;
    erroAte.hidden = !invalido;
    if (invalido) ate.setAttribute('aria-invalid', 'true');
    else ate.removeAttribute('aria-invalid');
    return !invalido;
  }

  function mudou({ imediato = false } = {}) {
    mostrarEstado();
    if (!validar()) {
      clearTimeout(espera);
      return;
    }
    guardar();
    clearTimeout(espera);
    if (imediato) aoMudar(estado);
    else espera = setTimeout(() => aoMudar(estado), ESPERA_MS);
  }

  periodo.addEventListener('change', () => {
    estado = limpo({ ...estado, periodo: periodo.value });
    if (estado.periodo === 'personalizado' && resolvido) {
      // Personalizado começa no intervalo que estava na tela.
      estado.de = resolvido.de;
      estado.ate = resolvido.ate;
    }
    mudou();
  });
  de.addEventListener('change', () => {
    estado = { ...estado, de: de.value };
    mudou();
  });
  ate.addEventListener('change', () => {
    estado = { ...estado, ate: ate.value };
    mudou();
  });
  regiao.addEventListener('change', () => {
    estado = { ...estado, regiao: regiao.value };
    mudou();
  });
  limpar.addEventListener('click', () => {
    if (limpar.getAttribute('aria-disabled') === 'true') return;
    estado = { ...PADRAO };
    mudou({ imediato: true });
  });
  form.addEventListener('submit', (evento) => evento.preventDefault());

  mostrarEstado();
  guardar();

  return {
    estado: () => estado,
    parametros: () => paraParametros(estado),
    limpar() {
      estado = { ...PADRAO };
      mudou({ imediato: true });
    },
    // Preenche anos, meses e regiões a partir da base, mantendo o que está escolhido.
    aplicarOpcoes(opcoes, filtro) {
      resolvido = filtro;
      const fixos = [...periodo.options].filter((o) => !/^\d{4}$/.test(o.value));
      const personalizado = fixos.find((o) => o.value === 'personalizado');
      periodo.replaceChildren(
        ...fixos.filter((o) => o !== personalizado),
        ...opcoes.anos.map((ano) => new Option(`Ano de ${ano}`, String(ano))),
        personalizado,
      );
      const meses = opcoes.meses.map((m) => [m, formatarMes(m)]);
      de.replaceChildren(...meses.map(([v, r]) => new Option(r, v)));
      ate.replaceChildren(...meses.map(([v, r]) => new Option(r, v)));
      regiao.replaceChildren(new Option('Todas as regiões', ''), ...opcoes.regioes.map((r) => new Option(r, r)));
      if (estado.periodo === 'personalizado') {
        estado = { ...estado, de: estado.de || filtro.de, ate: estado.ate || filtro.ate };
      } else {
        // Fora do personalizado, De e Até ficam prontos no intervalo da tela.
        de.value = filtro.de;
        ate.value = filtro.ate;
      }
      mostrarEstado();
      if (estado.periodo !== 'personalizado') {
        de.value = filtro.de;
        ate.value = filtro.ate;
      }
    },
    mostrarResumo(filtro, { atualizando = false } = {}) {
      const partes = [textoDoResumo(filtro)];
      if (atualizando) partes.push(' · ', el('span', { classe: 'atualizando' }, icone('carregando', 'icone-pequeno girando'), 'Atualizando'));
      resumo.replaceChildren(...partes);
    },
  };
}
