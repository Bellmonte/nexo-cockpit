// Configuração lida do ambiente. O arquivo .env é carregado pelo próprio Node (--env-file-if-exists)
// e o .env.example lista todas as variáveis, sem valor. Os padrões ficam aqui.

const FEED_URL_PADRAO = 'https://raw.githubusercontent.com/Bellmonte/gerador-de-dados/main/dados/comercial/';
const MODOS = new Set(['snapshot', 'feed']);

function texto(env, nome) {
  const valor = env[nome];
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : undefined;
}

function inteiro(env, nome, padrao, { min, max }) {
  const bruto = texto(env, nome);
  if (bruto === undefined) return padrao;
  const n = Number(bruto);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${nome} precisa ser um inteiro entre ${min} e ${max}, e veio "${bruto}".`);
  }
  return n;
}

function horario(env, nome, padrao) {
  const bruto = texto(env, nome) ?? padrao;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(bruto);
  if (!m) throw new Error(`${nome} precisa estar no formato HH:MM, e veio "${bruto}".`);
  return bruto;
}

export function lerConfig(env = process.env) {
  const modo = (texto(env, 'BASE_MODO') ?? 'snapshot').toLowerCase();
  if (!MODOS.has(modo)) {
    throw new Error(`BASE_MODO precisa ser "snapshot" ou "feed", e veio "${modo}".`);
  }

  return Object.freeze({
    porta: inteiro(env, 'PORTA', 3000, { min: 1, max: 65535 }),
    base: Object.freeze({
      modo,
      feedUrl: texto(env, 'FEED_URL') ?? FEED_URL_PADRAO,
      toleranciaUtc: horario(env, 'FEED_TOLERANCIA_UTC', '08:00'),
      intervaloMinutos: inteiro(env, 'FEED_INTERVALO_MINUTOS', 60, { min: 5, max: 1440 }),
    }),
    // O agente ainda está em construção. A chave só é lida aqui e nunca sai do servidor.
    llm: Object.freeze({
      provedor: texto(env, 'LLM_PROVEDOR'),
      modelo: texto(env, 'LLM_MODELO'),
      chaveConfigurada: texto(env, 'LLM_CHAVE') !== undefined,
      baseUrl: texto(env, 'LLM_BASE_URL'),
    }),
  });
}
