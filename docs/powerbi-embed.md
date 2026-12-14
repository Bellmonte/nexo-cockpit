# Power BI incorporado ao Nexo

Este documento explica como um relatório Power BI entraria no portal do Nexo, o que cada forma de
incorporar exige de quem contrata e o que o Nexo teria de fazer para executar o embed. Ele cobre o
RF-38 do PRD e é a versão longa da página Power BI do portal, que analista e administrador abrem pelo
menu.

> **Nesta versão o embed é só documentado.** O portal não carrega relatório, não chama nenhum serviço da Microsoft e não lê nenhuma das variáveis descritas aqui. O embed executado é item da v1.1 em diante, sem ordem definida.

O documento descreve um produto da etapa 1, que roda na máquina de quem usa. Os itens marcados com
"a conferir na documentação da Microsoft" não foram verificados na fonte oficial e precisam ser
confirmados antes de qualquer proposta a cliente: nome de licença, tipo de capacidade, preço, limite
e configuração do locatário mudam com o tempo e não são decididos pelo Nexo.

## 1. Para quem isso importa

O Nexo atende dois públicos. Para a empresa que não usa Power BI, os painéis nativos do portal já
cobrem a leitura dos dados, e nada deste documento se aplica. Para a empresa que já tem relatórios
em Power BI e quer mostrá-los dentro do portal, junto do agente e dos painéis, o embed é o caminho, e
ele continua dependendo do licenciamento da Microsoft que essa empresa contrata.

## 2. Os dois modos de embed

