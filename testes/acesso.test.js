// Autorização no servidor (RF-03 e RF-04): a matriz de acesso perfil por perfil, nas páginas, na
// API e no código de área restrita; 403 em JSON na API, página de acesso negado no navegador e o
// evento no log, sem IP; e negação quando o perfil não pode ser resolvido (ajuste A1).
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { restaurarDemo } from '../servidor/app-db/demo.js';
import { AREAS, PERFIS, pode } from '../servidor/acesso/matriz.js';
import { areaDaApi, areaDaPagina, normalizarCaminho } from '../servidor/acesso/rotas.js';
import { entrarComo, limparRaiz, pedir, prepararRaiz, subirPortal } from './apoio.js';

// Os usuários de fábrica: 1 é gestor, 3 é analista e 5 é administrador.
const USUARIO_DO_PERFIL = { gestor: 1, analista: 3, administrador: 5 };

// A matriz do PRD, escrita de forma independente do código.
const MATRIZ_ESPERADA = {
  paineis: { gestor: true, analista: true, administrador: true },
  agente: { gestor: true, analista: true, administrador: true },
  notificacoes: { gestor: true, analista: true, administrador: true },
  monitoramento: { gestor: false, analista: true, administrador: true },
  monitoramento_atualizar: { gestor: false, analista: false, administrador: true },
  power_bi: { gestor: false, analista: true, administrador: true },
  administracao: { gestor: false, analista: false, administrador: true },
};

const PAGINAS = {
  '/': 'paineis',
  '/vendedores-e-regioes': 'paineis',
  '/agente': 'agente',
  '/notificacoes': 'notificacoes',
  '/monitoramento': 'monitoramento',
  '/power-bi': 'power_bi',
  '/administracao': 'administracao',
};

let raiz;
let portal;
let base;
let db;

before(async () => {
  raiz = await prepararRaiz();
  portal = await subirPortal(raiz);
  base = portal.base;
  db = portal.ctx.appDb;
});

after(async () => {
  await portal.derrubar();
  await limparRaiz(raiz);
});

beforeEach(() => {
  restaurarDemo(db);
});

function negadosNoLog() {
  return db.prepare("SELECT usuario_id, perfil, rota FROM log_acesso WHERE evento = 'acesso_negado' ORDER BY id").all().map((l) => ({ ...l }));
}

test('a matriz de acesso é a do PRD, perfil por perfil', () => {
  assert.deepEqual(Object.keys(AREAS).sort(), Object.keys(MATRIZ_ESPERADA).sort());
  for (const [area, porPerfil] of Object.entries(MATRIZ_ESPERADA)) {
    for (const [perfil, esperado] of Object.entries(porPerfil)) {
      assert.equal(pode(perfil, area), esperado, `${perfil} em ${area}`);
    }
  }
  assert.deepEqual(Object.keys(PERFIS), ['gestor', 'analista', 'administrador']);
});

test('perfil ou área fora da matriz nunca libera', () => {
  for (const perfil of [undefined, null, '', 'visitante', 'GESTOR', 'constructor', '__proto__', 42, {}]) {
    for (const area of Object.keys(AREAS)) assert.equal(pode(perfil, area), false, `${String(perfil)} em ${area}`);
  }
  for (const area of [undefined, '', 'tudo', 'toString', '__proto__']) {
    assert.equal(pode('administrador', area), false, String(area));
  }
});

test('o endereço é normalizado antes de escolher a regra', () => {
  assert.equal(normalizarCaminho('/ADMINISTRACAO/'), '/administracao');
  assert.equal(normalizarCaminho('/%61dministracao'), '/administracao');
  assert.equal(normalizarCaminho('//administracao//usuarios'), '/administracao/usuarios');
  assert.equal(normalizarCaminho('/agente/../administracao'), '/administracao');
  assert.equal(normalizarCaminho('/%E0%A4%A'), null);
  assert.equal(areaDaPagina('/administracao/usuarios'), 'administracao');
  assert.equal(areaDaPagina('/administracaox'), null);
  assert.equal(areaDaApi('/api/monitoramento/estado', 'GET'), 'monitoramento');
  assert.equal(areaDaApi('/api/monitoramento/atualizar', 'POST'), 'monitoramento_atualizar');
  assert.equal(areaDaApi('/api/saude', 'GET'), null);
});

test('nas páginas, cada perfil abre o que a matriz libera e recebe 403 no resto', async () => {
  for (const [perfil, id] of Object.entries(USUARIO_DO_PERFIL)) {
    const cookie = await entrarComo(base, id);
    for (const [caminho, area] of Object.entries(PAGINAS)) {
      const r = await pedir(base, caminho, { cookie });
      const esperado = MATRIZ_ESPERADA[area][perfil] ? 200 : 403;
      assert.equal(r.status, esperado, `${perfil} em ${caminho}`);
      assert.match(r.headers.get('content-type'), /text\/html/);
    }
  }
});

