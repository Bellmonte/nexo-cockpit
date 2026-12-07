// Estado inicial da demonstração: os seis usuários fictícios de fábrica, nenhuma sessão aberta, o
// log de acesso vazio e nenhuma notificação. Os feedbacks entram aqui quando a tabela deles existir.
//
// O histórico de cargas e a base analítica em uso não são tocados, porque descrevem o estado do
// dado e não o uso da demonstração.
import { emTransacao } from './banco.js';
import { apagarLog } from './log-acesso.js';
import { apagarNotificacoes } from './notificacoes.js';
import { apagarSessoes } from './sessoes.js';
import { listarUsuarios, restaurarUsuarios } from './usuarios.js';

export function restaurarDemo(appDb) {
  emTransacao(appDb, () => {
    // Sessão, log e notificação apontam para usuário, então saem antes dele.
    apagarSessoes(appDb);
    apagarLog(appDb);
    apagarNotificacoes(appDb);
    restaurarUsuarios(appDb);
  });
  return listarUsuarios(appDb);
}
