// npm run bateria [-- --rodadas=3] [--retomar] [--relatorio] [--pausa=5000] [--execucao=<id>]
//
// Bateria de avaliação do agente (RF-32 e RF-33). Carrega o snapshot numa base isolada em
// var/bateria/, confere o hash do manifesto e o gabarito, roda a linha de base (o modelo sem
// ferramentas) e depois N rodadas do agente completo, e grava o bruto em var/bateria/execucoes/ e o
// resultado em docs/bateria.md.
//
//   --rodadas=N    quantas rodadas do agente (padrão 3)
//   --retomar      continua a última execução interrompida, de onde parou
//   --relatorio    só regera docs/bateria.md a partir da última execução (ou da --execucao=<id>)
//   --pausa=MS     espera entre uma pergunta e a próxima (padrão 5000)
//
// O provedor e a chave vêm do .env (LLM_BASE_URL, LLM_MODELO, LLM_CHAVE). A chave nunca é lida,
// impressa nem gravada aqui: ela fica dentro do adaptador do provedor.
import fs from 'node:fs';
import path from 'node:path';
import { absolutoDaRaiz, PASTAS, RAIZ_PROJETO } from '../servidor/caminhos.js';
import { lerConfig } from '../servidor/config.js';
import { criarContexto } from '../servidor/contexto.js';
import { criarFerramentas } from '../servidor/agente/ferramentas.js';
import { ErroDoAgente, executarAgente, MENSAGEM_ETAPAS } from '../servidor/agente/laco.js';
import { mensagemDeSistema } from '../servidor/agente/prompt.js';
import { criarProvedor, ErroDoProvedor } from '../servidor/agente/provedor.js';
import { executarSql } from '../servidor/agente/sql.js';
import { estadoDaBase } from '../servidor/base-analitica/estado.js';
import { hashManifesto } from '../servidor/base-analitica/manifesto.js';
import { classificar, numeroConfere } from '../bateria/correcao.js';
import { gerarRelatorio } from '../bateria/relatorio.js';

process.chdir(RAIZ_PROJETO);

const PASTA = 'var/bateria';
const PASTA_EXECUCOES = path.join(PASTA, 'execucoes');
const ARQ_PERGUNTAS = 'bateria/perguntas.json';
const ARQ_CONFERENCIA = 'bateria/conferencia-manual.json';
const ARQ_RELATORIO = 'docs/bateria.md';
const REENVIAVEIS = new Set(['instabilidade', 'limite', 'tempo']);
const ESPERAS_MS = [10_000, 30_000, 60_000];

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

function opcoes(argv) {
  const valor = (nome) => argv.find((a) => a.startsWith(`--${nome}=`))?.split('=')[1];
  const rodadas = Number(valor('rodadas') ?? 3);
  const pausa = Number(valor('pausa') ?? 5000);
  if (!Number.isInteger(rodadas) || rodadas < 1 || rodadas > 20) throw new Error('--rodadas precisa ser um inteiro entre 1 e 20');
  if (!Number.isInteger(pausa) || pausa < 0) throw new Error('--pausa precisa ser um inteiro de milissegundos');
  return { rodadas, pausa, retomar: argv.includes('--retomar'), relatorio: argv.includes('--relatorio'), execucao: valor('execucao') ?? null };
}

function lerJson(arquivo, padrao = null) {
  if (!fs.existsSync(arquivo)) return padrao;
  return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
}

function gravarJson(arquivo, dado) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const tmp = `${arquivo}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(dado, null, 2)}\n`);
  fs.renameSync(tmp, arquivo);
}

function arquivoDaExecucao(id) {
  return path.join(PASTA_EXECUCOES, `${id}.json`);
}

function ultimaExecucao() {
  if (!fs.existsSync(PASTA_EXECUCOES)) return null;
  const ids = fs.readdirSync(PASTA_EXECUCOES).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)).sort();
  return ids.at(-1) ?? null;
}

function escreverRelatorio(execucao, perguntas) {
  const { texto, analise } = gerarRelatorio({ execucao, perguntas, conferencia: lerJson(ARQ_CONFERENCIA, { vereditos: [] }) });
  fs.writeFileSync(ARQ_RELATORIO, texto);
  return analise;
}

