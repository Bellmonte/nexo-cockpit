// Log de acesso do portal: entrada, saída, página aberta e acesso negado. Guarda usuário, perfil,
// data e hora e a rota, sem endereço de rede e sem a parte de consulta da URL.
import { agoraIso } from './banco.js';
import { ajustarAoTotal } from './paginacao.js';

export const EVENTOS = Object.freeze(['entrada', 'saida', 'pagina', 'acesso_negado']);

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

// Filtro do log da administração (RF-36). de é inclusivo e ate exclusivo, os dois em instante ISO.
function ondeDoLog({ evento, usuarioId, de, ate }) {
  const partes = [];
  const valores = [];
  if (evento) {
    partes.push('l.evento = ?');
    valores.push(evento);
  }
  if (usuarioId) {
    partes.push('l.usuario_id = ?');
    valores.push(usuarioId);
  }
  if (de) {
    partes.push('l.momento >= ?');
    valores.push(de);
  }
  if (ate) {
    partes.push('l.momento < ?');
    valores.push(ate);
  }
  return { sql: partes.length ? `WHERE ${partes.join(' AND ')}` : '', valores };
}

// Lista do log, do mais recente para o mais antigo. Só sai o que a tela mostra: nenhum endereço de
// rede é gravado, e a sessão não aparece.
export function consultarLog(db, filtros, paginacao) {
  const { sql, valores } = ondeDoLog(filtros);
  const total = Number(db.prepare(`SELECT count(*) AS n FROM log_acesso l ${sql}`).get(...valores).n);
  const { limite, deslocamento } = ajustarAoTotal(paginacao, total);
  const itens = db
    .prepare(
      `SELECT l.id, l.momento, l.evento, l.usuario_id, u.nome, u.ativo, l.perfil, l.rota
         FROM log_acesso l LEFT JOIN usuarios u ON u.id = l.usuario_id
         ${sql}
        ORDER BY l.momento DESC, l.id DESC
        LIMIT ? OFFSET ?`,
    )
    .all(...valores, limite, deslocamento)
    .map((l) => ({
      id: l.id,
      momento: l.momento,
      evento: l.evento,
      usuario: l.usuario_id === null ? null : { id: l.usuario_id, nome: l.nome ?? null, ativo: l.ativo === 1 },
      perfil: l.perfil,
      rota: l.rota,
    }));
  return { total, limite, deslocamento, itens };
}
