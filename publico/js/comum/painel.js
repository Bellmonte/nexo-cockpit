// Ciclo comum dos dois painéis: selo da base, filtros, busca no endpoint agregado e os estados de
// docs/design.md, seção 4 (carregando, vazio por filtro, sem base, erro geral e conteúdo). Depois
// da primeira carga, trocar filtro não volta ao esqueleto: o conteúdo fica e o resumo diz
// "Atualizando".
import { el } from './dom.js';
import { iniciarFiltros } from './filtros.js';
import { mostrarSeloDaBase } from './selo-base.js';

export function iniciarPainel({ endpoint, desenhar, desenharVazio }) {
  const conteudo = document.getElementById('painel-conteudo');
  const carregando = document.getElementById('painel-carregando');
  const faixaErro = document.getElementById('painel-erro');
  const semBase = document.getElementById('painel-sem-base');
  const semBaseTexto = document.getElementById('painel-sem-base-texto');
  const semBaseAcao = document.getElementById('painel-sem-base-acao');

  let controlador = null;
  let ultimoFiltro = null;
  let espera = null;

  mostrarSeloDaBase();
  const filtros = iniciarFiltros({ aoMudar: () => carregar() });

  function mostrarErroGeral() {
    if (ultimoFiltro) filtros.mostrarResumo(ultimoFiltro);
    faixaErro.hidden = false;
  }

  function mostrarSemBase(emAndamento) {
    conteudo.hidden = true;
    faixaErro.hidden = true;
    semBaseTexto.textContent = emAndamento
      ? 'A primeira carga está em andamento. Esta página atualiza sozinha.'
      : 'A base ainda não foi carregada.';
    semBaseAcao.hidden = document.body.dataset.perfil !== 'administrador';
    semBase.hidden = false;
    clearTimeout(espera);
    if (emAndamento) espera = setTimeout(carregar, 2000);
  }

  async function carregar() {
    controlador?.abort();
    controlador = new AbortController();
    const { signal } = controlador;
    if (ultimoFiltro) filtros.mostrarResumo(ultimoFiltro, { atualizando: true });
    const parametros = filtros.parametros().toString();

    let resposta;
    let corpo;
    try {
      resposta = await fetch(`${endpoint}${parametros ? `?${parametros}` : ''}`, {
        headers: { Accept: 'application/json' },
        signal,
      });
      if (resposta.status === 401) {
        window.location.assign('/entrada?motivo=sessao');
        return;
      }
      corpo = await resposta.json();
    } catch (erro) {
      if (erro.name === 'AbortError') return;
      mostrarErroGeral();
      return;
    }
    if (signal.aborted) return;

    if (resposta.status === 503 && corpo.codigo === 'sem_base') {
      mostrarSemBase(corpo.cargaEmAndamento === true);
      return;
    }
    if (resposta.status === 400) {
      // Filtro guardado que não vale para esta base: volta ao padrão, que sempre vale.
      const { periodo, regiao } = filtros.estado();
      if (periodo !== 'todo' || regiao) filtros.limpar();
      else mostrarErroGeral();
      return;
    }
    if (!resposta.ok) {
      mostrarErroGeral();
      return;
    }

    faixaErro.hidden = true;
    semBase.hidden = true;
    conteudo.hidden = false;
    filtros.aplicarOpcoes(corpo.opcoes, corpo.filtro);
    filtros.mostrarResumo(corpo.filtro);
    ultimoFiltro = corpo.filtro;
    if (corpo.vazio) desenharVazio(corpo);
    else desenhar(corpo);
    conteudo.removeAttribute('aria-busy');
    carregando.hidden = true;
  }

  faixaErro.querySelector('button')?.addEventListener('click', () => carregar());
  semBaseAcao.replaceChildren(el('a', { classe: 'botao botao-primario', atributos: { href: '/monitoramento' } }, 'Ir para o monitoramento'));
  carregar();

  return { recarregar: carregar, limparFiltros: () => filtros.limpar() };
}
