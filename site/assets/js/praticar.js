// VARIÁVEIS DE ESTADO
let sessaoAtiva = { pool: [], idx: 0, acertos: 0, modo: '', timer: null, tempo: 0 };

// Alterna entre Lista e Simulado na tela de configuração
function alternarInterfacePratica(modo) {
    el('prat-config-lista').style.display = modo === 'lista' ? 'block' : 'none';
    el('prat-config-simulado').style.display = modo === 'simulado' ? 'block' : 'none';
    
    if (modo === 'simulado') {
        renderizarGradeProporcao();
    }
}

// Crie esta função para ser chamada quando os dados estiverem prontos
function initPraticarFiltros() {
    if (opcoes.bancas) {
        renderSeletorMultiplo("prat-banca-filtros", opcoes.bancas, "chk-banca-filtro", "Filtrar Bancas");
    };
    // [CÓDIGO INSERIDO] - Inicializa a árvore de assuntos imediatamente
    carregarAssuntos('prat');
}

// CORREÇÃO: Carrega as disciplinas para escolha de %
function renderizarGradeProporcao() {
    const div = el("lista-distribuicao-pratica");
    if (!div) return;
    div.innerHTML = "";
    opcoes.disciplinas.forEach(d => {
        div.innerHTML += `
            <div style="display:flex; gap:10px; align-items:center; margin-bottom:8px;">
                <label style="flex-grow:1">${d}:</label>
                <input type="number" class="inp-dist-prat" data-disc="${d}" value="0" min="0" max="100" 
                       onchange="calcTotalPorcentagemPratica()" style="width:60px"> %
            </div>`;
    });
}

function atualizarCheckboxesAssuntos(disciplina) {
    const container = el("prat-assuntos-filtros");
    if (!container) return;

    if (!disciplina) {
        // Se não tiver disciplina, mostra um botão desativado ou aviso
        container.innerHTML = `<button class="btn-dropdown-multi" disabled>Selecione uma Disciplina</button>`;
        return;
    }

    const assuntos = [...new Set(db
        .filter(q => normStr(q.disciplina) === normStr(disciplina))
        .map(q => q.assunto))]
        .sort();

    // Chamada da função generalista
    renderSeletorMultiplo("prat-assuntos-filtros", assuntos, "chk-assunto-filtro", "Filtrar Assuntos");
}

function calcTotalPorcentagemPratica() {
    let t = 0;
    document.querySelectorAll(".inp-dist-prat").forEach(i => t += parseInt(i.value || 0));
    el("total-porc-pratica").innerText = `Total: ${t}%`;
    el("total-porc-pratica").style.color = t === 100 ? "var(--green)" : "var(--red)";
}


async function lancarPraticaUnificada() {
    console.log("🚀 Iniciando lançamento de estudo unificado...");
    const modoRadio = document.querySelector('input[name="modo-estudo"]:checked').value;
    let poolFinal = [];
    let tipoSessao = 'praticar';
    let tempoSegundos = 0;

    // [MODIFICADO] Captura bancas marcadas em vez de um único valor de select
    const bancasMarcadas = Array.from(document.querySelectorAll(".chk-banca-filtro:checked"))
                            .map(chk => normStr(chk.value));

    showLoader("Processando banco de dados...");

    try {
        // [CÓDIGO INSERIDO] - Captura os assuntos selecionados nos checkboxes
        const assuntosMarcados = Array.from(document.querySelectorAll(".chk-assunto-filtro:checked"))
                                      .map(chk => normStr(chk.value));
        if (modoRadio === 'lista') {
            console.log("📝 Modo: Lista de Questões");


            const filtros = {
                disciplina: el("prat-disciplina").value,
                banca: bancasMarcadas,
                assuntos: assuntosMarcados
            };
            const qtdTotal = parseInt(el("prat-qtd").value);

            let grade = {};
            if (filtros.disciplina) {
                grade[filtros.disciplina] = 100;
            } else {
                opcoes.disciplinas.forEach(d => grade[d] = (100 / opcoes.disciplinas.length));
            }

            console.log("📊 Grade inicial calculada. Chamando prepararPoolInteligente...");
            poolFinal = await prepararPoolInteligente(grade, qtdTotal, filtros);
            if (el("prat-modo-cego").checked) tipoSessao = 'cego';

        } else { 
            console.log("🏆 Modo: Simulado Real");
            const grade = {};
            document.querySelectorAll(".inp-dist-prat").forEach(i => {
                const p = parseInt(i.value || 0);
                if (p > 0) grade[i.dataset.disc] = p;
            });

            console.log("📊 Grade do Simulado:", grade);

            // [CÓDIGO INSERIDO] - Captura a banca selecionada no simulado
            const bancaSimulado = el("prova-banca").value;

            // Converte para array se houver valor, ou array vazio se for "Todas"
            const filtroBancaSimulado = bancaSimulado ? [normStr(bancaSimulado)] : [];

            const totalPerc = Object.values(grade).reduce((a, b) => a + b, 0);
            if (totalPerc !== 100) {
                hideLoader();
                return alert("A soma das porcentagens deve ser 100%");
            }

            const qtdTotal = parseInt(el("prova-total").value);
            tempoSegundos = parseInt(el("prova-tempo").value) * 60;
            tipoSessao = 'simulado';

            poolFinal = await prepararPoolInteligente(grade, qtdTotal, { banca: filtroBancaSimulado, assuntos: [] });
        }

        console.log(`✅ Pool final gerado com ${poolFinal.length} questões.`);
        hideLoader();
        if (poolFinal.length === 0) return alert("Nenhuma questão encontrada.");
        iniciarSessaoExecucao(poolFinal, tipoSessao, tempoSegundos);

    } catch (err) {
        console.error("❌ Erro crítico no lançamento:", err);
        hideLoader();
        alert("Erro ao processar o banco de dados. Veja o console (F12).");
    }
}

