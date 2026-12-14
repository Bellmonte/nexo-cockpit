# Design do Nexo

Este documento fecha o comportamento e a aparência das telas do Nexo, do celular de 360 px à TV de
1920 por 1080. Ele é a referência de quem implementa a interface: diz o que cada tela precisa
resolver, como ela se organiza em cada largura, quais são os quatro estados de cada uma (carregando,
vazia, com erro e com conteúdo, mais o aviso de base offline ou de demonstração) e quais tokens
visuais valem para tudo. Os tokens estão em [`publico/css/tokens.css`](../publico/css/tokens.css), e
o [`mockup-visao-geral.html`](mockup-visao-geral.html) desenha a Visão geral comercial em HTML
estático.

O Nexo é um entregável de etapa 1, que roda na máquina de quem clona, sem hospedagem. Nada aqui
depende de serviço externo: fonte, ícone, gráfico e imagem são servidos pelo próprio portal, dentro
da política de segurança de conteúdo que ele já aplica.

## 1. A tarefa de cada tela

Quem abre o Nexo quer uma resposta rápida sobre as vendas, seja num celular no meio do dia, seja numa
TV de sala de reunião com dois minutos de atenção. A hierarquia de cada tela sai da frase abaixo: a
ação principal fica visível sem rolagem, o secundário fica alcançável e o resto não entra.

| Tela | Quem usa | O que a pessoa veio fazer | Ação principal |
|---|---|---|---|
| Entrada | todos | entrar como um usuário de demonstração | escolher o usuário |
| Visão geral comercial | todos | saber como estão receita e margem e de onde a receita vem | ler os indicadores e ajustar período e região |
| Vendedores e regiões | todos | ver quem gera a receita e com que margem | ler o ranking de vendedores |
| Agente | todos | perguntar sobre os dados em linguagem natural | enviar a pergunta |
| Notificações | todos | saber o que mudou na base | marcar como lida |
| Monitoramento | analista e administrador | saber se a base está em dia | ler o status; o administrador atualiza agora |
| Power BI | analista e administrador | entender como o embed funcionaria | ler os dois modos |
| Administração | administrador | gerir usuários, ler o log e os feedbacks | criar ou mudar o perfil de um usuário |

## 2. Identidade e tokens

### 2.1 Conceito

O portal segue a linha visual B&B Vector, a mesma dos painéis comerciais da marca: leitura de
relatório de diretoria, com fundo cinza muito claro, uma faixa de cabeçalho azul acinzentada com a
marca, conteúdo em blocos brancos de contorno fino, raio pequeno e sombra leve, e uma única cor de
destaque, o azul petróleo `#1D5A8C`, reservada para a ação e para o dado que importa. A leitura de
cada painel desce numa ordem fixa: pergunta da página, indicadores, tendência no tempo, composição e
detalhe. Cor só carrega significado (ação, destaque, sucesso, atenção, erro), e nenhuma informação
depende só dela: toda variação tem sinal e seta, todo status tem ícone e texto, toda série tem forma
própria ou rótulo escrito.

Ficam de fora gradiente, ícone decorativo, emoji e imagem de fundo.

### 2.2 Paleta

O contraste foi calculado pela fórmula de luminância relativa da WCAG 2.2, com os valores
arredondados para baixo na primeira casa. Texto pede 4,5:1, e borda de campo, ícone que informa e
série de gráfico pedem 3:1.

**Neutros**

| Token | Hex | Uso | Contraste conferido |
|---|---|---|---|
| `--cor-tinta` | `#1B2430` | texto principal, valor, célula de tabela | 15,6:1 no branco; 14,3:1 no fundo da página |
| `--cor-tinta-marca` | `#16263D` | marca, título da página, item de menu atual | 15,2:1 no branco; 13,0:1 no cabeçalho |
| `--cor-tinta-secundaria` | `#3D4756` | rótulo, cabeçalho de tabela, item de menu | 9,4:1 no branco; 8,0:1 no cabeçalho |
| `--cor-tinta-suave` | `#5F6B7A` | subtítulo, eixo, legenda, metadado, rodapé | 5,4:1 no branco; 4,9:1 no fundo da página; 4,6:1 no cabeçalho; 4,7:1 no fundo de ação |
| `--cor-superficie` | `#FFFFFF` | bloco, menu lateral, campo | |
| `--cor-fundo` | `#F3F5F8` | fundo da página, hover neutro | |
| `--cor-cabecalho` | `#E8EEF5` | faixa do cabeçalho | |
| `--cor-borda` | `#DDE2E8` | contorno de bloco e divisória | decorativa, nunca separa sozinha um controle |
| `--cor-borda-campo` | `#7D8796` | contorno de campo, de botão secundário e da área reservada | 3,6:1 no branco |
| `--cor-grade` | `#EDF0F3` | grade de gráfico, linha de tabela, fundo de etiqueta neutra | etiqueta neutra: texto secundário 8,2:1 |

**Ação**

| Token | Hex | Uso | Contraste conferido |
|---|---|---|---|
| `--cor-acao` | `#1D5A8C` | botão primário, link, anel de foco, série principal | 7,2:1 no branco; 6,6:1 no fundo da página; 6,2:1 no cabeçalho; branco sobre ela 7,2:1 |
| `--cor-acao-hover` | `#174A73` | hover do primário | branco sobre ela 9,2:1 |
| `--cor-acao-ativa` | `#123A5A` | pressionado | acima de 9:1 |
| `--cor-acao-fundo` | `#E8F0F8` | item de menu atual, filtro fora do padrão, balão da pergunta, aviso informativo | ação sobre ele 6,3:1; tinta 13,6:1 |
| `--cor-destaque-claro` | `#C9D8E8` | barra de dado atrás do valor em tabela | tinta sobre ela 10,7:1 |

**Semânticas.** Cada uma tem a cor do texto e um fundo claro em hex fixo, sem transparência, para o
contraste não depender do que está atrás.

| Papel | Texto e ícone | Fundo | Contraste conferido |
|---|---|---|---|
| Sucesso | `#1E7A4C` | `#E9F2ED` | 5,3:1 no branco; 4,6:1 no fundo de sucesso |
| Atenção | ícone e borda `#9A6700`, texto `#7A5200` | `#F5F0E6` | texto 7,1:1 no branco e 6,2:1 no fundo de atenção; ícone 4,2:1 no fundo |
| Erro | `#B3261E` | `#F7E9E9` | 6,5:1 no branco; 5,5:1 no fundo de erro; branco sobre ele 6,5:1 |
| Informação | `#1D5A8C` | `#E8F0F8` | 6,3:1 no fundo informativo |

O `#9A6700` da atenção fica com 4,2:1 sobre o próprio fundo claro, abaixo do piso de texto. Por isso
o texto de atenção usa `#7A5200`, e o `#9A6700` fica só em ícone e borda, onde o piso é 3:1.

**Gráfico.** Toda série passa de 3:1 contra o branco.

| Token | Hex | Uso | Contraste no branco |
|---|---|---|---|
| `--grafico-serie-1` | `#1D5A8C` | série principal, barras de série única | 7,2:1 |
| `--grafico-serie-2` | `#C27C3A` | segunda série, sempre com forma diferente da primeira | 3,3:1 |
| `--grafico-comparacao` e `--grafico-deducao` | `#7D8796` | comparação tracejada; barra que subtrai na ponte | 3,6:1 |
| `--grafico-categoria-1` a `8` | `#1D5A8C`, `#7D8796`, `#3E8E8B`, `#C27C3A`, `#6D5E99`, `#5B8DB8`, `#7A8835`, `#A86D8C` | reservada para visual com mais de duas séries; nenhum painel da v1 usa | todas acima de 3:1 |

A segunda série usa o laranja da sequência, pulando o cinza, porque o par azul e laranja continua
distinguível para quem tem deuteranopia ou protanopia, e a linha de margem passa por cima das colunas
de receita no gráfico mensal.

**Tema escuro.** Fica fora da v1. O portal é lido de dia em escritório e em TV de sala clara, e um
segundo tema dobra a conferência de contraste e os prints de documentação. Os tokens têm nome de
papel (tinta, superfície, ação), para que o tema escuro entre depois só redefinindo as variáveis.

### 2.3 Tipografia

A linha B&B usa Segoe UI, que é fonte do Windows, tem licença proprietária e não pode ser
redistribuída num repositório aberto. O equivalente escolhido é o **Inter**, de licença SIL Open
Font License 1.1, desenhado para interface, com números tabulares (`tnum`) para coluna de valor e
desenho próximo do Segoe UI em proporção e abertura. Para a SQL do agente entra o **JetBrains
Mono**, também SIL Open Font License 1.1, que só é baixado quando um bloco de código aparece na
tela.

