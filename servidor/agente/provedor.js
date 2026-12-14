// Interface de provedor do agente. O laço (laco.js) só conhece esta interface:
//
//   provedor.modelo                      nome do modelo, vindo de LLM_MODELO
//   provedor.transmitir({ mensagens, ferramentas, sinal })
//     gerador assíncrono de eventos { tipo: 'texto', texto }, { tipo: 'ferramentas', chamadas } e
//     { tipo: 'uso', entrada, saida }, ou erro ErroDoProvedor com a classe.
//
// Na v1 existe um adaptador só, o compatível com a API de chat da OpenAI, pelo SDK oficial `openai`
// com o endereço de LLM_BASE_URL. Ele serve qualquer provedor que fale esse formato. Nenhum provedor
// nem modelo fica fixo no código.
import OpenAI from 'openai';

// RNF-13: 10 s para o provedor começar a responder, 30 s sem nenhum pedaço novo e 120 s no total.
export const TEMPOS_DO_PROVEDOR = Object.freeze({ conectarMs: 10_000, silencioMs: 30_000, totalMs: 120_000 });

export const MENSAGENS_DE_ERRO = Object.freeze({
  limite: 'O provedor do modelo recusou a pergunta por limite de uso. Espere um pouco e envie de novo.',
  chave: 'O provedor do modelo recusou a chave configurada no servidor. Quem administra o portal precisa conferir LLM_CHAVE.',
  tempo: 'O modelo demorou demais para responder. Envie a pergunta de novo.',
  instabilidade: 'O provedor do modelo está instável ou fora do ar agora. Tente de novo em alguns minutos.',
  configuracao: 'O provedor do modelo não aceitou o pedido. Quem administra o portal precisa conferir LLM_MODELO e LLM_BASE_URL.',
});

export class ErroDoProvedor extends Error {
  constructor(classe, { status } = {}) {
    super(MENSAGENS_DE_ERRO[classe]);
    this.name = 'ErroDoProvedor';
    this.classe = classe;
    this.status = status ?? null;
  }
}

// Classe do erro, sem levar adiante a mensagem do SDK, que pode trazer endereço ou corpo do provedor.
export function classificarErro(erro, motivoDoCorte) {
  if (erro instanceof ErroDoProvedor) return erro;
  if (motivoDoCorte === 'tempo' || erro instanceof OpenAI.APIConnectionTimeoutError) return new ErroDoProvedor('tempo');
  const status = Number.isInteger(erro?.status) ? erro.status : undefined;
  if (erro instanceof OpenAI.RateLimitError || status === 429) return new ErroDoProvedor('limite', { status });
  if (erro instanceof OpenAI.AuthenticationError || erro instanceof OpenAI.PermissionDeniedError || status === 401 || status === 403) {
    return new ErroDoProvedor('chave', { status });
  }
  if (status === 400 || status === 404 || status === 422) return new ErroDoProvedor('configuracao', { status });
  return new ErroDoProvedor('instabilidade', { status });
}

// Junta os pedaços de chamada de ferramenta, que chegam por índice: o primeiro traz id e nome, os
// seguintes, pedaços dos argumentos. Há provedor que manda tudo num pedaço só. O campo extra_content
// é guardado como veio e devolvido no turno seguinte: o Gemini põe ali a assinatura de raciocínio
// (thought_signature) e recusa com 400 a chamada de ferramenta que volta sem ela.
function acumularChamadas(acumuladas, pedacos) {
  for (const p of pedacos ?? []) {
    const i = Number.isInteger(p.index) ? p.index : acumuladas.length;
    const atual = (acumuladas[i] ??= { id: null, nome: '', argumentos: '', extra: null });
    if (p.id) atual.id = p.id;
    if (p.extra_content && typeof p.extra_content === 'object') atual.extra = p.extra_content;
    if (p.function?.name) atual.nome += p.function.name;
    if (p.function?.arguments) atual.argumentos += p.function.arguments;
  }
}

export function criarProvedorCompativel(llm, { fetch, tempos = TEMPOS_DO_PROVEDOR } = {}) {
  if (!llm?.configurado) throw new Error('o agente não está configurado');
  const cliente = new OpenAI({
    apiKey: llm.chave,
    baseURL: llm.baseUrl,
    // Tudo explícito: sem isso o SDK completaria com OPENAI_ORG_ID, OPENAI_PROJECT_ID e outras variáveis
    // da máquina, e mandaria esses valores para o provedor de LLM_BASE_URL.
    adminAPIKey: null,
    organization: null,
    project: null,
    webhookSecret: null,
    // O portal decide quando reenviar: o usuário vê a mensagem e reenvia (RF-29).
    maxRetries: 0,
    timeout: tempos.totalMs,
    // O SDK não registra nada; o que vai para o log é decidido aqui, sem chave nem endereço.
    logLevel: 'off',
    ...(fetch ? { fetch } : {}),
  });

  return {
    modelo: llm.modelo,
    async *transmitir({ mensagens, ferramentas, sinal }) {
      const controle = new AbortController();
      let motivoDoCorte = null;
      const cortar = (motivo) => {
        motivoDoCorte ??= motivo;
        controle.abort();
      };
      const aoCancelar = () => cortar('cancelado');
      if (sinal?.aborted) aoCancelar();
      sinal?.addEventListener('abort', aoCancelar, { once: true });
      const total = setTimeout(() => cortar('tempo'), tempos.totalMs);
      let silencio = setTimeout(() => cortar('tempo'), tempos.conectarMs);
      const rearmar = () => {
        clearTimeout(silencio);
        silencio = setTimeout(() => cortar('tempo'), tempos.silencioMs);
      };

      const chamadas = [];
      try {
        const fluxo = await cliente.chat.completions.create(
          {
            model: llm.modelo,
            messages: mensagens,
            ...(ferramentas?.length ? { tools: ferramentas } : {}),
            stream: true,
            stream_options: { include_usage: true },
          },
          { signal: controle.signal },
        );
        rearmar();
        for await (const pedaco of fluxo) {
          rearmar();
          if (pedaco.usage) {
            yield { tipo: 'uso', entrada: pedaco.usage.prompt_tokens ?? 0, saida: pedaco.usage.completion_tokens ?? 0 };
          }
          const delta = pedaco.choices?.[0]?.delta;
          if (!delta) continue;
          if (typeof delta.content === 'string' && delta.content) yield { tipo: 'texto', texto: delta.content };
          if (delta.tool_calls) acumularChamadas(chamadas, delta.tool_calls);
        }
      } catch (erro) {
        if (motivoDoCorte === 'cancelado') return;
        throw classificarErro(erro, motivoDoCorte);
      } finally {
        clearTimeout(total);
        clearTimeout(silencio);
        sinal?.removeEventListener('abort', aoCancelar);
      }
      if (motivoDoCorte === 'cancelado') return;
      // O SDK encerra o fluxo em silêncio quando o pedido é abortado no meio; o corte por tempo vira erro.
      if (motivoDoCorte === 'tempo') throw new ErroDoProvedor('tempo');
      const validas = chamadas.filter((c) => c && c.nome);
      if (validas.length) {
        yield {
          tipo: 'ferramentas',
          chamadas: validas.map((c, i) => ({
            id: c.id ?? `chamada-${i + 1}`,
            nome: c.nome,
            argumentos: c.argumentos,
            ...(c.extra ? { extra: c.extra } : {}),
          })),
        };
      }
    },
  };
}

// Ponto único de criação: na v1 só existe o adaptador compatível com a API da OpenAI.
export function criarProvedor(llm, opcoes) {
  return criarProvedorCompativel(llm, opcoes);
}