async function prepararPoolInteligente(gradeDesejada, qtdTotal, filtrosGlobais) {
    const respHist = await fetch(`${API}/historico`);
    const logs = await respHist.json();

    const mapaHist = {};
    // Padronização do ID convertendo obrigatoriamente para Número Inteiro
    logs.forEach(log => {
        const partes = log.data.split(/[\/\s:]/);
        const dia = partes[0], mes = partes[1], ano = partes[2];
        const hora = partes[3] || 0, minuto = partes[4] || 0;
        
        const ts = new Date(ano, mes - 1, dia, hora, minuto).getTime();
        
        // Converte qualquer formato (string, float ou int) para um número inteiro puro
        const qId = parseInt(log.q_id, 10);

        if (!mapaHist[qId]) mapaHist[qId] = { ts: 0, count: 0 };
        mapaHist[qId].count++;
        if (ts > mapaHist[qId].ts) mapaHist[qId].ts = ts;
    });

    let distribuicao = redistribuirCotas(gradeDesejada, qtdTotal, filtrosGlobais);
    let resultadoFinal = [];

    for (const [disc, alvo] of Object.entries(distribuicao)) {
        if (alvo <= 0) continue;
        console.log(`📦 Processando ${disc} (Alvo: ${alvo})`);

        let todasDaDisc = db.filter(q => 
            normStr(q.disciplina) === normStr(disc) &&
            (filtrosGlobais.banca.length === 0 || filtrosGlobais.banca.includes(normStr(q.banca))) &&
            // [CÓDIGO EXCLUÍDO]
            // (filtrosGlobais.assuntos.length === 0 || filtrosGlobais.assuntos.includes(normStr(q.assunto)))

            // [CÓDIGO MODIFICADO] - Verifica se alguma das tags da questão está marcada na árvore
            (filtrosGlobais.assuntos.length === 0 || String(q.assunto || "").split(",").some(a => filtrosGlobais.assuntos.includes(normStr(a))))
        );

        // [CÓDIGO EXCLUÍDO]
        // const textosPresentes = new Set(todasDaDisc.filter(q => q.texto_apoio && q.texto_apoio !== "0").map(q => q.texto_apoio));
        // if (textosPresentes.size > 0) {
        //     const irmasPerdidas = db.filter(q => textosPresentes.has(q.texto_apoio) && !todasDaDisc.some(t => t.id === q.id));
        //     todasDaDisc = todasDaDisc.concat(irmasPerdidas);
        // }

        // Agrupamento em Unidades Atômicas
        let unidades = [];
        let gruposPorTexto = new Map();
        let isoladas = [];

        todasDaDisc.forEach(q => {
            if (q.texto_apoio && q.texto_apoio !== "0") {
                if (!gruposPorTexto.has(q.texto_apoio)) gruposPorTexto.set(q.texto_apoio, []);
                gruposPorTexto.get(q.texto_apoio).push(q);
            } else isoladas.push(q);
        });

        gruposPorTexto.forEach((grupo) => {
            const stats = grupo.map(x => mapaHist[parseInt(x.id, 10)] || { ts: 0, count: 0 });
            unidades.push({ 
                tipo: 'bloco', 
                questoes: grupo, 
                ts: Math.min(...stats.map(s => s.ts)), 
                count: Math.min(...stats.map(s => s.count)),
                // CÓDIGO MODIFICADO: O bloco agora mapeia TODOS os assuntos que possui
                assuntosContidos: [...new Set(grupo.map(q => normStr(q.assunto)))] 
            });
        });

        isoladas.forEach(q => {
            const s = mapaHist[parseInt(q.id, 10)] || { ts: 0, count: 0 };
            unidades.push({ 
                tipo: 'isolada', 
                questoes: [q], 
                ts: s.ts, 
                count: s.count,
                assuntosContidos: [normStr(q.assunto)]
            });
        });

        let poolDisc = [];
        const inéditas = unidades.filter(u => u.count === 0).sort(() => 0.5 - Math.random());
        const respondidas = unidades.filter(u => u.count > 0);

        // CÓDIGO MODIFICADO: preencherPool agora aceita um assuntoFoco para contar só o que interessa
        // [CÓDIGO MODIFICADO] - Respeita o teto máximo de vagas (maxTotalPool) e corta o excedente de blocos grandes
        const preencherPool = (poolAlvo, unidadesCandidatas, limiteVagas, assuntoFoco = null, maxTotalPool = Infinity) => {
            for (let u of unidadesCandidatas) {
                let totalNoPool = poolAlvo.reduce((acc, item) => acc + item.questoes.length, 0);
                let vagasGlobais = maxTotalPool - totalNoPool;
                if (vagasGlobais <= 0) break;

                let contagemAtual = assuntoFoco
                    ? poolAlvo.flatMap(item => item.questoes).filter(q => normStr(q.assunto) === normStr(assuntoFoco)).length
                    : totalNoPool;

                if (contagemAtual >= limiteVagas) break;

                if (u.questoes.length <= vagasGlobais) {
                    poolAlvo.push(u);
                } else {
                    // Prioriza as questões do assunto foco antes de dispensar o excedente do bloco
                    let ordenadas = assuntoFoco
                        ? [
                            ...u.questoes.filter(q => normStr(q.assunto) === normStr(assuntoFoco)),
                            ...u.questoes.filter(q => normStr(q.assunto) !== normStr(assuntoFoco))
                          ]
                        : u.questoes;

                    poolAlvo.push({ ...u, questoes: ordenadas.slice(0, vagasGlobais) });
                    break;
                }
            }
        };

        const calcularCotasAssuntos = (vagasDisponiveis, arrUnidades) => {
            // CÓDIGO MODIFICADO: Extrai os assuntos varrendo o array de assuntosContidos
            let assuntos = [...new Set(arrUnidades.flatMap(u => u.assuntosContidos))];
            let dist = {};
            if (assuntos.length === 0) return dist;

            let cotaIni = Math.floor(vagasDisponiveis / assuntos.length);
            let resto = vagasDisponiveis % assuntos.length;
            assuntos.forEach((a, i) => dist[a] = cotaIni + (i < resto ? 1 : 0));

            let mudou = true, limitador = 0;
            while(mudou && limitador < 50) {
                limitador++; mudou = false; let deficit = 0, comVagas = [];
                assuntos.forEach(a => {
                    // Contagem precisa de questões daquele assunto específico, mesmo dentro de blocos mistos
                    let maxQuestoes = arrUnidades
                        .filter(u => u.assuntosContidos.includes(a))
                        .reduce((acc, u) => acc + u.questoes.filter(q => normStr(q.assunto) === a).length, 0);
                        
                    if (dist[a] > maxQuestoes) {
                        deficit += (dist[a] - maxQuestoes);
                        dist[a] = maxQuestoes;
                        mudou = true;
                    } else if (dist[a] < maxQuestoes) {
                        comVagas.push(a);
                    }
                });
                if (deficit > 0 && comVagas.length > 0) {
                    let extra = Math.floor(deficit / comVagas.length), rDiv = deficit % comVagas.length;
                    comVagas.forEach((a, i) => dist[a] += extra + (i < rDiv ? 1 : 0));
                    mudou = extra > 0 || rDiv > 0;
                }
            }
            return dist;
        };

        let cotasGlobais = calcularCotasAssuntos(alvo, unidades);

        // [CÓDIGO INSERIDO] - Sorteia a ordem dos assuntos para evitar prioridade aos primeiros
        const assuntosSorteados = Object.keys(cotasGlobais).sort(() => 0.5 - Math.random());

        // [CÓDIGO MODIFICADO] - Percorre os assuntos na ordem sorteada e controla o teto da disciplina
        for (const assunto of assuntosSorteados) {
            let totalAtualDisc = poolDisc.reduce((acc, item) => acc + item.questoes.length, 0);
            if (totalAtualDisc >= alvo) break;

            let vagasRestantesDisc = alvo - totalAtualDisc;
            let cotaAssunto = cotasGlobais[assunto];
            let jaTem = poolDisc.flatMap(u => u.questoes).filter(q => normStr(q.assunto) === normStr(assunto)).length;
            let limiteReal = cotaAssunto - jaTem;

            if (limiteReal > 0) {
                let uAssuntoIneditas = inéditas.filter(u => u.assuntosContidos.includes(assunto) && !poolDisc.includes(u));
                let poolAssunto = [];

                // [CÓDIGO MODIFICADO] - Passa vagasRestantesDisc como teto máximo
                preencherPool(poolAssunto, uAssuntoIneditas, limiteReal, assunto, vagasRestantesDisc);

                let faltaNesteAssunto = limiteReal - poolAssunto.flatMap(item => item.questoes).filter(q => normStr(q.assunto) === normStr(assunto)).length;

                if (faltaNesteAssunto > 0) {
                    let uAssuntoResp = respondidas.filter(u => u.assuntosContidos.includes(assunto) && !poolDisc.includes(u));
                    let candidatos = [];

                    const tsValues = uAssuntoResp.map(u => u.ts);
                    const tMin = Math.min(...tsValues), tMax = Math.max(...tsValues);
                    const diff = tMax - tMin || 1;

                    uAssuntoResp.forEach(u => candidatos.push({ u, peso: 0.01 + (0.99 * (tMax - u.ts) / diff) }));

                    let sorteados = [];
                    let totalSorteado = 0;

                    while (totalSorteado < faltaNesteAssunto && candidatos.length > 0) {
                        const somaPesos = candidatos.reduce((a, b) => a + b.peso, 0);
                        let r = Math.random() * somaPesos, acumulado = 0, selIdx = -1;

                        for (let i = 0; i < candidatos.length; i++) {
                            acumulado += candidatos[i].peso;
                            if (r <= acumulado) { selIdx = i; break; }
                        }
                        if (selIdx === -1) selIdx = candidatos.length - 1;

                        const selecionado = candidatos.splice(selIdx, 1)[0].u;
                        sorteados.push(selecionado);
                        totalSorteado += selecionado.questoes.filter(q => normStr(q.assunto) === normStr(assunto)).length;
                    }

                    // [CÓDIGO MODIFICADO] - Passa vagasRestantesDisc como teto máximo
                    preencherPool(poolAssunto, sorteados, faltaNesteAssunto, assunto, vagasRestantesDisc);
                }

                poolDisc.push(...poolAssunto);
            }
        }

        // Repescagem Final
        let faltaFinal = alvo - poolDisc.reduce((acc, item) => acc + item.questoes.length, 0);
        if (faltaFinal > 0) {
            let ineditasSobrando = inéditas.filter(u => !poolDisc.includes(u));
            // [CÓDIGO MODIFICADO] - Passa alvo como teto máximo do poolDisc
            preencherPool(poolDisc, ineditasSobrando, faltaFinal, null, alvo);

            faltaFinal = alvo - poolDisc.reduce((acc, item) => acc + item.questoes.length, 0);
            if (faltaFinal > 0) {
                let respSobrando = respondidas.filter(u => !poolDisc.includes(u));
                // [CÓDIGO MODIFICADO] - Passa alvo como teto máximo do poolDisc
                preencherPool(poolDisc, respSobrando, faltaFinal, null, alvo);
            }
        }

        // Concatena as questões extraídas de todas as unidades da disciplina
        const questoesFinaisDisc = poolDisc.flatMap(u => u.questoes);
        resultadoFinal = resultadoFinal.concat(questoesFinaisDisc);
    }

    // [CÓDIGO INSERIDO] - Diagnóstico de duplicidade no pool final
    const idsFinais = resultadoFinal.map(q => q.id);
    const idsUnicos = new Set(idsFinais);
    console.log(`[DEBUG FINAL] Total gerado: ${idsFinais.length} | IDs únicos: ${idsUnicos.size}`);
    console.log("[DEBUG FINAL] Lista de IDs na ordem:", idsFinais);

    return resultadoFinal;
}