test('na API, cada perfil passa pela matriz, inclusive em rota que ainda não existe', async () => {
  const casos = [
    // A administração já existe (bloco 9); a matriz é conferida numa rota do mesmo prefixo que não existe.
    { caminho: '/api/administracao/inexistente', metodo: 'GET', area: 'administracao' },
    { caminho: '/api/power-bi', metodo: 'GET', area: 'power_bi' },
    // O monitoramento já existe (bloco 6); a matriz é conferida em rotas do mesmo prefixo que não existem.
    { caminho: '/api/monitoramento/inexistente', metodo: 'GET', area: 'monitoramento' },
    { caminho: '/api/monitoramento/inexistente', metodo: 'POST', area: 'monitoramento_atualizar' },
    // Os painéis já existem (bloco 5); a matriz é conferida numa rota do mesmo prefixo que não existe.
    { caminho: '/api/paineis/inexistente', metodo: 'GET', area: 'paineis' },
    // O agente já existe (bloco 2); a matriz é conferida numa rota do mesmo prefixo que não existe.
    { caminho: '/api/agente/inexistente', metodo: 'POST', area: 'agente' },
    // As notificações já existem (bloco 7); a matriz é conferida numa rota do mesmo prefixo que não existe.
    { caminho: '/api/notificacoes/inexistente', metodo: 'GET', area: 'notificacoes' },
  ];
  for (const [perfil, id] of Object.entries(USUARIO_DO_PERFIL)) {
    const cookie = await entrarComo(base, id);
    for (const { caminho, metodo, area } of casos) {
      const r = await pedir(base, caminho, { cookie, metodo });
      // Rota liberada que ainda não existe responde 404; a negada responde 403 antes disso.
      const esperado = MATRIZ_ESPERADA[area][perfil] ? 404 : 403;
      assert.equal(r.status, esperado, `${perfil} ${metodo} ${caminho}`);
    }
  }
});

test('403 na API vem em JSON e grava o acesso negado no log, sem IP', async () => {
  const cookie = await entrarComo(base, USUARIO_DO_PERFIL.gestor);
  const r = await pedir(base, '/api/administracao/usuarios?pagina=2', { cookie });
  assert.equal(r.status, 403);
  assert.match(r.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await r.json(), { erro: 'Esta área não faz parte do seu perfil.' });

  assert.deepEqual(negadosNoLog(), [{ usuario_id: 1, perfil: 'gestor', rota: '/api/administracao/usuarios' }]);
  const colunas = db.prepare('PRAGMA table_info(log_acesso)').all().map((c) => c.name);
  assert.deepEqual(colunas, ['id', 'momento', 'evento', 'usuario_id', 'perfil', 'rota']);
});

test('a página negada mantém a moldura, explica a regra, registra e não carrega o código da área', async () => {
  const cookie = await entrarComo(base, USUARIO_DO_PERFIL.gestor);
  const r = await pedir(base, '/monitoramento', { cookie });
  assert.equal(r.status, 403);
  const html = await r.text();
  assert.match(html, /<h1>Esta área não faz parte do seu perfil<\/h1>/);
  assert.match(html, /Você entrou como Alice Fictícia, perfil Gestor\. O Monitoramento é aberto aos perfis Analista e Administrador\. O acesso foi registrado\./);
  assert.match(html, /Voltar para a Visão geral/);
  assert.match(html, /Trocar de usuário/);
  assert.match(html, /aria-label="Menu principal"/);
  assert.doesNotMatch(html, /monitoramento\.js/);
  assert.deepEqual(negadosNoLog(), [{ usuario_id: 1, perfil: 'gestor', rota: '/monitoramento' }]);
});

test('variações do endereço não escapam da matriz', async () => {
  const cookie = await entrarComo(base, USUARIO_DO_PERFIL.gestor);
  for (const caminho of ['/ADMINISTRACAO', '/administracao/', '/%61dministracao', '//administracao', '/administracao/usuarios', '/Power-BI']) {
    const r = await pedir(base, caminho, { cookie });
    assert.equal(r.status, 403, caminho);
  }
  for (const caminho of ['/API/Administracao/usuarios', '/api/%61dministracao/usuarios', '/api//administracao']) {
    const r = await pedir(base, caminho, { cookie });
    assert.equal(r.status, 403, caminho);
  }
});

