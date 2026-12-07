// Peças comuns às três abas da Administração (docs/design.md, seção 5.8): pedido à API com a saída
// para a entrada quando a sessão acaba, paginação "51 a 100 de 230" com página na URL e foco no
// título da lista, e a lista filtrada do log e dos feedbacks, com filtros na URL, espera de 300 ms,
// conferência de De e Até e "Limpar filtros". O estado de cada lista mora aqui uma vez, e cada aba
// só diz como desenhar o que chegou.

export const POR_PAGINA = 50;
const ESPERA_FILTRO_MS = 300;

export class SessaoEncerrada extends Error {}

// Devolve { status, corpo }. 401 leva para a entrada e interrompe quem chamou.
export async function pedirJson(caminho, { metodo = 'GET', corpo, cabecalhos = {}, signal } = {}) {
  const opcoes = { method: metodo, headers: { Accept: 'application/json', ...cabecalhos }, signal };
  if (corpo !== undefined) {
    opcoes.headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(corpo);
  }
  const resposta = await fetch(caminho, opcoes);
  if (resposta.status === 401) {
    window.location.assign('/entrada?motivo=sessao');
    throw new SessaoEncerrada();
  }
  const texto = await resposta.text();
  let dado = null;
  try {
    dado = texto ? JSON.parse(texto) : null;
  } catch {
    dado = null;
  }
  return { status: resposta.status, corpo: dado };
}

export function paginaDaUrl() {
  const n = Number.parseInt(new URLSearchParams(window.location.search).get('pagina') ?? '1', 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

// Paginação comum: esconde quando tudo cabe numa página e desabilita as pontas com aria-disabled.
export function criarPaginacao({ aoTrocar }) {
  const nav = document.getElementById('admin-paginacao');
  const faixa = document.getElementById('paginacao-faixa');
  const anterior = document.getElementById('pagina-anterior');
  const proxima = document.getElementById('pagina-proxima');
  let atual = { total: 0, limite: POR_PAGINA, deslocamento: 0 };

  anterior.addEventListener('click', () => {
    if (anterior.getAttribute('aria-disabled') === 'true') return;
    aoTrocar(Math.floor(atual.deslocamento / atual.limite));
  });
  proxima.addEventListener('click', () => {
    if (proxima.getAttribute('aria-disabled') === 'true') return;
    aoTrocar(Math.floor(atual.deslocamento / atual.limite) + 2);
  });

  return {
    mostrar({ total, limite, deslocamento }) {
      atual = { total, limite, deslocamento };
      if (total <= limite) {
        nav.hidden = true;
        return;
      }
      nav.hidden = false;
      const ate = Math.min(deslocamento + limite, total);
      faixa.textContent = `${deslocamento + 1} a ${ate} de ${total}`;
      anterior.setAttribute('aria-disabled', deslocamento <= 0 ? 'true' : 'false');
      proxima.setAttribute('aria-disabled', ate >= total ? 'true' : 'false');
    },
  };
}

// Dia local "2026-11-18" para o instante do começo dele; ate vira o começo do dia seguinte, porque
// a API trata o fim como exclusivo.
export function instanteDoDia(dia, { diaSeguinte = false } = {}) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia ?? '');
  if (!m) return null;
  const data = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (diaSeguinte ? 1 : 0));
  return Number.isNaN(data.getTime()) ? null : data.toISOString();
}

// Faixa de erro, bloco da lista e o título que recebe o foco ao paginar.
export function partesDaLista() {
  return {
    bloco: document.getElementById('admin-bloco'),
    titulo: document.getElementById('lista-titulo'),
    carregando: document.getElementById('lista-carregando'),
    faixaErro: document.getElementById('admin-erro'),
    tentar: document.getElementById('admin-tentar'),
  };
}

