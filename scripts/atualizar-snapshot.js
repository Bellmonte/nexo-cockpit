// npm run atualizar-snapshot -- --gerador <pasta do gerador-de-dados> [--python <executável>] [--hoje AAAA-MM-DD]
//
// Regera o snapshot versionado em dados/snapshot/comercial/ com o gerador-de-dados, que é um projeto
// Python separado (https://github.com/Bellmonte/gerador-de-dados). O gerador é determinístico: com a
// mesma semente e o mesmo --hoje, a saída é idêntica em qualquer máquina, e por isso a data fica fixa.
//
// Pré-requisito: o gerador clonado e com as dependências instaladas no Python indicado em --python
// (por exemplo o executável do ambiente virtual dele). A saída vai primeiro para uma pasta temporária
// do sistema, fora do repositório, e só os arquivos do cenário comercial são copiados para cá.
//
// Depois de regerar, rode `npm run carregar -- --forcar` e `npm test`.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { PASTAS, RAIZ_PROJETO, absolutoDaRaiz } from '../servidor/caminhos.js';
import { NOMES_TABELAS } from '../servidor/base-analitica/esquema.js';
import { ARQUIVO_MANIFESTO } from '../servidor/base-analitica/origens.js';
import { interpretarManifesto } from '../servidor/base-analitica/manifesto.js';

const HOJE_PADRAO = '2026-10-31';

const { values } = parseArgs({
  options: {
    gerador: { type: 'string' },
    python: { type: 'string', default: process.platform === 'win32' ? 'python' : 'python3' },
    hoje: { type: 'string', default: HOJE_PADRAO },
  },
});

function sair(mensagem) {
  console.error(mensagem);
  process.exit(1);
}

if (!values.gerador) sair('Informe a pasta do gerador: npm run atualizar-snapshot -- --gerador <pasta>');
const gerador = path.resolve(values.gerador);
if (!fs.existsSync(path.join(gerador, 'gerar.py'))) sair(`gerar.py não encontrado em ${gerador}`);
if (!/^\d{4}-\d{2}-\d{2}$/.test(values.hoje)) sair('--hoje precisa estar no formato AAAA-MM-DD');

const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-snapshot-'));
try {
  const execucao = spawnSync(
    values.python,
    ['gerar.py', 'comercial', '--hoje', values.hoje, '--saida', temporaria],
    { cwd: gerador, stdio: 'inherit' },
  );
  if (execucao.error) sair(`Não foi possível executar ${values.python}: ${execucao.error.message}`);
  if (execucao.status !== 0) sair(`O gerador terminou com código ${execucao.status}.`);

  const saida = path.join(temporaria, 'comercial');
  const arquivos = [...NOMES_TABELAS.map((t) => `${t}.csv`), ARQUIVO_MANIFESTO];
  const faltando = arquivos.filter((a) => !fs.existsSync(path.join(saida, a)));
  if (faltando.length) sair(`O gerador não produziu: ${faltando.join(', ')}`);
  const avisos = fs.readdirSync(saida).filter((a) => a.startsWith('_') && a.endsWith('.txt'));
  if (!avisos.length) sair('O gerador não produziu o aviso de dado fictício.');

  const manifesto = interpretarManifesto(fs.readFileSync(path.join(saida, ARQUIVO_MANIFESTO)));

  const destino = absolutoDaRaiz(RAIZ_PROJETO, PASTAS.snapshot);
  fs.mkdirSync(destino, { recursive: true });
  for (const a of [...arquivos, ...avisos]) fs.copyFileSync(path.join(saida, a), path.join(destino, a));

  console.log(`Snapshot atualizado em ${PASTAS.snapshot}, data de corte ${manifesto.dataCorte}.`);
  for (const t of NOMES_TABELAS) console.log(`  ${t}: ${manifesto.linhas[t]} linhas`);
  console.log('Próximo passo: npm run carregar -- --forcar e npm test.');
} finally {
  fs.rmSync(temporaria, { recursive: true, force: true });
}