A Microsoft trata a incorporação de relatórios em dois cenários, e o PRD cobre os dois. Na
documentação dela, os nomes costumam aparecer em inglês como "embed for your organization" (ou "user
owns data") e "embed for your customers" (ou "app owns data"), o que vale como termo de busca e fica
a conferir na documentação da Microsoft.

### 2.1 Para a organização: cada pessoa entra com a própria conta

**Como funciona.** Quem abre o relatório dentro do Nexo também se identifica com a conta Microsoft da
organização. O Power BI reconhece a pessoa e mostra o que ela já teria permissão de ver no próprio
Power BI, inclusive a segurança por linha definida no modelo. O Nexo só oferece o lugar onde o
relatório aparece, e a regra de quem vê o quê continua no ambiente Microsoft do cliente.

**O que exige do cliente.**

- Um locatário Microsoft com o serviço Power BI em uso.
- Um workspace com o relatório publicado, e acesso de cada pessoa a esse workspace ou ao relatório.
- Um registro de aplicativo no diretório da Microsoft do locatário, com permissão delegada para o serviço do Power BI
  e o endereço de retorno do portal cadastrado. Se o consentimento dessa permissão precisa de um
  administrador do locatário fica a conferir na documentação da Microsoft.
- Licença do Power BI para cada pessoa que vê o relatório, ou o workspace numa capacidade que
  dispense essa licença para quem só visualiza. O tipo de licença e o tipo de capacidade ficam a
  conferir na documentação da Microsoft.

**O que o Nexo faria.**

- Um botão para entrar com a conta Microsoft, separado da entrada do portal, já que os perfis do Nexo
  continuam valendo para o resto das telas.
- Obter, em nome da pessoa, o token de acesso ao relatório.
- Servir pelo próprio portal a biblioteca de cliente do Power BI, sem buscar script em origem de
  terceiro, e abrir o relatório no espaço reservado da página.
- Liberar na política de segurança de conteúdo apenas as origens necessárias para o login da
  Microsoft e para o relatório, que ficam a conferir na documentação da Microsoft.

### 2.2 Para clientes: o aplicativo é dono do acesso

**Como funciona.** Quem vê o relatório não precisa de conta Microsoft. O servidor do Nexo se
autentica no Power BI com uma identidade própria do aplicativo, gera um token de incorporação de curta
duração para aquele relatório e entrega só esse token ao navegador. Quem decide quem vê é a matriz de
perfis do Nexo. Se o relatório precisa mostrar dado diferente para cada usuário, o servidor informa a
identidade e o papel ao gerar o token, mecanismo que a Microsoft chama de identidade efetiva e que fica
a conferir na documentação da Microsoft.

**O que exige do cliente.**

- Um locatário Microsoft com o serviço Power BI.
- Um workspace com o relatório publicado, atribuído a uma capacidade dedicada. Sem capacidade, o token
  de incorporação tende a servir só para desenvolvimento e teste, com limite de uso. Esse limite, o
  tipo de capacidade e o preço ficam a conferir na documentação da Microsoft.
- Um registro de aplicativo no diretório da Microsoft do locatário com segredo ou certificado, usado como entidade de
  serviço.
- A configuração do locatário que permite a entidade de serviço usar as APIs do Power BI, e a
  entidade adicionada ao workspace com permissão suficiente. O nome exato da configuração e a permissão
  mínima ficam a conferir na documentação da Microsoft.

**O que o Nexo faria.**

- Guardar o segredo do aplicativo só no `.env` do servidor, nunca no navegador nem no repositório.
- Expor uma rota sob `/api/power-bi`, já protegida pela matriz para analista e administrador, que
  gera o token de incorporação e devolve apenas o token, o endereço do relatório e a validade.
- Renovar o token antes de ele expirar, sem recarregar a página.
- Servir a biblioteca de cliente do Power BI pelo próprio portal e liberar na política de segurança
  de conteúdo apenas as origens necessárias, a conferir na documentação da Microsoft.

### 2.3 Os dois modos lado a lado

| | Para a organização | Para clientes |
|---|---|---|
| Quem se identifica no Power BI | cada pessoa, com a conta Microsoft dela | o aplicativo, com identidade própria |
| Quem precisa de conta Microsoft | todo mundo que vê o relatório | ninguém além de quem administra o ambiente |
| Quem decide quem vê | as permissões do Power BI | a matriz de perfis do Nexo, mais a identidade efetiva |
| Licença ou capacidade | licença por pessoa, ou capacidade que dispense, a conferir | capacidade dedicada, a conferir |
| Segredo no servidor | não é o centro do modo | sim, o segredo do aplicativo |
| Quando faz sentido | equipe interna que já tem Power BI | portal para cliente ou parceiro de quem contrata |

## 3. Por que o Nexo não promete economia de licença

Incorporar um relatório não muda o que a Microsoft cobra para ele ser visto. No modo para a
organização, cada pessoa continua precisando da licença dela ou de uma capacidade que dispense essa
licença. No modo para clientes, a capacidade dedicada é paga por quem contrata e tem custo próprio. Em
nenhum dos dois casos o Nexo fica no lugar do licenciamento, e qualquer conta que mostre economia
precisaria partir do contrato do cliente com a Microsoft, que o Nexo não conhece nem controla.

O que o Nexo acrescenta é outra coisa: o portal com a cara da empresa, os painéis nativos que não
dependem de Power BI, o agente que responde perguntas sobre os dados, o monitoramento da carga e o
serviço em volta disso. Quem já tem Power BI pode usar o Nexo para não expor o ambiente Microsoft
inteiro a quem só precisa ver alguns relatórios, mas essa decisão é de organização e de segurança, e
não de custo de licença.

## 4. Como integrar um relatório próprio

Os passos abaixo descrevem a integração quando o embed for executado. Nesta versão os passos 1 a 4
podem ser feitos no ambiente Microsoft, mas o passo 5 não tem efeito, porque o servidor ainda não lê
as variáveis.

1. **Escolher o modo.** Equipe interna que já tem Power BI tende ao modo para a organização. Portal
   aberto a quem não tem conta Microsoft exige o modo para clientes.
2. **Publicar o relatório num workspace** do locatário do cliente, com o modelo de dados e a segurança
   por linha, se houver, já definidos no Power BI.
3. **Registrar o aplicativo no diretório da Microsoft do cliente**, com as permissões do modo escolhido. No
   modo para clientes, gerar o segredo ou o certificado e liberar a entidade de serviço no workspace.
4. **Garantir a licença ou a capacidade** que o modo exige, conforme a seção 2.
5. **Preencher as variáveis no `.env`** do servidor, nunca no `.env.example`, que fica sem valor.

| Variável | Para que serve | Modo |
|---|---|---|
| `POWERBI_MODO` | escolhe o modo: `organizacao` ou `clientes` | os dois |
| `POWERBI_TENANT_ID` | identificador do locatário Microsoft do cliente | os dois |
| `POWERBI_APLICATIVO_ID` | identificador do registro de aplicativo | os dois |
| `POWERBI_APLICATIVO_SEGREDO` | segredo do aplicativo, lido só pelo servidor | para clientes |
| `POWERBI_WORKSPACE_ID` | identificador do workspace onde o relatório está publicado | os dois |
| `POWERBI_RELATORIO_ID` | identificador do relatório a incorporar | os dois |

Nenhum desses valores entra no repositório, em teste, em print ou em documento. Identificador de
locatário, de aplicativo, de workspace e de relatório é dado do ambiente do cliente e fica só no
`.env` da máquina onde o portal roda.

## 5. O que muda no portal quando o embed for executado

Hoje a política de segurança de conteúdo do portal não aceita nenhuma origem de terceiro e bloqueia
qualquer quadro incorporado (`frame-src 'none'`), e um teste automatizado confere isso na página Power
BI. O embed executado mexe nessa política, e por isso ele passa antes por revisão de arquitetura e
de segurança. As mudanças previstas são:

- abrir `frame-src` e `connect-src` só para as origens do Power BI e do login da Microsoft, a conferir
  na documentação da Microsoft, e só nas respostas da página Power BI se der para limitar assim;
- copiar a biblioteca de cliente do Power BI para `publico/js/vendor/`, como já acontece com o
  Chart.js, em vez de buscá-la numa CDN;
- criar a rota do token sob `/api/power-bi`, com o segredo lido do ambiente e nunca registrado em log;
- trocar o espaço reservado da página pelo relatório, mantendo a mesma proporção para a página não
  mudar de lugar quando ele carrega.

## 6. Limites desta versão

- Nenhum relatório é carregado e nenhuma chamada à Microsoft é feita, em nenhum perfil.
- As variáveis `POWERBI_*` são documentadas e ainda não são lidas pelo servidor.
- Preço, nome de licença, tipo de capacidade e limite de uso não aparecem aqui de propósito, porque
  dependem do contrato de cada cliente e mudam com o tempo.
- O gestor não abre a página Power BI nem baixa o conteúdo dela. O acesso é de analista e
  administrador, e a tentativa do gestor entra no log como acesso negado.
