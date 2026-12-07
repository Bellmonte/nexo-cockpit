// Usuários de demonstração: seis pessoas fictícias, duas por perfil. O sobrenome deixa claro que
// ninguém aqui existe.

export const USUARIOS_DEMO = Object.freeze([
  { id: 1, nome: 'Alice Fictícia', perfil: 'gestor' },
  { id: 2, nome: 'Bruno Fictício', perfil: 'gestor' },
  { id: 3, nome: 'Carla Fictícia', perfil: 'analista' },
  { id: 4, nome: 'Davi Fictício', perfil: 'analista' },
  { id: 5, nome: 'Elisa Fictícia', perfil: 'administrador' },
  { id: 6, nome: 'Fábio Fictício', perfil: 'administrador' },
]);

function inserirDemo(db) {
  const agora = new Date().toISOString();
  const inserir = db.prepare(
    'INSERT INTO usuarios (id, nome, perfil, ativo, criado_em, atualizado_em) VALUES (?, ?, ?, 1, ?, ?)',
  );
  for (const u of USUARIOS_DEMO) inserir.run(u.id, u.nome, u.perfil, agora, agora);
}

export function semearSeVazio(db) {
  const { total } = db.prepare('SELECT count(*) AS total FROM usuarios').get();
  if (total === 0) inserirDemo(db);
}

// Volta os usuários ao estado de fábrica. Quem chama decide a transação.
export function restaurarUsuarios(db) {
  db.exec('DELETE FROM usuarios');
  inserirDemo(db);
}

export function listarUsuarios(db) {
  return db.prepare('SELECT id, nome, perfil, ativo FROM usuarios ORDER BY id').all();
}

// Lista da entrada: só quem está ativo, na ordem dos grupos da tela e por nome dentro de cada um.
export function listarUsuariosAtivos(db) {
  return db
    .prepare(
      `SELECT id, nome, perfil FROM usuarios
        WHERE ativo = 1
        ORDER BY CASE perfil WHEN 'gestor' THEN 1 WHEN 'analista' THEN 2 WHEN 'administrador' THEN 3 ELSE 4 END,
                 nome, id`,
    )
    .all();
}
