// Subida do portal: fixa o diretório de trabalho na raiz do projeto, abre a base da aplicação,
// começa a ouvir e liga o agendador da carga, que roda em segundo plano.
import './ajuste-pool.js';
import { RAIZ_PROJETO } from './caminhos.js';
import { lerConfig } from './config.js';
import { criarApp } from './app.js';
import { criarContexto } from './contexto.js';

process.chdir(RAIZ_PROJETO);

let config;
try {
  config = lerConfig();
} catch (erro) {
  console.error(`[servidor] configuração inválida: ${erro.message}`);
  process.exit(1);
}

const ctx = criarContexto({ raiz: RAIZ_PROJETO, config });
const app = criarApp(ctx);

const servidor = app.listen(config.porta, () => {
  console.log(`[servidor] Nexo em http://localhost:${config.porta} (base em modo ${config.base.modo})`);
  // Recuperação, primeira carga e, no modo feed, a verificação periódica, tudo em segundo plano.
  ctx.agendador.iniciar().catch((erro) => console.error('[servidor] a carga ao subir não terminou:', erro));
});

servidor.on('error', (erro) => {
  if (erro.code === 'EADDRINUSE') {
    console.error(`[servidor] a porta ${config.porta} já está em uso. Defina outra em PORTA no arquivo .env.`);
  } else {
    console.error('[servidor] não foi possível subir:', erro);
  }
  process.exit(1);
});

function encerrar(sinal) {
  console.log(`[servidor] ${sinal} recebido, encerrando`);
  servidor.close(() => {
    ctx.fechar();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', () => encerrar('SIGINT'));
process.on('SIGTERM', () => encerrar('SIGTERM'));
