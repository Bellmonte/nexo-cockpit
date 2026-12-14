// Ditado por voz da tela do agente: a lógica pura do módulo do navegador e a presença do botão e do
// ícone. O reconhecimento em si é do navegador e é conferido no roteiro manual (Chrome e Edge).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { IDIOMA, juntarTexto, mensagemDeErroDeVoz, reconhecimentoDisponivel, transcricaoDoEvento } from '../publico/js/comum/voz.js';

test('o ditado reconhece português do Brasil', () => {
  assert.equal(IDIOMA, 'pt-BR');
});

test('o reconhecimento é achado com e sem prefixo, e falta no navegador que não tem', () => {
  class Padrao {}
  class Webkit {}
  assert.equal(reconhecimentoDisponivel({ SpeechRecognition: Padrao, webkitSpeechRecognition: Webkit }), Padrao);
  assert.equal(reconhecimentoDisponivel({ webkitSpeechRecognition: Webkit }), Webkit);
  assert.equal(reconhecimentoDisponivel({}), null);
});

test('o ditado se junta ao que já estava escrito, com um espaço e dentro do limite', () => {
  assert.equal(juntarTexto('', '  qual a receita  do Sul '), 'qual a receita do Sul');
  assert.equal(juntarTexto('Receita de outubro', 'por região'), 'Receita de outubro por região');
  assert.equal(juntarTexto('Receita  ', ''), 'Receita');
  assert.equal(juntarTexto('abc', 'defgh', 6), 'abc de');
});

test('a transcrição soma as partes do evento na ordem', () => {
  const evento = { results: [[{ transcript: 'qual foi ' }], [{ transcript: 'a receita' }]] };
  assert.equal(transcricaoDoEvento(evento), 'qual foi a receita');
  assert.equal(transcricaoDoEvento({ results: [] }), '');
});

test('cada erro do reconhecimento tem mensagem, e a parada pedida pela tela fica calada', () => {
  assert.match(mensagemDeErroDeVoz('not-allowed'), /microfone/);
  assert.match(mensagemDeErroDeVoz('network'), /internet/);
  assert.match(mensagemDeErroDeVoz('codigo-novo'), /Digite a pergunta/);
  assert.equal(mensagemDeErroDeVoz('aborted'), null);
});

test('a tela traz o botão de ditado escondido até o navegador confirmar suporte, e o sprite tem o ícone', () => {
  const html = fs.readFileSync(new URL('../servidor/paginas/telas/agente.html', import.meta.url), 'utf8');
  assert.match(html, /<button[^>]*id="falar"[^>]*aria-pressed="false"[^>]*aria-label="Ditar a pergunta"[^>]*hidden/);
  const sprite = fs.readFileSync(new URL('../publico/img/icones.svg', import.meta.url), 'utf8');
  assert.match(sprite, /<symbol id="microfone"/);
});
