const DIAS_SEMANA = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
window.planoAtual = window.planoAtual || {
    grade: {},
    horas: {},
    intervalos: {
        "Segunda": [], "Terça": [], "Quarta": [], "Quinta": [], "Sexta": [], "Sábado": [], "Domingo": []
    } };

// [CÓDIGO INSERIDO] - Helpers de opções, pincel de rotina 24h, assuntos por desempenho, Teoria/Questões e Pomodoro
function getOpcoesPlano() {
    return {
        rotina_24h: false,
        incluir_assuntos: false,
        separar_teoria_questoes: false,
        preferencia_tq: "seguida",
        intervalo_min_valor: 24,
        intervalo_min_unidade: "horas",
        pomodoro_ativo: false,
        pomodoro_estudo: 50,
        pomodoro_pausa: 10,
        ...(window.configPlano || {})
    };
}

function getLimitesGradeMinutos() {
    if (getOpcoesPlano().rotina_24h) return { startMin: 0, endMin: 1440 };
    return {
        startMin: converterParaMinutos(el("plan-config-inicio")?.value || "03:00"),
        endMin: converterParaMinutos(el("plan-config-fim")?.value || "17:00")
    };
}

// --- ROTINA DE FUNDO (24H) ---
// [NOVO] Seleciona dias úteis ou todos os dias na barra de rotina
function selecionarDiasRotina(tipo) {
    const uteis = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta"];
    document.querySelectorAll(".chk-rot-dia").forEach(chk => {
        chk.checked = tipo === "todos" ? true : uteis.includes(chk.value);
    });
}

// [NOVO] Preenche ou limpa rotina em lote (suporta virada da meia-noite)
function preencherRotinaEmLote(limpar = false) {
    const atividade = (el("rot-atividade")?.value || "").trim();
    const inicioStr = el("rot-inicio")?.value;
    const fimStr = el("rot-fim")?.value;
    const diasMarcados = Array.from(document.querySelectorAll(".chk-rot-dia:checked")).map(c => c.value);

    if (!limpar && !atividade) return alert("Informe o nome da atividade.");
    if (!inicioStr || !fimStr) return alert("Informe o horário de início e fim.");
    if (diasMarcados.length === 0) return alert("Selecione pelo menos um dia da semana.");

    const minI = converterParaMinutos(inicioStr);
    const minF = converterParaMinutos(fimStr);
    if (minI === minF) return alert("Início e fim não podem ser iguais.");

    window.planoAtual.rotina = window.planoAtual.rotina || {};
    window.planoAtual.detalhes = window.planoAtual.detalhes || {};

    const aplicarCelula = (dia, minAtual) => {
        const h = Math.floor(minAtual / 60).toString().padStart(2, "0");
        const m = (minAtual % 60).toString().padStart(2, "0");
        const chave = `cell-${dia}-${h}:${m}`;

        if (limpar) {
            delete window.planoAtual.rotina[chave];
        } else {
            window.planoAtual.rotina[chave] = atividade;
            window.planoAtual.grade[chave] = "Descanso";
            delete window.planoAtual.detalhes[chave];
        }
    };

    diasMarcados.forEach(dia => {
        const diaIdx = DIAS_SEMANA.indexOf(dia);
        const proxDia = DIAS_SEMANA[(diaIdx + 1) % DIAS_SEMANA.length];

        for (let m = 0; m < 1440; m += 30) {
            if (minF > minI) {
                if (m >= minI && m < minF) aplicarCelula(dia, m);
            } else {
                if (m >= minI) aplicarCelula(dia, m);
                if (m < minF) aplicarCelula(proxDia, m);
            }
        }
    });

    renderizarGridPlano();
}


// --- ASSUNTOS RAIZ POR DESEMPENHO + TEORIA/QUESTÕES ---
function obterAssuntosRaizPrioritarios(disciplina) {
    const mapa = Object.fromEntries((window.todosAssuntosDb || []).map(a => [Number(a.id), a]));
    const stats = {};

    // Inicializa todos os assuntos raiz da disciplina (a partir de opcoes.assuntos)
    (window.opcoes?.assuntos || []).forEach(a => {
        if (String(a.disciplina || "").trim().toLowerCase() !== String(disciplina || "").trim().toLowerCase()) return;
        let atual = mapa[Number(a.id)];
        if (!atual) return;
        const vis = new Set();
        while (atual.parent_id && mapa[Number(atual.parent_id)] && !vis.has(atual.id)) {
            vis.add(atual.id);
            atual = mapa[Number(atual.parent_id)];
        }
        if (!stats[atual.nome]) stats[atual.nome] = { r: 0, a: 0 };
    });

    // Soma desempenho das questões em db agrupando no assunto raiz
    (window.db || []).forEach(q => {
        const pertence = Array.isArray(q.disciplinas_lista) && q.disciplinas_lista.length
            ? q.disciplinas_lista.includes(disciplina)
            : q.disciplina === disciplina;
        if (!pertence) return;

        const resp = q.respondidas || 0;
        const acer = q.acertos || 0;
        const contados = new Set();
        (q.assuntos_ids || []).forEach(aid => {
            let atual = mapa[Number(aid)];
            if (!atual) return;
            const vis = new Set();
            while (atual.parent_id && mapa[Number(atual.parent_id)] && !vis.has(atual.id)) {
                vis.add(atual.id);
                atual = mapa[Number(atual.parent_id)];
            }
            if (contados.has(atual.nome)) return;
            contados.add(atual.nome);
            if (!stats[atual.nome]) stats[atual.nome] = { r: 0, a: 0 };
            stats[atual.nome].r += resp;
            stats[atual.nome].a += acer;
        });
    });

    // Ordena do pior desempenho suavizado para o melhor: (acertos + 2) / (respondidas + 4)
    return Object.entries(stats)
        .map(([nome, s]) => ({ nome, taxaSuave: (s.a + 2) / (s.r + 4), r: s.r }))
        .sort((x, y) => x.taxaSuave - y.taxaSuave)
        .map(x => x.nome);
}

