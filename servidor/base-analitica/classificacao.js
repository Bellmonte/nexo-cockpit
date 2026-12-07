// Regras puras da carga e do monitoramento, sem banco, rede nem relógio próprio: tudo o que elas
// precisam chega por parâmetro, e por isso cada uma é testada isolada.

export const RESULTADOS = Object.freeze(['dado_novo', 'sem_alteracao', 'falha']);

// Intervalo de espera antes de repetir uma carga cuja validação divergiu (seção 7 do PRD).
export const REPETICAO_MS = 10 * 60 * 1000;

// Janela em que o gerador publica o feed do dia (06:00 a 06:15 UTC). Verificar nela é pegar
// arquivo pela metade, então a verificação agendada pula para o fim da janela.
const JANELA_PUBLICACAO = Object.freeze({ inicioMin: 6 * 60, fimMin: 6 * 60 + 15 });

// Desfecho de uma execução. Só existe dado novo quando a base foi de fato trocada, e só existe
// "sem alteração" quando o manifesto lido é o mesmo da base em uso. Qualquer outra combinação,
// inclusive a que ninguém previu, é falha.
export function classificarCarga({ erro = null, trocouBase = false, hashNovo = null, hashAtivo = null } = {}) {
  if (erro) return 'falha';
  if (trocouBase === true) return 'dado_novo';
  if (typeof hashNovo === 'string' && hashNovo !== '' && hashNovo === hashAtivo) return 'sem_alteracao';
  return 'falha';
}

// Resultado lido do registro. Execução sem fim está em andamento; com fim e resultado fora da
// lista, conta como falha.
export function resultadoDoRegistro({ fim, resultado }) {
  if (!fim) return 'em_andamento';
  return RESULTADOS.includes(resultado) ? resultado : 'falha';
}

// A divergência entre arquivo e manifesto pode ser o feed no meio de uma publicação, então ela
// ganha uma repetição. A execução que já era a repetição não repete de novo.
export function deveRepetir(desfecho, { eraRepeticao = false } = {}) {
  return !eraRepeticao && desfecho?.resultado === 'falha' && desfecho?.tipoFalha === 'divergencia';
}

function minutosUtc(data) {
  return data.getUTCHours() * 60 + data.getUTCMinutes();
}

// Próxima verificação agendada: o intervalo configurado a partir de agora, empurrado para 06:15 UTC
// se cair dentro da janela de publicação.
export function proximaVerificacao({ agora, intervaloMinutos }) {
  const alvo = new Date(agora.getTime() + intervaloMinutos * 60 * 1000);
  const minutos = minutosUtc(alvo);
  if (minutos >= JANELA_PUBLICACAO.inicioMin && minutos < JANELA_PUBLICACAO.fimMin) {
    alvo.setUTCHours(Math.floor(JANELA_PUBLICACAO.fimMin / 60), JANELA_PUBLICACAO.fimMin % 60, 0, 0);
  }
  return alvo;
}

function diaAnterior(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// Atraso no modo feed (RF-19). Depois da tolerância, a base precisa ter a data de hoje em UTC;
// antes dela, basta a de ontem, porque o dado do dia ainda pode não ter sido publicado.
export function baseAtrasada({ dataCorte, agora, toleranciaUtc }) {
  const [h, m] = toleranciaUtc.split(':').map(Number);
  const hoje = agora.toISOString().slice(0, 10);
  const referencia = minutosUtc(agora) >= h * 60 + m ? hoje : diaAnterior(hoje);
  return dataCorte < referencia;
}

// Situação da base mostrada no selo e no monitoramento, em ordem de prioridade:
//   atualizando             há uma carga rodando e já existe base em uso
//   carregando              há uma carga rodando e ainda não existe base
//   sem_base                nenhuma carga válida até agora
//   offline                 modo feed e a última tentativa não alcançou o feed
//   falha                   a última tentativa falhou por outro motivo; a base anterior segue
//   demonstracao_data_fixa  modo snapshot, que nunca fica atrasado
//   atrasada                modo feed, passou da tolerância e a data de corte ficou para trás
//   em_dia                  modo feed, base com o dado esperado
// "ultima" é a última execução concluída do modo configurado.
export function situacaoDaBase({ modo, ativa, ultima, emAndamento, agora, toleranciaUtc }) {
  if (emAndamento) return ativa ? 'atualizando' : 'carregando';
  if (!ativa) return 'sem_base';
  if (ultima && resultadoDoRegistro(ultima) === 'falha') {
    return modo === 'feed' && ultima.tipo_falha === 'rede' ? 'offline' : 'falha';
  }
  if (modo === 'snapshot') return 'demonstracao_data_fixa';
  if (baseAtrasada({ dataCorte: ativa.data_corte, agora, toleranciaUtc })) return 'atrasada';
  return 'em_dia';
}

// Origem mostrada ao lado da data de corte (RF-10). Quando a última tentativa do modo configurado
// falhou e a base em uso veio desse mesmo modo, os números são da última carga válida. A base de
// reserva do modo offline continua dizendo que veio do snapshot.
export function origemExibida({ modo, ativa, ultima }) {
  if (!ativa) return null;
  if (ultima && resultadoDoRegistro(ultima) === 'falha' && ativa.origem === modo) return 'ultima_carga_valida';
  return ativa.origem;
}