| Arquivo | Família | Conteúdo | Licença |
|---|---|---|---|
| `publico/fontes/inter-var-latin.woff2` | Inter, eixo de peso de 100 a 900 | subconjunto latino: ASCII, Latin-1, Latin Extended-A, pontuação geral, setas e `▲▼` | SIL OFL 1.1 |
| `publico/fontes/jetbrains-mono-regular-latin.woff2` | JetBrains Mono 400 | subconjunto latino | SIL OFL 1.1 |
| `publico/fontes/OFL-Inter.txt` e `OFL-JetBrainsMono.txt` | | texto das licenças, obrigatório na redistribuição | |

São dois arquivos de fonte, dentro do limite de quatro. A versão variável do Inter cobre os pesos 400,
600, 700 e 800 num arquivo só. Os arquivos saem dos lançamentos oficiais no GitHub de cada projeto e
o subconjunto é feito com `pyftsubset`, do fonttools, mantendo as funções `tnum`, `kern` e `liga`. Se
o `▲` e o `▼` não estiverem no Inter, o navegador busca o glifo na fonte do sistema sem quebrar nada,
mas vale conferir no subconjunto.

As declarações vão num `publico/css/fontes.css`, importado antes do `tokens.css`. A fonte de reserva
com métrica ajustada evita o salto de layout enquanto o Inter chega. Os valores de ajuste abaixo são
o ponto de partida conhecido para Inter sobre Arial, e precisam ser conferidos medindo o CLS da
entrada e da Visão geral.

```css
@font-face {
  font-family: "Inter";
  src: url("/fontes/inter-var-latin.woff2") format("woff2");
  font-weight: 100 900;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Inter Fallback";
  src: local("Arial");
  size-adjust: 107.12%;
  ascent-override: 90.44%;
  descent-override: 22.52%;
  line-gap-override: 0%;
}
@font-face {
  font-family: "JetBrains Mono";
  src: url("/fontes/jetbrains-mono-regular-latin.woff2") format("woff2");
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
```

A entrada e a Visão geral pedem o Inter com `<link rel="preload" as="font" type="font/woff2"
href="/fontes/inter-var-latin.woff2" crossorigin>` no `<head>`. O JetBrains Mono nunca é pré-carregado.

**Escala.** A raiz fica em 16 px e tudo é escrito em `rem`, para o zoom do navegador funcionar.
Nenhum texto fica abaixo de 12 px.

| Papel | Token | Tamanho | Peso | Cor |
|---|---|---|---|---|
| Marca "Nexo" no cabeçalho | `--texto-md`, `--texto-lg` a partir de 768 | 18 e 20 px | 800 | tinta da marca |
| Título da página (h1) | `--texto-lg`, `--texto-xl` a partir de 768 | 20 e 24 px | 600 | tinta da marca |
| Pergunta da página | `--texto-sm` | 14 px | 400 | tinta secundária |
| Título de bloco (h2) | `--texto-base` | 16 px | 600 | tinta |
| Subtítulo de bloco | `--texto-xs` | 12 px | 400 | tinta suave |
| Rótulo do indicador | `--texto-sm` | 14 px | 600 | tinta secundária |
| Valor do indicador | `--texto-lg` no celular, `--texto-xl` a partir de 768 | 20 e 24 px | 600, `tnum` | tinta |
| Valor do indicador principal | `--texto-xl`, `--texto-2xl` a partir de 1280 | 24 e 32 px | 600, `tnum` | tinta |
| Linha de referência do indicador | `--texto-xs` | 12 px | 400 | tinta suave |
| Corpo, resposta do agente, campo | `--texto-base` | 16 px | 400 | tinta |
| Rótulo de campo, botão, item de menu, célula | `--texto-sm` | 14 px | 600 no rótulo e botão, 400 na célula | conforme o componente |
| Eixo, legenda, etiqueta, metadado, rodapé | `--texto-xs` | 12 px | 400, 600 na etiqueta | tinta suave |
| SQL | `--texto-sm` com `--fonte-codigo` | 14 px | 400 | tinta |

Campo de formulário fica em 16 px em toda largura, para o navegador do celular não ampliar a página
ao focar. Tabela, indicador e eixo usam `font-variant-numeric: tabular-nums`.

**Regras de título**, herdadas da linha B&B: título diz o que o número é na língua de quem decide,
sem "Soma de", sem nome de coluna, sem ponto final, com a primeira letra maiúscula e o resto em
minúscula. A unidade e o recorte vão no subtítulo. Cada painel abre com uma pergunta de negócio
escrita por extenso.

### 2.4 Espaçamento, raio, sombra e movimento

| Grupo | Valores | Uso |
|---|---|---|
| Espaçamento | 4, 8, 12, 16, 24, 32, 48 e 64 px (`--espaco-1` a `--espaco-8`) | 16 entre blocos e dentro do bloco; 24 de margem do conteúdo no desktop e 16 no celular; 8 entre rótulo e campo |
| Raio | 4 campo e botão; 5 bloco, cartão e diálogo; 12 cartão de indicador; pílula para etiqueta e contador | |
| Sombra | `--sombra-bloco` nos blocos; `--sombra-flutuante` em gaveta, diálogo, aviso flutuante e menu do usuário | |
| Movimento | 120 e 200 ms com curva de saída | zerados com `prefers-reduced-motion`; gráficos sem animação em qualquer caso |

### 2.5 Pontos de quebra

| Faixa | Largura | O que muda |
|---|---|---|
| Celular | de 360 a 767 px | menu vira gaveta; cabeçalho de 56 px, não fixo; aviso de autenticação vira faixa sob o cabeçalho; uma coluna |
| Tablet | de 768 a 1279 px | menu lateral de 224 px sempre visível; cabeçalho de 64 px, fixo; duas colunas nos painéis |
| Desktop | de 1280 a 1919 px | grade de 12 colunas; nome do usuário visível no cabeçalho; filtros na mesma linha do título |
| TV | 1920 px ou mais | a Visão geral ocupa a altura da janela e cabe inteira, sem rolagem |

A 360 px nenhuma tela tem rolagem horizontal. O `html` leva `scrollbar-gutter: stable` para a página
não saltar quando a barra de rolagem aparece.

## 3. Estrutura comum

Toda tela depois da entrada tem o mesmo esqueleto, para a pessoa aprender o portal uma vez:
cabeçalho, menu, conteúdo e rodapé, com os marcos `header`, `nav`, `main` e `footer`. O primeiro
elemento focável é o link "Pular para o conteúdo", visível só ao receber foco. Cada página tem um
`h1` e `<title>` no formato "Visão geral comercial · Nexo".

### 3.1 Cabeçalho

Fundo `--cor-cabecalho`, borda inferior `--cor-borda`. Da esquerda para a direita:

1. **Menu** (só abaixo de 768): botão de 44 por 44 com ícone de três linhas e `aria-label="Abrir
   menu"`, `aria-expanded` e `aria-controls` apontando para a gaveta.
2. **Marca**: o símbolo do Nexo em SVG de 28 px, com `aria-hidden`, e a palavra "Nexo" em Inter 800.
   O conjunto é link para a Visão geral. O símbolo é um quadrado arredondado na tinta da marca com um
   N branco de traço contínuo, e mora em `publico/img/marca-nexo.svg`.
3. **Aviso de autenticação**: a partir de 768, uma etiqueta de atenção ao lado da marca, com ícone e o
   texto "Autenticação simulada, não usar em produção". Abaixo de 768, o mesmo texto vira uma faixa
   de 28 px logo sob o cabeçalho, em `--cor-atencao-fundo`, texto `--cor-atencao-texto` 12 px 600,
   centralizado, quebrando em duas linhas se precisar. O aviso nunca some e nunca pode ser fechado.
4. **Sino de notificações**: botão de 44 por 44 que abre uma lista suspensa com as cinco notificações
   mais recentes e o link "Ver todas as notificações", com `aria-expanded`, fechando com Esc (o foco
   volta ao sino), com clique fora e quando o foco sai dela. Na página de Notificações o sino fica
   marcado como atual. O contador é uma
   pílula de no mínimo 20 px de altura, fundo `--cor-erro`, texto branco 12 px 600, no canto superior
   direito do ícone, com "99+" acima de 99 e ausente quando não há não lidas. O nome acessível muda com
   o número: "Notificações, 3 não lidas" ou "Notificações, nenhuma não lida". O número é texto, então
   a cor do contador nunca é o único sinal.
5. **Usuário**: a partir de 1280, o nome e o perfil escritos ("Alice Fictícia" em 14 px 600 e
   "Gestor" em 12 px na tinta suave) e, ao lado, o botão secundário "Sair" com ícone. De 768 a 1279,
   as iniciais num círculo de 32 px seguidas do botão "Sair"; o círculo leva `title` e o nome por
   extenso num texto só para leitor de tela. Abaixo de 768, as iniciais viram botão de 44 por 44 que
   abre um menu com nome, perfil e "Sair"; o menu fecha com Esc e devolve o foco ao botão.

