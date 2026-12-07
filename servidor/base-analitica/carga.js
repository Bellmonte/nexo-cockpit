// Carga atômica da base analítica.
//
// Cada carga escreve um arquivo novo, analitica-<carimbo>.duckdb, que ninguém está lendo. O arquivo
// só passa a valer depois de conferido contra o manifesto, e a troca é uma transação na base da
// aplicação que move o ponteiro. Se qualquer etapa falhar, o arquivo novo é descartado e o ponteiro
// continua apontando para a carga anterior, que não foi tocada em momento nenhum.
//
// A retenção guarda as três últimas cargas com dado novo. No Windows um arquivo aberto por um leitor
// não pode ser apagado; nesse caso a remoção fica para a próxima execução, sem afetar a carga.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';
import { absolutoDaRaiz, caminhoParaDuckdb, relativoARaiz } from '../caminhos.js';
import {
  ativarBase,
  arquivosRetidos,
  concluirCarga,
  encerrarInterrompidas,
  iniciarCarga,
  lerBaseAtiva,
} from '../app-db/cargas.js';
import { SOMAS_FATO, TABELAS, ddlTabela, sqlCargaTabela } from './esquema.js';
import { classificarCarga } from './classificacao.js';
import { CargaFalhou, motivoSeguro, tipoDaFalha } from './erros.js';
import { abrirLeitura } from './leitura.js';
import { centavosDeNumero, centavosDeTexto, hashManifesto, interpretarManifesto } from './manifesto.js';

export const CARGAS_GUARDADAS = 3;
const PADRAO_ARQUIVO = /^analitica-[0-9TZ]+-[0-9a-f]{4}\.duckdb(\.wal)?$/;
const TOLERANCIA_CENTAVOS = 1n;

function nomeArquivoNovo() {
  const carimbo = new Date().toISOString().replace(/[-:.]/g, '');
  return `analitica-${carimbo}-${randomBytes(2).toString('hex')}.duckdb`;
}

// O cabeçalho é conferido antes da leitura, porque com a detecção automática desligada o DuckDB
// só pula a primeira linha, e uma coluna trocada de lugar entraria sem erro.
async function conferirCabecalhos(pasta) {
  for (const tabela of TABELAS) {
    const arquivo = path.join(pasta, `${tabela.nome}.csv`);
    let primeira;
    try {
      const handle = await fsp.open(arquivo, 'r');
      try {
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(4096), 0, 4096, 0);
        primeira = buffer.subarray(0, bytesRead).toString('utf8').split(/\r?\n/)[0].replace(/^﻿/, '');
      } finally {
        await handle.close();
      }
    } catch {
      throw new CargaFalhou(`arquivo ${tabela.nome}.csv não encontrado ou ilegível`);
    }
    const esperado = tabela.colunas.map(([nome]) => nome).join(',');
    if (primeira !== esperado) {
      throw new CargaFalhou(`cabeçalho de ${tabela.nome}.csv diferente do esperado`);
    }
  }
}

async function construirBase(arquivoAbsoluto, pastaCsv) {
  const instancia = await DuckDBInstance.create(caminhoParaDuckdb(arquivoAbsoluto));
  try {
    const conexao = await instancia.connect();
    try {
      for (const tabela of TABELAS) await conexao.run(ddlTabela(tabela));
      for (const tabela of TABELAS) {
        const csv = caminhoParaDuckdb(path.join(pastaCsv, `${tabela.nome}.csv`));
        try {
          await conexao.run(sqlCargaTabela(tabela, csv));
        } catch (erro) {
          const detalhe = erro.message.split('\n')[0];
          throw new CargaFalhou(`falha ao ler ${tabela.nome}.csv: ${detalhe}`);
        }
      }
      await conexao.run('CHECKPOINT');
    } finally {
      conexao.closeSync();
    }
  } finally {
    instancia.closeSync();
  }
}

