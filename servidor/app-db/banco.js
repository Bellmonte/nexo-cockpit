// Base da aplicação em node:sqlite, separada do arquivo analítico. Guarda o que o portal escreve:
// usuários de demonstração, histórico de cargas e o ponteiro da base analítica em uso.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRACOES } from './migracoes.js';
import { semearSeVazio } from './usuarios.js';

export function agoraIso() {
  return new Date().toISOString();
}

export function emTransacao(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const resultado = fn();
    db.exec('COMMIT');
    return resultado;
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

// Última versão que este código conhece. Base com migração acima disso foi aberta por um código
// mais novo, e abrir com este poderia gravar num esquema que ele não entende.
export const VERSAO_CONHECIDA = Math.max(...MIGRACOES.map((m) => m.versao));

function versaoDaBase(db) {
  const { versao } = db.prepare('SELECT max(versao) AS versao FROM migracoes').get();
  return versao === null ? 0 : Number(versao);
}

// Cada migração roda na própria transação, e a versão é conferida de novo dentro dela: se duas
// subidas disputarem a mesma base, a segunda espera a trava, vê a migração já aplicada e segue.
function migrar(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS migracoes (
    versao      INTEGER PRIMARY KEY,
    nome        TEXT NOT NULL,
    aplicada_em TEXT NOT NULL
  )`);
  const atual = versaoDaBase(db);
  if (atual > VERSAO_CONHECIDA) {
    throw new Error(
      `A base da aplicação está na migração ${atual}, mais nova que a última que este código conhece (${VERSAO_CONHECIDA}). Atualize o código antes de abrir esta base.`,
    );
  }
  const aplicada = db.prepare('SELECT 1 AS ok FROM migracoes WHERE versao = ?');
  for (const m of MIGRACOES) {
    if (aplicada.get(m.versao)) continue;
    emTransacao(db, () => {
      if (aplicada.get(m.versao)) return;
      db.exec(m.sql);
      db.prepare('INSERT INTO migracoes (versao, nome, aplicada_em) VALUES (?, ?, ?)').run(m.versao, m.nome, agoraIso());
    });
  }
}

// Em algumas disputas pela troca de modo o SQLite responde "database is locked" sem passar pela
// espera do busy_timeout. A troca é repetida em intervalos curtos, até o mesmo limite de 5 segundos.
function ativarWal(db, limiteMs = 5000) {
  const inicio = Date.now();
  const pausa = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    try {
      db.exec('PRAGMA journal_mode = WAL');
      return;
    } catch (erro) {
      if (!/database is locked/i.test(erro?.message ?? '') || Date.now() - inicio > limiteMs) throw erro;
      Atomics.wait(pausa, 0, 0, 25);
    }
  }
}

// Abre (ou cria) a base da aplicação, aplica as migrações pendentes e semeia os usuários de
// demonstração na primeira vez.
export function abrirAppDb(caminhoAbsoluto) {
  fs.mkdirSync(path.dirname(caminhoAbsoluto), { recursive: true });
  const db = new DatabaseSync(caminhoAbsoluto);
  // A espera vem antes de tudo: trocar para WAL num banco novo pede trava exclusiva, e sem a espera
  // uma segunda subida simultânea recebe "database is locked" na hora.
  db.exec('PRAGMA busy_timeout = 5000');
  ativarWal(db);
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  migrar(db);
  semearSeVazio(db);
  return db;
}