O cabeçalho é fixo no topo a partir de 768 e rola com a página abaixo disso, para não comer a tela
do celular. Sair não pede confirmação, porque entrar de novo leva um clique, e leva à Entrada com o
aviso "Você saiu do portal".

### 3.2 Menu lateral e gaveta

Itens, na ordem, agrupados por um rótulo de seção em 12 px 600 na tinta suave:

| Seção | Item | Perfis |
|---|---|---|
| Painéis | Visão geral | todos |
| Painéis | Vendedores e regiões | todos |
| Assistente | Agente | todos |
| Operação | Monitoramento | analista e administrador |
| Operação | Power BI | analista e administrador |
| Operação | Administração | administrador |

O item que o perfil não acessa não aparece, e o servidor continua negando a rota de qualquer jeito.
Notificações não está no menu, porque o sino já leva até lá.

Cada item tem 44 px de altura, ícone de 20 px e texto 14 px 600 na tinta secundária. No hover, o
fundo vai para `--cor-fundo` e o texto para a tinta da marca. O item atual leva `aria-current="page"`,
fundo `--cor-acao-fundo`, texto `--cor-acao` e uma barra de 4 px na cor de ação à esquerda, que é o
sinal que não depende de cor.

A partir de 768 o menu é uma coluna branca de 224 px, com borda direita `--cor-borda`, sempre aberta.
Abaixo de 768 ele é uma gaveta que entra pela esquerda, com largura de até 320 px, sobre uma camada
`--cor-sobreposicao`. A gaveta prende o foco, fecha com Esc, com o botão "Fechar menu" no topo dela e
com clique na camada, e devolve o foco ao botão Menu. Abrir não depende de gesto de arrastar.

### 3.3 Rodapé

Faixa de 40 px, texto 12 px 600 na tinta suave, centralizado: "Dados fictícios, gerados para
demonstração · Nexo, por B&B Vector". Na tela do agente o rodapé vira uma linha sob a caixa de
pergunta (ver 5.7), para a conversa ocupar a altura da janela.

### 3.4 Selo da base

Todo painel, a tela do agente e o monitoramento mostram de qual base vêm os números. O selo é uma
linha curta logo abaixo do título da página: uma etiqueta de status e o texto "Data de corte
31/10/2026 · origem: snapshot". A etiqueta segue a tabela abaixo.

| Situação | Etiqueta | Faixa de aviso no topo do conteúdo |
|---|---|---|
| modo snapshot | informação, "Base de demonstração, data fixa" | nenhuma; é o estado normal da demonstração |
| feed em dia | sucesso, "Em dia" | nenhuma |
| feed atrasado | atenção, "Atrasada" | atenção: "A base está atrasada. A data de corte ainda é 17/11/2026." |
| última tentativa falhou | atenção, "Usando a última carga válida" | atenção: "A última atualização falhou. Os números vêm da carga de 17/11/2026." |
| sem internet | atenção, "Modo offline" | atenção: "Modo offline. Sem acesso ao feed, o portal usa a última carga válida, de 17/11/2026." |
| carga em andamento | neutra, com ícone giratório, "Atualizando a base" | nenhuma |
| nenhuma base carregada | erro, "Base indisponível" | ver estado vazio de cada painel |

Para analista e administrador, a faixa de aviso termina com o link "Ver monitoramento". A faixa não
pode ser fechada, porque descreve o dado que está na tela.

### 3.5 Aviso flutuante

Uma região única `role="status"` no canto inferior direito a partir de 768 e centralizada embaixo no
celular, acima da área segura. Ela confirma ação otimista ("Notificação marcada como lida",
"Perfil de Carla Fictícia alterado para Gestor") com o botão "Desfazer" quando a ação volta atrás.
Fica 6 segundos, ou 10 quando tem "Desfazer", e pausa enquanto tem foco ou o mouse em cima. Falha de
ação otimista aparece aqui com ícone de erro, e o item volta ao estado anterior na própria lista.

### 3.6 Acesso negado, página não encontrada e sessão encerrada

**Acesso negado** (resposta 403). A página mantém cabeçalho e menu, para ninguém se perder. Título
"Esta área não faz parte do seu perfil". Texto: "Você entrou como Alice Fictícia, perfil Gestor. O
Monitoramento é aberto aos perfis Analista e Administrador. O acesso foi registrado." Ações: botão
primário "Voltar para a Visão geral" e botão secundário "Trocar de usuário", que sai e leva à
Entrada. A página não carrega nenhum código da área negada.

**Página não encontrada** (404). Mesma moldura, título "Página não encontrada" e o botão "Voltar para
a Visão geral".

**Sessão encerrada.** Qualquer resposta 401 leva à Entrada com o aviso informativo "Sua sessão
terminou. Escolha um usuário para entrar de novo."

## 4. Regras gerais dos estados

**Carregando.** O esqueleto está no HTML que chega do servidor, com a mesma altura e largura do
conteúdo final: cartão de indicador com 104 px, gráfico com a altura do seu bloco, tabela com o número
de linhas que vai ter (ou dez linhas de 44 px quando não se sabe). O título e o subtítulo de cada
bloco já vêm escritos, e só o dado é esqueleto. Os blocos de esqueleto usam `--cor-esqueleto` com um
brilho lento, que vira bloco parado com `prefers-reduced-motion`. A região que carrega leva
`aria-busy="true"` e um texto só para leitor de tela, como "Carregando a visão geral".

Depois da primeira carga, trocar filtro **não** volta ao esqueleto. O conteúdo anterior continua na
tela, o resumo do filtro mostra "Atualizando" com um ícone pequeno, e os números trocam no lugar. Isso
evita piscar e salto de layout.

**Vazio.** Todo estado vazio diz por que está vazio e o que fazer para sair dele, com um botão quando
a saída é uma ação.

**Erro.** O erro aparece onde aconteceu: no bloco que falhou, no campo que errou, na mensagem do
agente que caiu. Cada erro diz o que houve em português comum e oferece "Tentar de novo" quando
tentar de novo pode resolver. Nenhuma mensagem mostra pilha de erro, caminho de arquivo, chave ou
nome de variável com valor.

**Offline e base de demonstração.** Seguem o selo e a faixa de 3.4 em toda tela que mostra número.

## 5. Telas

### 5.1 Entrada

**Tarefa:** entrar como um dos usuários de demonstração, sabendo o que cada perfil acessa.

**Hierarquia.** Fundo `--cor-fundo` e um cartão branco centralizado de até 30 rem. No topo, a marca.
Logo abaixo, o aviso de atenção, que é a primeira coisa lida: "Autenticação simulada, não usar em
produção. Qualquer pessoa com acesso a este endereço entra como qualquer usuário." Depois o título
"Escolha um usuário de demonstração" e três grupos, um por perfil, cada um com o nome do perfil em
16 px 600 e uma linha do que ele acessa:

| Perfil | Linha do grupo |
|---|---|
| Gestor | "Painéis, agente e notificações." |
| Analista | "Tudo do gestor, mais o monitoramento e a página de Power BI." |
| Administrador | "Tudo do analista, mais atualizar a base e administrar usuários." |

Cada usuário é um botão de largura total e 56 px de altura, com as iniciais num círculo, o nome em
16 px 600 e o perfil em 12 px. O botão inteiro é o alvo. Rodapé "Dados fictícios" no fim da página.

**Fluxo que dá certo.** A pessoa abre o endereço, lê o aviso, toca no usuário, o botão mostra
"Entrando" com o ícone giratório e a página leva à Visão geral. Quem já tem sessão vai direto para a
Visão geral.

**O que dá errado.** Se a entrada falhar, a mensagem aparece logo abaixo do botão tocado, em erro:
"Não foi possível entrar como Alice Fictícia. Tente de novo." Se o usuário foi desativado entre o
carregamento e o toque, a mensagem é "Este usuário foi desativado. Escolha outro." e a lista
recarrega.

| Estado | O que aparece |
|---|---|
| Carregando | os três grupos com título e descrição já escritos e dois botões de esqueleto de 56 px em cada |
| Vazio | "Nenhum usuário ativo. Para recriar os seis usuários de demonstração, rode `npm run restaurar-demo` no terminal e recarregue a página." com o botão "Recarregar" |
| Erro | "O servidor do portal não respondeu. Confira se o terminal onde você rodou `npm start` continua aberto." com o botão "Tentar de novo" |
| Conteúdo | os seis usuários em três grupos |