// CORREÇÃO: Função de redistribuição sem loop infinito
function redistribuirCotas(grade, total, filtros) {
    let dist = {};
    let ativos = Object.keys(grade);
    ativos.forEach(d => dist[d] = Math.round((grade[d] / 100) * total));

    let mudou = true;
    let limitador = 0; // Prevenção contra loops infinitos
    while (mudou && limitador < 50) {
        limitador++;
        mudou = false;
        let deficit = 0, comVagas = [];
        
        ativos.forEach(d => {
            const disponiveis = db.filter(q => 
                normStr(q.disciplina) === normStr(d) &&
                (filtros.banca.length === 0 || filtros.banca.includes(normStr(q.banca))) &&
                // [CÓDIGO MODIFICADO] - Suporta múltiplas tags separadas por vírgula
                (filtros.assuntos.length === 0 || String(q.assunto || "").split(",").some(a => filtros.assuntos.includes(normStr(a))))
            ).length;

            if (dist[d] > disponiveis) {
                deficit += (dist[d] - disponiveis);
                dist[d] = disponiveis;
                mudou = true;
            } else if (dist[d] < disponiveis) {
                comVagas.push(d);
            }
        });

        if (deficit > 0 && comVagas.length > 0) {
            // CORREÇÃO: Usa o resto (%) para garantir que todo o déficit seja distribuído
            const extra = Math.floor(deficit / comVagas.length);
            const resto = deficit % comVagas.length;
            
            comVagas.forEach((d, index) => {
                dist[d] += extra + (index < resto ? 1 : 0);
            });
            mudou = extra > 0 || resto > 0;
        }
    }
    return dist;
}