// Lista filtrada do log e dos feedbacks.
//   campos: nomes dos filtros além de De e Até, que são comuns
//   endpoint: caminho da API
//   desenhar(corpo, { filtrado }): desenha a resposta
export function iniciarListaFiltrada({ campos, endpoint, desenhar }) {
  const form = document.getElementById('filtros');
  const de = document.getElementById('filtro-de');
  const ate = document.getElementById('filtro-ate');
  const erroAte = document.getElementById('erro-ate');
  const limpar = document.getElementById('filtro-limpar');
  const vazioLimpar = document.getElementById('vazio-limpar');
  const { bloco, titulo, carregando, faixaErro, tentar } = partesDaLista();
  const todos = [...campos, 'de', 'ate'];
  const controles = Object.fromEntries(todos.map((nome) => [nome, form.elements.namedItem(nome)]));

  let pagina = paginaDaUrl();
  let controlador = null;
  let espera = null;
  let carregou = false;

  const paginacao = criarPaginacao({
    aoTrocar(nova) {
      pagina = nova;
      escreverUrl({ empilhar: true });
      carregar({ focarTitulo: true });
    },
  });

  function lerUrl() {
    const p = new URLSearchParams(window.location.search);
    for (const nome of todos) {
      const valor = p.get(nome) ?? '';
      const controle = controles[nome];
      // Valor da URL que o select não conhece volta ao padrão, em vez de virar filtro fantasma.
      controle.value = valor;
      if (controle.value !== valor) controle.value = '';
    }
    pagina = paginaDaUrl();
  }

  function filtroAtivo() {
    return todos.some((nome) => controles[nome].value !== '');
  }

  function escreverUrl({ empilhar = false } = {}) {
    const p = new URLSearchParams();
    for (const nome of todos) if (controles[nome].value) p.set(nome, controles[nome].value);
    if (pagina > 1) p.set('pagina', String(pagina));
    const busca = p.toString();
    const url = `${window.location.pathname}${busca ? `?${busca}` : ''}`;
    if (empilhar) window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
  }

  // De depois de Até é o único filtro que a tela recusa antes de perguntar ao servidor.
  function periodoValido() {
    const invalido = Boolean(de.value && ate.value && de.value > ate.value);
    erroAte.hidden = !invalido;
    if (invalido) ate.setAttribute('aria-invalid', 'true');
    else ate.removeAttribute('aria-invalid');
    return !invalido;
  }

  function mostrarLimpar() {
    limpar.setAttribute('aria-disabled', filtroAtivo() ? 'false' : 'true');
  }

  async function carregar({ focarTitulo = false } = {}) {
    if (!periodoValido()) return;
    controlador?.abort();
    controlador = new AbortController();
    const { signal } = controlador;
    const p = new URLSearchParams();
    for (const nome of campos) if (controles[nome].value) p.set(nome, controles[nome].value);
    const desde = instanteDoDia(de.value);
    const antes = instanteDoDia(ate.value, { diaSeguinte: true });
    if (desde) p.set('de', desde);
    if (antes) p.set('ate', antes);
    p.set('limite', String(POR_PAGINA));
    p.set('deslocamento', String((pagina - 1) * POR_PAGINA));
    bloco.setAttribute('aria-busy', 'true');

    let r;
    try {
      r = await pedirJson(`${endpoint}?${p}`, { signal });
    } catch (erro) {
      if (erro.name === 'AbortError' || erro instanceof SessaoEncerrada) return;
      r = { status: 0 };
    }
    if (signal.aborted) return;
    bloco.removeAttribute('aria-busy');
    carregando.hidden = true;
    if (r.status !== 200 || !r.corpo) {
      bloco.hidden = true;
      faixaErro.hidden = false;
      return;
    }
    faixaErro.hidden = true;
    bloco.hidden = false;
    carregou = true;
    // O servidor puxa a página para dentro do total; a URL acompanha.
    const paginaReal = Math.floor(r.corpo.deslocamento / r.corpo.limite) + 1;
    if (paginaReal !== pagina) {
      pagina = paginaReal;
      escreverUrl();
    }
    desenhar(r.corpo, { filtrado: filtroAtivo() });
    paginacao.mostrar(r.corpo);
    if (focarTitulo) titulo.focus();
  }

  // Trocar filtro volta à página 1 e aplica sozinho depois de 300 ms sem mudança.
  function aoMudarFiltro() {
    mostrarLimpar();
    clearTimeout(espera);
    if (!periodoValido()) return;
    espera = setTimeout(() => {
      pagina = 1;
      escreverUrl();
      carregar();
    }, ESPERA_FILTRO_MS);
  }

  function limparFiltros() {
    for (const nome of todos) controles[nome].value = '';
    periodoValido();
    mostrarLimpar();
    clearTimeout(espera);
    pagina = 1;
    escreverUrl();
    carregar({ focarTitulo: true });
  }

  form.addEventListener('input', aoMudarFiltro);
  form.addEventListener('change', aoMudarFiltro);
  form.addEventListener('submit', (evento) => evento.preventDefault());
  limpar.addEventListener('click', () => {
    if (limpar.getAttribute('aria-disabled') === 'true') return;
    limparFiltros();
  });
  vazioLimpar?.addEventListener('click', limparFiltros);
  tentar.addEventListener('click', () => {
    faixaErro.hidden = true;
    bloco.hidden = false;
    carregar({ focarTitulo: carregou });
  });
  window.addEventListener('popstate', () => {
    lerUrl();
    mostrarLimpar();
    carregar();
  });

  lerUrl();
  mostrarLimpar();
  return { carregar };
}