function atribuirDetalhesSessoes() {
    const opt = getOpcoesPlano();
    window.planoAtual.detalhes = {};
    if (!opt.incluir_assuntos && !opt.separar_teoria_questoes) return;

    // 1. Extrai todas as sessões contínuas da semana em ordem cronológica
    const sessoesPorDisc = {};
    DIAS_SEMANA.forEach((dia, diaIdx) => {
        const chaves = Object.keys(window.planoAtual.grade)
            .filter(k => k.startsWith(`cell-${dia}-`))
            .sort();

        let atual = null;
        chaves.forEach(chave => {
            const mat = window.planoAtual.grade[chave];
            const ehMateria = Boolean(window.planConfig[mat]);
            const horaStr = chave.split("-").pop();
            const minAbs = diaIdx * 1440 + converterParaMinutos(horaStr);

            if (ehMateria && atual && atual.materia === mat && minAbs === atual.ultimoMin + 30) {
                atual.chaves.push(chave);
                atual.ultimoMin = minAbs;
            } else {
                if (atual) {
                    sessoesPorDisc[atual.materia] = sessoesPorDisc[atual.materia] || [];
                    sessoesPorDisc[atual.materia].push(atual);
                }
                atual = ehMateria ? { materia: mat, diaIdx, inicioMin: minAbs, ultimoMin: minAbs, chaves: [chave] } : null;
            }
        });
        if (atual) {
            sessoesPorDisc[atual.materia] = sessoesPorDisc[atual.materia] || [];
            sessoesPorDisc[atual.materia].push(atual);
        }
    });

    // 2. Para cada disciplina, atribui assunto raiz e Teoria/Questões conforme preferência
    Object.entries(sessoesPorDisc).forEach(([disc, sessoes]) => {
        const assuntos = opt.incluir_assuntos ? obterAssuntosRaizPrioritarios(disc) : [];
        let idxAssunto = 0;
        const proxAssunto = () => assuntos.length ? assuntos[idxAssunto++ % assuntos.length] : "";

        if (!opt.separar_teoria_questoes) {
            sessoes.forEach(s => {
                const ass = proxAssunto();
                s.chaves.forEach(c => { window.planoAtual.detalhes[c] = { assunto: ass, atividade: "" }; });
            });
            return;
        }

        if (opt.preferencia_tq === "seguida") {
            sessoes.forEach(s => {
                const ass = proxAssunto();
                const metade = Math.ceil(s.chaves.length / 2);
                s.chaves.forEach((c, i) => {
                    const ativ = s.chaves.length === 1 ? "Teoria + Questões" : (i < metade ? "Teoria" : "Questões");
                    window.planoAtual.detalhes[c] = { assunto: ass, atividade: ativ };
                });
            });
            return;
        }

        // dia_seguinte ou intervalo_min: emparelha sessões respeitando o espaçamento mínimo
        const minGapMin = opt.preferencia_tq === "dia_seguinte"
            ? 1440 - 720 // pelo menos no dia seguinte (diaIdx diferente)
            : (opt.intervalo_min_unidade === "dias" ? opt.intervalo_min_valor * 1440 : opt.intervalo_min_valor * 60);

        const usadas = new Set();
        sessoes.forEach((s, i) => {
            if (usadas.has(i)) return;
            const ass = proxAssunto();

            // Procura a primeira sessão futura que respeita o intervalo
            let parIdx = -1;
            for (let j = i + 1; j < sessoes.length; j++) {
                if (usadas.has(j)) continue;
                const s2 = sessoes[j];
                const okGap = opt.preferencia_tq === "dia_seguinte"
                    ? (s2.diaIdx > s.diaIdx)
                    : ((s2.inicioMin - s.inicioMin) >= minGapMin);
                if (okGap) { parIdx = j; break; }
            }

            if (parIdx !== -1) {
                usadas.add(i);
                usadas.add(parIdx);
                s.chaves.forEach(c => { window.planoAtual.detalhes[c] = { assunto: ass, atividade: "Teoria" }; });
                sessoes[parIdx].chaves.forEach(c => { window.planoAtual.detalhes[c] = { assunto: ass, atividade: "Questões" }; });
            } else {
                usadas.add(i);
                const metade = Math.ceil(s.chaves.length / 2);
                s.chaves.forEach((c, k) => {
                    const ativ = s.chaves.length === 1 ? "Teoria + Questões" : (k < metade ? "Teoria" : "Questões");
                    window.planoAtual.detalhes[c] = { assunto: ass, atividade: ativ };
                });
            }
        });
    });
}

// --- POMODORO INTEGRADO ---
const pomoEstado = { rodando: false, fase: "estudo", restanteSeg: 3000 };

function _tocarBeepPomodoro() {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = 880;
        osc.connect(ctx.destination);
        osc.start();
        setTimeout(() => { osc.stop(); ctx.close(); }, 300);
    } catch {}
}

function atualizarUIPomodoro() {
    const timerEl = el("pomo-timer");
    const faseEl = el("pomo-fase");
    const btnEl = el("btn-pomo-toggle");
    if (!timerEl) return;
    const mm = Math.floor(pomoEstado.restanteSeg / 60).toString().padStart(2, "0");
    const ss = (pomoEstado.restanteSeg % 60).toString().padStart(2, "0");
    timerEl.innerText = `${mm}:${ss}`;
    if (faseEl) faseEl.innerText = pomoEstado.fase === "estudo" ? "🍅 Estudo" : "🎮 Pausa / Diversão";
    if (btnEl) btnEl.innerText = pomoEstado.rodando ? "Pausar" : "Iniciar";
}

function resetarPomodoro() {
    const opt = getOpcoesPlano();
    pomoEstado.rodando = false;
    pomoEstado.restanteSeg = (pomoEstado.fase === "estudo" ? opt.pomodoro_estudo : opt.pomodoro_pausa) * 60;
    atualizarUIPomodoro();
}

function alternarFasePomodoro() {
    pomoEstado.fase = pomoEstado.fase === "estudo" ? "pausa" : "estudo";
    resetarPomodoro();
}

function togglePomodoro() {
    pomoEstado.rodando = !pomoEstado.rodando;
    atualizarUIPomodoro();
}

window.planConfig = window.planConfig || {};

const PALETA_CORES = [
    "var(--purple)", "var(--disc-blue)", "var(--succ)", 
    "var(--orange)", "var(--acc)", "var(--sec)",
    "var(--disc-pink)", "var(--disc-teal)",
    "var(--disc-indigo)", "var(--disc-lime)",
    "#e67e22", "#1abc9c", "#34495e"
];

const converterParaMinutos = (timeStr) => {
    const [h, m] = (timeStr || "00:00").split(':').map(Number);
    return h * 60 + m;
};

// ==========================================
// PARÂMETROS DO MOTOR DE ALOCAÇÃO (HEURÍSTICA)
// ==========================================
const MOTOR_MAX_TENTATIVAS = 10000; // Limite de exaustão do algoritmo
const MOTOR_RELAX_NIVEL_1 = 3000;  // Permite repetir matéria no dia (não sequencial)
const MOTOR_RELAX_NIVEL_2 = 6000;  // Permite repetir matéria colada (se necessário)

// [CÓDIGO INSERIDO] - Função para buscar o plano persistido no servidor Python
async function carregarPlanoServidor() {
    try {
        const response = await fetch(`${API}/plan`);
        if (response.ok) {
            const planoSalvo = await response.json();
            
            // Verifica se o plano retornado possui dados válidos antes de sobrescrever a memória
            if (planoSalvo.grade && Object.keys(planoSalvo.grade).length > 0) {
                window.planoAtual = planoSalvo;

                // [CÓDIGO INSERIDO] - Restaura as disciplinas no objeto global e força renderização
                window.opcoes = window.opcoes || {};
                if ((!window.opcoes.disciplinas || window.opcoes.disciplinas.length === 0) && window.planoAtual.config_inputs) {
                    window.opcoes.disciplinas = Object.keys(window.planoAtual.config_inputs);
                }
                renderizarTabelaPesos();
                
                // [CÓDIGO INSERIDO] - Atualiza a interface visual com os dados carregados
                renderizarGridPlano();
                if (window.planoAtual.horas) {
                    renderizarListaSugestao(window.planoAtual.horas);
                }
            }
        }
    } catch (error) {
        console.error("Erro ao carregar plano do servidor:", error);
    }
}

