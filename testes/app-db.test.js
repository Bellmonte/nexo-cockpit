// Base da aplicação: WAL ligado, migração idempotente, usuários de demonstração e restauração do
// estado inicial. Também confere a leitura da configuração.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { PASTAS, absolutoDaRaiz } from '../servidor/caminhos.js';
import { abrirAppDb } from '../servidor/app-db/banco.js';
import { MIGRACOES } from '../servidor/app-db/migracoes.js';
import { restaurarDemo } from '../servidor/app-db/demo.js';
import { USUARIOS_DEMO, listarUsuarios } from '../servidor/app-db/usuarios.js';
import { lerConfig } from '../servidor/config.js';
import { limparRaiz, prepararRaiz } from './apoio.js';

let raiz;
let db;

before(async () => {
  raiz = await prepararRaiz();
  db = abrirAppDb(absolutoDaRaiz(raiz, PASTAS.appDb));
});

after(async () => {
  db?.close();
  await limparRaiz(raiz);
});

test('a base da aplicação abre em WAL e com chave estrangeira ligada', () => {
  assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
});

test('abrir de novo não reaplica migração nem duplica usuário', () => {
  const outra = abrirAppDb(absolutoDaRaiz(raiz, PASTAS.appDb));
  try {
    assert.equal(outra.prepare('SELECT count(*) AS n FROM migracoes').get().n, MIGRACOES.length);
    assert.equal(outra.prepare('SELECT count(*) AS n FROM usuarios').get().n, 6);
  } finally {
    outra.close();
  }
});

test('são seis usuários fictícios, dois por perfil, todos ativos', () => {
  const usuarios = listarUsuarios(db);
  assert.equal(usuarios.length, 6);
  for (const perfil of ['gestor', 'analista', 'administrador']) {
    assert.equal(usuarios.filter((u) => u.perfil === perfil).length, 2, perfil);
  }
  assert.ok(usuarios.every((u) => u.ativo === 1));
});

test('restaurar a demonstração desfaz mudança de perfil, desativação e usuário criado', () => {
  db.prepare("UPDATE usuarios SET perfil = 'gestor' WHERE id = 5").run();
  db.prepare('UPDATE usuarios SET ativo = 0 WHERE id = 3').run();
  db.prepare(
    "INSERT INTO usuarios (nome, perfil, ativo, criado_em, atualizado_em) VALUES ('Extra Fictício', 'analista', 1, 'x', 'x')",
  ).run();

  const usuarios = restaurarDemo(db);
  assert.deepEqual(
    usuarios.map(({ id, nome, perfil, ativo }) => ({ id, nome, perfil, ativo })),
    USUARIOS_DEMO.map((u) => ({ ...u, ativo: 1 })),
  );
});

test('o perfil fora dos três previstos é recusado pelo banco', () => {
  assert.throws(() =>
    db.prepare(
      "INSERT INTO usuarios (nome, perfil, ativo, criado_em, atualizado_em) VALUES ('X', 'visitante', 1, 'x', 'x')",
    ).run(),
  );
});

test('a configuração usa os padrões e recusa valor inválido', () => {
  const padrao = lerConfig({});
  assert.equal(padrao.porta, 3000);
  assert.equal(padrao.base.modo, 'snapshot');
  assert.equal(padrao.base.toleranciaUtc, '08:00');
  assert.equal(padrao.llm.chaveConfigurada, false);
  assert.throws(() => lerConfig({ BASE_MODO: 'outro' }), /BASE_MODO/);
  assert.throws(() => lerConfig({ PORTA: 'abc' }), /PORTA/);
  assert.throws(() => lerConfig({ FEED_TOLERANCIA_UTC: '25:00' }), /FEED_TOLERANCIA_UTC/);
  assert.equal(path.isAbsolute(PASTAS.appDb), false, 'a base da aplicação é caminho relativo');
});