// Contexto isolado: base da aplicação e arquivos analíticos próprios em var/bateria/, sempre no modo
// snapshot, sem disputar arquivo com o portal que estiver de pé.
async function prepararBase() {
  const config = lerConfig({ ...process.env, BASE_MODO: 'snapshot' });
  const ctx = criarContexto({
    raiz: RAIZ_PROJETO,
    config,
    pastas: { appDb: `${PASTA}/aplicacao.sqlite`, analitica: `${PASTA}/analitica` },
    log: { info() {}, warn: (m) => console.warn(`[carga] ${m}`), error: (m) => console.error(`[carga] ${m}`) },
  });
  await ctx.carga.recuperar();
  const r = await ctx.carga.executar({ gatilho: 'comando' });
  if (r.resultado === 'falha') throw new Error(`a carga do snapshot falhou: ${r.motivo}`);
  return ctx;
}

// O gabarito só vale sobre o snapshot em que foi conferido: hash do manifesto e cada valor esperado.
async function conferirGabarito(ctx, banco) {
  const bruto = fs.readFileSync(path.join(absolutoDaRaiz(RAIZ_PROJETO, PASTAS.snapshot), '_manifesto.json'));
  const hash = hashManifesto(bruto);
  if (hash !== banco.hash_manifesto) {
    throw new Error(`o manifesto do snapshot mudou (hash ${hash.slice(0, 12)}…, gabarito em ${banco.hash_manifesto.slice(0, 12)}…). Confira o gabarito antes de rodar.`);
  }
  const estado = estadoDaBase({ appDb: ctx.appDb, config: ctx.config, carga: ctx.carga });
  if (estado.ativa?.hash_manifesto !== hash || estado.base?.origem !== 'snapshot') {
    throw new Error('a base isolada da bateria não está no snapshot conferido');
  }
  const divergencias = [];
  for (const p of banco.perguntas) {
    if (p.gabarito.sql) {
      const [linha] = await ctx.leitor.consultar(async (c) => (await c.runAndReadAll(p.gabarito.sql)).getRowObjectsJson());
      for (const item of p.esperado) {
        const obtido = linha?.[item.coluna];
        const ok = item.tipo === 'texto' ? obtido === item.valor : numeroConfere(item.valor, Number(obtido), { relativa: 1e-6, casas: 4 });
        if (!ok) divergencias.push(`${p.id}.${item.coluna}: esperado ${item.valor}, gabarito devolveu ${obtido}`);
      }
    }
    if (p.gabarito.fonte === 'status_da_base') {
      for (const item of p.esperado) {
        const obtido = item.campo === 'data_corte' ? estado.base?.dataCorte : estado.base?.origem;
        if (obtido !== item.valor) divergencias.push(`${p.id}.${item.campo}: esperado ${item.valor}, status devolveu ${obtido}`);
      }
    }
  }
  if (divergencias.length) throw new Error(`gabarito divergente:\n  ${divergencias.join('\n  ')}`);
  return { hash, dataCorte: estado.base.dataCorte, situacao: { dataCorte: estado.base.dataCorte, origem: estado.base.origem, modo: estado.modo } };
}

