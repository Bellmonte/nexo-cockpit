// Feedbacks das respostas do agente (RF-31 e RF-37): o voto da tela do agente, a leitura da
// administração e a limpeza da restauração.
//
// Regra do voto: pergunta, resposta, SQL e modelo vêm do registro que o servidor guarda da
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

// Grava ou troca o voto. A primeira vez cria a linha com o retrato da resposta; as seguintes mudam só
// voto e momento, pela restrição única de (usuario_id, resposta_id).
export function registrarVoto(db, { respostaId, usuario, voto, registro, momento = new Date().toISOString() }) {
  db.prepare(
    `INSERT INTO feedbacks (resposta_id, usuario_id, perfil, voto, pergunta, resposta, sql, modelo, momento)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (usuario_id, resposta_id) DO UPDATE SET voto = excluded.voto, momento = excluded.momento`,
  ).run(respostaId, usuario.id, usuario.perfil, voto, registro.pergunta, registro.resposta, registro.sql ?? null, registro.modelo ?? null, momento);
  return votoDe(db, usuario.id, respostaId);
}

// Desfazer o primeiro voto apaga a linha.
export function apagarVoto(db, usuarioId, respostaId) {
  return db.prepare('DELETE FROM feedbacks WHERE usuario_id = ? AND resposta_id = ?').run(usuarioId, respostaId).changes > 0;
}

export function votoDe(db, usuarioId, respostaId) {
  return db.prepare('SELECT voto FROM feedbacks WHERE usuario_id = ? AND resposta_id = ?').get(usuarioId, respostaId)?.voto ?? null;
}

// Votos de uma pessoa para uma lista de respostas, numa consulta só.
export function votosDe(db, usuarioId, respostaIds) {
  if (!respostaIds.length) return new Map();
  const marcas = respostaIds.map(() => '?').join(', ');
  const linhas = db.prepare(`SELECT resposta_id, voto FROM feedbacks WHERE usuario_id = ? AND resposta_id IN (${marcas})`).all(usuarioId, ...respostaIds);
  return new Map(linhas.map((l) => [l.resposta_id, l.voto]));
}

// Usado pela restauração da demonstração. Quem chama decide a transação.
export function apagarFeedbacks(db) {
  db.exec('DELETE FROM feedbacks');
}
