// Estáticos com hash no nome, cache e compressão (RNF-10 e RNF-26): toda página e todo módulo pedem
// só o nome com hash, o nome com hash tem cache longo e imutável, o sem hash é revalidado, a página é
// sempre buscada de novo, caminho com extensão que não existe responde 404, e texto acima de 1 KB
// sai comprimido.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { CACHE_IMUTAVEL, estatico, montarEstaticos } from '../servidor/estaticos.js';
import { TELAS } from '../servidor/paginas/catalogo.js';
import { entrarComo, limparRaiz, pedir, prepararRaiz, subirPortal } from './apoio.js';

const ADMINISTRADOR = 5;
const COM_HASH = /\.[0-9a-f]{10}\.[a-z0-9]+$/;
// Referência a estático dentro de HTML, CSS ou JS já servido.
const REFERENCIA = /\/(?:css|js|img|fontes|restrito)\/[A-Za-z0-9_\-./]+\.[a-z0-9]+/g;

let raiz;
let portal;
let admin;

before(async () => {
  raiz = await prepararRaiz();
  portal = await subirPortal(raiz);
  await portal.ctx.carga.executar({ gatilho: 'comando' });
  admin = await entrarComo(portal.base, ADMINISTRADOR);
});

after(async () => {
  await portal.derrubar();
  await limparRaiz(raiz);
});

function referencias(texto) {
  return [...new Set(texto.match(REFERENCIA) ?? [])];
}

