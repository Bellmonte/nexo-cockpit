// Montagem de elementos no navegador. Texto entra sempre por textContent, nunca como HTML.
const SVG = 'http://www.w3.org/2000/svg';

// Ícone do sprite local, decorativo: o nome acessível vem do texto ao lado.
export function icone(nome, classe = 'icone') {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', classe);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `/img/icones.svg#${nome}`);
  svg.append(use);
  return svg;
}

// el('p', { classe: 'x', atributos: { id: 'y' } }, 'texto', outroElemento)
export function el(tag, { classe, atributos = {} } = {}, ...filhos) {
  const elemento = document.createElement(tag);
  if (classe) elemento.className = classe;
  for (const [nome, valor] of Object.entries(atributos)) elemento.setAttribute(nome, valor);
  elemento.append(...filhos.filter((f) => f !== null && f !== undefined));
  return elemento;
}

export function iniciais(nome) {
  const partes = String(nome ?? '').trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  const ultima = partes.length > 1 ? partes.at(-1)[0] : '';
  return `${partes[0][0]}${ultima}`.toLocaleUpperCase('pt-BR');
}
