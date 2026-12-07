// Formatos do português do Brasil (docs/design.md, seção 8). Espaço inseparável depois de "R$" e
// antes da unidade abreviada, e hífen para valor vazio.
const NB = ' ';
const VAZIO = '-';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const inteiro = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const umaCasa = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const centavos = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const casasAutomaticas = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

// Cortes meio passo abaixo da fronteira, para o arredondamento nunca escrever "1.000,0 Mi".
const CORTE_BI = 999_950_000;
const CORTE_MI = 999_999.5;

export function vazio(valor) {
  return valor === null || valor === undefined || valor === '' || Number.isNaN(Number(valor));
}

// "2026-10-31" -> "31/10/2026". A data de corte é só data, sem fuso.
export function formatarData(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : VAZIO;
}

const doisDigitos = (n) => String(n).padStart(2, '0');

// Instante ISO -> "18/11/2026 às 06:12", no fuso deste computador.
export function formatarDataHora(iso) {
  if (!iso) return VAZIO;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return VAZIO;
  return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()} às ${formatarHora(iso)}`;
}

// Instante ISO -> "06:12", no fuso deste computador.
export function formatarHora(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return VAZIO;
  return `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
}

// "2026-10" -> "out/2026" (filtro) ou "out/26" (eixo).
export function formatarMes(anoMes, { curto = false } = {}) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(anoMes ?? ''));
  if (!m) return VAZIO;
  const nome = MESES[Number(m[2]) - 1];
  return `${nome}/${curto ? m[1].slice(2) : m[1]}`;
}

function sinal(numero) {
  return numero < 0 ? '-' : '';
}

// Valor de indicador e rótulo: R$ 1,2 Bi; R$ 104,1 Mi; R$ 339.930.
export function moedaCurta(valor) {
  if (vazio(valor)) return VAZIO;
  const n = Number(valor);
  const a = Math.abs(n);
  if (a >= CORTE_BI) return `${sinal(n)}R$${NB}${umaCasa.format(a / 1e9)}${NB}Bi`;
  if (a >= CORTE_MI) return `${sinal(n)}R$${NB}${umaCasa.format(a / 1e6)}${NB}Mi`;
  return `${sinal(n)}R$${NB}${inteiro.format(Math.round(a))}`;
}

// Tabela, dica e leitor de tela: R$ 104.092.777,27. Recebe o texto exato que vem da API.
export function moedaCompleta(valor) {
  if (vazio(valor)) return VAZIO;
  const n = Number(valor);
  return `${sinal(n)}R$${NB}${centavos.format(Math.abs(n))}`;
}

// Eixo de valor: R$ 3 Mi; R$ 300 Mil; casas automáticas.
export function moedaEixo(valor) {
  const n = Number(valor);
  const a = Math.abs(n);
  if (a === 0) return `R$${NB}0`;
  if (a >= CORTE_BI) return `${sinal(n)}R$${NB}${casasAutomaticas.format(a / 1e9)}${NB}Bi`;
  if (a >= CORTE_MI) return `${sinal(n)}R$${NB}${casasAutomaticas.format(a / 1e6)}${NB}Mi`;
  if (a >= 999.5) return `${sinal(n)}R$${NB}${casasAutomaticas.format(a / 1e3)}${NB}Mil`;
  return `${sinal(n)}R$${NB}${inteiro.format(a)}`;
}

// Quantidade em indicador: cheia abaixo de um milhão, uma casa a partir dele.
export function quantidade(valor, { completa = false } = {}) {
  if (vazio(valor)) return VAZIO;
  const n = Number(valor);
  if (!completa && Math.abs(n) >= CORTE_MI) return `${umaCasa.format(n / 1e6)}${NB}Mi`;
  return inteiro.format(n);
}

// Razão (0,407) -> "40,7%".
export function percentual(razao) {
  if (vazio(razao)) return VAZIO;
  return `${umaCasa.format(Number(razao) * 100)}%`;
}

// Diferença em pontos percentuais com seta e sinal: "▲ +3,1 p.p.", "▼ -2,4 p.p.".
export function pontosPercentuais(diferencaRazao) {
  if (vazio(diferencaRazao)) return { texto: VAZIO, direcao: 'neutra' };
  const pp = Math.round(Number(diferencaRazao) * 1000) / 10;
  if (pp > 0) return { texto: `▲ +${umaCasa.format(pp)} p.p.`, direcao: 'acima' };
  if (pp < 0) return { texto: `▼ -${umaCasa.format(Math.abs(pp))} p.p.`, direcao: 'abaixo' };
  return { texto: `${umaCasa.format(0)} p.p.`, direcao: 'neutra' };
}
