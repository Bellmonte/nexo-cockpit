// Montagem da aplicação Express, separada da subida para que os testes usem a mesma montagem.
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import { carregarSessao, protegerApi } from './middleware/acesso.js';
import { naoEncontrado, tratarErro } from './middleware/erros.js';
import { rotaAdministracao } from './rotas/administracao.js';
import { rotaMonitoramento } from './rotas/monitoramento.js';
import { rotaNotificacoes } from './rotas/notificacoes.js';
import { paginaInexistente, rotaPaginas } from './rotas/paginas.js';
import { rotaPaineis } from './rotas/paineis.js';
import { rotaSaude } from './rotas/saude.js';
import { rotaSessao } from './rotas/sessao.js';

// Nenhuma origem de terceiro: tudo o que o navegador carrega vem do próprio portal.
export const DIRETIVAS_CSP = Object.freeze({
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  connectSrc: ["'self'"],
  frameSrc: ["'none'"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  frameAncestors: ["'none'"],
});

export function criarApp({ raiz, appDb, config, carga, agendador, leitor }) {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: DIRETIVAS_CSP },
      // O portal roda em http://localhost; HSTS só faz sentido sob HTTPS.
      strictTransportSecurity: false,
    }),
  );
  app.use(compression());

  // Arquivos públicos (estilo, fonte, ícone e o script das telas abertas a todos) não dependem de
  // sessão. O código de área restrita não mora em publico/ e sai pela rota de páginas.
  app.use(
    express.static(path.join(raiz, 'publico'), {
      index: false,
      setHeaders(res, caminho) {
        if (caminho.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  app.use(carregarSessao({ appDb }));

  app.use('/api', protegerApi({ appDb }));
  app.use('/api', rotaSaude({ appDb, config, carga }));
  app.use('/api', rotaSessao({ appDb }));
  app.use('/api', rotaPaineis({ leitor, carga }));
  app.use('/api', rotaMonitoramento({ appDb, config, carga, agendador }));
  app.use('/api', rotaNotificacoes({ appDb }));
  app.use('/api', rotaAdministracao({ appDb }));
  app.use('/api', naoEncontrado);

  app.use(rotaPaginas({ appDb, raiz }));
  app.use(paginaInexistente);
  app.use(tratarErro);
  return app;
}
