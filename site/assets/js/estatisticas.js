// --- ESTATÍSTICAS ---

// Variável global para armazenar os parâmetros do gradiente e evitar cálculos redundantes
window.statsGradiente = { lim_inf: 0, med: 50, lim_sup: 100 };

function graf() {
  renderGraficoNivel("disciplina");
}

// Função auxiliar: Calcula estatísticas globais de acerto do banco
// Função auxiliar: Calcula quartis IGNORANDO 0% e 100%
// Se não sobrar dados (só tem 0 ou 100), usa padrão 25/50/75.
function calcularQuartisGlobais() {
  let statsPorAssunto = {};

  // 1. Agrupa acertos e erros por Assunto
  db.forEach(q => {
    if (!q.respondidas || q.respondidas === 0) return;
    
    let chave = q.assunto || "Geral";
    if (!statsPorAssunto[chave]) statsPorAssunto[chave] = { r: 0, a: 0 };
    statsPorAssunto[chave].r += q.respondidas;
    statsPorAssunto[chave].a += q.acertos;
  });
  

  // 2. Calcula as taxas brutas
  let taxasBrutas = Object.values(statsPorAssunto).map(s => (s.a / s.r) * 100);

  // 3. FILTRO DE EXTREMOS
  // Mantém apenas o que está ENTRE 0 e 100 (exclusivo)
  let dataset = taxasBrutas.filter(t => t > 0 && t < 100);

  // Ordena
  dataset.sort((a, b) => a - b);

  // Fallback agora retorna apenas os pontos de controle do gráfico
    if (dataset.length === 0) {
        window.statsGradiente = { lim_inf: 0, med: 50, lim_sup: 100 };
        return window.statsGradiente;
    }

  // 5. Calcula Quartis nos dados filtrados
  const q1 = dataset[Math.floor(dataset.length * 0.25)];
  const med = dataset[Math.floor(dataset.length * 0.50)];
  const q3 = dataset[Math.floor(dataset.length * 0.75)];
  const iqr = q3 - q1;

  window.statsGradiente = {
    lim_inf: Math.max(0, q1 - (0.5 * iqr)),
    med: med,
    lim_sup: Math.min(100, q3 + (0.5 * iqr))
  };

  // Retorno simplificado contendo apenas a tríade do gradiente
  return window.statsGradiente;
}

// Função para gerar cor dinâmica (Gradiente: Vermelho -> Amarelo -> Verde)
function getCorGradiente(porcentagem) {
  // Se não passar stats, usa padrão fixo (segurança)
  const { lim_inf, med, lim_sup } = window.statsGradiente;

  const vermelho = { r: 255, g: 0, b: 0 }; 
  const amarelo = { r: 255, g: 255, b: 0 };  
  const verde = { r: 0, g: 255, b: 0 };


  // 1. Abaixo do 1º Quartil: Vermelho Sólido (Zona Crítica)
  if (porcentagem <= lim_inf) return `rgb(${vermelho.r}, ${vermelho.g}, ${vermelho.b})`;

  // 2. Acima do 3º Quartil: Verde Sólido (Zona de Excelência)
  if (porcentagem >= lim_sup) return `rgb(${verde.r}, ${verde.g}, ${verde.b})`;

  let inicio, fim, fator;

  // 3. Gradiente Vermelho -> Amarelo (Entre Q1 e Mediana)
  if (porcentagem < med) {
      inicio = vermelho;
      fim = amarelo;
      // Normaliza onde a porcentagem está entre Q1 e Med
      fator = (porcentagem - lim_inf) / (med - lim_inf);
  } 
  // 4. Gradiente Amarelo -> Verde (Entre Mediana e Q3)
  else {
      inicio = amarelo;
      fim = verde;
      // Normaliza onde a porcentagem está entre Med e Q3
      fator = (porcentagem - med) / (lim_sup - med);
  }

  // Interpolação Linear

  const r = Math.round(inicio.r + (fim.r - inicio.r) * fator);
  const g = Math.round(inicio.g + (fim.g - inicio.g) * fator);
  const b = Math.round(inicio.b + (fim.b - inicio.b) * fator);

  return `rgb(${r}, ${g}, ${b})`;
}


// [CÓDIGO INSERIDO] - Auxiliares para navegar na hierarquia Pai -> Filho de window.todosAssuntosDb
function _mapaAssuntosPorId() {
  const lista = Array.isArray(window.todosAssuntosDb) ? window.todosAssuntosDb : [];
  return Object.fromEntries(lista.map(a => [Number(a.id), a]));
}

function _obterNoNoNivel(assuntoId, paiAlvoId, mapa) {
  let atual = mapa[Number(assuntoId)];
  if (!atual) return null;

  // Se paiAlvoId for null, sobe até o assunto raiz (parent_id == null)
  if (paiAlvoId === null) {
    let visitados = new Set();
    while (atual.parent_id && mapa[Number(atual.parent_id)] && !visitados.has(atual.id)) {
      visitados.add(atual.id);
      atual = mapa[Number(atual.parent_id)];
    }
    return atual;
  }

  // Se estamos dentro de um pai específico:
  if (Number(atual.id) === Number(paiAlvoId)) {
    return { id: -Number(paiAlvoId), nome: `${atual.nome} (Geral)`, ehGeral: true };
  }

  // Sobe até encontrar o filho direto de paiAlvoId
  let visitados = new Set();
  while (atual && !visitados.has(atual.id)) {
    visitados.add(atual.id);
    if (Number(atual.parent_id) === Number(paiAlvoId)) return atual;
    atual = atual.parent_id ? mapa[Number(atual.parent_id)] : null;
  }
  return null;
}

