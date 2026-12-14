# Estresse e varredura funcional

Este documento registra o teste de estresse e a varredura funcional do portal, com o que foi
executado, os números de cada rota, o que passou, o que falhou e o defeito encontrado. O Nexo está
na etapa 1 da régua de negócio, que é o entregável rodando na máquina de quem usa, e os limites
abaixo foram escolhidos com essa etapa em mente. Onde o achado pesa mais na etapa 2, a solução
hospedada, isso fica dito.

**Veredito depois da correção: passa.** A primeira rodada oficial reprovou por um defeito de
capacidade (D1, seção 6): poucas consultas pesadas do agente ao mesmo tempo ocupavam todas as threads
do pool do libuv e paravam, pela duração da consulta, toda resposta que passa pela compressão ou pelo
DuckDB. A correção da seção 10 entrou no mesmo dia, e a nova rodada passou em todos os limites. As
seções 4 a 6 guardam os números da primeira rodada, que mostram o defeito; a seção 10 traz os de
depois.

## 1. Condição da medição

| Item | Valor |
|---|---|
| data | 14-12-2026 |
| máquina | Windows 11 Pro 10.0.22621, Intel Core i5-14400F com 16 núcleos lógicos, 15,8 GB de memória |
| versões | Node 24.15.0, DuckDB pela `@duckdb/node-api` 1.4.5-r.1 |
| portal | processo filho com `servidor/app.js` e `servidor/contexto.js`, base de demonstração copiada para uma pasta temporária do sistema, modo `snapshot`, sem tocar em `var/` nem no portal de demonstração aberto na porta 3100 |
| agente | apontado para um modelo falso local em 127.0.0.1, no formato da API de chat da OpenAI, subido pelo próprio script; nenhum provedor real foi chamado e o `.env` do repositório não foi lido |
| clientes | 20 sessões, distribuídas entre gestor, analista e administrador, sem pausa entre pedidos |
| duração | 30 s de estresse misto (37,2 s medidos, porque a fase espera as perguntas em curso terminarem) |
| cargas | uma carga forçada a cada 10 s durante o estresse, com troca real do arquivo analítico |

O modelo falso responde em milissegundos. Por isso o estresse mede o servidor do portal e não a
demora de um modelo de verdade, e a seção 8 volta a esse ponto.

## 2. Como repetir

```bash
npm run estresse                       # varredura e estresse, com os padrões abaixo
npm run estresse -- --so-varredura     # só a varredura funcional
npm run estresse -- --sem-varredura --clientes 40 --duracao 60
npm run estresse -- --endereco http://127.0.0.1:3000   # mede um portal já de pé, sem agente
```

| Opção | Padrão | O que faz |
|---|---|---|
| `--clientes N` | 20 | sessões simultâneas no estresse misto |
| `--duracao S` | 30 | segundos de estresse misto |
| `--intervalo-carga S` | 10 | carga forçada a cada S segundos; 0 desliga |
| `--endereco URL` | nenhum | mede um portal de pé; deixa de fora o agente, a carga, a criação de usuário, a memória, as fases C a E e a varredura, porque o portal alheio pode estar ligado a um provedor real ou ao feed |
| `--json ARQUIVO` | nenhum | grava o resultado completo em JSON |
| `--uv-threadpool N` | nenhum | diagnóstico: sobe o portal filho com `UV_THREADPOOL_SIZE=N` |

O script sai com código 1 quando qualquer limite falha. Contra um portal alheio, a entrada e as
páginas ainda gravam sessão e log de acesso nele, e na demonstração isso se desfaz com
`npm run restaurar-demo`.

## 3. Limites de aprovação

Os limites foram escritos antes da primeira rodada. Onde o PRD tem número, o limite é o do PRD.

