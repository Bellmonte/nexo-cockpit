# Definição de pronto

Este documento diz quando uma parte do Nexo está terminada. Ele vale em três níveis: cada história
de usuário, a avaliação do agente sobre os dados e o projeto inteiro.

## Por história

Uma história está pronta quando as cinco condições abaixo valem ao mesmo tempo.

1. O critério de aceite passa, por teste automatizado ou por roteiro manual registrado.
2. A tela funciona a 360 px e a 1920 px de largura, e pode ser usada só com o teclado.
3. Não há segredo, dado real nem dependência sem uso.
4. O README foi atualizado, se a forma de subir ou de configurar o portal mudou.
5. Os testes automatizados de paridade, autorização, carga atômica e travas da consulta SQL
   continuam passando.

## Avaliação do agente

O agente sobre os dados é um experimento. Por isso o critério dele decide se a abordagem segue ou
muda, com o número na mesa, sem uma meta de acerto fixada antes de qualquer rodada.

1. **Linha de base antes da primeira rodada.** Antes do primeiro resultado ficam registradas duas
   referências: o modelo respondendo sem acesso à base, e a cobertura dos painéis, que é quantas das
   20 perguntas da bateria um usuário consegue responder só olhando os painéis.
2. **Critério de decisão.** A consulta SQL livre fica na primeira versão se, nas três rodadas, o
   acerto nas 18 perguntas dentro do escopo for de pelo menos 75% e o erro silencioso for de no
   máximo 1 por rodada.
3. **Encerramento negativo.** Se o critério falhar, a primeira versão troca a consulta SQL livre por
   ferramentas de consulta parametrizadas, roda a mesma bateria, publica os dois resultados e
   declara a limitação. Esse desfecho encerra a fase como entrega válida.
4. **Resultado em faixa.** O README publica a taxa de cada rodada, com mediana, mínimo e máximo, e
   o modelo, a versão e a data da execução.
5. O gabarito roda sempre contra o snapshot, e nunca contra o feed.

## Projeto pronto

O projeto é entregue para rodar na máquina de quem clona, sem hospedagem.

| Item | Como se verifica |
|---|---|
| README que sobe do zero | uma pessoa de fora sobe o portal sem chave numa máquina limpa em até 30 minutos, ou um ambiente limpo é conduzido por roteiro registrado |
| definição de pronto escrita | este documento, mantido no repositório |
| dado sintético | snapshot versionado com o aviso de dado fictício, e feed opcional |
| `.env.example` | todas as variáveis listadas sem valor, inclusive as do Power BI, comentadas |
| custo declarado | zero de infraestrutura recorrente; para quem clona, o uso da API do provedor escolhido, pago por consumo, com o custo medido de uma rodada da bateria e de uma pergunta típica |
| revisão de segurança | duas revisões registradas, uma antes da construção e outra antes da publicação |
| bateria | resultado publicado conforme a avaliação do agente descrita acima |