A tela é igual em todas as larguras, com o cartão encostando nas margens de 16 px no celular.

### 5.2 Barra de filtros

Comum aos dois painéis, sempre visível, e nunca escondida atrás de botão.

| Controle | Tipo | Opções | Padrão |
|---|---|---|---|
| Período | `select` com rótulo visível | Toda a base; Últimos 3 meses; Últimos 6 meses; Últimos 12 meses; Ano de 2026; Ano de 2025; Ano de 2024; Ano de 2023; Personalizado | Toda a base |
| De e Até | dois `select` de mês ("out/2026"), visíveis só com Personalizado | os meses da base, em ordem | primeiro e último mês da base |
| Região | `select` com rótulo visível | Todas as regiões; Centro-Oeste; Nordeste; Norte; Sudeste; Sul | Todas as regiões |
| Limpar filtros | botão secundário | | desabilitado com `aria-disabled` quando tudo está no padrão |

O padrão é a base inteira porque, sem filtro, os totais da Visão geral batem com o manifesto da base,
e esse é o estado em que a conferência é feita. Os períodos relativos contam a partir da data de
corte, e nunca da data do relógio. A lista de anos sai do calendário da base.

Abaixo dos controles fica o **resumo do filtro**, em 12 px na tinta suave, com `aria-live="polite"`:
"Nov/2023 a out/2026, todas as regiões". Ele resolve o que o período relativo não mostra. Enquanto a
consulta roda, o resumo ganha "Atualizando".

**Comportamento.** O filtro aplica sozinho, sem botão Aplicar, com espera de 300 ms depois da última
mudança. A espera existe porque, no Chrome do Windows, a seta do teclado num `select` fechado troca o
valor e dispara a mudança a cada toque. Uma consulta nova cancela a anterior. Os filtros ficam na URL
(`?periodo=12m&regiao=Sul`, ou `?periodo=personalizado&de=2026-08&ate=2026-10`) e numa cópia na
sessão, então atualizar a página, voltar no navegador e passar de um painel para o outro mantêm o
filtro. Controle fora do padrão leva contorno `--cor-acao` e fundo `--cor-acao-fundo`, como pista de
que há filtro ativo, e o resumo escrito repete a informação.

**Erro de campo.** Se Até ficar antes de De, a mensagem aparece abaixo do Até, com ícone, em erro:
"O mês final precisa ser igual ou posterior ao inicial." O campo leva `aria-invalid`, a mensagem é
ligada por `aria-describedby`, e nenhuma consulta sai até o par ficar válido.

**Por largura.** Abaixo de 768, cada controle ocupa a largura toda, um sob o outro, e De e Até
dividem uma linha. De 768 a 1279, Período e Região dividem uma linha sob o título, e Limpar fica ao
lado. A partir de 1280, os controles sobem para a mesma linha do título, alinhados à direita, com o
rótulo em cima, e o resumo desce para a linha do selo da base, alinhado à direita, para a linha do
título caber em 64 px. A barra não é fixa ao rolar em nenhuma largura.

### 5.3 Visão geral comercial

**Tarefa:** saber, em dois minutos, como estão receita e margem e de onde a receita vem.

Título "Visão geral comercial". Pergunta: "Como estão a receita e a margem, e de onde vem a
receita?". Abaixo, o selo da base.

**Indicadores.** Sete cartões, com o principal em largura dupla.

| Ordem | Rótulo | Valor | Linha de referência |
|---|---|---|---|
| 1, principal | Receita líquida | R$ 104,1 Mi | "Receita bruta menos descontos" |
| 2 | Margem | R$ 42,4 Mi | "Receita líquida menos custo" |
| 3 | Margem % | 40,7% | "Sobre a receita líquida" |
| 4 | Receita bruta | R$ 111,3 Mi | "Antes dos descontos" |
| 5 | Desconto | R$ 7,2 Mi | "6,5% da receita bruta" |
| 6 | Custo | R$ 61,7 Mi | "59,3% da receita líquida" |
| 7 | Quantidade | 376.712 | "Unidades vendidas" |

Os valores do quadro são os do snapshot sem filtro, servem de exemplo e saem da base. O cartão é
branco, raio 12, sombra de bloco, barra de 4 px na cor de ação à esquerda, 104 px de altura e 16 px
de respiro. O valor exato, com centavos, vai num texto só para leitor de tela dentro do cartão e na
tabela da ponte da receita (ver 5.3, visual 2). Com filtro sem venda, o valor vira hífen e a
referência diz "Sem vendas neste filtro".

**Visuais.**

| Nº | Título | Subtítulo | Tipo |
|---|---|---|---|
| 1 | Receita líquida e margem por mês | "Colunas: receita líquida · linha: margem" | colunas e linha |
| 2 | Da receita bruta à margem | "Quanto sai em desconto e em custo" | ponte (barras flutuantes) |
| 3 | Receita líquida por linha de produto | "Margem % no rótulo" | barras horizontais |
| 4 | Receita líquida por porte de cliente | "Margem % no rótulo" | barras horizontais |
| 5 | Receita líquida por região | "Região da venda · participação no rótulo" | barras horizontais |

Os seis conjuntos de dado (indicadores e cinco visuais) vêm de um endpoint agregado único ou de
chamadas em paralelo, nunca em sequência.

**Por largura.**

| Faixa | Indicadores | Visuais |
|---|---|---|
| Celular | 2 colunas; o principal ocupa as duas | uma coluna; gráfico mensal com 280 px, os demais com 260 px |
| Tablet | 2 colunas; o principal ocupa as duas | 2 colunas: mensal na largura toda, depois ponte e linha de produto, depois porte e região, todos com 280 px |
| Desktop | 4 colunas: principal (2), margem, margem %; depois bruta, desconto, custo, quantidade | 12 colunas: mensal (8) e ponte (4) numa linha; linha de produto, porte e região (4 cada) na seguinte; 320 px por linha; a página pode rolar |
| TV | 8 colunas numa linha: principal (2) e os seis restantes (1 cada) | a mesma grade de 12 colunas, com as duas linhas dividindo a altura que sobra |

**Como cabe na TV.** A partir de 1920 px de largura e 872 px de altura (`@media (min-width: 1920px)
and (min-height: 872px)`), a área de conteúdo tem a altura da janela menos cabeçalho e rodapé, e as
duas linhas de visual usam `minmax(240px, 1fr)`. Na janela de 1920 por 1080 (tela
cheia, que é o modo da TV), a conta é: 64 de cabeçalho, 24 de respiro, 64 da linha de título e
filtros, 8, 24 do selo, 16, 104 dos indicadores, 16, duas linhas de 344, 16 entre elas, 16 de
respiro e 40 de rodapé, somando 1080. Numa janela maximizada com a barra do navegador, por volta de
1920 por 940, as linhas descem para perto de 274 px e tudo continua cabendo. Abaixo de 872 px de
altura as linhas chegariam ao mínimo de 240 px, então a regra de altura deixa de valer, os blocos
voltam aos 320 px do desktop e a página rola, sem cortar nada. Na TV, os valores dos seis
indicadores comuns ficam em 24 px e o do principal em 32 px, cada indicador comum tem cerca de 188
px de largura, que cabe "R$ 111,3 Mi" com folga, e o título de bloco não quebra linha.

**Estados.**

| Estado | O que aparece |
|---|---|
| Carregando | moldura inteira com títulos escritos; indicadores e áreas de gráfico em esqueleto do tamanho final |
| Vazio por filtro | indicadores com hífen; cada visual com o título e, no centro, "Sem vendas neste filtro"; o botão "Limpar filtros" está à vista na barra |
| Vazio por falta de base | no lugar dos visuais, um bloco único: "A base ainda não foi carregada." Se há carga em andamento: "A primeira carga está em andamento. Esta página atualiza sozinha." Para o administrador, o botão "Ir para o monitoramento" |
| Erro em um visual | só aquele bloco mostra "Não foi possível carregar este gráfico." e o botão "Tentar de novo"; o resto segue |
| Erro geral | uma faixa de erro no topo do conteúdo: "O servidor do portal não respondeu. Os números na tela podem estar desatualizados." com "Tentar de novo"; o conteúdo anterior, se houver, continua |
| Offline ou demonstração | selo e faixa de 3.4 |
| Conteúdo | o mockup |

### 5.4 Vendedores e regiões

**Tarefa:** ver quem gera a receita e com que margem, por vendedor e por região.

Título "Vendedores e regiões". Pergunta: "Quem gera a receita, e com que margem?". Selo da base e a
mesma barra de filtros.

**Visuais.**

| Nº | Título | Subtítulo | Tipo |
|---|---|---|---|
| 1 | Receita líquida e margem por região | "Região da venda" | barras horizontais agrupadas, duas séries |
| 2 | Regiões | "Participação na receita comparada ao peso de mercado" | tabela |
| 3 | Ranking de vendedores | "Do maior para o menor na coluna escolhida" | tabela ordenável |

