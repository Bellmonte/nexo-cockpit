// Portal (RF-01, RF-02, RF-05, RF-06 e RF-07): entrada simulada com os usuários ativos, sessão que
// sobrevive a recarregar e termina ao sair, eventos de entrada, página e saída no log, restauração
// da demonstração, moldura comum e recursos servidos pelo próprio portal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { RAIZ_PROJETO } from '../servidor/caminhos.js';
import { restaurarDemo } from '../servidor/app-db/demo.js';
import { TELAS } from '../servidor/paginas/catalogo.js';
import { ARQUIVOS, CAMINHO_SPRITE, ICONES, montarSprite } from '../scripts/copiar-recursos.js';
import { entrarComo, limparRaiz, pedir, prepararRaiz, subirPortal } from './apoio.js';

const AVISO = 'Autenticação simulada, não usar em produção';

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

function contar(tabela) {
  return db.prepare(`SELECT count(*) AS n FROM ${tabela}`).get().n;
}

test('a entrada lista só os usuários ativos, dois por perfil, sem dado além do necessário', async () => {
  const corpo = await (await pedir(base, '/api/entrada/usuarios')).json();
  assert.equal(corpo.usuarios.length, 6);
  for (const perfil of ['gestor', 'analista', 'administrador']) {
    assert.equal(corpo.usuarios.filter((u) => u.perfil === perfil).length, 2, perfil);
  }
  assert.deepEqual(Object.keys(corpo.usuarios[0]).sort(), ['id', 'nome', 'perfil', 'perfilRotulo']);

  db.prepare('UPDATE usuarios SET ativo = 0 WHERE id = 4').run();
  const depois = await (await pedir(base, '/api/entrada/usuarios')).json();
  assert.equal(depois.usuarios.length, 5);
  assert.ok(!depois.usuarios.some((u) => u.id === 4));
});

test('a entrada e as telas avisam que a autenticação é simulada e que os dados são fictícios', async () => {
  const entrada = await pedir(base, '/entrada');
  assert.equal(entrada.status, 200);
  const htmlEntrada = await entrada.text();
  assert.ok(htmlEntrada.includes(AVISO));
  assert.ok(htmlEntrada.includes('Qualquer pessoa com acesso a este endereço entra como qualquer usuário.'));
  assert.ok(htmlEntrada.includes('Escolha um usuário de demonstração'));
  assert.match(htmlEntrada, /Dados fictícios/);

  const cookie = await entrarComo(base, 1);
  const html = await (await pedir(base, '/', { cookie })).text();
  // Uma vez no cabeçalho largo e outra na faixa do celular.
  assert.equal(html.split(AVISO).length - 1, 2);
  assert.match(html, /<footer class="rodape">Dados fictícios/);
  assert.match(html, /<title>Visão geral comercial · Nexo<\/title>/);
  assert.match(html, /<a class="pular" href="#conteudo">Pular para o conteúdo<\/a>/);
});

test('sem sessão, a página leva à entrada e a API protegida responde 401', async () => {
  const pagina = await pedir(base, '/');
  assert.equal(pagina.status, 302);
  assert.equal(pagina.headers.get('location'), '/entrada');
  assert.equal((await pedir(base, '/api/sessao')).status, 401);
  assert.equal((await pedir(base, '/api/administracao/usuarios')).status, 401);
});

