// npm run medir [-- --saida=<arquivo.json>] [-- --telas=/,/agente]
// Mede as telas do portal num Chrome já instalado, sem baixar navegador: tempos de carregamento em
// perfil de celular com rede lenta, varredura do axe-core, rolagem horizontal nas quatro larguras do
// desenho, mais a de 640 px que equivale a 1280 com zoom de 200%, e alvos de toque menores que 44 px
// a 360 px.
//
// O portal medido sobe aqui mesmo, numa pasta temporária com uma cópia do snapshot e porta livre:
// nada é lido nem gravado em var/. O Chrome abre com perfil temporário, sem conta e sem extensão, e
// é encerrado no fim. O caminho do Chrome pode ser indicado em CHROME_PATH.
//
// A medição de desempenho segue as condições do modo "devtools" do Lighthouse (celular de 412 px,
// atraso de 562,5 ms, 1,47 Mbps de descida, 675 kbps de subida e processador 4 vezes mais lento),
// mas os números são do próprio navegador e não a nota do Lighthouse.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { criarApp } from '../servidor/app.js';
import { PASTAS, RAIZ_PROJETO, absolutoDaRaiz } from '../servidor/caminhos.js';
import { lerConfig } from '../servidor/config.js';
import { criarContexto } from '../servidor/contexto.js';

const ADMINISTRADOR = 5;

export const TELAS_MEDIDAS = Object.freeze([
  { rota: '/entrada', nome: 'Entrada', semSessao: true },
  { rota: '/', nome: 'Visão geral' },
  { rota: '/vendedores-e-regioes', nome: 'Vendedores e regiões' },
  { rota: '/agente', nome: 'Agente' },
  { rota: '/notificacoes', nome: 'Notificações' },
  { rota: '/monitoramento', nome: 'Monitoramento' },
  { rota: '/power-bi', nome: 'Power BI' },
  { rota: '/administracao', nome: 'Administração: usuários' },
  { rota: '/administracao/log', nome: 'Administração: log' },
  { rota: '/administracao/feedbacks', nome: 'Administração: feedbacks' },
]);

const CELULAR = { width: 412, height: 823, deviceScaleFactor: 1.75, mobile: true };
const REDE_LENTA = { offline: false, latency: 562.5, downloadThroughput: (1474.56 * 1024) / 8, uploadThroughput: (675 * 1024) / 8 };
// 640 é a janela de 1280 com zoom de 200% (docs/design.md, seção 9).
const LARGURAS = [360, 640, 768, 1280, 1920];

function opcao(nome) {
  const arg = process.argv.find((a) => a.startsWith(`--${nome}=`));
  return arg ? arg.slice(nome.length + 3) : undefined;
}

function acharChrome() {
  const candidatos = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const achado = candidatos.find((c) => fs.existsSync(c));
  if (!achado) throw new Error('Chrome não encontrado. Indique o executável em CHROME_PATH.');
  return achado;
}

// Cliente mínimo do protocolo do Chrome, sobre o WebSocket do próprio Node.
function conectar(url) {
  return new Promise((ok, falha) => {
    const ws = new WebSocket(url);
    let proximo = 1;
    const pendentes = new Map();
    const ouvintes = new Set();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pendentes.has(msg.id)) {
        const { resolver, rejeitar } = pendentes.get(msg.id);
        pendentes.delete(msg.id);
        if (msg.error) rejeitar(new Error(`${msg.error.message} ${msg.error.data ?? ''}`));
        else resolver(msg.result);
      } else if (msg.method) {
        for (const o of ouvintes) o(msg);
      }
    });
    ws.addEventListener('error', () => falha(new Error('não foi possível falar com o Chrome')));
    ws.addEventListener('open', () =>
      ok({
        enviar(method, params = {}, sessionId) {
          const id = proximo++;
          ws.send(JSON.stringify({ id, method, params, sessionId }));
          return new Promise((resolver, rejeitar) => pendentes.set(id, { resolver, rejeitar }));
        },
        ouvir(fn) {
          ouvintes.add(fn);
          return () => ouvintes.delete(fn);
        },
        fechar() {
          ws.close();
        },
      }),
    );
  });
}

