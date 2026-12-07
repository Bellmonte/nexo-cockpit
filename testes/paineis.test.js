// API dos painéis P1 e P2: paridade com o manifesto do snapshot (RF-11), filtro de período e região
// aplicado a todos os visuais (RF-09), data de corte e origem em toda resposta (RF-10), acesso pela
// matriz do RF-03 e as páginas carregando o Chart.js servido pelo próprio portal.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { centavosDeNumero, centavosDeTexto } from '../servidor/base-analitica/manifesto.js';
import { entrarComo, lerManifestoJson, limparRaiz, pedir, prepararRaiz, subirPortal } from './apoio.js';
import { estatico } from '../servidor/estaticos.js';

const P1 = '/api/paineis/visao-geral';
const P2 = '/api/paineis/vendedores-e-regioes';

let raiz;
let portal;
let manifesto;
let gestor;
let analista;
let administrador;

async function json(caminho, cookie = gestor) {
  const r = await pedir(portal.base, caminho, { cookie });
  return { status: r.status, corpo: await r.json(), cabecalhos: r.headers };
}

function somaCentavos(itens, campo) {
  return itens.reduce((total, item) => total + centavosDeTexto(item[campo]), 0n);
}

function dentroDeUmCentavo(calculado, esperado, rotulo) {
  const diferenca = centavosDeTexto(calculado) - centavosDeNumero(esperado);
  assert.ok(diferenca <= 1n && diferenca >= -1n, `${rotulo}: painel ${calculado}, manifesto ${esperado}`);
}

before(async () => {
  raiz = await prepararRaiz();
  portal = await subirPortal(raiz);
  manifesto = lerManifestoJson(raiz);
  gestor = await entrarComo(portal.base, 1);
  analista = await entrarComo(portal.base, 3);
  administrador = await entrarComo(portal.base, 5);
});

after(async () => {
  await portal?.derrubar();
  await limparRaiz(raiz);
});

describe('antes da primeira carga', () => {
  test('os painéis respondem 503 com o código sem_base', async () => {
    for (const caminho of [P1, P2]) {
      const { status, corpo } = await json(caminho);
      assert.equal(status, 503, caminho);
      assert.equal(corpo.codigo, 'sem_base');
      assert.equal(corpo.erro, 'A base ainda não foi carregada.');
    }
  });
});