// Confere a base já gravada, aberta do mesmo jeito que os leitores vão abrir.
async function validarBase(arquivoAbsoluto, manifesto) {
  const leitura = await abrirLeitura(arquivoAbsoluto);
  try {
    const { conexao } = leitura;
    for (const tabela of TABELAS) {
      const r = await conexao.runAndReadAll(`SELECT count(*)::BIGINT AS total FROM ${tabela.nome}`);
      const total = Number(r.getRowObjectsJS()[0].total);
      if (total !== manifesto.linhas[tabela.nome]) {
        throw new CargaFalhou(
          `contagem de ${tabela.nome} divergente: base com ${total} linhas, manifesto com ${manifesto.linhas[tabela.nome]}`,
          'divergencia',
        );
      }
    }

    const colunas = Object.keys(SOMAS_FATO);
    const r = await conexao.runAndReadAll(
      `SELECT ${colunas.map((c) => `sum(${c})::VARCHAR AS ${c}`).join(', ')} FROM fato_vendas`,
    );
    const somas = r.getRowObjectsJS()[0];
    for (const coluna of colunas) {
      const esperado = manifesto.somasFato[coluna];
      if (SOMAS_FATO[coluna] === 'inteiro') {
        if (BigInt(somas[coluna] ?? '0') !== BigInt(esperado)) {
          throw new CargaFalhou(`soma de fato_vendas.${coluna} divergente: base ${somas[coluna]}, manifesto ${esperado}`, 'divergencia');
        }
      } else {
        const diferenca = centavosDeTexto(somas[coluna] ?? '0') - centavosDeNumero(esperado);
        if (diferenca > TOLERANCIA_CENTAVOS || diferenca < -TOLERANCIA_CENTAVOS) {
          throw new CargaFalhou(`soma de fato_vendas.${coluna} divergente: base ${somas[coluna]}, manifesto ${esperado}`, 'divergencia');
        }
      }
    }

    const c = await conexao.runAndReadAll('SELECT max(data)::VARCHAR AS ultima FROM dim_calendario');
    const ultima = c.getRowObjectsJS()[0].ultima;
    if (ultima !== manifesto.dataCorte) {
      throw new CargaFalhou(`calendário termina em ${ultima}, e a data de corte do manifesto é ${manifesto.dataCorte}`, 'divergencia');
    }
  } finally {
    leitura.fechar();
  }
}

async function removerSePossivel(absoluto) {
  try {
    await fsp.rm(absoluto, { force: true });
    return true;
  } catch (erro) {
    if (erro.code === 'EBUSY' || erro.code === 'EPERM') return false;
    throw erro;
  }
}