async function abrirChrome(perfil) {
  const processo = spawn(
    acharChrome(),
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${perfil}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--metrics-recording-only',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  const url = await new Promise((ok, falha) => {
    let texto = '';
    const tempo = setTimeout(() => falha(new Error('o Chrome não abriu a porta de depuração a tempo')), 20000);
    processo.stderr.on('data', (parte) => {
      texto += parte;
      const achado = texto.match(/DevTools listening on (ws:\/\/\S+)/);
      if (achado) {
        clearTimeout(tempo);
        ok(achado[1]);
      }
    });
    processo.on('exit', () => falha(new Error('o Chrome encerrou antes de abrir')));
  });
  return { processo, cdp: await conectar(url) };
}

async function subirPortalTemporario() {
  const raiz = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexo-medir-'));
  await fsp.cp(absolutoDaRaiz(RAIZ_PROJETO, PASTAS.snapshot), path.join(raiz, PASTAS.snapshot), { recursive: true });
  const silencioso = { info() {}, warn() {}, error() {} };
  const ctx = criarContexto({ raiz, config: lerConfig({ BASE_MODO: 'snapshot' }), log: silencioso });
  const r = await ctx.carga.executar({ gatilho: 'comando' });
  if (r.resultado === 'falha') throw new Error(`a carga do snapshot falhou: ${r.motivo}`);
  const app = criarApp({ ...ctx, raiz: RAIZ_PROJETO });
  const servidor = await new Promise((ok) => {
    const s = app.listen(0, '127.0.0.1', () => ok(s));
  });
  return {
    base: `http://127.0.0.1:${servidor.address().port}`,
    async derrubar() {
      await new Promise((ok) => servidor.close(ok));
      ctx.fechar();
      await fsp.rm(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    },
  };
}

async function cookieDeSessao(base, usuarioId) {
  const r = await fetch(`${base}/api/sessao`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ usuarioId }),
  });
  if (r.status !== 201) throw new Error(`a entrada respondeu ${r.status}`);
  const [par] = r.headers.get('set-cookie').split(';');
  const [name, ...valor] = par.split('=');
  return { name, value: valor.join('=') };
}

// Observadores de pintura, mudança de layout e tarefa longa, instalados antes de a página rodar.
const OBSERVADORES = `(() => {
  const m = { lcp: 0, cls: 0, longas: [], fcp: 0 };
  window.__medidas = m;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) m.lcp = Math.max(m.lcp, e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) m.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) m.longas.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') m.fcp = e.startTime; }).observe({ type: 'paint', buffered: true });
})();`;