// Função Unificada para montar o plano completo
async function fluxoGerarPlanoCompleto() {
    try {
        if (typeof showLoader === 'function') showLoader("Calculando e distribuindo matérias...");


        /*========          chamada travada         ==================================
        // 1. Cálculo TOPSIS (Horas)
        await calcularPlanoTopsis(true); // Passei 'true' para indicar modo silencioso se necessário
        ===============================================================================*/

        // Alterada a chamada para a função renomeada
        await calcularPlanoSAW(true);

        // 2. Sincronização da Grade (Aplica "Estudar" nos slots disponíveis)
        aplicarIntervalosNaGrade();

        // 3. Distribuição Inteligente das Disciplinas
        distribuirSugestoesNaGrade();

        // 4. Alternância de Interface
        alternarVisibilidadePlano(true);

    } catch (error) {
        console.error("Erro ao gerar plano:", error);
        alert("Ocorreu um erro ao processar o plano de estudos.");
    } finally {
        if (typeof hideLoader === 'function') hideLoader();
    }
}

// Função para alternar entre os modos Configuração e Resultado
function alternarVisibilidadePlano(mostrarPlano) {
    const config = el("wrapper-config-inputs");
    const sugestoes = el("lista-sugestao-horas");
    const pesosGlobais = el("wrapper-pesos-globais");
    const resultStats = el("wrapper-resultado-stats");
    const resultGrade = el("wrapper-grade-resultado");
    const btnGerar = el("btn-gerar-plano");
    const btnVoltar = el("btn-voltar-config");
    const btnSalvar = el("btn-salvar-final");

    if (mostrarPlano) {
        config.style.display = "none";
        sugestoes.style.display = "none";
        pesosGlobais.style.display = "none";
        resultStats.style.display = "block";
        resultGrade.style.display = "block";
        btnGerar.style.display = "none";
        btnVoltar.style.display = "inline-block";
        btnSalvar.style.display = "inline-block";
    } else {
        config.style.display = "block";
        sugestoes.style.display = "block";
        pesosGlobais.style.display = "block";
        resultStats.style.display = "none";
        resultGrade.style.display = "none";
        btnGerar.style.display = "inline-block";
        btnVoltar.style.display = "none";
        btnSalvar.style.display = "none";
    }
}


function initPlanoEstudos() {
    if (window.opcoes.disciplinas) {
        window.opcoes.disciplinas.forEach((nome, index) => {
            if (!window.planConfig[nome]) {
                window.planConfig[nome] = {
                    corIndex: index % PALETA_CORES.length, // Atribui cor da paleta
                    min: 2, // Default: 1h
                    max: 4  // Default: 2h
                };
            }
        });
    }
   
    const headerDias = el("header-dias");
    if (headerDias && headerDias.children.length === 1) {
        DIAS_SEMANA.forEach(d => {
            const th = document.createElement("th");
            th.innerText = d;
            headerDias.appendChild(th);
        });
    };

    // Renderiza a tabela de pesos para as disciplinas carregadas
    renderizarTabelaPesos();

   
    renderizarConfigIntervalos();

    // Declarar a variável 'grid' antes de usá-la no 'if'
    const grid = el("corpo-grade-estudos");

    if (grid) {
        renderizarGridPlano();
    } else {
        console.warn("Elemento 'corpo-grade-estudos' não encontrado no DOM.");
    }
}


function renderizarTabelaPesos() {
    const tbody = el("corpo-pesos-disciplinas");
    if (!tbody || !window.opcoes.disciplinas) return;

    tbody.innerHTML = "";
    window.opcoes.disciplinas.forEach(disc => {
        const meta = window.planConfig[disc] || { min: 2, max: 4, corIndex: 0};
        
        // [CÓDIGO INSERIDO] - Busca valores salvos, se não existirem, usa os defaults
        const salvo = (window.planoAtual.config_inputs && window.planoAtual.config_inputs[disc]) ? 
                      window.planoAtual.config_inputs[disc] : null;

        const valPeso = salvo ? salvo.peso : (disc.includes("Específicos") ? 65 : 14);
        const valTipo = salvo ? salvo.tipo : (disc.includes("Específicos") ? 'eliminatorio' : 'classificatorio');
        const valMin  = salvo ? salvo.min  : meta.min;
        const valMax  = salvo ? salvo.max  : meta.max;

        const idx = meta.corIndex || 0;
        const corLinha = PALETA_CORES[idx];

        // [CÓDIGO MODIFICADO] - Tenta recuperar o peso salvo anteriormente no planoAtual
        let pesoSalvo = null;
        if (window.planoAtual.criterios) {
            const crit = window.planoAtual.criterios.find(c => c.disciplina === disc);
            if (crit) pesoSalvo = crit.valor_prova || crit.peso_prova;
        }

        
        tbody.innerHTML += `
            <tr">
                <td style="border-left: 5px solid ${corLinha}">${disc}</td>
                <td><input type="number" step="0.1" value="${valPeso}" class="peso-mcda" data-disc="${disc}"></td>
                <td>
                    <select class="tipo-mcda" data-disc="${disc}">
                        <option value="eliminatorio" ${valTipo === 'eliminatorio' ? 'selected' : ''}>Elim.</option>
                        <option value="classificatorio" ${valTipo === 'classificatorio' ? 'selected' : ''}>Class.</option>
                    </select>
                </td>
                <td><input type="number" class="sessao-min" data-disc="${disc}" value="${valMin}" title="Mínimo de blocos seguidos (ex: 2 = 1h)"></td>
                <td><input type="number" class="sessao-max" data-disc="${disc}" value="${valMax}" title="Máximo de blocos seguidos (ex: 4 = 2h)"></td>
            </tr>
        `;
    });
}


function renderizarConfigIntervalos() {
    const container = el("container-config-dias");
    if (!container) return;

    container.innerHTML = "";
    DIAS_SEMANA.forEach(dia => {
        const diaDiv = document.createElement("div");
        diaDiv.style = "border: 1px solid #ddd; padding: 8px; border-radius: 4px; background: #fff;";
        diaDiv.innerHTML = `
            <strong style="display:block; margin-bottom:5px; font-size:0.9em;">${dia}</strong>
            <div id="lista-intervalos-${dia}"></div>
            <button onclick="adicionarInputIntervalo('${dia}')" style="width:100%; margin-top:5px; cursor:pointer; font-size:0.7em;">+ Intervalo</button>
        `;
        container.appendChild(diaDiv);
        
        // Renderiza intervalos já salvos para este dia
        const lista = window.planoAtual.intervalos[dia] || [];
        lista.forEach((int, index) => {
            criarLinhaIntervalo(dia, index, int.inicio, int.fim);
        });
    });
    calcularHorasTotaisDisponiveis();
}

function adicionarInputIntervalo(dia) {
    if (!window.planoAtual.intervalos[dia]) window.planoAtual.intervalos[dia] = [];
    window.planoAtual.intervalos[dia].push({ inicio: "10:00", fim: "17:00" });
    renderizarConfigIntervalos();
}

