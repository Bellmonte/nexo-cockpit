// Falha esperada da carga: o motivo é legível e vai para o registro da execução como está.
export class CargaFalhou extends Error {
  constructor(motivo) {
    super(motivo);
    this.name = 'CargaFalhou';
  }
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