// Provedor com contagem de chamadas e reenvio. O reenvio só acontece quando o provedor falha antes
// de mandar qualquer pedaço, para nunca duplicar texto já entregue ao laço. O tempo gasto na
// tentativa perdida e na espera é somado à parte, para sair da latência medida.
function provedorDaBateria(llm, estado) {
  // fetch vigiado: em 429, olha o corpo só para saber se o limite é diário; em 200, pega o nome do
  // modelo que o provedor informa no fluxo. Nada do corpo é guardado além disso.
  const fetchVigiado = async (url, init) => {
    const r = await fetch(url, init);
    if (r.status === 429) {
      try {
        const limite = interpretarLimite(await r.clone().text());
        estado.ultimoLimite = limite;
        if (limite.diario) estado.limiteDiario = true;
        console.warn(`    cota violada: ${limite.cotas.join(', ') || 'não informada'}${limite.esperaS ? `; o provedor pede ${limite.esperaS} s de espera` : ''}`);
      } catch {
        // sem corpo legível, segue como limite comum
      }
    } else if (r.ok && estado.versoes.size < 3 && r.body) {
      lerVersao(r.clone(), estado).catch(() => {});
    }
    return r;
  };
  const base = criarProvedor(llm, { fetch: fetchVigiado });
  return {
    modelo: base.modelo,
    async *transmitir(args) {
      for (let tentativa = 0; ; tentativa += 1) {
        estado.chamadas += 1;
        estado.chamadasDaPergunta += 1;
        const inicio = Date.now();
        let entregou = false;
        estado.ultimoLimite = null;
        try {
          for await (const ev of base.transmitir(args)) {
            entregou = true;
            yield ev;
          }
          return;
        } catch (erro) {
          const reenviar = erro instanceof ErroDoProvedor && !entregou && REENVIAVEIS.has(erro.classe) && tentativa < ESPERAS_MS.length && !estado.limiteDiario;
          const pedida = (estado.ultimoLimite?.esperaS ?? 0) * 1000 + 1000;
          const espera = Math.max(ESPERAS_MS[tentativa] ?? 0, pedida);
          console.warn(`    provedor recusou: classe=${erro?.classe ?? 'desconhecida'}${erro?.status ? ` status=${erro.status}` : ''}${reenviar ? `, reenvio ${tentativa + 1} em ${Math.round(espera / 1000)} s` : ''}`);
          if (!reenviar) throw erro;
          await dormir(espera);
          estado.perdidoMs += Date.now() - inicio;
          estado.reenvios += 1;
        }
      }
    },
  };
}

// Do corpo do 429 saem só o identificador de cada cota violada (por minuto ou por dia), o valor da
// cota e a espera sugerida. O limite é diário apenas quando a própria cota violada é diária.
function interpretarLimite(corpo) {
  let json = null;
  try {
    json = JSON.parse(corpo);
  } catch {
    json = null;
  }
  const detalhes = (Array.isArray(json) ? json[0] : json)?.error?.details ?? [];
  const violacoes = detalhes.flatMap((d) => d?.violations ?? []);
  const cotas = violacoes.map((v) => `${v.quotaId ?? v.quotaMetric ?? '?'}${v.quotaValue !== undefined ? `=${v.quotaValue}` : ''}`);
  const espera = detalhes.find((d) => d?.retryDelay)?.retryDelay;
  const esperaS = espera ? Number.parseFloat(String(espera)) : null;
  const diario = violacoes.length ? violacoes.some((v) => /PerDay/i.test(v.quotaId ?? '')) : /PerDay/.test(corpo);
  return { cotas, esperaS: Number.isFinite(esperaS) ? esperaS : null, diario };
}

async function lerVersao(resposta, estado) {
  const leitor = resposta.body.getReader();
  const decodificador = new TextDecoder();
  let texto = '';
  try {
    while (texto.length < 8192) {
      const { value, done } = await leitor.read();
      if (done) break;
      texto += decodificador.decode(value, { stream: true });
      const m = /"model"\s*:\s*"([^"]{1,80})"/.exec(texto);
      if (m) {
        estado.versoes.add(m[1]);
        break;
      }
    }
  } finally {
    leitor.cancel().catch(() => {});
  }
}

// Ferramentas vazias para a linha de base: o modelo responde só com o que sabe.
const SEM_FERRAMENTAS = Object.freeze({
  definicoes: [],
  etapa: () => 'Usando uma ferramenta',
  executar: async () => ({ ok: false, paraModelo: { erro: 'Nenhuma ferramenta disponível.' } }),
});

async function reexecutar(leitor, sql) {
  if (!sql) return null;
  try {
    const r = await executarSql(leitor, sql);
    return { colunas: r.colunas, linhas: r.linhas.slice(0, 50), truncado: r.truncado || r.linhas.length > 50 };
  } catch (erro) {
    return { erro: String(erro?.message ?? erro).slice(0, 300) };
  }
}

