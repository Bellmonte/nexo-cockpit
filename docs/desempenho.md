# Desempenho, acessibilidade e celular

Este documento registra a medição das telas do Nexo e a varredura dos requisitos de desempenho,
acessibilidade, responsividade e operação do PRD, com cada item marcado como cumprido, não se aplica
ou pendente. O Nexo está na etapa 1 da régua de negócio: roda na máquina de quem usa, então os itens
do checklist que só valem para aplicação hospedada aparecem como não se aplica.

As referências são o checklist de performance de aplicação web do hub, a seção 3 do PRD e a seção 9
do [desenho](design.md). A medição é refeita com `npm run medir`, que usa o Chrome já instalado na
máquina e não baixa navegador.

## 1. Condição da medição

| Item | Valor |
|---|---|
| data | 07-12-2026 |
| máquina | Windows 11 Pro, portal e navegador na mesma máquina |
| versões | Node 24.15.0, Chrome 158.0.8127.108, axe-core 4.14.1 |
| base | snapshot de demonstração, carregado numa pasta temporária, sem tocar em `var/` |
| usuário | administrador de demonstração, que abre todas as telas; a Entrada sem sessão |
| perfil de desempenho | celular de 412 por 823 px com densidade 1,75, atraso de 562,5 ms, 1,47 Mbps de descida e 675 kbps de subida, processador 4 vezes mais lento, cache vazio |
| repetição | uma carga de aquecimento e duas medidas por tela; fica a de maior LCP das duas |
| varredura | axe-core com as regras padrão a 360 e a 1280 px; rolagem lateral a 360, 640, 768, 1280 e 1920 px; alvos de toque menores que 44 px a 360 px |

O perfil de desempenho é o mesmo do modo "devtools" do Lighthouse. Os números da seção 2 vêm do
próprio navegador: FCP e LCP pelas entradas de pintura, CLS pela soma das mudanças de layout sem
interação, e TBT como a soma do que passa de 50 ms em cada tarefa longa depois da primeira pintura
até a página ficar ociosa.

### Nota do Lighthouse

Medida em 07-12-2026 com o Lighthouse 13.7.0, rodado por `npx` fora do projeto (o pacote não é
dependência do repositório), no perfil móvel padrão com limitação simulada e Chrome sem interface,
contra o portal local no modo snapshot.

| Tela | Desempenho | Acessibilidade | Boas práticas | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|
| Entrada, sem sessão | 100 | 100 | 100 | 0,9 s | 0,9 s | 0 ms | 0 |
| Visão geral, perfil gestor | 96 | 100 | 100 | 0,9 s | 0,9 s | 210 ms | 0,013 |
| Administração, perfil administrador | não medido | 100 | 100 | | | | |

Itens abaixo de 0,9 que ficam registrados sem correção: na Visão geral, o tempo de bloqueio vem do
Chart.js, que também aparece como 36 KiB de JavaScript sem uso na carga; nas duas telas, o CSS
bloqueia a renderização (economia estimada de 250 a 310 ms) e o cache de ida e volta do navegador
não é usado, porque a página sai com `no-store`, de propósito, para nunca mostrar dado de outra
sessão.

Para repetir, com o portal no ar:
`npx lighthouse@13.7.0 http://localhost:3000/entrada --only-categories=performance,accessibility,best-practices --chrome-flags=--headless=new`.
Nas telas com sessão, o cookie `nexo_sessao` vai num arquivo JSON passado em `--extra-headers`, e
esse arquivo não fica no repositório.

## 2. Resultado, antes e depois deste bloco

Tempos em milissegundos. "Pedidos" conta tudo o que a página buscou até ficar ociosa, inclusive as
chamadas de API.