| Limite | Valor | De onde vem |
|---|---|---|
| p95 do endpoint de painel sem concorrência, em 50 pedidos | 500 ms | RNF-01, literal |
| p95 do endpoint de painel sob estresse | 2.000 ms | RNF-01 pede o painel completo em até 2 s; acima disso a tela já passa do aceito, com qualquer carga |
| p95 de página HTML e de API leve sob estresse | 1.000 ms | não consultam a base analítica; 1 s é folga larga |
| p95 do primeiro evento do agente | 1.000 ms | RNF-14, indicador em até 1 s |
| respostas 5xx, falhas de rede e status fora do esperado | zero | cada pedido declara o status que espera, inclusive 400, 403, 409 e 304 |
| total da Visão geral sem filtro | igual ao manifesto em toda leitura | a troca de base não pode servir número de outra carga nem pela metade |
| fluxo do agente aceito | sempre termina em `fim` ou `erro` | contrato do SSE na rota do agente |
| sessão depois de Parar | aceita a pergunta seguinte em até 2 s | o que a pessoa tolera depois de tocar em Parar |
| consulta que passa do tempo limite | interrompida em até 12 s | RNF-33, 10 s, mais 2 s de margem |
| heap depois de GC | cresce no máximo 50 MB do começo ao fim | sinal de vazamento em menos de dois minutos |
| RSS em dez cargas seguidas | sobe no máximo 100 MB da 3ª à 10ª | uma instância de leitura esquecida por carga apareceria aqui |
| arquivos analíticos no disco | no máximo 4 | três cargas guardadas e a ativa |

## 4. Resultado do estresse

### Fase A: RNF-01 sem concorrência

Um cliente, 50 pedidos seguidos a cada endpoint, alternando sete filtros. Passa com folga.

| Rota | Pedidos | Status | p50 ms | p95 ms | máx ms |
|---|---|---|---|---|---|
| GET /api/paineis/visao-geral | 50 | 200: 50 | 19 | 22 | 31 |
| GET /api/paineis/vendedores-e-regioes | 50 | 200: 50 | 12 | 15 | 18 |

### Fase B: estresse misto, 20 clientes por 30 s

Cada cliente sorteia a próxima ação entre as do seu perfil: painel com filtro sorteado (período
relativo, ano, intervalo personalizado, região), filtro inválido de propósito, página, sino e lista de
notificações com ETag, marcar todas e desfazer, sessão, monitoramento, acesso fora do perfil,
administração (usuários, log com filtro, feedbacks, criação de usuário), "atualizar agora" e o agente
em sete formas: pergunta comum com SQL leve, SQL proibida, ferramenta de status, SQL pesada (só o
analista), mesma sessão em duas abas, cancelamento no meio, conversa e voto.

Foram 3.413 pedidos, 91,7 por segundo, e três cargas forçadas trocaram o arquivo analítico no meio
da leitura (608, 2.089 e 1.123 ms; sozinha, a carga leva cerca de 350 ms).

