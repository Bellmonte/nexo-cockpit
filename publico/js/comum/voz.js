// Ditado da pergunta pelo reconhecimento de fala do próprio navegador (Web Speech API), presente no
// Chrome e no Edge. O portal não grava nem envia áudio: o navegador transcreve, e só o texto entra na
// caixa de pergunta, onde a pessoa revisa antes de enviar. No Chrome e no Edge o reconhecimento roda
// no serviço do fabricante do navegador, por isso precisa de internet (ver README, "Ditado por voz").

export const IDIOMA = 'pt-BR';

// Construtor do reconhecimento, ou null quando o navegador não oferece (Firefox, Safari antigo).
export function reconhecimentoDisponivel(janela = globalThis) {
  return janela?.SpeechRecognition ?? janela?.webkitSpeechRecognition ?? null;
}

// Junta o que já estava escrito na caixa com o que foi ditado, com um espaço entre os dois.
export function juntarTexto(base, ditado, limite = Infinity) {
  const antes = (base ?? '').replace(/\s+$/, '');
  const fala = (ditado ?? '').trim().replace(/\s+/g, ' ');
  if (!fala) return antes;
  const junto = antes ? `${antes} ${fala}` : fala;
  return junto.slice(0, limite);
}

// Texto de cada evento de resultado: soma as partes, finais e provisórias, na ordem em que chegaram.
export function transcricaoDoEvento(evento) {
  let texto = '';
  for (let i = 0; i < (evento?.results?.length ?? 0); i += 1) {
    texto += evento.results[i]?.[0]?.transcript ?? '';
  }
  return texto;
}

// Mensagem para cada código de erro do reconhecimento. 'aborted' é a parada pedida pela própria tela.
const ERROS_DE_VOZ = Object.freeze({
  'not-allowed': 'O navegador não liberou o microfone. Libere o acesso no cadeado da barra de endereço e tente de novo.',
  'service-not-allowed': 'O navegador não liberou o reconhecimento de voz nesta página.',
  'audio-capture': 'Nenhum microfone foi encontrado.',
  'no-speech': 'Não deu para ouvir nada. Toque no microfone e fale de novo.',
  network: 'O ditado precisa de internet, porque a transcrição é feita pelo serviço do navegador.',
  'language-not-supported': 'O navegador não reconhece fala em português.',
});

export function mensagemDeErroDeVoz(codigo) {
  if (codigo === 'aborted') return null;
  return ERROS_DE_VOZ[codigo] ?? 'O ditado não funcionou. Digite a pergunta ou tente de novo.';
}