function criarLinhaIntervalo(dia, index, inicio, fim) {
    const lista = el(`lista-intervalos-${dia}`);
    const item = document.createElement("div");
    item.style = "display:flex; gap:2px; margin-bottom:4px; align-items:center;";
    item.innerHTML = `
        <input type="time" value="${inicio}" onchange="atualizarIntervalo('${dia}', ${index}, 'inicio', this.value)" style="width:45%; font-size:0.8em; padding:2px;">
        <input type="time" value="${fim}" onchange="atualizarIntervalo('${dia}', ${index}, 'fim', this.value)" style="width:45%; font-size:0.8em; padding:2px;">
        <button onclick="removerIntervalo('${dia}', ${index})" style="color:red; border:none; background:none; cursor:pointer;">×</button>
    `;
    lista.appendChild(item);
}

function atualizarIntervalo(dia, index, campo, valor) {
    window.planoAtual.intervalos[dia][index][campo] = valor;
    calcularHorasTotaisDisponiveis();
}

function removerIntervalo(dia, index) {
    window.planoAtual.intervalos[dia].splice(index, 1);
    renderizarConfigIntervalos();
}


function calcularHorasTotaisDisponiveis() {
    let totalMinutos = 0;
    
    DIAS_SEMANA.forEach(dia => {
        const intervalos = window.planoAtual.intervalos[dia] || [];
        intervalos.forEach(int => {
            const [h1, m1] = int.inicio.split(':').map(Number);
            const [h2, m2] = int.fim.split(':').map(Number);
            const minInicio = h1 * 60 + m1;
            const minFim = h2 * 60 + m2;
            /* [CÓDIGO EXCLUÍDO]
            // if (minFim > minInicio) totalMinutos += (minFim - minInicio) + 30;
            */

            // [CÓDIGO MODIFICADO] - Remoção do acréscimo indevido de 30 minutos para refletir a carga real
            if (minFim > minInicio) {
                totalMinutos += (minFim - minInicio);
            }

        });
    });

    const totalHoras = (totalMinutos / 60).toFixed(1);
    const display = el("carga-calculada-total");
    if (display) display.innerText = totalHoras;

    return totalHoras;
}

// Força o reset completo da grade para "Estudar" antes da distribuição
function aplicarIntervalosNaGrade() {
    // [CÓDIGO MODIFICADO] - Usa 00:00–24:00 se rotina_24h estiver ativo
    const { startMin, endMin } = getLimitesGradeMinutos();
    const usarRotina = getOpcoesPlano().rotina_24h;

    DIAS_SEMANA.forEach(dia => {
        const intervalos = window.planoAtual.intervalos[dia] || [];
        
        for (let minAtual = startMin; minAtual < endMin; minAtual += 30) {
            const h = Math.floor(minAtual / 60);
            const m = minAtual % 60;
            const horaStr = `${h.toString().padStart(2,'0')}:${m.toString().padStart(2,'0')}`;
            const chave = `cell-${dia}-${horaStr}`;
            const temRotina = usarRotina && Boolean(window.planoAtual.rotina && window.planoAtual.rotina[chave]);
            
            let estaNoIntervalo = false;
            intervalos.forEach(int => {
                const minI = converterParaMinutos(int.inicio);
                const minF = converterParaMinutos(int.fim);
                // [CÓDIGO MODIFICADO] - Uso do <= para validar o bloco que inicia no horário de término
                if (minAtual >= minI && minAtual < minF) estaNoIntervalo = true;
            });

            // [CÓDIGO MODIFICADO] - Bloqueia horários ocupados pela rotina
            if (estaNoIntervalo && !temRotina) {
                window.planoAtual.grade[chave] = "Estudar";
            } else {
                window.planoAtual.grade[chave] = "Descanso";
            }
        }
    });
    renderizarGridPlano();
}

function capturarRestricoesUI() {
    const restricoes = {};
    document.querySelectorAll(".peso-mcda").forEach(input => {
        const disc = input.getAttribute("data-disc").trim();
        const inputMin = document.querySelector(`.sessao-min[data-disc="${disc}"]`);
        const inputMax = document.querySelector(`.sessao-max[data-disc="${disc}"]`);
        const selectTipo = document.querySelector(`.tipo-mcda[data-disc="${disc}"]`);
        
        restricoes[disc] = {
            materia: disc,
            peso: parseFloat(input.value),
            tipo: selectTipo ? selectTipo.value : 'classificatorio',
            min: parseInt(inputMin.value) || 2,
            max: parseInt(inputMax.value) || 4,
            horasOriginais: window.planoAtual.horas[disc] || 0
        };
    });
    return restricoes;
}

async function distribuirSugestoesNaGrade() {
    const restricoes = capturarRestricoesUI();
    const gradeTeste = resetarGradeParaSlotsEstudar(); // Gera a grade com "Estudar" e "Descanso"

    // 1. DISCRETIZAÇÃO: Contagem de slots físicos disponíveis
    const totalSlotsDisponiveis = Object.values(gradeTeste).filter(v => v === "Estudar").length;
    console.log(`🏭 Capacidade Total da Fábrica: ${totalSlotsDisponiveis} slots.`);

    // 2. Cálculo da Proporção baseada no output do MCDA (window.planoAtual.horas)
    const totalHorasTeoricas = Object.values(window.planoAtual.horas).reduce((a, b) => a + b, 0);
    
    // Distribuímos os slots proporcionalmente (Método de Hamilton/Resto Maior)
    let totalAlocado = 0;
    Object.keys(window.planoAtual.horas).forEach(materia => {
        const proporcao = window.planoAtual.horas[materia] / totalHorasTeoricas;
        // Força a variável a ser discreta (Inteiro)
        let slotsDiscretos = Math.floor(proporcao * totalSlotsDisponiveis);
        
        // Garante que o Sessão Min seja respeitado se houver carga mínima
        if (slotsDiscretos > 0 && slotsDiscretos < restricoes[materia].min) {
            slotsDiscretos = restricoes[materia].min;
        }

        restricoes[materia].blocosRestantes = slotsDiscretos;
        totalAlocado += slotsDiscretos;
    });

    // [CÓDIGO INSERIDO] - Trava de segurança para impedir estado matematicamente impossível
    if (totalAlocado > totalSlotsDisponiveis) {
        console.warn(`Ajustando blocos: alocação teórica (${totalAlocado}) excede capacidade (${totalSlotsDisponiveis}).`);
        let excesso = totalAlocado - totalSlotsDisponiveis;
        for (let mat in restricoes) {
            while (excesso > 0 && restricoes[mat].blocosRestantes > 1) {
                restricoes[mat].blocosRestantes--;
                excesso--;
            }
        }
        totalAlocado = totalSlotsDisponiveis;
    }

    // 3. Ajuste de Saldo (Preencher o que sobrou devido ao Math.floor)
    let saldo = totalSlotsDisponiveis - totalAlocado;
    if (saldo > 0) {
        // O "resto" vai para a disciplina com maior peso (Conhecimentos Específicos)
        const principal = Object.values(restricoes).sort((a,b) => b.peso - a.peso)[0].materia;
        restricoes[principal].blocosRestantes += saldo;
        console.log(`⚖️ Ajuste de saldo: +${saldo} slots para ${principal}`);
    }

    // 4. Início das Tentativas de Alocação
    let sucesso = false;
    let tentativas = 0;
    let nivelRelaxamento = 0;

    // [CÓDIGO MODIFICADO] - Uso das constantes corretas e acréscimo de nível crítico final
    while (!sucesso && tentativas < MOTOR_MAX_TENTATIVAS) {
        let inventario = gerarCombinacoesAleatoriasComSlotsFixos(restricoes);
        let gradeAtual = resetarGradeParaSlotsEstudar();
        
        if (tentarEncaixeLote(inventario, gradeAtual, nivelRelaxamento, restricoes)) {
            window.planoAtual.grade = gradeAtual;
            sucesso = true;
            console.log("✅ Produção Finalizada com Sucesso!");
        } else {
            tentativas++;
            if (tentativas > MOTOR_RELAX_NIVEL_1) nivelRelaxamento = 1;
            if (tentativas > MOTOR_RELAX_NIVEL_2) nivelRelaxamento = 2;
            if (tentativas > (MOTOR_MAX_TENTATIVAS - 500)) nivelRelaxamento = 3; 
        }
    }

    if (!sucesso) {
        console.warn(`⚠️ O algoritmo exauriu o limite de ${MOTOR_MAX_TENTATIVAS} tentativas.`);
    }

    // [CÓDIGO INSERIDO] - Preenche assuntos (1º nível) e Teoria/Questões conforme preferências
    atribuirDetalhesSessoes();
    renderizarGridPlano();
}

