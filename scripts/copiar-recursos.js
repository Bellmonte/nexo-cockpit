// npm run copiar-recursos
// Copia as fontes e o Chart.js e monta o sprite de ícones em publico/, a partir das dependências de
// desenvolvimento já instaladas. O resultado fica versionado, para o portal subir só com npm ci e
// npm start; este script só precisa rodar de novo quando uma dessas dependências mudar de versão.
//
//   Inter (variável, subconjunto latino)  -> publico/fontes/inter-var-latin.woff2
//   JetBrains Mono 400 (subconjunto latino) -> publico/fontes/jetbrains-mono-regular-latin.woff2
//   licenças das fontes                     -> publico/fontes/OFL-Inter.txt e OFL-JetBrainsMono.txt
//   ícones do Lucide usados pelo portal     -> publico/img/icones.svg, licença em LICENSE-lucide.txt
//   Chart.js 4, pacote UMD minificado        -> publico/js/vendor/chart.umd.min.js, licença MIT ao lado
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RAIZ_PROJETO } from '../servidor/caminhos.js';

const MODULOS = path.join(RAIZ_PROJETO, 'node_modules');

export const ARQUIVOS = Object.freeze([
  { de: '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', para: 'publico/fontes/inter-var-latin.woff2' },
  {
    de: '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2',
    para: 'publico/fontes/jetbrains-mono-regular-latin.woff2',
  },
  { de: '@fontsource-variable/inter/LICENSE', para: 'publico/fontes/OFL-Inter.txt' },
  { de: '@fontsource/jetbrains-mono/LICENSE', para: 'publico/fontes/OFL-JetBrainsMono.txt' },
  { de: 'lucide-static/LICENSE', para: 'publico/img/LICENSE-lucide.txt' },
  { de: 'chart.js/dist/chart.umd.min.js', para: 'publico/js/vendor/chart.umd.min.js' },
  { de: 'chart.js/LICENSE.md', para: 'publico/js/vendor/LICENSE-chartjs.md' },
]);

// Nome do ícone no portal -> nome do arquivo no Lucide. São os ícones da seção 7 do desenho.
export const ICONES = Object.freeze({
  menu: 'menu',
  fechar: 'x',
  sino: 'bell',
  sair: 'log-out',
  painel: 'layout-dashboard',
  usuarios: 'users',
  conversa: 'message-square',
  atividade: 'activity',
  documento: 'file-text',
  engrenagem: 'settings',
  informacao: 'info',
  alerta: 'triangle-alert',
  erro: 'circle-alert',
  sucesso: 'circle-check',
  carregando: 'loader-circle',
  'polegar-cima': 'thumbs-up',
  'polegar-baixo': 'thumbs-down',
  copiar: 'copy',
  'seta-baixo': 'chevron-down',
  tabela: 'table',
  grafico: 'chart-column',
  enviar: 'send',
  parar: 'circle-stop',
  atualizar: 'refresh-cw',
  microfone: 'mic',
});

export const CAMINHO_SPRITE = 'publico/img/icones.svg';

function versaoDoPacote(nome) {
  return JSON.parse(fs.readFileSync(path.join(MODULOS, nome, 'package.json'), 'utf8')).version;
}

// Desenho interno de um ícone, sem a tag <svg> que o envolve.
function desenhoDoIcone(arquivo) {
  const svg = fs.readFileSync(path.join(MODULOS, 'lucide-static', 'icons', `${arquivo}.svg`), 'utf8');
  const m = /<svg\b[^>]*>([\s\S]*?)<\/svg>/.exec(svg);
  if (!m) throw new Error(`o ícone ${arquivo} do Lucide não tem o formato esperado`);
  return m[1]
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('');
}

export function montarSprite() {
  const versao = versaoDoPacote('lucide-static');
  const simbolos = Object.entries(ICONES)
    .map(
      ([nome, arquivo]) =>
        `  <symbol id="${nome}" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${desenhoDoIcone(arquivo)}</g></symbol>`,
    )
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg">
  <!-- Ícones do Lucide (lucide-static ${versao}), licença ISC, Copyright (c) Lucide Icons and Contributors.
       Parte dos desenhos deriva do Feather, licença MIT, Copyright (c) 2013-present Cole Bemis.
       Texto completo das licenças em /img/LICENSE-lucide.txt. Gerado por scripts/copiar-recursos.js. -->
${simbolos}
</svg>
`;
}

export function copiarRecursos({ raiz = RAIZ_PROJETO } = {}) {
  for (const { de, para } of ARQUIVOS) {
    const destino = path.join(raiz, para);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.copyFileSync(path.join(MODULOS, de), destino);
  }
  fs.writeFileSync(path.join(raiz, CAMINHO_SPRITE), montarSprite());
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    copiarRecursos();
    console.log(`Recursos copiados: ${ARQUIVOS.length} arquivos de fonte, biblioteca e licença, e ${Object.keys(ICONES).length} ícones em ${CAMINHO_SPRITE}.`);
  } catch (erro) {
    console.error(`Não foi possível copiar os recursos: ${erro.message}`);
    console.error('Confira se as dependências de desenvolvimento estão instaladas (npm ci).');
    process.exit(1);
  }
}