async function iniciarSessaoExecucao(lista, modo, segundos) {
    if (!lista.length) return alert("Nenhuma questão encontrada.");
    
    // [CÓDIGO MODIFICADO] - Guarda tempoTotal, início e array de respostas para a tela de resultados
    // [CÓDIGO EXCLUÍDO]
    // sessaoAtiva = { pool: lista, idx: 0, acertos: 0, modo: modo, tempo: segundos };
    sessaoAtiva = {
        pool: lista,
        idx: 0,
        acertos: 0,
        modo: modo,
        tempo: segundos,
        tempoTotal: segundos,
        inicioTs: Date.now(),
        respostas: []
    };

    // Troca de Container
    el('prat-config-container').style.display = 'none';
    el('prat-resolucao-container').style.display = 'block';

    // [CÓDIGO INSERIDO] - Esconde tela de resultado anterior, se existir
    if (el('prat-resultado-container')) el('prat-resultado-container').style.display = 'none';

    // Configura Cronômetro
    if (modo === 'simulado') {
        el("sessao-timer").style.display = 'block';
        el("sessao-barra-tempo").style.display = 'block';
        iniciarTimerPratica();
    } else {
        el("sessao-timer").style.display = 'none';
        el("sessao-barra-tempo").style.display = 'none';
    }

    renderizarQuestaoPratica();
}

function renderizarQuestaoPratica() {
    // [CÓDIGO INSERIDO] - Marca o instante em que a questão aparece na tela
    sessaoAtiva.inicioQuestaoTs = Date.now();

    let q = sessaoAtiva.pool[sessaoAtiva.idx];
    el("sessao-progresso").innerText = `Questão ${sessaoAtiva.idx + 1} de ${sessaoAtiva.pool.length}`;

    // [CÓDIGO INSERIDO] - Diagnóstico do vínculo e do cache de textos
    console.log("=== DIAGNÓSTICO TEXTO DE APOIO ===");
    console.log("1. Questão ID:", q.id, "| texto_apoio:", JSON.stringify(q.texto_apoio));
    console.log("2. Dados hidratados pelo backend (q.texto_titulo / q.texto_conteudo):", q.texto_titulo, Boolean(q.texto_conteudo));
    console.log("3. Estado de cacheTextos:", typeof cacheTextos, Array.isArray(cacheTextos) ? cacheTextos.length : cacheTextos);
    if (Array.isArray(cacheTextos) && cacheTextos.length > 0) {
        console.log("4. Match encontrado no cache:", cacheTextos.find(t => String(t.id).trim() === String(q.texto_apoio).trim()));
    }
    
    // Busca texto de apoio no cache global
    const txt = cacheTextos.find(t => String(t.id) === String(q.texto_apoio));
    
    // Monta o cabeçalho e corpo da questão
    let htmlCorpo = `
        <div class="info-questao" style="margin-bottom:15px; font-size:0.9rem; color:var(--sec)">
            <b>${q.banca} (${q.ano || "-"})</b> | ${q.disciplina} > ${q.assunto}
        </div>
        ${txt ? `
            <div class="texto-apoio-box" style="margin-bottom:20px; border-left: 4px solid var(--purple); padding-left:15px;">
                <h4 style="margin-top:0">${txt.titulo}</h4>
                <div class="texto-conteudo">${renderMarkup(txt.conteudo)}</div>
            </div>
        ` : ''}
        <div class="enunciado render-html" style="font-size:1.1rem; line-height:1.5; margin-bottom:20px;">
            ${q.imagem ? `<img src="${API}/img/q_img/${q.imagem}" class="questao-img" style="max-width:100%; display:block; margin:10px 0;">` : ''}
            ${renderMarkup(q.enunciado)}
        </div>
        <div class="alternativas" id="sessao-alternativas-container">
            ${(q.tipo === "CE" ? ["C", "E"] : ["A", "B", "C", "D", "E"]).map(l => {
                let val = q.tipo === "CE" ? (l === "C" ? "Certo" : "Errado") : q[`alt_${l.toLowerCase()}`];
                if (!val) return '';

                console.log(`--- DIAGNÓSTICO ALTERNATIVA ${l} ---`);
                console.log(`Original: ${val}`);

                /* CÓDIGO EXCLUÍDO
                let valSeguro = String(val)
                    .replace(/R\$/gi, '<span class="mathjax-ignore">R$</span>')
                    .replace(/US\$/gi, '<span class="mathjax-ignore">US$</span>')
                    .replace(/(^|\s)\$(\s?\d)/g, '$1<span class="mathjax-ignore">$</span>$2');
                */

                /* CÓDIGO INSERIDO */
                let valSeguro = String(val)
                    .replace(/(R|r|𝑹|𝒓)\$/g, '<span class="mathjax-ignore">$1$</span>')
                    .replace(/US\$/gi, '<span class="mathjax-ignore">US$</span>')
                    .replace(/(^|\s)\$(\s?\d)/g, '$1<span class="mathjax-ignore">$</span>$2');
                /* FIM DO CÓDIGO INSERIDO */

                console.log(`Seguro: ${valSeguro}`);
                
                // Restaura a estrutura com Radio Button e Botão de Riscar
                return `
                    <div class="alternativa-wrapper" onclick="selecionarOpcaoPratica(this, '${l}')">
                        <span class="btn-riscar" onclick="event.stopPropagation(); this.parentElement.classList.toggle('riscado-ativo')" title="Riscar alternativa">✖</span>
                        <input type="radio" name="opt-prat" value="${l}" style="margin:0 10px; pointer-events:none">
                        <span class="render-html"><b>${l})</b> ${valSeguro}</span>
                    </div>`;
            }).join('')}
        </div>
    `;
    
    el("container-questao-pratica").innerHTML = htmlCorpo;
    
    // Reset de feedback e botões
    el("sessao-feedback").style.display = "none";
    el("sessao-btn-confirma").style.display = "block";
    el("sessao-btn-prox").style.display = "none";
    
    window.scrollTo(0, 0);
    renderizarMath();
}