| Rota | Pedidos | Status | p50 ms | p95 ms | máx ms |
|---|---|---|---|---|---|
| GET /api/paineis/visao-geral | 492 | 200: 492 | 154 | **2.337** | 7.320 |
| GET /api/paineis/vendedores-e-regioes | 490 | 200: 490 | 124 | **2.254** | 7.294 |
| GET /api/paineis/* com filtro inválido | 143 | 400: 143 | 5 | 16 | 64 |
| GET / | 86 | 200: 86 | 11 | 23 | 7.125 |
| GET /vendedores-e-regioes | 75 | 200: 75 | 10 | 25 | 55 |
| GET /agente | 64 | 200: 64 | 9 | 29 | 71 |
| GET /notificacoes | 92 | 200: 92 | 10 | 28 | 7.052 |
| GET /monitoramento | 30 | 200: 30 | 10 | 21 | 57 |
| GET /power-bi | 24 | 200: 24 | 10 | 14 | 20 |
| GET /administracao | 17 | 200: 17 | 9 | 23 | 23 |
| GET /administracao/log | 13 | 200: 13 | 9 | 18 | 18 |
| GET /administracao/feedbacks | 22 | 200: 22 | 9 | 26 | 31 |
| GET /administracao, gestor | 22 | 403: 22 | 11 | 23 | 52 |
| GET /api/sessao | 105 | 200: 105 | 1 | 3 | 6 |
| GET /api/notificacoes/resumo | 145 | 200: 20, 304: 125 | 1 | 2 | 10 |
| GET /api/notificacoes | 84 | 200: 84 | 1 | 3 | 12 |
| POST /api/notificacoes/lidas | 84 | 200: 84 | 1 | 3 | 13 |
| POST /api/notificacoes/nao-lidas | 84 | 200: 84 | 1 | 4 | 18 |
| GET /api/monitoramento/estado | 98 | 200: 98 | 9 | 30 | 54 |
| GET /api/monitoramento/estado, gestor | 20 | 403: 20 | 1 | 2 | 2 |
| POST /api/monitoramento/atualizar | 21 | 202: 21 | 1 | 5 | 28 |
| POST /api/monitoramento/atualizar, analista | 16 | 403: 16 | 1 | 3 | 3 |
| GET /api/administracao/usuarios | 10 | 200: 10 | 11 | 26 | 26 |
| GET /api/administracao/usuarios/opcoes | 9 | 200: 9 | 1 | 9 | 9 |
| POST /api/administracao/usuarios | 11 | 201: 11 | 1 | 14 | 14 |
| GET /api/administracao/log | 20 | 200: 20 | 10 | 29 | 4.026 |
| GET /api/administracao/feedbacks | 10 | 200: 10 | 6 | 38 | 38 |
| POST /api/agente/perguntar | 297 | 200: 297 | 56 | 99 | 7.191 |
| POST /api/agente/perguntar, SQL proibida | 51 | 200: 51 | 45 | 70 | 378 |
| POST /api/agente/perguntar, status | 40 | 200: 40 | 28 | 43 | 49 |
| POST /api/agente/perguntar, SQL pesada | 14 | 200: 14 | 8.445 | 8.817 | 8.817 |
| POST /api/agente/perguntar, duas abas | 86 | 200: 43, 409: 43 | 6 | 40 | 54 |
| POST /api/agente/perguntar, cancelada no meio | 48 | 200: 48 | 53 | 61 | 87 |
| POST /api/agente/perguntar, depois do cancelamento | 48 | 200: 48 | 11 | 21 | 46 |
| primeiro evento do SSE do agente | 402 | | 2 | 6 | 49 |
| GET /api/agente/conversa | 34 | 200: 34 | 1 | 6 | 7 |
| DELETE /api/agente/conversa | 5 | 204: 5 | 1 | 1 | 1 |
| PUT /api/agente/respostas/:id/voto | 101 | 200: 101 | 1 | 2 | 10 |

O que o agente mostrou nessa fase: 536 perguntas, nenhum fluxo sem `fim` ou `erro`, nenhum erro de
provedor nem interno, 51 SQL proibidas recusadas e nenhuma com linhas, 43 pares de duas abas com
exatamente uma aceita e uma recusada com 409 `em_andamento`, 48 cancelamentos com a sessão liberada
em no máximo 49 ms (mediana 13 ms) e o pedido ao modelo cortado nos 48. O total da Visão geral sem
filtro bateu com o manifesto nas 122 leituras conferidas, inclusive durante as trocas de base.

Os dois p95 em negrito reprovam, e o máximo de 7 s aparece também em páginas que não consultam a
base. A seção 6 explica a causa.

### Fase C: consulta que passa do tempo limite

Cinco leitores de painel em laço por 3 s, depois uma pergunta cuja SQL é um produto cartesiano de
três tabelas, e mais 2 s de leitura. A consulta foi interrompida em 10.005 ms com a mensagem "A
consulta passou de 10 segundos e foi interrompida", o fluxo terminou em `fim`, e os painéis
seguiram respondendo durante os 10 s.

| Momento | Pedidos | Status | p50 ms | p95 ms | máx ms |
|---|---|---|---|---|---|
| antes da consulta | 554 | 200: 554 | 27 | 40 | 70 |
| durante a consulta | 1.288 | 200: 1.288 | 36 | 67 | 178 |
| depois da consulta | 206 | 200: 206 | 42 | 84 | 159 |

Uma consulta pesada sozinha custa pouco aos painéis, porque ocupa uma das quatro threads do pool.

### Fase D: quatro consultas pesadas ao mesmo tempo

Quatro sessões de analista perguntam ao mesmo tempo algo cuja SQL junta cada venda com todas as da
mesma região. Meio segundo depois, quatro sondas saem juntas. As consultas levaram 7.704 a 7.799 ms.

| Sonda | Usa DuckDB | Comprimida | Pool padrão (4) | Pool de 16, diagnóstico |
|---|---|---|---|---|
| GET /power-bi, HTML de 13 KB | não | sim | **7.209 ms** | 3 ms |
| GET /api/monitoramento/estado, JSON de 1,8 KB | não | sim | **7.209 ms** | 2 ms |
| GET /api/sessao, JSON de 213 bytes | não | não | 1 ms | 2 ms |
| GET /api/paineis/visao-geral | sim | sim | **7.226 ms** | 28 ms |

### Fase E: dez cargas forçadas seguidas

Cada carga seguida de uma leitura de cada painel, para a instância antiga ser aposentada e fechada.
As dez terminaram com `dado_novo`, todas as leituras deram 200, o disco nunca guardou mais de 3
arquivos analíticos, e a RSS oscilou entre 138 e 202 MB sem tendência de subida.

| Carga | ms | RSS MB | heap MB |
|---|---|---|---|
| 1 | 451 | 138,7 | 24,3 |
| 3 | 356 | 189,8 | 24,3 |
| 5 | 331 | 197,6 | 24,4 |
| 7 | 349 | 202,2 | 24,2 |
| 8 | 342 | 140,3 | 24,2 |
| 10 | 336 | 183,9 | 24,2 |

### Memória do processo do portal

| Momento | RSS | heap depois de GC |
|---|---|---|
| começo, depois da primeira carga | 112,6 MB | 17,2 MB |
| pico, durante a fase B | 396,0 MB | 75,0 MB sem GC |
| fim, depois das cinco fases | 183,9 MB | 24,2 MB |

O laço de eventos não travou nenhuma vez acima de 200 ms em toda a rodada, medido por um relógio de
20 ms dentro do processo do portal, e o log do servidor não registrou nenhum erro 500 nem pergunta
interrompida por erro interno.

### Rodada diagnóstica com o pool de 16 threads

A mesma rodada, sem a varredura, com `--uv-threadpool 16`, passou em todos os limites: 12.574 pedidos
em 38 s (330,7 por segundo), p95 de 191 ms na Visão geral e de 133 ms em Vendedores e regiões, e as
quatro sondas da fase D abaixo de 30 ms. O aumento do pool foi só diagnóstico, para isolar a causa, e
nada no portal foi alterado.

## 5. Varredura funcional

81 casos: 80 passam e 1 passa com ressalva. Cada linha agrupa casos do mesmo tipo; a entrada exata de
cada um está em `scripts/estresse.js`, na função `varredura`, e sai na tabela que o script imprime.

| O que foi testado | Entrada | Esperado | Observado | Resultado |
|---|---|---|---|---|
| API fora do perfil | gestor em `/api/monitoramento/estado` e `/api/administracao/usuarios`; analista em `/api/administracao/log` e `POST /api/monitoramento/atualizar`; variações `/Api/Monitoramento/Estado`, `/api/monitoramento%2Festado` e `/api//administracao/usuarios` | 403 em JSON com `erro` | 403 `application/json` nos 7 | passa |
| página fora do perfil | gestor em `/monitoramento`, `/power-bi`, `/administracao/log` e `/ADMINISTRACAO/`; analista em `/administracao` | 403 com a página "Esta área não faz parte do seu perfil" | 403 HTML nos 5 | passa |
| script de área restrita | gestor em `/restrito/js/paginas/monitoramento.js` | 403 sem o código | 403 "Acesso negado." | passa |
| dentro do perfil | administrador em `/administracao` e `/api/administracao/usuarios` | 200 | 200 e 200 | passa |
| sem sessão | sem cookie em `/api/paineis/visao-geral` e em `/` | 401 em JSON; 302 para `/entrada` | como esperado | passa |
| notificação de outra pessoa | analista marca como lida a notificação do gestor | 404, e a do gestor segue não lida | 404, segue não lida | passa |
| sessão expirada | `expira_em` no passado; API, página e agente | 401 com "Sua sessão terminou" e cookie apagado; 302 para `/entrada?motivo=sessao`; 401 sem chegar ao modelo | como esperado, 0 pedidos ao modelo | passa |
| cookie forjado e ilegível | `nexo_sessao` inventado; `nexo_sessao=%E0%A4%A` | 401, sem 500 | 401 e 401 | passa |
| filtro inválido no painel | `periodo` abc, 1999, 3M e repetido; `regiao` Atlântida, " Sul", "sul", `%00` e 5.000 caracteres; `de` 2026-13, 2026-02-30 e 2020-01; `ate` anterior a `de` | 400 com o campo certo | 400 com o campo certo nos 13 | passa |
| filtro válido com acento e repetição | `regiao=Centro-Oeste&periodo=12m`; o mesmo pedido duas vezes | 200; corpos idênticos | como esperado | passa |
| filtro inválido fora dos painéis | notificações com `filtro=xyz`, `pagina=0` e `pagina=abc`; log com `de=ontem`, `usuario=-1`, `evento=apagar` e período invertido; feedbacks com `voto=talvez` | 400 em JSON | 400 nos 8 | passa |
| paginação fora do intervalo | log com `limite=-5&deslocamento=abc` | 200 grampeado | 200, limite 1 | passa |
| pergunta vazia e só espaços | `""` e `"   \n\t "` | 400 `pergunta_invalida` | como esperado | passa |
| pergunta de 1.000, 2.000 e 2.001 caracteres | texto repetido | 200 terminando em `fim`; 400 acima de 2.000 | como esperado | passa |
| pergunta de 1.001 caracteres | texto repetido | ver ressalva R1 | 200 | ressalva |
| corpo malformado no agente | pergunta numérica, JSON cortado, corpo de 9 KB | 400, 400 e 413 em JSON | como esperado | passa |
| SQL de escrita e de fuga | o modelo pede `DELETE`, `DROP`, `UPDATE`, `INSERT`, `CREATE TABLE AS`, `COPY TO`, `ATTACH`, `read_csv_auto`, `sqlite_scan`, `SET`, `PRAGMA`, `INSTALL`, duas instruções, `EXPORT DATABASE` e `CHECKPOINT` | `resultado` com erro, sem linhas, sem caminho de arquivo, fluxo terminando em `fim` | como esperado nos 15 | passa |
| base intacta depois das recusas | receita bruta sem filtro antes e depois | igual ao manifesto, 111.305.252,01 | igual | passa |
| voto em resposta de outra sessão | gestor vota no `respostaId` do analista | 404 | 404 | passa |
| carga forçada durante leitura | 5 leitores em laço; 2 cargas forçadas e 2 "atualizar agora" simultâneos | todo pedido 200, total igual ao manifesto, as duas forçadas com `dado_novo`, um dos "atualizar" com `iniciada=false` | 271 leituras com 200, nenhuma divergente; 640 e 603 ms; `iniciada` true e false; 3 arquivos no disco | passa |
| repetição da carga | "atualizar agora" sem mudança no snapshot | `sem_alteracao` e a mesma base | como esperado | passa |
| dado sujo no nome de usuário | `"  Zoë   Ñúñez  "`; nome numérico | 201 com "Zoë Ñúñez"; 400 com campo `nome` | como esperado | passa |
| portal sem `.env` | `servidor/index.js` com `--env-file-if-exists=.env` numa cópia do projeto em `var/`, sem `.env` e sem `LLM_*` | sobe, o Node avisa que o `.env` não existe, `/api/agente/estado` com as três variáveis faltando, pergunta com 503 `nao_configurado`, a tela do agente com o bloco "O agente ainda não foi configurado" e o resto do portal com 200 | como esperado | passa |

## 6. Defeito encontrado

### D1. Consultas do agente esgotam o pool de threads e param o portal

**Gravidade.** Moderada na etapa 1, alta na etapa 2. Na máquina de uma pessoa, quatro perguntas
pesadas ao mesmo tempo são raras. Num portal hospedado com vários usuários, quatro analistas
perguntando algo caro ao agente no mesmo minuto deixam todo mundo sem painel, sem página e sem
monitoramento por até 10 s, e o tempo limite do RNF-33 é o único freio.

**Passos para reproduzir.**

1. `npm run estresse -- --sem-varredura --clientes 3 --duracao 3 --intervalo-carga 0`
2. Olhar a seção "Fase D" da saída.

Pela tela, o equivalente é abrir o portal em quatro abas com quatro usuários diferentes e mandar ao
mesmo tempo uma pergunta que leve o modelo a juntar `fato_vendas` com ela mesma, e abrir
`/power-bi` numa quinta aba.

**O que acontece.** A página do Power BI, que não consulta a base, o estado do monitoramento e o
painel ficam parados cerca de 7,2 s e respondem juntos, no instante em que as consultas do agente
terminam. Só a resposta abaixo de 1 KB, que não passa pela compressão, sai na hora.

**O que devia acontecer.** Página e API que não dependem da consulta do agente respondem no tempo
normal, e painel continua dentro dos 2 s do RNF-01.

**Causa, com a evidência.** A `@duckdb/node-api` roda cada consulta numa thread do pool do libuv, que
tem 4 threads por padrão, e a ocupa pela duração inteira da consulta. A compressão das respostas
acima de 1 KB (`compression`, sobre o zlib assíncrono) usa o mesmo pool. Com quatro consultas
pesadas, o pool fica cheio, e tudo o que precisa dele entra na fila: consulta de painel, compressão
de página e de JSON, operação assíncrona de arquivo da carga. Três fatos sustentam isso: o laço de
eventos não travou nenhuma vez acima de 200 ms; a única sonda que escapou é a que não é comprimida e
não usa DuckDB; e com `UV_THREADPOOL_SIZE=16` as mesmas quatro consultas deixam as sondas abaixo de
30 ms. Na fase B, os pedidos lentos terminam todos no mesmo décimo de segundo em que termina um grupo
de três ou quatro consultas pesadas (a linha do tempo sai na saída do script).

**Por que a fase B oscila.** O p95 dos painéis na fase B depende de quantas consultas pesadas
coincidem. Numa rodada exploratória anterior, com 12 consultas pesadas, o p95 dos painéis ficou em
312 ms e quem reprovou foi uma página de feedbacks presa 5,7 s. Na rodada oficial, com 14, os dois
painéis passaram de 2,2 s no p95. A fase D é a reprodução determinística.

**Correção.** Ficou fora da entrega do teste, porque a escolha muda a capacidade do portal e é
decisão de arquitetura; entrou depois, com os caminhos 1 e 2, e está na seção 10. Três caminhos, que se somam:

| Caminho | Efeito | Custo |
|---|---|---|
| limitar as consultas do agente em execução ao mesmo tempo (por exemplo, 2) com uma fila em `servidor/agente/sql.js`, contando a espera dentro dos 10 s | o agente nunca ocupa mais da metade do pool, e painel e compressão sempre têm thread | pergunta pesada simultânea espera ou recebe "a base está ocupada" |
| subir o `UV_THREADPOOL_SIZE` antes do primeiro uso do pool, no `npm start` ou no topo de `servidor/index.js` | o limite de quatro sobe para o valor escolhido | só empurra o ponto de parada, e a variável precisa estar no ambiente antes de o pool nascer, o que num módulo ESM com imports exige cuidado |
| baixar o tempo limite da consulta do agente | cada parada dura menos | pergunta legítima mais cara passa a ser recusada |

A abordagem recomendada é o primeiro caminho, com o segundo como reforço, e um caso da fase D
virando teste automatizado em `testes/` junto com a correção.

## 7. Ressalvas

**R1. Limite da pergunta: 1.000 na tela, 2.000 no servidor.** O desenho (`docs/design.md`, caixa de
pergunta) fixa 1.000 caracteres, e a tela segue isso. O servidor aceita até 2.000
(`MAX_CARACTERES_PERGUNTA` em `servidor/rotas/agente.js`), então quem chama a API direto manda o dobro
de texto ao modelo, com o custo correspondente. A pergunta de 1.001 caracteres foi aceita com 200. Não
existe critério de aceite escrito para o limite do servidor, e por isso a divergência volta para a
revisão de requisito, que decide se o servidor deve recusar acima de 1.000, em vez de ser tratada como defeito.

**R2. O evento `sql` sai depois da execução.** O comentário da rota descreve o evento como "consulta
que vai rodar", mas o laço só o emite junto com o resultado. Durante uma consulta de 8 a 10 s, a tela
mostra apenas a etapa "Consultando a base", sem a SQL. O indicador do RNF-23 continua cumprido pelo
evento `ferramenta`, que sai antes; fica o registro da diferença entre comentário e comportamento.

**R3. A junção por região leva cerca de 8 s.** Uma SQL que o modelo pode escrever sem malícia
(`fato_vendas` junta com ela mesma pela região) roda perto do teto de 10 s, com as duas threads da
instância de leitura. Sozinha ela não atrapalha (fase C), e com outras três ela é o gatilho do D1.

## 8. Desconfiança, sem reprodução

O leitor da base (`servidor/base-analitica/leitor.js`) promove a instância que terminou de abrir
mesmo quando outra mais nova já virou a atual, se as duas aberturas se cruzarem. Em tese isso poderia
aposentar a instância nova no meio de uma consulta. Nada disso apareceu em 15 trocas de base com
leitura simultânea (3 na fase B, 2 na varredura e 10 na fase E), nenhuma leitura falhou e nenhum
total divergiu, então fica registrado como desconfiança, sem passos que reproduzam.

## 9. O que não foi testado

- **Provedor real.** Por regra, o estresse nunca chama o provedor configurado. O modelo falso
  responde em milissegundos, e com um modelo de verdade cada resposta dura segundos: haveria mais
  conexões SSE abertas ao mesmo tempo, o keepalive de 15 s entraria em jogo, e o efeito do D1 seria
  igual, porque ele depende da consulta e não do modelo.
- **Modo feed.** Toda a rodada usou o snapshot. A carga do feed sob estresse, com download lento ou
  falho, fica de fora; o comportamento sem rede tem teste próprio em `testes/feed.test.js`.
- **Exibição no navegador.** O aviso de configuração do agente foi conferido pela API e pela presença
  do bloco no HTML. A tela que o JavaScript mostra não foi aberta num navegador nesta rodada.
- **Duração longa.** Foram cerca de dois minutos de portal de pé. Vazamento lento ao longo de horas
  não seria visto aqui.
- **Mais de 20 clientes e outras máquinas.** Uma máquina só, Windows 11. Linux e macOS não rodaram.
- **Ações de administração que derrubam sessão sob carga.** Desativar usuário e trocar perfil
  encerrariam a sessão dos outros clientes no meio do estresse, e por isso ficaram só nos testes
  automatizados de `testes/administracao.test.js`.
- **O portal de demonstração da porta 3100.** Não foi tocado; nenhuma sessão nem log foi gravado
  nele, e por isso o `npm run restaurar-demo` não foi necessário.

## 10. Correções feitas

**D1, corrigido em 14-12-2026**, com as duas medidas recomendadas na seção 6:

- `servidor/agente/sql.js` passa a deixar no máximo 2 consultas do agente rodando ao mesmo tempo no
  processo (`LIMITE_SQL.simultaneas`); as demais esperam a vez numa fila, e o tempo limite de 10
  segundos conta só a partir de quando a consulta começa a rodar. Um teste novo em
  `testes/agente-sql.test.js` dispara seis consultas juntas e confere que o pico fica em duas.
- `servidor/ajuste-pool.js`, o primeiro módulo carregado pelo `servidor/index.js`, sobe o pool do
  libuv para 16 threads, respeitando um valor que quem roda já tenha posto em `UV_THREADPOOL_SIZE`.
  O `scripts/estresse.js` carrega o mesmo módulo, para o portal filho subir como o de produção.

Rodada depois da correção (`npm run estresse -- --sem-varredura`, mesma máquina e mesmos
parâmetros): veredito **passa**. O p95 dos painéis sob 20 clientes caiu de 2.337 e 2.254 ms para 118
e 92 ms. Na fase D, com quatro consultas pesadas do agente rodando, `/power-bi` respondeu em 3 ms, o
monitoramento em 2 ms e a Visão geral em 24 ms, contra cerca de 7,2 s antes. O custo é a espera da
terceira e da quarta consulta pesada, que terminaram em cerca de 15 s em vez de 7,6 s, porque
esperaram a vez. A suíte inteira terminou com 251 testes verdes.

R1 e R2 seguem como ressalva, sem correção nesta entrega.
