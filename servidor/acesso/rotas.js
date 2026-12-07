// Qual área da matriz protege cada endereço. A decisão é tomada sobre o caminho normalizado
// (decodificado, em minúsculas, sem barra dupla, sem "." nem ".." e sem barra no fim), que é o
// mesmo caminho usado para escolher a página. Assim, "/ADMINISTRACAO", "/administracao/" e
// "/%61dministracao" caem na mesma regra que "/administracao".
import path from 'node:path';

// API: o prefixo cobre a rota e tudo abaixo dela, exista a rota ou não. Rota de API fora desta
// lista é pública (saúde, lista da entrada, sessão) ou não existe.
export const REGRAS_API = Object.freeze([
  Object.freeze({
    prefixo: '/api/monitoramento',
    area: (metodo) => (metodo === 'GET' || metodo === 'HEAD' ? 'monitoramento' : 'monitoramento_atualizar'),
  }),
  Object.freeze({ prefixo: '/api/administracao', area: 'administracao' }),
  Object.freeze({ prefixo: '/api/power-bi', area: 'power_bi' }),
  Object.freeze({ prefixo: '/api/paineis', area: 'paineis' }),
  Object.freeze({ prefixo: '/api/agente', area: 'agente' }),
  Object.freeze({ prefixo: '/api/notificacoes', area: 'notificacoes' }),
]);

// Páginas: o prefixo cobre a página e as subpáginas. A área é conferida antes de saber se a
// subpágina existe, então quem não tem o perfil recebe acesso negado e não "não encontrada".
export const REGRAS_PAGINA = Object.freeze([
  Object.freeze({ prefixo: '/monitoramento', area: 'monitoramento' }),
  Object.freeze({ prefixo: '/power-bi', area: 'power_bi' }),
  Object.freeze({ prefixo: '/administracao', area: 'administracao' }),
  Object.freeze({ prefixo: '/notificacoes', area: 'notificacoes' }),
  Object.freeze({ prefixo: '/agente', area: 'agente' }),
  Object.freeze({ prefixo: '/vendedores-e-regioes', area: 'paineis' }),
  Object.freeze({ exato: '/', area: 'paineis' }),
]);

// Devolve o caminho normalizado, ou null quando o endereço não pode ser decodificado.
export function normalizarCaminho(cru) {
  let caminho;
  try {
    caminho = decodeURIComponent(String(cru));
  } catch {
    return null;
  }
  caminho = path.posix.normalize(caminho.replaceAll('\\', '/').toLowerCase());
  if (!caminho.startsWith('/')) caminho = `/${caminho}`;
  if (caminho.length > 1 && caminho.endsWith('/')) caminho = caminho.slice(0, -1);
  return caminho;
}

function dentroDe(caminho, prefixo) {
  return caminho === prefixo || caminho.startsWith(`${prefixo}/`);
}

function areaDaRegra(regra, metodo) {
  return typeof regra.area === 'function' ? regra.area(metodo) : regra.area;
}

export function areaDaApi(caminho, metodo = 'GET') {
  const regra = REGRAS_API.find((r) => dentroDe(caminho, r.prefixo));
  return regra ? areaDaRegra(regra, String(metodo).toUpperCase()) : null;
}

export function areaDaPagina(caminho) {
  const regra = REGRAS_PAGINA.find((r) => (r.exato ? caminho === r.exato : dentroDe(caminho, r.prefixo)));
  return regra ? regra.area : null;
}
