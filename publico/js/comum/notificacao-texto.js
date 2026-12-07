// Texto e etiqueta de cada notificação (docs/design.md, seção 5.6), o mesmo no sino e na página.
// O servidor guarda só o fato (tipo, data de corte, instante, tipo de falha e base em uso), e a frase
// é montada aqui.
import { el, icone } from './dom.js';
import { formatarData, formatarDataHora } from './formato.js';

const TIPOS = Object.freeze({
  dado_novo: { classe: 'info', icone: 'informacao', rotulo: 'Base atualizada' },
  falha: { classe: 'erro', icone: 'erro', rotulo: 'Falha na carga' },
  atraso: { classe: 'atencao', icone: 'alerta', rotulo: 'Base atrasada' },
});

const MOTIVOS_FALHA = Object.freeze({
  divergencia: 'o manifesto não confere com os arquivos',
  rede: 'o portal ficou sem acesso ao feed',
  origem: 'o feed respondeu com erro ou com um arquivo ilegível',
  interna: 'houve um erro inesperado no portal',
});

export function textoDaNotificacao(item) {
  switch (item.tipo) {
    case 'dado_novo':
      return `Base atualizada com dados até ${formatarData(item.dataCorte)}.`;
    case 'falha': {
      const motivo = MOTIVOS_FALHA[item.tipoFalha] ?? MOTIVOS_FALHA.interna;
      const depois = item.baseEmUso
        ? `Os painéis seguem com a base de ${formatarData(item.baseEmUso)}.`
        : 'Ainda não há base carregada.';
      return `A atualização de ${formatarDataHora(item.momento)} falhou: ${motivo}. ${depois}`;
    }
    case 'atraso':
      return `A base está atrasada. A data de corte ainda é ${formatarData(item.dataCorte)}.`;
    default:
      return 'Aviso do portal.';
  }
}

// Etiqueta de tipo, com "Nova" escrito quando não lida: a não lida se distingue sem depender de cor.
export function etiquetaDaNotificacao(item) {
  const tipo = TIPOS[item.tipo] ?? TIPOS.dado_novo;
  const texto = item.lida ? tipo.rotulo : `Nova · ${tipo.rotulo}`;
  return el('span', { classe: `etiqueta etiqueta-${tipo.classe}` }, icone(tipo.icone, 'icone-pequeno'), texto);
}

// Falha e atraso levam ao monitoramento, para quem tem acesso a ele.
export function temLinkDeMonitoramento(item, verMonitoramento) {
  return verMonitoramento === true && (item.tipo === 'falha' || item.tipo === 'atraso');
}

export function rotuloDoSino(naoLidas) {
  if (naoLidas <= 0) return 'Notificações, nenhuma não lida';
  return `Notificações, ${naoLidas} ${naoLidas === 1 ? 'não lida' : 'não lidas'}`;
}

export function contadorDoSino(naoLidas) {
  return naoLidas > 99 ? '99+' : String(naoLidas);
}
