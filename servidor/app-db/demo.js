// Estado inicial da demonstração: os seis usuários fictícios de fábrica, nenhuma sessão aberta e o
// log de acesso vazio. As notificações e os feedbacks entram aqui quando as tabelas deles existirem.
//
// O histórico de cargas e a base analítica em uso não são tocados, porque descrevem o estado do
// dado e não o uso da demonstração.
import { emTransacao } from './banco.js';
import { apagarLog } from './log-acesso.js';
import { apagarSessoes } from './sessoes.js';
import { listarUsuarios, restaurarUsuarios } from './usuarios.js';

export function restaurarDemo(appDb) {
  emTransacao(appDb, () => {
    // Sessão e log apontam para usuário, então saem antes dele.
    apagarSessoes(appDb);
    apagarLog(appDb);
    restaurarUsuarios(appDb);
  });
  return listarUsuarios(appDb);
}