| Tela | FCP | LCP | CLS | TBT | Pedidos | KB | axe | Rolagem lateral |
|---|---|---|---|---|---|---|---|---|
| Entrada | 1532 / 1524 | 1532 / 1524 | 0 / 0 | 0 / 0 | 12 / 12 | 70 / 70 | nenhuma / nenhuma | nenhuma / nenhuma |
| Visão geral | 1972 / 1976 | 1972 / 1976 | 0,028 / 0,013 | 112 / 100 | 25 / 24 | 181 / 180 | 1 séria, 1 moderada / nenhuma | nenhuma / nenhuma |
| Vendedores e regiões | 1456 / 1464 | 1456 / 1464 | 0,029 / 0,014 | 46 / 28 | 25 / 24 | 181 / 180 | 1 séria, 1 moderada / nenhuma | 768, 1280 / nenhuma |
| Agente | 1412 / 1436 | 1412 / 1436 | 0 / 0 | 0 / 0 | 14 / 14 | 78 / 78 | 1 séria, 1 moderada / nenhuma | nenhuma / nenhuma |
| Notificações | 1416 / 1424 | 3200 / 3160 | 0,004 / 0,004 | 0 / 0 | 19 / 18 | 90 / 88 | 1 séria, 1 moderada / nenhuma | nenhuma / nenhuma |
| Monitoramento | 1452 / 1444 | 1452 / 1444 | 0,107 / 0,046 | 0 / 0 | 22 / 21 | 95 / 93 | 1 séria, 1 moderada / nenhuma | 768 / nenhuma |
| Power BI | 1536 / 1508 | 1536 / 1508 | 0,012 / 0,012 | 0 / 0 | 17 / 17 | 105 / 105 | 1 séria, 1 moderada / nenhuma | nenhuma / nenhuma |
| Administração: usuários | 1432 / 1424 | 3724 / 3776 | 0 / 0 | 0 / 0 | 21 / 20 | 99 / 96 | 1 séria, 1 moderada / nenhuma | 768 / nenhuma |
| Administração: log | 1448 / 1508 | 1448 / 1508 | 0 / 0 | 0 / 0 | 23 / 22 | 116 / 114 | 1 séria, 1 moderada / nenhuma | nenhuma / nenhuma |
| Administração: feedbacks | 1444 / 1584 | 3140 / 3152 | 0,003 / 0,003 | 0 / 0 | 19 / 19 | 89 / 88 | 1 séria, 1 moderada / nenhuma | nenhuma / nenhuma |

Cada célula traz antes / depois. Antes, a rolagem lateral foi medida a 360, 768, 1280 e 1920 px; depois, também a 640 px. "Séria" e "moderada" são o impacto que o axe atribui à violação.

O único pedido repetido em todas as telas é o ícone da aba, que usa o mesmo arquivo do logotipo do
cabeçalho: o navegador busca o ícone da aba por conta própria, e com o cache desligado da medição o
segundo pedido não é atendido pela memória. Com o cache normal, o arquivo tem nome com hash e cache
imutável, e o segundo pedido não sai para a rede. Antes deste bloco, as telas de painel e de administração faziam
um pedido repetido a mais, que sumiu junto com a troca para os nomes com hash; a causa exata não foi
isolada.

A LCP de Notificações e das listas de usuários e de feedbacks passa de 3 s porque o maior elemento da
tela é o texto da lista, que só chega depois da chamada à API, e cada ida e volta custa 562,5 ms nesse
perfil. O RNF-02 cobra a meta de 2,5 s na Entrada e na Visão geral, que ficam abaixo de 2 s.

O tempo de resposta do servidor foi medido à parte, com 50 pedidos seguidos e cinco combinações de
filtro, na mesma máquina: a agregação da Visão geral teve mediana de 18 ms e p95 de 23 ms, e a de
Vendedores e regiões, mediana de 12 ms e p95 de 15 ms, contra o limite de 500 ms do RNF-01.

## 3. O que foi corrigido neste bloco

