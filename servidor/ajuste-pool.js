// Primeiro módulo carregado pelo servidor (ver servidor/index.js). Cada consulta da base analítica
// ocupa uma thread do pool do libuv pela duração inteira, e a compressão das respostas usa o mesmo
// pool, que tem só 4 threads por padrão. Com 4 consultas pesadas do agente o portal inteiro parava
// (docs/estresse.md, D1). O pool precisa ser ajustado antes do primeiro uso, por isso este módulo vem
// antes de qualquer outro import. Um valor posto pelo ambiente de quem roda é respeitado.
process.env.UV_THREADPOOL_SIZE ??= '16';
