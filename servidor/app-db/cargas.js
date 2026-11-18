// Registro das execuções da carga e ponteiro da base analítica em uso.
import { agoraIso, emTransacao } from './banco.js';

export function iniciarCarga(db, { modo, gatilho }) {
  const r = db.prepare('INSERT INTO cargas (modo, gatilho, inicio) VALUES (?, ?, ?)').run(modo, gatilho, agoraIso());
  return Number(r.lastInsertRowid);
}

function gravarFim(db, id, { resultado, dataCorte = null, arquivo = null, hashManifesto = null, motivo = null }) {
  db.prepare(
    `UPDATE cargas
        SET fim = ?, resultado = ?, data_corte = ?, arquivo = ?, hash_manifesto = ?, motivo = ?
      WHERE id = ?`,
  ).run(agoraIso(), resultado, dataCorte, arquivo, hashManifesto, motivo, id);
}

export function concluirCarga(db, id, desfecho) {
  gravarFim(db, id, desfecho);
}

// Troca o ponteiro e fecha o registro da carga na mesma transação: ou as duas coisas acontecem,
// ou nenhuma.
export function ativarBase(db, id, { arquivo, origem, dataCorte, hashManifesto }) {
  emTransacao(db, () => {
    db.prepare(
      `INSERT INTO base_ativa (id, carga_id, arquivo, origem, data_corte, hash_manifesto, ativada_em)
       VALUES (1, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         carga_id = excluded.carga_id, arquivo = excluded.arquivo, origem = excluded.origem,
         data_corte = excluded.data_corte, hash_manifesto = excluded.hash_manifesto,
         ativada_em = excluded.ativada_em`,
    ).run(id, arquivo, origem, dataCorte, hashManifesto, agoraIso());
    gravarFim(db, id, { resultado: 'dado_novo', dataCorte, arquivo, hashManifesto });
  });
}

export function lerBaseAtiva(db) {
  return (
    db
      .prepare('SELECT carga_id, arquivo, origem, data_corte, hash_manifesto, ativada_em FROM base_ativa WHERE id = 1')
      .get() ?? null
  );
}

export function ultimasCargas(db, limite = 7) {
  return db
    .prepare(
      `SELECT id, modo, gatilho, inicio, fim, resultado, data_corte, motivo
         FROM cargas ORDER BY id DESC LIMIT ?`,
    )
    .all(limite);
}

// Arquivos das últimas cargas com dado novo, que são os que a retenção guarda.
export function arquivosRetidos(db, quantidade) {
  return db
    .prepare(
      `SELECT arquivo FROM cargas
        WHERE resultado = 'dado_novo' AND arquivo IS NOT NULL
        ORDER BY id DESC LIMIT ?`,
    )
    .all(quantidade)
    .map((l) => l.arquivo);
}

// Carga que ficou sem fim é de um processo que parou no meio. Ela vira falha ao subir de novo.
export function encerrarInterrompidas(db) {
  const r = db
    .prepare(
      `UPDATE cargas SET fim = ?, resultado = 'falha', motivo = 'carga interrompida antes de terminar'
        WHERE fim IS NULL`,
    )
    .run(agoraIso());
  return Number(r.changes);
}