- **Estático com hash no nome e cache longo (RNF-26).** O servidor lê `publico/` e os scripts de
  `restrito/` ao subir, reescreve as referências entre eles (import de módulo, inclusive o relativo,
  `url()` de fonte e o sprite de ícones) e serve cada arquivo com o hash do conteúdo no nome. O hash é
  calculado depois da reescrita, então quem importa um arquivo alterado também muda de nome. A
  escolha foi resolver no servidor, e não num script que gera arquivos, porque assim não existe pasta
  gerada para versionar nem passo esquecido antes de subir, e o repositório continua sem etapa de
  build. O custo é ter de reiniciar o servidor depois de editar um estático, registrado no README.
- **Cache.** Nome com hash: `public, max-age=31536000, immutable`. Nome sem hash: `no-cache`, com ETag.
  Página: `no-store`, porque leva o nome de quem está na sessão. Script de área restrita: `no-store`,
  como já era, para o código da área não ficar no navegador de quem perder o perfil.
- **404 para extensão que não existe.** Caminho dentro das pastas de estático que não existe, ou
  qualquer caminho com extensão que não é estático nem página, responde 404 curto em texto, sem passar
  pela página de não encontrado e sem cache.
- **Duas violações do axe em todas as telas a 360 px.** O botão do usuário no celular tinha um
  `aria-label` diferente do texto visível (as iniciais), e passou a ter o nome em texto só para leitor
  de tela. A faixa do aviso de autenticação no celular estava fora de qualquer região, e virou uma
  região com nome.
- **Rolagem lateral a 768 e a 1280 px.** As tabelas de regiões, do ranking, do histórico do
  monitoramento e de usuários passavam da largura da tela no tablet, e a de regiões também a 1280. A
  prioridade de coluna, que antes olhava só a janela, agora olha a largura do bloco da tabela: abaixo
  de 720 px de bloco, as colunas opcionais somem, como no celular, e a região do vendedor volta para
  a segunda linha do nome. A 1280, a tabela de regiões fica com Região, Receita líquida, Participação e
  Diferença; a 1920 ela mostra as sete colunas.
- **Mudança de layout no Monitoramento (CLS 0,107 no celular).** O selo da base quebrava em duas
  linhas e o "Gerado em" ocupava uma terceira só quando o dado chegava. No celular, o selo agora fica
  sempre empilhado, com a altura reservada desde o esqueleto, e a linha do "Gerado em" também.
- **Barras horizontais estreitas a 1280 px (pendente do bloco 5).** Nos blocos de 4 de 12 colunas, o
  nome da categoria e o rótulo da ponta tomavam mais da metade do gráfico, e a barra da Linha Premium
  tinha cerca de 30 px. Quando nome e rótulo juntos passam de 55% da largura do gráfico, o nome sobe
  para cima da barra, alinhado à esquerda, e a barra ganha a largura toda que o rótulo deixa: a da
  Linha Premium passou para cerca de 140 px. Com cinco categorias, como as regiões, a barra afina o
  suficiente para o nome caber entre uma barra e outra. A 1920 px, onde há espaço, o nome continua à
  esquerda. A mesma regra vale no tablet e no celular, onde o ganho é parecido.

## 4. Checklist de performance

