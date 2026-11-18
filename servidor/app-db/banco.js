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

function migrar(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS migracoes (
    versao      INTEGER PRIMARY KEY,
    nome        TEXT NOT NULL,
    aplicada_em TEXT NOT NULL
  )`);
  const aplicadas = new Set(db.prepare('SELECT versao FROM migracoes').all().map((l) => l.versao));
  for (const m of MIGRACOES) {
    if (aplicadas.has(m.versao)) continue;
    emTransacao(db, () => {
      db.exec(m.sql);
      db.prepare('INSERT INTO migracoes (versao, nome, aplicada_em) VALUES (?, ?, ?)').run(m.versao, m.nome, agoraIso());
    });
  }
}

// Abre (ou cria) a base da aplicação, aplica as migrações pendentes e semeia os usuários de
// demonstração na primeira vez.
export function abrirAppDb(caminhoAbsoluto) {
  fs.mkdirSync(path.dirname(caminhoAbsoluto), { recursive: true });
  const db = new DatabaseSync(caminhoAbsoluto);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  migrar(db);
  semearSeVazio(db);
  return db;
}