// origemReserva: no modo feed, o snapshot. Ele só entra quando o feed falha e não existe nenhuma
// base válida, para o portal nunca subir sem dado (RF-16 e H-03).
// aoConcluir: recebe o desfecho de cada execução (as notificações moram ali). Erro nele é registrado
// e não muda o desfecho da carga.
export function criarServicoDeCarga({ raiz, appDb, origem, origemReserva = null, pastaAnalitica, log = console, aoConcluir = null }) {
  const pastaAbs = absolutoDaRaiz(raiz, pastaAnalitica);
  let emAndamento = null;

  async function limparAntigas() {
    const guardar = new Set(arquivosRetidos(appDb, CARGAS_GUARDADAS));
    const ativa = lerBaseAtiva(appDb);
    if (ativa) guardar.add(ativa.arquivo);

    const removidos = [];
    const adiados = [];
    let nomes = [];
    try {
      nomes = await fsp.readdir(pastaAbs);
    } catch {
      return { removidos, adiados };
    }
    for (const nome of nomes) {
      if (!PADRAO_ARQUIVO.test(nome)) continue;
      const base = nome.replace(/\.wal$/, '');
      const relativo = relativoARaiz(raiz, path.join(pastaAbs, base));
      if (guardar.has(relativo)) continue;
      const ok = await removerSePossivel(path.join(pastaAbs, nome));
      (ok ? removidos : adiados).push(nome);
    }
    if (adiados.length) {
      log.warn?.(`[carga] ${adiados.length} arquivo(s) antigo(s) em uso; a remoção fica para a próxima execução`);
    }
    return { removidos, adiados };
  }

  function existeBaseValida() {
    const ativa = lerBaseAtiva(appDb);
    return Boolean(ativa && fs.existsSync(absolutoDaRaiz(raiz, ativa.arquivo)));
  }

  async function carregarDe(fonte, { gatilho, forcar = false, antesDaTroca } = {}) {
    const id = iniciarCarga(appDb, { modo: fonte.modo, gatilho });
    let novoAbs = null;
    try {
      const pacote = await fonte.preparar();
      let desfecho;
      try {
        const manifesto = interpretarManifesto(pacote.manifestoBruto);
        const hash = hashManifesto(pacote.manifestoBruto);
        const ativa = lerBaseAtiva(appDb);
        const ativaExiste = ativa && fs.existsSync(absolutoDaRaiz(raiz, ativa.arquivo));
        // Mesmo manifesto e mesma origem da base em uso: nada a baixar nem a montar. No feed, só o
        // manifesto foi baixado até aqui.
        const mesmaBase = !forcar && ativaExiste && ativa.origem === fonte.modo && ativa.hash_manifesto === hash;

        if (mesmaBase) {
          const resultado = classificarCarga({ hashNovo: hash, hashAtivo: ativa.hash_manifesto });
          concluirCarga(appDb, id, { resultado, dataCorte: manifesto.dataCorte, arquivo: ativa.arquivo, hashManifesto: hash });
          desfecho = { id, resultado, dataCorte: manifesto.dataCorte, arquivo: ativa.arquivo, motivo: null, tipoFalha: null };
        } else {
          const pasta = pacote.pasta ?? (await pacote.obterPasta());
          await conferirCabecalhos(pasta);
          fs.mkdirSync(pastaAbs, { recursive: true });
          novoAbs = path.join(pastaAbs, nomeArquivoNovo());
          await construirBase(novoAbs, pasta);
          await validarBase(novoAbs, manifesto);
          if (antesDaTroca) await antesDaTroca();
          const arquivo = relativoARaiz(raiz, novoAbs);
          ativarBase(appDb, id, { arquivo, origem: fonte.modo, dataCorte: manifesto.dataCorte, hashManifesto: hash });
          const resultado = classificarCarga({ trocouBase: true });
          desfecho = { id, resultado, dataCorte: manifesto.dataCorte, arquivo, motivo: null, tipoFalha: null };
        }
      } finally {
        await pacote.liberar();
      }
      desfecho.limpeza = await limparAntigas();
      log.info?.(`[carga] ${desfecho.resultado}, data de corte ${desfecho.dataCorte}`);
      return desfecho;
    } catch (erro) {
      if (novoAbs) {
        await removerSePossivel(novoAbs).catch(() => false);
        await removerSePossivel(`${novoAbs}.wal`).catch(() => false);
      }
      const motivo = motivoSeguro(erro, raiz);
      const tipoFalha = tipoDaFalha(erro);
      concluirCarga(appDb, id, { resultado: classificarCarga({ erro }), motivo, tipoFalha });
      log.error?.(`[carga] falha (${tipoFalha}): ${motivo}`);
      return { id, resultado: 'falha', dataCorte: null, arquivo: null, motivo, tipoFalha };
    }
  }

  function avisarConclusao(desfecho) {
    if (!aoConcluir) return;
    try {
      aoConcluir(desfecho);
    } catch (erro) {
      log.error?.(`[carga] as notificações da carga não foram gravadas: ${erro.message}`);
    }
  }

  async function carregar(opcoes = {}) {
    let desfecho = await carregarDe(origem, opcoes);
    if (desfecho.resultado === 'falha' && origemReserva && !existeBaseValida()) {
      log.warn?.('[carga] o feed falhou e não há base válida; carregando o snapshot como reserva');
      const reserva = await carregarDe(origemReserva, { gatilho: opcoes.gatilho });
      // O desfecho devolvido é o da tentativa principal, que é o que o agendador e o botão precisam
      // saber; a carga de reserva fica registrada na própria linha dela.
      desfecho = { ...desfecho, reserva };
    }
    avisarConclusao(desfecho);
    return desfecho;
  }

  return {
    // Trava única: enquanto uma carga roda, quem pedir outra recebe a mesma promessa.
    executar(opcoes) {
      if (!emAndamento) {
        emAndamento = carregar(opcoes).finally(() => {
          emAndamento = null;
        });
      }
      return emAndamento;
    },
    emAndamento: () => emAndamento !== null,
    limparAntigas,
    // Ao subir: carga sem fim de um processo anterior vira falha, e o que sobrou dela é limpo.
    async recuperar() {
      const encerradas = encerrarInterrompidas(appDb);
      await origem.limparSobras?.().catch((erro) => log.warn?.(`[carga] sobra de download não removida: ${erro.code ?? erro.message}`));
      const limpeza = await limparAntigas();
      return { encerradas, limpeza };
    },
  };
}
