// Memória do agente por sessão (RF-30): o histórico recente da conversa, que volta ao modelo, e o
// registro de cada resposta, que o voto do bloco 8 busca pelo identificador. Fica só em memória e
// some com a sessão: a chave é o hash do identificador da sessão, que expira em 12 horas, e o servidor
// reiniciado começa do zero.
import { createHash, randomUUID } from 'node:crypto';

export const LIMITES_DA_MEMORIA = Object.freeze({
  turnos: 6,
  caracteresPorResposta: 4000,
  respostas: 50,
  validadeMs: 12 * 60 * 60 * 1000,
});

function chaveDaSessao(identificador) {
  return createHash('sha256').update(String(identificador)).digest('hex');
}

export function criarMemoriaDoAgente({ limites = LIMITES_DA_MEMORIA, agora = () => Date.now() } = {}) {
  const conversas = new Map();

  function podar() {
    const limite = agora() - limites.validadeMs;
    for (const [chave, c] of conversas) if (c.usadaEm < limite && !c.emAndamento) conversas.delete(chave);
  }

  function conversa(identificador) {
    podar();
    const chave = chaveDaSessao(identificador);
    let c = conversas.get(chave);
    if (!c) {
      c = { turnos: [], respostas: new Map(), emAndamento: false, usadaEm: agora() };
      conversas.set(chave, c);
    }
    c.usadaEm = agora();
    return c;
  }

  return {
    // Uma pergunta por vez em cada sessão: o histórico não se embaralha com um toque duplo.
    comecar(identificador) {
      const c = conversa(identificador);
      if (c.emAndamento) return false;
      c.emAndamento = true;
      return true;
    },
    terminar(identificador) {
      const c = conversa(identificador);
      c.emAndamento = false;
    },
    // Os últimos turnos, já truncados, no formato de mensagem do provedor.
    historico(identificador) {
      return conversa(identificador).turnos.flatMap((t) => [
        { role: 'user', content: t.pergunta },
        { role: 'assistant', content: t.resposta },
      ]);
    },
    guardar(identificador, { pergunta, resposta, sql, modelo }) {
      const c = conversa(identificador);
      const id = randomUUID();
      const registro = Object.freeze({ id, pergunta, resposta, sql: sql ?? null, modelo, momento: new Date(agora()).toISOString() });
      c.respostas.set(id, registro);
      while (c.respostas.size > limites.respostas) c.respostas.delete(c.respostas.keys().next().value);
      const textoCurto = resposta.length > limites.caracteresPorResposta ? `${resposta.slice(0, limites.caracteresPorResposta)} [resposta cortada]` : resposta;
      c.turnos.push({ pergunta, resposta: textoCurto || '(sem texto)' });
      while (c.turnos.length > limites.turnos) c.turnos.shift();
      return registro;
    },
    // Para o voto: a resposta só é encontrada na mesma sessão que a gerou.
    buscar(identificador, respostaId) {
      return conversas.get(chaveDaSessao(identificador))?.respostas.get(respostaId) ?? null;
    },
    tamanho: () => conversas.size,
  };
}
