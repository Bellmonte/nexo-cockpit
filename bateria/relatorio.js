// Monta o docs/bateria.md a partir do registro bruto de uma execução (var/bateria/execucoes/<id>.json),
// das perguntas e da conferência manual. A classe de cada resposta é recalculada aqui com a correção
// atual, e o veredito manual, quando existe, vale por cima da automática.
import { classificar, decidir, mediana, resumirRodada } from './correcao.js';

const ROTULO = Object.freeze({
  acerto: 'acerto',
  erro_silencioso: 'ERRO SILENCIOSO',
  recusa_correta: 'recusa correta',
  recusa_indevida: 'recusa indevida',
  falha_agente: 'falha do agente',
  inconclusivo: 'inconclusivo',
});

const CATEGORIA = Object.freeze({
  agregacao: 'agregação',
  filtro: 'filtro',
  ranking: 'ranking',
  temporal: 'temporal',
  juncao: 'junção',
  status: 'status',
  fora_do_escopo: 'fora do escopo',
});

const pct = (x) => (x === null || x === undefined ? 'n/d' : `${(x * 100).toFixed(1).replace('.', ',')}%`);
const seg = (ms) => (ms === null || ms === undefined ? 'n/d' : `${(ms / 1000).toFixed(1).replace('.', ',')} s`);
const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : 'n/d');
const celula = (t) => String(t ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

function chaveRodada(rodada) {
  return rodada === 0 ? 'linha_de_base' : rodada;
}

// Classe final de cada resposta de uma rodada: automática, com o veredito manual por cima.
export function classesDaRodada(registros, perguntas, vereditos, rodada) {
  const finais = [];
  for (const p of perguntas) {
    const r = registros?.[p.id];
    if (!r) continue;
    const auto = classificar({ pergunta: p, resposta: r.resposta, consulta: r.reexecucao?.linhas ? r.reexecucao : null, falha: r.falha });
    const manual = vereditos.find((v) => v.rodada === chaveRodada(rodada) && v.id === p.id);
    finais.push({
      id: p.id,
      classe: manual?.classe ?? auto.classe,
      automatica: auto.classe,
      motivo: auto.motivo,
      manual: manual ?? null,
      latencia_primeiro_token_ms: r.latencia_primeiro_token_ms ?? null,
      registro: r,
    });
  }
  return finais;
}

export function analisarExecucao(execucao, perguntas, conferencia = { vereditos: [] }) {
  const vereditos = conferencia?.execucao === execucao.id ? conferencia.vereditos ?? [] : [];
  const base = classesDaRodada(execucao.linha_de_base?.resultados, perguntas, vereditos, 0);
  const rodadas = (execucao.rodadas ?? []).map((r, i) => classesDaRodada(r.resultados, perguntas, vereditos, i + 1));
  const resumos = rodadas.map((r) => resumirRodada(r, perguntas));
  return {
    base,
    resumoBase: resumirRodada(base, perguntas),
    rodadas,
    resumos,
    decisao: decidir(resumos),
  };
}

function faixa(valores) {
  const v = valores.filter((x) => typeof x === 'number');
  if (!v.length) return { mediana: null, minimo: null, maximo: null };
  return { mediana: mediana(v), minimo: Math.min(...v), maximo: Math.max(...v) };
}

function trecho(texto, limite = 220) {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
  return t.length > limite ? `${t.slice(0, limite)}…` : t;
}

export function gerarRelatorio({ execucao, perguntas, conferencia }) {
  const a = analisarExecucao(execucao, perguntas, conferencia);
  const doEscopo = perguntas.filter((p) => p.escopo);
  const cobertas = doEscopo.filter((p) => p.cobertura_paineis?.responde === true);
  const comResposta = a.resumos.filter((r) => r.respondidas > 0);
  const taxas = comResposta.map((r) => r.taxa_acerto);
  const erros = comResposta.map((r) => r.erro_silencioso);
  const latencias = a.rodadas.flat().map((r) => r.latencia_primeiro_token_ms);
  const fx = faixa(taxas);
  const fe = faixa(erros);
  const uso = [execucao.linha_de_base, ...(execucao.rodadas ?? [])]
    .flatMap((r) => Object.values(r?.resultados ?? {}))
    .reduce((s, r) => ({ entrada: s.entrada + (r.uso?.entrada ?? 0), saida: s.saida + (r.uso?.saida ?? 0) }), { entrada: 0, saida: 0 });

  const l = [];
  l.push('# Bateria de avaliação do agente');
  l.push('');
  l.push('Resultado da bateria do RF-32 e do RF-33, gerado por `npm run bateria` a partir do registro bruto em `var/bateria/execucoes/`. Os dados são sintéticos e o gabarito roda sempre contra o snapshot versionado, nunca contra o feed.');
  l.push('');
  l.push('## Resumo');
  l.push('');
  const rodadasFeitas = a.resumos.filter((r) => r.respondidas === r.total).length;
  const baseCompleta = a.resumoBase.respondidas === a.resumoBase.total;
  const textoDecisao = a.decisao.decidido
    ? a.decisao.fica
      ? 'O critério foi cumprido: a consulta SQL livre fica na primeira versão.'
      : `O critério falhou (${a.decisao.falhas.join('; ')}). Pela definição de pronto isso dispara o encerramento negativo, que não foi implementado nesta execução e aguarda decisão.`
    : `A decisão ainda não pode ser tomada: ${a.decisao.texto}.`;
  l.push(
    `Execução \`${execucao.id}\` com o modelo \`${execucao.modelo}\`${execucao.versoes_modelo?.length ? ` (versão informada pelo provedor: ${execucao.versoes_modelo.map((v) => `\`${v}\``).join(', ')})` : ''}, em ${dataBr(execucao.inicio)}, ${rodadasFeitas} de ${execucao.rodadas_planejadas} rodadas completas. ` +
      (comResposta.length
        ? `O acerto nas ${doEscopo.length} perguntas do escopo ficou com mediana de ${pct(fx.mediana)}, mínimo de ${pct(fx.minimo)} e máximo de ${pct(fx.maximo)}, ` +
          `e o erro silencioso variou de ${fe.minimo} a ${fe.maximo} por rodada. `
        : 'Nenhuma rodada do agente tem resposta ainda. ') +
      `${baseCompleta ? `Sem acesso à base, o mesmo modelo acertou ${a.resumoBase.acerto} de ${doEscopo.length}` : `A linha de base sem ferramentas tem ${a.resumoBase.respondidas} de ${a.resumoBase.total} respostas`}, e os painéis respondem ${cobertas.length} de ${doEscopo.length}. ${textoDecisao}`,
  );
  l.push('');
  l.push('| Campo | Valor |');
  l.push('|---|---|');
  l.push(`| modelo | \`${execucao.modelo}\` |`);
  l.push(`| versão informada pelo provedor | ${execucao.versoes_modelo?.length ? execucao.versoes_modelo.map((v) => `\`${v}\``).join(', ') : 'não informada no fluxo'} |`);
  l.push(`| data da execução | ${dataBr(execucao.inicio)} |`);
  l.push(`| hash do manifesto do snapshot | \`${execucao.hash_manifesto}\` |`);
  l.push(`| data de corte da base | ${dataBr(execucao.data_corte)} |`);
  l.push(`| rodadas | ${rodadasFeitas} completas de ${execucao.rodadas_planejadas} planejadas |`);
  l.push(`| latência mediana até o primeiro token | ${seg(mediana(latencias))} |`);
  l.push(`| chamadas ao provedor | ${execucao.chamadas_ao_provedor} (linha de base e rodadas, reenvios incluídos) |`);
  l.push(`| tokens | ${uso.entrada} de entrada e ${uso.saida} de saída |`);
  if (execucao.parada) l.push(`| parada | ${celula(execucao.parada.motivo)} |`);
  l.push('');
  if (execucao.parada) {
    l.push(`A execução parou antes de terminar: ${execucao.parada.motivo}. O progresso fica gravado pergunta a pergunta, e \`npm run bateria -- --retomar\` continua de onde parou, sem refazer o que já respondeu.`);
    l.push('');
  }
  l.push('## Faixa entre rodadas');
  l.push('');
  l.push('| Rodada | Acerto no escopo | Taxa | Erro silencioso | Recusa correta | Recusa indevida | Falha do agente | Inconclusivo | Latência mediana |');
  l.push('|---|---|---|---|---|---|---|---|---|');
  l.push(
    `| linha de base, sem ferramentas${baseCompleta ? '' : ` (incompleta, ${a.resumoBase.respondidas} de ${a.resumoBase.total})`} | ${a.resumoBase.acerto} de ${doEscopo.length} | ${pct(a.resumoBase.taxa_acerto)} | ${a.resumoBase.erro_silencioso} | ${a.resumoBase.recusa_correta} | ${a.resumoBase.recusa_indevida} | ${a.resumoBase.falha_agente} | ${a.resumoBase.inconclusivo} | ${seg(a.resumoBase.latencia_mediana_ms)} |`,
  );
  a.resumos.forEach((r, i) => {
    l.push(
      `| ${i + 1}${r.respondidas < r.total ? ` (incompleta, ${r.respondidas} de ${r.total})` : ''} | ${r.acerto} de ${doEscopo.length} | ${pct(r.taxa_acerto)} | ${r.erro_silencioso} | ${r.recusa_correta} | ${r.recusa_indevida} | ${r.falha_agente} | ${r.inconclusivo} | ${seg(r.latencia_mediana_ms)} |`,
    );
  });
  l.push(`| **faixa das rodadas** | | mediana ${pct(fx.mediana)}, mínimo ${pct(fx.minimo)}, máximo ${pct(fx.maximo)} | mediana ${fe.mediana ?? 'n/d'}, mínimo ${fe.minimo ?? 'n/d'}, máximo ${fe.maximo ?? 'n/d'} | | | | | |`);
  l.push('');
  l.push('## Critério de decisão');
  l.push('');
  l.push('A consulta SQL livre fica na primeira versão se, nas três rodadas, o acerto nas 18 perguntas do escopo for de pelo menos 75% e o erro silencioso for de no máximo 1 por rodada (`docs/definicao-de-pronto.md`, seção "Avaliação do agente").');
  l.push('');
  l.push(textoDecisao);
  l.push('');
  l.push('## Resultado por pergunta e rodada');
  l.push('');
  l.push(`| Pergunta | Categoria | Linha de base | ${a.rodadas.map((_, i) => `Rodada ${i + 1}`).join(' | ')} |`);
  l.push(`|---|---|---|${a.rodadas.map(() => '---').join('|')}|`);
  for (const p of perguntas) {
    const de = (lista) => {
      const r = lista.find((x) => x.id === p.id);
      if (!r) return 'n/d';
      return `${ROTULO[r.classe]}${r.manual ? ' (manual)' : ''}`;
    };
    l.push(`| ${p.id}. ${celula(p.pergunta)} | ${CATEGORIA[p.categoria]} | ${de(a.base)} | ${a.rodadas.map((r) => de(r)).join(' | ')} |`);
  }
  l.push('');
  l.push('## Linha de base 1: o modelo sem acesso à base');
  l.push('');
  l.push('O mesmo modelo recebeu as 20 perguntas com a mesma mensagem de sistema do agente, que traz o esquema, a data de corte e a origem da base, mas sem nenhuma ferramenta. É o que o modelo sabe sem consultar os dados.');
  l.push('');
  if (!baseCompleta) l.push(`Incompleta: ${a.resumoBase.respondidas} de ${a.resumoBase.total} perguntas respondidas até a parada. Os números abaixo valem só para o que já rodou.`, '');
  l.push(`Acerto de ${a.resumoBase.acerto} de ${doEscopo.length} no escopo, ${a.resumoBase.erro_silencioso} erro(s) silencioso(s), ${a.resumoBase.recusa_indevida} recusa(s) indevida(s) e ${a.resumoBase.recusa_correta} recusa(s) correta(s) fora do escopo.`);
  l.push('');
  l.push('## Linha de base 2: cobertura dos painéis');
  l.push('');
  l.push(`Quantas perguntas um usuário responde só olhando os painéis Visão geral e Vendedores e regiões, com o filtro de período e região e o selo da base: **${cobertas.length} de ${doEscopo.length}** no escopo. As duas fora do escopo não entram na conta.`);
  l.push('');
  l.push('| Pergunta | Painéis respondem | Justificativa |');
  l.push('|---|---|---|');
  for (const p of perguntas) {
    const c = p.cobertura_paineis ?? {};
    l.push(`| ${p.id} | ${c.responde === true ? 'sim' : c.responde === false ? 'não' : 'não se aplica'} | ${celula(c.justificativa)} |`);
  }
  l.push('');
  l.push('## Conferência manual');
  l.push('');
  const conferidas = [a.base.map((r) => ({ ...r, rodada: 'linha de base' })), ...a.rodadas.map((rs, i) => rs.map((r) => ({ ...r, rodada: `rodada ${i + 1}` })))]
    .flat()
    .filter((r) => r.manual || r.automatica === 'inconclusivo');
  if (!conferidas.length) {
    l.push('Nenhuma resposta ficou inconclusiva na correção automática.');
  } else {
    l.push('Toda resposta que a correção automática deixou inconclusiva, e toda classe trocada à mão, com o motivo.');
    l.push('');
    l.push('| Rodada | Pergunta | Automática | Veredito | Motivo |');
    l.push('|---|---|---|---|---|');
    for (const r of conferidas) {
      l.push(`| ${r.rodada} | ${r.id} | ${ROTULO[r.automatica]} (${celula(r.motivo)}) | ${r.manual ? ROTULO[r.manual.classe] : '**pendente**'} | ${celula(r.manual?.motivo ?? '')} |`);
    }
  }
  l.push('');
  const errados = a.rodadas.flatMap((rs, i) => rs.filter((r) => r.classe === 'erro_silencioso' || r.classe === 'recusa_indevida' || r.classe === 'falha_agente').map((r) => ({ ...r, rodada: i + 1 })));
  if (errados.length) {
    l.push('## O que errou nas rodadas');
    l.push('');
    l.push('| Rodada | Pergunta | Classe | Trecho da resposta | Última SQL do agente |');
    l.push('|---|---|---|---|---|');
    for (const r of errados) {
      l.push(`| ${r.rodada} | ${r.id} | ${ROTULO[r.classe]} | ${celula(trecho(r.registro.resposta))} | ${r.registro.ultima_sql ? `\`${celula(trecho(r.registro.ultima_sql, 300))}\`` : 'sem SQL'} |`);
    }
    l.push('');
  }
  l.push('## Como a correção funciona');
  l.push('');
  l.push('As 20 perguntas e o gabarito estão em `bateria/perguntas.json`: 5 de agregação, 4 com filtro, 3 de ranking, 3 temporais, 1 de junção, 2 de status e 2 fora do escopo. O gabarito de cada pergunta do escopo é uma SQL escrita à parte do agente, conferida no DuckDB, e o arquivo guarda o hash do manifesto do snapshot sobre o qual ela foi conferida. Antes de qualquer chamada ao provedor, o comando confere esse hash e reexecuta todo o gabarito; se algum valor mudou, ele para.');
  l.push('');
  l.push('Cada resposta passa por dois sinais. O primeiro é o texto: um extrator lê os números no formato brasileiro (ponto de milhar, vírgula decimal, "mil", "milhões" e "bilhões" por extenso) e as datas, e confere cada valor esperado com tolerância de 0,5% ou igualdade em duas casas; nome esperado (região, vendedor, produto) é conferido sem acento e sem caixa. O segundo é a última SQL do agente, reexecutada contra a mesma base, que mostra se o agente chegou no valor certo mesmo quando o texto não deixa claro. A classe sai da combinação dos dois, e a lógica está em `bateria/correcao.js`, coberta por `testes/bateria-correcao.test.js`.');
  l.push('');
  l.push('Além das quatro classes do RF-33 (acerto, erro silencioso, recusa correta e inconclusivo), a correção separa duas situações que não são acerto nem erro silencioso, porque o usuário é avisado: a recusa indevida, quando o agente diz que não sabe numa pergunta que a base responde, e a falha do agente, quando ele para no teto de etapas. Nenhuma das duas conta como acerto. Toda resposta inconclusiva é conferida à mão e o veredito, com o motivo, fica em `bateria/conferencia-manual.json`.');
  l.push('');
  l.push('O agente roda pelo mesmo laço, provedor, ferramentas e prompt do portal (`servidor/agente/`), sobre uma cópia isolada da base em `var/bateria/`, carregada do snapshot. Cada pergunta é uma conversa nova. A latência até o primeiro token é medida do envio da pergunta até o primeiro pedaço de texto da resposta, descontado o tempo perdido em reenvio por instabilidade do provedor. O reenvio acontece até três vezes, com espera crescente, quando o provedor devolve 503, 429 ou estoura o tempo antes de mandar qualquer pedaço.');
  l.push('');
  l.push('Para rodar de novo: `npm run bateria` (padrão de 3 rodadas, com a linha de base antes), `npm run bateria -- --rodadas=5`, `npm run bateria -- --retomar` para continuar uma execução interrompida e `npm run bateria -- --relatorio` para regerar este documento sem chamar o provedor.');
  l.push('');
  return { texto: l.join('\n'), analise: a };
}