async function perguntar({ provedor, ferramentas, situacao, pergunta, estado, leitor }) {
  estado.perdidoMs = 0;
  estado.chamadasDaPergunta = 0;
  const reenviosAntes = estado.reenvios;
  const inicio = Date.now();
  let primeiroToken = null;
  let perdidoAntesDoToken = 0;
  const aoEvento = (evento) => {
    if (evento === 'token' && primeiroToken === null) {
      primeiroToken = Date.now();
      perdidoAntesDoToken = estado.perdidoMs;
    }
  };
  let r;
  let falha = null;
  try {
    r = await executarAgente({ provedor, ferramentas, sistema: mensagemDeSistema(situacao), pergunta: pergunta.pergunta, aoEvento });
  } catch (erro) {
    if (erro instanceof ErroDoAgente && erro.classe === 'etapas') {
      falha = 'etapas';
      r = { resposta: MENSAGEM_ETAPAS, consultas: [], uso: null, voltas: null };
    } else {
      throw erro;
    }
  }
  const ultima = r.consultas.at(-1)?.sql ?? null;
  const reexecucao = await reexecutar(leitor, ultima);
  const registro = {
    id: pergunta.id,
    momento: new Date().toISOString(),
    resposta: r.resposta,
    falha,
    consultas: r.consultas.map((c) => c.sql),
    ultima_sql: ultima,
    reexecucao,
    latencia_primeiro_token_ms: primeiroToken === null ? null : primeiroToken - inicio - perdidoAntesDoToken,
    duracao_ms: Date.now() - inicio - estado.perdidoMs,
    voltas: r.voltas,
    uso: r.uso,
    chamadas: estado.chamadasDaPergunta,
    reenvios: estado.reenvios - reenviosAntes,
  };
  const c = classificar({ pergunta, resposta: registro.resposta, consulta: reexecucao?.linhas ? reexecucao : null, falha });
  registro.classe_automatica = c.classe;
  registro.motivo = c.motivo;
  return registro;
}

function novaExecucao(banco, conferido, modelo, op) {
  const agora = new Date();
  const id = agora.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return {
    id,
    modelo,
    versoes_modelo: [],
    inicio: agora.toISOString(),
    fim: null,
    hash_manifesto: conferido.hash,
    data_corte: conferido.dataCorte,
    rodadas_planejadas: op.rodadas,
    pausa_ms: op.pausa,
    chamadas_ao_provedor: 0,
    reenvios: 0,
    linha_de_base: { descricao: 'modelo sem ferramentas, com a mesma mensagem de sistema', resultados: {} },
    rodadas: Array.from({ length: op.rodadas }, () => ({ resultados: {} })),
    parada: null,
  };
}

