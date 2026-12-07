// Estáticos com o hash do conteúdo no nome (RNF-26), resolvidos pelo próprio servidor ao subir.
//
// Não existe etapa de build: ao montar o app, o servidor lê publico/ e os scripts de restrito/,
// reescreve as referências entre eles (import de módulo, url() de fonte, sprite de ícone) para o nome
// com hash e guarda tudo em memória. O hash de um arquivo é calculado depois de reescrito, então
// quando um módulo importado muda, o nome de quem o importa muda também, e o cache longo nunca serve
// uma combinação velha. As páginas pedem o nome com hash por estatico().
//
// Endereço com hash: cache de um ano, imutável. Endereço sem hash continua servido, para quem digita
// o caminho ou guardou um link, mas sempre revalidado. Script de área restrita segue sem cache, pela
// regra de acesso da rota de páginas.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ_PROJETO } from './caminhos.js';

export const CACHE_IMUTAVEL = 'public, max-age=31536000, immutable';
export const CACHE_REVALIDAR = 'no-cache';

const PASTAS_SERVIDAS = Object.freeze([
  { pasta: 'publico', prefixo: '' },
  { pasta: 'restrito', prefixo: '/restrito' },
]);

// Só estes tipos têm referência a outro estático dentro do texto.
const REESCREVE = new Set(['.css', '.js']);
// Biblioteca de terceiro entra como está: o nome ganha hash, o conteúdo não é tocado.
const NAO_REESCREVE = /^\/js\/vendor\//;

const TAMANHO_HASH = 10;
const COM_HASH = /^(.*)\.([0-9a-f]{10})(\.[a-z0-9]+)$/;

// Caminho absoluto de estático dentro de texto: /css/..., /js/..., /img/..., /fontes/..., /restrito/...
const ABSOLUTO = /\/(?:css|js|img|fontes|restrito)\/[A-Za-z0-9_\-./]+\.[a-z0-9]+/g;
// Especificador relativo de import estático, dinâmico ou só de efeito.
const IMPORT_RELATIVO = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\2/g;

function listarArquivos(raiz, pasta) {
  const base = path.join(raiz, pasta);
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name));
}

function comHash(url, hash) {
  const ext = path.posix.extname(url);
  return `${url.slice(0, -ext.length)}.${hash}${ext}`;
}

function referenciasDe(url, texto, conhecidos) {
  const refs = new Set();
  for (const m of texto.matchAll(ABSOLUTO)) if (conhecidos.has(m[0])) refs.add(m[0]);
  if (url.endsWith('.js')) {
    for (const m of texto.matchAll(IMPORT_RELATIVO)) {
      const alvo = path.posix.resolve(path.posix.dirname(url), m[3]);
      if (conhecidos.has(alvo)) refs.add(alvo);
    }
  }
  return refs;
}

function reescrever(url, texto, nomeComHash) {
  let saida = texto.replace(ABSOLUTO, (achado) => nomeComHash.get(achado) ?? achado);
  if (url.endsWith('.js')) {
    saida = saida.replace(IMPORT_RELATIVO, (inteiro, antes, aspas, relativo) => {
      const alvo = path.posix.resolve(path.posix.dirname(url), relativo);
      const novo = nomeComHash.get(alvo);
      return novo ? `${antes}${aspas}${novo}${aspas}` : inteiro;
    });
  }
  return saida;
}

export function montarEstaticos(raiz = RAIZ_PROJETO) {
  // url sem hash -> { arquivo, conteudo bruto }
  const fontes = new Map();
  for (const { pasta, prefixo } of PASTAS_SERVIDAS) {
    for (const absoluto of listarArquivos(raiz, pasta)) {
      const relativo = path.relative(path.join(raiz, pasta), absoluto).split(path.sep).join('/');
      const url = `${prefixo}/${relativo}`;
      fontes.set(url, { arquivo: absoluto, bruto: fs.readFileSync(absoluto) });
    }
  }
  const conhecidos = new Set(fontes.keys());

  const nomeComHash = new Map();
  const finais = new Map();
  const visitando = new Set();

  // Em profundidade: cada arquivo só ganha hash depois dos que ele referencia.
  function resolver(url, cadeia = []) {
    if (finais.has(url)) return;
    if (visitando.has(url)) throw new Error(`referência circular entre estáticos: ${[...cadeia, url].join(' -> ')}`);
    visitando.add(url);
    const { bruto } = fontes.get(url);
    const ext = path.posix.extname(url);
    let conteudo = bruto;
    if (REESCREVE.has(ext) && !NAO_REESCREVE.test(url)) {
      const texto = bruto.toString('utf8');
      for (const ref of referenciasDe(url, texto, conhecidos)) if (ref !== url) resolver(ref, [...cadeia, url]);
      conteudo = Buffer.from(reescrever(url, texto, nomeComHash), 'utf8');
    }
    const hash = createHash('sha256').update(conteudo).digest('hex').slice(0, TAMANHO_HASH);
    const nome = comHash(url, hash);
    nomeComHash.set(url, nome);
    finais.set(url, { conteudo, nome, tipo: ext });
    visitando.delete(url);
  }
  for (const url of conhecidos) resolver(url);

  const porNome = new Map();
  for (const [url, item] of finais) {
    porNome.set(item.nome, { ...item, url, imutavel: true });
    porNome.set(url, { ...item, url, imutavel: false });
  }

  return {
    // Nome com hash de um estático conhecido. Nome desconhecido é erro de programação, e quebra na hora.
    nome(url) {
      const achado = nomeComHash.get(url);
      if (!achado) throw new Error(`estático desconhecido: ${url}`);
      return achado;
    },
    // Item servível para um endereço, com ou sem hash, ou undefined.
    achar(endereco) {
      return porNome.get(endereco);
    },
    // Endereço sem hash a partir de um com hash (para a lista de arquivos restritos).
    semHash(endereco) {
      const m = COM_HASH.exec(endereco);
      if (!m) return endereco;
      const url = `${m[1]}${m[3]}`;
      return nomeComHash.get(url) === endereco ? url : endereco;
    },
    // Troca, num texto de página, todo caminho de estático conhecido pelo nome com hash.
    reescreverHtml(texto) {
      return texto.replace(ABSOLUTO, (achado) => nomeComHash.get(achado) ?? achado);
    },
    urls: () => [...nomeComHash.keys()],
  };
}

let unico;

// O conjunto do projeto, montado uma vez por processo. Arquivo de publico/ ou restrito/ alterado
// passa a valer quando o servidor sobe de novo.
export function estaticos() {
  unico ??= montarEstaticos(RAIZ_PROJETO);
  return unico;
}

export function estatico(url) {
  return estaticos().nome(url);
}

export function arquivoNaoEncontrado(res) {
  res.set('Cache-Control', 'no-store');
  res.status(404).type('text').send('Arquivo não encontrado.');
}

const PREFIXOS_PUBLICOS = /^\/(?:css|js|img|fontes)\//;

// Middleware dos estáticos públicos: tudo de publico/, com e sem hash, saído da memória. Endereço
// dentro das pastas de estático que não existe responde 404 aqui mesmo, sem passar pela sessão.
export function servirEstaticos() {
  const conjunto = estaticos();
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/restrito/')) return next();
    const item = conjunto.achar(req.path);
    if (!item) {
      if (PREFIXOS_PUBLICOS.test(req.path)) arquivoNaoEncontrado(res);
      else next();
      return;
    }
    res.set('Cache-Control', item.imutavel ? CACHE_IMUTAVEL : CACHE_REVALIDAR);
    res.type(item.tipo);
    res.send(item.conteudo);
  };
}
