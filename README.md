# Nexo, cockpit de dados

O Nexo é um portal que roda na sua máquina e reúne num lugar só painéis nativos, um agente
conversacional que responde perguntas sobre os dados, uma área administrativa e o monitoramento da
atualização da base. Ele foi pensado para dois tipos de empresa: a pequena ou média que não tem
orçamento para montar um ecossistema de BI completo, e a que já usa Power BI e prefere não expor o
próprio ambiente. O diferencial está no assistente sobre os dados e no portal com a cara da empresa.
Em painel puro, ferramentas como Metabase e Looker Studio já resolvem bem, e o Nexo não tenta
competir nesse ponto.

![O agente do Nexo respondendo uma pergunta com a consulta SQL usada](docs/img/agente.png)

> **Dados 100% fictícios.** A base é um star schema comercial sintético, gerado pelo [gerador-de-dados](https://github.com/Bellmonte/gerador-de-dados). Nomes de cliente, produto e vendedor são sorteados e não têm relação com pessoa ou empresa real.

## Situação do projeto

A versão 1 está completa e roda inteira na máquina local. Funcionam a base analítica local, a carga atômica validada
contra o manifesto, o registro de cada carga, a entrada simulada com os usuários de demonstração, os
três perfis com a autorização aplicada no servidor, o log de acesso e a moldura comum das telas
(cabeçalho, menu, rodapé e o selo da base em uso). Os dois painéis também funcionam: a Visão geral
comercial, com receita bruta e líquida, desconto, custo, margem, quantidade, a evolução mensal e a
receita por linha de produto, porte e região, e Vendedores e regiões, com a tabela de regiões contra o
peso de mercado e o ranking de vendedores. Os dois têm filtro de período e região guardado no
endereço da página, mostram a data de corte e a origem da base, e cada gráfico tem a tabela com os
valores exatos a um toque. A base também pode vir do feed diário do gerador, com verificação
periódica, modo offline e a tela de Monitoramento, com o status da base, o histórico das últimas
execuções e o botão de atualizar agora para o administrador. As notificações avisam cada usuário
quando a base é atualizada, quando uma carga falha e quando a base atrasa, uma vez por data de corte,
pelo sino do cabeçalho e pela página de Notificações, onde dá para marcar uma ou todas como lidas e
desfazer. A Administração, só do administrador, cria usuários, muda o perfil, desativa e reativa, mostra
o log de acesso com filtro por evento, usuário e período, e lista os feedbacks dados às respostas do
agente. A página Power BI, de analista e
administrador, documenta os dois modos de incorporar um relatório e o que cada um exige do cliente,
sem carregar relatório nem chamar a Microsoft. O agente sobre os dados responde em linguagem natural,
com a consulta somente leitura, a resposta transmitida aos poucos, a consulta e as linhas recolhíveis
e o voto útil ou não útil em cada resposta. No Chrome e no Edge, a pergunta também
pode ser ditada por voz. A bateria de avaliação do agente está pronta e em execução no plano gratuito
do provedor, e o resultado dela entra neste README quando as três rodadas fecharem.

## Pré-requisitos

- **Node.js 24 LTS** (o `npm` vem junto). Confira com `node --version`.
- **Git**, para clonar o repositório.
- Nenhuma chave, conta ou serviço externo para subir. O portal sobe e carrega a base sem internet; só o
  agente sobre os dados precisa de um provedor de modelo e da chave dele (ver "Agente sobre os dados").

Testado no Windows 11. Linux e macOS usam os mesmos comandos, mas ainda não foram conferidos numa
máquina limpa.

## Como subir do zero

```bash
git clone https://github.com/Bellmonte/nexo-cockpit.git
cd nexo-cockpit
npm ci
npm start
```

Abra `http://localhost:3000`. A entrada lista os seis usuários de demonstração: escolha um e o
portal abre na Visão geral, com a data de corte e a origem da base carregada logo abaixo do título.
Na primeira subida o servidor carrega o snapshot, o que leva poucos segundos.

Sem arquivo `.env`, o Node escreve no terminal que não o encontrou e segue com os valores padrão.
Para mudar porta, modo da base ou configurar o agente, copie o modelo e preencha só o que quiser:

```bash
cp .env.example .env        # no Prompt de Comando do Windows: copy .env.example .env
```

O `.env.example` lista todas as variáveis, sem nenhum valor, com o padrão de cada uma no comentário.

## Modos da base

A base analítica é um arquivo DuckDB local, montado a partir de seis CSVs (`dim_calendario`,
`dim_produto`, `dim_cliente`, `dim_vendedor`, `dim_regiao` e `fato_vendas`, com 48 mil linhas de
venda) e de um manifesto que traz a contagem de linhas de cada tabela e as somas das colunas de valor.

| Modo | De onde lê | Situação |
|---|---|---|
| `snapshot` (padrão) | cópia fixa versionada em `dados/snapshot/comercial/`, com data de corte 31-10-2026 | funcionando |
| `feed` | arquivos que o gerador publica todo dia, no endereço de `FEED_URL` | funcionando |

O modo é escolhido em `BASE_MODO`. No modo `snapshot` a data é fixa de propósito: a base é de
demonstração e nunca aparece como atrasada.

### Modo feed

Com `BASE_MODO=feed`, o portal baixa os seis CSVs e o manifesto do endereço em `FEED_URL` (o padrão é
a pasta pública do gerador-de-dados). A carga roda ao subir, a cada `FEED_INTERVALO_MINUTOS` (padrão
60) e quando o administrador toca em "Atualizar agora" no Monitoramento, sempre em segundo plano e uma
de cada vez. A verificação periódica baixa só o manifesto e só busca os CSVs quando ele mudou, pula a
janela de 06:00 a 06:15 UTC, em que o gerador publica o dia, e, se os arquivos não baterem com o
manifesto, tenta de novo uma única vez dez minutos depois. Cada arquivo tem até 15 segundos para
chegar.

A base fica atrasada quando passa do horário de `FEED_TOLERANCIA_UTC` (padrão 08:00 UTC) e a data de
corte ainda é anterior ao dia de hoje em UTC. Sem acesso ao feed, o portal entra em modo offline e
segue com a última carga válida; se nunca houve carga, ele sobe com o snapshot versionado, então o
portal abre mesmo numa máquina sem internet. O selo de cada tela e o Monitoramento mostram em que
situação a base está, e o histórico de execuções fica na base da aplicação, sobrevivendo ao reinício.

Cada carga grava um arquivo novo em `var/analitica/`, com colunas declaradas uma a uma e todo valor
em dinheiro como `DECIMAL(18,2)`. O arquivo só passa a valer depois de conferido contra o manifesto
(contagem por tabela, somas do fato e data de corte), e a troca é uma transação na base da aplicação.
Se qualquer conferência falhar, a carga é registrada como falha com o motivo e o portal continua na
base anterior, que não é tocada. As três últimas cargas ficam guardadas e as mais antigas são
apagadas; no Windows, um arquivo que ainda esteja aberto é apagado na carga seguinte.

Tudo o que o portal grava fica em `var/`, fora do controle de versão. Apagar essa pasta volta o
projeto ao estado de recém-clonado.

## Comandos

| Comando | O que faz |
|---|---|
| `npm start` | sobe o portal e carrega a base em segundo plano |
| `npm test` | roda todos os testes automatizados |
| `npm run carregar` | roda uma carga e mostra o desfecho; com `-- --forcar`, recarrega mesmo sem alteração |
| `npm run restaurar-demo` | volta os usuários de demonstração ao estado inicial, apaga quem foi criado pela administração, encerra as sessões abertas e apaga o log de acesso, as notificações e os feedbacks |
| `npm run atualizar-snapshot -- --gerador <pasta>` | regera o snapshot com o gerador-de-dados (ver abaixo) |
| `npm run copiar-recursos` | copia de novo as fontes, o sprite de ícones e o Chart.js das dependências para `publico/` (ver abaixo) |
| `npm run estresse` | teste de estresse e varredura funcional com modelo falso, sem gastar cota do provedor; sai com erro se algum limite falhar (ver [docs/estresse.md](docs/estresse.md)) |
| `npm run bateria` | bateria de avaliação do agente contra o provedor configurado (ver "Bateria de avaliação") |
| `npm run medir` | mede as telas num Chrome já instalado: tempos em perfil de celular com rede lenta, axe-core, rolagem lateral e alvos de toque (ver [docs/desempenho.md](docs/desempenho.md)) |

### Usuários de demonstração

São seis pessoas fictícias, duas por perfil: gestor, analista e administrador. A entrada no portal é
por escolha de usuário, sem senha, e a própria entrada e o cabeçalho de toda tela avisam que a
autenticação é simulada e não serve para produção: qualquer pessoa com acesso ao endereço entra como
qualquer usuário. A sessão fica num cookie que o JavaScript da página não lê, sobrevive a recarregar a
página, termina ao clicar em Sair e dura no máximo 12 horas.

O que cada perfil acessa é decidido no servidor, e o menu só mostra o que o perfil pode abrir:

| Área | Gestor | Analista | Administrador |
|---|---|---|---|
| Painéis, agente e notificações | sim | sim | sim |
| Monitoramento | não | leitura | leitura e atualizar agora |
| Página Power BI | não | sim | sim |
| Administração | não | não | sim |

Fora do perfil, a página responde com acesso negado e a API com 403 em JSON, e o evento vai para o
log de acesso junto com a entrada, a saída e cada página aberta. O log guarda usuário, perfil, data e
hora e a rota, sem endereço IP. Se o servidor não conseguir confirmar o perfil de quem pede, o acesso
é negado. O `npm run restaurar-demo` pode rodar com o portal de pé; quem estiver com ele aberto volta
para a entrada no próximo clique.

Na Administração, o administrador cria usuários, muda o perfil e desativa ou reativa. Desativar
encerra na hora as sessões abertas da pessoa e a tira da entrada. Duas travas valem no servidor, e não
só na tela: o último administrador ativo não pode ser desativado nem deixar de ser administrador, e
ninguém desativa o próprio usuário.

### Fontes, ícones e gráficos

O portal usa o Inter e o JetBrains Mono, de licença SIL Open Font License 1.1, ícones do Lucide, de
licença ISC, e o Chart.js 4, de licença MIT, nos gráficos dos painéis, todos servidos pelo próprio
portal, sem nenhuma origem de terceiro. Os arquivos já vêm no repositório, em `publico/fontes/`,
`publico/img/icones.svg` e `publico/js/vendor/`, junto com o texto das licenças. Eles saem das
dependências de desenvolvimento (`@fontsource-variable/inter`, `@fontsource/jetbrains-mono`,
`lucide-static` e `chart.js`), e o `npm run copiar-recursos` só precisa rodar de novo quando uma delas
mudar de versão; um teste confere que o que está versionado é igual ao que o script gera. O Chart.js
só é carregado nas duas páginas de painel.

### Cache dos estáticos

Não há etapa de build. Ao subir, o servidor lê `publico/` e os scripts de `restrito/`, reescreve as
referências entre eles e serve cada arquivo com o hash do conteúdo no nome, como
`/css/base.<hash>.css`, com dez caracteres de hash. O nome com hash tem cache de um ano, marcado como imutável, e a página
sempre pede o nome atual, então uma versão nova nunca se mistura com uma velha no navegador. O nome
sem hash continua respondendo, revalidado a cada pedido, e caminho com extensão que não existe
responde 404. Por isso, **arquivo editado em `publico/` ou `restrito/` só passa a valer depois de
reiniciar o servidor**.

### Regerar o snapshot

O snapshot é gerado com `--hoje 2026-10-31`, e o gerador é determinístico, então o resultado é o
mesmo em qualquer máquina. Para regerar, clone o gerador-de-dados, instale as dependências dele num
ambiente virtual Python e aponte os dois caminhos:

```bash
npm run atualizar-snapshot -- --gerador ../gerador-de-dados --python ../gerador-de-dados/.venv/Scripts/python
npm run carregar -- --forcar
npm test
```

A saída do gerador vai para uma pasta temporária do sistema e só os arquivos do cenário comercial
são copiados para `dados/snapshot/comercial/`.

## Testes

`npm test` roda a suíte inteira com `node:test`, sem dependência extra. Ela cobre:

- **paridade da carga**: contagem de cada tabela e somas do fato iguais às do manifesto, com
  diferença máxima de R$ 0,01, e a soma da base igual ao CSV somado fora do banco;
- **carga atômica**: manifesto adulterado, contagem errada, CSV truncado, valor ilegível, colunas
  fora de ordem, manifesto ausente e queda logo antes da troca, sempre conferindo que o ponteiro e o
  arquivo anterior ficaram intactos e abríveis, inclusive com o arquivo anterior aberto por um
  leitor durante a carga;
- **retenção no Windows**: o arquivo antigo aberto não impede a carga nova, e sai depois de fechado;
- **leitura somente leitura**: a conexão de leitura recusa escrita, leitura de arquivo fora da base,
  anexar outra base, extensão e mudança de configuração;
- **servidor**: `/api/saude`, página estática e política de segurança de conteúdo sem origem de
  terceiro;
- **estáticos e cache**: toda página e todo módulo que ela puxa pedem só nomes com hash, e todos
  existem; cache de um ano e imutável no nome com hash, revalidação no nome sem hash e página sem
  cache; script de área restrita pelo nome com hash só para o perfil; 404 curto para extensão que não
  existe; compressão em página, folha, módulo, sprite e resposta da API acima de 1 KB; e o hash que
  muda junto com o de quem importa o arquivo alterado;
- **base da aplicação**: modo WAL, migração, usuários de demonstração e restauração;
- **autorização**: a matriz de acesso perfil por perfil nas páginas, na API e no código de área
  restrita, o 403 com o evento no log, variações do endereço que tentam escapar da regra, e a
  negação quando o perfil não pode ser resolvido;
- **portal**: entrada só com usuários ativos, sessão que sobrevive a recarregar e termina ao sair,
  eventos de entrada, página e saída no log, restauração que apaga log e sessões, telas sem estilo
  embutido e fontes, ícones e Chart.js servidos pelo próprio portal;
- **feed**: com um servidor HTTP falso local, sem nenhum acesso à rede, a carga com dado novo, a
  verificação sem alteração que baixa só o manifesto, o manifesto divergente, a rede fora com e sem
  base (que sobe com o snapshot em modo offline), o feed respondendo erro, o tempo esgotado e a
  recuperação ao subir;
- **regras da carga e do agendador**: a classificação do desfecho, com o desconhecido virando falha,
  a situação da base, o atraso pela tolerância, a janela de publicação, a repetição única depois de
  divergência, a trava única e o ciclo perdido numa suspensão da máquina;
- **monitoramento**: estado e histórico das últimas 7 execuções para analista e administrador, 403
  com evento no log para o gestor e para o analista que tenta atualizar, e a carga manual do
  administrador em segundo plano;
- **notificações**: a regra que decide o que cada carga avisa, a geração pela carga para todo usuário
  ativo que a matriz deixa ver, sem repetição graças à chave única no banco, a falha sem rede que não
  é anunciada como base nova, o erro ao gravar que não derruba a carga, o isolamento entre usuários
  (404 para a notificação de outra pessoa), a ETag com 304, marcar e desfazer uma ou todas, a
  paginação de 50, o sino com o contador e o teto "99+" e a restauração que apaga tudo;
- **administração**: 403 com evento no log para gestor e analista na página, na API e no código da
  área; criar com validação do nome e sem duplicar no toque duplo; mudar perfil, desativar e reativar,
  com as travas do último administrador e do próprio usuário; desativar que encerra as sessões e tira
  da entrada; log paginado com limite e deslocamento grampeados, filtros por evento, usuário e
  período, e só os campos previstos, sem IP nem consulta da URL; feedbacks filtrados por voto e
  período com o resumo do filtro; e a restauração que apaga usuários criados e feedbacks;
- **Power BI**: a página com os dois modos, o aviso de licença, as variáveis e o espaço reservado
  para analista e administrador; nenhum quadro, script ou endereço de origem externa na página; a
  política de segurança de conteúdo com `frame-src 'none'` também nela; 403 com evento no log para o
  gestor, na página e na API; e as mesmas variáveis na página e em `docs/powerbi-embed.md`;
- **agente**: contra um provedor falso local no formato da OpenAI, sem rede e sem chave real, a
  resposta token a token sem compressão, a etapa e a consulta de cada ferramenta, o resultado de
  ferramenta como dado mesmo quando o texto da base parece uma ordem, o erro de ferramenta devolvido ao
  modelo, o teto de voltas, o histórico da sessão, o registro da resposta para o voto, cada classe de
  erro do provedor, o tempo esgotado antes e no meio da resposta, o keepalive, uma pergunta por vez, a
  conexão fechada no meio, o estado sem chave e a chave que nunca aparece em resposta nem em log;
- **voto e conversa do agente**: criar, trocar e desfazer o voto, com uma linha por pessoa e resposta,
  o retrato da resposta vindo do servidor mesmo quando o corpo tenta trocar pergunta, SQL, modelo ou
  perfil, a recusa de voto inválido, de resposta inexistente e de resposta de outra sessão, o voto na
  administração, a conversa remontada com consultas e voto, a nova conversa que apaga tudo, e a tela
  do agente servida com a caixa, os exemplos e o aviso sem chave;
- **SQL do agente**: só uma instrução `SELECT`, recusa de escrita, de comando e de arquivo externo,
  corte de 201, 200 e 30 linhas, interrupção pelo tempo limite e a ferramenta de status;
- **painéis**: sem filtro, os totais da Visão geral batem com as somas do manifesto, com diferença
  máxima de R$ 0,01, e cada visual dos dois painéis soma o mesmo total; filtro de período relativo,
  ano, região e personalizado aplicado a todos os visuais, com recusa do filtro inválido; data de
  corte e origem da base em toda resposta; resposta sem base antes da primeira carga; acesso pela
  matriz de perfis.

## Estrutura

| Pasta | O que guarda |
|---|---|
| `servidor/` | aplicação Express: `rotas/`, `middleware/`, `acesso/` (matriz de acesso e regra por endereço), `paginas/` (moldura comum e conteúdo de cada tela), `paineis/` (filtro e agregações dos painéis), `base-analitica/` (carga, origens snapshot e feed, regras de status e leitura do DuckDB), `tarefas/` (agendador da carga), `agente/` (provedor, laço, ferramentas, prompt e memória da conversa) e `app-db/` (base da aplicação em `node:sqlite`) |
| `publico/` | arquivos servidos a qualquer visitante, sem etapa de build: estilos, fontes, ícones e scripts das telas abertas a todos os perfis |
| `restrito/` | scripts de área restrita, que o servidor só entrega a quem tem o perfil |
| `dados/snapshot/comercial/` | os seis CSVs, o manifesto e o aviso de dado fictício |
| `scripts/` | carga, restauração da demonstração e atualização do snapshot |
| `testes/` | testes automatizados |
| `docs/` | definição de pronto, especificação de design e documentação de apoio, como o embed do Power BI |

## Agente sobre os dados

O agente responde em linguagem natural sobre a base comercial. Ele tem duas ferramentas: uma consulta
SQL somente leitura sobre a base analítica e o status da atualização da base. A resposta é transmitida
aos poucos, e cada etapa, a consulta executada e as linhas que ela trouxe chegam junto.

**Na tela.** A pergunta vai pela caixa embaixo (Enter envia, Shift e Enter quebram linha) ou por um
dos exemplos. Enquanto a resposta chega, a etapa em curso aparece no lugar do texto e o botão vira
"Parar", que interrompe e mantém o que já chegou, marcado como resposta interrompida. Cada resposta
leva a marca "Gerada por IA" com o modelo, a data de corte da base e, quando usou a base, a consulta
SQL e as linhas retornadas, recolhíveis. Erro do provedor aparece dentro da resposta, com
"Reenviar pergunta" quando reenviar pode resolver. O voto útil ou não útil é marcado na hora, pode
ser trocado ou desfeito pelo aviso, e aparece na aba Feedbacks da administração; pergunta, resposta,
SQL e modelo do voto saem do registro que o servidor guardou, e nunca do pedido. A conversa volta ao
recarregar a página, dura a sessão e some com "Nova conversa". Respostas interrompidas e com erro não
ficam no histórico.

**Configuração.** O agente fala com qualquer provedor que aceite a API de chat no formato da OpenAI,
pelo SDK oficial `openai`, e nada no código fixa provedor nem modelo. As três variáveis abaixo vão no
`.env` do servidor; sem qualquer uma delas, a área do agente avisa que ele não está configurado e o
resto do portal funciona normalmente.

| Variável | O que é |
|---|---|
| `LLM_BASE_URL` | endereço da API do provedor, em http ou https |
| `LLM_MODELO` | nome do modelo, como o provedor o escreve |
| `LLM_CHAVE` | a chave de quem roda o portal; só o servidor a usa, e ela nunca vai para o navegador, para o log nem para mensagem de erro |

O caminho documentado é o **Gemini, do Google, no plano gratuito**, pelo endereço compatível com a
OpenAI que o próprio Google oferece. A chave sai em [aistudio.google.com/apikey](https://aistudio.google.com/apikey),
com uma conta Google e sem cartão; sem ativar faturamento, ela nunca gera cobrança. O `.env` fica assim:

```
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
LLM_MODELO=gemini-4-hydrogen
LLM_CHAVE=<sua chave>
```

O modelo `gemini-4-hydrogen` foi escolhido porque, no plano gratuito, começa a responder em poucos
segundos e chama ferramenta corretamente; outros modelos gratuitos do catálogo levaram de 16 a 90
segundos só para começar, o que estoura o tempo do portal. O plano gratuito às vezes responde que o
modelo está com muita demanda, e aí a tela oferece reenviar a pergunta. Os limites por minuto e por dia
aparecem no AI Studio da conta de quem configura, e o Google pode usar o que é enviado no plano
gratuito para melhorar o produto, o que aqui não expõe nada, porque a base é sintética.

Qualquer outro provedor com API compatível com a OpenAI, como a própria OpenAI ou o Groq, entra
trocando as três variáveis. O portal devolve ao provedor o campo `extra_content` de cada chamada de
ferramenta, que é onde o Gemini manda a assinatura de raciocínio que ele exige no turno seguinte.

**Travas da consulta.** A base analítica é aberta só para leitura, sem acesso a arquivo fora dela e
com a configuração travada. Por cima disso, a ferramenta aceita uma instrução por chamada e só
`SELECT`, interrompe a consulta que passa de 10 segundos, lê no máximo 201 linhas, mostra 200 e manda
ao modelo até 30, com aviso quando o resultado foi cortado. O que volta das ferramentas entra no
contexto do modelo como dado, e o prompt diz que nunca é instrução. Pedido de alteração de dado é
recusado, e sem a informação a resposta diz que não sabe, sem número.

**Provedor.** O servidor espera até 10 segundos para o provedor começar a responder, até 30 segundos
sem nenhum pedaço novo e até 120 segundos no total. Limite de uso, chave recusada, demora e
instabilidade viram uma mensagem em português, e a pergunta pode ser reenviada. A conversa dura a
sessão: o histórico recente volta ao modelo a cada pergunta, e cada resposta ganha um identificador
dado pelo servidor e fica guardada em memória, com pergunta, resposta, consulta e modelo, até a
sessão acabar ou o servidor reiniciar.

**Ditado por voz.** No Chrome e no Edge, o botão de microfone ao lado de "Enviar" dita a pergunta em
português. A transcrição é feita pelo reconhecimento de fala do próprio navegador (Web Speech API): o
portal não grava nem recebe áudio, o texto vai aparecendo na caixa e nada é enviado sozinho, porque a
pessoa revisa e envia como se tivesse digitado. Ao modelo chega só o texto. Na primeira vez o
navegador pede permissão de microfone. Esc ou um novo toque no microfone param o ditado. No Firefox o
botão não aparece, porque o navegador não oferece o recurso.

## Power BI

O Nexo não incorpora relatório Power BI nesta versão. A página Power BI do portal, aberta a analista e
administrador, explica os dois modos de embed, para a organização e para clientes, o que cada um exige
do cliente em licença ou capacidade, registro de aplicativo e workspace, e por que o embed não traz
economia de licença para quem já tem Power BI. O detalhe, com o passo a passo para integrar um
relatório próprio e as variáveis `POWERBI_*`, está em [docs/powerbi-embed.md](docs/powerbi-embed.md).
O portal não faz nenhuma chamada à Microsoft, e o servidor ainda não lê essas variáveis.

## Bateria de avaliação

A bateria mede o acerto do agente com 20 perguntas fixas contra o snapshot (5 de agregação, 4 com
filtro, 3 de ranking, 3 temporais, 1 de junção, 2 de status e 2 fora do escopo), cada uma com gabarito
em SQL escrito à parte e conferido no DuckDB, em [bateria/perguntas.json](bateria/perguntas.json). A
correção reexecuta a última consulta do agente, lê o número em formato brasileiro no texto e classifica
cada resposta como acerto, erro silencioso, recusa correta, recusa indevida, falha do agente ou
inconclusivo, com tolerância de 0,5%. Antes do agente rodam duas linhas de base: o mesmo modelo
respondendo sem acesso à base, e a cobertura dos painéis, que é quantas perguntas uma pessoa responde
só olhando as telas.

```bash
npm run bateria                  # linha de base e três rodadas
npm run bateria -- --retomar     # continua de onde parou
npm run bateria -- --relatorio   # regera docs/bateria.md a partir do registro bruto
```

**Situação em 14-12-2026.** A cobertura dos painéis já está medida: eles respondem 11 das 18
perguntas do escopo, e as outras 7 (contagem de vendas, ticket médio, unidades por linha, faixa de
desconto, ranking de produto, crescimento entre anos e o cruzamento de linha com porte) só o agente
alcança. As rodadas com o modelo ainda não terminaram, porque o plano gratuito do `gemini-4-hydrogen`
permite 20 pedidos por dia e a bateria completa pede de 130 a 170. Ela grava o progresso pergunta a
pergunta e respeita a cota, então fecha em alguns dias de execução, e por isso este README ainda não
publica taxa de acerto. O relatório vivo está em [docs/bateria.md](docs/bateria.md). O critério de
decisão está escrito desde antes da primeira rodada em [docs/definicao-de-pronto.md](docs/definicao-de-pronto.md):
a consulta SQL livre fica se o acerto nas 18 perguntas do escopo for de pelo menos 75% nas três
rodadas, com no máximo um erro silencioso por rodada.

## Custo

**Zero.** Rodar o portal não tem custo recorrente de infraestrutura, porque tudo roda na máquina
local, sem hospedagem, banco gerenciado nem serviço pago. O agente usa o plano gratuito do Gemini, sem
faturamento ativado, então nem a bateria inteira gera cobrança; o limite é de uso, por minuto e por
dia, e não de dinheiro. Quem trocar para um provedor pago passa a pagar o consumo da própria conta.
O ditado por voz usa o reconhecimento do navegador e também não custa nada.

## Telas

Capturas do portal rodando em localhost, a 1440 por 900, com a base sintética.

| Visão geral comercial | Vendedores e regiões |
|---|---|
| ![Visão geral comercial](docs/img/visao-geral.png) | ![Vendedores e regiões](docs/img/vendedores-e-regioes.png) |
| **Agente sobre os dados** | **Monitoramento da base** |
| ![Agente respondendo com a consulta SQL aberta](docs/img/agente.png) | ![Monitoramento da carga](docs/img/monitoramento.png) |

## Definição de pronto

O que precisa valer para uma história, para a avaliação do agente e para o projeto inteiro está em
[docs/definicao-de-pronto.md](docs/definicao-de-pronto.md).

## Limitações

Esta seção cresce com o projeto. O que já está decidido para a v1:

- **Ações da administração não entram no log.** O log de acesso registra só entrada, saída, página
  aberta e acesso negado. Criar usuário, mudar perfil, desativar e reativar não deixam registro de
  quem fez nem de quando; a auditoria dessas ações fica fora da v1.
- **Power BI só documentado.** Nenhum relatório é incorporado e as variáveis `POWERBI_*` não são
  lidas pelo servidor. O embed executado fica para depois da v1.
- **Ditado depende do serviço do navegador.** No Chrome e no Edge o áudio do ditado é transcrito nos
  servidores do fabricante do navegador, e por isso o ditado precisa de internet e segue a política
  de privacidade dele. O portal não toca no áudio. Quem não quiser esse caminho digita a pergunta.

## Licença

[MIT](LICENSE), © 2026 Matheus Belmonte.
