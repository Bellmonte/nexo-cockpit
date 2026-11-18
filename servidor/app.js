// Montagem da aplicação Express, separada da subida para que os testes usem a mesma montagem.
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import { naoEncontrado, tratarErro } from './middleware/erros.js';
import { rotaSaude } from './rotas/saude.js';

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

export function criarApp({ raiz, appDb, config, carga }) {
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

  app.use('/api', rotaSaude({ appDb, config, carga }));
  app.use('/api', naoEncontrado);

  app.use(
    express.static(path.join(raiz, 'publico'), {
      index: 'index.html',
      setHeaders(res, caminho) {
        if (caminho.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
  app.use(naoEncontrado);
  app.use(tratarErro);
  return app;
}