// [CÓDIGO MODIFICADO] - Adicionado parâmetro paiId para drill-down em assuntos filhos
// [CÓDIGO EXCLUÍDO]
// function renderGraficoNivel(nivel, filtroDisciplina = null) {
function renderGraficoNivel(nivel, filtroDisciplina = null, paiId = null) {
  let ctx = el("chart").getContext("2d");

  if (window.myChart) window.myChart.destroy();

  let btnVoltar = el("btn-voltar-estatistica");
  let titulo = el("titulo-estatistica");
  const mapaAssuntos = _mapaAssuntosPorId();

  // [CÓDIGO MODIFICADO] - Controle do título e do botão Voltar para múltiplos níveis
  // [CÓDIGO EXCLUÍDO]
  // if (nivel === "disciplina") {
  //   btnVoltar.style.display = "none";
  //   titulo.innerText = "Desempenho por Disciplina";
  // } else {
  //   btnVoltar.style.display = "block";
  //   titulo.innerText = `Detalhes: ${filtroDisciplina}`;
  // }
  if (nivel === "disciplina") {
    btnVoltar.style.display = "none";
    titulo.innerText = "Desempenho por Disciplina";
  } else if (paiId === null) {
    btnVoltar.style.display = "block";
    btnVoltar.innerText = "⬅ Voltar para Disciplinas";
    btnVoltar.onclick = () => renderGraficoNivel("disciplina");
    titulo.innerText = `Detalhes: ${filtroDisciplina}`;
  } else {
    const paiObj = mapaAssuntos[Number(paiId)];
    const avoId = paiObj && paiObj.parent_id ? Number(paiObj.parent_id) : null;
    btnVoltar.style.display = "block";
    btnVoltar.innerText = avoId
      ? `⬅ Voltar para ${mapaAssuntos[avoId]?.nome || "Anterior"}`
      : `⬅ Voltar para ${filtroDisciplina}`;
    btnVoltar.onclick = () => renderGraficoNivel("assunto", filtroDisciplina, avoId);
    titulo.innerText = `Detalhes: ${filtroDisciplina} > ${paiObj ? paiObj.nome : ""}`;
  }

  // 1. Processamento dos Dados
  let stats = {};
  // [CÓDIGO INSERIDO] - Mapeia nome da barra -> ID do assunto (para detectar filhos no clique)
  let chaveParaId = {};

  db.forEach((q) => {
    const resp = q.respondidas || 0;
    const acer = q.acertos || 0;

    if (nivel === "disciplina") {
      // [CÓDIGO MODIFICADO] - Suporta múltiplas disciplinas por questão via disciplinas_lista
      const discs = Array.isArray(q.disciplinas_lista) && q.disciplinas_lista.length
        ? q.disciplinas_lista
        : [q.disciplina || "Indefinido"];

      discs.forEach(d => {
        if (!stats[d]) stats[d] = { r: 0, a: 0 };
        stats[d].r += resp;
        stats[d].a += acer;
      });
      return;
    }

    // Filtra questões da disciplina selecionada
    const pertenceDisc = Array.isArray(q.disciplinas_lista) && q.disciplinas_lista.length
      ? q.disciplinas_lista.includes(filtroDisciplina)
      : q.disciplina === filtroDisciplina;
    if (!pertenceDisc) return;

    // [CÓDIGO EXCLUÍDO]
    // let chave = (nivel === "disciplina") ? q.disciplina : q.assunto;
    // if (!chave) chave = "Indefinido";
    // if (!stats[chave]) stats[chave] = { r: 0, a: 0 };
    // stats[chave].r += (q.respondidas || 0);
    // stats[chave].a += (q.acertos || 0);

    // [CÓDIGO INSERIDO] - Agrupa questões no assunto pai/filho do nível atual sem duplicar a mesma questão
    const idsTags = Array.isArray(q.assuntos_ids) ? q.assuntos_ids : [];
    const nosContados = new Set();

    idsTags.forEach(aid => {
      const no = _obterNoNoNivel(aid, paiId, mapaAssuntos);
      if (!no || nosContados.has(no.nome)) return;
      nosContados.add(no.nome);

      if (!stats[no.nome]) stats[no.nome] = { r: 0, a: 0 };
      stats[no.nome].r += resp;
      stats[no.nome].a += acer;
      if (!no.ehGeral) chaveParaId[no.nome] = Number(no.id);
    });
  });

  // [CÓDIGO INSERIDO] - Verifica quais barras do nível atual possuem filhos com questões respondidas
  const temFilhos = (nomeBarra) => {
    const id = chaveParaId[nomeBarra];
    if (!id) return false;
    return Object.values(mapaAssuntos).some(a => Number(a.parent_id) === id);
  };

  // 2. Preparação para o Chart.js
  let labels = [], data = [], colors = [];

  let sortedKeys = Object.keys(stats).sort((a, b) => {
    let pA = stats[a].r > 0 ? (stats[a].a / stats[a].r) : 0;
    let pB = stats[b].r > 0 ? (stats[b].a / stats[b].r) : 0;
    return pB - pA;
  });

  calcularQuartisGlobais();

  el("legenda-quartis").innerHTML = `
    <strong>Parâmetros Calculados do Banco (0.5x IQR):</strong><br>
    <span style="color:#c0392b">🔴 Crítico: < ${window.statsGradiente.lim_inf.toFixed(1)}%</span> &nbsp;|&nbsp; 
    <span style="color:#f39c12">🟡 Mediana: ${window.statsGradiente.med.toFixed(1)}%</span> &nbsp;|&nbsp; 
    <span style="color:#27ae60">🟢 Excelência: > ${window.statsGradiente.lim_sup.toFixed(1)}%</span>
  `;

  for (let k of sortedKeys) {
    if (stats[k].r > 0) {
      labels.push(k);
      let p = (stats[k].a / stats[k].r) * 100;
      data.push(p.toFixed(1));
      colors.push(getCorGradiente(p));
    }
  }

  // 3. Renderização
  window.myChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: labels,
      datasets: [{
        label: "% de Acertos",
        data: data,
        backgroundColor: colors,
        borderWidth: 1
      }],
    },
    options: {
      responsive: true,
      scales: { y: { beginAtZero: true, max: 100 } },
      plugins: {
        tooltip: {
          callbacks: {
            label: function(context) {
              let val = context.parsed.y;
              let key = context.label;
              let total = stats[key].r;
              let acertos = stats[key].a;
              const dica = (nivel === "assunto" && temFilhos(key)) ? " (clique para ver subassuntos)" : "";
              return `${val}% (${acertos}/${total} questões)${dica}`;
            }
          }
        }
      },
      // [CÓDIGO MODIFICADO] - Permite clicar em disciplinas e em assuntos que possuam filhos
      onClick: (e, elements) => {
        if (elements.length === 0) return;
        let index = elements[0].index;
        let clicado = labels[index];

        if (nivel === "disciplina") {
          renderGraficoNivel("assunto", clicado, null);
        } else if (nivel === "assunto" && temFilhos(clicado)) {
          renderGraficoNivel("assunto", filtroDisciplina, chaveParaId[clicado]);
        }
      },
      onHover: (event, chartElement) => {
        if (!chartElement.length) {
          event.native.target.style.cursor = 'default';
          return;
        }
        const label = labels[chartElement[0].index];
        const clicavel = nivel === "disciplina" || (nivel === "assunto" && temFilhos(label));
        event.native.target.style.cursor = clicavel ? 'pointer' : 'default';
      }
    }
  });
}