async function confirmarRespostaPratica() {
    const opt = document.querySelector('input[name="opt-prat"]:checked');
    if (!opt) return alert("Selecione uma alternativa.");

    const q = sessaoAtiva.pool[sessaoAtiva.idx];
    const acertou = opt.value === q.gabarito;
    const tempoQuestaoSeg = Math.max(1, Math.round((Date.now() - (sessaoAtiva.inicioQuestaoTs || Date.now())) / 1000));
    if (acertou) sessaoAtiva.acertos++;

    // [CÓDIGO INSERIDO] - Armazena a resposta para o relatório final
    sessaoAtiva.respostas.push({
        q: q,
        marcada: opt.value,
        acertou: acertou,
        tempoSeg: tempoQuestaoSeg
    });

    // CÓDIGO EXCLUÍDO
    // await salvarProgressoQuestao(q, acertou);
    
    // CÓDIGO INSERIDO
    // Passa a alternativa marcada para ser salva
    await salvarProgressoQuestao(q, acertou, opt.value);

    if (sessaoAtiva.modo === 'praticar') {
        const f = el("sessao-feedback");
        f.style.display = "block";
        f.className = acertou ? "feedback-correto" : "feedback-errado";

        let htmlFeedback = `<div>${acertou ? 'Correto! ✅' : 'Errado! ❌ Gabarito: ' + q.gabarito}</div>`;
        htmlFeedback += `
            <div style="margin-top:12px; display:flex; gap:10px;">
                <button class="btn-padrao" onclick="abrirComentarioSessao()">💬 Explicação / PDF</button>
                <button class="btn-padrao" onclick="abrirAnotacaoSessao()" style="background:var(--purple); color:white;">📓 Anotar</button>
            </div>`;
        
        f.innerHTML = htmlFeedback;

        el("sessao-btn-confirma").style.display = "none";
        el("sessao-btn-prox").style.display = "block";
    } else {
        proximaQuestaoPratica();
    }
}

// Abre o comentário/explicação da questão que está na tela da sessão
function abrirComentarioSessao() {
    const q = sessaoAtiva.pool[sessaoAtiva.idx];
    if (!q) return;

    // Reaproveita a lógica de comentários que já existe no seu questoes.js
    // Se quiser usar o modal simples:
    questaoAtualComent = q; 
    el("modal-comentario").style.display = "block";
    let texto = q.comentarios || "Nenhum comentário registrado.";
    el("view-comentario").innerHTML = texto.replace(/\n/g, "<br>");
    
    el("view-comentario").style.display = "block";
    el("edit-comentario").style.display = "none";
    el("btn-salvar-coment").style.display = "none";
    el("btn-editar-coment").style.display = "inline-block";
}

// Abre o modal de anotação preenchido com os dados da sessão atual
function abrirAnotacaoSessao() {
    const q = sessaoAtiva.pool[sessaoAtiva.idx];
    if (!q) return;

    el("anotacao-info-questao").innerText = `Questão ID: ${q.id} | ${q.disciplina} > ${q.assunto}`;
    el("nota-texto").value = ""; 
    el("modal-anotacao").style.display = "flex";
    el("nota-texto").focus();
}

function proximaQuestaoPratica() {
    sessaoAtiva.idx++;
    if (sessaoAtiva.idx < sessaoAtiva.pool.length) renderizarQuestaoPratica();
    else finalizarSessaoPratica();
}

