// De onde vêm os seis CSVs e o manifesto. Toda origem expõe a mesma interface: preparar() devolve
// o manifesto bruto e a pasta com os arquivos, ou obterPasta() quando a origem só baixa os arquivos
// se o manifesto mudou, e liberar() limpa o que a origem tiver criado.
import fs from 'node:fs/promises';
import path from 'node:path';
import { absolutoDaRaiz } from '../caminhos.js';
import { CargaFalhou } from './erros.js';
import { NOMES_TABELAS } from './esquema.js';

export const ARQUIVO_MANIFESTO = '_manifesto.json';

function origemSnapshot({ raiz, pastaSnapshot }) {
  const pasta = absolutoDaRaiz(raiz, pastaSnapshot);
  return {
    modo: 'snapshot',
    async preparar() {
      let manifestoBruto;
      try {
        manifestoBruto = await fs.readFile(path.join(pasta, ARQUIVO_MANIFESTO));
      } catch {
        throw new CargaFalhou(`manifesto não encontrado em ${pastaSnapshot}`);
      }
      return { pasta, manifestoBruto, async liberar() {} };
    },
  };
}

// Pasta de trabalho do feed, dentro da raiz do projeto: assim nenhum caminho da pasta temporária
// do sistema aparece em motivo de falha.
export const PASTA_FEED = 'var/feed';
export const TIMEOUT_ARQUIVO_MS = 15_000;
const LIMITE_MANIFESTO = 1024 * 1024;
const LIMITE_CSV = 200 * 1024 * 1024;

function baseDoFeed(feedUrl) {
  let url;
  try {
    url = new URL(feedUrl.endsWith('/') ? feedUrl : `${feedUrl}/`);
  } catch {
    throw new CargaFalhou('FEED_URL não é um endereço válido');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new CargaFalhou('FEED_URL precisa começar com http:// ou https://');
  }
  return url;
}

// Causa legível de uma falha de rede, sem o endereço, que pode carregar credencial na consulta.
function causaDeRede(erro) {
  if (erro?.name === 'TimeoutError') return 'tempo esgotado';
  const codigo = erro?.cause?.code ?? erro?.cause?.errors?.[0]?.code ?? erro?.code;
  const conhecidas = {
    ENOTFOUND: 'o endereço do feed não foi encontrado',
    EAI_AGAIN: 'o endereço do feed não pôde ser resolvido',
    ECONNREFUSED: 'conexão recusada',
    ECONNRESET: 'conexão interrompida',
    ETIMEDOUT: 'tempo de conexão esgotado',
    ENETUNREACH: 'rede inacessível',
    EHOSTUNREACH: 'servidor inacessível',
    UND_ERR_CONNECT_TIMEOUT: 'tempo de conexão esgotado',
    UND_ERR_SOCKET: 'conexão interrompida',
  };
  return conhecidas[codigo] ?? 'sem resposta do feed';
}

// Baixa um arquivo do feed com tempo máximo e limite de tamanho. Sem resposta é falha de rede;
// resposta com erro ou grande demais é falha da origem.
async function baixar({ buscar, base, nome, timeoutMs, limite, gravar }) {
  const url = new URL(nome, base);
  const sinal = AbortSignal.timeout(timeoutMs);
  let resposta;
  try {
    resposta = await buscar(url, { signal: sinal, redirect: 'follow', headers: { Accept: '*/*' } });
  } catch (erro) {
    throw new CargaFalhou(`sem acesso ao feed ao baixar ${nome}: ${causaDeRede(erro)}`, 'rede');
  }
  if (!resposta.ok) {
    await resposta.body?.cancel().catch(() => {});
    throw new CargaFalhou(`o feed respondeu ${resposta.status} ao baixar ${nome}`, 'origem');
  }
  const declarado = Number(resposta.headers.get('content-length'));
  if (Number.isFinite(declarado) && declarado > limite) {
    await resposta.body?.cancel().catch(() => {});
    throw new CargaFalhou(`${nome} passa do tamanho máximo aceito`, 'origem');
  }
  let total = 0;
  try {
    for await (const pedaco of resposta.body ?? []) {
      total += pedaco.byteLength;
      if (total > limite) throw new CargaFalhou(`${nome} passa do tamanho máximo aceito`, 'origem');
      await gravar(pedaco);
    }
  } catch (erro) {
    if (erro instanceof CargaFalhou) throw erro;
    throw new CargaFalhou(`sem acesso ao feed ao baixar ${nome}: ${causaDeRede(erro)}`, 'rede');
  }
}

// Origem feed. A verificação olha só o manifesto: os seis CSVs só são baixados quando o manifesto
// mudou, por obterPasta(), e a carga é quem decide isso.
function origemFeed({ raiz, feedUrl, buscar = fetch, timeoutMs = TIMEOUT_ARQUIVO_MS }) {
  const trabalho = absolutoDaRaiz(raiz, PASTA_FEED);
  return {
    modo: 'feed',
    async preparar() {
      const base = baseDoFeed(feedUrl);
      const partes = [];
      await baixar({
        buscar,
        base,
        nome: ARQUIVO_MANIFESTO,
        timeoutMs,
        limite: LIMITE_MANIFESTO,
        gravar: async (pedaco) => partes.push(Buffer.from(pedaco)),
      });
      const manifestoBruto = Buffer.concat(partes);
      let pasta = null;
      return {
        manifestoBruto,
        async obterPasta() {
          await fs.mkdir(trabalho, { recursive: true });
          pasta = await fs.mkdtemp(path.join(trabalho, 'download-'));
          for (const tabela of NOMES_TABELAS) {
            const arquivo = await fs.open(path.join(pasta, `${tabela}.csv`), 'w');
            try {
              await baixar({
                buscar,
                base,
                nome: `${tabela}.csv`,
                timeoutMs,
                limite: LIMITE_CSV,
                gravar: (pedaco) => arquivo.write(pedaco),
              });
            } finally {
              await arquivo.close();
            }
          }
          return pasta;
        },
        async liberar() {
          if (pasta) await fs.rm(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        },
      };
    },
    // Ao subir, o que sobrou de um download interrompido é apagado.
    async limparSobras() {
      await fs.rm(trabalho, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

export function criarOrigem({ modo, raiz, pastaSnapshot, feedUrl, buscar, timeoutMs }) {
  if (modo === 'snapshot') return origemSnapshot({ raiz, pastaSnapshot });
  if (modo === 'feed') return origemFeed({ raiz, feedUrl, buscar, timeoutMs });
  throw new Error(`modo de base desconhecido: ${modo}`);
}
