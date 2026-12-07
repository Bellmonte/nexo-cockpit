// Migrações da base da aplicação (revisão do dba depois do bloco 9): banco que já existia nas
// migrações 1 a 4 sobe para a última sem perder linha e sem chave estrangeira quebrada, duas subidas
// simultâneas não se atrapalham, banco mais novo que o código é recusado, e o gatilho do último
// administrador recusa UPDATE direto sem atrapalhar a restauração. Tudo em pasta temporária.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { VERSAO_CONHECIDA, abrirAppDb } from '../servidor/app-db/banco.js';
import { restaurarDemo } from '../servidor/app-db/demo.js';
import { MIGRACOES } from '../servidor/app-db/migracoes.js';
import { RegraDeUsuario, definirAtivo, mudarPerfil } from '../servidor/app-db/usuarios.js';

let pasta;

before(async () => {
  pasta = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexo-teste-migracoes-'));
});

after(async () => {
  await fsp.rm(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function arquivo(nome) {
  return path.join(pasta, `${nome}.sqlite`);
}

// Monta um banco como o de quem já rodava o portal antes das migrações 5 e 6.
function bancoAteAMigracao4(caminho) {
  const db = new DatabaseSync(caminho);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('CREATE TABLE migracoes (versao INTEGER PRIMARY KEY, nome TEXT NOT NULL, aplicada_em TEXT NOT NULL)');
  for (const m of MIGRACOES.filter((x) => x.versao <= 4)) {
    db.exec(m.sql);
    db.prepare('INSERT INTO migracoes (versao, nome, aplicada_em) VALUES (?, ?, ?)').run(m.versao, m.nome, '2026-12-01T00:00:00.000Z');
  }
  const t = '2026-12-01T10:00:00.000Z';
  db.exec(`
    INSERT INTO usuarios (id, nome, perfil, ativo, criado_em, atualizado_em) VALUES
      (1, 'Alice Fictícia', 'gestor', 1, '${t}', '${t}'),
      (5, 'Elisa Fictícia', 'administrador', 1, '${t}', '${t}');
    INSERT INTO cargas (id, modo, gatilho, inicio, fim, resultado, data_corte, arquivo, hash_manifesto)
      VALUES (1, 'snapshot', 'subida', '${t}', '${t}', 'dado_novo', '2026-10-31', 'var/analitica/x.duckdb', 'abc');
    INSERT INTO base_ativa (id, carga_id, arquivo, origem, data_corte, hash_manifesto, ativada_em)
      VALUES (1, 1, 'var/analitica/x.duckdb', 'snapshot', '2026-10-31', 'abc', '${t}');
    INSERT INTO sessoes (id_hash, usuario_id, criada_em, expira_em) VALUES ('hash-sintetico', 1, '${t}', '2026-12-01T22:00:00.000Z');
    INSERT INTO log_acesso (momento, evento, usuario_id, perfil, rota) VALUES ('${t}', 'entrada', 1, 'gestor', '/api/sessao');
    INSERT INTO eventos_notificacao (id, chave, tipo, data_corte, carga_id, momento) VALUES (1, 'dado_novo:2026-10-31', 'dado_novo', '2026-10-31', 1, '${t}');
    INSERT INTO notificacoes (evento_id, usuario_id) VALUES (1, 1);
  `);
  db.close();
}

const TABELAS = ['usuarios', 'cargas', 'base_ativa', 'sessoes', 'log_acesso', 'eventos_notificacao', 'notificacoes'];

function contagens(db) {
  return Object.fromEntries(TABELAS.map((t) => [t, Number(db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n)]));
}

function objetos(db, tipo) {
  return db
    .prepare('SELECT name FROM sqlite_master WHERE type = ? ORDER BY name')
    .all(tipo)
    .map((l) => l.name);
}

test('banco nas migrações 1 a 4 sobe para a última, preserva as linhas e não quebra chave estrangeira', () => {
  const caminho = arquivo('existente');
  bancoAteAMigracao4(caminho);
  const antes = new DatabaseSync(caminho);
  const linhasAntes = contagens(antes);
  antes.close();

  const db = abrirAppDb(caminho);
  try {
    assert.deepEqual(
      db.prepare('SELECT versao FROM migracoes ORDER BY versao').all().map((l) => l.versao),
      MIGRACOES.map((m) => m.versao),
    );
    assert.equal(VERSAO_CONHECIDA, 6);
    assert.deepEqual(contagens(db), linhasAntes);
    assert.equal(db.prepare('SELECT nome FROM usuarios WHERE id = 5').get().nome, 'Elisa Fictícia');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    const indices = objetos(db, 'index');
    assert.ok(indices.includes('log_acesso_por_usuario_momento'));
    assert.ok(indices.includes('feedbacks_por_momento'));
    assert.equal(indices.includes('cargas_por_inicio'), false);
    assert.deepEqual(objetos(db, 'trigger'), ['usuarios_ultimo_administrador']);
    const colunas = db.prepare('PRAGMA table_info(feedbacks)').all().map((c) => c.name);
    assert.ok(colunas.includes('modelo'));
  } finally {
    db.close();
  }
});

test('a tabela de feedbacks recusa resposta_id vazio ou longo e usuário com voto não sai apagado', () => {
  const db = abrirAppDb(arquivo('feedbacks'));
  try {
    const inserir = db.prepare(
      "INSERT INTO feedbacks (resposta_id, usuario_id, perfil, voto, pergunta, resposta, momento) VALUES (?, 1, 'gestor', 'util', 'p', 'r', 'x')",
    );
    assert.throws(() => inserir.run(''));
    assert.throws(() => inserir.run('x'.repeat(65)));
    inserir.run('r'.repeat(64));
    assert.throws(() => db.prepare('DELETE FROM usuarios WHERE id = 1').run(), /FOREIGN KEY/);
  } finally {
    db.close();
  }
});

test('duas subidas ao mesmo tempo sobre um banco novo aplicam cada migração uma vez', async () => {
  const caminho = arquivo('simultaneo');
  const modulo = new URL('../servidor/app-db/banco.js', import.meta.url).href;
  const codigo = `const { abrirAppDb } = await import(${JSON.stringify(modulo)}); abrirAppDb(process.argv[1]).close();`;
  const subir = () =>
    new Promise((ok) => {
      const filho = spawn(process.execPath, ['--input-type=module', '-e', codigo, caminho], { stdio: ['ignore', 'ignore', 'pipe'] });
      let erro = '';
      filho.stderr.on('data', (d) => {
        erro += d;
      });
      filho.on('close', (status) => ok({ status, erro }));
    });
  const resultados = await Promise.all([subir(), subir(), subir()]);
  for (const r of resultados) assert.equal(r.status, 0, r.erro);
  const db = new DatabaseSync(caminho);
  try {
    assert.deepEqual(
      db.prepare('SELECT versao FROM migracoes ORDER BY versao').all().map((l) => l.versao),
      MIGRACOES.map((m) => m.versao),
    );
    assert.equal(Number(db.prepare('SELECT count(*) AS n FROM usuarios').get().n), 6);
  } finally {
    db.close();
  }
});

test('banco com migração mais nova que o código é recusado com mensagem clara', () => {
  const caminho = arquivo('mais-novo');
  abrirAppDb(caminho).close();
  const db = new DatabaseSync(caminho);
  db.prepare("INSERT INTO migracoes (versao, nome, aplicada_em) VALUES (99, 'do-futuro', 'x')").run();
  db.close();
  assert.throws(() => abrirAppDb(caminho), /migração 99, mais nova que a última que este código conhece \(6\)/);
});

test('o gatilho recusa UPDATE direto que deixaria o portal sem administrador, e a restauração passa', () => {
  const db = abrirAppDb(arquivo('gatilho'));
  try {
    db.prepare('UPDATE usuarios SET ativo = 0 WHERE id = 6').run();
    assert.throws(() => db.prepare('UPDATE usuarios SET ativo = 0 WHERE id = 5').run(), /ultimo_administrador/);
    assert.throws(() => db.prepare("UPDATE usuarios SET perfil = 'gestor' WHERE id = 5").run(), /ultimo_administrador/);
    // Mudança que não mexe no último administrador continua livre.
    db.prepare("UPDATE usuarios SET perfil = 'gestor' WHERE id = 3").run();
    db.prepare("UPDATE usuarios SET nome = 'Elisa Fictícia' WHERE id = 5").run();

    // O caminho da aplicação continua devolvendo a regra, que a API transforma em 409.
    assert.throws(
      () => mudarPerfil(db, 5, 'analista'),
      (e) => e instanceof RegraDeUsuario && e.codigo === 'ultimo_administrador',
    );
    assert.throws(
      () => definirAtivo(db, 5, false, { porUsuarioId: 999 }),
      (e) => e instanceof RegraDeUsuario && e.codigo === 'ultimo_administrador',
    );

    const usuarios = restaurarDemo(db);
    assert.equal(usuarios.length, 6);
    assert.equal(usuarios.filter((u) => u.perfil === 'administrador' && u.ativo === 1).length, 2);
  } finally {
    db.close();
  }
});
