// Montagem da aplicação Express, separada da subida para que os testes usem a mesma montagem.
import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import { servirEstaticos } from './estaticos.js';
import { carregarSessao, protegerApi } from './middleware/acesso.js';
import { naoEncontrado, tratarErro } from './middleware/erros.js';
import { rotaAdministracao } from './rotas/administracao.js';
import { rotaAgente } from './rotas/agente.js';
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

export function criarApp({ appDb, config, carga, agendador, leitor, agente = {} }) {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: DIRETIVAS_CSP },
      // O portal roda em http://localhost; HSTS só faz sentido sob HTTPS.
      strictTransportSecurity: false,
    }),
  );

  // O agente vem antes da compressão: o SSE precisa sair evento a evento, e a compressão seguraria os
  // pedaços. A sessão e a matriz de acesso valem aqui do mesmo jeito que no resto da API, e o que não
  // é rota do agente termina aqui mesmo, com 404.
  app.use(
    '/api/agente',
    carregarSessao({ appDb }),
    protegerApi({ appDb }),
    rotaAgente({ appDb, config, carga, leitor, opcoes: agente }),
    naoEncontrado,
    tratarErro,
  );

  app.use(compression());

  // Arquivos públicos (estilo, fonte, ícone e o script das telas abertas a todos) não dependem de
  // sessão e saem da memória com o hash no nome (servidor/estaticos.js). O código de área restrita não
  // mora em publico/ e sai pela rota de páginas.
  app.use(servirEstaticos());

  app.use(carregarSessao({ appDb }));

  app.use('/api', protegerApi({ appDb }));
  app.use('/api', rotaSaude({ appDb, config, carga }));
  app.use('/api', rotaSessao({ appDb }));
  app.use('/api', rotaPaineis({ leitor, carga }));
  app.use('/api', rotaMonitoramento({ appDb, config, carga, agendador }));
  app.use('/api', rotaNotificacoes({ appDb }));
  app.use('/api', rotaAdministracao({ appDb }));
  app.use('/api', naoEncontrado);

  app.use(rotaPaginas({ appDb }));
  app.use(paginaInexistente);
  app.use(tratarErro);
  return app;
}
