# Nexo, cockpit de dados

O Nexo é um portal que roda na sua máquina e reúne num lugar só painéis nativos, um agente
conversacional que responde perguntas sobre os dados, uma área administrativa e o monitoramento da
atualização da base. Ele foi pensado para dois tipos de empresa: a pequena ou média que não tem
orçamento para montar um ecossistema de BI completo, e a que já usa Power BI e prefere não expor o
próprio ambiente. O diferencial está no assistente sobre os dados e no portal com a cara da empresa.
Em painel puro, ferramentas como Metabase e Looker Studio já resolvem bem, e o Nexo não tenta
competir nesse ponto.

> **Dados 100% fictícios.** A base é um star schema comercial sintético, gerado pelo [gerador-de-dados](https://github.com/Bellmonte/gerador-de-dados). Nomes de cliente, produto e vendedor são sorteados e não têm relação com pessoa ou empresa real.

## Situação do projeto

O portal está em construção. Hoje já funcionam a base analítica local, a carga atômica validada
contra o manifesto, o registro de cada carga, os usuários de demonstração e um servidor mínimo que
responde o estado da base. Painéis, agente, monitoramento, notificações, administração e a página
de Power BI entram nas próximas versões, e as seções correspondentes deste README estão marcadas
como em construção.

## Pré-requisitos

- **Node.js 24 LTS** (o `npm` vem junto). Confira com `node --version`.
- **Git**, para clonar o repositório.
- Nenhuma chave, conta ou serviço externo. O portal sobe e carrega a base sem internet.

Testado no Windows 11. Linux e macOS usam os mesmos comandos, mas ainda não foram conferidos numa
máquina limpa.

## Como subir do zero

```bash
git clone https://github.com/Bellmonte/nexo-cockpit.git
cd nexo-cockpit
npm ci
npm start
```

Abra `http://localhost:3000`. A página inicial mostra a data de corte e a origem da base carregada.
Na primeira subida o servidor carrega o snapshot, o que leva poucos segundos.

Sem arquivo `.env`, o Node escreve no terminal que não o encontrou e segue com os valores padrão.
Para mudar porta, modo da base ou, mais adiante, configurar o agente, copie o modelo e preencha só o
que quiser:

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
| `feed` | arquivos que o gerador publica todo dia | em construção |

O modo é escolhido em `BASE_MODO`. No modo `snapshot` a data é fixa de propósito: a base é de
demonstração e nunca aparece como atrasada.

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
| `npm run restaurar-demo` | volta os usuários de demonstração ao estado inicial |
| `npm run atualizar-snapshot -- --gerador <pasta>` | regera o snapshot com o gerador-de-dados (ver abaixo) |

### Usuários de demonstração

São seis pessoas fictícias, duas por perfil: gestor, analista e administrador. A entrada no portal
será por escolha de usuário, sem senha, e com o aviso de que a autenticação é simulada e não serve
para produção.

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
- **base da aplicação**: modo WAL, migração, usuários de demonstração e restauração.

## Estrutura

| Pasta | O que guarda |
|---|---|
| `servidor/` | aplicação Express: `rotas/`, `middleware/`, `base-analitica/` (carga e leitura do DuckDB) e `app-db/` (base da aplicação em `node:sqlite`) |
| `publico/` | arquivos servidos ao navegador, sem etapa de build |
| `dados/snapshot/comercial/` | os seis CSVs, o manifesto e o aviso de dado fictício |
| `scripts/` | carga, restauração da demonstração e atualização do snapshot |
| `testes/` | testes automatizados |
| `docs/` | definição de pronto e documentação de apoio |

## Agente sobre os dados

Em construção. O agente vai responder em linguagem natural consultando a base por SQL somente
leitura, com a consulta e as linhas exibidas junto da resposta. Provedor e modelo serão escolhidos
por variável de ambiente, e sem chave o resto do portal funciona normalmente.

## Bateria de avaliação

Em construção. Vinte perguntas com gabarito em SQL, rodadas contra o snapshot, com o resultado de
cada rodada publicado aqui.

## Custo

Em construção. Rodar o portal não tem custo recorrente de infraestrutura, porque tudo roda na
máquina local. O uso da API do provedor do agente é pago por consumo na conta de quem configura, e
o custo medido de uma pergunta típica e de uma rodada da bateria entra aqui junto com o agente.

## Vídeo de demonstração

Em construção.

## Definição de pronto

O que precisa valer para uma história, para a avaliação do agente e para o projeto inteiro está em
[docs/definicao-de-pronto.md](docs/definicao-de-pronto.md).

## Licença

[MIT](LICENSE), © 2026 Matheus Belmonte.
