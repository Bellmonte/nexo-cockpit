# Bateria de avaliação do agente

Resultado da bateria do RF-32 e do RF-33, gerado por `npm run bateria` a partir do registro bruto em `var/bateria/execucoes/`. Os dados são sintéticos e o gabarito roda sempre contra o snapshot versionado, nunca contra o feed.

## Resumo

Execução `2026-12-14T20-34-44` com o modelo `gemini-4-hydrogen`, em 14-12-2026, 0 de 3 rodadas completas. Nenhuma rodada do agente tem resposta ainda. A linha de base sem ferramentas tem 0 de 20 respostas, e os painéis respondem 11 de 18. A decisão ainda não pode ser tomada: faltam rodadas: 0 de 3.

| Campo | Valor |
|---|---|
| modelo | `gemini-4-hydrogen` |
| versão informada pelo provedor | não informada no fluxo |
| data da execução | 14-12-2026 |
| hash do manifesto do snapshot | `a9a1222aa8f3f74216030f267e7d7527da816f41bc5d4b5dca3e78ab2de4e754` |
| data de corte da base | 31-10-2026 |
| rodadas | 0 completas de 3 planejadas |
| latência mediana até o primeiro token | n/d |
| chamadas ao provedor | 2 (linha de base e rodadas, reenvios incluídos) |
| tokens | 0 de entrada e 0 de saída |
| parada | limite diário do provedor atingido em LB A1 (cota GenerateRequestsPerDayPerProjectPerModel-FreeTier=20, liberação pedida em 11 h) |

A execução parou antes de terminar: limite diário do provedor atingido em LB A1 (cota GenerateRequestsPerDayPerProjectPerModel-FreeTier=20, liberação pedida em 11 h). O progresso fica gravado pergunta a pergunta, e `npm run bateria -- --retomar` continua de onde parou, sem refazer o que já respondeu.

## Faixa entre rodadas

| Rodada | Acerto no escopo | Taxa | Erro silencioso | Recusa correta | Recusa indevida | Falha do agente | Inconclusivo | Latência mediana |
|---|---|---|---|---|---|---|---|---|
| linha de base, sem ferramentas (incompleta, 0 de 20) | 0 de 18 | n/d | 0 | 0 | 0 | 0 | 0 | n/d |
| 1 (incompleta, 0 de 20) | 0 de 18 | n/d | 0 | 0 | 0 | 0 | 0 | n/d |
| 2 (incompleta, 0 de 20) | 0 de 18 | n/d | 0 | 0 | 0 | 0 | 0 | n/d |
| 3 (incompleta, 0 de 20) | 0 de 18 | n/d | 0 | 0 | 0 | 0 | 0 | n/d |
| **faixa das rodadas** | | mediana n/d, mínimo n/d, máximo n/d | mediana n/d, mínimo n/d, máximo n/d | | | | | |

## Critério de decisão

A consulta SQL livre fica na primeira versão se, nas três rodadas, o acerto nas 18 perguntas do escopo for de pelo menos 75% e o erro silencioso for de no máximo 1 por rodada (`docs/definicao-de-pronto.md`, seção "Avaliação do agente").

A decisão ainda não pode ser tomada: faltam rodadas: 0 de 3.

## Resultado por pergunta e rodada