test('o código do monitoramento só sai para quem tem o perfil', async () => {
  const arquivo = '/restrito/js/paginas/monitoramento.js';
  assert.equal((await pedir(base, arquivo)).status, 401);

  const gestor = await entrarComo(base, USUARIO_DO_PERFIL.gestor);
  assert.equal((await pedir(base, arquivo, { cookie: gestor })).status, 403);
  assert.equal((await pedir(base, '/RESTRITO/js/paginas/Monitoramento.js', { cookie: gestor })).status, 403);

  const analista = await entrarComo(base, USUARIO_DO_PERFIL.analista);
  const r = await pedir(base, arquivo, { cookie: analista });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /javascript/);

  // Nada fora da lista sai pela rota restrita.
  assert.equal((await pedir(base, '/restrito/js/paginas/outro.js', { cookie: analista })).status, 404);
  assert.equal((await pedir(base, '/restrito/%2e%2e/package.json', { cookie: analista })).status, 404);
});

test('o menu mostra só o que o perfil acessa', async () => {
  const esperado = {
    gestor: { tem: ['/agente', '/vendedores-e-regioes'], naoTem: ['href="/monitoramento"', 'href="/power-bi"', 'href="/administracao"', 'Operação'] },
    analista: { tem: ['href="/monitoramento"', 'href="/power-bi"', 'Operação'], naoTem: ['href="/administracao"'] },
    administrador: { tem: ['href="/monitoramento"', 'href="/power-bi"', 'href="/administracao"'], naoTem: [] },
  };
  for (const [perfil, { tem, naoTem }] of Object.entries(esperado)) {
    const cookie = await entrarComo(base, USUARIO_DO_PERFIL[perfil]);
    const html = await (await pedir(base, '/', { cookie })).text();
    for (const trecho of tem) assert.ok(html.includes(trecho), `${perfil} vê ${trecho}`);
    for (const trecho of naoTem) assert.ok(!html.includes(trecho), `${perfil} não vê ${trecho}`);
    assert.match(html, /<a class="menu-item" href="\/" aria-current="page">/);
  }
});

test('falha ao resolver a sessão nega, nas páginas e na API, e não libera nada', async () => {
  // Portal próprio, porque o teste quebra a base de propósito.
  const outraRaiz = await prepararRaiz();
  const outro = await subirPortal(outraRaiz);
  const erros = [];
  const consoleErro = console.error;
  console.error = (...args) => erros.push(args.join(' '));
  try {
    const cookie = await entrarComo(outro.base, USUARIO_DO_PERFIL.administrador);
    outro.ctx.appDb.exec('DROP TABLE sessoes');

    for (const caminho of ['/', '/administracao', '/monitoramento']) {
      const r = await pedir(outro.base, caminho, { cookie });
      assert.equal(r.status, 403, caminho);
      assert.match(await r.text(), /Não foi possível confirmar o seu perfil/);
    }
    for (const caminho of ['/api/administracao/usuarios', '/api/paineis/visao-geral', '/api/sessao']) {
      const r = await pedir(outro.base, caminho, { cookie });
      assert.equal(r.status, 403, caminho);
      assert.ok((await r.json()).erro);
    }
    assert.equal((await pedir(outro.base, '/restrito/js/paginas/monitoramento.js', { cookie })).status, 403);

    const negados = outro.ctx.appDb
      .prepare("SELECT usuario_id, rota FROM log_acesso WHERE evento = 'acesso_negado' ORDER BY id")
      .all();
    assert.ok(negados.length >= 7, 'cada negação entra no log');
    assert.ok(negados.every((n) => n.usuario_id === null));
    assert.ok(erros.some((e) => e.includes('não foi possível resolver a sessão')));
  } finally {
    console.error = consoleErro;
    await outro.derrubar();
    await limparRaiz(outraRaiz);
  }
});

test('perfil que não está na matriz é negado em todas as áreas', async () => {
  const cookie = await entrarComo(base, 2);
  // Simula uma base adulterada: o banco recusa esse perfil, então a trava é desligada só aqui.
  db.exec('PRAGMA ignore_check_constraints = ON');
  db.prepare("UPDATE usuarios SET perfil = 'visitante' WHERE id = 2").run();
  db.exec('PRAGMA ignore_check_constraints = OFF');

  for (const caminho of Object.keys(PAGINAS)) {
    assert.equal((await pedir(base, caminho, { cookie })).status, 403, caminho);
  }
  for (const caminho of ['/api/paineis/visao-geral', '/api/notificacoes', '/api/agente/perguntar']) {
    assert.equal((await pedir(base, caminho, { cookie })).status, 403, caminho);
  }
  // E quem tem esse perfil também não consegue abrir sessão nova.
  const r = await pedir(base, '/api/sessao', { metodo: 'POST', tipo: 'application/json', corpo: '{"usuarioId":2}' });
  assert.equal(r.status, 403);
});
