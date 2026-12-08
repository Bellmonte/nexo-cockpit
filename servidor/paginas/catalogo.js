// Telas do portal e itens do menu. O conteúdo de cada tela mora em telas/<arquivo>.html e entra
// dentro da moldura comum (cabeçalho, menu e rodapé) montada no servidor para a sessão de quem pede.

export const TELAS = Object.freeze([
  {
    rota: '/',
    arquivo: 'visao-geral.html',
    titulo: 'Visão geral comercial',
    area: 'paineis',
    menu: 'visao-geral',
    scripts: ['/js/paginas/inicio.js'],
    classicos: ['/js/vendor/chart.umd.min.js'],
    estilos: ['/css/tabela.css', '/css/painel.css'],
    preCarregarFonte: true,
  },
  {
    rota: '/vendedores-e-regioes',
    arquivo: 'vendedores-e-regioes.html',
    titulo: 'Vendedores e regiões',
    area: 'paineis',
    menu: 'vendedores-e-regioes',
    scripts: ['/js/paginas/vendedores-e-regioes.js'],
    classicos: ['/js/vendor/chart.umd.min.js'],
    estilos: ['/css/tabela.css', '/css/painel.css'],
  },
  {
    rota: '/agente',
    arquivo: 'agente.html',
    titulo: 'Agente',
    area: 'agente',
    menu: 'agente',
    scripts: ['/js/paginas/agente.js'],
    estilos: ['/css/tabela.css', '/css/agente.css'],
  },
  {
    rota: '/notificacoes',
    arquivo: 'notificacoes.html',
    titulo: 'Notificações',
    area: 'notificacoes',
    // Notificações não tem item no menu: o sino do cabeçalho é que fica marcado como atual.
    menu: 'notificacoes',
    scripts: ['/js/paginas/notificacoes.js'],
    estilos: ['/css/notificacoes.css'],
  },
  {
    rota: '/monitoramento',
    arquivo: 'monitoramento.html',
    titulo: 'Monitoramento',
    area: 'monitoramento',
    menu: 'monitoramento',
    // Código de área restrita não fica em publico/: sai pela rota que confere o perfil.
    scripts: ['/restrito/js/paginas/monitoramento.js'],
    estilos: ['/css/tabela.css', '/css/monitoramento.css'],
  },
  {
    rota: '/power-bi',
    arquivo: 'power-bi.html',
    titulo: 'Power BI',
    area: 'power_bi',
    menu: 'power-bi',
    // Página só de leitura (RF-38): nenhum script, nenhum quadro e nenhuma origem da Microsoft.
    scripts: [],
    estilos: ['/css/tabela.css', '/css/power-bi.css'],
  },
  // Administração: três abas, cada uma com rota própria (docs/design.md, seção 5.8).
  {
    rota: '/administracao',
    arquivo: 'administracao-usuarios.html',
    titulo: 'Usuários · Administração',
    area: 'administracao',
    menu: 'administracao',
    scripts: ['/restrito/js/paginas/administracao-usuarios.js'],
    estilos: ['/css/tabela.css', '/css/administracao.css'],
  },
  {
    rota: '/administracao/log',
    arquivo: 'administracao-log.html',
    titulo: 'Log de acesso · Administração',
    area: 'administracao',
    menu: 'administracao',
    scripts: ['/restrito/js/paginas/administracao-log.js'],
    estilos: ['/css/tabela.css', '/css/administracao.css'],
  },
  {
    rota: '/administracao/feedbacks',
    arquivo: 'administracao-feedbacks.html',
    titulo: 'Feedbacks · Administração',
    area: 'administracao',
    menu: 'administracao',
    scripts: ['/restrito/js/paginas/administracao-feedbacks.js'],
    estilos: ['/css/administracao.css'],
  },
]);

// Arquivos de script de área restrita. O endereço é comparado com esta lista, e nunca usado para
// montar caminho de arquivo, então não há como pedir outro arquivo por ele.
const restrito = (arquivo, area) => [`/${arquivo}`, Object.freeze({ arquivo, area })];

export const ARQUIVOS_RESTRITOS = Object.freeze(
  new Map([
    restrito('restrito/js/paginas/monitoramento.js', 'monitoramento'),
    restrito('restrito/js/paginas/administracao-usuarios.js', 'administracao'),
    restrito('restrito/js/paginas/administracao-log.js', 'administracao'),
    restrito('restrito/js/paginas/administracao-feedbacks.js', 'administracao'),
    restrito('restrito/js/comum/administracao.js', 'administracao'),
  ]),
);

// Menu lateral, na ordem do desenho. Item que o perfil não acessa não aparece, e seção sem item
// também não.
export const MENU = Object.freeze([
  {
    secao: 'Painéis',
    itens: [
      { id: 'visao-geral', rotulo: 'Visão geral', rota: '/', icone: 'painel', area: 'paineis' },
      {
        id: 'vendedores-e-regioes',
        rotulo: 'Vendedores e regiões',
        rota: '/vendedores-e-regioes',
        icone: 'usuarios',
        area: 'paineis',
      },
    ],
  },
  {
    secao: 'Assistente',
    itens: [{ id: 'agente', rotulo: 'Agente', rota: '/agente', icone: 'conversa', area: 'agente' }],
  },
  {
    secao: 'Operação',
    itens: [
      { id: 'monitoramento', rotulo: 'Monitoramento', rota: '/monitoramento', icone: 'atividade', area: 'monitoramento' },
      { id: 'power-bi', rotulo: 'Power BI', rota: '/power-bi', icone: 'documento', area: 'power_bi' },
      { id: 'administracao', rotulo: 'Administração', rota: '/administracao', icone: 'engrenagem', area: 'administracao' },
    ],
  },
]);