A tabela de regiões tem Região, Receita líquida, Margem, Margem %, Participação, Peso de mercado e
Diferença. A diferença sai em pontos percentuais com seta e sinal ("▲ +3,1 p.p.", "▼ -2,4 p.p."), em
sucesso quando a região vende acima do peso de mercado e em erro quando vende abaixo. A linha de
total fica em 600 sobre `--cor-fundo`.

O ranking tem Posição, Vendedor, Região do vendedor, Receita líquida, Margem, Margem % e Quantidade.
A coluna Receita líquida leva a barra de dado em `--cor-destaque-claro` atrás do valor, proporcional
ao maior valor da lista. O cabeçalho das colunas de número é um botão que ordena: o primeiro toque
ordena do maior para o menor, o segundo inverte, e o `th` leva `aria-sort`. A posição acompanha a
ordenação. A ordem inicial é por receita líquida. A lista inteira cabe sem paginação (16 vendedores
no snapshot); acima de 50 linhas, entra a paginação de 5.8.

**Por largura.** Celular e tablet: os três blocos em uma coluna. Desktop e TV: barras (5 de 12
colunas) e tabela de regiões (7 de 12) na primeira linha, com 340 px, e o ranking na largura toda
abaixo. A página rola.

No celular e no tablet, e em qualquer bloco com menos de 720 px de largura, as tabelas mantêm a
semântica de tabela e escondem colunas por prioridade, sem rolagem lateral. A 1280, a tabela de
regiões fica nas mesmas quatro colunas descritas abaixo. Regiões fica com Região, Receita líquida, Participação e Diferença. O ranking fica com
Posição, Vendedor (com a região numa segunda linha em 12 px), Receita líquida e Margem %. As colunas
escondidas somem do `th` e do `td` juntas.

**Estados.** Iguais aos da Visão geral. No vazio por filtro, o ranking mostra "Nenhum vendedor com
venda neste filtro." e a tabela de regiões só a linha de total com hífen. O esqueleto do ranking tem
dez linhas.

### 5.5 Monitoramento

**Tarefa:** saber se a base está em dia e, para o administrador, atualizar agora.

Título "Monitoramento". Pergunta: "A base está em dia?".

**Cartão de status** (topo, ação principal). Etiqueta grande de status (ícone de 20 px e texto 16 px
600), a data de corte em 24 px, e uma lista de definição com: última carga bem-sucedida (data e hora),
próxima verificação (só no modo feed), tolerância de atraso e modo da base. Horários no fuso do
navegador, com a nota "Horários no fuso deste computador". A tolerância aparece nos dois fusos:
"05:00 no seu horário (08:00 UTC)".

| Status | Etiqueta | Linha de explicação |
|---|---|---|
| em dia | sucesso, "Em dia" | "A base tem os dados de hoje." |
| atrasada | atenção, "Atrasada" | "Passou da tolerância e a data de corte ainda é anterior a hoje." |
| falha na última tentativa | erro, "Última tentativa falhou" | o motivo, e "Os painéis seguem com a carga de 17/11/2026." |
| modo offline | atenção, "Modo offline" | "Sem acesso ao feed. O portal usa a última carga válida." |
| carga em andamento | neutra com ícone giratório, "Atualizando a base" | "Começou às 09:14." |
| modo snapshot | informação, "Base de demonstração, data fixa" | "Neste modo a data de corte é fixa e a base nunca fica atrasada." |

**Atualizar agora** (só administrador). Botão primário no cartão de status. Não pede confirmação,
porque a carga é atômica e, se falhar, a base anterior continua em uso. Ao tocar, o botão fica
desabilitado com "Atualizando", o status passa a "Atualizando a base" e a página consulta o estado a
cada 2 segundos. No fim, o aviso flutuante diz "Carga concluída: dados até 18/11/2026", "Carga
concluída: nada mudou desde a última" ou, em falha, o cartão mostra o status de erro com o motivo. O
analista vê o mesmo cartão sem o botão e sem texto sobre ele.

**Histórico.** Tabela "Últimas 7 execuções" com Início, Fim, Duração, Gatilho (Subida, Manual,
Agendada, Comando), Resultado e Data de corte. O resultado é etiqueta com ícone: sucesso "Dado novo",
neutra "Sem alteração", erro "Falha", neutra "Em andamento". Na falha, o motivo vem numa segunda linha
da mesma célula, em 12 px, quebrando o texto.

**Por largura.** Desktop e TV: cartão de status (5 de 12) e, ao lado, o bloco "Como o status é
decidido" (7 de 12), um texto curto que explica tolerância, atraso e o modo snapshot; histórico na
largura toda abaixo. Tablet e celular: tudo em uma coluna. No celular, o histórico fica com Início,
Resultado (com o motivo embaixo) e Data de corte.

| Estado | O que aparece |
|---|---|
| Carregando | cartão de status com rótulos escritos e valores em esqueleto; histórico com 7 linhas de esqueleto |
| Vazio | "Nenhuma carga registrada ainda. A primeira roda quando o portal sobe." e, para o administrador, o botão "Atualizar agora" |
| Erro | "Não foi possível ler o estado da base." com "Tentar de novo" |
| Conteúdo | cartão, explicação e histórico |

### 5.6 Notificações

**Tarefa:** saber o que mudou na base e limpar o que já foi visto.

Título "Notificações". Abaixo, dois links em forma de aba, "Não lidas (3)" e "Todas", com o atual
marcado por `aria-current`, barra de 3 px embaixo e peso 600. À direita, o botão secundário "Marcar
todas como lidas".

Cada notificação é uma linha de lista com ícone e etiqueta de tipo, texto, data e hora, e o botão
"Marcar como lida". A não lida tem barra de 4 px na cor de ação à esquerda, texto em 600 e a palavra
"Nova" na etiqueta, então ela se distingue sem cor.

| Tipo | Etiqueta | Texto de exemplo |
|---|---|---|
| dado novo | informação, "Base atualizada" | "Base atualizada com dados até 18/11/2026." |
| falha | erro, "Falha na carga" | "A atualização de 18/11/2026 às 06:20 falhou: o manifesto não confere com os arquivos. Os painéis seguem com a base de 17/11/2026." |
| atraso | atenção, "Base atrasada" | "A base está atrasada. A data de corte ainda é 17/11/2026." |

Para analista e administrador, falha e atraso terminam com o link "Ver monitoramento".

Marcar como lida é otimista: o item muda na hora, o contador do sino desce e o aviso flutuante
oferece "Desfazer". Se o servidor recusar, o item volta e o aviso diz "Não foi possível marcar como
lida." A lista consulta o servidor a cada 60 segundos; item novo entra no topo e é anunciado na
região de status ("1 notificação nova"). Paginação de 50.

| Estado | O que aparece |
|---|---|
| Carregando | cinco linhas de esqueleto |
| Vazio em Não lidas | "Tudo lido. Você recebe aviso aqui quando a base é atualizada, quando uma carga falha e quando a base atrasa." |
| Vazio em Todas | "Nenhuma notificação ainda." com a mesma explicação |
| Erro | "Não foi possível carregar as notificações." com "Tentar de novo" |
| Conteúdo | a lista |

No celular, o botão "Marcar todas como lidas" vai para uma linha própria abaixo das abas, e o botão de
cada item fica abaixo do texto, alinhado à direita.

### 5.7 Agente

**Tarefa:** perguntar sobre as vendas em linguagem natural e conferir de onde a resposta saiu.

A tela ocupa a altura da janela abaixo do cabeçalho: a conversa rola sozinha no meio e a caixa de
pergunta fica presa embaixo. A coluna da conversa tem até 50 rem de largura, centralizada.

**Topo da conversa.** Título "Agente" e uma linha de contexto: "Responde pela base com data de corte
31/10/2026 · modelo `<modelo>`", com a etiqueta de status da base de 3.4 quando ela não estiver em dia.

**Começo de conversa (vazio).** Um bloco curto: "Pergunte sobre receita, margem, vendedores, regiões,
produtos e sobre a atualização da base. As respostas mostram a consulta usada." Abaixo, quatro botões
secundários com perguntas de exemplo, que enviam a pergunta ao tocar:

- "Qual foi a receita líquida total?"
- "Qual vendedor teve a maior margem no último mês?"
- "Como a receita do Sul evoluiu nos últimos 6 meses?"
- "A base está atualizada?"

**Pergunta.** Balão alinhado à direita, até 80% da coluna, fundo `--cor-acao-fundo`, texto tinta.

**Resposta.** Bloco alinhado à esquerda, na largura da coluna, sem balão, nesta ordem:

1. Linha de identificação: "Nexo" em 14 px 600 e a etiqueta neutra "Gerada por IA · `<modelo>`".
   A etiqueta vem antes do texto, para ser lida antes da resposta, e vale para toda resposta.
2. **Indicador de etapa**, enquanto a resposta não começa a chegar: ícone giratório de 16 px e o texto
   da etapa em 14 px na tinta secundária. Aparece no mesmo instante do envio, sem esperar o servidor.

   | Momento | Texto |
   |---|---|
   | logo após enviar | "Lendo a pergunta" |
   | ferramenta de consulta acionada | "Consultando a base" |
   | ferramenta de status acionada | "Conferindo a atualização da base" |
   | resultado recebido | "Escrevendo a resposta" |

   Quando o primeiro trecho de texto chega, o indicador sai e o texto entra no lugar dele.
3. **Texto**, em 16 px, `white-space: pre-wrap`, sem markdown renderizado, crescendo a cada trecho que
   chega. A resposta declara a data de corte usada no próprio texto.
4. **Detalhes recolhíveis**, depois do fim, como `details` e `summary` nativos, fechados por padrão:
   - "Ver a consulta SQL": bloco de código em JetBrains Mono 14 px, fundo `--cor-fundo`, contorno
     `--cor-borda`, quebra de linha ligada, e o botão "Copiar SQL" no canto, que vira "Copiada" por 2
     segundos.
   - "Ver as linhas retornadas (12)": tabela com cabeçalho fixo, altura máxima de 20 rem com rolagem
     vertical dentro do bloco, e rolagem lateral só dentro do bloco quando houver muitas colunas, com
     `tabindex="0"` e nome acessível para o teclado alcançar. Se a consulta foi limitada, uma linha de
     atenção acima da tabela: "Mostrando as primeiras 200 linhas. A consulta trouxe mais que isso."
5. **Avaliação**: "Esta resposta ajudou?" e dois botões com ícone e texto, "Útil" e "Não útil", com
   `aria-pressed`. O escolhido fica com ícone preenchido, contorno de 2 px e fundo de ação claro, e o
   outro volta ao contorno simples. Trocar de voto é permitido e é otimista; em falha, o voto volta e
   o aviso flutuante diz "Não foi possível registrar a avaliação."

Resposta que não usou a base (fora do escopo, recusa de alteração) segue o mesmo bloco, sem os
detalhes de SQL e linhas.

**Caixa de pergunta.** Área de texto de uma linha que cresce até cinco, com rótulo só para leitor de
tela "Pergunta sobre os dados" e o texto de exemplo "Pergunte sobre receita, margem, vendedores…".
Enter envia, Shift e Enter quebra linha, e a dica "Enter envia · Shift + Enter quebra linha" fica
escrita em 12 px abaixo dela a partir de 768. O botão primário "Enviar", com ícone e texto, fica à
direita. Enquanto a resposta chega, ele vira o botão secundário "Parar", que interrompe a transmissão
e mantém o que já chegou, marcado como "Resposta interrompida". Limite de 1.000 caracteres, com
contador que só aparece a partir de 900. Abaixo da caixa, a linha de rodapé desta tela: "Dados
fictícios · respostas geradas por IA podem errar; confira a consulta SQL."

**Rolagem.** Enquanto a resposta chega, a conversa acompanha o fim, a menos que a pessoa tenha rolado
para cima; nesse caso aparece o botão "Ir para a resposta mais recente" acima da caixa. Digitar e
receber texto não redesenha as mensagens anteriores.

**Leitor de tela.** O texto que chega não fica numa região viva, porque anunciar trecho a trecho é
ruído. A resposta leva `aria-busy="true"` enquanto chega, e uma região de status separada anuncia a
etapa e, no fim, "Resposta concluída".

**Nova conversa.** Botão secundário "Nova conversa" no topo, que só aparece depois da primeira
resposta. Ele pede confirmação num diálogo, porque a conversa some e não volta: "Começar uma conversa
nova? A conversa atual será apagada." com "Apagar e começar" e "Cancelar". A conversa dura a sessão e
some ao sair.

**O que dá errado.** O erro aparece dentro do bloco da resposta, com ícone de erro, sem apagar a
pergunta, e com o botão "Reenviar pergunta" quando reenviar pode resolver.

| Situação | Mensagem | Reenviar |
|---|---|---|
| limite de taxa do provedor | "O provedor recusou por excesso de pedidos. Espere um minuto e reenvie." | sim |
| chave recusada | "A chave configurada foi recusada pelo provedor. Confira `LLM_CHAVE` no arquivo `.env` e reinicie o portal." | não |
| tempo esgotado | "O provedor demorou demais para responder." | sim |
| conexão caiu no meio | o texto parcial fica, marcado "Resposta interrompida", com "A conexão com o servidor caiu." | sim |
| servidor fora do ar | "O servidor do portal não respondeu." | sim |

**Sem chave configurada.** A conversa e a caixa de pergunta não aparecem. No lugar, um bloco
informativo: título "O agente ainda não foi configurado", o texto "O resto do portal funciona
normalmente. Para ligar o agente:" e três passos numerados: copiar `.env.example` para `.env`;
preencher `LLM_BASE_URL`, `LLM_MODELO` e `LLM_CHAVE`; reiniciar com `npm start`. Termina com "A chave
fica só no servidor e nunca chega ao navegador." Nenhum valor de variável aparece na tela.

| Estado | O que aparece |
|---|---|
| Carregando | topo com o título e a linha de contexto em esqueleto; caixa de pergunta desabilitada até o estado do agente chegar |
| Vazio | o começo de conversa com os exemplos |
| Sem chave | o bloco de configuração |
| Erro | dentro da resposta, pela tabela acima |
| Offline ou demonstração | etiqueta na linha de contexto |
| Conteúdo | a conversa |

**Decisões tomadas na implementação (07-12-2026).** "Reenviar pergunta" refaz a resposta no mesmo
bloco, sem duplicar a pergunta na conversa. Tocar de novo no voto já marcado retira o voto. Resposta
interrompida ou com erro fica visível, mas não entra no histórico que o agente recebe e não pode ser
avaliada. Abaixo de cada resposta, quando a data de corte é conhecida, uma linha discreta repete "Base com data de corte"
e a data. A caixa de pergunta fica somente leitura enquanto uma resposta chega, e uma segunda pergunta
na mesma sessão, aberta em outra aba, recebe "Já há uma pergunta em andamento nesta sessão, talvez em
outra aba. Espere ela terminar e reenvie.", com "Reenviar pergunta".

**Por largura.** No celular, a coluna ocupa a largura toda com 16 px de margem, os exemplos ficam um
por linha e a área da conversa usa `100dvh` para acompanhar o teclado virtual. Da TV ao tablet, muda
só a margem lateral.

**Ditado por voz (14-12-2026).** Botão quadrado de microfone entre a caixa e "Enviar", secundário, com
`aria-pressed` e rótulo "Ditar a pergunta". Só aparece quando o navegador tem reconhecimento de fala
(Chrome e Edge). Tocado, passa a "Parar o ditado", ganha a cor de erro com um pulso discreto (sem pulso
com movimento reduzido) e a dica da caixa vira "Ouvindo… fale a pergunta. Esc ou o microfone param.".
O texto entra na caixa enquanto a pessoa fala, somado ao que já estava escrito, e nunca é enviado
sozinho: a revisão é da pessoa. Ao terminar, o foco volta para a caixa e o leitor de tela ouve
"Pergunta ditada. Revise e envie.". Erro de microfone, de rede ou de silêncio vira aviso em português.
Durante uma resposta o botão fica desabilitado, e enviar com o ditado aberto descarta o resto da fala.

### 5.8 Administração

**Tarefa:** gerir quem entra, ler o log de acesso e ler o que os usuários acharam do agente.

Título "Administração". Três links em forma de aba, cada um com rota própria: "Usuários", "Log de
acesso" e "Feedbacks". A aba atual leva `aria-current="page"`, barra de 3 px embaixo e peso 600.

**Paginação, comum às três.** Abaixo da lista: "51 a 100 de 230", e os botões secundários "Anterior" e
"Próxima", desabilitados com `aria-disabled` nas pontas. Página e filtros ficam na URL. Trocar filtro
volta à página 1. Ao trocar de página, o foco vai para o título da lista.

**Usuários.** Botão primário "Novo usuário" acima da lista. A lista tem Nome, Perfil, Situação
(etiqueta "Ativo" em sucesso ou "Inativo" neutra) e Criado em, e as ações "Mudar perfil" e
"Desativar" ou "Reativar".