function gerarCombinacoesAleatoriasComSlotsFixos(restricoes) {
    let inventario = [];
    Object.values(restricoes).forEach(r => {
        let saldoMat = r.blocosRestantes;
        
        while (saldoMat > 0) {
            let tamanho = Math.floor(Math.random() * (r.max - r.min + 1)) + r.min;
            
            if (tamanho > saldoMat) tamanho = saldoMat;
            if (saldoMat - tamanho < r.min && saldoMat - tamanho > 0) tamanho = saldoMat;

            inventario.push({ materia: r.materia, tamanho: tamanho, peso: r.peso });
            saldoMat -= tamanho;
        }
    });
    return inventario.sort(() => Math.random() - 0.5);
}
// MODIFICAÇÃO: Ajuste no helper de reset para respeitar os intervalos salvos
function resetarGradeParaSlotsEstudar() {
    let novaGrade = {};
    
    // [CÓDIGO MODIFICADO] - Respeita modo 24h e bloqueios de rotina
    const { startMin, endMin } = getLimitesGradeMinutos();
    const usarRotina = getOpcoesPlano().rotina_24h;

    DIAS_SEMANA.forEach(dia => {
        const intervalos = window.planoAtual.intervalos[dia] || [];
        for (let minAtual = startMin; minAtual < endMin; minAtual += 30) {
            const h = Math.floor(minAtual / 60);
            const m = minAtual % 60;
            const horaStr = `${h.toString().padStart(2,'0')}:${m.toString().padStart(2,'0')}`;
            const chave = `cell-${dia}-${horaStr}`;
            // [CÓDIGO INSERIDO]
            const temRotina = usarRotina && Boolean(window.planoAtual.rotina && window.planoAtual.rotina[chave]);
            
            let estaNoIntervalo = false;
            intervalos.forEach(int => {
                const minI = converterParaMinutos(int.inicio);
                const minF = converterParaMinutos(int.fim);
                if (minAtual >= minI && minAtual < minF) estaNoIntervalo = true;
            });

            // [CÓDIGO EXCLUÍDO]
            // novaGrade[chave] = estaNoIntervalo ? "Estudar" : "Descanso";
            // [CÓDIGO MODIFICADO]
            novaGrade[chave] = (estaNoIntervalo && !temRotina) ? "Estudar" : "Descanso";
        }
    });
    return novaGrade;
}

function tentarEncaixeLote(inventario, grade, nivel, restricoes) {
    const logDia = { "Segunda": [], "Terça": [], "Quarta": [], "Quinta": [], "Sexta": [], "Sábado": [], "Domingo": [] };
    const ultimaMateriaNoDia = { "Segunda": null, "Terça": null, "Quarta": null, "Quinta": null, "Sexta": null, "Sábado": null, "Domingo": null };

    for (let bloco of inventario) {
        let alocado = false;
        // Ordem de dias randômica para evitar saturar a Segunda-feira
        const dias = [...DIAS_SEMANA].sort(() => Math.random() - 0.5);

        for (let dia of dias) {
            const jaTeveNoDia = logDia[dia].includes(bloco.materia);
            const foiAAnterior = ultimaMateriaNoDia[dia] === bloco.materia;

            // Lógica de Relaxamento de Repetição
            if (jaTeveNoDia) {
                if (nivel === 0) continue; 
                if (nivel === 1) {
                    const maiorMateria = Object.values(restricoes).sort((a,b) => b.horasOriginais - a.horasOriginais)[0].materia;
                    if (bloco.materia !== maiorMateria || foiAAnterior) continue;
                }
                // [CÓDIGO MODIFICADO] - Nível 3 quebra a trava de sequência direta em último recurso
                if (nivel === 2 && foiAAnterior) continue;
            }

            const slotInicio = buscarEspaçoDisponivel(bloco.tamanho, dia, grade);
            if (slotInicio) {
                aplicarBlocoNaGrade(slotInicio, bloco, dia, grade);
                logDia[dia].push(bloco.materia);
                ultimaMateriaNoDia[dia] = bloco.materia;
                alocado = true;
                break;
            }
        }
        if (!alocado) return false; 
    }
    return true;
}

function aplicarBlocoNaGrade(idInicio, bloco, dia, grade) {
    const slots = Object.keys(grade).filter(k => k.startsWith(`cell-${dia}`)).sort();
    let idx = slots.indexOf(idInicio);
    for (let i = 0; i < bloco.tamanho; i++) {
        grade[slots[idx + i]] = bloco.materia;
    }
}

function buscarEspaçoDisponivel(tamanho, dia, grade) {
    const slots = Object.keys(grade).filter(k => k.startsWith(`cell-${dia}`)).sort();
    let contagem = 0;
    for (let s of slots) {
        if (grade[s] === "Estudar") {
            contagem++;
            if (contagem === tamanho) return slots[slots.indexOf(s) - (tamanho - 1)];
        } else { contagem = 0; }
    }
    return null;
}

// Função para clicar e editar matéria na grade
function definirMateriaCelular(dia, hora) {
    const atual = window.planoAtual.grade[`cell-${dia}-${hora}`] || "";
    const nova = prompt(`Definir matéria para ${dia} às ${hora}:`, atual);

    if (nova !== null) {
        window.planoAtual.grade[`cell-${dia}-${hora}`] = nova;
        renderizarGridPlano();
    }
}

