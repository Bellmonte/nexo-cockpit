// Sessões da entrada simulada. Não há senha: escolher um usuário ativo na entrada abre a sessão.
// O identificador que vai no cookie é aleatório e a base guarda só o hash SHA-256 dele.
import { createHash, randomBytes } from 'node:crypto';

// A sessão dura no máximo um expediente. Sair encerra antes disso.
export const DURACAO_SESSAO_MS = 12 * 60 * 60 * 1000;

function hashDoIdentificador(identificador) {
  return createHash('sha256').update(identificador).digest('hex');
}

export function buscarUsuario(db, id) {
  return db.prepare('SELECT id, nome, perfil, ativo FROM usuarios WHERE id = ?').get(id) ?? null;
}

// Cria a sessão e devolve o identificador que vai no cookie. Aproveita para apagar as vencidas.
export function abrirSessao(db, usuarioId, agora = new Date()) {
  const identificador = randomBytes(32).toString('base64url');
  const expira = new Date(agora.getTime() + DURACAO_SESSAO_MS);
  db.prepare('DELETE FROM sessoes WHERE expira_em <= ?').run(agora.toISOString());
  db.prepare('INSERT INTO sessoes (id_hash, usuario_id, criada_em, expira_em) VALUES (?, ?, ?, ?)').run(
    hashDoIdentificador(identificador),
    usuarioId,
    agora.toISOString(),
    expira.toISOString(),
  );
  return identificador;
}

// Devolve o usuário da sessão, ou null quando ela não existe, venceu ou o usuário foi desativado.
// Erro de base sobe para quem chamou, que decide negar.
export function resolverSessao(db, identificador, agora = new Date()) {
  if (typeof identificador !== 'string' || identificador === '') return null;
  const linha = db
    .prepare(
      `SELECT u.id, u.nome, u.perfil, u.ativo, s.expira_em
         FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
        WHERE s.id_hash = ?`,
    )
    .get(hashDoIdentificador(identificador));
  if (!linha) return null;
  if (linha.ativo !== 1 || linha.expira_em <= agora.toISOString()) {
    encerrarSessao(db, identificador);
    return null;
  }
  return { id: linha.id, nome: linha.nome, perfil: linha.perfil };
}

export function encerrarSessao(db, identificador) {
  if (typeof identificador !== 'string' || identificador === '') return;
  db.prepare('DELETE FROM sessoes WHERE id_hash = ?').run(hashDoIdentificador(identificador));
}

// Usado pela restauração da demonstração. Quem chama decide a transação.
export function apagarSessoes(db) {
  db.exec('DELETE FROM sessoes');
}
