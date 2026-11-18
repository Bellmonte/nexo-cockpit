// npm run carregar [-- --forcar]
// Roda uma carga da base analítica pelo modo configurado em BASE_MODO e mostra o desfecho.
// Com --forcar, recarrega mesmo quando o manifesto é o mesmo da base em uso.
import { RAIZ_PROJETO } from '../servidor/caminhos.js';
import { lerConfig } from '../servidor/config.js';
import { criarContexto } from '../servidor/contexto.js';

process.chdir(RAIZ_PROJETO);

const forcar = process.argv.includes('--forcar');
const ctx = criarContexto({ raiz: RAIZ_PROJETO, config: lerConfig() });
try {
  await ctx.carga.recuperar();
  const r = await ctx.carga.executar({ gatilho: 'comando', forcar });
  const textos = { dado_novo: 'dado novo carregado', sem_alteracao: 'sem alteração', falha: 'falha' };
  console.log(`Resultado: ${textos[r.resultado]}`);
  if (r.dataCorte) console.log(`Data de corte: ${r.dataCorte}`);
  if (r.arquivo) console.log(`Arquivo em uso: ${r.arquivo}`);
  if (r.motivo) console.log(`Motivo: ${r.motivo}`);
  process.exitCode = r.resultado === 'falha' ? 1 : 0;
} finally {
  ctx.fechar();
}