| Prática | Situação | Evidência |
|---|---|---|
| esqueleto de carregamento | cumprido nas telas prontas | painéis, listas, entrada e monitoramento chegam com esqueleto do tamanho final; o agente entra no bloco 8 |
| atualização otimista | cumprido nas notificações | marcar como lida muda na hora e oferece desfazer; o voto do agente entra no bloco 8 |
| evitar renderização desnecessária | cumprido nas telas prontas | sem framework; a troca de filtro atualiza os gráficos e as tabelas no lugar; o RNF-25, do agente, entra no bloco 8 |
| virtualizar lista longa | não se aplica | nenhuma lista passa de 50 itens por página; o ranking tem 16 vendedores |
| debounce na busca | cumprido | filtros dos painéis e da administração aplicam 300 ms depois da última mudança |
| resposta da IA aos poucos | pendente | bloco 8 |
| testar em celular e em rede lenta | cumprido em emulação | seção 2 deste documento; celular real não verificado |
| imagem em WebP ou AVIF | não se aplica | não há imagem raster; logotipo e ícones são SVG |
| lazy loading de imagem | não se aplica | não há imagem fora da primeira tela |
| dividir o JavaScript por página | cumprido | um módulo por tela, e o Chart.js só nas duas páginas de painel |
| terceiros depois da página | não se aplica | nenhum script de terceiro; a CSP só aceita o próprio portal |
| fontes próprias, poucos pesos | cumprido | dois arquivos WOFF2, Inter variável e JetBrains Mono, servidos pelo portal |
| remover dependência sem uso | cumprido | quatro dependências de produção, todas usadas; `npm audit` sem achado em 07-12-2026 |
| renderizar no servidor | cumprido | moldura, menu e estrutura de cada tela chegam prontos; o dado chega pela API |
| compressão | cumprido | página, folha, módulo, sprite e API acima de 1 KB saem comprimidos, conferido em teste |
| cache de estáticos | cumprido | seção 3, conferido em teste |
| estáticos por CDN | não se aplica | etapa 2 |
| evitar chamada duplicada | cumprido | nenhuma chamada de API repetida na carga de nenhuma tela (seção 2) |
| requisições em paralelo | cumprido | cada painel busca tudo num endpoint agregado |
| paginar resultado | cumprido | notificações e log em páginas de 50 |
| pedir só as colunas | cumprido | nenhum `SELECT *` no servidor; testes conferem os campos devolvidos pela administração |
| corrigir N+1 | cumprido | listas de usuários, log, feedbacks e notificações saem de uma consulta cada |
| índice para a consulta comum | cumprido | índices da base da aplicação nas migrações; a base analítica é colunar |
| timeout em API externa | cumprido no feed | 15 s por arquivo do feed; o provedor do agente entra no bloco 8 |
| pool de conexões | não se aplica | não há banco servidor |
| fila de jobs, Redis, servidor perto do banco, várias instâncias | não se aplica | etapa 2 |
| OpenTelemetry e medição de usuário real | não se aplica | etapa 2 |

## 5. Acessibilidade, seção 9 do desenho

| Item | Situação | Evidência |
|---|---|---|
| contraste de 4,5:1 no texto | cumprido | regra de contraste do axe sem violação em todas as telas, a 360 e a 1280 px |
| 3:1 em borda, ícone e série | cumprido por desenho | tokens da seção 2.2 do desenho |
| cor nunca é o único canal | cumprido por desenho | status com ícone e texto, diferença com seta e sinal, série com rótulo |
| foco visível | cumprido | anel de foco global em `:focus-visible`, nunca removido sem substituto |
| fluxos inteiros só com teclado | pendente | sem roteiro manual registrado neste bloco; fica para o `qa` |
| ordem de foco igual à de leitura | pendente | idem |
| gaveta e diálogo prendem e devolvem o foco | pendente de nova conferência | implementado nos blocos 4 e 9, não refeito neste bloco |
| alvo de toque de 44 por 44 | cumprido | nenhum elemento que age abaixo de 44 px a 360 px, fora links dentro de texto |
| rótulo em campo e nome em ícone que age | cumprido | axe sem violação crítica ou séria em todas as telas |
| alternativa textual em gráfico | cumprido | `aria-label` gerado do dado e tabela alternável |
| idioma e títulos | cumprido | `lang="pt-BR"`, um `h1` e um `<title>` por tela; regras do axe sem violação |
| nada depende de passar o mouse | cumprido por desenho | dica do gráfico repetida na tabela, nome do usuário no menu do celular |
| movimento reduzido | cumprido | `prefers-reduced-motion` nas folhas de base e da moldura |
| zoom de 200% | cumprido | sem rolagem lateral a 640 px, que é 1280 com zoom de 200% |
| leitor de tela real | não verificado | nenhum teste com NVDA, JAWS, VoiceOver ou TalkBack foi feito |

## 6. Requisitos não funcionais