async function principal() {
  const op = opcoes(process.argv.slice(2));
  const banco = lerJson(ARQ_PERGUNTAS);
  const perguntas = banco.perguntas;

  if (op.relatorio) {
    const id = op.execucao ?? ultimaExecucao();
    if (!id) throw new Error('nenhuma execução em var/bateria/execucoes/');
    const execucao = lerJson(arquivoDaExecucao(id));
    const a = escreverRelatorio(execucao, perguntas);
    console.log(`Relatório da execução ${id} gravado em ${ARQ_RELATORIO}. ${a.decisao.texto}.`);
    return;
  }

  const config = lerConfig({ ...process.env, BASE_MODO: 'snapshot' });
  if (!config.llm.configurado) {
    throw new Error(`o agente não está configurado: faltam ${[...config.llm.faltando, ...config.llm.invalidas].join(', ')} no .env`);
  }

  const ctx = await prepararBase();
  try {
    const conferido = await conferirGabarito(ctx, banco);
    console.log(`Gabarito conferido contra o snapshot (hash ${conferido.hash.slice(0, 12)}…, data de corte ${conferido.dataCorte}).`);

    let execucao;
    if (op.retomar) {
      const id = op.execucao ?? ultimaExecucao();
      if (!id) throw new Error('não há execução para retomar');
      execucao = lerJson(arquivoDaExecucao(id));
      if (execucao.hash_manifesto !== conferido.hash) throw new Error('a execução a retomar foi feita sobre outro snapshot');
      execucao.parada = null;
      console.log(`Retomando a execução ${id}.`);
    } else {
      execucao = novaExecucao(banco, conferido, config.llm.modelo, op);
      console.log(`Nova execução ${execucao.id}, modelo ${execucao.modelo}, ${op.rodadas} rodada(s) mais a linha de base.`);
    }
    const arquivo = arquivoDaExecucao(execucao.id);
    const estado = { chamadas: 0, chamadasDaPergunta: 0, reenvios: 0, perdidoMs: 0, limiteDiario: false, versoes: new Set(execucao.versoes_modelo) };
    const chamadasAntes = execucao.chamadas_ao_provedor;
    const reenviosAntes = execucao.reenvios;
    const salvar = () => {
      execucao.chamadas_ao_provedor = chamadasAntes + estado.chamadas;
      execucao.reenvios = reenviosAntes + estado.reenvios;
      execucao.versoes_modelo = [...estado.versoes];
      gravarJson(arquivo, execucao);
    };
    salvar();

    const provedor = provedorDaBateria(config.llm, estado);
    const ferramentas = criarFerramentas({ leitor: ctx.leitor, appDb: ctx.appDb, config: ctx.config, carga: ctx.carga });
    const etapas = [
      { rotulo: 'LB', destino: execucao.linha_de_base.resultados, ferramentas: SEM_FERRAMENTAS },
      ...execucao.rodadas.map((r, i) => ({ rotulo: `R${i + 1}`, destino: r.resultados, ferramentas })),
    ];

    let primeira = true;
    for (const etapa of etapas) {
      for (const p of perguntas) {
        if (etapa.destino[p.id]) continue;
        if (!primeira && op.pausa) await dormir(op.pausa);
        primeira = false;
        try {
          // Falha no meio do fluxo, depois de texto já entregue, não é reenviada pelo provedor; aqui a
          // pergunta inteira é refeita uma vez, numa conversa nova.
          let reg;
          try {
            reg = await perguntar({ provedor, ferramentas: etapa.ferramentas, situacao: conferido.situacao, pergunta: p, estado, leitor: ctx.leitor });
          } catch (erro) {
            if (!(erro instanceof ErroDoProvedor) || estado.limiteDiario) throw erro;
            console.warn(`    refazendo ${etapa.rotulo} ${p.id} do começo em 60 s`);
            await dormir(60_000);
            reg = await perguntar({ provedor, ferramentas: etapa.ferramentas, situacao: conferido.situacao, pergunta: p, estado, leitor: ctx.leitor });
          }
          etapa.destino[p.id] = reg;
          salvar();
          console.log(
            `[${etapa.rotulo} ${p.id}] ${reg.classe_automatica} | primeiro token ${reg.latencia_primeiro_token_ms ?? 'n/d'} ms | ${reg.chamadas} chamada(s)${reg.reenvios ? `, ${reg.reenvios} reenvio(s)` : ''}`,
          );
        } catch (erro) {
          const classe = erro instanceof ErroDoProvedor ? erro.classe : erro?.name ?? 'erro';
          const cota = estado.ultimoLimite?.cotas?.length ? ` (cota ${estado.ultimoLimite.cotas.join(', ')}${estado.ultimoLimite.esperaS ? `, liberação pedida em ${Math.round(estado.ultimoLimite.esperaS / 3600)} h` : ''})` : '';
          const motivo = estado.limiteDiario
            ? `limite diário do provedor atingido em ${etapa.rotulo} ${p.id}${cota}`
            : `o provedor falhou em ${etapa.rotulo} ${p.id} depois dos reenvios (classe ${classe}${erro?.status ? `, status ${erro.status}` : ''})`;
          execucao.parada = { motivo, em: new Date().toISOString() };
          salvar();
          escreverRelatorio(execucao, perguntas);
          console.error(`Parado: ${motivo}. O progresso está em ${arquivo}; rode "npm run bateria -- --retomar" para continuar.`);
          process.exitCode = 2;
          return;
        }
      }
    }
    execucao.fim = new Date().toISOString();
    salvar();
    const a = escreverRelatorio(execucao, perguntas);
    console.log(`Execução ${execucao.id} completa: ${execucao.chamadas_ao_provedor} chamadas ao provedor. Relatório em ${ARQ_RELATORIO}.`);
    a.resumos.forEach((r, i) => console.log(`  rodada ${i + 1}: acerto ${r.acerto}/${r.escopo}, erro silencioso ${r.erro_silencioso}, inconclusivo ${r.inconclusivo}`));
    console.log(`  linha de base sem ferramentas: acerto ${a.resumoBase.acerto}/${a.resumoBase.escopo}`);
    console.log(`  decisão: ${a.decisao.texto}`);
  } finally {
    ctx.fechar();
  }
}

principal().catch((erro) => {
  console.error(`[bateria] ${erro.message}`);
  process.exitCode = 1;
});
