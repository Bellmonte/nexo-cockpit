// Aviso flutuante (docs/design.md, seção 3.5). Escreve na região de status única da moldura, fica
// 6 segundos, ou 10 quando oferece uma ação como "Desfazer", e pausa enquanto tem o foco ou o mouse
// em cima. Um aviso novo substitui o anterior.
import { el, icone } from './dom.js';

const DURACAO_MS = 6000;
const DURACAO_COM_ACAO_MS = 10000;
let espera = null;

// acao: { rotulo: 'Desfazer', aoTocar() {} }. Tocar na ação fecha o aviso antes de chamar aoTocar.
export function avisar(texto, { tipo = 'sucesso', acao = null } = {}) {
  const regiao = document.getElementById('aviso-flutuante');
  if (!regiao) return;
  clearTimeout(espera);
  const nomeIcone = tipo === 'erro' ? 'erro' : 'sucesso';
  const caixa = el('div', { classe: `aviso aviso-${tipo}` }, icone(nomeIcone, 'icone-pequeno'), el('p', {}, texto));
  if (acao) {
    const botao = el('button', { classe: 'aviso-acao', atributos: { type: 'button' } }, acao.rotulo);
    botao.addEventListener('click', () => {
      clearTimeout(espera);
      regiao.replaceChildren();
      acao.aoTocar();
    });
    caixa.append(botao);
  }
  regiao.replaceChildren(caixa);

  const duracao = acao ? DURACAO_COM_ACAO_MS : DURACAO_MS;
  let pausado = false;
  const armar = () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (!pausado && caixa.isConnected) regiao.replaceChildren();
    }, duracao);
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