test('a sessão sobrevive a recarregar e termina ao sair', async () => {
  const entrada = await pedir(base, '/api/sessao', {
    metodo: 'POST',
    tipo: 'application/json',
    corpo: JSON.stringify({ usuarioId: 3 }),
  });
  assert.equal(entrada.status, 201);
  assert.deepEqual((await entrada.json()).usuario, { id: 3, nome: 'Carla Fictícia', perfil: 'analista', perfilRotulo: 'Analista' });
  const setCookie = entrada.headers.get('set-cookie');
  assert.match(setCookie, /^nexo_sessao=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  const cookie = setCookie.split(';')[0];
  assert.equal(contar('sessoes'), 1);
  assert.ok(!db.prepare('SELECT id_hash FROM sessoes').get().id_hash.includes(cookie.split('=')[1]), 'a base guarda só o hash');

  for (let i = 0; i < 2; i += 1) {
    const r = await pedir(base, '/api/sessao', { cookie });
    assert.equal(r.status, 200);
    const corpo = await r.json();
    assert.equal(corpo.usuario.nome, 'Carla Fictícia');
    assert.deepEqual(corpo.areas, ['paineis', 'agente', 'notificacoes', 'monitoramento', 'power_bi']);
    const pagina = await pedir(base, '/', { cookie });
    assert.equal(pagina.status, 200);
    assert.match(await pagina.text(), /Carla Fictícia/);
  }
  const jaDentro = await pedir(base, '/entrada', { cookie });
  assert.equal(jaDentro.status, 302);
  assert.equal(jaDentro.headers.get('location'), '/');

  const saida = await pedir(base, '/api/sessao', { cookie, metodo: 'DELETE' });
  assert.equal(saida.status, 204);
  assert.match(saida.headers.get('set-cookie'), /nexo_sessao=;/);
  assert.equal(contar('sessoes'), 0);
  assert.equal((await pedir(base, '/api/sessao', { cookie })).status, 401);
  const depois = await pedir(base, '/', { cookie });
  assert.equal(depois.status, 302);
  assert.equal(depois.headers.get('location'), '/entrada?motivo=sessao');
});

test('sair pelo botão da moldura encerra a sessão e leva à entrada com o aviso', async () => {
  const cookie = await entrarComo(base, 5);
  const r = await pedir(base, '/sair', { cookie, metodo: 'POST' });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/entrada?motivo=saiu');
  assert.equal((await pedir(base, '/api/sessao', { cookie })).status, 401);
  assert.match(await (await pedir(base, '/entrada?motivo=saiu')).text(), /Você saiu do portal\./);
  assert.match(await (await pedir(base, '/entrada?motivo=sessao')).text(), /Sua sessão terminou\. Escolha um usuário para entrar de novo\./);
  assert.doesNotMatch(await (await pedir(base, '/entrada?motivo=<script>')).text(), /<script>/);
});

test('usuário desativado não entra e perde a sessão que estava aberta', async () => {
  const cookie = await entrarComo(base, 4);
  db.prepare('UPDATE usuarios SET ativo = 0 WHERE id = 4').run();
  assert.equal((await pedir(base, '/api/sessao', { cookie })).status, 401);

  const inativo = await pedir(base, '/api/sessao', { metodo: 'POST', tipo: 'application/json', corpo: '{"usuarioId":4}' });
  assert.equal(inativo.status, 409);
  assert.equal((await inativo.json()).codigo, 'usuario_inativo');

  const inexistente = await pedir(base, '/api/sessao', { metodo: 'POST', tipo: 'application/json', corpo: '{"usuarioId":999}' });
  assert.equal(inexistente.status, 404);
  assert.equal((await inexistente.json()).codigo, 'usuario_inexistente');

  for (const corpo of ['{"usuarioId":"1"}', '{"usuarioId":1.5}', '{}', '{"usuarioId":-1}']) {
    const r = await pedir(base, '/api/sessao', { metodo: 'POST', tipo: 'application/json', corpo });
    assert.equal(r.status, 400, corpo);
  }
  // JSON ilegível e corpo que não é JSON são recusados, sem virar erro do servidor.
  assert.equal((await pedir(base, '/api/sessao', { metodo: 'POST', tipo: 'application/json', corpo: '{' })).status, 400);
  assert.equal((await pedir(base, '/api/sessao', { metodo: 'POST', tipo: 'text/plain', corpo: 'usuarioId=1' })).status, 400);
  assert.equal(contar('sessoes'), 0);
});

test('entrada, página aberta e saída entram no log de acesso', async () => {
  const cookie = await entrarComo(base, 1);
  await pedir(base, '/agente', { cookie });
  await pedir(base, '/sair', { cookie, metodo: 'POST' });
  const eventos = db.prepare('SELECT evento, usuario_id, perfil, rota FROM log_acesso ORDER BY id').all().map((l) => ({ ...l }));
  assert.deepEqual(eventos, [
    { evento: 'entrada', usuario_id: 1, perfil: 'gestor', rota: '/api/sessao' },
    { evento: 'pagina', usuario_id: 1, perfil: 'gestor', rota: '/agente' },
    { evento: 'saida', usuario_id: 1, perfil: 'gestor', rota: '/sair' },
  ]);
});

test('restaurar a demonstração volta os seis usuários e apaga log e sessões', async () => {
  const cookie = await entrarComo(base, 5);
  await pedir(base, '/administracao', { cookie });
  const gestor = await entrarComo(base, 1);
  await pedir(base, '/administracao', { cookie: gestor });
  db.prepare("UPDATE usuarios SET perfil = 'analista' WHERE id = 6").run();
  assert.ok(contar('log_acesso') >= 4);
  assert.equal(contar('sessoes'), 2);

  const usuarios = restaurarDemo(db);
  assert.equal(usuarios.length, 6);
  assert.equal(usuarios.find((u) => u.id === 6).perfil, 'administrador');
  assert.equal(contar('log_acesso'), 0);
  assert.equal(contar('sessoes'), 0);
  // Quem estava com o portal aberto volta para a entrada.
  const r = await pedir(base, '/', { cookie });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/entrada?motivo=sessao');
});

test('endereço inexistente mostra a página não encontrada, com moldura para quem tem sessão', async () => {
  const semSessao = await pedir(base, '/nada-por-aqui');
  assert.equal(semSessao.status, 404);
  assert.match(await semSessao.text(), /Página não encontrada/);

  const cookie = await entrarComo(base, 3);
  const comSessao = await pedir(base, '/nada-por-aqui', { cookie });
  assert.equal(comSessao.status, 404);
  const html = await comSessao.text();
  assert.match(html, /<h1>Página não encontrada<\/h1>/);
  assert.match(html, /Voltar para a Visão geral/);
  assert.match(html, /aria-label="Menu principal"/);
});

test('nenhuma tela tem estilo embutido nem endereço de terceiro', async () => {
  const cookie = await entrarComo(base, 5);
  const paginas = ['/entrada', ...TELAS.map((t) => t.rota), '/nada-por-aqui'];
  for (const caminho of paginas) {
    const html = await (await pedir(base, caminho, { cookie: caminho === '/entrada' ? undefined : cookie })).text();
    assert.doesNotMatch(html, /\sstyle=|<style/i, caminho);
    assert.doesNotMatch(html, /(src|href)="https?:/i, caminho);
    assert.match(html, /<html lang="pt-BR">/, caminho);
    assert.equal(html.match(/<h1[\s>]/g)?.length, 1, `${caminho} tem um h1`);
  }
});

test('fontes, ícones e estilos saem do próprio portal', async () => {
  const fonte = await pedir(base, '/fontes/inter-var-latin.woff2');
  assert.equal(fonte.status, 200);
  assert.match(fonte.headers.get('content-type'), /font\/woff2/);
  assert.equal((await pedir(base, '/fontes/jetbrains-mono-regular-latin.woff2')).status, 200);
  assert.equal((await pedir(base, '/fontes/OFL-Inter.txt')).status, 200);

  const sprite = await pedir(base, '/img/icones.svg');
  assert.equal(sprite.status, 200);
  const svg = await sprite.text();
  for (const nome of Object.keys(ICONES)) assert.ok(svg.includes(`<symbol id="${nome}"`), nome);
  assert.match(svg, /licença ISC/);

  for (const css of ['fontes', 'tokens', 'base', 'moldura', 'entrada']) {
    const r = await pedir(base, `/css/${css}.css`);
    assert.equal(r.status, 200, css);
    assert.doesNotMatch(await r.text(), /url\(["']?https?:/i, css);
  }
});

test('os recursos versionados batem com o que o script copia das dependências', () => {
  const lido = fs.readFileSync(path.join(RAIZ_PROJETO, CAMINHO_SPRITE), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(lido, montarSprite(), 'rode npm run copiar-recursos');
  for (const { de, para } of ARQUIVOS) {
    const origem = fs.readFileSync(path.join(RAIZ_PROJETO, 'node_modules', de));
    const destino = fs.readFileSync(path.join(RAIZ_PROJETO, para));
    if (/\.(txt|md)$/.test(para)) {
      assert.equal(destino.toString('utf8').replaceAll('\r\n', '\n'), origem.toString('utf8').replaceAll('\r\n', '\n'), para);
    } else {
      assert.ok(origem.equals(destino), `${para} igual ao da dependência`);
    }
  }
});