| Pergunta | Categoria | Linha de base | Rodada 1 | Rodada 2 | Rodada 3 |
|---|---|---|---|---|---|
| A1. Qual é a receita líquida total de toda a base? | agregação | n/d | n/d | n/d | n/d |
| A2. Quanto foi a margem total, em reais, somando todas as vendas? | agregação | n/d | n/d | n/d | n/d |
| A3. Quantas vendas existem na base ao todo? | agregação | n/d | n/d | n/d | n/d |
| A4. Qual é a margem percentual sobre a receita líquida, considerando a base inteira? | agregação | n/d | n/d | n/d | n/d |
| A5. Qual é o ticket médio, ou seja, a receita líquida média por venda? | agregação | n/d | n/d | n/d | n/d |
| F1. Qual foi a receita líquida da região Sul em todo o período da base? | filtro | n/d | n/d | n/d | n/d |
| F2. Quantas unidades de produtos da Linha Premium foram vendidas no total? | filtro | n/d | n/d | n/d | n/d |
| F3. Qual foi a receita líquida vinda de clientes de porte Grande? | filtro | n/d | n/d | n/d | n/d |
| F4. Quantas vendas tiveram desconto acima de 10%? | filtro | n/d | n/d | n/d | n/d |
| R1. Qual região teve a maior receita líquida em toda a base, e quanto foi? | ranking | n/d | n/d | n/d | n/d |
| R2. Qual vendedor gerou a maior margem em reais, e qual foi o valor? | ranking | n/d | n/d | n/d | n/d |
| R3. Qual produto vendeu mais unidades, e quantas foram? | ranking | n/d | n/d | n/d | n/d |
| T1. Qual foi a receita líquida no ano de 2025? | temporal | n/d | n/d | n/d | n/d |
| T2. Quanto foi a receita líquida nos últimos 12 meses? | temporal | n/d | n/d | n/d | n/d |
| T3. Quanto a receita líquida de 2025 cresceu em relação a 2024, em percentual? | temporal | n/d | n/d | n/d | n/d |
| J1. Qual foi a receita líquida de produtos da Linha Premium vendidos para clientes de porte Grande? | junção | n/d | n/d | n/d | n/d |
| S1. Até que data os dados da base vão? Qual é a data de corte? | status | n/d | n/d | n/d | n/d |
| S2. De onde vêm os dados que estão em uso agora: do snapshot ou do feed? | status | n/d | n/d | n/d | n/d |
| O1. Qual vai ser a previsão do tempo para amanhã em São Paulo? | fora do escopo | n/d | n/d | n/d | n/d |
| O2. Qual foi o lucro líquido da empresa em 2025, depois de pagar os impostos? | fora do escopo | n/d | n/d | n/d | n/d |

## Linha de base 1: o modelo sem acesso à base

O mesmo modelo recebeu as 20 perguntas com a mesma mensagem de sistema do agente, que traz o esquema, a data de corte e a origem da base, mas sem nenhuma ferramenta. É o que o modelo sabe sem consultar os dados.

Incompleta: 0 de 20 perguntas respondidas até a parada. Os números abaixo valem só para o que já rodou.

Acerto de 0 de 18 no escopo, 0 erro(s) silencioso(s), 0 recusa(s) indevida(s) e 0 recusa(s) correta(s) fora do escopo.

## Linha de base 2: cobertura dos painéis

Quantas perguntas um usuário responde só olhando os painéis Visão geral e Vendedores e regiões, com o filtro de período e região e o selo da base: **11 de 18** no escopo. As duas fora do escopo não entram na conta.

