// Usuários de demonstração: seis pessoas fictícias, duas por perfil. O sobrenome deixa claro que
// ninguém aqui existe.
//
// banco.js importa este arquivo e este importa emTransacao de lá. O ciclo é seguro porque
// emTransacao é declaração de função e só é chamada depois de os dois módulos carregarem.
import { emTransacao } from './banco.js';
import { ajustarAoTotal } from './paginacao.js';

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

// Contagem e inserção na mesma transação: duas subidas ao mesmo tempo sobre um banco novo não
// tentam semear duas vezes.
export function semearSeVazio(db) {
  emTransacao(db, () => {
    const { total } = db.prepare('SELECT count(*) AS total FROM usuarios').get();
    if (total === 0) inserirDemo(db);
  });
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

// Gestão de usuários pela administração (RF-35). As regras moram aqui, dentro da transação, para a
// tela e a API não conseguirem contorná-las: o último administrador ativo não é desativado nem
// rebaixado, e ninguém desativa o próprio usuário.
export const NOME_MINIMO_LETRAS = 2;
export const NOME_MAXIMO = 60;

export const MENSAGENS_USUARIO = Object.freeze({
  nome_curto: 'Escreva o nome com pelo menos 2 letras.',
  nome_longo: 'Escreva o nome com no máximo 60 caracteres.',
  perfil_invalido: 'Escolha um dos três perfis.',
  nao_encontrado: 'Este usuário não existe.',
  ultimo_administrador: 'Último administrador ativo: não pode ser desativado nem deixar de ser administrador.',
  proprio_usuario: 'Você não pode desativar o seu próprio usuário.',
});

export class RegraDeUsuario extends Error {
  constructor(codigo) {
    super(MENSAGENS_USUARIO[codigo]);
    this.codigo = codigo;
  }
}

const PERFIS_VALIDOS = new Set(['gestor', 'analista', 'administrador']);

// Espaços das pontas saem e espaços repetidos viram um, do jeito que a pessoa quis escrever.
export function normalizarNome(texto) {
  return String(texto ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function validarNovoUsuario({ nome, perfil }) {
  const limpo = normalizarNome(nome);
  if ((limpo.match(/\p{L}/gu) ?? []).length < NOME_MINIMO_LETRAS) throw new RegraDeUsuario('nome_curto');
  if (limpo.length > NOME_MAXIMO) throw new RegraDeUsuario('nome_longo');
  if (!PERFIS_VALIDOS.has(perfil)) throw new RegraDeUsuario('perfil_invalido');
  return { nome: limpo, perfil };
}

function linhaDeUsuario(db, id) {
  return db.prepare('SELECT id, nome, perfil, ativo, criado_em FROM usuarios WHERE id = ?').get(id) ?? null;
}

export function contarAdministradoresAtivos(db) {
  return Number(db.prepare("SELECT count(*) AS n FROM usuarios WHERE perfil = 'administrador' AND ativo = 1").get().n);
}

// O banco tem a mesma trava num gatilho (migração 6). Se ele recusar, a recusa vira a regra de
// sempre, e a API responde 409 como quando a aplicação percebe primeiro.
function comTravaDoBanco(fn) {
  try {
    return fn();
  } catch (erro) {
    if (/ultimo_administrador/.test(String(erro?.message))) throw new RegraDeUsuario('ultimo_administrador');
    throw erro;
  }
}

function ehUltimoAdministrador(db, usuario) {
  return usuario.perfil === 'administrador' && usuario.ativo === 1 && contarAdministradoresAtivos(db) <= 1;
}

// Lista da administração, inclusive os inativos, do mais novo para o mais antigo: quem acabou de
// ser criado aparece no topo.
export function listarParaAdministracao(db, paginacao) {
  const total = Number(db.prepare('SELECT count(*) AS n FROM usuarios').get().n);
  const { limite, deslocamento } = ajustarAoTotal(paginacao, total);
  const itens = db
    .prepare('SELECT id, nome, perfil, ativo, criado_em FROM usuarios ORDER BY id DESC LIMIT ? OFFSET ?')
    .all(limite, deslocamento)
    .map((l) => ({ ...l }));
  return { total, limite, deslocamento, itens, administradoresAtivos: contarAdministradoresAtivos(db) };
}

// Todos os usuários, para o filtro do log, que também precisa dos inativos.
export function opcoesDeUsuario(db) {
  return db
    .prepare('SELECT id, nome, ativo FROM usuarios ORDER BY nome, id')
    .all()
    .map((l) => ({ ...l }));
}

export function criarUsuario(db, dados) {
  const { nome, perfil } = validarNovoUsuario(dados);
  const agora = new Date().toISOString();
  const r = db
    .prepare('INSERT INTO usuarios (nome, perfil, ativo, criado_em, atualizado_em) VALUES (?, ?, 1, ?, ?)')
    .run(nome, perfil, agora, agora);
  return { ...linhaDeUsuario(db, Number(r.lastInsertRowid)) };
}

export function mudarPerfil(db, id, perfil) {
  if (!PERFIS_VALIDOS.has(perfil)) throw new RegraDeUsuario('perfil_invalido');
  return emTransacao(db, () => {
    const usuario = linhaDeUsuario(db, id);
    if (!usuario) throw new RegraDeUsuario('nao_encontrado');
    if (usuario.perfil === perfil) return { ...usuario };
    if (ehUltimoAdministrador(db, usuario)) throw new RegraDeUsuario('ultimo_administrador');
    comTravaDoBanco(() =>
      db.prepare('UPDATE usuarios SET perfil = ?, atualizado_em = ? WHERE id = ?').run(perfil, new Date().toISOString(), id),
    );
    return { ...linhaDeUsuario(db, id) };
  });
}

// Desativar encerra todas as sessões da pessoa na mesma transação. Repetir não muda nada.
export function definirAtivo(db, id, ativo, { porUsuarioId }) {
  return emTransacao(db, () => {
    const usuario = linhaDeUsuario(db, id);
    if (!usuario) throw new RegraDeUsuario('nao_encontrado');
    if (!ativo) {
      if (id === porUsuarioId) throw new RegraDeUsuario('proprio_usuario');
      if (ehUltimoAdministrador(db, usuario)) throw new RegraDeUsuario('ultimo_administrador');
    }
    if (usuario.ativo !== (ativo ? 1 : 0)) {
      comTravaDoBanco(() =>
        db.prepare('UPDATE usuarios SET ativo = ?, atualizado_em = ? WHERE id = ?').run(ativo ? 1 : 0, new Date().toISOString(), id),
      );
    }
    if (!ativo) db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(id);
    return { ...linhaDeUsuario(db, id) };
  });
}