// [CÓDIGO MODIFICADO] - Exibe tela completa de resultados ao finalizar simulado ou lista
// [CÓDIGO EXCLUÍDO]
// function finalizarSessaoPratica() {
//     if (sessaoAtiva.timer) clearInterval(sessaoAtiva.timer);
//     alert(`Fim! Acertos: ${sessaoAtiva.acertos}/${sessaoAtiva.pool.length}`);
//     cancelarSessaoPratica();
// }
function finalizarSessaoPratica() {
    if (sessaoAtiva.timer) {
        clearInterval(sessaoAtiva.timer);
        sessaoAtiva.timer = null;
    }

    el('prat-resolucao-container').style.display = 'none';

    let resContainer = el('prat-resultado-container');
    if (!resContainer) {
        resContainer = document.createElement('div');
        resContainer.id = 'prat-resultado-container';
        el('secao-praticar').querySelector('.container').appendChild(resContainer);
    }

    const total = sessaoAtiva.pool.length;
    const respondidas = sessaoAtiva.respostas.length;
    const acertos = sessaoAtiva.acertos;
    const erros = respondidas - acertos;
    const emBranco = total - respondidas;
    const perc = total > 0 ? ((acertos / total) * 100).toFixed(1) : "0.0";

    const segGastos = Math.max(1, Math.round((Date.now() - (sessaoAtiva.inicioTs || Date.now())) / 1000));
    const minG = Math.floor(segGastos / 60);
    const segG = segGastos % 60;
    const tempoFmt = `${String(minG).padStart(2, '0')}:${String(segG).padStart(2, '0')}`;

    const corNota = perc >= 70 ? '#27ae60' : (perc >= 50 ? '#f39c12' : '#e74c3c');

    // Agrupamento por disciplina
    const porDisc = {};
    sessaoAtiva.pool.forEach((q, i) => {
        const d = q.disciplina || "Sem Disciplina";
        if (!porDisc[d]) porDisc[d] = { total: 0, acertos: 0 };
        porDisc[d].total++;
        const resp = sessaoAtiva.respostas[i];
        if (resp && resp.acertou) porDisc[d].acertos++;
    });

    const linhasDisc = Object.entries(porDisc).map(([disc, st]) => {
        const pDisc = ((st.acertos / st.total) * 100).toFixed(0);
        const corBar = pDisc >= 70 ? '#27ae60' : (pDisc >= 50 ? '#f39c12' : '#e74c3c');
        return `
            <tr style="border-bottom:1px solid #eee;">
                <td style="padding:8px;"><b>${disc}</b></td>
                <td style="padding:8px; text-align:center;">${st.acertos} / ${st.total}</td>
                <td style="padding:8px; width:40%;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <div style="flex:1; background:#eee; height:10px; border-radius:5px; overflow:hidden;">
                            <div style="width:${pDisc}%; height:100%; background:${corBar};"></div>
                        </div>
                        <span style="min-width:38px; font-weight:bold; color:${corBar};">${pDisc}%</span>
                    </div>
                </td>
            </tr>`;
    }).join('');

    resContainer.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px; flex-wrap:wrap; gap:10px;">
            <h2 style="margin:0;">🏁 Resultado da Sessão</h2>
            <button class="btn-acao" style="width:auto; margin:0;" onclick="cancelarSessaoPratica()">⬅ Nova Sessão</button>
        </div>

        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:12px; margin-bottom:25px;">
            <div class="card" style="padding:15px; text-align:center; border-top:4px solid ${corNota};">
                <div style="font-size:0.85rem; color:#777;">Aproveitamento</div>
                <div style="font-size:1.8rem; font-weight:bold; color:${corNota};">${perc}%</div>
            </div>
            <div class="card" style="padding:15px; text-align:center; border-top:4px solid #27ae60;">
                <div style="font-size:0.85rem; color:#777;">Acertos</div>
                <div style="font-size:1.8rem; font-weight:bold; color:#27ae60;">${acertos}</div>
            </div>
            <div class="card" style="padding:15px; text-align:center; border-top:4px solid #e74c3c;">
                <div style="font-size:0.85rem; color:#777;">Erros</div>
                <div style="font-size:1.8rem; font-weight:bold; color:#e74c3c;">${erros}</div>
            </div>
            ${emBranco > 0 ? `
            <div class="card" style="padding:15px; text-align:center; border-top:4px solid #95a5a6;">
                <div style="font-size:0.85rem; color:#777;">Em Branco</div>
                <div style="font-size:1.8rem; font-weight:bold; color:#7f8c8d;">${emBranco}</div>
            </div>` : ''}
            <div class="card" style="padding:15px; text-align:center; border-top:4px solid var(--purple);">
                <div style="font-size:0.85rem; color:#777;">Tempo Gasto</div>
                <div style="font-size:1.8rem; font-weight:bold; color:var(--purple);">${tempoFmt}</div>
            </div>
        </div>

        <div class="card" style="padding:15px; margin-bottom:25px;">
            <h3 style="margin-top:0;">📊 Desempenho por Disciplina</h3>
            <table style="width:100%; border-collapse:collapse; font-size:0.9rem;">
                <thead>
                    <tr style="border-bottom:2px solid #ddd; text-align:left;">
                        <th style="padding:8px;">Disciplina</th>
                        <th style="padding:8px; text-align:center;">Acertos</th>
                        <th style="padding:8px;">Taxa</th>
                    </tr>
                </thead>
                <tbody>${linhasDisc}</tbody>
            </table>
        </div>

        <div class="card" style="padding:15px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:10px;">
                <h3 style="margin:0;">📝 Gabarito e Revisão</h3>
                <div style="display:flex; gap:8px;">
                    <button class="btn-padrao" onclick="renderRevisaoResultado('todas')">Todas (${total})</button>
                    <button class="btn-padrao" style="background:#e74c3c; color:white;" onclick="renderRevisaoResultado('erradas')">Erradas / Em branco (${erros + emBranco})</button>
                </div>
            </div>
            <div id="lista-revisao-resultado"></div>
        </div>
    `;

    resContainer.style.display = 'block';
    renderRevisaoResultado('todas');
    window.scrollTo(0, 0);
}

// [CÓDIGO INSERIDO] - Renderiza a lista de revisão com botão para abrir a questão completa
function renderRevisaoResultado(filtro) {
    const div = el('lista-revisao-resultado');
    if (!div) return;

    const itens = sessaoAtiva.pool.map((q, idx) => {
        const resp = sessaoAtiva.respostas[idx] || null;
        return { idx, q, resp };
    }).filter(item => {
        if (filtro === 'erradas') return !item.resp || !item.resp.acertou;
        return true;
    });

    if (itens.length === 0) {
        div.innerHTML = `<p style="color:#27ae60; font-weight:bold; text-align:center;">🎉 Nenhuma questão errada nesta sessão!</p>`;
        return;
    }

    div.innerHTML = itens.map(({ idx, q, resp }) => {
        const statusIcon = !resp ? '⚪' : (resp.acertou ? '✅' : '❌');
        const marcadaTxt = resp ? resp.marcada : '-';
        const borda = !resp ? '#95a5a6' : (resp.acertou ? '#27ae60' : '#e74c3c');
        const resumoEnunc = String(q.enunciado || "").replace(/<[^>]+>/g, "").substring(0, 120);

        // [CÓDIGO INSERIDO] - Formata o tempo individual da questão (MM:SS)
        let tempoQStr = "-";
        if (resp && resp.tempoSeg) {
            const mQ = Math.floor(resp.tempoSeg / 60);
            const sQ = resp.tempoSeg % 60;
            tempoQStr = `${String(mQ).padStart(2, '0')}:${String(sQ).padStart(2, '0')}`;
        }

        return `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; padding:10px; margin-bottom:8px; border-left:4px solid ${borda}; background:rgba(0,0,0,0.02); border-radius:4px;">
                <div style="flex:1;">
                    <div style="font-size:0.85rem; color:var(--sec);">
                        <b>#${idx + 1}</b> (ID ${q.id}) • ${q.disciplina} > ${q.assunto}
                    </div>
                    <div style="font-size:0.9rem; margin:4px 0;">${resumoEnunc}...</div>
                    <div style="font-size:0.85rem;">
                        ${statusIcon} Sua resposta: <b>${marcadaTxt}</b> | Gabarito: <b style="color:#27ae60;">${q.gabarito}</b>
                    </div>
                </div>
                <button class="btn-padrao" onclick="visualizarQuestaoBanco('${q.id}')" title="Ver questão e comentários">👁️ Revisar</button>
            </div>`;
    }).join('');
}


function cancelarSessaoPratica() {
    // [CÓDIGO INSERIDO] - Para o cronômetro e esconde a tela de resultado ao voltar
    if (sessaoAtiva.timer) {
        clearInterval(sessaoAtiva.timer);
        sessaoAtiva.timer = null;
    }
    el('prat-config-container').style.display = 'block';
    el('prat-resolucao-container').style.display = 'none';
    if (el('prat-resultado-container')) el('prat-resultado-container').style.display = 'none';
}

// Garante que o clique na div marque o radio button e mude a cor
function selecionarOpcaoPratica(elWrap, val) {
    // Remove seleção de todos
    document.querySelectorAll("#sessao-alternativas-container .alternativa-wrapper").forEach(e => e.classList.remove("selected"));
    
    // Adiciona ao clicado
    elWrap.classList.add("selected");
    
    // Marca o radio input interno
    const radioInput = elWrap.querySelector('input[type="radio"]');
    if (radioInput) radioInput.checked = true;
}

function iniciarTimerPratica() {
    let total = sessaoAtiva.tempo;
    sessaoAtiva.timer = setInterval(() => {
        sessaoAtiva.tempo--;
        let m = Math.floor(sessaoAtiva.tempo/60), s = sessaoAtiva.tempo%60;
        el("sessao-timer").innerText = `${m}:${s < 10 ? '0' + s : s}`;
        el("sessao-tempo-fill").style.width = `${(sessaoAtiva.tempo/total)*100}%`;
        if (sessaoAtiva.tempo <= 0) finalizarSessaoPratica();
    }, 1000);
}

// --- MODO PRATICAR/SIMULADO ---

let sessaoAtual = {
    questoes: [],
    indice: 0,
    acertos: 0,
    modo: '', // 'praticar', 'simulado'
    config: {} 
};

/**
 * Motor Unificado de Questões
 * @param {Array} lista - Questões filtradas ou sorteadas
 * @param {String} modo - 'praticar' ou 'simulado'
 */
async function iniciarSessaoEstudo(lista, modo) {
    if (!lista.length) return alert("Nenhuma questão encontrada.");

    // 1. Lógica de Agrupamento por Texto (Melhoria do Praticar)
    // Move questões com o mesmo texto de apoio para ficarem juntas
    lista.sort((a, b) => {
        if (a.texto_apoio && b.texto_apoio) return a.texto_apoio.localeCompare(b.texto_apoio);
        return 0;
    });

    sessaoAtual = {
        questoes: lista,
        indice: 0,
        acertos: 0,
        modo: modo,
        config: {
            mostrarFeedback: modo === 'praticar',
            tempo: modo === 'simulado' ? 240 : 0 // Exemplo: 4h para simulado
        }
    };

    renderizarQuestaoSessao();
    nav('praticar'); // Ambos usam a mesma tela de visualização agora
}

function renderizarQuestaoSessao() {
    const q = sessaoAtual.questoes[sessaoAtual.indice];
    const container = el("container-questao"); // Onde a questão aparece
    
    // Resolve o problema do Texto de Apoio sumido
    const temTexto = q.texto_conteudo && q.texto_conteudo.trim() !== "";
    
    container.innerHTML = `
        <div class="header-questao">
            <span>Questão ${sessaoAtual.indice + 1} de ${sessaoAtual.questoes.length}</span>
            <small>${q.banca} (${q.ano}) | ${q.disciplina} > ${q.assunto}</small>
        </div>

        ${temTexto ? `
            <div class="tabs-texto">
                <button class="tab-btn ativa" onclick="mudarTabQuestao('texto')">Texto de Apoio</button>
                <button class="tab-btn" onclick="mudarTabQuestao('enunciado')">Enunciado</button>
            </div>
            <div id="conteudo-texto" class="texto-apoio-box">
                <h4 class="header-texto">${q.texto_titulo}</h4>
                ${renderMarkup(q.texto_conteudo)    }
            </div>
        ` : ''}

        <div id="conteudo-enunciado" class="enunciado" style="${temTexto ? 'display:none' : 'display:block'}">
            <p>${renderMarkup(q.enunciado)}
            <div class="alternativas">
                ${['A','B','C','D','E'].map(letra => {
                    const alt = q[`alt_${letra.toLowerCase()}`];
                    if(!alt) return '';
                    return `
                        <label class="alt-item">
                            <input type="radio" name="resp" value="${letra}">
                            <span>${letra}) ${alt}</span>
                        </label>
                    `;
                }).join('')}
            </div>
        </div>

        <div class="footer-sessao">
            <button class="btn-prim" id="btn-confirmar" onclick="confirmarRespostaSessao()">Confirmar</button>
            <button class="btn-sec" onclick="proximaQuestaoSessao()" id="btn-proxima" style="display:none">Próxima</button>
        </div>
        <div id="feedback-sessao" style="display:none"></div>
    `;
    renderizarMath();
}

async function confirmarRespostaSessao() {
    const escolhida = document.querySelector('input[name="resp"]:checked');
    if (!escolhida) return alert("Selecione uma alternativa.");

    const q = sessaoAtual.questoes[sessaoAtual.indice];

    // CÓDIGO INSERIDO
    const alternativa_marcada = escolhida.value.toUpperCase();
    
    // CÓDIGO MODIFICADO
    const acertou = alternativa_marcada === q.gabarito.toUpperCase();

    // CÓDIGO EXCLUÍDO
    // await salvarProgressoQuestao(q, acertou);
    
    // CÓDIGO INSERIDO
    await salvarProgressoQuestao(q, acertou, alternativa_marcada);

    if (sessaoAtual.config.mostrarFeedback) {
        exibirFeedbackVisual(acertou, q.gabarito, q.comentarios);
    } else {
        // No modo Simulado (cego), apenas avança ou marca como respondida
        proximaQuestaoSessao();
    }
}


function selecionarAlternativa(elWrapper, name, val) {
  document
    .querySelectorAll(`input[name='${name}']`)
    .forEach((i) => (i.checked = false));
  document
    .querySelectorAll(`#area-${name} .alternativa-wrapper`)
    .forEach((e) => e.classList.remove("selected"));
  elWrapper.classList.add("selected");
  elWrapper.querySelector("input").checked = true;
  if (name === "prova") provaRespostas[provaIdx] = val;
}