- **Novo usuário** abre um diálogo modal nativo (`dialog`) com dois campos: "Nome completo" (texto,
  obrigatório, de 2 a 60 caracteres) e "Perfil" (três opções em botões de rádio, cada uma com a linha
  do que acessa, e Analista marcado). Botões "Criar usuário" e "Cancelar". Erro aparece abaixo do
  campo ("Escreva o nome com pelo menos 2 letras."); erro do servidor aparece no topo do diálogo com
  `role="alert"`, e nada do que foi digitado se perde. Ao criar, o diálogo fecha, a linha nova aparece
  no topo e o aviso flutuante confirma.
- **Mudar perfil** abre o mesmo diálogo só com os rádios de perfil e o botão "Salvar perfil". O perfil
  não muda direto num `select` da linha, porque a seta do teclado num `select` fechado trocaria o
  perfil sem querer.
- **Desativar** e **Reativar** agem na hora, sem confirmação, porque voltam atrás com um toque, e o
  aviso flutuante oferece "Desfazer".
- **O próprio usuário.** Ninguém desativa a si mesmo: o servidor recusa com 409. Na linha de quem
  está na sessão, o nome leva "(você)", o botão "Desativar" fica desabilitado com `aria-disabled` e
  ligado por `aria-describedby` a uma nota em 12 px abaixo do nome: "Este é o seu usuário: ele não pode
  ser desativado por você." Mudar o próprio perfil continua possível enquanto houver outro
  administrador ativo, e quem deixa de ser administrador vai para a Visão geral na hora.
- **Último administrador ativo.** Na linha dele, "Desativar" e "Mudar perfil" ficam desabilitados com
  `aria-disabled`, e uma nota em 12 px abaixo do nome explica: "Último administrador ativo: não pode ser
  desativado nem deixar de ser administrador." Se o servidor recusar mesmo assim, a mesma frase
  aparece na linha, em erro.

A partir de 768 a lista é tabela. No celular, cada usuário vira um cartão com o nome, as etiquetas de
perfil e situação, e os dois botões numa linha.

**Log de acesso.** Filtros visíveis acima da lista: Evento (`select` com Todos, Entrada, Saída,
Página e Acesso negado), Usuário (`select` com todos, inclusive inativos), De e Até (campos de data) e
"Limpar filtros". Aplicam sozinhos, com espera de 300 ms. Colunas: Data e hora, Usuário, Perfil,
Evento e Rota, a mais recente primeiro. O evento é etiqueta: neutra para entrada, saída e página, e
erro com ícone para "Acesso negado". A rota vai em fonte de código. Nenhuma coluna de IP. No
celular, a tabela fica com Data e hora, Usuário e Evento, e a rota desce para uma segunda linha da
célula de evento.

**Feedbacks.** Filtros: Voto (Todos, Útil, Não útil), De e Até. Acima da lista, o resumo "38
avaliações neste filtro: 30 úteis e 8 não úteis." Cada feedback é um cartão, em toda largura: no
alto, a etiqueta do voto (sucesso "Útil" com polegar para cima ou erro "Não útil" com polegar para
baixo), data e hora, usuário e perfil; depois a pergunta, cortada em duas linhas; e por fim o
`details` "Ver pergunta, resposta e SQL", que abre a pergunta inteira, a resposta e a consulta em
bloco de código.

| Estado | Usuários | Log de acesso | Feedbacks |
|---|---|---|---|
| Carregando | dez linhas de esqueleto | dez linhas de esqueleto | três cartões de esqueleto |
| Vazio | não ocorre, porque sempre há um administrador | "Nenhum evento neste filtro." com "Limpar filtros" | sem filtro: "Ainda não há avaliações. Elas aparecem quando alguém marca uma resposta do agente como útil ou não útil." com o link "Abrir o agente"; com filtro: "Nenhuma avaliação neste filtro." com "Limpar filtros" |
| Erro | "Não foi possível carregar os usuários." com "Tentar de novo" | idem, para o log | idem, para os feedbacks |

### 5.9 Power BI

**Tarefa:** entender como o embed de um relatório Power BI funcionaria no portal e o que ele exige.

Página de leitura, com até 1.100 px de largura e texto corrido em até 72 caracteres por linha.

1. Título "Power BI" e a pergunta "Como um relatório Power BI entraria no portal?".
2. Aviso informativo, logo no topo: "Esta página só documenta o embed. Nesta versão nenhum relatório é
   carregado e nenhuma chamada à Microsoft é feita. Em produção, o embed exige licença ou capacidade
   do cliente."
3. Dois cartões lado a lado a partir de 1280 e empilhados abaixo disso: "Para a organização", em que
   cada pessoa entra com a própria conta, e "Para clientes", em que o aplicativo é dono do acesso. Cada
   cartão tem "Como funciona", "O que exige do cliente" e "O que o Nexo faria", em listas curtas.
4. Seção "Licença: o que o Nexo não promete", em texto corrido: o embed em produção continua
   exigindo licença ou capacidade do cliente, então o Nexo não promete economia de licença para quem
   já tem Power BI.
5. Seção "Como integrar um relatório próprio", em passos numerados curtos, apontando para
   `docs/powerbi-embed.md`.
6. Tabela "Variáveis do `.env.example`" com Variável (em fonte de código), Para que serve e Modo, sem
   valor nenhum.
7. Área reservada em 16:9, de até 960 px, com contorno tracejado de 2 px em `--cor-borda-campo`, fundo
   `--cor-fundo`, ícone e o texto centralizado "Espaço reservado para o relatório incorporado." A
   altura vem do `aspect-ratio`, então ela não mexe no layout.

Os quatro estados quase não se aplicam, porque a página é estática. O único dinâmico é o aviso de
perfil: gestor recebe o acesso negado de 3.6, sem baixar o código da página.

## 6. Gráficos

Todos os gráficos usam o Chart.js servido pelo próprio portal, sem animação, com
`maintainAspectRatio: false` dentro de um bloco de altura fixa no CSS, para o gráfico nunca
empurrar a página. Padrões comuns: fonte Inter 12 px, eixo e legenda em `--grafico-eixo`, grade
horizontal em `--grafico-grade`, sem grade vertical, legenda no alto à esquerda quando há duas séries
e ausente quando há uma. Valores no eixo abreviados ("R$ 3 Mi"); na dica e na tabela, completos.

| Visual | Tipo no Chart.js | Cores | Como não depender de cor |
|---|---|---|---|
| Receita líquida e margem por mês | `bar` com um conjunto `line` | colunas `--grafico-serie-1`; linha de 2 px com pontos redondos de 3 px em `--grafico-serie-2` | coluna contra linha com ponto, e legenda com a forma de cada série |
| Da receita bruta à margem | `bar` com barras flutuantes (`[início, fim]`) | totais (bruta, líquida, margem) em `--grafico-serie-1`; deduções (desconto, custo) em `--grafico-deducao` | rótulo escrito em cada barra, com sinal na dedução ("-R$ 7,2 Mi") |
| Receita líquida por linha de produto, porte e região | `bar` com `indexAxis: 'y'` | `--grafico-serie-1`, todas iguais, sem arco-íris | rótulo de valor na ponta de cada barra, com margem % ou participação |
| Receita líquida e margem por região | `bar` horizontal, duas séries agrupadas | receita `--grafico-serie-1`; margem `--grafico-serie-2` | legenda e rótulo de valor na ponta de cada barra |

O rótulo na ponta da barra é desenhado por um plugin pequeno escrito no próprio portal, para não
puxar dependência nova.

No eixo do tempo, o mês aparece como "nov/23", e o Chart.js pula rótulos sozinho quando não cabem.
Barras horizontais saem ordenadas do maior para o menor, menos porte (Grande, Médio, Pequeno), que
segue a ordem natural. Quando o nome da categoria e o rótulo da ponta passam de 55% da largura do
gráfico, o nome sobe para cima da barra, e a barra usa a largura inteira do bloco.

**Resumo para leitor de tela.** O `canvas` leva `role="img"` e um `aria-label` escrito a partir do
dado, refeito a cada filtro. Modelos, com valores ilustrativos:

- Mensal: "Receita líquida e margem por mês, de nov/2023 a out/2026. Maior receita em dez/2025, R$
  3,9 Mi. Menor em fev/2024, R$ 2,1 Mi. Último mês, out/2026: receita de R$ 3,2 Mi e margem de R$ 1,3
  Mi."
- Ponte: "Da receita bruta à margem: receita bruta de R$ 111,3 Mi, menos R$ 7,2 Mi de desconto, dá
  receita líquida de R$ 104,1 Mi; menos R$ 61,7 Mi de custo, dá margem de R$ 42,4 Mi."
- Barras: o título seguido de cada categoria com o valor, na ordem do gráfico, até seis categorias;
  acima disso, as cinco primeiras e "e mais N".

