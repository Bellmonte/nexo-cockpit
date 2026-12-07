// Montagem de HTML no servidor. Todo valor que vem de dado passa por escapar(); o que já é HTML
// montado aqui entra como texto pronto.
import { estatico } from '../estaticos.js';

const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapar(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => ENTIDADES[c]);
}

// Ícone do sprite local. Ícone ao lado de texto é decorativo, então fica fora da árvore de
// acessibilidade; o nome acessível vem do texto ou do aria-label de quem o contém.
export function icone(nome, classe = 'icone') {
  return `<svg class="${escapar(classe)}" aria-hidden="true" focusable="false"><use href="${estatico('/img/icones.svg')}#${escapar(nome)}"></use></svg>`;
}

// Iniciais para o círculo do usuário: primeira letra do primeiro e do último nome.
export function iniciais(nome) {
  const partes = String(nome ?? '').trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  const primeira = partes[0][0];
  const ultima = partes.length > 1 ? partes.at(-1)[0] : '';
  return `${primeira}${ultima}`.toLocaleUpperCase('pt-BR');
}