// Funções de Suporte ao Caderno
function abrirModalAnotacao() {
    const q = pratPool[pratIdx];
    el("anotacao-info-questao").innerText = `Questão ID: ${q.id} | ${q.disciplina} > ${q.assunto}`;
    el("nota-texto").value = ""; 
    el("modal-anotacao").style.display = "flex";
    el("nota-texto").focus();
}

async function enviarParaCaderno() {
    const q = sessaoAtiva.pool[sessaoAtiva.idx];
    const nota = el("nota-texto").value;

    if(!nota.trim()) return alert("Escreva algo para anotar.");

    const payload = {
        questao_id: q.id,
        disciplina: q.disciplina,
        assunto: q.assunto,
        anotacao: nota
    };

    try {
        const resp = await fetch(`${API}/anotacoes`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });

        if (resp.ok) {
            alert("📓 Anotação salva com sucesso!");
            el("modal-anotacao").style.display = "none";
            if (typeof carregarCaderno === "function") carregarCaderno();
        } else {
            alert("Erro ao salvar no servidor.");
        }
    } catch (e) {
        console.error("Erro na conexão:", e);
        alert("Erro ao salvar anotação.");
    }
};

let cacheAnotacoes = [];


// CÓDIGO MODIFICADO
// Adicionado o parâmetro 'alternativa_marcada'
function salvarProgressoQuestao(q, acertou, alternativa_marcada) {
  // Busca a referência original para atualizar no banco
  let qOriginal = db.find((d) => d.id === q.id);

  if (qOriginal) {
      qOriginal.respondidas = (qOriginal.respondidas || 0) + 1;
      if (acertou) qOriginal.acertos = (qOriginal.acertos || 0) + 1;
      
      // Salva silenciosamente
      fetch(`${API}/questoes`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(qOriginal),
      });

      // CÓDIGO EXCLUÍDO
      // fetch(`${API}/historico`, {
      //   method: "POST",
      //   headers: { "Content-Type": "application/json" },
      //   body: JSON.stringify({
      //     questao_id: q.id,
      //     disciplina: q.disciplina,
      //     assunto: q.assunto,
      //     acertou: acertou
      //   }),
      // }).catch(err => console.error("Erro ao registrar no histórico:", err));

      // CÓDIGO INSERIDO
      fetch(`${API}/historico`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questao_id: q.id,
          alternativa_marcada: alternativa_marcada,

        }),
      }).catch(err => console.error("Erro ao registrar no histórico:", err));
  }
};

