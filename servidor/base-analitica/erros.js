// Tipos de falha da carga. O tipo decide o que o portal faz depois: falha de rede é o modo offline,
// divergência entre os arquivos e o manifesto ganha uma repetição, e o resto é falha comum.
//   rede         sem resposta do feed: sem conexão, nome que não resolve, tempo esgotado
//   origem       o feed ou a pasta responderam, mas com erro ou com arquivo ilegível
//   divergencia  os arquivos foram lidos e não batem com o manifesto
//   interna      erro inesperado do próprio portal
export const TIPOS_FALHA = Object.freeze(['rede', 'origem', 'divergencia', 'interna']);

// Falha esperada da carga: o motivo é legível e vai para o registro da execução como está.
export class CargaFalhou extends Error {
  constructor(motivo, tipo = 'origem') {
    super(motivo);
    this.name = 'CargaFalhou';
    this.tipo = TIPOS_FALHA.includes(tipo) ? tipo : 'origem';
  }
}

// Tipo da falha a partir do erro: só a falha esperada carrega tipo, e o resto é interna.
export function tipoDaFalha(erro) {
  return erro instanceof CargaFalhou ? erro.tipo : 'interna';
}

// Mensagem que vai para o registro, sem caminho absoluto da máquina e sem quebra de linha.
export function motivoSeguro(erro, raiz) {
  const bruto = erro instanceof Error ? erro.message : String(erro);
  let texto = bruto.split('\n')[0].trim();
  if (raiz) {
    for (const variante of new Set([raiz, raiz.replaceAll('\\', '/')])) texto = texto.replaceAll(variante, '.');
  }
  if (!(erro instanceof CargaFalhou)) texto = `erro inesperado na carga: ${texto}`;
  return texto.slice(0, 500);
}
