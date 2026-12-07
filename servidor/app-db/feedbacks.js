// Feedbacks das respostas do agente (RF-31 e RF-37). A gravação do voto entra com a interface do
// agente (bloco 8); aqui fica a leitura da administração e a limpeza da restauração.
//
// Para o bloco 8: pergunta, resposta, SQL e modelo vêm do registro que o servidor guarda da
// resposta, buscado por sessão e resposta_id, nunca do corpo do pedido. Trocar o voto é UPSERT em
// (usuario_id, resposta_id) que atualiza só voto e momento. Desfazer o primeiro voto apaga a linha.
import { ajustarAoTotal } from './paginacao.js';

export const VOTOS = Object.freeze(['util', 'nao_util']);

function ondeDosFeedbacks({ voto, de, ate }) {
  const partes = [];
  const valores = [];
  if (voto) {
    partes.push('f.voto = ?');
    valores.push(voto);
  }
  if (de) {
    partes.push('f.momento >= ?');
    valores.push(de);
  }
  if (ate) {
    partes.push('f.momento < ?');
    valores.push(ate);
  }
  return { sql: partes.length ? `WHERE ${partes.join(' AND ')}` : '', valores };
}

// Lista filtrada por voto e período, com o resumo de úteis e não úteis do mesmo filtro.
export function consultarFeedbacks(db, filtros, paginacao) {
  const { sql, valores } = ondeDosFeedbacks(filtros);
  const resumo = db
    .prepare(
      `SELECT count(*) AS total,
              coalesce(sum(f.voto = 'util'), 0) AS uteis,
              coalesce(sum(f.voto = 'nao_util'), 0) AS nao_uteis
         FROM feedbacks f ${sql}`,
    )
    .get(...valores);
  const total = Number(resumo.total);
  const { limite, deslocamento } = ajustarAoTotal(paginacao, total);
  const itens = db
    .prepare(
      `SELECT f.id, f.voto, f.momento, f.usuario_id, u.nome, f.perfil, f.pergunta, f.resposta, f.sql, f.modelo
         FROM feedbacks f LEFT JOIN usuarios u ON u.id = f.usuario_id
         ${sql}
        ORDER BY f.momento DESC, f.id DESC
        LIMIT ? OFFSET ?`,
    )
    .all(...valores, limite, deslocamento)
    .map((l) => ({
      id: l.id,
      voto: l.voto,
      momento: l.momento,
      usuario: { id: l.usuario_id, nome: l.nome ?? null },
      perfil: l.perfil,
      pergunta: l.pergunta,
      resposta: l.resposta,
      sql: l.sql,
      modelo: l.modelo,
    }));
  return { total, uteis: Number(resumo.uteis), naoUteis: Number(resumo.nao_uteis), limite, deslocamento, itens };
}

// Usado pela restauração da demonstração. Quem chama decide a transação.
export function apagarFeedbacks(db) {
  db.exec('DELETE FROM feedbacks');
}
