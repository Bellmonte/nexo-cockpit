// npm run restaurar-demo
// Volta a demonstração ao estado inicial: os seis usuários fictícios, com os perfis de fábrica e
// todos ativos, nenhuma sessão aberta, o log de acesso vazio e nenhuma notificação nem feedback.
// Pode rodar com o servidor de pé; quem estiver com o portal aberto volta para a entrada no
// próximo clique.
import { PASTAS, RAIZ_PROJETO, absolutoDaRaiz } from '../servidor/caminhos.js';
import { abrirAppDb } from '../servidor/app-db/banco.js';
import { restaurarDemo } from '../servidor/app-db/demo.js';

const db = abrirAppDb(absolutoDaRaiz(RAIZ_PROJETO, PASTAS.appDb));
try {
  const usuarios = restaurarDemo(db);
  console.log('Demonstração restaurada: sessões encerradas, log de acesso, notificações e feedbacks apagados.');
  console.log('Usuários disponíveis:');
  for (const u of usuarios) console.log(`  ${u.nome} (${u.perfil})`);
} finally {
  db.close();
}