describe('com a base do snapshot carregada', () => {
  before(async () => {
    const r = await portal.ctx.carga.executar({ gatilho: 'comando' });
    assert.equal(r.resultado, 'dado_novo', r.motivo);
  });

  test('RF-11: sem filtro, os totais do P1 batem com o manifesto, diferença máxima de R$ 0,01', async () => {
    const { status, corpo } = await json(P1);
    assert.equal(status, 200);
    const somas = manifesto.somas.fato_vendas;
    const ind = corpo.indicadores;
    dentroDeUmCentavo(ind.receitaBruta, somas.receita_bruta, 'receita bruta');
    dentroDeUmCentavo(ind.receitaLiquida, somas.receita_liquida, 'receita líquida');
    dentroDeUmCentavo(ind.custo, somas.custo_total, 'custo');
    dentroDeUmCentavo(ind.margem, somas.margem, 'margem');
    const descontoEsperado = centavosDeNumero(somas.receita_bruta) - centavosDeNumero(somas.receita_liquida);
    const diferencaDesconto = centavosDeTexto(ind.desconto) - descontoEsperado;
    assert.ok(diferencaDesconto <= 1n && diferencaDesconto >= -1n, `desconto: ${ind.desconto}`);
    assert.equal(BigInt(ind.quantidade), BigInt(somas.quantidade));
    const margemPct = Number(somas.margem) / Number(somas.receita_liquida);
    assert.ok(Math.abs(ind.margemPct - margemPct) < 1e-9);
    assert.equal(corpo.vazio, false);
  });

  test('RF-11: cada visual do P1 soma o mesmo total dos indicadores', async () => {
    const { corpo } = await json(P1);
    const total = centavosDeTexto(corpo.indicadores.receitaLiquida);
    assert.equal(somaCentavos(corpo.mensal, 'receitaLiquida'), total, 'mensal');
    assert.equal(somaCentavos(corpo.linhaDeProduto, 'receitaLiquida'), total, 'linha de produto');
    assert.equal(somaCentavos(corpo.porte, 'receitaLiquida'), total, 'porte');
    assert.equal(somaCentavos(corpo.regiao, 'receitaLiquida'), total, 'região');
    assert.equal(somaCentavos(corpo.mensal, 'margem'), centavosDeTexto(corpo.indicadores.margem), 'margem mensal');
    assert.deepEqual(corpo.porte.map((p) => p.nome), ['Grande', 'Médio', 'Pequeno']);
    const participacao = corpo.regiao.reduce((s, r) => s + r.participacao, 0);
    assert.ok(Math.abs(participacao - 1) < 1e-9);
  });

  test('RF-11: o P2 sem filtro soma o mesmo total, por região e por vendedor', async () => {
    const { status, corpo } = await json(P2);
    assert.equal(status, 200);
    const total = centavosDeNumero(manifesto.somas.fato_vendas.receita_liquida);
    assert.equal(somaCentavos(corpo.regioes, 'receitaLiquida'), total);
    assert.equal(somaCentavos(corpo.vendedores, 'receitaLiquida'), total);
    assert.equal(centavosDeTexto(corpo.totalRegioes.receitaLiquida), total);
    const receitas = corpo.vendedores.map((v) => Number(v.receitaLiquida));
    assert.deepEqual(receitas, [...receitas].sort((a, b) => b - a), 'ranking do maior para o menor');
  });

  test('RF-10: toda resposta traz a data de corte e a origem da base', async () => {
    for (const caminho of [P1, P2]) {
      const { corpo, cabecalhos } = await json(caminho);
      assert.equal(corpo.base.dataCorte, '2026-10-31');
      assert.equal(corpo.base.origem, 'snapshot');
      assert.equal(cabecalhos.get('cache-control'), 'no-store');
    }
  });

  test('RF-09: o período relativo conta a partir do último mês da base', async () => {
    const { corpo } = await json(`${P1}?periodo=3m`);
    assert.deepEqual(corpo.filtro, { periodo: '3m', de: '2026-08', ate: '2026-10', regiao: null });
    assert.deepEqual(corpo.mensal.map((m) => m.mes), ['2026-08', '2026-09', '2026-10']);
    assert.equal(somaCentavos(corpo.mensal, 'receitaLiquida'), centavosDeTexto(corpo.indicadores.receitaLiquida));
  });

  test('RF-09: o ano recorta ao que existe na base', async () => {
    const { corpo } = await json(`${P1}?periodo=2023`);
    assert.equal(corpo.filtro.de, '2023-11');
    assert.equal(corpo.filtro.ate, '2023-12');
    assert.equal(corpo.mensal.length, 2);
  });

  test('RF-09: a região vale para todos os visuais do P1 e do P2', async () => {
    const semFiltro = await json(P2);
    const sul = semFiltro.corpo.regioes.find((r) => r.nome === 'Sul');
    const p1 = await json(`${P1}?regiao=Sul`);
    assert.equal(p1.corpo.indicadores.receitaLiquida, sul.receitaLiquida);
    assert.deepEqual(p1.corpo.regiao.map((r) => r.nome), ['Sul']);
    assert.equal(somaCentavos(p1.corpo.linhaDeProduto, 'receitaLiquida'), centavosDeTexto(sul.receitaLiquida));
    assert.equal(somaCentavos(p1.corpo.mensal, 'receitaLiquida'), centavosDeTexto(sul.receitaLiquida));
    // A participação continua medida contra a receita de todas as regiões no período.
    assert.ok(Math.abs(p1.corpo.regiao[0].participacao - sul.participacao) < 1e-9);

    const p2 = await json(`${P2}?regiao=Sul`);
    assert.deepEqual(p2.corpo.regioes.map((r) => r.nome), ['Sul']);
    assert.equal(somaCentavos(p2.corpo.vendedores, 'receitaLiquida'), centavosDeTexto(sul.receitaLiquida));
  });

  test('RF-09: período personalizado com o fim antes do início é recusado com 400', async () => {
    const { status, corpo } = await json(`${P1}?periodo=personalizado&de=2026-05&ate=2026-02`);
    assert.equal(status, 400);
    assert.equal(corpo.campo, 'ate');
    assert.equal(corpo.erro, 'O mês final precisa ser igual ou posterior ao inicial.');
  });

  test('RF-09: região, período e parâmetro repetido fora da lista são recusados com 400', async () => {
    for (const consulta of ['regiao=Atlantida', 'periodo=99m', 'periodo=1999', 'regiao=Sul&regiao=Norte', 'periodo=personalizado&de=2020-01&ate=2026-01']) {
      const { status } = await json(`${P2}?${consulta}`);
      assert.equal(status, 400, consulta);
    }
  });

  test('as opções de filtro vêm da base', async () => {
    const { corpo } = await json(P1);
    assert.deepEqual(corpo.opcoes.anos, [2026, 2025, 2024, 2023]);
    assert.equal(corpo.opcoes.meses.length, 36);
    assert.deepEqual([...corpo.opcoes.regioes].sort(), ['Centro-Oeste', 'Nordeste', 'Norte', 'Sudeste', 'Sul']);
  });

  test('RF-03: sem sessão a API responde 401, e os três perfis leem os painéis', async () => {
    for (const caminho of [P1, P2]) {
      const r = await pedir(portal.base, caminho);
      assert.equal(r.status, 401, caminho);
      for (const cookie of [gestor, analista, administrador]) {
        const { status } = await json(caminho, cookie);
        assert.equal(status, 200, caminho);
      }
    }
  });

  test('as páginas dos painéis carregam o Chart.js local e o CSS dos painéis', async () => {
    for (const rota of ['/', '/vendedores-e-regioes']) {
      const r = await pedir(portal.base, rota, { cookie: gestor });
      assert.equal(r.status, 200);
      const html = await r.text();
      assert.ok(html.includes(`<script defer src="${estatico('/js/vendor/chart.umd.min.js')}"></script>`));
      assert.ok(html.includes(`<link rel="stylesheet" href="${estatico('/css/painel.css')}">`));
      assert.match(html, /id="filtros"/);
      assert.doesNotMatch(html, /<!-- filtros -->/);
      assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, 'nenhuma origem externa');
    }
    const outra = await pedir(portal.base, '/notificacoes', { cookie: gestor });
    assert.doesNotMatch(await outra.text(), /chart\.umd/, 'só as páginas de painel carregam o Chart.js');
  });

  test('o Chart.js e a licença dele são servidos pelo portal', async () => {
    const js = await pedir(portal.base, '/js/vendor/chart.umd.min.js');
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    const licenca = await pedir(portal.base, '/js/vendor/LICENSE-chartjs.md');
    assert.equal(licenca.status, 200);
    assert.match(await licenca.text(), /MIT License/);
  });
});
