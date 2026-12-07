// Aviso flutuante (docs/design.md, seção 3.5). Escreve na região de status única da moldura, fica
// 6 segundos e pausa enquanto tem o foco ou o mouse em cima.
import { el, icone } from './dom.js';

const DURACAO_MS = 6000;
let espera = null;

export function avisar(texto, { tipo = 'sucesso' } = {}) {
  const regiao = document.getElementById('aviso-flutuante');
  if (!regiao) return;
  clearTimeout(espera);
  const nomeIcone = tipo === 'erro' ? 'erro' : 'sucesso';
  const caixa = el('div', { classe: `aviso aviso-${tipo}` }, icone(nomeIcone, 'icone-pequeno'), el('p', {}, texto));
  regiao.replaceChildren(caixa);

  let pausado = false;
  const armar = () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (!pausado) regiao.replaceChildren();
    }, DURACAO_MS);
  };
  const pausar = () => {
    pausado = true;
    clearTimeout(espera);
  };
  const retomar = () => {
    pausado = false;
    armar();
  };
  caixa.addEventListener('mouseenter', pausar);
  caixa.addEventListener('mouseleave', retomar);
  caixa.addEventListener('focusin', pausar);
  caixa.addEventListener('focusout', retomar);
  armar();
}
