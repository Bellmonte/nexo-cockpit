// Fim da cadeia: rota de API inexistente responde 404 em JSON, e erro não tratado vira 500 com
// mensagem genérica para o usuário e o detalhe só no log do servidor.

export function naoEncontrado(req, res) {
  res.status(404).json({ erro: 'Recurso não encontrado.' });
}

// O Express reconhece o tratador de erro pelos quatro parâmetros, por isso o último fica declarado.
export function tratarErro(erro, req, res, _next) {
  console.error(`[servidor] erro em ${req.method} ${req.path}:`, erro);
  if (res.headersSent) return;
  res.status(500).json({ erro: 'Não foi possível concluir a operação. Tente de novo em instantes.' });
}