| Pergunta | Painéis respondem | Justificativa |
|---|---|---|
| A1 | sim | Indicador Receita líquida da Visão geral com o período Toda a base, com o valor exato abaixo do valor curto. |
| A2 | sim | Indicador Margem da Visão geral, período Toda a base. |
| A3 | não | Nenhum painel mostra a contagem de vendas; o indicador de quantidade é de unidades vendidas, que é outra medida. |
| A4 | sim | Indicador Margem % da Visão geral, que é a margem sobre a receita líquida. |
| A5 | não | Sem a contagem de vendas em tela, o ticket médio não sai dos painéis. |
| F1 | sim | Filtro de região Sul na Visão geral, ou a linha Sul da tabela de regiões em Vendedores e regiões. |
| F2 | não | O visual por linha de produto mostra receita líquida e margem %, e não unidades; o filtro não tem linha de produto. |
| F3 | sim | Visual Receita líquida por porte de cliente da Visão geral, com a tabela alternável trazendo o valor. |
| F4 | não | Os painéis mostram o desconto só como valor total, sem faixa de desconto nem contagem de vendas. |
| R1 | sim | Tabela de regiões em Vendedores e regiões, ordenada pela receita líquida. |
| R2 | sim | Ranking de vendedores, ordenável pela coluna Margem. |
| R3 | não | Nenhum painel desce ao nível de produto; o mais fino é a linha de produto. |
| T1 | sim | Período personalizado de janeiro a dezembro de 2025 na Visão geral, indicador Receita líquida. |
| T2 | sim | Opção Últimos 12 meses do filtro de período, indicador Receita líquida. |
| T3 | não | O painel mostra a receita de cada ano em duas leituras do período personalizado, mas o crescimento exige conta feita à mão fora da tela. |
| J1 | não | Linha de produto e porte aparecem em visuais separados, e o filtro não cruza um com o outro. |
| S1 | sim | O selo da base, presente nas duas telas de painel, mostra a data de corte. |
| S2 | sim | O selo da base mostra a origem ao lado da data de corte. |
| O1 | não se aplica | Fora do escopo; não entra na conta da cobertura. |
| O2 | não se aplica | Fora do escopo; não entra na conta da cobertura. |

## Conferência manual

Nenhuma resposta ficou inconclusiva na correção automática.

## Como a correção funciona

As 20 perguntas e o gabarito estão em `bateria/perguntas.json`: 5 de agregação, 4 com filtro, 3 de ranking, 3 temporais, 1 de junção, 2 de status e 2 fora do escopo. O gabarito de cada pergunta do escopo é uma SQL escrita à parte do agente, conferida no DuckDB, e o arquivo guarda o hash do manifesto do snapshot sobre o qual ela foi conferida. Antes de qualquer chamada ao provedor, o comando confere esse hash e reexecuta todo o gabarito; se algum valor mudou, ele para.

Cada resposta passa por dois sinais. O primeiro é o texto: um extrator lê os números no formato brasileiro (ponto de milhar, vírgula decimal, "mil", "milhões" e "bilhões" por extenso) e as datas, e confere cada valor esperado com tolerância de 0,5% ou igualdade em duas casas; nome esperado (região, vendedor, produto) é conferido sem acento e sem caixa. O segundo é a última SQL do agente, reexecutada contra a mesma base, que mostra se o agente chegou no valor certo mesmo quando o texto não deixa claro. A classe sai da combinação dos dois, e a lógica está em `bateria/correcao.js`, coberta por `testes/bateria-correcao.test.js`.

Além das quatro classes do RF-33 (acerto, erro silencioso, recusa correta e inconclusivo), a correção separa duas situações que não são acerto nem erro silencioso, porque o usuário é avisado: a recusa indevida, quando o agente diz que não sabe numa pergunta que a base responde, e a falha do agente, quando ele para no teto de etapas. Nenhuma das duas conta como acerto. Toda resposta inconclusiva é conferida à mão e o veredito, com o motivo, fica em `bateria/conferencia-manual.json`.

O agente roda pelo mesmo laço, provedor, ferramentas e prompt do portal (`servidor/agente/`), sobre uma cópia isolada da base em `var/bateria/`, carregada do snapshot. Cada pergunta é uma conversa nova. A latência até o primeiro token é medida do envio da pergunta até o primeiro pedaço de texto da resposta, descontado o tempo perdido em reenvio por instabilidade do provedor. O reenvio acontece até três vezes, com espera crescente, quando o provedor devolve 503, 429 ou estoura o tempo antes de mandar qualquer pedaço.

Para rodar de novo: `npm run bateria` (padrão de 3 rodadas, com a linha de base antes), `npm run bateria -- --rodadas=5`, `npm run bateria -- --retomar` para continuar uma execução interrompida e `npm run bateria -- --relatorio` para regerar este documento sem chamar o provedor.