**Tabela alternável.** Todo bloco de gráfico tem, no canto do título, o botão "Ver tabela", que troca
o gráfico pela tabela com os valores completos (centavos, percentuais com uma casa) no mesmo espaço,
com rolagem vertical interna se precisar. O botão passa a dizer "Ver gráfico" e leva `aria-pressed`.
É a tabela que dá ao teclado e ao leitor de tela o que a dica do mouse dá a quem aponta, e é nela que
o valor exato fica conferível. A escolha vale por bloco e não é lembrada entre visitas.

## 7. Componentes e estados de interação

Nasce como componente o que se repete em três ou mais telas: botão, campo, etiqueta de status, bloco
de visual, tabela, paginação, diálogo, aviso flutuante e esqueleto. O resto fica como bloco da
própria tela.

| Componente | Padrão | Hover | Pressionado ou atual | Foco | Desabilitado |
|---|---|---|---|---|---|
| Botão primário | fundo ação, texto branco 14 px 600, 44 px de altura, raio 4 | fundo `--cor-acao-hover` | fundo `--cor-acao-ativa` | anel de foco | fundo `--cor-desabilitado-fundo`, texto `--cor-desabilitado-texto`, `aria-disabled` |
| Botão secundário | fundo branco, contorno `--cor-borda-campo`, texto ação | fundo `--cor-fundo` | contorno de 2 px na ação | anel de foco | como o primário desabilitado |
| Botão de ação destrutiva reversível | secundário com texto e contorno em erro | fundo `--cor-erro-fundo` | | anel de foco | idem |
| Botão de alternância (Útil, Ver tabela) | secundário | fundo `--cor-fundo` | `aria-pressed="true"`, ícone preenchido, contorno de 2 px, fundo `--cor-acao-fundo` | anel de foco | |
| Botão só com ícone (sino, menu, fechar) | 44 por 44, ícone de 24 px na tinta secundária, nome acessível sempre | fundo `--cor-fundo` | | anel de foco | |
| Link | ação, sublinhado | sublinhado mais grosso | | anel de foco | |
| Campo e `select` | 44 px, contorno 1 px `--cor-borda-campo`, raio 4, texto 16 px, rótulo visível acima | contorno tinta secundária | | anel de foco | fundo `--cor-fundo` |
| Campo com erro | contorno 2 px em erro, `aria-invalid`, mensagem abaixo com ícone, ligada por `aria-describedby` | | | anel de foco | |
| Item de menu | ver 3.2 | | | anel de foco | |
| Linha de tabela | branca, divisória `--cor-grade`, 44 px | fundo `--cor-fundo` | | foco em quem age dentro da linha | |
| Etiqueta de status | pílula de 24 px, ícone de 14 px e texto 12 px 600 nas cores de 2.2 | não age | | | |

**Anel de foco.** `:focus-visible` com contorno de 2 px em `--foco-cor` e afastamento de 2 px. Sobre o
botão primário, o afastamento faz o anel aparecer no fundo da página, fora do botão, e o contraste
dele contra o branco é de 7,2:1. O foco nunca é removido sem substituto.

**Ícones.** Um arquivo `publico/img/icones.svg` com `symbol` por ícone, usado com `<svg><use
href="/img/icones.svg#sino"></use></svg>`, traço de 1,75 em `currentColor`, grade de 24. Os desenhos
vêm do Lucide, de licença ISC, copiando só os necessários e mantendo o aviso de licença no próprio
arquivo: menu, fechar, sino, sair, painel, usuários, conversa, atividade, documento, engrenagem,
informação, alerta, erro, sucesso, carregando, polegar para cima, polegar para baixo, copiar, seta
para baixo, tabela, gráfico, enviar, parar e atualizar. Ícone que age sempre tem nome acessível; ícone
ao lado de texto leva `aria-hidden`.

## 8. Formato de número e data

Todo número segue o português do Brasil, com `Intl.NumberFormat('pt-BR')`, e espaço inseparável
depois de "R$".

| Onde | Formato | Exemplo |
|---|---|---|
| Valor de indicador, receita, margem, custo, desconto | uma casa em bilhão; uma casa de um milhão para cima; cheio, sem centavos, abaixo disso | R$ 1,2 Bi; R$ 104,1 Mi; R$ 339.930 |
| Quantidade em indicador | uma casa de um milhão para cima, cheia abaixo disso | 376.712 |
| Percentual | uma casa | 40,7% |
| Variação de percentual | pontos percentuais com seta e sinal | ▲ +3,1 p.p.; ▼ -2,4 p.p. |
| Rótulo de barra | R$ em milhões com uma casa | R$ 35,4 Mi |
| Eixo de valor | abreviado, casas automáticas | R$ 3 Mi; R$ 300 Mil |
| Tabela, dica e tabela alternável | R$ completo com centavos | R$ 104.092.777,27 |
| Data | dd/mm/aaaa | 31/10/2026 |
| Data e hora | dd/mm/aaaa às hh:mm | 18/11/2026 às 06:12 |
| Mês em filtro | mês abreviado e ano | out/2026 |
| Mês em eixo | mês abreviado e ano com dois dígitos | out/26 |
| Valor vazio | hífen | - |

Cada corte de abreviação fica meio passo abaixo da fronteira, para o arredondamento nunca escrever
"R$ 1.000,0 Mi".

## 9. Acessibilidade, itens verificáveis

| Item | Como conferir |
|---|---|
| texto com contraste de 4,5:1 ou mais | a tabela de 2.2; o texto mais fraco é `#5F6B7A`, com 4,6:1 no cabeçalho |
| borda de campo, ícone que informa e série de gráfico com 3:1 ou mais | `#7D8796` com 3,6:1; séries acima de 3,3:1 |
| cor nunca é o único canal | status com ícone e texto; variação com seta e sinal; série com forma ou rótulo; item atual com barra; não lida com barra, peso e "Nova"; contador do sino com número |
| foco visível em todo elemento que age | o anel de foco da seção 7; navegar a tela inteira com Tab e conferir |
| fluxos inteiros só com teclado | entrar, filtrar, alternar tabela, perguntar ao agente, abrir SQL, votar, marcar notificação, criar usuário, mudar perfil, paginar, sair |
| ordem de foco igual à ordem de leitura | pular para o conteúdo, cabeçalho, menu, título, filtros, indicadores, visuais da esquerda para a direita e de cima para baixo |
| gaveta e diálogo prendem e devolvem o foco | abrir, percorrer com Tab, fechar com Esc e conferir onde o foco volta |
| alvo de toque de 44 por 44 | todo botão, link de menu, item de lista que age e controle de filtro; medir no emulador de 360 px |
| rótulo em todo campo e nome em todo ícone que age | `axe` sem violação crítica ou séria na entrada, na Visão geral, no agente e na administração |
| alternativa textual em todo gráfico | `aria-label` gerado do dado e tabela alternável |
| idioma e títulos | `lang="pt-BR"`, um `h1` por página, `<title>` por tela |
| nada depende de passar o mouse | dica do gráfico repetida na tabela; nome do usuário no menu do celular; sem função escondida em hover |
| movimento reduzido | com `prefers-reduced-motion`, esqueleto parado e ícone giratório trocado por ícone fixo |
| zoom de 200% | a 1280 px com zoom de 200%, a página se comporta como a de 640 px, sem corte e sem rolagem lateral |

## 10. Restrições técnicas que o desenho respeita

- **Política de segurança de conteúdo.** A política do portal herda `default-src 'self'` para estilo,
  fonte e imagem. Então não há atributo `style` no HTML nem bloco `<style>`; todo estilo vem de arquivo
  `.css` do portal, e estado visual muda por classe ou atributo (`data-estado`, `aria-pressed`).
  Mudança de estilo feita por JavaScript na propriedade `style` do elemento continua permitida, e é o
  que o Chart.js usa no `canvas`. Imagem em `data:` também fica de fora: ícone vai por arquivo SVG.
- **Fontes e ícones** saem de `publico/`, nunca de serviço externo.
- **Ordem dos estilos**: `fontes.css`, `tokens.css`, depois o CSS de base e o de cada página. O
  `tokens.css` só tem variáveis e pode ser importado por qualquer página sem efeito colateral.

## 11. Arquivos deste desenho

| Arquivo | O que é |
|---|---|
| `docs/design.md` | este documento |
| `publico/css/tokens.css` | as variáveis de cor, tipografia, espaçamento, raio, sombra, foco, dimensões, camadas e movimento |
| `publico/img/marca-nexo.svg` | o símbolo da marca, 32 por 32 |
| `docs/mockup-visao-geral.html` | a Visão geral em HTML estático, sem script, com valores ilustrativos; abre direto no navegador e se ajusta da largura de 360 à de 1920 |
