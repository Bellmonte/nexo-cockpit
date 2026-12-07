// Página Power BI (RF-38 e H-13): só documentação, sem script, quadro ou origem da Microsoft; a
// política de segurança de conteúdo continua fechada nela; o gestor recebe 403 com o evento no log e
// não baixa o conteúdo; e as variáveis da página são as mesmas de docs/powerbi-embed.md.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { entrarComo, limparRaiz, pedir, prepararRaiz, subirPortal } from './apoio.js';

const PAGINA = '/power-bi';
const DOCUMENTO = new URL('../docs/powerbi-embed.md', import.meta.url);

let raiz;
let portal;

before(async () => {
  raiz = await prepararRaiz();
  portal = await subirPortal(raiz);
});

after(async () => {
  await portal.derrubar();
  await limparRaiz(raiz);
});

function diretivasCsp(resposta) {
  const csp = resposta.headers.get('content-security-policy');
  return {
    csp,
    diretivas: Object.fromEntries(
      csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
        const [nome, ...valores] = d.split(/\s+/);
        return [nome, valores.join(' ')];
      }),
    ),
  };
}

// O conteúdo da tela fica dentro do <main>; a moldura é conferida pelos testes do portal.
function conteudoDaTela(html) {
  const inicio = html.indexOf('<main');
  const fim = html.indexOf('</main>');
  assert.ok(inicio >= 0 && fim > inicio, 'a página tem o <main>');
  return html.slice(inicio, fim);
}

function variaveis(texto) {
  return [...new Set(texto.match(/POWERBI_[A-Z_]+/g) ?? [])].sort();
}

test('analista e administrador abrem a página com os dois modos, a licença, as variáveis e o espaço reservado', async () => {
  for (const id of [3, 5]) {
    const cookie = await entrarComo(portal.base, id);
    const r = await pedir(portal.base, PAGINA, { cookie });
    assert.equal(r.status, 200, `usuário ${id}`);
    const tela = conteudoDaTela(await r.text());
    assert.match(tela, /<h1>Power BI<\/h1>/);
    assert.match(tela, /Esta página só documenta o embed\. Nesta versão nenhum relatório é carregado e nenhuma chamada à Microsoft é feita\. Em produção, o embed exige licença ou capacidade do cliente\./);
    assert.match(tela, /<h2 id="pbi-organizacao">Para a organização<\/h2>/);
    assert.match(tela, /<h2 id="pbi-clientes">Para clientes<\/h2>/);
    assert.equal((tela.match(/<h3>O que exige do cliente<\/h3>/g) ?? []).length, 2);
    assert.match(tela, /o Nexo não promete economia de licença/);
    assert.match(tela, /docs\/powerbi-embed\.md/);
    assert.match(tela, /Espaço reservado para o relatório incorporado\./);
    assert.ok(variaveis(tela).length >= 5, 'a tabela lista as variáveis do Power BI');
  }
});

test('a página não carrega nada da Microsoft nem de origem de terceiro', async () => {
  const cookie = await entrarComo(portal.base, 3);
  const r = await pedir(portal.base, PAGINA, { cookie });
  const html = await r.text();
  const tela = conteudoDaTela(html);

  // Nenhum quadro, objeto ou script dentro da tela, e nenhum script da página além da moldura.
  assert.doesNotMatch(tela, /<(iframe|frame|embed|object|script)\b/i);
  assert.doesNotMatch(html, /\/js\/paginas\/power-bi|\/js\/vendor\/powerbi/i);
  // Nenhum endereço absoluto na página inteira: tudo vem do próprio portal.
  assert.doesNotMatch(html, /(src|href|action|data|poster)\s*=\s*["']?\s*(https?:)?\/\//i);
  assert.doesNotMatch(html, /powerbi\.com|microsoftonline|microsoft\.com|windows\.net|msauth|msal/i);
  // A folha da página também não busca nada fora.
  const css = await (await pedir(portal.base, '/css/power-bi.css')).text();
  assert.doesNotMatch(css, /url\(|@import|https?:/i);
});

test('a política de segurança de conteúdo da página Power BI continua fechada', async () => {
  const cookie = await entrarComo(portal.base, 5);
  const r = await pedir(portal.base, PAGINA, { cookie });
  assert.equal(r.status, 200);
  const { csp, diretivas } = diretivasCsp(r);
  assert.equal(diretivas['frame-src'], "'none'");
  assert.equal(diretivas['object-src'], "'none'");
  assert.equal(diretivas['frame-ancestors'], "'none'");
  for (const nome of ['default-src', 'script-src', 'connect-src']) assert.equal(diretivas[nome], "'self'", nome);
  assert.doesNotMatch(csp, /https?:|unsafe-inline|unsafe-eval|\*|powerbi|microsoft/i);
});

test('gestor recebe 403 na página e na API do Power BI, com o evento no log e sem o conteúdo', async () => {
  const db = portal.ctx.appDb;
  const antes = db.prepare("SELECT max(id) AS id FROM log_acesso").get().id ?? 0;
  const cookie = await entrarComo(portal.base, 1);

  const pagina = await pedir(portal.base, PAGINA, { cookie });
  assert.equal(pagina.status, 403);
  const html = await pagina.text();
  assert.match(html, /<h1>Esta área não faz parte do seu perfil<\/h1>/);
  assert.match(html, /perfil Gestor\. A página de Power BI é aberta aos perfis Analista e Administrador\./);
  assert.doesNotMatch(html, /POWERBI_|Espaço reservado|power-bi\.css/);
  assert.equal(diretivasCsp(pagina).diretivas['frame-src'], "'none'");

  const api = await pedir(portal.base, '/api/power-bi/token', { cookie });
  assert.equal(api.status, 403);
  assert.deepEqual(await api.json(), { erro: 'Esta área não faz parte do seu perfil.' });

  const negados = db
    .prepare("SELECT usuario_id, perfil, rota FROM log_acesso WHERE evento = 'acesso_negado' AND id > ? ORDER BY id")
    .all(antes)
    .map((l) => ({ ...l }));
  assert.deepEqual(negados, [
    { usuario_id: 1, perfil: 'gestor', rota: '/power-bi' },
    { usuario_id: 1, perfil: 'gestor', rota: '/api/power-bi/token' },
  ]);
});

test('a página e docs/powerbi-embed.md listam as mesmas variáveis', async () => {
  const cookie = await entrarComo(portal.base, 3);
  const tela = conteudoDaTela(await (await pedir(portal.base, PAGINA, { cookie })).text());
  const documento = await readFile(DOCUMENTO, 'utf8');
  assert.deepEqual(variaveis(tela), variaveis(documento));
  // Nenhuma variável com valor no documento: só o nome, em código.
  assert.doesNotMatch(documento, /POWERBI_[A-Z_]+\s*=/);
});