test('toda página e todo arquivo que ela puxa pedem só estáticos com hash, e todos existem', async () => {
  const paginas = [...TELAS.map((t) => t.rota), '/entrada', '/nao-existe'];
  const visitados = new Set();
  const fila = [];
  for (const rota of paginas) {
    const cookie = rota === '/entrada' ? undefined : admin;
    const html = await (await pedir(portal.base, rota, { cookie })).text();
    for (const ref of referencias(html)) {
      assert.match(ref, COM_HASH, `${rota} cita ${ref} sem hash`);
      fila.push(ref);
    }
  }
  // Segue os imports dos módulos e o url() das folhas, até o fim.
  while (fila.length) {
    const ref = fila.pop();
    if (visitados.has(ref)) continue;
    visitados.add(ref);
    const r = await pedir(portal.base, ref, { cookie: admin });
    assert.equal(r.status, 200, ref);
    if (/\.(css|js)$/.test(ref) && !ref.includes('/vendor/')) {
      for (const dentro of referencias(await r.text())) {
        assert.match(dentro, COM_HASH, `${ref} cita ${dentro} sem hash`);
        fila.push(dentro);
      }
    }
  }
  assert.ok(visitados.size >= 25, `foram seguidos ${visitados.size} estáticos`);
  // O import relativo também é reescrito: nenhum "./" ou "../" sobra num módulo servido.
  const painel = await (await pedir(portal.base, estatico('/js/comum/painel.js'))).text();
  assert.doesNotMatch(painel, /from\s*['"]\.\.?\//);
});

test('nome com hash tem cache de um ano e imutável; sem hash é revalidado; página não fica em cache', async () => {
  for (const url of ['/css/base.css', '/js/comum/dom.js', '/img/icones.svg', '/fontes/inter-var-latin.woff2', '/js/vendor/chart.umd.min.js']) {
    const comHash = await pedir(portal.base, estatico(url));
    assert.equal(comHash.status, 200, url);
    assert.equal(comHash.headers.get('cache-control'), CACHE_IMUTAVEL, url);
    assert.equal(comHash.headers.get('x-content-type-options'), 'nosniff', url);
    const semHash = await pedir(portal.base, url);
    assert.equal(semHash.status, 200, url);
    assert.equal(semHash.headers.get('cache-control'), 'no-cache', url);
    assert.ok(semHash.headers.get('etag'), `${url} leva ETag para revalidar`);
    assert.equal(await semHash.text(), await comHash.text(), url);
  }
  assert.match((await pedir(portal.base, estatico('/css/base.css'))).headers.get('content-type'), /text\/css/);
  assert.match((await pedir(portal.base, estatico('/js/comum/dom.js'))).headers.get('content-type'), /javascript/);
  assert.match((await pedir(portal.base, estatico('/img/icones.svg'))).headers.get('content-type'), /image\/svg\+xml/);
  assert.match((await pedir(portal.base, estatico('/fontes/inter-var-latin.woff2'))).headers.get('content-type'), /font\/woff2/);

  for (const rota of ['/', '/entrada']) {
    const r = await pedir(portal.base, rota, { cookie: rota === '/' ? admin : undefined });
    assert.equal(r.headers.get('cache-control'), 'no-store', rota);
  }
});

test('o script de área restrita sai pelo nome com hash, sem cache e só para quem tem o perfil', async () => {
  const comHash = estatico('/restrito/js/paginas/monitoramento.js');
  assert.match(comHash, COM_HASH);
  const analista = await entrarComo(portal.base, 3);
  const r = await pedir(portal.base, comHash, { cookie: analista });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.doesNotMatch(await r.text(), /from '\/js\/comum\/[a-z-]+\.js'/);

  const gestor = await entrarComo(portal.base, 1);
  assert.equal((await pedir(portal.base, comHash, { cookie: gestor })).status, 403);
  assert.equal((await pedir(portal.base, comHash)).status, 401);
  const hashErrado = comHash.replace(/\.[0-9a-f]{10}\./, '.0000000000.');
  assert.equal((await pedir(portal.base, hashErrado, { cookie: analista })).status, 404);
});

test('caminho com extensão que não existe responde 404 curto, sem página e sem cache', async () => {
  const casos = [
    ['/css/nao-existe.css', undefined],
    ['/js/comum/nao-existe.js', undefined],
    ['/img/nao-existe.png', undefined],
    [estatico('/css/base.css').replace(/\.[0-9a-f]{10}\./, '.0000000000.'), undefined],
    ['/favicon.ico', undefined],
    ['/qualquer/coisa.xyz', admin],
    ['/administracao.html', admin],
  ];
  for (const [caminho, cookie] of casos) {
    const r = await pedir(portal.base, caminho, { cookie });
    assert.equal(r.status, 404, caminho);
    assert.match(r.headers.get('content-type'), /text\/plain/, caminho);
    assert.equal(r.headers.get('cache-control'), 'no-store', caminho);
    assert.equal(await r.text(), 'Arquivo não encontrado.', caminho);
  }
  // Página sem extensão continua com a página de não encontrado.
  const pagina = await pedir(portal.base, '/nao-existe', { cookie: admin });
  assert.equal(pagina.status, 404);
  assert.match(pagina.headers.get('content-type'), /text\/html/);
});

test('texto acima de 1 KB sai comprimido: página, folha, módulo, sprite e resposta da API', async () => {
  const casos = [
    ['/', admin],
    [estatico('/css/moldura.css'), undefined],
    [estatico('/js/comum/graficos.js'), undefined],
    [estatico('/img/icones.svg'), undefined],
    [estatico('/js/vendor/chart.umd.min.js'), undefined],
    ['/api/paineis/visao-geral', admin],
  ];
  for (const [caminho, cookie] of casos) {
    const r = await fetch(`${portal.base}${caminho}`, { headers: { cookie, 'accept-encoding': 'gzip, br' }, redirect: 'manual' });
    assert.equal(r.status, 200, caminho);
    assert.match(r.headers.get('content-encoding') ?? '', /gzip|br/, caminho);
    assert.match(r.headers.get('vary') ?? '', /Accept-Encoding/i, caminho);
  }
  // Fonte já é comprimida por formato e não passa de novo pela compressão.
  const fonte = await fetch(`${portal.base}${estatico('/fontes/inter-var-latin.woff2')}`, { headers: { 'accept-encoding': 'gzip, br' } });
  assert.equal(fonte.headers.get('content-encoding'), null);
});

test('o hash muda com o conteúdo, inclusive o de quem importa o arquivo alterado, e ciclo é recusado', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-estaticos-'));
  try {
    const escrever = (relativo, texto) => {
      const destino = path.join(pasta, 'publico', relativo);
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.writeFileSync(destino, texto);
    };
    escrever('js/a.js', "import { b } from './b.js';\nexport const a = b;\n");
    escrever('js/b.js', 'export const b = 1;\n');
    escrever('js/c.js', 'export const c = 1;\n');
    escrever('css/x.css', '@font-face { src: url("/fontes/f.woff2"); }\n');
    escrever('fontes/f.woff2', 'fonte');
    const antes = montarEstaticos(pasta);
    assert.match(antes.achar(antes.nome('/js/a.js')).conteudo.toString(), new RegExp(antes.nome('/js/b.js').replaceAll('.', '\\.')));
    assert.ok(antes.achar(antes.nome('/css/x.css')).conteudo.toString().includes(antes.nome('/fontes/f.woff2')));

    escrever('js/b.js', 'export const b = 2;\n');
    const depois = montarEstaticos(pasta);
    assert.notEqual(depois.nome('/js/b.js'), antes.nome('/js/b.js'));
    assert.notEqual(depois.nome('/js/a.js'), antes.nome('/js/a.js'), 'quem importa muda junto');
    assert.equal(depois.nome('/js/c.js'), antes.nome('/js/c.js'), 'quem não importa fica igual');
    assert.equal(depois.semHash(depois.nome('/js/a.js')), '/js/a.js');
    assert.throws(() => depois.nome('/js/nao-existe.js'), /estático desconhecido/);

    escrever('js/b.js', "import { a } from './a.js';\nexport const b = a;\n");
    assert.throws(() => montarEstaticos(pasta), /referência circular entre estáticos/);
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});
