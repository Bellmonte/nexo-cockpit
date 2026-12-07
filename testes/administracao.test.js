// Administração (RF-35, RF-36 e RF-37, H-15 e H-16): só o administrador entra, na página, na API e
// no código da área; gestão de usuários com as travas do último administrador e do próprio usuário;
// desativar encerra as sessões; log paginado com grampo, filtros e só os campos previstos; feedbacks
// filtrados com resumo. Todo dado de teste é sintético e nenhum teste sai para a rede.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { restaurarDemo } from '../servidor/app-db/demo.js';
import { RegraDeUsuario, definirAtivo } from '../servidor/app-db/usuarios.js';
import { entrarComo, limparRaiz, pedir, prepararRaiz, subirPortal } from './apoio.js';
import { estatico } from '../servidor/estaticos.js';

const API = '/api/administracao';
const PAGINAS = ['/administracao', '/administracao/log', '/administracao/feedbacks'];
const SCRIPTS = [
  '/restrito/js/paginas/administracao-usuarios.js',
  '/restrito/js/paginas/administracao-log.js',
  '/restrito/js/paginas/administracao-feedbacks.js',
  '/restrito/js/comum/administracao.js',
];

let raiz;
let portal;

function db() {
  return portal.ctx.appDb;
}

async function json(caminho, cookie, { metodo = 'GET', corpo, cabecalhos = {} } = {}) {
  const headers = { ...cabecalhos };
  if (cookie) headers.cookie = cookie;
  if (corpo !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(`${portal.base}${caminho}`, {
    method: metodo,
    headers,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    redirect: 'manual',
  });
  const texto = await r.text();
  return { status: r.status, corpo: texto ? JSON.parse(texto) : null, texto };
}

function contar(sql, ...valores) {
  return Number(db().prepare(sql).get(...valores).n);
}

// Volta ao estado de fábrica e abre as sessões de novo.
async function reiniciar() {
  restaurarDemo(db());
  return {
    gestor: await entrarComo(portal.base, 1),
    analista: await entrarComo(portal.base, 3),
    admin: await entrarComo(portal.base, 5),
    outroAdmin: await entrarComo(portal.base, 6),
  };
}

before(async () => {
  raiz = await prepararRaiz();
  portal = await subirPortal(raiz);
});

after(async () => {
  await portal?.derrubar();
  await limparRaiz(raiz);
});

describe('permissão', () => {
  test('gestor e analista recebem 403 com evento no log, na página, na API e no código da área', async () => {
    const s = await reiniciar();
    const pedidos = [
      ['GET', `${API}/usuarios`],
      ['GET', `${API}/usuarios/opcoes`],
      ['POST', `${API}/usuarios`],
      ['PATCH', `${API}/usuarios/1`],
      ['POST', `${API}/usuarios/1/desativar`],
      ['POST', `${API}/usuarios/1/reativar`],
      ['GET', `${API}/log`],
      ['GET', `${API}/feedbacks`],
    ];
    for (const [perfil, cookie, id] of [
      ['gestor', s.gestor, 1],
      ['analista', s.analista, 3],
    ]) {
      for (const [metodo, caminho] of pedidos) {
        const antes = contar("SELECT count(*) AS n FROM log_acesso WHERE evento = 'acesso_negado' AND usuario_id = ?", id);
        const r = await json(caminho, cookie, { metodo, corpo: metodo === 'GET' ? undefined : { perfil: 'administrador' } });
        assert.equal(r.status, 403, `${perfil} ${metodo} ${caminho}`);
        const depois = contar("SELECT count(*) AS n FROM log_acesso WHERE evento = 'acesso_negado' AND usuario_id = ?", id);
        assert.equal(depois, antes + 1, `${perfil} ${metodo} ${caminho} no log`);
      }
      for (const caminho of [...PAGINAS, ...SCRIPTS]) {
        const r = await pedir(portal.base, caminho, { cookie });
        assert.equal(r.status, 403, `${perfil} ${caminho}`);
        await r.arrayBuffer();
      }
    }
    // Nada mudou com as tentativas.
    assert.equal(contar("SELECT count(*) AS n FROM usuarios WHERE perfil = 'administrador' AND ativo = 1"), 2);
    assert.equal(contar('SELECT count(*) AS n FROM usuarios WHERE ativo = 1'), 6);
  });

  test('sem sessão a API responde 401, e o administrador entra em tudo', async () => {
    const s = await reiniciar();
    assert.equal((await json(`${API}/usuarios`)).status, 401);
    for (const caminho of [`${API}/usuarios`, `${API}/usuarios/opcoes`, `${API}/log`, `${API}/feedbacks`]) {
      assert.equal((await json(caminho, s.admin)).status, 200, caminho);
    }
    for (const [caminho, script] of PAGINAS.map((p, i) => [p, SCRIPTS[i]])) {
      const r = await pedir(portal.base, caminho, { cookie: s.admin });
      assert.equal(r.status, 200, caminho);
      const html = await r.text();
      assert.ok(html.includes(`src="${estatico(script)}"`), `${caminho} carrega ${script}`);
      assert.match(html, /<h1>Administração<\/h1>/);
      assert.doesNotMatch(html, /style=/);
    }
    for (const script of SCRIPTS) {
      const r = await pedir(portal.base, script, { cookie: s.admin });
      assert.equal(r.status, 200, script);
      assert.match(r.headers.get('content-type'), /javascript/);
      await r.arrayBuffer();
    }
  });
});

describe('usuários', () => {
  test('lista os seis, com a marca de quem pede e sem último administrador enquanto há dois', async () => {
    const s = await reiniciar();
    const r = await json(`${API}/usuarios`, s.admin);
    assert.equal(r.corpo.total, 6);
    assert.equal(r.corpo.administradoresAtivos, 2);
    assert.deepEqual(
      r.corpo.itens.map((u) => u.id),
      [6, 5, 4, 3, 2, 1],
    );
    assert.deepEqual(Object.keys(r.corpo.itens[0]).sort(), ['ativo', 'criadoEm', 'id', 'nome', 'perfil', 'ultimoAdministrador', 'voce']);
    assert.deepEqual(
      r.corpo.itens.filter((u) => u.voce).map((u) => u.id),
      [5],
    );
    assert.equal(
      r.corpo.itens.some((u) => u.ultimoAdministrador),
      false,
    );
  });

  test('criar valida nome e perfil, normaliza espaços e não duplica com a mesma chave', async () => {
    const s = await reiniciar();
    for (const [corpo, campo] of [
      [{ nome: ' a ', perfil: 'analista' }, 'nome'],
      [{ nome: '12', perfil: 'analista' }, 'nome'],
      [{ nome: 'x'.repeat(61), perfil: 'analista' }, 'nome'],
      [{ nome: 'Gabriela Fictícia', perfil: 'chefe' }, 'perfil'],
      [{ nome: 'Gabriela Fictícia' }, 'perfil'],
    ]) {
      const r = await json(`${API}/usuarios`, s.admin, { metodo: 'POST', corpo });
      assert.equal(r.status, 400, JSON.stringify(corpo));
      assert.equal(r.corpo.campo, campo);
      assert.ok(r.corpo.erro);
    }
    assert.equal(contar('SELECT count(*) AS n FROM usuarios'), 6);

    const chave = { 'Idempotency-Key': 'chave-de-teste-0001' };
    const um = await json(`${API}/usuarios`, s.admin, { metodo: 'POST', corpo: { nome: '  Gabriela   Fictícia ', perfil: 'analista' }, cabecalhos: chave });
    const dois = await json(`${API}/usuarios`, s.admin, { metodo: 'POST', corpo: { nome: '  Gabriela   Fictícia ', perfil: 'analista' }, cabecalhos: chave });
    assert.equal(um.status, 201);
    assert.equal(dois.status, 201);
    assert.equal(um.corpo.usuario.nome, 'Gabriela Fictícia');
    assert.equal(dois.corpo.usuario.id, um.corpo.usuario.id);
    assert.equal(contar('SELECT count(*) AS n FROM usuarios'), 7);

    // A pessoa criada aparece no topo da lista e já pode entrar.
    const lista = await json(`${API}/usuarios`, s.admin);
    assert.equal(lista.corpo.itens[0].id, um.corpo.usuario.id);
    const entrada = await json('/api/entrada/usuarios');
    assert.ok(entrada.corpo.usuarios.some((u) => u.id === um.corpo.usuario.id));
  });

  test('H-15: o único administrador cria, promove e não consegue se desativar nem se rebaixar', async () => {
    const s = await reiniciar();
    // Elisa desativa o Fábio, e a sessão dele termina.
    const desativa = await json(`${API}/usuarios/6/desativar`, s.admin, { metodo: 'POST' });
    assert.equal(desativa.status, 200);
    assert.equal(desativa.corpo.usuario.ativo, false);
    assert.equal((await json('/api/notificacoes/resumo', s.outroAdmin)).status, 401);

    const lista = await json(`${API}/usuarios`, s.admin);
    assert.equal(lista.corpo.itens.find((u) => u.id === 5).ultimoAdministrador, true);

    const criado = await json(`${API}/usuarios`, s.admin, { metodo: 'POST', corpo: { nome: 'Hugo Fictício', perfil: 'analista' } });
    assert.equal(criado.status, 201);
    const promovido = await json(`${API}/usuarios/${criado.corpo.usuario.id}`, s.admin, { metodo: 'PATCH', corpo: { perfil: 'gestor' } });
    assert.equal(promovido.status, 200);
    assert.equal(promovido.corpo.usuario.perfil, 'gestor');

    const seDesativar = await json(`${API}/usuarios/5/desativar`, s.admin, { metodo: 'POST' });
    assert.equal(seDesativar.status, 409);
    assert.equal(seDesativar.corpo.codigo, 'proprio_usuario');
    const seRebaixar = await json(`${API}/usuarios/5`, s.admin, { metodo: 'PATCH', corpo: { perfil: 'analista' } });
    assert.equal(seRebaixar.status, 409);
    assert.equal(seRebaixar.corpo.codigo, 'ultimo_administrador');
    assert.equal(seRebaixar.corpo.erro, 'Último administrador ativo: não pode ser desativado nem deixar de ser administrador.');
    assert.equal(contar("SELECT count(*) AS n FROM usuarios WHERE perfil = 'administrador' AND ativo = 1"), 1);
  });

  test('a trava do último administrador vale na base, mesmo sem passar pela tela', async () => {
    await reiniciar();
    db().prepare('UPDATE usuarios SET ativo = 0 WHERE id = 6').run();
    assert.throws(
      () => definirAtivo(db(), 5, false, { porUsuarioId: 999 }),
      (erro) => erro instanceof RegraDeUsuario && erro.codigo === 'ultimo_administrador',
    );
  });

  test('com outro administrador ativo, rebaixar a si mesmo funciona e tira o acesso na hora', async () => {
    const s = await reiniciar();
    const r = await json(`${API}/usuarios/5`, s.admin, { metodo: 'PATCH', corpo: { perfil: 'analista' } });
    assert.equal(r.status, 200);
    assert.equal(r.corpo.perdeuAcesso, true);
    assert.equal((await json(`${API}/usuarios`, s.admin)).status, 403);
  });

  test('desativar encerra as sessões e tira da entrada; reativar devolve a entrada, não a sessão', async () => {
    const s = await reiniciar();
    const outraSessao = await entrarComo(portal.base, 3);
    assert.equal(contar('SELECT count(*) AS n FROM sessoes WHERE usuario_id = 3'), 2);

    const r = await json(`${API}/usuarios/3/desativar`, s.admin, { metodo: 'POST' });
    assert.equal(r.status, 200);
    assert.equal(contar('SELECT count(*) AS n FROM sessoes WHERE usuario_id = 3'), 0);
    for (const cookie of [s.analista, outraSessao]) {
      assert.equal((await json('/api/notificacoes/resumo', cookie)).status, 401);
    }
    assert.equal(
      (await json('/api/entrada/usuarios')).corpo.usuarios.some((u) => u.id === 3),
      false,
    );
    const negado = await json('/api/sessao', undefined, { metodo: 'POST', corpo: { usuarioId: 3 } });
    assert.equal(negado.status, 409);

    // Repetir não muda nada.
    assert.equal((await json(`${API}/usuarios/3/desativar`, s.admin, { metodo: 'POST' })).status, 200);

    const volta = await json(`${API}/usuarios/3/reativar`, s.admin, { metodo: 'POST' });
    assert.equal(volta.status, 200);
    assert.equal(volta.corpo.usuario.ativo, true);
    assert.equal((await json('/api/notificacoes/resumo', s.analista)).status, 401, 'a sessão antiga continua encerrada');
    const nova = await entrarComo(portal.base, 3);
    assert.equal((await json('/api/notificacoes/resumo', nova)).status, 200);
  });

  test('id inexistente responde 404, e perfil inválido 400', async () => {
    const s = await reiniciar();
    for (const caminho of [`${API}/usuarios/999/desativar`, `${API}/usuarios/abc/reativar`, `${API}/usuarios/0/desativar`]) {
      assert.equal((await json(caminho, s.admin, { metodo: 'POST' })).status, 404, caminho);
    }
    assert.equal((await json(`${API}/usuarios/999`, s.admin, { metodo: 'PATCH', corpo: { perfil: 'gestor' } })).status, 404);
    assert.equal((await json(`${API}/usuarios/1`, s.admin, { metodo: 'PATCH', corpo: { perfil: 'dono' } })).status, 400);
  });
});

describe('log de acesso', () => {
  const EVENTOS = ['entrada', 'pagina', 'pagina', 'acesso_negado', 'saida'];
  let s;
  let gerados;

  // 130 eventos sintéticos, um por hora a partir de 01/11/2026 10:00 UTC.
  function semear() {
    db().exec('DELETE FROM log_acesso');
    const inserir = db().prepare('INSERT INTO log_acesso (momento, evento, usuario_id, perfil, rota) VALUES (?, ?, ?, ?, ?)');
    gerados = [];
    for (let i = 0; i < 130; i++) {
      const momento = new Date(Date.UTC(2026, 10, 1, 10 + i)).toISOString();
      const usuarioId = (i % 4) + 1;
      const evento = EVENTOS[i % EVENTOS.length];
      const perfil = usuarioId <= 2 ? 'gestor' : 'analista';
      inserir.run(momento, evento, usuarioId, perfil, `/rota-${i}`);
      gerados.push({ momento, usuarioId, evento });
    }
  }

  before(async () => {
    s = await reiniciar();
    semear();
  });

  test('pagina de 50, do mais recente para o mais antigo, com o total', async () => {
    const r = await json(`${API}/log`, s.admin);
    assert.equal(r.corpo.total, 130);
    assert.equal(r.corpo.limite, 50);
    assert.equal(r.corpo.deslocamento, 0);
    assert.equal(r.corpo.itens.length, 50);
    assert.equal(r.corpo.itens[0].rota, '/rota-129');
    const segunda = await json(`${API}/log?deslocamento=50`, s.admin);
    assert.equal(segunda.corpo.itens[0].rota, '/rota-79');
  });

  test('limite e deslocamento são grampeados num intervalo seguro', async () => {
    const casos = [
      ['limite=1000', 100, 0, 100],
      ['limite=0', 1, 0, 1],
      ['limite=-3', 1, 0, 1],
      ['limite=abc', 50, 0, 50],
      ['deslocamento=-5', 50, 0, 50],
      ['deslocamento=99999999999', 50, 100, 30],
      ['deslocamento=129&limite=50', 50, 100, 30],
      ['deslocamento=1e3', 50, 0, 50],
    ];
    for (const [busca, limite, deslocamento, quantos] of casos) {
      const r = await json(`${API}/log?${busca}`, s.admin);
      assert.equal(r.status, 200, busca);
      assert.equal(r.corpo.limite, limite, busca);
      assert.equal(r.corpo.deslocamento, deslocamento, busca);
      assert.equal(r.corpo.itens.length, quantos, busca);
      assert.equal(r.corpo.total, 130, busca);
    }
  });

  test('filtra por evento, usuário e período, e H-16: acesso negado num período', async () => {
    const negados = await json(`${API}/log?evento=acesso_negado&limite=100`, s.admin);
    assert.equal(negados.corpo.total, gerados.filter((g) => g.evento === 'acesso_negado').length);
    assert.ok(negados.corpo.itens.every((i) => i.evento === 'acesso_negado'));

    const doBruno = await json(`${API}/log?usuario=2&limite=100`, s.admin);
    assert.equal(doBruno.corpo.total, gerados.filter((g) => g.usuarioId === 2).length);
    assert.ok(doBruno.corpo.itens.every((i) => i.usuario.id === 2 && i.usuario.nome === 'Bruno Fictício'));

    const de = '2026-11-02T00:00:00.000Z';
    const ate = '2026-11-03T00:00:00.000Z';
    const noDia = gerados.filter((g) => g.momento >= de && g.momento < ate);
    const dia = await json(`${API}/log?de=${de}&ate=${ate}&limite=100`, s.admin);
    assert.equal(dia.corpo.total, noDia.length);
    assert.equal(dia.corpo.total, 24);

    const combinado = await json(`${API}/log?evento=acesso_negado&de=${de}&ate=${ate}`, s.admin);
    assert.equal(combinado.corpo.total, noDia.filter((g) => g.evento === 'acesso_negado').length);
    assert.ok(combinado.corpo.itens.every((i) => i.evento === 'acesso_negado' && i.momento >= de && i.momento < ate));
  });

  test('filtro inválido responde 400', async () => {
    for (const busca of [
      'evento=apagou',
      'usuario=abc',
      'usuario=0',
      'de=ontem',
      'de=2026-11-02',
      'de=2026-11-03T00:00:00.000Z&ate=2026-11-02T00:00:00.000Z',
    ]) {
      const r = await json(`${API}/log?${busca}`, s.admin);
      assert.equal(r.status, 400, busca);
    }
  });

  test('cada evento expõe só usuário, perfil, data e hora, evento e rota: sem IP, sem sessão, sem consulta da URL', async () => {
    db().exec('DELETE FROM log_acesso');
    await pedir(portal.base, '/?busca=texto-que-nao-pode-vazar', { cookie: s.admin }).then((r) => r.arrayBuffer());
    const r = await json(`${API}/log`, s.admin);
    assert.equal(r.corpo.total, 1);
    const [item] = r.corpo.itens;
    assert.deepEqual(Object.keys(item).sort(), ['evento', 'id', 'momento', 'perfil', 'rota', 'usuario']);
    assert.deepEqual(Object.keys(item.usuario).sort(), ['ativo', 'id', 'nome']);
    assert.equal(item.rota, '/');
    assert.doesNotMatch(r.texto, /texto-que-nao-pode-vazar|127\.0\.0\.1|nexo_sessao|id_hash/i);
    const colunas = db()
      .prepare('PRAGMA table_info(log_acesso)')
      .all()
      .map((c) => c.name);
    assert.equal(
      colunas.some((c) => /ip|endereco/i.test(c)),
      false,
    );
    semear();
  });
});

describe('feedbacks', () => {
  let s;

  function semear() {
    db().exec('DELETE FROM feedbacks');
    const inserir = db().prepare(
      `INSERT INTO feedbacks (resposta_id, usuario_id, perfil, voto, pergunta, resposta, sql, momento)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const linhas = [
      ['r-1', 1, 'gestor', 'util', '2026-11-10T12:00:00.000Z'],
      ['r-2', 1, 'gestor', 'nao_util', '2026-11-11T12:00:00.000Z'],
      ['r-3', 3, 'analista', 'util', '2026-11-12T12:00:00.000Z'],
      ['r-4', 3, 'analista', 'util', '2026-11-13T12:00:00.000Z'],
      ['r-5', 5, 'administrador', 'nao_util', '2026-11-14T12:00:00.000Z'],
      ['r-6', 5, 'administrador', 'util', '2026-11-15T12:00:00.000Z'],
    ];
    for (const [resposta, usuario, perfil, voto, momento] of linhas) {
      inserir.run(resposta, usuario, perfil, voto, `Pergunta sintética ${resposta}`, `Resposta sintética ${resposta}`, 'SELECT 1', momento);
    }
  }

  before(async () => {
    s = await reiniciar();
  });

  test('sem nenhum voto, a lista vem vazia com o resumo zerado', async () => {
    const r = await json(`${API}/feedbacks`, s.admin);
    assert.deepEqual(r.corpo, { total: 0, uteis: 0, naoUteis: 0, limite: 50, deslocamento: 0, itens: [] });
  });

  test('H-17: filtra por voto e por período, com o resumo do mesmo filtro', async () => {
    semear();
    const todos = await json(`${API}/feedbacks`, s.admin);
    assert.equal(todos.corpo.total, 6);
    assert.equal(todos.corpo.uteis, 4);
    assert.equal(todos.corpo.naoUteis, 2);
    assert.equal(todos.corpo.itens[0].pergunta, 'Pergunta sintética r-6');
    assert.deepEqual(Object.keys(todos.corpo.itens[0]).sort(), ['id', 'modelo', 'momento', 'perfil', 'pergunta', 'resposta', 'sql', 'usuario', 'voto']);

    const negativos = await json(`${API}/feedbacks?voto=nao_util`, s.admin);
    assert.equal(negativos.corpo.total, 2);
    assert.equal(negativos.corpo.uteis, 0);
    assert.ok(negativos.corpo.itens.every((i) => i.voto === 'nao_util' && i.pergunta && i.resposta && i.sql));

    const periodo = await json(`${API}/feedbacks?de=2026-11-11T00:00:00.000Z&ate=2026-11-14T00:00:00.000Z`, s.admin);
    assert.equal(periodo.corpo.total, 3);

    assert.equal((await json(`${API}/feedbacks?voto=talvez`, s.admin)).status, 400);
    const pagina = await json(`${API}/feedbacks?limite=2&deslocamento=4`, s.admin);
    assert.equal(pagina.corpo.itens.length, 2);
  });

  test('um voto por usuário e por resposta, garantido pela base', async () => {
    semear();
    assert.throws(() =>
      db()
        .prepare(
          "INSERT INTO feedbacks (resposta_id, usuario_id, perfil, voto, pergunta, resposta, momento) VALUES ('r-1', 1, 'gestor', 'util', 'p', 'r', 'x')",
        )
        .run(),
    );
  });

  test('restaurar a demonstração apaga os feedbacks e o usuário criado', async () => {
    semear();
    await json(`${API}/usuarios`, s.admin, { metodo: 'POST', corpo: { nome: 'Íris Fictícia', perfil: 'gestor' } });
    restaurarDemo(db());
    assert.equal(contar('SELECT count(*) AS n FROM feedbacks'), 0);
    assert.equal(contar('SELECT count(*) AS n FROM usuarios'), 6);
  });
});