let chartEvolucao = null;

async function renderizarHistoricoStats() {
    try {
        const resp = await fetch(`${API}/historico`);
        const logs = await resp.json();

        if (!logs.length) return;

        // 1. Processamento de Dados: Agrupar por Data
        const dadosPorDia = {};
        logs.forEach(log => {
            // Extrai apenas a data (DD/MM/YYYY) descartando a hora
            const dataPura = log.data.split(' ')[0]; 
            if (!dadosPorDia[dataPura]) {
                dadosPorDia[dataPura] = { respondidas: 0, acertos: 0 };
            }
            dadosPorDia[dataPura].respondidas++;
            dadosPorDia[dataPura].acertos += log.resultado; // Soma 0 ou 1
        });

        const labels = Object.keys(dadosPorDia);
        const valores = labels.map(d => ((dadosPorDia[d].acertos / dadosPorDia[d].respondidas) * 100).toFixed(1));

        // 2. Renderizar Gráfico de Linha (Evolução)
        const ctx = document.getElementById('chart-evolucao').getContext('2d');
        if (chartEvolucao) chartEvolucao.destroy();

        chartEvolucao = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: '% de Acerto Diário',
                    data: valores,
                    borderColor: '#27ae60',
                    backgroundColor: 'rgba(39, 174, 96, 0.1)',
                    borderWidth: 3,
                    fill: true,
                    tension: 0.3
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { beginAtZero: true, max: 100 } }
            }
        });

        // 3. Preencher Tabela de Últimas Respostas
        const tbody = document.querySelector("#tabela-historico-recente tbody");
        tbody.innerHTML = logs.slice(-10).reverse().map(log => `
            <tr>
                <td style="padding: 8px;">${log.data}</td>
                <td>${log.q_id}</td>
                <td>${log.disciplina}</td>
                <td>${log.assunto}</td>
                <td style="font-weight:bold; color: ${log.resultado ? 'var(--green)' : 'var(--red)'}">
                    ${log.resultado ? 'Acertou' : 'Errou'}
                </td>
            </tr>
        `).join('');

    } catch (e) { console.error("Erro nas estatísticas históricas:", e); }
}