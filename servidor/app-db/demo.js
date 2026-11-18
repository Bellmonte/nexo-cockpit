// Estado inicial da demonstração. Hoje cobre os usuários fictícios; o log de acesso, as
// notificações e os feedbacks entram aqui quando as tabelas deles existirem.
//
// O histórico de cargas e a base analítica em uso não são tocados, porque descrevem o estado do
// dado e não o uso da demonstração.
import { emTransacao } from './banco.js';
import { listarUsuarios, restaurarUsuarios } from './usuarios.js';

export function restaurarDemo(appDb) {
  emTransacao(appDb, () => {
    restaurarUsuarios(appDb);
  });
  return listarUsuarios(appDb);
}