| RNF | Situação | Evidência |
|---|---|---|
| 01, painel em 2 s, filtro em 1 s, p95 de 500 ms | cumprido | LCP da Visão geral abaixo de 2 s em rede lenta; p95 de 23 ms na agregação |
| 02, Lighthouse móvel com nota ≥ 80, LCP, CLS e TBT | cumprido | Lighthouse 13.7.0: Entrada 100 e Visão geral 96, com LCP, CLS e TBT dentro da meta (seção 1) |
| 03, esqueleto | cumprido nas telas prontas | agente no bloco 8 |
| 04, imagem | cumprido | só SVG |
| 05, uma requisição por recurso | cumprido | seção 2 |
| 06, debounce de 300 ms | cumprido | seção 4 |
| 07, paginação de 50 e limite da ferramenta SQL | parcial | paginação cumprida; ferramenta SQL no bloco 8 |
| 08, tarefa em segundo plano | parcial | carga cumprida; bateria no bloco 8 |
| 09, consultas que não crescem com as linhas | cumprido | seção 4 |
| 10, compressão acima de 1 KB | cumprido | teste; a exceção do stream do agente entra no bloco 8 |
| 11, cache de resultado | não se aplica | não há cache de resultado |
| 12, verificador de dependências | cumprido | `npm audit` sem achado em 07-12-2026 |
| 13, timeouts | parcial | feed cumprido; provedor no bloco 8 |
| 14, resposta longa | pendente | bloco 8 |
| 15, atualização otimista | parcial | notificação cumprida; voto no bloco 8 |
| 16, imagem sob demanda | não se aplica | não há imagem raster |
| 17, visuais em paralelo ou agregados | cumprido | endpoint agregado por painel |
| 18, índices | cumprido | migrações da base da aplicação |
| 19, estrutura pronta do servidor | cumprido | moldura e tela montadas no servidor |
| 20, nenhuma origem de terceiro | cumprido | CSP conferida em teste, inclusive na página Power BI |
| 21, gestor não baixa código restrito | cumprido | teste de acesso, também pelo nome com hash |
| 22, virtualização acima de 200 itens | não se aplica | nenhuma lista chega a 200 |
| 23, sem `SELECT *` e só campos usados | cumprido | seção 4 |
| 24, pool | não se aplica | sem banco servidor |
| 25, agente sem re-renderizar o resto | pendente | bloco 8 |
| 26, hash no nome e cache longo | cumprido | seção 3, teste |
| 27, fontes WOFF2, até quatro arquivos | cumprido | dois arquivos |
| 28, celular ou emulador de 360 px com 4G lento, registrado | cumprido em emulação | este documento; repetir antes da publicação |
| 37, Lighthouse de acessibilidade ≥ 90 e axe sem violação crítica ou séria | parcial | axe sem violação em todas as telas; Lighthouse de acessibilidade 100 na Entrada, na Visão geral e na Administração; o agente fica para o bloco 8 |
| 38, teclado e foco visível | parcial | foco visível cumprido; roteiro de teclado pendente |
| 39, contraste e cor | cumprido | seção 5 |
| 40, alternativa textual, idioma e rótulo | cumprido | seção 5 |
| 41, sem rolagem lateral, menu recolhido, P1 na tela de 1920 por 1080 | cumprido | seção 2; a Visão geral tem 1080 px de altura na janela de 1920 por 1080 |
| 42, alvo de toque | cumprido | seção 5 |
| 43, subir numa máquina limpa | pendente | bloco 12 |
| 44, testes num comando | cumprido | `npm test` |
| 45, Chrome, Edge e Firefox no desktop e Chrome no Android | parcial | conferido só no Chrome do desktop |

## 7. O que não foi verificado

- A nota do Lighthouse nas telas além da Entrada, da Visão geral e da Administração.
- Leitor de tela real, em qualquer sistema.
- Celular físico; toda a medição de celular é emulada no Chrome do desktop.
- Edge, Firefox e Chrome no Android.
- Os fluxos completos só com teclado e a ordem de foco, que pedem roteiro manual.
