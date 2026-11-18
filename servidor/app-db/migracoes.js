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
];