async function novaAba(cdp) {
  const { targetId } = await cdp.enviar('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.enviar('Target.attachToTarget', { targetId, flatten: true });
  const em = (metodo, params) => cdp.enviar(metodo, params, sessionId);
  await em('Page.enable');
  await em('Network.enable');
  await em('Runtime.enable');
  return { targetId, sessionId, em };
}

function esperarCarga(cdp, sessionId, ociosoMs = 1500, limiteMs = 45000) {
  return new Promise((ok) => {
    let carregou = false;
    let emVoo = 0;
    let timer;
    const inicio = Date.now();
    const talvezTerminar = () => {
      clearTimeout(timer);
      if (carregou && emVoo <= 0) timer = setTimeout(fim, ociosoMs);
    };
    const fim = () => {
      parar();
      clearTimeout(limite);
      ok(Date.now() - inicio);
    };
    const limite = setTimeout(fim, limiteMs);
    const parar = cdp.ouvir((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Page.loadEventFired') carregou = true;
      if (msg.method === 'Network.requestWillBeSent') emVoo++;
      if (msg.method === 'Network.loadingFinished' || msg.method === 'Network.loadingFailed') emVoo--;
      talvezTerminar();
    });
  });
}

async function avaliar(em, expressao) {
  const r = await em('Runtime.evaluate', { expression: expressao, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

async function medirDesempenho(cdp, base, tela, cookie) {
  const aba = await novaAba(cdp);
  const { em, sessionId } = aba;
  await em('Network.clearBrowserCache');
  await em('Network.setCacheDisabled', { cacheDisabled: true });
  if (cookie) await em('Network.setCookie', { ...cookie, url: base });
  await em('Emulation.setDeviceMetricsOverride', CELULAR);
  await em('Emulation.setCPUThrottlingRate', { rate: 4 });
  await em('Network.emulateNetworkConditions', REDE_LENTA);
  await em('Page.addScriptToEvaluateOnNewDocument', { source: OBSERVADORES });

  const pedidos = [];
  const bytes = new Map();
  const parar = cdp.ouvir((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Network.requestWillBeSent') pedidos.push(msg.params.request.url);
    if (msg.method === 'Network.loadingFinished') bytes.set(msg.params.requestId, msg.params.encodedDataLength);
  });
  const espera = esperarCarga(cdp, sessionId);
  await em('Page.navigate', { url: `${base}${tela.rota}` });
  await espera;
  parar();

  const m = await avaliar(em, 'window.__medidas');
  const tbt = m.longas.filter(([inicio]) => inicio >= m.fcp).reduce((soma, [, duracao]) => soma + Math.max(0, duracao - 50), 0);
  const vistos = new Set();
  const repetidos = [];
  for (const url of pedidos) {
    if (vistos.has(url)) repetidos.push(url.replace(base, ''));
    vistos.add(url);
  }
  await cdp.enviar('Target.closeTarget', { targetId: aba.targetId });
  return {
    fcpMs: Math.round(m.fcp),
    lcpMs: Math.round(m.lcp),
    cls: Number(m.cls.toFixed(3)),
    tbtMs: Math.round(tbt),
    pedidos: pedidos.length,
    pedidosRepetidos: repetidos.length,
    urlsRepetidas: repetidos,
    kbTransferidos: Math.round([...bytes.values()].reduce((a, b) => a + b, 0) / 1024),
  };
}

const AXE = fs.readFileSync(path.join(RAIZ_PROJETO, 'node_modules/axe-core/axe.min.js'), 'utf8');

const SEM_ROLAGEM = '(() => document.documentElement.scrollWidth <= window.innerWidth)()';

// Elementos que agem e têm menos de 44 por 44 px na tela. Link dentro de texto corrido fica de fora,
// como prevê a exceção de alvo em linha.
const ALVOS_PEQUENOS = `(() => {
  const seletor = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])';
  const pequenos = [];
  for (const e of document.querySelectorAll(seletor)) {
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const estilo = getComputedStyle(e);
    if (estilo.visibility === 'hidden') continue;
    if (e.tagName === 'A' && estilo.display === 'inline' && e.closest('p, li, td')) continue;
    if (e.classList.contains('pular')) continue;
    if (r.width < 44 || r.height < 44) {
      const nome = (e.getAttribute('aria-label') || e.textContent || e.id || e.tagName).trim().replace(/\\s+/g, ' ').slice(0, 40);
      pequenos.push(nome + ' (' + Math.round(r.width) + 'x' + Math.round(r.height) + ')');
    }
  }
  return pequenos;
})()`;

async function varrerTela(cdp, base, tela, cookie) {
  const aba = await novaAba(cdp);
  const { em, sessionId } = aba;
  if (cookie) await em('Network.setCookie', { ...cookie, url: base });
  const resultado = { rolagemHorizontal: [], alvosPequenos: [], axe: {} };
  for (const largura of LARGURAS) {
    await em('Emulation.setDeviceMetricsOverride', { width: largura, height: largura < 768 ? 800 : 1080, deviceScaleFactor: 1, mobile: largura < 768 });
    const espera = esperarCarga(cdp, sessionId, 800);
    await em('Page.navigate', { url: `${base}${tela.rota}` });
    await espera;
    if (!(await avaliar(em, SEM_ROLAGEM))) resultado.rolagemHorizontal.push(largura);
    if (largura === 360 || largura === 1280) {
      await avaliar(em, `${AXE}\n;0`);
      const v = await avaliar(
        em,
        `axe.run(document, { resultTypes: ['violations'] }).then((r) => r.violations.map((v) => ({ id: v.id, impacto: v.impact, nos: v.nodes.length, exemplo: v.nodes[0]?.target?.join(' ') })))`,
      );
      resultado.axe[largura] = v;
    }
    if (largura === 360) resultado.alvosPequenos = await avaliar(em, ALVOS_PEQUENOS);
  }
  await cdp.enviar('Target.closeTarget', { targetId: aba.targetId });
  return resultado;
}

async function principal() {
  const filtro = opcao('telas')?.split(',');
  const telas = filtro ? TELAS_MEDIDAS.filter((t) => filtro.includes(t.rota)) : TELAS_MEDIDAS;
  const perfil = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexo-chrome-'));
  const portal = await subirPortalTemporario();
  const { processo, cdp } = await abrirChrome(perfil);
  const versao = (await cdp.enviar('Browser.getVersion')).product;
  const medidas = [];
  try {
    const cookie = await cookieDeSessao(portal.base, ADMINISTRADOR);
    for (const tela of telas) {
      const c = tela.semSessao ? null : cookie;
      // Uma rodada para aquecer o servidor e duas medidas; fica a mediana das duas pela LCP.
      await medirDesempenho(cdp, portal.base, tela, c);
      const rodadas = [await medirDesempenho(cdp, portal.base, tela, c), await medirDesempenho(cdp, portal.base, tela, c)];
      rodadas.sort((a, b) => a.lcpMs - b.lcpMs);
      const desempenho = rodadas[1];
      const varredura = await varrerTela(cdp, portal.base, tela, c);
      medidas.push({ ...tela, desempenho, ...varredura });
      console.error(`medido: ${tela.rota}`);
    }
  } finally {
    cdp.fechar();
    processo.kill();
    await portal.derrubar();
    await fsp.rm(perfil, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  }

  const relatorio = {
    momento: new Date().toISOString(),
    navegador: versao,
    node: process.version,
    axeCore: JSON.parse(fs.readFileSync(path.join(RAIZ_PROJETO, 'node_modules/axe-core/package.json'), 'utf8')).version,
    condicao: 'celular 412x823, DPR 1,75; rede 562,5 ms, 1,47 Mbps/675 kbps; CPU 4x; cache vazio',
    medidas,
  };
  const saida = opcao('saida');
  if (saida) fs.writeFileSync(saida, `${JSON.stringify(relatorio, null, 2)}\n`);

  console.log(`${relatorio.navegador} · axe-core ${relatorio.axeCore} · ${relatorio.condicao}\n`);
  console.log('| Tela | FCP | LCP | CLS | TBT | Pedidos | Repetidos | KB | axe 360 | axe 1280 | Rolagem | Alvos < 44 |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const m of medidas) {
    const d = m.desempenho;
    const axe = (lista) => (lista?.length ? lista.map((v) => `${v.id} (${v.impacto}, ${v.nos})`).join('; ') : 'nenhuma');
    console.log(
      `| ${m.nome} | ${d.fcpMs} | ${d.lcpMs} | ${d.cls} | ${d.tbtMs} | ${d.pedidos} | ${d.pedidosRepetidos} | ${d.kbTransferidos} | ${axe(m.axe[360])} | ${axe(m.axe[1280])} | ${m.rolagemHorizontal.join(', ') || 'nenhuma'} | ${m.alvosPequenos.length} |`,
    );
  }
  for (const m of medidas) {
    if (m.alvosPequenos.length) console.log(`\n${m.nome}, alvos menores que 44 px a 360: ${m.alvosPequenos.join('; ')}`);
  }
}

process.chdir(RAIZ_PROJETO);
principal().catch((erro) => {
  console.error(`[medir] ${erro.message}`);
  process.exitCode = 1;
});
