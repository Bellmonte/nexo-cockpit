// npm run restaurar-demo
// Volta a demonstração ao estado inicial: os seis usuários fictícios, com os perfis de fábrica e
// todos ativos. Pode rodar com o servidor de pé.
import { PASTAS, RAIZ_PROJETO, absolutoDaRaiz } from '../servidor/caminhos.js';
import { abrirAppDb } from '../servidor/app-db/banco.js';
import { restaurarDemo } from '../servidor/app-db/demo.js';

const db = abrirAppDb(absolutoDaRaiz(RAIZ_PROJETO, PASTAS.appDb));
try {
  const usuarios = restaurarDemo(db);
  console.log('Demonstração restaurada. Usuários disponíveis:');
  for (const u of usuarios) console.log(`  ${u.nome} (${u.perfil})`);
} finally {
  db.close();
}
