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
  {
    versao: 4,
    nome: 'notificacoes',
    sql: `
      -- Um evento por chave estável (tipo e data de corte, RF-20). A restrição única é o que impede a
      -- repetição: o evento e as notificações de cada usuário são gravados na mesma transação, e um
      -- segundo evento com a mesma chave não entra.
      CREATE TABLE eventos_notificacao (
        id          INTEGER PRIMARY KEY,
        chave       TEXT    NOT NULL UNIQUE,
        tipo        TEXT    NOT NULL CHECK (tipo IN ('dado_novo', 'falha', 'atraso')),
        data_corte  TEXT,
        carga_id    INTEGER REFERENCES cargas (id),
        momento     TEXT    NOT NULL,
        tipo_falha  TEXT    CHECK (tipo_falha IS NULL OR tipo_falha IN ('rede', 'origem', 'divergencia', 'interna')),
        base_em_uso TEXT
      );

      -- Uma notificação por evento e por usuário ativo com acesso. lida_em nulo é não lida.
      CREATE TABLE notificacoes (
        id         INTEGER PRIMARY KEY,
        evento_id  INTEGER NOT NULL REFERENCES eventos_notificacao (id),
        usuario_id INTEGER NOT NULL REFERENCES usuarios (id),
        lida_em    TEXT,
        UNIQUE (evento_id, usuario_id)
      );
      CREATE INDEX notificacoes_por_usuario ON notificacoes (usuario_id, id);
    `,
  },
  {
    versao: 5,
    nome: 'feedbacks',
    sql: `
      -- Voto em resposta do agente (RF-31), lido pela administração (RF-37). Um voto por usuário e
      -- por resposta: a restrição única segura a regra. Perfil, pergunta, resposta, SQL e modelo
      -- ficam como estavam no momento do voto; momento é o do último voto.
      --
      -- Para o bloco 8: pergunta, resposta, SQL e modelo vêm do registro que o servidor guarda da
      -- resposta, buscado por sessão e resposta_id, nunca do corpo do pedido. Trocar o voto é UPSERT
      -- em (usuario_id, resposta_id) que atualiza só voto e momento. Desfazer o primeiro voto apaga
      -- a linha.
      CREATE TABLE feedbacks (
        id          INTEGER PRIMARY KEY,
        resposta_id TEXT    NOT NULL CHECK (length(resposta_id) BETWEEN 1 AND 64),
        usuario_id  INTEGER NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
        perfil      TEXT    NOT NULL CHECK (perfil IN ('gestor', 'analista', 'administrador')),
        voto        TEXT    NOT NULL CHECK (voto IN ('util', 'nao_util')),
        pergunta    TEXT    NOT NULL,
        resposta    TEXT    NOT NULL,
        sql         TEXT,
        modelo      TEXT,
        momento     TEXT    NOT NULL,
        UNIQUE (usuario_id, resposta_id)
      );
      CREATE INDEX feedbacks_por_momento ON feedbacks (momento);
    `,
  },
  {
    versao: 6,
    nome: 'indice-do-log-e-trava-do-ultimo-administrador',
    sql: `
      -- O log da administração filtra por usuário e período.
      CREATE INDEX log_acesso_por_usuario_momento ON log_acesso (usuario_id, momento);

      -- Nenhuma consulta filtra nem ordena cargas por início: o histórico vai por id.
      DROP INDEX cargas_por_inicio;

      -- Segunda trava, no banco, para a regra que a aplicação já confere: nenhuma mudança de perfil
      -- ou de situação deixa o portal sem administrador ativo. Só olha UPDATE, então o DELETE da
      -- restauração da demonstração passa.
      CREATE TRIGGER usuarios_ultimo_administrador
        BEFORE UPDATE OF perfil, ativo ON usuarios
        WHEN OLD.perfil = 'administrador' AND OLD.ativo = 1
         AND (NEW.perfil <> 'administrador' OR NEW.ativo <> 1)
         AND (SELECT count(*) FROM usuarios
               WHERE perfil = 'administrador' AND ativo = 1 AND id <> OLD.id) = 0
      BEGIN
        SELECT RAISE(ABORT, 'ultimo_administrador');
      END;
    `,
  },
];