// Gera a grade de horários (30 em 30 min, 04:00 às 23:30)
function renderizarGridPlano() {
    // [CÓDIGO INSERIDO] - Mostra ou oculta a barra de pincel conforme rotina_24h
    const opt = getOpcoesPlano();
    if (el("barra-pincel-rotina")) {
        el("barra-pincel-rotina").style.display = opt.rotina_24h ? "flex" : "none";
    }
    const { startMin, endMin } = getLimitesGradeMinutos();
    const corpo = el("corpo-grade-estudos");
    if (!corpo) return;

    // Verificação dinâmica do tema
    const isDarkNow = document.body.classList.contains('dark-mode');

    corpo.innerHTML = "";

    // [CÓDIGO INSERIDO] - Auxiliares para formatar hora e montar dados da célula para comparação de mesclagem
    const formatarHora = (mins) => {
        const h = Math.floor(mins / 60).toString().padStart(2, '0');
        const m = (mins % 60).toString().padStart(2, '0');
        return `${h}:${m}`;
    };

    const obterDadosCelula = (d, horaStr) => {
        const idCell = `cell-${d}-${horaStr}`;
        const materia = window.planoAtual.grade[idCell] || "";
        const rotinaCelula = (opt.rotina_24h && window.planoAtual.rotina && window.planoAtual.rotina[idCell]) || "";
        const det = (window.planoAtual.detalhes && window.planoAtual.detalhes[idCell]) || null;

        let bg = isDarkNow ? "var(--dark-bg)" : "transparent";
        let text = isDarkNow ? "var(--dark-text)" : "var(--text)";
        let htmlCelula = "";

        if (window.planConfig[materia]) {
            const idx = window.planConfig[materia].corIndex;
            bg = PALETA_CORES[idx];
            text = "var(--disc-text)";
            let sub = [];
            if (opt.incluir_assuntos && det?.assunto) sub.push(det.assunto);
            if (opt.separar_teoria_questoes && det?.atividade) sub.push(`[${det.atividade}]`);
            htmlCelula = `<div>${materia}</div>` + (sub.length ? `<small style="display:block; font-size:0.72em; opacity:0.9;">${sub.join(" • ")}</small>` : "");
        } else if (rotinaCelula) {
            bg = isDarkNow ? "#252a30" : "#eceff1";
            text = isDarkNow ? "#8b949e" : "#78909c";
            htmlCelula = `<span style="font-size:0.78em;">${rotinaCelula}</span>`;
        } else if (materia === "Estudar") {
            bg = isDarkNow ? "var(--dark-surface-lighter)" : "var(--light)";
            if (!isDarkNow) text = "var(--text)";
        }

        return { idCell, bg, text, htmlCelula };
    };

    for (let totalMin = startMin; totalMin < endMin; totalMin += 30) {
        // [CÓDIGO MODIFICADO] - Usa o helper formatarHora
        const horaStr = formatarHora(totalMin);
        let row = `<tr><td class="hora-col"><span>${horaStr}</span></td>`;

        DIAS_SEMANA.forEach(d => {
            // [CÓDIGO MODIFICADO] - Calcula mesclagem vertical (rowspan) para blocos de mesma escrita
            const atual = obterDadosCelula(d, horaStr);
            let rowspan = 1;

            if (atual.htmlCelula !== "") {
                // Se o bloco de cima tem o mesmo conteúdo, esta célula já foi mesclada
                if (totalMin > startMin) {
                    const anterior = obterDadosCelula(d, formatarHora(totalMin - 30));
                    if (anterior.htmlCelula === atual.htmlCelula) return;
                }

                // Conta quantos blocos consecutivos abaixo têm o mesmo conteúdo
                for (let proxMin = totalMin + 30; proxMin < endMin; proxMin += 30) {
                    const proximo = obterDadosCelula(d, formatarHora(proxMin));
                    if (proximo.htmlCelula === atual.htmlCelula) {
                        rowspan++;
                    } else {
                        break;
                    }
                }
            }

            // [CÓDIGO EXCLUÍDO]
            // row += `<td id="${idCell}" onclick="definirMateriaCelular('${d}','${horaStr}')"
            //             style="background-color: ${bg}; color: ${text};">
            //             ${htmlCelula}
            //         </td>`;

            // [CÓDIGO MODIFICADO] - Aplica rowspan e centraliza o texto verticalmente no bloco mesclado
            const attrRowspan = rowspan > 1 ? `rowspan="${rowspan}"` : "";
            row += `<td id="${atual.idCell}" ${attrRowspan} onclick="definirMateriaCelular('${d}','${horaStr}')"
                        style="background-color: ${atual.bg}; color: ${atual.text}; vertical-align: middle; border-bottom: 1px solid rgba(0,0,0,0.08);">
                        ${atual.htmlCelula}
                    </td>`;
        });
        corpo.innerHTML += row + `</tr>`;
    }

    // Linha final apenas para mostrar o horário de fechamento na divisória
    const fimStr = formatarHora(endMin);
    corpo.innerHTML += `<tr style="height:0;"><td class="hora-col"><span>${fimStr}</span></td><td colspan="7" style="border:none;"></td></tr>`;
}


