// Página provisória: lê /api/saude e descreve a base em uso.
const SITUACOES = {
  demonstracao_data_fixa: 'base de demonstração, data fixa',
  carregando: 'carga em andamento',
  sem_base: 'nenhuma carga válida ainda',
  em_construcao: 'monitoramento do feed em construção',
};

const ORIGENS = {
  snapshot: 'snapshot',
  feed: 'feed',
  ultima_carga_valida: 'última carga válida',
};

function formatarData(iso) {
  const [ano, mes, dia] = iso.split('-');
  return `${dia}/${mes}/${ano}`;
}

async function mostrarEstado() {
  const alvo = document.getElementById('estado-base');
  try {
    const resposta = await fetch('/api/saude', { headers: { Accept: 'application/json' } });
    const saude = await resposta.json();
    const situacao = SITUACOES[saude.situacao] ?? saude.situacao;
    if (saude.base) {
      alvo.textContent =
        `Data de corte ${formatarData(saude.base.dataCorte)}, origem ${ORIGENS[saude.base.origem] ?? saude.base.origem}, ${situacao}.`;
    } else {
      alvo.textContent = `Base indisponível: ${situacao}.`;
      if (saude.cargaEmAndamento) setTimeout(mostrarEstado, 1000);
    }
  } catch {
    alvo.textContent = 'Não foi possível consultar o servidor. Confira se ele continua rodando.';
  }
}

mostrarEstado();