// Lógica de Comentários
let questaoAtualComent = null;

function abrirComentarioPratica() {
  questaoAtualComent = pratPool[pratIdx]; // Pega a questão atual
  el("modal-comentario").style.display = "block";
  
  let texto = questaoAtualComent.comentarios || "Nenhum comentário registrado.";
  el("view-comentario").innerHTML = texto.replace(/\n/g, "<br>");
  
  // Reseta estado de edição
  el("view-comentario").style.display = "block";
  el("edit-comentario").style.display = "none";
  el("btn-salvar-coment").style.display = "none";
  el("btn-editar-coment").style.display = "inline-block";
}

function habilitarEdicaoComent() {
  el("view-comentario").style.display = "none";
  el("edit-comentario").style.display = "block";
  el("edit-comentario").value = questaoAtualComent.comentarios || "";
  el("btn-salvar-coment").style.display = "inline-block";
  el("btn-editar-coment").style.display = "none";
}

async function salvarComentarioApi() {
  let novoComent = el("edit-comentario").value;
  
  // Atualiza localmente
  questaoAtualComent.comentarios = novoComent;
  
  // Atualiza no DB principal (memória)
  let qNoDb = db.find(q => q.id === questaoAtualComent.id);
  if(qNoDb) qNoDb.comentarios = novoComent;

  // Envia para o servidor
  await fetch(`${API}/questoes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(qNoDb || questaoAtualComent),
  });

  // Atualiza visualização
  el("view-comentario").innerHTML = novoComent.replace(/\n/g, "<br>");
  el("view-comentario").style.display = "block";
  el("edit-comentario").style.display = "none";
  el("btn-salvar-coment").style.display = "none";
  el("btn-editar-coment").style.display = "inline-block";
}

// --- MODO SIMULADO / PROVA ---
function prepProva() {
  el("resultado-prova").style.display = "none";
  let dis = opcoes.disciplinas,
    div = el("lista-distribuicao");
  div.innerHTML = "";
  dis.forEach((d) => {
    div.innerHTML += `<div class="config-row" style="display:flex; gap:10px; align-items:center;"><label>${d}:</label><input type="number" class="inp-dist" data-disc="${d}" value="0" min="0" max="100" onchange="calcDistribuicao()" style="width:60px"> %</div>`;
  });
  calcDistribuicao();
}
function calcDistribuicao() {
  let total = 0;
  document
    .querySelectorAll(".inp-dist")
    .forEach((i) => (total += parseInt(i.value || 0)));
  el("total-porc").innerText = `Total: ${total}%`;
  el("total-porc").style.color = total === 100 ? "green" : "red";
}

// Função para tornar a janela arrastável
function arrastarElemento(elmnt) {
  var pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
  // O header é onde clicamos para arrastar
  if (document.getElementById("modal-header")) {
      document.getElementById("modal-header").onmousedown = dragMouseDown;
  } else {
      elmnt.onmousedown = dragMouseDown;
  }

  function dragMouseDown(e) {
      e = e || window.event;
      e.preventDefault();
      // Pega posição inicial do mouse
      pos3 = e.clientX;
      pos4 = e.clientY;
      document.onmouseup = closeDragElement;
      document.onmousemove = elementDrag;
  }

  function elementDrag(e) {
      e = e || window.event;
      e.preventDefault();
      // Calcula nova posição
      pos1 = pos3 - e.clientX;
      pos2 = pos4 - e.clientY;
      pos3 = e.clientX;
      pos4 = e.clientY;
      // Define a nova posição do elemento
      elmnt.style.top = (elmnt.offsetTop - pos2) + "px";
      elmnt.style.left = (elmnt.offsetLeft - pos1) + "px";
      
      // Remove centralização automática do flexbox ao começar a arrastar
      elmnt.style.position = "absolute"; 
      // (Opcional) Ajusta transform se necessário, mas absolute costuma bastar
  }

  function closeDragElement() {
      // Para de mover ao soltar o mouse
      document.onmouseup = null;
      document.onmousemove = null;
  }
}

// Função auxiliar para embaralhar mantendo grupos de Texto de Apoio juntos
function embaralharAgrupado(listaQuestoes) {
  let grupos = {};
  let semTexto = [];

  // 1. Separa quem tem texto de quem não tem
  listaQuestoes.forEach(q => {
      if (q.texto_apoio) {
          // Se já existe o grupo desse texto, adiciona; senão cria.
          if (!grupos[q.texto_apoio]) {
              grupos[q.texto_apoio] = [];
          }
          grupos[q.texto_apoio].push(q);
      } else {
          // Questões soltas ficam num array separado temporariamente
          semTexto.push(q);
      }
  });

  // 2. Transforma os itens sem texto em "grupos de um só" para o sorteio
  // (Para que elas se misturem entre os blocos de texto)
  semTexto.forEach(q => {
      // Usa um ID único temporário como chave
      grupos['isolada_' + q.id] = [q];
  });

  // 3. Pega as chaves (IDs dos textos e das isoladas) e embaralha AS CHAVES
  let chaves = Object.keys(grupos);
  chaves.sort(() => 0.5 - Math.random());

  // 4. Reconstrói a lista plana na nova ordem
  let listaFinal = [];
  chaves.forEach(chave => {
      // Opcional: Embaralhar as questões DENTRO do mesmo texto também?
      // Se quiser ordem aleatória dentro do texto, descomente a linha abaixo:
      // grupos[chave].sort(() => 0.5 - Math.random());
      
      listaFinal.push(...grupos[chave]);
  });

  return listaFinal;
}