// [CÓDIGO MODIFICADO] - Monitor em tempo real com detecção de sessões contínuas e contagem regressiva inteligente
setInterval(() => {
    const monitorMateria = el("monitor-materia");
    const monitorRelogio = el("monitor-tempo-restante");
    const barra = el("monitor-barra-progresso");

    const isDarkNow = document.body.classList.contains('dark-mode');
    
    if (!monitorMateria || !el("secao-plano") || el("secao-plano").style.display === "none") return;

    const agora = new Date();
    const diaNum = agora.getDay(); 
    const diaNome = DIAS_SEMANA[diaNum === 0 ? 6 : diaNum - 1];
    
    const h = agora.getHours().toString().padStart(2, '0');
    const m = agora.getMinutes() < 30 ? "00" : "30";
    const chaveAtual = `cell-${diaNome}-${h}:${m}`;
    
    const materiaAtual = window.planoAtual.grade[chaveAtual] || "Descanso";
    
    // Cálculo base: segundos restantes no bloco de 30min atual
    const segundosPassadosNoBloco = (agora.getMinutes() % 30) * 60 + agora.getSeconds();
    let segundosTotaisSessao = 1800 - segundosPassadosNoBloco;

    // [CÓDIGO INSERIDO] - Lógica de varredura para detectar blocos contínuos (Sessão Única)
    let offsetMinutos = 30;
    let proximaMateriaNome = "";
    const minutosRestantesNoBlocoAtual = 30 - (agora.getMinutes() % 30);

    while (true) {
        // Calcula o tempo exato do início do próximo bloco a ser verificado
        const dataCheck = new Date(agora.getTime() + (minutosRestantesNoBlocoAtual + (offsetMinutos - 30)) * 60000);
        const hC = dataCheck.getHours().toString().padStart(2, '0');
        const mC = dataCheck.getMinutes() < 30 ? "00" : "30";
        const diaC = DIAS_SEMANA[dataCheck.getDay() === 0 ? 6 : dataCheck.getDay() - 1];
        const chaveCheck = `cell-${diaC}-${hC}:${mC}`;
        const materiaCheck = window.planoAtual.grade[chaveCheck] || "Descanso";

        // Se estamos em uma matéria real, soma enquanto a matéria for a mesma
        if (materiaAtual !== "Descanso" && materiaAtual !== "Estudar") {
            if (materiaCheck === materiaAtual) {
                segundosTotaisSessao += 1800;
                offsetMinutos += 30;
            } else {
                break; // Fim da sessão da disciplina
            }
        } 
        // Se estamos em Descanso/Vazio, soma enquanto não houver matéria real
        else {
            if (materiaCheck === "Descanso" || materiaCheck === "Estudar") {
                segundosTotaisSessao += 1800;
                offsetMinutos += 30;
            } else {
                proximaMateriaNome = materiaCheck; // Identifica o que virá depois do descanso
                break;
            }
        }
        
        // Trava de segurança para não processar mais de 24h
        if (offsetMinutos > 10080) break;
    }

    if (materiaAtual !== "Descanso" && materiaAtual !== "Estudar") {
        monitorMateria.innerText = materiaAtual;
        if (window.planConfig[materiaAtual]) {
            const idx = window.planConfig[materiaAtual].corIndex;
            monitorMateria.style.color = PALETA_CORES[idx];
        }
    } else {
        monitorMateria.innerText = proximaMateriaNome ? `Próxima: ${proximaMateriaNome}` : "Descanso";
        monitorMateria.style.color = isDarkNow ? "var(--dark-text)" : "var(--text-muted)";
    }

    const optP = getOpcoesPlano();
    const estudandoAgora = (materiaAtual !== "Descanso" && materiaAtual !== "Estudar");
    const detAtual = (window.planoAtual.detalhes && window.planoAtual.detalhes[chaveAtual]) || null;
    const elDet = el("monitor-detalhe");
    if (elDet) {
        if (estudandoAgora && detAtual) {
            const partesDet = [detAtual.assunto, detAtual.atividade].filter(Boolean);
            elDet.innerText = partesDet.join(" • ");
        } else {
            elDet.innerText = "";
        }
    }
    if (!estudandoAgora && optP.rotina_24h && window.planoAtual.rotina && window.planoAtual.rotina[chaveAtual]) {
        const rot = window.planoAtual.rotina[chaveAtual];
        monitorMateria.innerText = proximaMateriaNome ? `${rot} • Próxima: ${proximaMateriaNome}` : rot;
    }

    const boxPomo = el("pomodoro-box");
    if (boxPomo) {
        boxPomo.style.display = (optP.pomodoro_ativo && estudandoAgora) ? "block" : "none";
        if (optP.pomodoro_ativo && estudandoAgora && pomoEstado.rodando) {
            pomoEstado.restanteSeg--;
            if (pomoEstado.restanteSeg <= 0) {
                _tocarBeepPomodoro();
                alternarFasePomodoro();
            } else {
                atualizarUIPomodoro();
            }
        }
    }
    

    if (monitorRelogio) {
        monitorRelogio.innerText = formatarTempoRestante(segundosTotaisSessao);
    }

    if (barra) {
        // [CÓDIGO MODIFICADO] - A barra agora reflete os 30 minutos do bloco técnico para manter fluidez visual
        const pct = ((1800 - (segundosTotaisSessao % 1800)) / 1800) * 100;
        barra.style.width = `${pct || 100}%`;
    }
}, 1000);

// [CÓDIGO INSERIDO] - Função para alternar o Modo Foco e centralizar o monitor
function alternarModoFoco() {
    const monitor = el("monitor-sessao-container"); // Certifique-se de que o container do monitor tem este ID
    const configuracoes = el("wrapper-config-inputs");
    const sugestoes = el("lista-sugestao-horas");
    
    const estaAtivo = document.body.classList.toggle("modo-foco-ativo");

    if (estaAtivo) {
        if (configuracoes) configuracoes.style.display = "none";
        if (sugestoes) sugestoes.style.display = "none";
        // [CÓDIGO MODIFICADO] - Ajusta o container para ocupar a tela de forma limpa
        if (monitor) monitor.style.padding = "100px 20px";
    } else {
        // [CÓDIGO MODIFICADO] - Restaura a visibilidade original
        if (configuracoes) configuracoes.style.display = "block";
        if (sugestoes) sugestoes.style.display = "block";
        if (monitor) monitor.style.padding = "20px";
    }
}

// Função para o botão Salvar
async function salvarPlanoEstudos() {
    // [CÓDIGO INSERIDO] - Captura os pesos globais da interface antes de salvar
    window.planoAtual.pesos_globais = [
        parseFloat(el("input-w-prova").value),
        parseFloat(el("input-w-desempenho").value),
        parseFloat(el("input-w-tipo").value)
    ];

    window.planoAtual.config = {
        inicio: el("plan-config-inicio").value,
        fim: el("plan-config-fim").value
    };

    // [CÓDIGO INSERIDO] - Salva as configurações individuais da tabela (Pesos, Min, Max, Tipo)
    window.planoAtual.config_inputs = {};
    document.querySelectorAll(".peso-mcda").forEach(input => {
        const disc = input.getAttribute("data-disc");
        window.planoAtual.config_inputs[disc] = {
            peso: parseFloat(input.value),
            tipo: document.querySelector(`.tipo-mcda[data-disc="${disc}"]`).value,
            min: parseInt(document.querySelector(`.sessao-min[data-disc="${disc}"]`).value),
            max: parseInt(document.querySelector(`.sessao-max[data-disc="${disc}"]`).value)
        };
    });

    localStorage.setItem("plano_estudos_user", JSON.stringify(window.planoAtual));
    
    try {
        // [CÓDIGO INSERIDO] - Chamada para a rota /plan do Python para persistência no arquivo
        const resp = await fetch(`${API}/plan`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(window.planoAtual)
        });

        if (resp.ok) {
            // [CÓDIGO MODIFICADO] - Feedback visual indispensável para o usuário
            alert("✅ Plano de estudos salvo com sucesso!");
        } else {
            const erro = await resp.json();
            alert("❌ Erro ao salvar no servidor: " + (erro.status || "Falha desconhecida"));
        }
    } catch (e) {
        console.error("Erro ao salvar:", e);
        alert("❌ Falha na conexão ao tentar salvar o plano.");
    }
}

