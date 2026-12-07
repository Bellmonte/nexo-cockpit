// Notificações (RF-20 e RF-21). Um evento por chave estável, com restrição única no banco, e uma
// notificação por usuário ativo que a matriz deixa ver. Toda leitura e toda marcação filtram pelo
// usuário da sessão: a notificação de outra pessoa simplesmente não existe para quem pede.
import { pode } from '../acesso/matriz.js';
import { agoraIso, emTransacao } from './banco.js';

export const POR_PAGINA = 50;
export const RECENTES_NO_SINO = 5;
export const AREA_NOTIFICACOES = 'notificacoes';

const COLUNAS = `n.id, n.lida_em, e.tipo, e.data_corte, e.momento, e.tipo_falha, e.base_em_uso`;

// Cria o evento e as notificações na mesma transação. Se a chave já existe, nada é gravado e
// ninguém é notificado de novo.
export function criarEvento(db, { chave, tipo, dataCorte = null, cargaId = null, tipoFalha = null, baseEmUso = null, momento = agoraIso() }) {
  return emTransacao(db, () => {
    const r = db
      .prepare(
        `INSERT INTO eventos_notificacao (chave, tipo, data_corte, carga_id, momento, tipo_falha, base_em_uso)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (chave) DO NOTHING`,
      )
      .run(chave, tipo, dataCorte, cargaId, momento, tipoFalha, baseEmUso);
    if (Number(r.changes) === 0) return { criado: false, notificados: 0 };
    const eventoId = Number(r.lastInsertRowid);
    const alvos = db
      .prepare('SELECT id, perfil FROM usuarios WHERE ativo = 1 ORDER BY id')
      .all()
      .filter((u) => pode(u.perfil, AREA_NOTIFICACOES));
    const inserir = db.prepare('INSERT INTO notificacoes (evento_id, usuario_id) VALUES (?, ?)');
    for (const u of alvos) inserir.run(eventoId, u.id);
    return { criado: true, eventoId, notificados: alvos.length };
  });
}

function item(linha) {
  return {
    id: linha.id,
    tipo: linha.tipo,
    dataCorte: linha.data_corte,
    momento: linha.momento,
    tipoFalha: linha.tipo_falha,
    baseEmUso: linha.base_em_uso,
    lida: linha.lida_em !== null,
  };
}

export function contarNaoLidas(db, usuarioId) {
  return Number(db.prepare('SELECT count(*) AS n FROM notificacoes WHERE usuario_id = ? AND lida_em IS NULL').get(usuarioId).n);
}

// Lista paginada do usuário, da mais recente para a mais antiga. Página além da última vira a
// última, para quem marcou tudo na página 3 não cair numa lista vazia que não é verdade.
export function listarNotificacoes(db, usuarioId, { filtro = 'nao_lidas', pagina: pedida = 1 } = {}) {
  const soNaoLidas = filtro === 'nao_lidas' ? 'AND n.lida_em IS NULL' : '';
  const total = Number(
    db.prepare(`SELECT count(*) AS n FROM notificacoes n WHERE n.usuario_id = ? ${soNaoLidas}`).get(usuarioId).n,
  );
  const pagina = Math.min(Math.max(1, pedida), Math.max(1, Math.ceil(total / POR_PAGINA)));
  const linhas = db
    .prepare(
      `SELECT ${COLUNAS} FROM notificacoes n JOIN eventos_notificacao e ON e.id = n.evento_id
        WHERE n.usuario_id = ? ${soNaoLidas}
        ORDER BY n.id DESC LIMIT ? OFFSET ?`,
    )
    .all(usuarioId, POR_PAGINA, (pagina - 1) * POR_PAGINA);
  return { total, pagina, porPagina: POR_PAGINA, itens: linhas.map(item) };
}

export function recentes(db, usuarioId, limite = RECENTES_NO_SINO) {
  return db
    .prepare(
      `SELECT ${COLUNAS} FROM notificacoes n JOIN eventos_notificacao e ON e.id = n.evento_id
        WHERE n.usuario_id = ? ORDER BY n.id DESC LIMIT ?`,
    )
    .all(usuarioId, limite)
    .map(item);
}

// Marca uma como lida ou não lida. Devolve false quando a notificação não é do usuário ou não existe.
export function marcarLida(db, usuarioId, id, lida = true) {
  const r = lida
    ? db.prepare('UPDATE notificacoes SET lida_em = coalesce(lida_em, ?) WHERE id = ? AND usuario_id = ?').run(agoraIso(), id, usuarioId)
    : db.prepare('UPDATE notificacoes SET lida_em = NULL WHERE id = ? AND usuario_id = ?').run(id, usuarioId);
  return Number(r.changes) === 1;
}

// Marca todas as não lidas e devolve quais foram, para o desfazer voltar exatamente essas.
export function marcarTodasLidas(db, usuarioId) {
  return emTransacao(db, () => {
    const ids = db
      .prepare('SELECT id FROM notificacoes WHERE usuario_id = ? AND lida_em IS NULL ORDER BY id')
      .all(usuarioId)
      .map((l) => l.id);
    db.prepare('UPDATE notificacoes SET lida_em = ? WHERE usuario_id = ? AND lida_em IS NULL').run(agoraIso(), usuarioId);
    return ids;
  });
}

// Desfaz a marcação de várias. Id de outro usuário é ignorado em silêncio.
export function desmarcarVarias(db, usuarioId, ids) {
  return emTransacao(db, () => {
    const atualizar = db.prepare('UPDATE notificacoes SET lida_em = NULL WHERE id = ? AND usuario_id = ?');
    let alteradas = 0;
    for (const id of ids) alteradas += Number(atualizar.run(id, usuarioId).changes);
    return alteradas;
  });
}

// Usado pela restauração da demonstração. Quem chama decide a transação.
export function apagarNotificacoes(db) {
  db.exec('DELETE FROM notificacoes');
  db.exec('DELETE FROM eventos_notificacao');
}
