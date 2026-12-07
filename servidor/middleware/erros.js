// Fim da cadeia: rota de API inexistente responde 404 em JSON, e erro não tratado vira 500 com
// mensagem genérica para o usuário e o detalhe só no log do servidor.

export function naoEncontrado(req, res) {
  res.status(404).json({ erro: 'Recurso não encontrado.' });
}

// O Express reconhece o tratador de erro pelos quatro parâmetros, por isso o último fica declarado.
export function tratarErro(erro, req, res, _next) {
  if (res.headersSent) return;
  // Pedido malformado (JSON ilegível, corpo grande demais) é erro de quem pediu, e não do servidor.
  const status = Number(erro?.status ?? erro?.statusCode);
  if (erro?.expose === true && status >= 400 && status < 500) {
    res.status(status).json({ erro: 'O pedido não pôde ser lido. Recarregue a página e tente de novo.' });
    return;
  }
  console.error(`[servidor] erro em ${req.method} ${req.path}:`, erro);
  res.status(500).json({ erro: 'Não foi possível concluir a operação. Tente de novo em instantes.' });
}
