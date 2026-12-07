// Log de acesso do portal: entrada, saída, página aberta e acesso negado. Guarda usuário, perfil,
// data e hora e a rota, sem endereço de rede e sem a parte de consulta da URL.
import { agoraIso } from './banco.js';

export function registrarEvento(db, { evento, usuario = null, rota }) {
  db.prepare('INSERT INTO log_acesso (momento, evento, usuario_id, perfil, rota) VALUES (?, ?, ?, ?, ?)').run(
    agoraIso(),
    evento,
    usuario?.id ?? null,
    usuario?.perfil ?? null,
    String(rota).slice(0, 300),
  );
}

// Usado pela restauração da demonstração. Quem chama decide a transação.
export function apagarLog(db) {
  db.exec('DELETE FROM log_acesso');
}
