// Matriz de acesso do portal (RF-03). É a única fonte de quem acessa o quê: o servidor decide por
// ela, o menu se monta por ela e os testes a conferem linha a linha.
//
// Regra de falha: perfil desconhecido, área desconhecida ou qualquer erro ao decidir nega.

export const PERFIS = Object.freeze({
  gestor: Object.freeze({ rotulo: 'Gestor' }),
  analista: Object.freeze({ rotulo: 'Analista' }),
  administrador: Object.freeze({ rotulo: 'Administrador' }),
});

const TODOS = Object.freeze(['gestor', 'analista', 'administrador']);

// Cada área diz quem entra e, para a página de acesso negado, como explicar a regra.
export const AREAS = Object.freeze({
  paineis: Object.freeze({ perfis: TODOS, regra: 'Os painéis são abertos a todos os perfis.' }),
  agente: Object.freeze({ perfis: TODOS, regra: 'O Agente é aberto a todos os perfis.' }),
  notificacoes: Object.freeze({ perfis: TODOS, regra: 'As Notificações são abertas a todos os perfis.' }),
  monitoramento: Object.freeze({
    perfis: Object.freeze(['analista', 'administrador']),
    regra: 'O Monitoramento é aberto aos perfis Analista e Administrador.',
  }),
  monitoramento_atualizar: Object.freeze({
    perfis: Object.freeze(['administrador']),
    regra: 'Atualizar a base agora é exclusivo do perfil Administrador.',
  }),
  power_bi: Object.freeze({
    perfis: Object.freeze(['analista', 'administrador']),
    regra: 'A página de Power BI é aberta aos perfis Analista e Administrador.',
  }),
  administracao: Object.freeze({
    perfis: Object.freeze(['administrador']),
    regra: 'A Administração é aberta só ao perfil Administrador.',
  }),
});

export function perfilConhecido(perfil) {
  return typeof perfil === 'string' && Object.hasOwn(PERFIS, perfil);
}

export function rotuloDoPerfil(perfil) {
  return perfilConhecido(perfil) ? PERFIS[perfil].rotulo : 'Desconhecido';
}

// Decide se o perfil entra na área. Nunca libera por omissão: o que não estiver escrito na matriz
// fica fechado.
export function pode(perfil, area) {
  try {
    if (!perfilConhecido(perfil)) return false;
    if (typeof area !== 'string' || !Object.hasOwn(AREAS, area)) return false;
    return AREAS[area].perfis.includes(perfil);
  } catch {
    return false;
  }
}

export function areasDoPerfil(perfil) {
  return Object.keys(AREAS).filter((area) => pode(perfil, area));
}
