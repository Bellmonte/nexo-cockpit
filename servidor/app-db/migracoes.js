// Migrações da base da aplicação, aplicadas em ordem e uma única vez cada. Migração publicada não
// muda: alteração de esquema entra como migração nova no fim da lista.

export const MIGRACOES = [
  {
    versao: 1,
    nome: 'inicial',
    sql: `
      CREATE TABLE usuarios (
        id            INTEGER PRIMARY KEY,
        nome          TEXT    NOT NULL,
        perfil        TEXT    NOT NULL CHECK (perfil IN ('gestor', 'analista', 'administrador')),
        ativo         INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
        criado_em     TEXT    NOT NULL,
        atualizado_em TEXT    NOT NULL
      );

      -- Uma linha por execução da carga, com o desfecho dela.
      CREATE TABLE cargas (
        id             INTEGER PRIMARY KEY,
        modo           TEXT NOT NULL CHECK (modo IN ('snapshot', 'feed')),
        gatilho        TEXT NOT NULL CHECK (gatilho IN ('subida', 'manual', 'agendada', 'comando')),
        inicio         TEXT NOT NULL,
        fim            TEXT,
        resultado      TEXT CHECK (resultado IN ('dado_novo', 'sem_alteracao', 'falha')),
        data_corte     TEXT,
        arquivo        TEXT,
        hash_manifesto TEXT,
        motivo         TEXT
      );
      CREATE INDEX cargas_por_inicio ON cargas (inicio);

      -- Ponteiro para o arquivo analítico em uso. Linha única, trocada numa transação só depois
      -- de a carga nova ser validada.
      CREATE TABLE base_ativa (
        id             INTEGER PRIMARY KEY CHECK (id = 1),
        carga_id       INTEGER NOT NULL REFERENCES cargas (id),
        arquivo        TEXT    NOT NULL,
        origem         TEXT    NOT NULL CHECK (origem IN ('snapshot', 'feed')),
        data_corte     TEXT    NOT NULL,
        hash_manifesto TEXT    NOT NULL,
        ativada_em     TEXT    NOT NULL
      );
    `,
  },
  {
    versao: 2,
    nome: 'sessoes-e-log-de-acesso',
    sql: `
      -- Sessão da entrada simulada. O cookie leva um identificador aleatório e a base guarda só o
      -- hash dele, para que ler a base não permita assumir a sessão de ninguém.
      CREATE TABLE sessoes (
        id_hash    TEXT    PRIMARY KEY,
        usuario_id INTEGER NOT NULL REFERENCES usuarios (id),
        criada_em  TEXT    NOT NULL,
        expira_em  TEXT    NOT NULL
      );
      CREATE INDEX sessoes_por_usuario ON sessoes (usuario_id);

      -- Log de acesso: entrada, saída, página aberta e acesso negado. O perfil é o do momento do
      -- evento, e nenhum endereço de rede é gravado.
      CREATE TABLE log_acesso (
        id         INTEGER PRIMARY KEY,
        momento    TEXT    NOT NULL,
        evento     TEXT    NOT NULL CHECK (evento IN ('entrada', 'saida', 'pagina', 'acesso_negado')),
        usuario_id INTEGER REFERENCES usuarios (id),
        perfil     TEXT,
        rota       TEXT    NOT NULL
      );
      CREATE INDEX log_acesso_por_momento ON log_acesso (momento);
    `,
  },
  {
    versao: 3,
    nome: 'tipo-de-falha-da-carga',
    sql: `
      -- Tipo da falha de cada execução: rede (o feed não respondeu, que é o modo offline), origem,
      -- divergencia (arquivo e manifesto não batem, o que dá direito a uma repetição) e interna.
      -- Execução anterior a esta migração fica sem tipo.
      ALTER TABLE cargas ADD COLUMN tipo_falha TEXT
        CHECK (tipo_falha IS NULL OR tipo_falha IN ('rede', 'origem', 'divergencia', 'interna'));
      CREATE INDEX cargas_por_modo ON cargas (modo, id);
    `,
  },
];