// Listener de carga unificado e assíncrono para priorizar o servidor Python
window.addEventListener('load', async () => {
    // Tenta carregar o plano_estudos.json diretamente do servidor
    try {
        const response = await fetch(`${API}/plan`);
        if (response.ok) {
            const planoSalvo = await response.json();
            
            // Verifica se o objeto retornado possui dados válidos
            if (planoSalvo.grade && Object.keys(planoSalvo.grade).length > 0) {
                window.planoAtual = planoSalvo;
                console.log("✅ Plano carregado do servidor físico.");

                // [CÓDIGO INSERIDO] - Restaura opções de disciplinas globalmente pelo servidor
                window.opcoes = window.opcoes || {};
                if ((!window.opcoes.disciplinas || window.opcoes.disciplinas.length === 0) && window.planoAtual.config_inputs) {
                    window.opcoes.disciplinas = Object.keys(window.planoAtual.config_inputs);
                }

                // [CÓDIGO INSERIDO] - Restaura os pesos globais nos inputs da UI
                if (planoSalvo.pesos_globais) {
                    el("input-w-prova").value = planoSalvo.pesos_globais[0];
                    el("input-w-desempenho").value = planoSalvo.pesos_globais[1];
                    el("input-w-tipo").value = planoSalvo.pesos_globais[2];
                }

                // [CÓDIGO MODIFICADO] - Garante que a renderização da tabela aconteça APÓS carregar os dados
                renderizarTabelaPesos();

                // Restaura os inputs da interface com o que foi salvo
                if (planoSalvo.config) {
                    el("plan-config-inicio").value = planoSalvo.config.inicio;
                    el("plan-config-fim").value = planoSalvo.config.fim;
                }
                
                // Força a atualização da grade e dos inputs com os dados do arquivo
                if (typeof renderizarGridPlano === 'function') renderizarGridPlano();
                if (typeof renderizarTabelaPesos === 'function') renderizarTabelaPesos();
                if (typeof renderizarConfigIntervalos === 'function') renderizarConfigIntervalos();
                if (window.planoAtual.horas) renderizarListaSugestao(window.planoAtual.horas);

                alternarVisibilidadePlano(true);
                
                return; // Carregamento do servidor concluído com sucesso
            }
        }
    } catch (error) {
        console.warn("⚠️ Servidor inacessível. Tentando LocalStorage...", error);
    }

    const salvoLocal = localStorage.getItem("plano_estudos_user");
    if (salvoLocal) {
        window.planoAtual = JSON.parse(salvoLocal);

        // [CÓDIGO INSERIDO] - Restaura opções de disciplinas globalmente pelo disco local
        window.opcoes = window.opcoes || {};
        if ((!window.opcoes.disciplinas || window.opcoes.disciplinas.length === 0) && window.planoAtual.config_inputs) {
            window.opcoes.disciplinas = Object.keys(window.planoAtual.config_inputs);
        }
        
        renderizarGridPlano();
        renderizarTabelaPesos();
    }
});

// Função completa para cálculo de alocação de tempo via TOPSIS
async function calcularPlanoTopsis(silencioso = false) {
    // Agora utiliza o valor calculado dos intervalos
    const horasSemanais = parseFloat(calcularHorasTotaisDisponiveis());

    if (!horasSemanais || horasSemanais <= 0) {
        return alert("Defina os intervalos de disponibilidade para calcular a carga horária.");
    }

    if (!window.opcoes.disciplinas) {
        return alert("Erro: Disciplinas não carregadas.");
    }


    // Captura os pesos e tipos da nova tabela UI
    const criterios = Array.from(document.querySelectorAll(".peso-mcda")).map(input => {
        const disc = input.getAttribute("data-disc");
        const select = document.querySelector(`.tipo-mcda[data-disc="${disc}"]`);
        return {
            disciplina: disc,
            peso_prova: parseFloat(input.value) || 0.14,
            tipo: select ? select.value : 'classificatorio'
        };
    });

    if (typeof showLoader === 'function') showLoader("Calculando otimização MCDA...");

    try {
        const response = await fetch(`${API}/plan/calculate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                horas_semanais: horasSemanais,
                criterios: criterios
            })
        });

        if (!response.ok) throw new Error("Erro no cálculo");
        const distribuicaoHoras = await response.json();

        window.planoAtual.horas = distribuicaoHoras;
        renderizarListaSugestao(distribuicaoHoras);

    } catch (error) {
        console.error(error);
        alert("Erro ao processar plano.");
    } finally {
        if (typeof hideLoader === 'function') hideLoader();
    }
}

// [CÓDIGO MODIFICADO] - Captura dinâmica de pesos e desempenho individual para o motor SAW
async function calcularPlanoSAW(silencioso = false) {
    const horasSemanais = parseFloat(calcularHorasTotaisDisponiveis());

    // [CÓDIGO INSERIDO] - Captura dos pesos dos inputs (W1, W2, W3)
    const w1 = parseFloat(el("input-w-prova").value) || 1;
    const w2 = parseFloat(el("input-w-desempenho").value) || 1;
    const w3 = parseFloat(el("input-w-tipo").value) || 1;

    const criterios = Array.from(document.querySelectorAll(".peso-mcda")).map(input => {
        const disc = input.getAttribute("data-disc");
        const select = document.querySelector(`.tipo-mcda[data-disc="${disc}"]`);
        
        // [CÓDIGO INSERIDO] - Captura o valor de desempenho individual da disciplina
        const inputDesempenho = document.querySelector(`.sessao-desempenho[data-disc="${disc}"]`);
        const desempenho = inputDesempenho ? parseFloat(inputDesempenho.value) : 50;
        
        return {
            disciplina: disc,
            valor_prova: parseFloat(input.value) || 0.14,
            valor_desempenho: desempenho,
            valor_tipo: (select && select.value === 'classificatorio') ? 1.0 : 0.0,
            objetivos: ["maximizacao", "minimizacao", "maximizacao"]
        };
    });

    try {
        const response = await fetch(`${API}/plan/calculate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                horas_semanais: horasSemanais,
                criterios: criterios,
                // Envia os pesos brutos; o Python se vira para normalizar
                pesos_globais: [w1, w2, w3]
            })
        });

        /* [CÓDIGO EXCLUÍDO (Antiga chamada TOPSIS)]:
        const response = await fetch(`${API}/plan/calculate`, { ... body: JSON.stringify({ criterios: criterios }) });
        */

        const distribuicaoHoras = await response.json();
        window.planoAtual.horas = distribuicaoHoras;
        renderizarListaSugestao(distribuicaoHoras);

    } catch (error) {
        console.error("Erro no cálculo SAW:", error);
    }
}

// Função auxiliar para exibir as horas calculadas na lateral
function renderizarListaSugestao(dados) {
    const container = el("lista-sugestao-horas");
    if (!container) return;

    let html = `<h4>Sugestão de Carga Horária</h4><hr>`;
    
    // Ordena as disciplinas por carga horária decrescente
    const ordenadas = Object.entries(dados).sort((a, b) => b[1] - a[1]);

    ordenadas.forEach(([disc, horas]) => {
        // Cor dinâmica baseada no peso (Específicas costumam ser roxas)
        const cor = disc === "Conhecimentos Específicos" ? "var(--purple)" : "var(--acc)";
        
        html += `
            <div class="sugestao-item" style="margin-bottom:10px; padding:8px; border-left:4px solid ${cor}; background:#f9f9f9;">
                <div style="font-weight:bold; font-size:0.9em;">${disc}</div>
                <div style="color:#666; font-size:0.85em;">
                    <strong>${horas}h</strong> por semana 
                    <small>(${Math.round(horas*2)} blocos de 30min)</small>
                </div>
            </div>
        `;
    });

    container.innerHTML = html;
};

// Função de retorno ao modo de configuração
function voltarParaConfiguracao() {
    alternarVisibilidadePlano(false);
}

// [CÓDIGO INSERIDO] - Função para formatar segundos em D, H, M, S
function formatarTempoRestante(segundos) {
    const d = Math.floor(segundos / 86400);
    const h = Math.floor((segundos % 86400) / 3600);
    const m = Math.floor((segundos % 3600) / 60);
    const s = segundos % 60;

    let partes = [];
    if (d > 0) partes.push(`${d}d`);
    
    // Formata HH:MM:SS com padStart para manter o padrão visual
    const hh = h.toString().padStart(2, '0');
    const mm = m.toString().padStart(2, '0');
    const ss = s.toString().padStart(2, '0');
    
    partes.push(`${hh}:${mm}:${ss}`);
    return partes.join(' ') + " restante";
}
