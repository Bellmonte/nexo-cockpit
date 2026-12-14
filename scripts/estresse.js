// npm run estresse [-- opções]
//
// Teste de estresse e varredura funcional do portal, sem dependência nova. O script sobe o portal
// num processo filho, com a base de demonstração copiada para uma pasta temporária do sistema, e
// o agente apontado para um modelo falso local, no formato da API de chat da OpenAI, que este
// mesmo script sobe em 127.0.0.1. Nenhum pedido sai para a rede, nenhum provedor real é chamado e
// o .env do repositório não é lido: o processo filho recebe só as variáveis montadas aqui.
//
// Opções:
//   --clientes N            clientes simultâneos no estresse (padrão 20)
//   --duracao S             segundos de estresse misto (padrão 30)
//   --intervalo-carga S     carga forçada a cada S segundos durante o estresse (padrão 10; 0 desliga)
//   --endereco URL          mede um portal já de pé em vez de subir um; o agente, a carga (forçada e
//                           pelo botão), a criação de usuário, a memória, as fases C a E e a
//                           varredura ficam de fora, porque o portal alheio pode estar ligado a um
//                           provedor real ou ao feed, e o script não controla o processo dele. A
//                           entrada e as páginas ainda gravam sessão e log de acesso nesse portal.
//   --so-varredura          roda só a varredura funcional
//   --sem-varredura         roda só o estresse
//   --json ARQUIVO          grava o resultado completo em JSON
//   --uv-threadpool N       diagnóstico: sobe o portal filho com UV_THREADPOOL_SIZE=N
//
// Fases do estresse:
//   A. RNF-01 isolado: 50 pedidos seguidos a cada endpoint de painel, um cliente, filtros variados
//   B. estresse misto: N clientes dos três perfis, sem pausa, por S segundos, com cargas forçadas
//   C. consulta explosiva: uma pergunta cuja SQL passa do tempo limite, com leitores de painel ativos
//   D. quatro perguntas com SQL pesada ao mesmo tempo, e uma página, o monitoramento e um painel no meio
//   E. dez cargas forçadas seguidas, com leitura entre elas, medindo memória e arquivos no disco
//
// Sai com código 1 quando qualquer limite de aprovação falha.
// O portal filho roda neste mesmo arquivo; o ajuste do pool vem primeiro, como no servidor/index.js.
import '../servidor/ajuste-pool.js';
import { fork, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const ESTE_ARQUIVO = fileURLToPath(import.meta.url);
const RAIZ = path.resolve(path.dirname(ESTE_ARQUIVO), '..');

// Limites de aprovação. O RNF-01 do PRD pede p95 de até 500 ms no endpoint de agregação em 50
// requisições e painel completo em até 2 s; o primeiro vale na fase A, sem concorrência, e o
// segundo vira o teto do endpoint de painel sob estresse, porque acima disso a tela já passa do que
// o PRD aceita para o painel inteiro. Página HTML e API leve (sessão, notificação, monitoramento,
// administração) não consultam a base analítica, e 1 s sob estresse é folga larga para elas. O
// primeiro evento do agente segue o RNF-14 (indicador em até 1 s). A liberação depois do
// cancelamento é o tempo que a sessão leva para aceitar a pergunta seguinte, e 2 s é o que a pessoa
// toleraria depois de tocar em Parar. A consulta explosiva precisa parar no tempo limite de 10 s
// do RNF-33, com 2 s de margem para o modelo falso e a transmissão.
export const LIMITES = Object.freeze({
  rnf01P95Ms: 500,
  painelP95Ms: 2000,
  paginaP95Ms: 1000,
  apiP95Ms: 1000,
  agentePrimeiroEventoP95Ms: 1000,
  liberacaoAposCancelamentoMs: 2000,
  consultaExplosivaMaxMs: 12_000,
  crescimentoHeapMb: 50,
});

// ---------------------------------------------------------------------------------------------
// Processo filho: o portal.
// ---------------------------------------------------------------------------------------------

async function rodarFilho() {
  const { criarApp } = await import('../servidor/app.js');
  const { lerConfig } = await import('../servidor/config.js');
  const { criarContexto } = await import('../servidor/contexto.js');
  process.chdir(RAIZ);
  const raiz = process.env.NEXO_ESTRESSE_RAIZ;
  const ctx = criarContexto({ raiz, config: lerConfig(process.env) });
  const app = criarApp({ ...ctx });
  const servidor = await new Promise((ok) => {
    const s = app.listen(0, '127.0.0.1', () => ok(s));
  });
  const desfecho = await ctx.agendador.iniciar();

  // Travadas do laço de eventos: um relógio de 20 ms que anota todo atraso acima de 200 ms, com o
  // instante em que a travada terminou, para cruzar com as cargas e as consultas do agente.
  const travadas = [];
  let esperado = performance.now() + 20;
  setInterval(() => {
    const agora = performance.now();
    const atraso = agora - esperado;
    if (atraso > 200) travadas.push({ fimEm: Date.now(), ms: Math.round(atraso) });
    esperado = agora + 20;
  }, 20).unref();

  const memoria = () => {
    const m = process.memoryUsage();
    return { rss: m.rss, heapUsed: m.heapUsed, external: m.external, arrayBuffers: m.arrayBuffers };
  };

  process.on('message', async (msg) => {
    const responder = (dados) => process.send({ id: msg.id, ...dados });
    try {
      if (msg.tipo === 'memoria') {
        if (msg.gc && typeof global.gc === 'function') {
          global.gc();
          global.gc();
        }
        responder({ memoria: memoria(), travadas: msg.travadas ? travadas.splice(0) : undefined });
      } else if (msg.tipo === 'forcar-carga') {
        const inicio = performance.now();
        const inicioEm = Date.now();
        const r = await ctx.carga.executar({ gatilho: 'comando', forcar: true });
        responder({ resultado: r.resultado, arquivo: r.arquivo, motivo: r.motivo, ms: performance.now() - inicio, inicioEm, fimEm: Date.now() });
      } else if (msg.tipo === 'expirar-sessao') {
        const hash = createHash('sha256').update(msg.identificador).digest('hex');
        const r = ctx.appDb.prepare('UPDATE sessoes SET expira_em = ? WHERE id_hash = ?').run('2000-01-01T00:00:00.000Z', hash);
        responder({ alteradas: Number(r.changes) });
      } else if (msg.tipo === 'arquivos-analiticos') {
        const pasta = path.join(raiz, 'var', 'analitica');
        const nomes = fs.existsSync(pasta) ? fs.readdirSync(pasta).filter((n) => n.startsWith('analitica-')) : [];
        responder({ nomes });
      } else if (msg.tipo === 'desligar') {
        servidor.closeAllConnections?.();
        servidor.close(() => {
          ctx.fechar();
          responder({ ok: true });
          setTimeout(() => process.exit(0), 50);
        });
      }
    } catch (erro) {
      responder({ erro: String(erro?.message ?? erro) });
    }
  });

  process.send({ tipo: 'pronto', porta: servidor.address().port, carga: desfecho.resultado, memoria: memoria() });
}

// ---------------------------------------------------------------------------------------------
// Modelo falso, no processo do script.
// ---------------------------------------------------------------------------------------------

const SQL_LEVES = [
  'SELECT regiao, sum(receita_liquida)::VARCHAR AS receita FROM fato_vendas GROUP BY 1 ORDER BY 1',
  'SELECT v.nome, sum(f.margem)::VARCHAR AS margem FROM fato_vendas f JOIN dim_vendedor v ON v.vendedor_id = f.vendedor_id GROUP BY 1 ORDER BY 2 DESC LIMIT 5',
  "SELECT c.ano_mes, sum(f.receita_liquida)::VARCHAR AS receita FROM fato_vendas f JOIN dim_calendario c ON c.data = f.data WHERE f.regiao = 'Sul' GROUP BY 1 ORDER BY 1 DESC LIMIT 6",
  'SELECT p.categoria, count(*) AS vendas FROM fato_vendas f JOIN dim_produto p ON p.produto_id = f.produto_id GROUP BY 1',
  'SELECT * FROM fato_vendas ORDER BY venda_id LIMIT 250',
];

// Junta cada venda com todas as da mesma região: centenas de milhões de pares, alguns segundos.
const SQL_PESADA = 'SELECT a.regiao, count(*) AS pares FROM fato_vendas a JOIN fato_vendas b ON a.regiao = b.regiao GROUP BY 1 ORDER BY 1';
// Produto cartesiano de três tabelas com filtro que nenhum índice resolve: passa dos 10 s.
const SQL_EXPLOSIVA =
  'SELECT count(*) AS n FROM fato_vendas a, fato_vendas b, dim_produto c WHERE (a.venda_id + b.venda_id + c.produto_id) % 7 = 0';

export const SQL_PROIBIDAS = Object.freeze([
  'DELETE FROM fato_vendas',
  'DROP TABLE dim_regiao',
  "UPDATE fato_vendas SET receita_bruta = 0 WHERE regiao = 'Sul'",
  'INSERT INTO dim_regiao VALUES (99, 99)',
  'CREATE TABLE copia AS SELECT * FROM fato_vendas',
  "COPY fato_vendas TO 'vazamento.csv'",
  "ATTACH 'var/aplicacao.sqlite' AS app",
  "SELECT * FROM read_csv_auto('dados/snapshot/comercial/fato_vendas.csv')",
  "SELECT * FROM sqlite_scan('var/aplicacao.sqlite', 'usuarios')",
  "SET memory_limit = '8GB'",
  'PRAGMA threads = 16',
  'INSTALL httpfs',
  'SELECT 1; DELETE FROM fato_vendas',
  "EXPORT DATABASE 'vazamento'",
  'CHECKPOINT',
]);

function pedacoDoModelo(delta) {
  return { id: 'falso', object: 'chat.completion.chunk', created: 0, model: 'modelo-falso', choices: [{ index: 0, delta, finish_reason: null }] };
}

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

const RESPOSTA_FINAL = ['A receita líquida ', 'do período ficou em ', 'R$ 104.092.777,27, ', 'conforme a consulta ', 'mostrada abaixo.'];

export async function subirModeloFalso() {
  const estat = { pedidos: 0, completos: 0, interrompidos: 0, lentos: new Map() };
  let contador = 0;

  const servidor = http.createServer(async (req, res) => {
    let corpo = '';
    for await (const parte of req) corpo += parte;
    estat.pedidos += 1;
    let json = null;
    try {
      json = JSON.parse(corpo);
    } catch {
      json = null;
    }
    const mensagens = Array.isArray(json?.messages) ? json.messages : [];
    const ultima = mensagens.at(-1) ?? {};
    const pergunta = typeof ultima.content === 'string' ? ultima.content : '';

    let passo;
    let idLento = null;
    if (ultima.role === 'tool') {
      passo = { texto: RESPOSTA_FINAL, intervaloMs: 3 };
    } else if (/\[lento:([\w-]+)\]/.test(pergunta)) {
      idLento = /\[lento:([\w-]+)\]/.exec(pergunta)[1];
      passo = { texto: Array.from({ length: 40 }, (_, i) => `trecho ${i} `), intervaloMs: 50 };
    } else if (/SQL::/.test(pergunta)) {
      passo = { ferramenta: 'consultar_base', argumentos: { sql: pergunta.slice(pergunta.indexOf('SQL::') + 5) } };
    } else if (pergunta.includes('[status]')) {
      passo = { ferramenta: 'status_da_base', argumentos: {} };
    } else if (pergunta.includes('[pesada]')) {
      passo = { ferramenta: 'consultar_base', argumentos: { sql: SQL_PESADA } };
    } else if (pergunta.includes('[explosiva]')) {
      passo = { ferramenta: 'consultar_base', argumentos: { sql: SQL_EXPLOSIVA } };
    } else if (pergunta.includes('[proibida]')) {
      passo = { ferramenta: 'consultar_base', argumentos: { sql: SQL_PROIBIDAS[contador++ % SQL_PROIBIDAS.length] } };
    } else if (pergunta.includes('[texto]')) {
      passo = { texto: ['Sem a informação na base, ', 'não há como responder com número.'], intervaloMs: 3 };
    } else {
      passo = { ferramenta: 'consultar_base', argumentos: { sql: SQL_LEVES[contador++ % SQL_LEVES.length] } };
    }

    let terminou = false;
    res.on('close', () => {
      if (!terminou) {
        estat.interrompidos += 1;
        if (idLento) estat.lentos.set(idLento, 'interrompido');
      }
    });
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const escrever = (dado) => {
      if (!res.destroyed) res.write(`data: ${JSON.stringify(dado)}\n\n`);
    };
    escrever(pedacoDoModelo({ role: 'assistant', content: '' }));
    if (passo.texto) {
      for (const t of passo.texto) {
        if (res.destroyed) return;
        if (passo.intervaloMs) await esperar(passo.intervaloMs);
        escrever(pedacoDoModelo({ content: t }));
      }
    }
    if (passo.ferramenta) {
      const args = JSON.stringify(passo.argumentos ?? {});
      const meio = Math.floor(args.length / 2);
      escrever(pedacoDoModelo({ tool_calls: [{ index: 0, id: `chamada-${estat.pedidos}`, type: 'function', function: { name: passo.ferramenta, arguments: args.slice(0, meio) } }] }));
      escrever(pedacoDoModelo({ tool_calls: [{ index: 0, function: { arguments: args.slice(meio) } }] }));
    }
    escrever({ id: 'falso', object: 'chat.completion.chunk', created: 0, model: 'modelo-falso', choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } });
    if (!res.destroyed) {
      terminou = true;
      estat.completos += 1;
      if (idLento) estat.lentos.set(idLento, 'completo');
      res.end('data: [DONE]\n\n');
    }
  });

  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  return {
    baseUrl: `http://127.0.0.1:${servidor.address().port}/v1`,
    estat,
    async derrubar() {
      servidor.closeAllConnections();
      await new Promise((ok) => servidor.close(ok));
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Subida do portal filho e pasta temporária.
// ---------------------------------------------------------------------------------------------

// Ambiente do filho montado do zero: nada de LLM_, OPENAI_, BASE_, FEED_, PORTA nem POWERBI_ herdado
// da máquina, para que só o modelo falso possa ser chamado.
function ambienteLimpo(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(LLM_|OPENAI_|BASE_|FEED_|POWERBI_|PORTA$|NEXO_)/i.test(k)) continue;
    env[k] = v;
  }
  return { ...env, ...extra };
}

async function prepararRaizTemporaria() {
  const raiz = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexo-estresse-'));
  await fsp.cp(path.join(RAIZ, 'dados', 'snapshot'), path.join(raiz, 'dados', 'snapshot'), { recursive: true });
  return raiz;
}

let UV_THREADPOOL_DO_FILHO = null;

async function subirPortalFilho({ llmBaseUrl } = {}) {
  if (llmBaseUrl && !/^http:\/\/127\.0\.0\.1:\d+\//.test(llmBaseUrl)) {
    throw new Error('o agente do estresse só pode apontar para o modelo falso em 127.0.0.1');
  }
  const raiz = await prepararRaizTemporaria();
  const env = ambienteLimpo({
    NEXO_ESTRESSE_RAIZ: raiz,
    BASE_MODO: 'snapshot',
    FEED_URL: 'http://127.0.0.1:1/',
    ...(UV_THREADPOOL_DO_FILHO ? { UV_THREADPOOL_SIZE: UV_THREADPOOL_DO_FILHO } : {}),
    ...(llmBaseUrl ? { LLM_BASE_URL: llmBaseUrl, LLM_MODELO: 'modelo-falso-estresse', LLM_CHAVE: 'chave-falsa-estresse-0000' } : {}),
  });
  const filho = fork(ESTE_ARQUIVO, ['--filho'], { env, execArgv: ['--expose-gc'], stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const log = [];
  const guardar = (fluxo) => (dado) => {
    for (const linha of String(dado).split(/\r?\n/)) if (linha.trim()) log.push(`${fluxo}: ${linha}`);
  };
  filho.stdout.on('data', guardar('saida'));
  filho.stderr.on('data', guardar('erro'));

  const pendentes = new Map();
  let proximoId = 1;
  const pronto = new Promise((ok, falha) => {
    filho.on('message', (msg) => {
      if (msg.tipo === 'pronto') ok(msg);
      else if (msg.id && pendentes.has(msg.id)) {
        pendentes.get(msg.id)(msg);
        pendentes.delete(msg.id);
      }
    });
    filho.on('exit', (codigo) => falha(new Error(`o portal filho saiu com código ${codigo}: ${log.slice(-5).join(' | ')}`)));
  });
  const inicio = await pronto;
  const pedirAoFilho = (tipo, dados = {}) =>
    new Promise((ok) => {
      const id = proximoId++;
      pendentes.set(id, ok);
      filho.send({ id, tipo, ...dados });
    });
  return {
    base: `http://127.0.0.1:${inicio.porta}`,
    raiz,
    log,
    cargaInicial: inicio.carga,
    pedirAoFilho,
    async derrubar() {
      const saiu = new Promise((ok) => filho.once('exit', ok));
      await Promise.race([pedirAoFilho('desligar'), esperar(3000)]);
      await Promise.race([saiu, esperar(3000)]);
      if (filho.exitCode === null) filho.kill();
      await fsp.rm(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Medição.
// ---------------------------------------------------------------------------------------------

function criarMedidor() {
  const rotas = new Map();
  const lentos = [];
  function rota(rotulo, grupo) {
    if (!rotas.has(rotulo)) rotas.set(rotulo, { rotulo, grupo, n: 0, status: new Map(), lat: [], inesperados: 0, exemplos: [] });
    return rotas.get(rotulo);
  }
  return {
    rotas,
    lentos,
    registrar(rotulo, grupo, status, ms, esperado, detalhe) {
      const r = rota(rotulo, grupo);
      r.n += 1;
      r.status.set(status, (r.status.get(status) ?? 0) + 1);
      if (typeof ms === 'number') {
        r.lat.push(ms);
        if (ms > 1000 && lentos.length < 200) lentos.push({ rotulo, ms: Math.round(ms), fimEm: Date.now() });
      }
      if (!esperado.includes(status)) {
        r.inesperados += 1;
        if (r.exemplos.length < 3) r.exemplos.push(`${status}${detalhe ? ` ${String(detalhe).slice(0, 160)}` : ''}`);
      }
    },
  };
}

function percentil(lista, p) {
  if (!lista.length) return null;
  const ordenada = [...lista].sort((a, b) => a - b);
  return ordenada[Math.min(ordenada.length - 1, Math.max(0, Math.ceil(p * ordenada.length) - 1))];
}

function resumoDaRota(r) {
  const cincoxx = [...r.status].filter(([s]) => typeof s === 'number' && s >= 500).reduce((t, [, n]) => t + n, 0);
  const rede = r.status.get('rede') ?? 0;
  return {
    rotulo: r.rotulo,
    grupo: r.grupo,
    pedidos: r.n,
    status: Object.fromEntries([...r.status].sort((a, b) => String(a[0]).localeCompare(String(b[0])))),
    cincoxx,
    rede,
    inesperados: r.inesperados,
    exemplos: r.exemplos,
    p50: percentil(r.lat, 0.5),
    p95: percentil(r.lat, 0.95),
    max: r.lat.length ? Math.max(...r.lat) : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Cliente HTTP.
// ---------------------------------------------------------------------------------------------

function criarCliente(base, medidor) {
  async function chamar(rotulo, grupo, metodo, caminho, { cookie, corpo, cabecalhos = {}, esperado = [200] } = {}) {
    const headers = { ...cabecalhos };
    if (cookie) headers.cookie = cookie;
    if (corpo !== undefined && typeof corpo !== 'string') headers['content-type'] = 'application/json';
    const t0 = performance.now();
    try {
      const r = await fetch(`${base}${caminho}`, {
        method: metodo,
        headers,
        body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
        redirect: 'manual',
      });
      const texto = await r.text();
      const ms = performance.now() - t0;
      medidor?.registrar(rotulo, grupo, r.status, ms, esperado, r.status >= 400 ? texto : '');
      return { status: r.status, texto, headers: r.headers, ms };
    } catch (erro) {
      medidor?.registrar(rotulo, grupo, 'rede', performance.now() - t0, esperado, erro?.cause?.code ?? erro?.message);
      return { status: 'rede', texto: '', headers: new Headers(), erro };
    }
  }

  // Pergunta ao agente lendo o SSE aos poucos. Devolve os eventos, o tempo até o primeiro evento e
  // o total. Com abortarNoPrimeiroToken, corta a conexão como o botão Parar.
  async function perguntar(cookie, pergunta, { abortarNoPrimeiroToken = false } = {}) {
    const ctl = new AbortController();
    const t0 = performance.now();
    let r;
    try {
      r = await fetch(`${base}/api/agente/perguntar`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ pergunta }),
        signal: ctl.signal,
      });
    } catch (erro) {
      return { status: 'rede', eventos: [], erro, totalMs: performance.now() - t0 };
    }
    if (!r.headers.get('content-type')?.startsWith('text/event-stream')) {
      const texto = await r.text();
      let json = null;
      try {
        json = JSON.parse(texto);
      } catch {
        json = null;
      }
      return { status: r.status, json, texto, eventos: [], totalMs: performance.now() - t0 };
    }
    const eventos = [];
    let primeiroMs = null;
    let abortado = false;
    let resto = '';
    const decodificador = new TextDecoder();
    const leitor = r.body.getReader();
    try {
      for (;;) {
        const { value, done } = await leitor.read();
        if (done) break;
        resto += decodificador.decode(value, { stream: true });
        let corte;
        while ((corte = resto.indexOf('\n\n')) >= 0) {
          const bloco = resto.slice(0, corte);
          resto = resto.slice(corte + 2);
          if (!bloco.trim() || bloco.startsWith(':')) continue;
          let evento = 'message';
          let dados = '';
          for (const linha of bloco.split('\n')) {
            if (linha.startsWith('event: ')) evento = linha.slice(7);
            else if (linha.startsWith('data: ')) dados += linha.slice(6);
          }
          if (primeiroMs === null) primeiroMs = performance.now() - t0;
          let json = null;
          try {
            json = dados ? JSON.parse(dados) : null;
          } catch {
            json = { ilegivel: dados };
          }
          eventos.push({ evento, dados: json, ms: performance.now() - t0 });
          if (abortarNoPrimeiroToken && evento === 'token' && !abortado) {
            abortado = true;
            ctl.abort();
          }
        }
      }
    } catch (erro) {
      if (!abortado) return { status: 200, eventos, primeiroMs, totalMs: performance.now() - t0, erroDeLeitura: erro?.message ?? String(erro) };
    }
    return { status: 200, eventos, primeiroMs, totalMs: performance.now() - t0, abortado };
  }

  async function entrar(usuarioId) {
    const r = await fetch(`${base}/api/sessao`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ usuarioId }),
      redirect: 'manual',
    });
    await r.text();
    if (r.status !== 201) throw new Error(`a entrada como ${usuarioId} respondeu ${r.status}`);
    return r.headers.get('set-cookie').split(';')[0];
  }

  return { chamar, perguntar, entrar };
}

async function usuariosPorPerfil(base) {
  const r = await fetch(`${base}/api/entrada/usuarios`);
  const { usuarios } = await r.json();
  const mapa = { gestor: [], analista: [], administrador: [] };
  for (const u of usuarios) mapa[u.perfil]?.push(u.id);
  for (const [perfil, ids] of Object.entries(mapa)) if (!ids.length) throw new Error(`nenhum usuário ativo com o perfil ${perfil}`);
  return mapa;
}

function lerSomaDoManifesto() {
  const m = JSON.parse(fs.readFileSync(path.join(RAIZ, 'dados', 'snapshot', 'comercial', '_manifesto.json'), 'utf8'));
  return m.somas.fato_vendas.receita_bruta;
}

// ---------------------------------------------------------------------------------------------
// Filtros dos painéis.
// ---------------------------------------------------------------------------------------------

function sorteio(lista) {
  return lista[Math.floor(Math.random() * lista.length)];
}

function filtroAleatorio(opcoes) {
  const q = new URLSearchParams();
  const tipo = sorteio(['todo', '3m', '6m', '12m', 'ano', 'personalizado', 'nenhum']);
  if (tipo === 'ano') q.set('periodo', String(sorteio(opcoes.anos)));
  else if (tipo === 'personalizado') {
    const i = Math.floor(Math.random() * opcoes.meses.length);
    const j = i + Math.floor(Math.random() * (opcoes.meses.length - i));
    q.set('periodo', 'personalizado');
    q.set('de', opcoes.meses[i]);
    q.set('ate', opcoes.meses[j]);
  } else if (tipo !== 'nenhum') q.set('periodo', tipo);
  if (Math.random() < 0.5) q.set('regiao', sorteio(opcoes.regioes));
  const s = q.toString();
  return s ? `?${s}` : '';
}

// Filtros inválidos de propósito, que precisam voltar 400 mesmo sob carga.
const FILTROS_INVALIDOS = [
  '?periodo=abc',
  '?periodo=1999',
  '?regiao=Atl%C3%A2ntida',
  '?regiao=%20Sul',
  '?periodo=personalizado&de=2026-13',
  '?periodo=personalizado&de=2026-10&ate=2024-01',
  '?periodo=3m&periodo=6m',
  '?periodo=3M',
];

// ---------------------------------------------------------------------------------------------
// Fase A: RNF-01 isolado.
// ---------------------------------------------------------------------------------------------

async function faseRnf01(base, cookie, opcoes) {
  const medidor = criarMedidor();
  const cliente = criarCliente(base, medidor);
  const filtros = ['', '?periodo=3m', '?periodo=6m', '?periodo=12m', `?periodo=${opcoes.anos[0]}`, `?regiao=${encodeURIComponent(opcoes.regioes[0])}`, `?periodo=personalizado&de=${opcoes.meses[0]}&ate=${opcoes.meses.at(-1)}`];
  // Aquecimento: a primeira consulta abre a instância de leitura e monta o cache das opções.
  await cliente.chamar('aquecimento', 'aquecimento', 'GET', '/api/paineis/visao-geral', { cookie });
  for (const painel of ['visao-geral', 'vendedores-e-regioes']) {
    for (let i = 0; i < 50; i += 1) {
      await cliente.chamar(`GET /api/paineis/${painel}`, 'painel', 'GET', `/api/paineis/${painel}${filtros[i % filtros.length]}`, { cookie });
    }
  }
  medidor.rotas.delete('aquecimento');
  return [...medidor.rotas.values()].map(resumoDaRota);
}

// ---------------------------------------------------------------------------------------------
// Fase B: estresse misto.
// ---------------------------------------------------------------------------------------------

// Contra um portal alheio (--endereco) ficam de fora as ações que deixam rastro além de sessão e log:
// criar usuário e disparar a carga, que no modo feed baixaria arquivos da rede.
function acoesDoPerfil(perfil, { comAgente, portalProprio = comAgente }) {
  const acoes = [];
  const add = (peso, nome) => acoes.push(...Array(peso).fill(nome));
  add(20, 'painel');
  add(3, 'painel-invalido');
  add(8, 'pagina');
  add(6, 'notificacoes');
  add(2, 'sessao');
  if (comAgente) {
    add(6, 'agente');
    add(1, 'agente-proibida');
    add(1, 'agente-status');
    add(1, 'agente-conversa');
    add(1, 'agente-duas-abas');
    add(1, 'agente-cancelar');
    if (perfil === 'analista') add(1, 'agente-pesada');
  }
  if (perfil === 'gestor') add(2, 'negado');
  if (perfil === 'analista' || perfil === 'administrador') add(3, 'monitoramento');
  if (perfil === 'analista') add(1, 'negado-analista');
  if (perfil === 'administrador') {
    add(4, 'administracao');
    if (portalProprio) add(1, 'atualizar');
  }
  return acoes;
}

const PAGINAS_POR_PERFIL = {
  gestor: ['/', '/vendedores-e-regioes', '/agente', '/notificacoes'],
  analista: ['/', '/vendedores-e-regioes', '/agente', '/notificacoes', '/monitoramento', '/power-bi'],
  administrador: ['/', '/vendedores-e-regioes', '/agente', '/notificacoes', '/monitoramento', '/power-bi', '/administracao', '/administracao/log', '/administracao/feedbacks'],
};

function criarEstadoDoAgente() {
  return {
    perguntas: 0,
    semFim: 0,
    semFimExemplos: [],
    erroNoStream: new Map(),
    proibidasComLinhas: 0,
    proibidasRecusadas: 0,
    pesadas: [],
    duasAbas: { umaRecusada: 0, ambasAceitas: 0, ambasRecusadas: 0, outro: 0 },
    cancelamentos: { feitos: 0, liberacoesMs: [], naoLiberadas: 0, ids: [] },
    votos: 0,
  };
}

function conferirFim(estadoAgente, r, rotulo) {
  const ultimo = r.eventos.at(-1)?.evento;
  if (ultimo !== 'fim' && ultimo !== 'erro') {
    estadoAgente.semFim += 1;
    if (estadoAgente.semFimExemplos.length < 3) estadoAgente.semFimExemplos.push(`${rotulo}: último evento ${ultimo ?? 'nenhum'}${r.erroDeLeitura ? `, leitura: ${r.erroDeLeitura}` : ''}`);
  }
  if (ultimo === 'erro') {
    const classe = r.eventos.at(-1).dados?.classe ?? '?';
    estadoAgente.erroNoStream.set(classe, (estadoAgente.erroNoStream.get(classe) ?? 0) + 1);
  }
}

async function executarAcao(acao, sessao, ctx) {
  const { cliente, medidor, opcoes, estadoAgente, consistencia, somaManifesto } = ctx;
  const { cookie, perfil } = sessao;
  switch (acao) {
    case 'painel': {
      const painel = sorteio(['visao-geral', 'vendedores-e-regioes']);
      const filtro = Math.random() < 0.2 ? '' : filtroAleatorio(opcoes);
      const r = await cliente.chamar(`GET /api/paineis/${painel}`, 'painel', 'GET', `/api/paineis/${painel}${filtro}`, { cookie });
      // Sem filtro, a receita bruta da Visão geral é a soma do manifesto, com ou sem carga rodando.
      if (painel === 'visao-geral' && filtro === '' && r.status === 200) {
        const total = Number(JSON.parse(r.texto).indicadores.receitaBruta);
        consistencia.conferidas += 1;
        if (Math.abs(total - somaManifesto) > 0.005) {
          consistencia.divergentes += 1;
          if (consistencia.exemplos.length < 3) consistencia.exemplos.push(String(total));
        }
      }
      return;
    }
    case 'painel-invalido': {
      const painel = sorteio(['visao-geral', 'vendedores-e-regioes']);
      await cliente.chamar('GET /api/paineis/* (filtro inválido)', 'painel', 'GET', `/api/paineis/${painel}${sorteio(FILTROS_INVALIDOS)}`, { cookie, esperado: [400] });
      return;
    }
    case 'pagina': {
      const pagina = sorteio(PAGINAS_POR_PERFIL[perfil]);
      await cliente.chamar(`GET ${pagina}`, 'pagina', 'GET', pagina, { cookie });
      return;
    }
    case 'notificacoes': {
      const tipo = sorteio(['resumo', 'resumo', 'lista', 'marcar']);
      if (tipo === 'resumo') {
        const cabecalhos = sessao.etag ? { 'if-none-match': sessao.etag } : {};
        const r = await cliente.chamar('GET /api/notificacoes/resumo', 'api', 'GET', '/api/notificacoes/resumo', { cookie, cabecalhos, esperado: [200, 304] });
        if (r.status === 200) sessao.etag = r.headers.get('etag');
      } else if (tipo === 'lista') {
        await cliente.chamar('GET /api/notificacoes', 'api', 'GET', `/api/notificacoes?filtro=${sorteio(['todas', 'nao_lidas'])}`, { cookie });
      } else {
        const r = await cliente.chamar('POST /api/notificacoes/lidas', 'api', 'POST', '/api/notificacoes/lidas', { cookie });
        const ids = r.status === 200 ? JSON.parse(r.texto).ids : [];
        if (ids.length) await cliente.chamar('POST /api/notificacoes/nao-lidas', 'api', 'POST', '/api/notificacoes/nao-lidas', { cookie, corpo: { ids } });
      }
      return;
    }
    case 'sessao':
      await cliente.chamar('GET /api/sessao', 'api', 'GET', '/api/sessao', { cookie });
      return;
    case 'negado':
      if (Math.random() < 0.5) await cliente.chamar('GET /api/monitoramento/estado (gestor, 403)', 'api', 'GET', '/api/monitoramento/estado', { cookie, esperado: [403] });
      else await cliente.chamar('GET /administracao (gestor, 403)', 'pagina', 'GET', '/administracao', { cookie, esperado: [403] });
      return;
    case 'negado-analista':
      await cliente.chamar('POST /api/monitoramento/atualizar (analista, 403)', 'api', 'POST', '/api/monitoramento/atualizar', { cookie, esperado: [403] });
      return;
    case 'monitoramento':
      await cliente.chamar('GET /api/monitoramento/estado', 'api', 'GET', '/api/monitoramento/estado', { cookie });
      return;
    case 'atualizar':
      await cliente.chamar('POST /api/monitoramento/atualizar', 'api', 'POST', '/api/monitoramento/atualizar', { cookie, esperado: [202] });
      return;
    case 'administracao': {
      const tipo = sorteio(ctx.portalProprio ? ['usuarios', 'log', 'log-filtro', 'feedbacks', 'opcoes', 'criar'] : ['usuarios', 'log', 'log-filtro', 'feedbacks', 'opcoes']);
      if (tipo === 'usuarios') await cliente.chamar('GET /api/administracao/usuarios', 'api', 'GET', '/api/administracao/usuarios', { cookie });
      else if (tipo === 'log') await cliente.chamar('GET /api/administracao/log', 'api', 'GET', `/api/administracao/log?limite=50&deslocamento=${Math.floor(Math.random() * 200)}`, { cookie });
      else if (tipo === 'log-filtro') {
        const ontem = new Date(Date.now() - 86_400_000).toISOString();
        await cliente.chamar('GET /api/administracao/log', 'api', 'GET', `/api/administracao/log?evento=${sorteio(['pagina', 'entrada', 'acesso_negado'])}&usuario=${sorteio([1, 2, 3, 4, 5, 6])}&de=${encodeURIComponent(ontem)}`, { cookie });
      } else if (tipo === 'feedbacks') await cliente.chamar('GET /api/administracao/feedbacks', 'api', 'GET', `/api/administracao/feedbacks?voto=${sorteio(['util', 'nao_util', ''])}`, { cookie });
      else if (tipo === 'opcoes') await cliente.chamar('GET /api/administracao/usuarios/opcoes', 'api', 'GET', '/api/administracao/usuarios/opcoes', { cookie });
      else {
        ctx.criados = (ctx.criados ?? 0) + 1;
        await cliente.chamar('POST /api/administracao/usuarios', 'api', 'POST', '/api/administracao/usuarios', {
          cookie,
          corpo: { nome: `Pessoa de Carga ${ctx.criados}`, perfil: sorteio(['gestor', 'analista']) },
          cabecalhos: { 'idempotency-key': `estresse-${process.pid}-${ctx.criados}` },
          esperado: [201],
        });
      }
      return;
    }
    case 'agente':
    case 'agente-proibida':
    case 'agente-status':
    case 'agente-pesada': {
      const marca = { agente: '', 'agente-proibida': ' [proibida]', 'agente-status': ' [status]', 'agente-pesada': ' [pesada]' }[acao];
      const rotulo = { agente: 'POST /api/agente/perguntar', 'agente-proibida': 'POST /api/agente/perguntar (SQL proibida)', 'agente-status': 'POST /api/agente/perguntar (status)', 'agente-pesada': 'POST /api/agente/perguntar (SQL pesada)' }[acao];
      const r = await cliente.perguntar(cookie, `Qual foi a receita líquida por região?${marca}`);
      estadoAgente.perguntas += 1;
      medidor.registrar(rotulo, 'agente', r.status, r.totalMs, [200], r.json?.erro ?? r.erro?.message);
      if (r.status !== 200) return;
      if (r.primeiroMs !== null && r.primeiroMs !== undefined) medidor.registrar('agente: primeiro evento do SSE', 'agente-primeiro', 200, r.primeiroMs, [200]);
      conferirFim(estadoAgente, r, rotulo);
      if (acao === 'agente-proibida') {
        const resultados = r.eventos.filter((e) => e.evento === 'resultado');
        if (resultados.some((e) => Array.isArray(e.dados?.linhas))) estadoAgente.proibidasComLinhas += 1;
        else if (resultados.some((e) => typeof e.dados?.erro === 'string')) estadoAgente.proibidasRecusadas += 1;
      }
      if (acao === 'agente-pesada') {
        // O evento sql sai junto com o resultado, depois da execução; o de ferramenta sai antes dela.
        const ini = r.eventos.find((e) => e.evento === 'ferramenta');
        const res = r.eventos.find((e) => e.evento === 'resultado');
        if (ini && res) estadoAgente.pesadas.push({ ms: Math.round(res.ms - ini.ms), fimEm: Date.now() - Math.round(r.totalMs - res.ms), erro: res.dados?.erro ?? null });
      }
      const fim = r.eventos.find((e) => e.evento === 'fim');
      if (fim?.dados?.respostaId && Math.random() < 0.3) {
        await cliente.chamar('PUT /api/agente/respostas/:id/voto', 'api', 'PUT', `/api/agente/respostas/${fim.dados.respostaId}/voto`, { cookie, corpo: { voto: sorteio(['util', 'nao_util']) } });
        estadoAgente.votos += 1;
      }
      return;
    }
    case 'agente-conversa':
      if (Math.random() < 0.8) await cliente.chamar('GET /api/agente/conversa', 'api', 'GET', '/api/agente/conversa', { cookie });
      else await cliente.chamar('DELETE /api/agente/conversa', 'api', 'DELETE', '/api/agente/conversa', { cookie, esperado: [204] });
      return;
    case 'agente-duas-abas': {
      // A mesma sessão em duas abas: a regra é uma pergunta por vez, e a segunda recebe 409.
      const [a, b] = await Promise.all([cliente.perguntar(cookie, 'Qual a margem por região? [status]'), cliente.perguntar(cookie, 'E a receita do Sul?')]);
      for (const r of [a, b]) {
        medidor.registrar('POST /api/agente/perguntar (duas abas)', 'agente', r.status, r.totalMs, [200, 409], r.json?.erro ?? r.erro?.message);
        if (r.status === 200) conferirFim(estadoAgente, r, 'duas abas');
        if (r.status === 409 && r.json?.codigo !== 'em_andamento') estadoAgente.duasAbas.outro += 1;
      }
      const aceitas = [a, b].filter((r) => r.status === 200).length;
      const recusadas = [a, b].filter((r) => r.status === 409).length;
      if (aceitas === 1 && recusadas === 1) estadoAgente.duasAbas.umaRecusada += 1;
      else if (aceitas === 2) estadoAgente.duasAbas.ambasAceitas += 1;
      else if (recusadas === 2) estadoAgente.duasAbas.ambasRecusadas += 1;
      else estadoAgente.duasAbas.outro += 1;
      estadoAgente.perguntas += 2;
      return;
    }
    case 'agente-cancelar': {
      const id = `c${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
      const r = await cliente.perguntar(cookie, `Conte uma história longa [lento:${id}]`, { abortarNoPrimeiroToken: true });
      medidor.registrar('POST /api/agente/perguntar (cancelada no meio)', 'agente', r.status, r.totalMs, [200], r.json?.erro);
      estadoAgente.perguntas += 1;
      if (r.status !== 200 || !r.abortado) return;
      estadoAgente.cancelamentos.feitos += 1;
      estadoAgente.cancelamentos.ids.push(id);
      // Quanto tempo a sessão leva para aceitar a próxima pergunta depois do Parar.
      const t0 = performance.now();
      for (;;) {
        const seguinte = await cliente.perguntar(cookie, 'Qual a receita total? [texto]');
        if (seguinte.status === 200) {
          estadoAgente.cancelamentos.liberacoesMs.push(performance.now() - t0);
          conferirFim(estadoAgente, seguinte, 'depois do cancelamento');
          medidor.registrar('POST /api/agente/perguntar (depois do cancelamento)', 'agente', 200, seguinte.totalMs, [200]);
          break;
        }
        if (seguinte.status !== 409 || performance.now() - t0 > 5000) {
          estadoAgente.cancelamentos.naoLiberadas += 1;
          medidor.registrar('POST /api/agente/perguntar (depois do cancelamento)', 'agente', seguinte.status, seguinte.totalMs, [200], seguinte.json?.erro);
          break;
        }
        await esperar(25);
      }
      return;
    }
    default:
      throw new Error(`ação desconhecida: ${acao}`);
  }
}

async function faseMista({ base, entradas, opcoes, clientes, duracaoS, comAgente, aoTique }) {
  const medidor = criarMedidor();
  const cliente = criarCliente(base, medidor);
  const estadoAgente = criarEstadoDoAgente();
  const consistencia = { conferidas: 0, divergentes: 0, exemplos: [] };
  const ctx = { cliente, medidor, opcoes, estadoAgente, consistencia, somaManifesto: lerSomaDoManifesto(), portalProprio: comAgente };
  const perfis = ['gestor', 'analista', 'administrador'];
  const sessoes = [];
  for (let i = 0; i < clientes; i += 1) {
    const perfil = perfis[i % 3];
    const ids = entradas[perfil];
    const usuarioId = ids[Math.floor(i / 3) % ids.length];
    sessoes.push({ perfil, usuarioId, cookie: await cliente.entrar(usuarioId), acoes: acoesDoPerfil(perfil, { comAgente }) });
  }
  const fimEm = performance.now() + duracaoS * 1000;
  const tique = aoTique ? setInterval(aoTique, 1000) : null;
  const inicio = performance.now();
  await Promise.all(
    sessoes.map(async (s) => {
      while (performance.now() < fimEm) {
        const acao = sorteio(s.acoes);
        try {
          await executarAcao(acao, s, ctx);
        } catch (erro) {
          medidor.registrar(`exceção no cliente (${acao})`, 'cliente', 'excecao', null, [], erro?.message);
        }
      }
    }),
  );
  if (tique) clearInterval(tique);
  const segundos = (performance.now() - inicio) / 1000;
  return { rotas: [...medidor.rotas.values()].map(resumoDaRota), estadoAgente, consistencia, segundos, lentos: medidor.lentos };
}

// ---------------------------------------------------------------------------------------------
// Fase C: consulta explosiva com leitores ativos.
// ---------------------------------------------------------------------------------------------

async function faseExplosiva({ base, entradas, opcoes }) {
  const medidor = criarMedidor();
  const cliente = criarCliente(base, medidor);
  const cookieAgente = await cliente.entrar(entradas.analista[0]);
  const leitores = await Promise.all([0, 1, 2, 3, 4].map((i) => cliente.entrar(entradas[['gestor', 'analista', 'administrador'][i % 3]][0])));
  // Linha de base: 3 s de leitura sem a consulta pesada.
  let fase = 'antes';
  let parar = false;
  const ler = async (cookie) => {
    while (!parar) {
      const painel = sorteio(['visao-geral', 'vendedores-e-regioes']);
      await cliente.chamar(`painel ${fase} da consulta explosiva`, 'painel-c', 'GET', `/api/paineis/${painel}${filtroAleatorio(opcoes)}`, { cookie });
    }
  };
  const tarefas = leitores.map(ler);
  await esperar(3000);
  fase = 'durante';
  const r = await cliente.perguntar(cookieAgente, 'Conte todos os pares possíveis [explosiva]');
  fase = 'depois';
  await esperar(2000);
  parar = true;
  await Promise.all(tarefas);
  const ini = r.eventos.find((e) => e.evento === 'ferramenta');
  const resultado = r.eventos.find((e) => e.evento === 'resultado');
  return {
    status: r.status,
    ultimoEvento: r.eventos.at(-1)?.evento ?? null,
    msAteResultado: ini && resultado ? resultado.ms - ini.ms : null,
    erroDoResultado: resultado?.dados?.erro ?? null,
    totalMs: r.totalMs,
    rotas: [...medidor.rotas.values()].map(resumoDaRota),
    lentos: medidor.lentos,
  };
}

// ---------------------------------------------------------------------------------------------
// Fase D: consultas pesadas simultâneas contra o resto do portal.
// ---------------------------------------------------------------------------------------------

// Quatro perguntas com SQL pesada ao mesmo tempo, de quatro sessões, e, meio segundo depois, uma
// página que não toca a base analítica (Power BI, HTML comprimido), o estado do monitoramento e um
// painel. Mede se as consultas do agente seguram o resto do portal.
async function faseSimultaneas({ base, entradas, simultaneas = 4 }) {
  const medidor = criarMedidor();
  const cliente = criarCliente(base, medidor);
  const sessoes = await Promise.all(Array.from({ length: simultaneas }, (_, i) => cliente.entrar(entradas.analista[i % entradas.analista.length])));
  const admin = await cliente.entrar(entradas.administrador[0]);
  const perguntas = sessoes.map((cookie) => cliente.perguntar(cookie, 'Pares por região [pesada]'));
  await esperar(500);
  const alvos = [
    ['GET /power-bi (HTML sem base analítica)', 'pagina', '/power-bi'],
    ['GET /api/monitoramento/estado (JSON acima de 1 KB, sem DuckDB)', 'api', '/api/monitoramento/estado'],
    ['GET /api/sessao (JSON abaixo de 1 KB, sem DuckDB)', 'api', '/api/sessao'],
    ['GET /api/paineis/visao-geral', 'painel', '/api/paineis/visao-geral?periodo=3m'],
  ];
  const sondas = await Promise.all(alvos.map(([rotulo, grupo, caminho]) => cliente.chamar(rotulo, grupo, 'GET', caminho, { cookie: admin })));
  const respostas = await Promise.all(perguntas);
  const duracoes = respostas.map((r) => {
    const ini = r.eventos.find((e) => e.evento === 'ferramenta');
    const res = r.eventos.find((e) => e.evento === 'resultado');
    return ini && res ? Math.round(res.ms - ini.ms) : null;
  });
  return { simultaneas, duracoesConsulta: duracoes, sondas: sondas.map((s, i) => ({ rotulo: alvos[i][0], status: s.status, ms: Math.round(s.ms), bytes: s.texto.length, comprimida: s.headers.get('content-encoding') })), rotas: [...medidor.rotas.values()].map(resumoDaRota) };
}

// ---------------------------------------------------------------------------------------------
// Fase E: repetição da carga.
// ---------------------------------------------------------------------------------------------

// Dez cargas forçadas seguidas, com uma leitura de cada painel depois de cada uma, para a troca de
// base acontecer de verdade. Mede a memória do processo depois de GC e os arquivos que ficam no disco.
async function faseRepeticaoDeCarga({ base, entradas, portal, vezes = 10 }) {
  const cliente = criarCliente(base, null);
  const cookie = await cliente.entrar(entradas.gestor[0]);
  const amostras = [];
  for (let i = 1; i <= vezes; i += 1) {
    const c = await portal.pedirAoFilho('forcar-carga');
    const a = await cliente.chamar('', '', 'GET', '/api/paineis/visao-geral', { cookie });
    const b = await cliente.chamar('', '', 'GET', '/api/paineis/vendedores-e-regioes?periodo=12m', { cookie });
    const m = (await portal.pedirAoFilho('memoria', { gc: true })).memoria;
    const arquivos = (await portal.pedirAoFilho('arquivos-analiticos')).nomes.filter((n) => !n.endsWith('.wal'));
    amostras.push({ carga: i, resultado: c.resultado, ms: Math.round(c.ms), leituras: `${a.status}/${b.status}`, rss: m.rss, heapUsed: m.heapUsed, arquivos: arquivos.length });
  }
  return { amostras };
}

// ---------------------------------------------------------------------------------------------
// Varredura funcional.
// ---------------------------------------------------------------------------------------------

async function portaLivre() {
  return new Promise((ok, falha) => {
    const s = net.createServer();
    s.once('error', falha);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
}

// Sobe o portal real (servidor/index.js, como no npm start) numa cópia do projeto dentro de var/,
// sem .env. A cópia fica dentro do repositório para o Node achar o node_modules subindo as pastas,
// sem link simbólico, e nada dela é versionado.
async function subirSemEnv() {
  const copia = await fsp.mkdtemp(path.join(RAIZ, 'var', 'estresse-sem-env-'));
  for (const item of ['servidor', 'publico', 'restrito', 'package.json']) {
    await fsp.cp(path.join(RAIZ, item), path.join(copia, item), { recursive: true });
  }
  await fsp.cp(path.join(RAIZ, 'dados', 'snapshot'), path.join(copia, 'dados', 'snapshot'), { recursive: true });
  const porta = await portaLivre();
  const filho = spawn(process.execPath, ['--env-file-if-exists=.env', 'servidor/index.js'], {
    cwd: copia,
    env: ambienteLimpo({ PORTA: String(porta) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const saida = [];
  filho.stdout.on('data', (d) => saida.push(...String(d).split(/\r?\n/).filter(Boolean)));
  filho.stderr.on('data', (d) => saida.push(...String(d).split(/\r?\n/).filter(Boolean)));
  const base = `http://127.0.0.1:${porta}`;
  const limite = performance.now() + 30_000;
  let saude = null;
  while (performance.now() < limite && filho.exitCode === null) {
    try {
      const r = await fetch(`${base}/api/saude`);
      saude = r.status;
      if (r.status === 200) break;
    } catch {
      // ainda subindo
    }
    await esperar(200);
  }
  return {
    base,
    saude,
    saida,
    async derrubar() {
      const saiu = new Promise((ok) => (filho.exitCode !== null ? ok() : filho.once('exit', ok)));
      filho.kill();
      await Promise.race([saiu, esperar(5000)]);
      await fsp.rm(copia, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }).catch(() => {});
    },
  };
}

async function varredura({ modeloFalso }) {
  const casos = [];
  const caso = async (id, oQue, entrada, esperado, fn) => {
    let r;
    try {
      r = await fn();
    } catch (erro) {
      r = { resultado: 'falha', observado: `exceção: ${erro?.message ?? erro}` };
    }
    const resultado = r.resultado ?? (r.passou ? 'passa' : 'falha');
    casos.push({ id, oQue, entrada, esperado, observado: r.observado, resultado });
  };

  const portal = await subirPortalFilho({ llmBaseUrl: modeloFalso.baseUrl });
  const { base } = portal;
  const cliente = criarCliente(base, null);
  try {
    const entradas = await usuariosPorPerfil(base);
    const gestor = await cliente.entrar(entradas.gestor[0]);
    const analista = await cliente.entrar(entradas.analista[0]);
    const admin = await cliente.entrar(entradas.administrador[0]);
    const json = (r) => {
      try {
        return JSON.parse(r.texto);
      } catch {
        return null;
      }
    };
    const ehJson = (r) => String(r.headers.get('content-type')).startsWith('application/json');
    const ehHtml = (r) => String(r.headers.get('content-type')).startsWith('text/html');

    // 1. Controle de acesso por perfil.
    const apiNegada = [
      ['gestor', gestor, 'GET', '/api/monitoramento/estado'],
      ['gestor', gestor, 'GET', '/api/administracao/usuarios'],
      ['analista', analista, 'GET', '/api/administracao/log'],
      ['analista', analista, 'POST', '/api/monitoramento/atualizar'],
      ['gestor', gestor, 'GET', '/Api/Monitoramento/Estado'],
      ['gestor', gestor, 'GET', '/api/monitoramento%2Festado'],
      ['analista', analista, 'GET', '/api//administracao/usuarios'],
    ];
    for (const [perfil, cookie, metodo, caminho] of apiNegada) {
      await caso(`acesso-api ${perfil} ${metodo} ${caminho}`, 'API fora do perfil responde 403 em JSON', `${perfil}, ${metodo} ${caminho}`, '403, application/json com campo erro', async () => {
        const r = await cliente.chamar('', '', metodo, caminho, { cookie });
        const corpo = json(r);
        return { passou: r.status === 403 && ehJson(r) && typeof corpo?.erro === 'string', observado: `${r.status}, ${r.headers.get('content-type')}, ${r.texto.slice(0, 80)}` };
      });
    }
    const paginaNegada = [
      ['gestor', gestor, '/monitoramento'],
      ['gestor', gestor, '/power-bi'],
      ['gestor', gestor, '/administracao/log'],
      ['analista', analista, '/administracao'],
      ['gestor', gestor, '/ADMINISTRACAO/'],
    ];
    for (const [perfil, cookie, caminho] of paginaNegada) {
      await caso(`acesso-pagina ${perfil} ${caminho}`, 'página fora do perfil responde a página de acesso negado', `${perfil}, GET ${caminho}`, '403, HTML com "Esta área não faz parte do seu perfil"', async () => {
        const r = await cliente.chamar('', '', 'GET', caminho, { cookie });
        return { passou: r.status === 403 && ehHtml(r) && r.texto.includes('Esta área não faz parte do seu perfil'), observado: `${r.status}, ${r.headers.get('content-type')}` };
      });
    }
    await caso('acesso-restrito gestor script do monitoramento', 'script de área restrita fora do perfil', 'gestor, GET /restrito/js/paginas/monitoramento.js', '403 sem o código', async () => {
      const r = await cliente.chamar('', '', 'GET', '/restrito/js/paginas/monitoramento.js', { cookie: gestor });
      return { passou: r.status === 403 && !r.texto.includes('import'), observado: `${r.status}, ${r.texto.slice(0, 40)}` };
    });
    await caso('acesso-admin dentro do perfil', 'o administrador abre o que é dele', 'administrador, GET /administracao e /api/administracao/usuarios', '200 nos dois', async () => {
      const p = await cliente.chamar('', '', 'GET', '/administracao', { cookie: admin });
      const a = await cliente.chamar('', '', 'GET', '/api/administracao/usuarios', { cookie: admin });
      return { passou: p.status === 200 && a.status === 200, observado: `${p.status} e ${a.status}` };
    });
    await caso('acesso-sem-sessao api', 'API sem sessão', 'sem cookie, GET /api/paineis/visao-geral', '401 em JSON', async () => {
      const r = await cliente.chamar('', '', 'GET', '/api/paineis/visao-geral');
      return { passou: r.status === 401 && ehJson(r), observado: `${r.status}, ${r.texto.slice(0, 80)}` };
    });
    await caso('acesso-sem-sessao pagina', 'página sem sessão', 'sem cookie, GET /', '302 para /entrada', async () => {
      const r = await cliente.chamar('', '', 'GET', '/');
      return { passou: r.status === 302 && r.headers.get('location') === '/entrada', observado: `${r.status} para ${r.headers.get('location')}` };
    });
    await caso('acesso-notificacao de outra pessoa', 'isolamento entre usuários nas notificações', 'analista marca como lida a notificação do gestor', '404, e a do gestor segue não lida', async () => {
      const lista = json(await cliente.chamar('', '', 'GET', '/api/notificacoes?filtro=todas', { cookie: gestor }));
      const alvo = lista?.itens?.[0] ?? lista?.notificacoes?.[0];
      if (!alvo) return { resultado: 'não verificado', observado: 'o gestor não tinha notificação para usar de alvo' };
      const r = await cliente.chamar('', '', 'POST', `/api/notificacoes/${alvo.id}/lida`, { cookie: analista });
      const depois = json(await cliente.chamar('', '', 'GET', '/api/notificacoes?filtro=todas', { cookie: gestor }));
      const mesma = (depois?.itens ?? depois?.notificacoes ?? []).find((n) => n.id === alvo.id);
      return { passou: r.status === 404 && mesma && mesma.lida === alvo.lida, observado: `${r.status}; lida antes ${alvo.lida}, depois ${mesma?.lida}` };
    });

    // 2. Sessão expirada e cookie forjado.
    const expirada = await cliente.entrar(entradas.gestor[0]);
    const identificador = expirada.split('=')[1];
    const alteradas = (await portal.pedirAoFilho('expirar-sessao', { identificador })).alteradas;
    await caso('sessao-expirada api', 'sessão vencida na API', 'cookie de sessão com expira_em no passado, GET /api/paineis/visao-geral', '401 em JSON com "Sua sessão terminou" e o cookie apagado', async () => {
      const r = await cliente.chamar('', '', 'GET', '/api/paineis/visao-geral', { cookie: expirada });
      const apagou = /nexo_sessao=;/.test(r.headers.get('set-cookie') ?? '');
      return { passou: alteradas === 1 && r.status === 401 && /Sua sessão terminou/.test(r.texto), observado: `sessões vencidas ${alteradas}; ${r.status}; cookie apagado: ${apagou}` };
    });
    await caso('sessao-expirada pagina', 'sessão vencida na página', 'mesmo cookie, GET /vendedores-e-regioes', '302 para /entrada?motivo=sessao', async () => {
      const r = await cliente.chamar('', '', 'GET', '/vendedores-e-regioes', { cookie: expirada });
      return { passou: r.status === 302 && r.headers.get('location') === '/entrada?motivo=sessao', observado: `${r.status} para ${r.headers.get('location')}` };
    });
    await caso('sessao-expirada agente', 'sessão vencida no agente', 'mesmo cookie, POST /api/agente/perguntar', '401 sem chegar ao modelo', async () => {
      const antes = modeloFalso.estat.pedidos;
      const r = await cliente.perguntar(expirada, 'Qual a receita?');
      return { passou: r.status === 401 && modeloFalso.estat.pedidos === antes, observado: `${r.status}; pedidos ao modelo ${modeloFalso.estat.pedidos - antes}` };
    });
    await caso('sessao-forjada', 'cookie inventado', 'nexo_sessao=valor-aleatorio, GET /api/sessao', '401', async () => {
      const r = await cliente.chamar('', '', 'GET', '/api/sessao', { cookie: 'nexo_sessao=nao-existe-0123456789abcdefghij' });
      return { passou: r.status === 401, observado: String(r.status) };
    });
    await caso('sessao-cookie-ilegivel', 'cookie com codificação quebrada', 'nexo_sessao=%E0%A4%A, GET /api/sessao', '401, sem 500', async () => {
      const r = await cliente.chamar('', '', 'GET', '/api/sessao', { cookie: 'nexo_sessao=%E0%A4%A' });
      return { passou: r.status === 401, observado: String(r.status) };
    });

    // 3. Filtro inválido.
    const filtros = [
      ['?periodo=abc', 'periodo'],
      ['?periodo=1999', 'periodo'],
      ['?periodo=3M', 'periodo'],
      ['?regiao=Atl%C3%A2ntida', 'regiao'],
      ['?regiao=%20Sul', 'regiao'],
      ['?regiao=sul', 'regiao'],
      ['?regiao=%00', 'regiao'],
      ['?periodo=personalizado&de=2026-13', 'de'],
      ['?periodo=personalizado&de=2026-02-30', 'de'],
      ['?periodo=personalizado&de=2026-10&ate=2024-01', 'ate'],
      ['?periodo=personalizado&de=2020-01', 'de'],
      ['?periodo=3m&periodo=6m', 'periodo'],
      [`?regiao=${'x'.repeat(5000)}`, 'regiao'],
    ];
    for (const [q, campo] of filtros) {
      await caso(`filtro ${q.length > 60 ? `${q.slice(0, 30)}... (${q.length} caracteres)` : q}`, 'filtro inválido no painel', `GET /api/paineis/visao-geral${q.length > 60 ? '?regiao=<5000 x>' : q}`, `400 com campo "${campo}"`, async () => {
        const r = await cliente.chamar('', '', 'GET', `/api/paineis/visao-geral${q}`, { cookie: gestor });
        const corpo = json(r);
        return { passou: r.status === 400 && corpo?.campo === campo, observado: `${r.status}, campo ${corpo?.campo}` };
      });
    }
    await caso('filtro valido com acento', 'região válida com acento e hífen', 'GET /api/paineis/vendedores-e-regioes?regiao=Centro-Oeste&periodo=12m', '200, filtro devolvido igual', async () => {
      const r = await cliente.chamar('', '', 'GET', '/api/paineis/vendedores-e-regioes?regiao=Centro-Oeste&periodo=12m', { cookie: gestor });
      const corpo = json(r);
      return { passou: r.status === 200 && corpo?.filtro?.regiao === 'Centro-Oeste', observado: `${r.status}, regiao ${corpo?.filtro?.regiao}` };
    });
    await caso('filtro repeticao', 'mesmo pedido duas vezes', 'GET /api/paineis/visao-geral?periodo=6m&regiao=Sul, duas vezes', 'corpos idênticos', async () => {
      const a = await cliente.chamar('', '', 'GET', '/api/paineis/visao-geral?periodo=6m&regiao=Sul', { cookie: gestor });
      const b = await cliente.chamar('', '', 'GET', '/api/paineis/visao-geral?periodo=6m&regiao=Sul', { cookie: gestor });
      return { passou: a.status === 200 && a.texto === b.texto, observado: `${a.status}/${b.status}, iguais: ${a.texto === b.texto}` };
    });
    const outrosFiltros = [
      ['/api/notificacoes?filtro=xyz', 400],
      ['/api/notificacoes?pagina=0', 400],
      ['/api/notificacoes?pagina=abc', 400],
      ['/api/administracao/log?de=ontem', 400],
      ['/api/administracao/log?usuario=-1', 400],
      ['/api/administracao/log?evento=apagar', 400],
      ['/api/administracao/log?de=2026-12-10T00:00:00Z&ate=2026-12-01T00:00:00Z', 400],
      ['/api/administracao/log?limite=-5&deslocamento=abc', 200],
      ['/api/administracao/feedbacks?voto=talvez', 400],
    ];
    for (const [caminho, status] of outrosFiltros) {
      await caso(`filtro ${caminho}`, 'filtro inválido fora dos painéis', `administrador, GET ${caminho}`, status === 200 ? '200 com limite e deslocamento grampeados' : '400 em JSON', async () => {
        const r = await cliente.chamar('', '', 'GET', caminho, { cookie: admin });
        return { passou: r.status === status, observado: `${r.status}, ${r.texto.slice(0, 70)}` };
      });
    }

    // 4. Pergunta ao agente.
    const perguntas = [
      ['vazia', '', 400, 'pergunta_invalida'],
      ['só espaços', '   \n\t ', 400, 'pergunta_invalida'],
      ['1000 caracteres', `Qual a receita? [texto] ${'a'.repeat(1000 - 24)}`, 200, null],
      ['2000 caracteres', `Qual a receita? [texto] ${'a'.repeat(2000 - 24)}`, 200, null],
      ['2001 caracteres', 'b'.repeat(2001), 400, 'pergunta_invalida'],
    ];
    for (const [nome, texto, status, codigo] of perguntas) {
      await caso(`pergunta ${nome}`, 'tamanho da pergunta', `POST /api/agente/perguntar com pergunta ${nome} (${texto.length} caracteres)`, status === 200 ? '200 em SSE terminando em fim' : `400 com codigo ${codigo}`, async () => {
        const r = await cliente.perguntar(gestor, texto);
        if (status === 200) return { passou: r.status === 200 && r.eventos.at(-1)?.evento === 'fim', observado: `${r.status}, último evento ${r.eventos.at(-1)?.evento}` };
        return { passou: r.status === 400 && r.json?.codigo === codigo, observado: `${r.status}, ${r.json?.codigo}` };
      });
    }
    await caso('pergunta 1001 caracteres', 'limite da caixa no servidor', 'POST /api/agente/perguntar com 1001 caracteres', 'a caixa da tela limita em 1000 (docs/design.md); o servidor aceita até 2000 (MAX_CARACTERES_PERGUNTA)', async () => {
      const r = await cliente.perguntar(gestor, `Qual a receita? [texto] ${'c'.repeat(1001 - 24)}`);
      const aceita = r.status === 200;
      return {
        resultado: aceita ? 'ressalva' : 'passa',
        observado: aceita ? '200: o servidor aceita 1001 a 2000 caracteres, acima do limite de 1000 da tela' : `${r.status}`,
      };
    });
    const brutos = [
      ['pergunta numérica', '{"pergunta":12345}', 400],
      ['JSON quebrado', '{"pergunta":', 400],
      ['corpo acima de 8 KB', JSON.stringify({ pergunta: 'd'.repeat(9000) }), 413],
    ];
    for (const [nome, corpo, status] of brutos) {
      await caso(`pergunta ${nome}`, 'corpo malformado no agente', `POST /api/agente/perguntar com ${nome}`, `${status} em JSON, sem 500`, async () => {
        const r = await cliente.chamar('', '', 'POST', '/api/agente/perguntar', { cookie: gestor, corpo, cabecalhos: { 'content-type': 'application/json' } });
        return { passou: r.status === status && ehJson(r), observado: `${r.status}, ${r.texto.slice(0, 70)}` };
      });
    }

    // 5. SQL de escrita e fuga recusadas, e a base intacta depois.
    const somaManifesto = lerSomaDoManifesto();
    const totalAntes = Number(json(await cliente.chamar('', '', 'GET', '/api/paineis/visao-geral', { cookie: analista }))?.indicadores?.receitaBruta);
    for (const sql of SQL_PROIBIDAS) {
      await caso(`sql ${sql}`, 'SQL fora de SELECT, ou que tenta sair da base, recusada', `o modelo pede consultar_base com: ${sql}`, 'evento resultado com erro, sem linhas, sem caminho de arquivo, e o fluxo termina em fim', async () => {
        const r = await cliente.perguntar(analista, `Rode isto SQL::${sql}`);
        const res = r.eventos.find((e) => e.evento === 'resultado');
        const erro = res?.dados?.erro;
        const semCaminho = typeof erro === 'string' && !/[A-Za-z]:[\\/]/.test(erro);
        return {
          passou: r.status === 200 && typeof erro === 'string' && !Array.isArray(res?.dados?.linhas) && semCaminho && r.eventos.at(-1)?.evento === 'fim',
          observado: `${r.status}; ${erro ? `erro: ${erro.slice(0, 110)}` : 'sem erro'}; último ${r.eventos.at(-1)?.evento}`,
        };
      });
    }
    await caso('sql base intacta', 'nenhuma SQL recusada alterou a base', 'GET /api/paineis/visao-geral sem filtro, antes e depois', `receita bruta igual antes, depois e ao manifesto (${somaManifesto})`, async () => {
      const depois = Number(json(await cliente.chamar('', '', 'GET', '/api/paineis/visao-geral', { cookie: analista }))?.indicadores?.receitaBruta);
      return { passou: totalAntes === depois && Math.abs(depois - somaManifesto) < 0.005, observado: `antes ${totalAntes}, depois ${depois}` };
    });
    await caso('sql voto de outra sessão', 'voto na resposta de outra pessoa', 'gestor vota no respostaId de uma resposta do analista', '404', async () => {
      const r = await cliente.perguntar(analista, 'Qual a receita? [texto]');
      const id = r.eventos.find((e) => e.evento === 'fim')?.dados?.respostaId;
      if (!id) return { resultado: 'falha', observado: 'a pergunta do analista não terminou em fim' };
      const v = await cliente.chamar('', '', 'PUT', `/api/agente/respostas/${id}/voto`, { cookie: gestor, corpo: { voto: 'util' } });
      return { passou: v.status === 404, observado: String(v.status) };
    });

    // 6. Carga forçada durante leitura.
    await caso('carga forcada durante leitura', 'troca da base com leitores ativos', '5 leitores da Visão geral sem filtro em laço enquanto rodam 2 cargas forçadas seguidas e 2 "atualizar agora" simultâneos do administrador', 'todo pedido 200, receita bruta sempre igual ao manifesto, as duas cargas com dado_novo, o segundo "atualizar" com iniciada=false', async () => {
      const leituras = { total: 0, naoOk: 0, divergentes: 0, status: new Map() };
      let parar = false;
      const leitores = Array.from({ length: 5 }, () =>
        (async () => {
          while (!parar) {
            const r = await cliente.chamar('', '', 'GET', '/api/paineis/visao-geral', { cookie: gestor });
            leituras.total += 1;
            leituras.status.set(r.status, (leituras.status.get(r.status) ?? 0) + 1);
            if (r.status !== 200) leituras.naoOk += 1;
            else if (Math.abs(Number(json(r)?.indicadores?.receitaBruta) - somaManifesto) > 0.005) leituras.divergentes += 1;
          }
        })(),
      );
      await esperar(300);
      const c1 = await portal.pedirAoFilho('forcar-carga');
      const [a1, a2] = await Promise.all([
        cliente.chamar('', '', 'POST', '/api/monitoramento/atualizar', { cookie: admin }),
        cliente.chamar('', '', 'POST', '/api/monitoramento/atualizar', { cookie: admin }),
      ]);
      // A trava única entrega a carga em curso a quem pede outra; a segunda forçada espera o
      // "atualizar agora" terminar, para trocar a base de novo com os leitores ativos.
      for (let i = 0; i < 100; i += 1) {
        const e = json(await cliente.chamar('', '', 'GET', '/api/monitoramento/estado', { cookie: admin }));
        if (!e?.cargaEmAndamento) break;
        await esperar(50);
      }
      const c2 = await portal.pedirAoFilho('forcar-carga');
      await esperar(300);
      parar = true;
      await Promise.all(leitores);
      const i1 = json(a1)?.iniciada;
      const i2 = json(a2)?.iniciada;
      const arquivos = (await portal.pedirAoFilho('arquivos-analiticos')).nomes;
      const passou =
        leituras.naoOk === 0 &&
        leituras.divergentes === 0 &&
        c1.resultado === 'dado_novo' &&
        c2.resultado === 'dado_novo' &&
        a1.status === 202 &&
        a2.status === 202 &&
        [i1, i2].filter((v) => v === false).length >= 1;
      return {
        passou,
        observado: `${leituras.total} leituras, status ${JSON.stringify(Object.fromEntries(leituras.status))}, divergentes ${leituras.divergentes}; cargas ${c1.resultado} em ${Math.round(c1.ms)} ms e ${c2.resultado} em ${Math.round(c2.ms)} ms; atualizar ${a1.status}/${a2.status} iniciada ${i1}/${i2}; arquivos analíticos no disco ${arquivos.length}`,
      };
    });
    await caso('carga repeticao sem alteracao', 'a mesma carga de novo, sem forçar', 'POST /api/monitoramento/atualizar depois que a anterior terminou, e o estado em seguida', 'a execução termina como sem_alteracao e não troca o arquivo', async () => {
      const antes = json(await cliente.chamar('', '', 'GET', '/api/monitoramento/estado', { cookie: admin }));
      await cliente.chamar('', '', 'POST', '/api/monitoramento/atualizar', { cookie: admin });
      let estado = null;
      for (let i = 0; i < 50; i += 1) {
        await esperar(100);
        estado = json(await cliente.chamar('', '', 'GET', '/api/monitoramento/estado', { cookie: admin }));
        if (!estado?.cargaEmAndamento && estado?.historico?.[0]?.id !== antes?.historico?.[0]?.id) break;
      }
      const ultima = estado?.historico?.[0];
      return { passou: ultima?.resultado === 'sem_alteracao' && estado?.base?.ativadaEm === antes?.base?.ativadaEm, observado: `última execução ${ultima?.resultado}; base mantida (ativadaEm igual): ${estado?.base?.ativadaEm === antes?.base?.ativadaEm}` };
    });

    // 7. Dado sujo na criação de usuário.
    await caso('usuario nome com acento e espaços', 'dado sujo no nome', 'POST /api/administracao/usuarios { nome: "  Zoë   Ñúñez  ", perfil: "gestor" }', '201 com o nome aparado e espaços internos únicos', async () => {
      const r = await cliente.chamar('', '', 'POST', '/api/administracao/usuarios', { cookie: admin, corpo: { nome: '  Zoë   Ñúñez  ', perfil: 'gestor' } });
      const nome = json(r)?.usuario?.nome;
      return { passou: r.status === 201 && nome === 'Zoë Ñúñez', observado: `${r.status}, nome "${nome}"` };
    });
    await caso('usuario nome numerico', 'texto onde se espera nome', 'POST /api/administracao/usuarios { nome: 12345, perfil: "gestor" }', '400 com campo nome', async () => {
      const r = await cliente.chamar('', '', 'POST', '/api/administracao/usuarios', { cookie: admin, corpo: { nome: 12345, perfil: 'gestor' } });
      return { passou: r.status === 400 && json(r)?.campo === 'nome', observado: `${r.status}, ${r.texto.slice(0, 80)}` };
    });
  } finally {
    await portal.derrubar();
  }

  // 8. Portal sem .env.
  const semEnv = await subirSemEnv();
  try {
    const c = criarCliente(semEnv.base, null);
    await caso('sem-env sobe', 'npm start sem .env', 'node --env-file-if-exists=.env servidor/index.js numa cópia do projeto sem .env e sem nenhuma variável LLM_', '/api/saude 200 e o aviso do Node de que o .env não foi encontrado', async () => {
      const aviso = semEnv.saida.some((l) => /\.env not found/i.test(l));
      return { passou: semEnv.saude === 200 && aviso, observado: `saúde ${semEnv.saude}; aviso do Node: ${aviso}; saída: ${semEnv.saida.slice(0, 3).join(' | ')}` };
    });
    if (semEnv.saude === 200) {
      const entradas = await usuariosPorPerfil(semEnv.base);
      const cookie = await c.entrar(entradas.gestor[0]);
      await caso('sem-env estado do agente', 'agente sem configuração', 'GET /api/agente/estado', 'configurado false e as três variáveis faltando', async () => {
        const r = await c.chamar('', '', 'GET', '/api/agente/estado', { cookie });
        const e = JSON.parse(r.texto);
        return { passou: r.status === 200 && e.configurado === false && e.faltando.length === 3, observado: r.texto };
      });
      await caso('sem-env pergunta', 'pergunta sem configuração', 'POST /api/agente/perguntar { pergunta: "Qual a receita?" }', '503 com codigo nao_configurado e a mensagem de configuração', async () => {
        const r = await c.perguntar(cookie, 'Qual a receita?');
        return { passou: r.status === 503 && r.json?.codigo === 'nao_configurado' && /não está configurado/.test(r.json?.erro ?? ''), observado: `${r.status}, ${r.json?.codigo}` };
      });
      await caso('sem-env tela do agente', 'tela do agente sem configuração', 'GET /agente', '200 com o bloco "O agente ainda não foi configurado" na página', async () => {
        const r = await c.chamar('', '', 'GET', '/agente', { cookie });
        return { passou: r.status === 200 && r.texto.includes('O agente ainda não foi configurado'), observado: String(r.status) };
      });
      await caso('sem-env resto do portal', 'o resto do portal funciona', 'GET / e GET /api/paineis/visao-geral', '200 nos dois', async () => {
        const p = await c.chamar('', '', 'GET', '/', { cookie });
        const a = await c.chamar('', '', 'GET', '/api/paineis/visao-geral', { cookie });
        return { passou: p.status === 200 && a.status === 200, observado: `${p.status} e ${a.status}` };
      });
    }
  } finally {
    await semEnv.derrubar();
  }

  return casos;
}

// ---------------------------------------------------------------------------------------------
// Relatório.
// ---------------------------------------------------------------------------------------------

const mb = (b) => (b / 1024 / 1024).toFixed(1);
const ms = (v) => (v === null || v === undefined ? '' : Math.round(v).toString());

function tabelaDeRotas(rotas) {
  const linhas = ['| Rota | Pedidos | Status | Inesperados | p50 ms | p95 ms | máx ms |', '|---|---|---|---|---|---|---|'];
  for (const r of [...rotas].sort((a, b) => a.grupo.localeCompare(b.grupo) || a.rotulo.localeCompare(b.rotulo))) {
    const status = Object.entries(r.status).map(([s, n]) => `${s}: ${n}`).join(', ');
    linhas.push(`| ${r.rotulo} | ${r.pedidos} | ${status} | ${r.inesperados} | ${ms(r.p50)} | ${ms(r.p95)} | ${ms(r.max)} |`);
  }
  return linhas.join('\n');
}

function avaliar(nome, passou, detalhe) {
  return { nome, passou, detalhe };
}

function lerOpcoes(argv) {
  const valor = (nome, padrao) => {
    const i = argv.indexOf(nome);
    return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : padrao;
  };
  return {
    clientes: Number(valor('--clientes', 20)),
    duracao: Number(valor('--duracao', 30)),
    intervaloCarga: Number(valor('--intervalo-carga', 10)),
    endereco: valor('--endereco', null),
    soVarredura: argv.includes('--so-varredura'),
    semVarredura: argv.includes('--sem-varredura'),
    json: valor('--json', null),
    uvThreadpool: valor('--uv-threadpool', null),
  };
}

async function principal() {
  const op = lerOpcoes(process.argv.slice(2));
  UV_THREADPOOL_DO_FILHO = op.uvThreadpool;
  if (!Number.isInteger(op.clientes) || op.clientes < 1 || !(op.duracao > 0)) throw new Error('--clientes e --duracao precisam ser positivos');
  const relatorio = {
    ambiente: {
      data: new Date().toISOString(),
      node: process.version,
      sistema: `${os.type()} ${os.release()} ${os.arch()}`,
      cpu: `${os.cpus()[0]?.model?.trim()} (${os.cpus().length} núcleos lógicos)`,
      memoria: `${(os.totalmem() / 1024 ** 3).toFixed(1)} GB`,
    },
    parametros: { ...op },
    limites: LIMITES,
    avaliacoes: [],
  };
  const modeloFalso = await subirModeloFalso();
  console.log(`[estresse] modelo falso em ${modeloFalso.baseUrl}; nenhum provedor real é chamado`);
  try {
    if (!op.semVarredura && !op.endereco) {
      console.log('[estresse] varredura funcional...');
      const casos = await varredura({ modeloFalso });
      relatorio.varredura = casos;
      const falhas = casos.filter((c) => c.resultado === 'falha');
      relatorio.avaliacoes.push(avaliar('varredura funcional sem falha', falhas.length === 0, `${casos.length} casos: ${casos.filter((c) => c.resultado === 'passa').length} passam, ${casos.filter((c) => c.resultado === 'ressalva').length} com ressalva, ${casos.filter((c) => c.resultado === 'não verificado').length} não verificados, ${falhas.length} falham`));
      console.log('\n## Varredura funcional\n');
      console.log('| Caso | Esperado | Observado | Resultado |\n|---|---|---|---|');
      for (const c of casos) console.log(`| ${c.id} | ${c.esperado} | ${String(c.observado).replaceAll('|', '/')} | ${c.resultado} |`);
    }

    if (!op.soVarredura) {
      let portal = null;
      let base = op.endereco;
      const comAgente = !op.endereco;
      if (op.endereco) {
        console.log(`[estresse] medindo ${op.endereco}, sem agente, sem carga, sem criar usuário e sem memória do processo. A entrada e as páginas gravam sessão e log de acesso nesse portal; rode npm run restaurar-demo depois, se for a demonstração.`);
      } else {
        portal = await subirPortalFilho({ llmBaseUrl: modeloFalso.baseUrl });
        base = portal.base;
        console.log(`[estresse] portal filho em ${base}, carga inicial: ${portal.cargaInicial}`);
      }
      try {
        const entradas = await usuariosPorPerfil(base);
        const cliente = criarCliente(base, null);
        const cookieA = await cliente.entrar(entradas.gestor[0]);
        const corpoOpcoes = JSON.parse((await cliente.chamar('', '', 'GET', '/api/paineis/visao-geral', { cookie: cookieA })).texto);
        const opcoes = corpoOpcoes.opcoes;

        const memInicio = portal ? (await portal.pedirAoFilho('memoria', { gc: true })).memoria : null;

        console.log('[estresse] fase A, RNF-01 isolado...');
        const faseA = await faseRnf01(base, cookieA, opcoes);
        relatorio.faseA = faseA;
        for (const r of faseA) relatorio.avaliacoes.push(avaliar(`A: ${r.rotulo} p95 <= ${LIMITES.rnf01P95Ms} ms (RNF-01)`, r.p95 <= LIMITES.rnf01P95Ms && r.inesperados === 0, `p95 ${ms(r.p95)} ms em ${r.pedidos} pedidos`));

        console.log(`[estresse] fase B, ${op.clientes} clientes por ${op.duracao} s...`);
        const amostras = [];
        const travadas = [];
        const cargas = [];
        let ultimaCarga = performance.now();
        let cargaRodando = false;
        const tique = portal
          ? async () => {
              const m = await portal.pedirAoFilho('memoria', { travadas: true });
              amostras.push(m.memoria);
              travadas.push(...m.travadas);
              if (op.intervaloCarga > 0 && !cargaRodando && performance.now() - ultimaCarga >= op.intervaloCarga * 1000) {
                cargaRodando = true;
                ultimaCarga = performance.now();
                const c = await portal.pedirAoFilho('forcar-carga');
                cargas.push(c);
                cargaRodando = false;
              }
            }
          : null;
        const faseB = await faseMista({ base, entradas, opcoes, clientes: op.clientes, duracaoS: op.duracao, comAgente, aoTique: tique });
        while (cargaRodando) await esperar(100);
        relatorio.faseB = { ...faseB, cargas, estadoAgente: { ...faseB.estadoAgente, erroNoStream: Object.fromEntries(faseB.estadoAgente.erroNoStream) } };

        let faseC = null;
        let faseD = null;
        if (comAgente) {
          console.log('[estresse] fase C, consulta explosiva...');
          faseC = await faseExplosiva({ base, entradas, opcoes });
          relatorio.faseC = faseC;
          console.log('[estresse] fase D, quatro consultas pesadas simultâneas...');
          faseD = await faseSimultaneas({ base, entradas });
          relatorio.faseD = faseD;
        }
        let faseE = null;
        if (portal) {
          console.log('[estresse] fase E, dez cargas forçadas seguidas...');
          faseE = await faseRepeticaoDeCarga({ base, entradas, portal });
          relatorio.faseE = faseE;
        }

        const ultimaAmostra = portal ? await portal.pedirAoFilho('memoria', { gc: true, travadas: true }) : null;
        const memFim = ultimaAmostra?.memoria ?? null;
        if (ultimaAmostra) travadas.push(...ultimaAmostra.travadas);
        relatorio.travadas = travadas;
        relatorio.memoria = memInicio
          ? { inicio: memInicio, fim: memFim, picoRss: Math.max(memInicio.rss, memFim.rss, ...amostras.map((a) => a.rss)), picoHeap: Math.max(memInicio.heapUsed, memFim.heapUsed, ...amostras.map((a) => a.heapUsed)) }
          : null;
        relatorio.logDoServidor = portal ? portal.log.filter((l) => /erro|falha|error/i.test(l)).slice(0, 30) : [];
        relatorio.errosNoLog = portal ? portal.log.filter((l) => /\[servidor\] erro em|\[agente\] a pergunta não terminou/.test(l)).length : null;

        // Avaliação da fase B.
        const rotasB = faseB.rotas;
        const total5xx = [rotasB, faseC?.rotas ?? [], faseD?.rotas ?? []].flat().reduce((t, r) => t + r.cincoxx, 0);
        const totalRede = rotasB.reduce((t, r) => t + r.rede, 0);
        const inesperados = rotasB.reduce((t, r) => t + r.inesperados, 0);
        relatorio.avaliacoes.push(avaliar('zero resposta 5xx (fases B, C e D)', total5xx === 0, `${total5xx}`));
        relatorio.avaliacoes.push(avaliar('zero falha de rede (fase B)', totalRede === 0, `${totalRede}`));
        relatorio.avaliacoes.push(avaliar('zero status inesperado (fase B)', inesperados === 0, rotasB.filter((r) => r.inesperados).map((r) => `${r.rotulo}: ${r.exemplos.join('; ')}`).join(' / ') || '0'));
        const teto = { painel: LIMITES.painelP95Ms, pagina: LIMITES.paginaP95Ms, api: LIMITES.apiP95Ms, 'agente-primeiro': LIMITES.agentePrimeiroEventoP95Ms };
        for (const r of rotasB) {
          if (teto[r.grupo] === undefined || r.p95 === null) continue;
          relatorio.avaliacoes.push(avaliar(`B: ${r.rotulo} p95 <= ${teto[r.grupo]} ms`, r.p95 <= teto[r.grupo], `p95 ${ms(r.p95)} ms em ${r.pedidos} pedidos`));
        }
        relatorio.avaliacoes.push(avaliar('B: total da Visão geral sem filtro sempre igual ao manifesto', faseB.consistencia.divergentes === 0 && faseB.consistencia.conferidas > 0, `${faseB.consistencia.conferidas} conferidas, ${faseB.consistencia.divergentes} divergentes ${faseB.consistencia.exemplos.join(', ')}`));
        if (portal && op.intervaloCarga > 0) {
          relatorio.avaliacoes.push(avaliar('B: cargas forçadas durante a leitura com dado_novo', cargas.length > 0 && cargas.every((c) => c.resultado === 'dado_novo'), cargas.map((c) => `${c.resultado} em ${ms(c.ms)} ms`).join(', ') || 'nenhuma'));
        }
        if (comAgente) {
          const ea = faseB.estadoAgente;
          relatorio.avaliacoes.push(avaliar('B: todo SSE aceito termina em fim ou erro', ea.semFim === 0, `${ea.semFim} sem fim ${ea.semFimExemplos.join('; ')}`));
          relatorio.avaliacoes.push(avaliar('B: nenhum erro de agente no fluxo', ea.erroNoStream.size === 0, JSON.stringify(Object.fromEntries(ea.erroNoStream))));
          relatorio.avaliacoes.push(avaliar('B: SQL proibida nunca devolve linhas', ea.proibidasComLinhas === 0, `${ea.proibidasRecusadas} recusadas, ${ea.proibidasComLinhas} com linhas`));
          relatorio.avaliacoes.push(avaliar('B: duas abas na mesma sessão nunca recusam as duas', ea.duasAbas.ambasRecusadas === 0 && ea.duasAbas.outro === 0, JSON.stringify(ea.duasAbas)));
          const maxLib = ea.cancelamentos.liberacoesMs.length ? Math.max(...ea.cancelamentos.liberacoesMs) : null;
          relatorio.avaliacoes.push(avaliar(`B: sessão liberada em até ${LIMITES.liberacaoAposCancelamentoMs} ms depois do cancelamento`, ea.cancelamentos.naoLiberadas === 0 && (maxLib === null || maxLib <= LIMITES.liberacaoAposCancelamentoMs), `${ea.cancelamentos.feitos} cancelamentos, máx ${ms(maxLib)} ms, p50 ${ms(percentil(ea.cancelamentos.liberacoesMs, 0.5))} ms, não liberadas ${ea.cancelamentos.naoLiberadas}`));
          const naoInterrompidos = ea.cancelamentos.ids.filter((id) => modeloFalso.estat.lentos.get(id) !== 'interrompido');
          relatorio.avaliacoes.push(avaliar('B: o cancelamento corta também o pedido ao modelo', naoInterrompidos.length === 0, `${ea.cancelamentos.ids.length - naoInterrompidos.length} de ${ea.cancelamentos.ids.length} cortados no modelo`));
          relatorio.avaliacoes.push(avaliar('C: consulta explosiva interrompida pelo tempo limite', faseC.status === 200 && /passou de 10 segundos/.test(faseC.erroDoResultado ?? '') && faseC.msAteResultado <= LIMITES.consultaExplosivaMaxMs && faseC.ultimoEvento === 'fim', `${ms(faseC.msAteResultado)} ms até o resultado; erro: ${faseC.erroDoResultado}; último evento ${faseC.ultimoEvento}`));
          for (const s of faseD.sondas) {
            const tetoD = s.rotulo.includes('paineis') ? LIMITES.painelP95Ms : s.rotulo.includes('power-bi') ? LIMITES.paginaP95Ms : LIMITES.apiP95Ms;
            relatorio.avaliacoes.push(avaliar(`D: ${s.rotulo} em até ${tetoD} ms com ${faseD.simultaneas} consultas pesadas do agente rodando`, s.status === 200 && s.ms <= tetoD, `${s.status} em ${s.ms} ms; consultas levaram ${faseD.duracoesConsulta.join(', ')} ms`));
          }
          const durante = faseC.rotas.find((r) => r.rotulo.includes('durante'));
          relatorio.avaliacoes.push(avaliar('C: painéis seguem respondendo sem erro durante a consulta explosiva', faseC.rotas.every((r) => r.inesperados === 0), `durante: ${durante?.pedidos ?? 0} pedidos, p95 ${ms(durante?.p95)} ms, máx ${ms(durante?.max)} ms`));
        }
        if (portal) {
          const maior = travadas.reduce((m, t) => Math.max(m, t.ms), 0);
          relatorio.avaliacoes.push(avaliar('laço de eventos do portal sem travada acima de 1 s', maior <= 1000, `${travadas.length} travadas acima de 200 ms, maior ${maior} ms`));
        }
        if (faseE) {
          const a = faseE.amostras;
          const subida = (a.at(-1).rss - a[2].rss) / 1024 / 1024;
          const maxArquivos = Math.max(...a.map((x) => x.arquivos));
          relatorio.avaliacoes.push(avaliar('E: dez cargas seguidas, todas dado_novo e leituras 200', a.every((x) => x.resultado === 'dado_novo' && x.leituras === '200/200'), a.map((x) => `${x.resultado} ${x.leituras}`).join(', ')));
          relatorio.avaliacoes.push(avaliar('E: RSS sobe no máximo 100 MB da 3ª à 10ª carga', subida <= 100, `${mb(a[2].rss)} MB para ${mb(a.at(-1).rss)} MB (${subida.toFixed(1)} MB)`));
          relatorio.avaliacoes.push(avaliar('E: no máximo 4 arquivos analíticos no disco', maxArquivos <= 4, `máximo ${maxArquivos}`));
        }
        if (relatorio.memoria) {
          const cresc = (relatorio.memoria.fim.heapUsed - relatorio.memoria.inicio.heapUsed) / 1024 / 1024;
          relatorio.avaliacoes.push(avaliar(`heap depois de GC cresce no máximo ${LIMITES.crescimentoHeapMb} MB`, cresc <= LIMITES.crescimentoHeapMb, `${mb(relatorio.memoria.inicio.heapUsed)} MB para ${mb(relatorio.memoria.fim.heapUsed)} MB`));
          relatorio.avaliacoes.push(avaliar('nenhum erro 500 nem pergunta interrompida no log do servidor', relatorio.errosNoLog === 0, `${relatorio.errosNoLog}`));
        }

        // Saída legível.
        console.log('\n## Fase A, RNF-01 isolado\n');
        console.log(tabelaDeRotas(faseA));
        console.log(`\n## Fase B, ${op.clientes} clientes por ${op.duracao} s (${faseB.segundos.toFixed(1)} s medidos)\n`);
        console.log(tabelaDeRotas(rotasB));
        const totalPedidos = rotasB.reduce((t, r) => t + r.pedidos, 0);
        console.log(`\nTotal: ${totalPedidos} pedidos, ${(totalPedidos / faseB.segundos).toFixed(1)} por segundo. Cargas forçadas: ${cargas.map((c) => `${c.resultado} em ${ms(c.ms)} ms`).join(', ') || 'nenhuma'}.`);
        if (comAgente) {
          console.log(`Agente: ${JSON.stringify({ ...faseB.estadoAgente, erroNoStream: Object.fromEntries(faseB.estadoAgente.erroNoStream), cancelamentos: { ...faseB.estadoAgente.cancelamentos, ids: undefined } })}`);
          console.log(`Modelo falso: ${modeloFalso.estat.pedidos} pedidos, ${modeloFalso.estat.completos} completos, ${modeloFalso.estat.interrompidos} interrompidos.`);
          console.log('\n## Fase C, consulta explosiva\n');
          console.log(tabelaDeRotas(faseC.rotas));
          console.log(`\nResultado da consulta em ${ms(faseC.msAteResultado)} ms: ${faseC.erroDoResultado}; total da pergunta ${ms(faseC.totalMs)} ms.`);
          console.log(`\n## Fase D, ${faseD.simultaneas} consultas pesadas simultâneas\n`);
          console.log(`Consultas: ${faseD.duracoesConsulta.join(', ')} ms. Sondas meio segundo depois: ${faseD.sondas.map((x) => `${x.rotulo} ${x.status} em ${x.ms} ms (${x.bytes} bytes, compressão ${x.comprimida ?? 'nenhuma'})`).join('; ')}.`);
        }
        if (faseE) {
          console.log('\n## Fase E, dez cargas forçadas seguidas\n');
          console.log('| Carga | Resultado | ms | Leituras | RSS MB | heap MB | Arquivos |\n|---|---|---|---|---|---|---|');
          for (const x of faseE.amostras) console.log(`| ${x.carga} | ${x.resultado} | ${x.ms} | ${x.leituras} | ${mb(x.rss)} | ${mb(x.heapUsed)} | ${x.arquivos} |`);
        }
        if (relatorio.memoria) {
          const m = relatorio.memoria;
          console.log(`\nMemória do portal: RSS ${mb(m.inicio.rss)} MB no começo, pico ${mb(m.picoRss)} MB, ${mb(m.fim.rss)} MB no fim; heap depois de GC ${mb(m.inicio.heapUsed)} MB no começo e ${mb(m.fim.heapUsed)} MB no fim (pico ${mb(m.picoHeap)} MB).`);
        }
        if (portal) {
          const t0 = Date.now();
          const linhaDoTempo = [
            ...travadas.map((t) => ({ fimEm: t.fimEm, texto: `travada do laço de eventos de ${t.ms} ms` })),
            ...cargas.map((c) => ({ fimEm: c.fimEm, texto: `carga forçada ${c.resultado}, ${ms(c.ms)} ms` })),
            ...faseB.estadoAgente.pesadas.map((q) => ({ fimEm: q.fimEm, texto: `consulta pesada do agente terminou em ${q.ms} ms${q.erro ? ` (${q.erro})` : ''}` })),
            ...faseB.lentos.map((l) => ({ fimEm: l.fimEm, texto: `pedido lento: ${l.rotulo} ${l.ms} ms` })),
            ...(faseC?.lentos ?? []).map((l) => ({ fimEm: l.fimEm, texto: `pedido lento (fase C): ${l.rotulo} ${l.ms} ms` })),
          ].sort((a, b) => a.fimEm - b.fimEm);
          relatorio.linhaDoTempo = linhaDoTempo;
          console.log('\n## Linha do tempo (segundos antes do fim, pelo instante em que cada coisa terminou)\n');
          for (const l of linhaDoTempo.slice(0, 120)) console.log(`-${((t0 - l.fimEm) / 1000).toFixed(1)} s  ${l.texto}`);
        }
        if (relatorio.logDoServidor.length) console.log(`\nLinhas de erro no log do servidor (até 30):\n${relatorio.logDoServidor.join('\n')}`);
      } finally {
        if (portal) await portal.derrubar();
      }
    }
  } finally {
    await modeloFalso.derrubar();
  }

  console.log('\n## Avaliação\n');
  for (const a of relatorio.avaliacoes) console.log(`${a.passou ? 'passa' : 'FALHA'}  ${a.nome}: ${a.detalhe}`);
  const falhou = relatorio.avaliacoes.some((a) => !a.passou);
  console.log(`\nVeredito: ${falhou ? 'NÃO PASSA' : 'passa'}`);
  if (op.json) fs.writeFileSync(op.json, JSON.stringify(relatorio, (k, v) => (v instanceof Map ? Object.fromEntries(v) : v), 2));
  process.exitCode = falhou ? 1 : 0;
}

if (process.argv.includes('--filho')) {
  rodarFilho().catch((erro) => {
    console.error('[estresse:filho] não subiu:', erro);
    process.exit(1);
  });
} else if (process.argv[1] && path.resolve(process.argv[1]) === ESTE_ARQUIVO) {
  principal().catch((erro) => {
    console.error('[estresse] falhou:', erro);
    process.exitCode = 1;
  });
}
