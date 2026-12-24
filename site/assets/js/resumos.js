// [CÓDIGO INSERIDO] - Módulo dedicado de Resumos (Barra Lateral, Ordenamento, Leituras e Níveis)
let resumosDb = [];
let resumoAtivoId = null;
let resumoNivelAtivo = 3; // 1 = Tópicos principais | 2 = Subtópicos | 3 = Completo
let resumoExpandido = true;
// [CÓDIGO INSERIDO] - Estado do modo de visualização (texto | mapa) e nível de zoom
let resumoModoVisualizacao = "texto";
let mmZoom = 1;
// [CÓDIGO INSERIDO] - Layout padrão do mapa mental ('arvore' | 'central')
let mmLayout = "arvore";

// [CÓDIGO INSERIDO] - Controla se a barra lateral de resumos está recolhida
let resSidebarRecolhida = false;

// [CÓDIGO INSERIDO] - Controla se o painel de resumo está em modo tela cheia
let resTelaCheia = false;

const resumosLidosSessao = new Set();


async function initResumos() {
    toggleModoResumo("leitura");
    await carregarResumosApi();
}

async function carregarResumosApi() {
    const editalParam = window.editalAtivoId ? `?edital_id=${window.editalAtivoId}` : "";
    try {
        const resp = await fetch(`${API}/resumos${editalParam}`);
        resumosDb = await resp.json();
        popularFiltroDiscResumos();
        renderSidebarResumos();
        if (resumoAtivoId) {
            const aindaExiste = resumosDb.find(r => String(r.id) === String(resumoAtivoId));
            if (aindaExiste) renderPainelResumo(aindaExiste);
        }
    } catch (e) {
        console.error("Erro ao carregar resumos:", e);
    }
}

function atualizarFiltroAssuntosResumos() {
    const disc = el("res-filtro-disc")?.value || "";
    if (typeof renderSeletorArvoreAssuntos === "function") {
        renderSeletorArvoreAssuntos("res-assuntos-filtros", "chk-res-assunto-filtro", {
            disciplina: disc,
            labelBotao: "Filtrar Assuntos",
            onChange: renderSidebarResumos
        });
    }
}

function popularFiltroDiscResumos() {
    const sel = el("res-filtro-disc");
    if (!sel) return;
    const atual = sel.value;
    const discs = [...new Set(resumosDb.map(r => r.disciplina).filter(Boolean))].sort();
    sel.innerHTML = `<option value="">Todas Disciplinas</option>` +
        discs.map(d => `<option value="${d}">${d}</option>`).join("");
    if (discs.includes(atual)) sel.value = atual;

    /* [CÓDIGO EXCLUÍDO]
    atualizarFiltroAssuntosResumos();
    */

    // [CÓDIGO INSERIDO] - Só cria/recria a árvore na 1ª carga ou se a disciplina ativa mudou
    const arvoreExiste = Boolean(el("drop-res-assuntos-filtros"));
    if (!arvoreExiste || sel.value !== atual) {
        atualizarFiltroAssuntosResumos();
    }
}

function toggleModoResumo(modo) {
    el("res-modo-leitura").style.display = modo === "leitura" ? "block" : "none";
    el("res-modo-editor").style.display = modo === "editor" ? "block" : "none";
}

function parseDataBR(str) {
    if (!str) return 0;
    const p = str.split("/");
    if (p.length !== 3) return 0;
    return new Date(p[2], p[1] - 1, p[0]).getTime();
}

function limparHtmlTexto(str) {
    return String(str || "").replace(/<[^>]+>/g, "").trim();
}

function obterResumosFiltradosOrdenados() {
    const busca = (el("res-busca")?.value || "").trim().toLowerCase();
    const disc = el("res-filtro-disc")?.value || "";
    const ord = el("res-ordenacao")?.value || "assunto";

    const assuntosMarcados = Array.from(document.querySelectorAll(".chk-res-assunto-filtro:checked"))
        .map(chk => normStr(chk.value));

    let lista = resumosDb.filter(r => {
        if (disc && r.disciplina !== disc) return false;
        if (assuntosMarcados.length > 0) {
            const assResumo = String(r.assunto || "").split(",").map(s => normStr(s));
            if (!assResumo.some(a => assuntosMarcados.includes(a))) return false;
        }
        if (!busca) return true;
        const frente = limparHtmlTexto(r.frente).toLowerCase();
        const verso = limparHtmlTexto(r.verso).toLowerCase();
        const assunto = String(r.assunto || "").toLowerCase();
        return frente.includes(busca) || verso.includes(busca) || assunto.includes(busca) || String(r.id) === busca;
    });

    lista.sort((a, b) => {
        if (ord === "alfabetica") return limparHtmlTexto(a.frente).localeCompare(limparHtmlTexto(b.frente));
        if (ord === "data_desc") return parseDataBR(b.data_criacao) - parseDataBR(a.data_criacao) || b.id - a.id;
        if (ord === "data_asc") return parseDataBR(a.data_criacao) - parseDataBR(b.data_criacao) || a.id - b.id;
        if (ord === "leituras_asc") return (a.leituras || 0) - (b.leituras || 0);
        if (ord === "leituras_desc") return (b.leituras || 0) - (a.leituras || 0);
        // Padrão: assunto
        return String(a.assunto || "").localeCompare(String(b.assunto || "")) ||
               limparHtmlTexto(a.frente).localeCompare(limparHtmlTexto(b.frente));
    });

    return lista;
}

function renderSidebarResumos() {
    const container = el("res-sidebar-lista");
    if (!container) return;
    const lista = obterResumosFiltradosOrdenados();

    // [CÓDIGO MODIFICADO] - Insere o botão de aba diretamente na sidebar (centralizado via CSS)
    const sidebar = container.closest(".res-sidebar");
    if (sidebar && !el("btn-recolher-lista-sidebar")) {
        /* [CÓDIGO EXCLUÍDO]
        const topo = document.createElement("div");
        topo.className = "res-sidebar-top";
        topo.innerHTML = `<button type="button" id="btn-recolher-lista-sidebar" class="btn-padrao" onclick="toggleSidebarResumos()">◀ Ocultar lista</button>`;
        sidebar.prepend(topo);
        */
        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "btn-recolher-lista-sidebar";
        btn.className = "btn-padrao";
        btn.title = "Ocultar lista de resumos";
        btn.innerText = "◀";
        btn.onclick = toggleSidebarResumos;
        sidebar.appendChild(btn);
    }

    el("res-contador-lista").innerText = `${lista.length} resumo(s)`;

    if (lista.length === 0) {
        container.innerHTML = `<div>Nenhum resumo encontrado.</div>`;
        return;
    }

    const ord = el("res-ordenacao")?.value || "assunto";
    let html = "";
    let ultimoGrupo = null;

    lista.forEach(r => {
        if (ord === "assunto") {
            const grupo = `${r.disciplina || "Geral"} › ${r.assunto || "Sem Assunto"}`;
            if (grupo !== ultimoGrupo) {
                html += `<div class="res-grupo-titulo">${grupo}</div>`;
                ultimoGrupo = grupo;
            }
        }
        const ativo = String(r.id) === String(resumoAtivoId) ? "ativo" : "";
        const titulo = limparHtmlTexto(r.frente).substring(0, 65) || `(Sem título #${r.id})`;
        html += `
            <div class="res-item-nav ${ativo}" onclick="abrirResumo('${r.id}')">
                <div>${titulo}</div>
            </div>`;
    });

    container.innerHTML = html;
}

async function abrirResumo(id) {
    const r = resumosDb.find(x => String(x.id) === String(id));
    if (!r) return;
    resumoAtivoId = r.id;
    resumoExpandido = true;

    // Incrementa contador de leituras 1x por sessão para cada resumo aberto
    if (!resumosLidosSessao.has(r.id)) {
        resumosLidosSessao.add(r.id);
        fetch(`${API}/resumos/${r.id}/leitura`, { method: "POST" })
            .then(resp => resp.json())
            .then(data => {
                if (typeof data.leituras === "number") {
                    r.leituras = data.leituras;
                    const badge = el("res-badge-leituras");
                    if (badge) badge.innerText = `👁️ ${r.leituras} leitura(s)`;
                    renderSidebarResumos();
                }
            })
            .catch(() => {});
    }

    renderSidebarResumos();
    renderPainelResumo(r);
}

// [CÓDIGO MODIFICADO] - Corrige fechamento de divs do cabeçalho para impedir que #mm-viewport estique fora de .res-main
function renderPainelResumo(r) {
    const painel = el("res-painel-leitura");
    if (!painel) return;

    const clsOculto = resumoExpandido ? "" : "res-oculto";

    painel.innerHTML = `
        <!-- [CÓDIGO EXCLUÍDO]
        /* [CÓDIGO MODIFICADO] - Botão compacto na lateral esquerda para reabrir a lista */
        -->
        ${resSidebarRecolhida ? `<button type="button" class="btn-padrao btn-reabrir-lista" onclick="toggleSidebarResumos()" title="Mostrar lista de resumos">▶</button>` : ""}
        <!-- [CÓDIGO INSERIDO] - Botão flutuante visível apenas em tela cheia -->
        ${resTelaCheia ? `<button type="button" class="btn-padrao btn-sair-fullscreen" onclick="toggleTelaCheiaResumo(false)" title="Sair da tela cheia (Esc)">🗗 Sair</button>` : ""}

        <div class="res-header">
            <div>
                <div class="res-breadcrumb">
                    ${r.disciplina || "Geral"} › ${r.assunto || "Sem Assunto"}
                </div>
                <!-- [CÓDIGO EXCLUÍDO]
                <h3 class="res-titulo">${renderMarkup(r.frente)}</h3>
                -->
            </div>
            <div class="res-acoes">
                <button class="btn-padrao" onclick="toggleTelaCheiaResumo()" title="Tela cheia (Esc para sair)">${resTelaCheia ? "🗗 Sair" : "⛶ Tela cheia"}</button>
                <button class="btn-padrao" onclick="toggleInfoResumo()" title="Informações do resumo">ℹ️</button>
                <!-- [CÓDIGO EXCLUÍDO]
                <button class="btn-padrao" onclick="toggleInfoResumo()" title="Informações do resumo">ℹ️</button>
                -->
                <button class="btn-padrao" onclick="alternarExpansaoResumo()">${resumoExpandido ? "🔽 Recolher" : "🔼 Expandir"}</button>
                <button class="btn-padrao" onclick="editarResumo('${r.id}')">✏️ Editar</button>
                <button class="btn-padrao btn-excluir-res" onclick="excluirResumo('${r.id}')">🗑️</button>
            </div>
        </div>

        <div id="res-info-box" class="res-info-box res-oculto">
            ID #${r.id} • Criado em ${r.data_criacao || "-"} • <span id="res-badge-leituras">👁️ ${r.leituras || 0} leitura(s)</span>
        </div>

        <div class="res-controles-bar">
            <div class="res-niveis-bar">
                <span class="res-niveis-label">Nível de detalhe:</span>
                <button class="btn-nivel ${resumoNivelAtivo === 1 ? 'ativo' : ''}" onclick="setNivelResumo(1)">Nível 1 (Tópicos)</button>
                <button class="btn-nivel ${resumoNivelAtivo === 2 ? 'ativo' : ''}" onclick="setNivelResumo(2)">Nível 2 (Subtópicos)</button>
                <button class="btn-nivel ${resumoNivelAtivo === 3 ? 'ativo' : ''}" onclick="setNivelResumo(3)">Nível 3 (Completo)</button>
            </div>
            <div class="res-niveis-bar">
                <button class="btn-nivel ${resumoModoVisualizacao === 'texto' ? 'ativo' : ''}" onclick="setModoVisualizacaoResumo('texto')">📝 Texto</button>
                <button class="btn-nivel ${resumoModoVisualizacao === 'mapa' ? 'ativo' : ''}" onclick="setModoVisualizacaoResumo('mapa')">🧠 Mapa Mental</button>
            </div>
        </div>

        ${resumoModoVisualizacao === "mapa" ? `
            <div class="${clsOculto}">
                <div class="mm-toolbar">
                    <div class="res-niveis-bar">
                        <button type="button" class="btn-nivel ${mmLayout === 'arvore' ? 'ativo' : ''}" onclick="setLayoutMapa('arvore')">🌿 Árvore</button>
                        <button type="button" class="btn-nivel ${mmLayout === 'central' ? 'ativo' : ''}" onclick="setLayoutMapa('central')">🎯 Central</button>
                        <small class="mm-dica">Arraste para mover • <b>− / +</b> recolhe galhos</small>
                    </div>
                    <div class="mm-zoom-controls">
                        <button type="button" class="btn-nivel" onclick="ajustarZoomMapa(-0.1)">−</button>
                        <button type="button" class="btn-nivel" id="mm-zoom-label" onclick="ajustarZoomMapa(0)">${Math.round(mmZoom * 100)}%</button>
                        <button type="button" class="btn-nivel" onclick="ajustarZoomMapa(0.1)">+</button>
                    </div>
                </div>
                <div id="mm-viewport" class="mm-viewport">
                    <div id="mm-canvas" class="mm-canvas nivel-${resumoNivelAtivo} ${mmLayout === 'central' ? 'mm-central' : ''}" style="transform: scale(${mmZoom});">
                        ${gerarHtmlMapaMental(r.frente, r.verso)}
                    </div>
                </div>
            </div>
        ` : `
            <div id="res-corpo-conteudo" class="res-corpo nivel-${resumoNivelAtivo} ${clsOculto}">
                <!-- [CÓDIGO INSERIDO] - Título renderizado dentro do conteúdo quando não for Mapa Mental -->
                <h3 class="res-titulo">${renderMarkup(r.frente)}</h3>
                ${renderMarkup(r.verso)}
            </div>
        `}
    `;

    if (resumoModoVisualizacao === "mapa") {
        initPanMapaMental();
        if (mmLayout === "central") posicionarMapaRadial(true);
    }

    renderizarMath();
}

function setNivelResumo(nivel) {
    resumoNivelAtivo = nivel;
    const r = resumosDb.find(x => String(x.id) === String(resumoAtivoId));
    if (r) renderPainelResumo(r);
}

function alternarExpansaoResumo() {
    resumoExpandido = !resumoExpandido;
    const r = resumosDb.find(x => String(x.id) === String(resumoAtivoId));
    if (r) renderPainelResumo(r);
}

function abrirNovoResumo() {
    el("res-form").reset();
    el("res-id").value = "";
    el("res-titulo-form").innerText = "Novo Resumo";
    // [CÓDIGO MODIFICADO] - Usa setTags (função real do core.js) para limpar os chips
    if (typeof setTags === "function") setTags("res", []);
    toggleModoResumo("editor");
}

function editarResumo(id) {
    const r = resumosDb.find(x => String(x.id) === String(id));
    if (!r) return;
    el("res-id").value = r.id;
    el("res-disciplina").value = r.disciplina || "";
    if (typeof carregarAssuntos === "function") carregarAssuntos("res");

    // [CÓDIGO MODIFICADO] - Carrega os IDs reais nos chips e limpa o input de digitação
    if (typeof setTags === "function" && Array.isArray(r.assuntos_ids)) {
        setTags("res", r.assuntos_ids);
        el("res-assunto").value = "";
    } else {
        el("res-assunto").value = r.assunto || "";
    }

    el("res-frente").value = r.frente || "";
    el("res-verso").value = r.verso || "";
    el("res-titulo-form").innerText = `Editar Resumo #${r.id}`;
    toggleModoResumo("editor");
}

async function excluirResumo(id) {
    if (!confirm("Excluir este resumo?")) return;
    await fetch(`${API}/resumos/${id}`, { method: "DELETE" });
    resumoAtivoId = null;
    await carregarResumosApi();
    el("res-painel-leitura").innerHTML = `<div>Resumo excluído. Selecione outro na barra lateral.</div>`;
}

el("res-form").onsubmit = async (e) => {
    e.preventDefault();
    if (typeof adicionarTagInput === "function" && el("res-assunto").value.trim()) {
        await adicionarTagInput("res");
    }
    const tagsIds = typeof getTagsIds === "function" ? getTagsIds("res") : [];

    const obj = {
        id: el("res-id").value || undefined,
        disciplina: el("res-disciplina").value,
        assunto: el("res-assunto").value,
        assuntos_ids: tagsIds,
        edital_id: window.editalAtivoId || "",
        frente: el("res-frente").value,
        verso: el("res-verso").value
    };

    const method = obj.id ? "PUT" : "POST";
    const resp = await fetch(`${API}/resumos`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(obj)
    });
    const data = await resp.json();
    if (data.id) resumoAtivoId = data.id;

    // [CÓDIGO INSERIDO] - Limpa o estado de tags após salvar
    if (typeof setTags === "function") setTags("res", []);

    await carregarResumosApi();
    toggleModoResumo("leitura");
    if (resumoAtivoId) {
        const salvo = resumosDb.find(x => String(x.id) === String(resumoAtivoId));
        if (salvo) renderPainelResumo(salvo);
    }
};

function imprimirResumosFiltrados() {
    const filtrados = obterResumosFiltradosOrdenados();
    if (!filtrados.length) return alert("Nenhum resumo encontrado para imprimir.");

    let agrupados = {};
    filtrados.forEach(r => {
        const ass = r.assunto || "Geral";
        if (!agrupados[ass]) agrupados[ass] = [];
        agrupados[ass].push(r);
    });

    let html = `<!DOCTYPE html><html lang="pt-br"><head><meta charset="UTF-8"><title>Resumos</title>
        <style>
            body { font-family: 'Segoe UI', sans-serif; margin: 20px; line-height: 1.6; color: #333; }
            h2 { border-bottom: 2px solid #27ae60; padding-bottom: 4px; margin-top: 30px; }
            .item { margin-bottom: 20px; padding: 12px; border: 1px solid #ddd; border-radius: 6px; page-break-inside: avoid; }
            .tit { font-weight: bold; color: #2980b9; margin-bottom: 8px; }
        </style></head><body><h1>Resumos de Estudo</h1>`;

    for (const ass in agrupados) {
        html += `<h2>${ass}</h2>`;
        agrupados[ass].forEach(r => {
            html += `<div class="item"><div class="tit">${r.frente}</div><div>${r.verso}</div></div>`;
        });
    }
    html += `<script>window.onload = () => setTimeout(() => window.print(), 800);<\/script></body></html>`;

    const w = window.open("", "_blank");
    w.document.write(html);
    w.document.close();
};

// [CÓDIGO INSERIDO] - Motor de conversão de listas HTML em Mapa Mental interativo
function setModoVisualizacaoResumo(modo) {
    resumoModoVisualizacao = modo;
    mmZoom = 1;
    const r = resumosDb.find(x => String(x.id) === String(resumoAtivoId));
    if (r) renderPainelResumo(r);
}

// [CÓDIGO INSERIDO] - Alterna entre layout Árvore e Central no Mapa Mental
function setLayoutMapa(layout) {
    mmLayout = layout;
    const r = resumosDb.find(x => String(x.id) === String(resumoAtivoId));
    if (r) renderPainelResumo(r);
}

function gerarHtmlMapaMental(frenteHtml, versoHtml) {
    const temp = document.createElement("div");
    temp.innerHTML = renderMarkup(versoHtml || "");

    const extrairNivelClasse = (elNode) => {
        if (!elNode || !elNode.classList) return "";
        if (elNode.classList.contains("res-n1")) return "res-n1";
        if (elNode.classList.contains("res-n2")) return "res-n2";
        if (elNode.classList.contains("res-n3")) return "res-n3";
        // Se o <li> tiver apenas um filho wrapper (.res-n*), herda a classe dele
        if (elNode.children.length === 1) {
            const unico = elNode.children[0];
            if (unico.classList?.contains("res-n1")) return "res-n1";
            if (unico.classList?.contains("res-n2")) return "res-n2";
            if (unico.classList?.contains("res-n3")) return "res-n3";
        }
        return "";
    };

    const parsearLista = (listaEl) => {
        const nos = [];
        Array.from(listaEl.children).forEach(filho => {
            if (filho.tagName === "LI") {
                const clone = filho.cloneNode(true);
                const subListas = [];

                // Separa sublistas diretas (inclusive dentro de um <div class="res-n*"> único)
                const coletarSubListas = (pai) => {
                    Array.from(pai.children).forEach(ch => {
                        if (ch.tagName === "UL" || ch.tagName === "OL") {
                            subListas.push(ch);
                            ch.remove();
                        } else if (ch.tagName === "DIV" && ch.matches(".res-n1, .res-n2, .res-n3")) {
                            coletarSubListas(ch);
                        }
                    });
                };
                coletarSubListas(clone);

                const filhosNos = subListas.flatMap(sl => parsearLista(sl));
                const htmlLimpo = clone.innerHTML.trim();
                if (htmlLimpo || filhosNos.length > 0) {
                    nos.push({
                        html: htmlLimpo || "•",
                        nivelCls: extrairNivelClasse(filho),
                        filhos: filhosNos
                    });
                }
            } else if (filho.tagName === "UL" || filho.tagName === "OL") {
                // Fallback para <ul>/<ol> aninhado diretamente sem <li> intermediário
                const subNos = parsearLista(filho);
                if (nos.length > 0) nos[nos.length - 1].filhos.push(...subNos);
                else nos.push(...subNos);
            }
        });
        return nos;
    };

    const parsearContainer = (container) => {
        const nos = [];
        Array.from(container.childNodes).forEach(node => {
            if (node.nodeType === 3) {
                const txt = node.textContent.trim();
                if (txt) nos.push({ html: txt, nivelCls: "", filhos: [] });
            } else if (node.nodeType === 1) {
                if (node.tagName === "UL" || node.tagName === "OL") {
                    nos.push(...parsearLista(node));
                } else if (node.querySelector && node.querySelector("ul, ol")) {
                    // Bloco (ex: <div>) que contém texto e listas internas
                    const filhosInternos = parsearContainer(node);
                    const nivelDiv = extrairNivelClasse(node);
                    if (nivelDiv) filhosInternos.forEach(n => { if (!n.nivelCls) n.nivelCls = nivelDiv; });
                    nos.push(...filhosInternos);
                } else {
                    const html = node.outerHTML.trim();
                    const temConteudo = node.textContent.trim().length > 0 || Boolean(node.querySelector("img, table"));
                    if (temConteudo) {
                        nos.push({ html, nivelCls: extrairNivelClasse(node), filhos: [] });
                    }
                }
            }
        });
        return nos;
    };

    const raiz = {
        html: renderMarkup(frenteHtml || "Resumo"),
        nivelCls: "",
        filhos: parsearContainer(temp)
    };

    const renderizarNo = (no, prof) => {
        const temFilhos = no.filhos && no.filhos.length > 0;
        // [CÓDIGO MODIFICADO] - Permite até 5 níveis de cores distintas no mapa
        const profCls = prof === 0 ? "mm-raiz" : `mm-prof-${Math.min(prof, 5)}`;
        const btnToggle = temFilhos
            ? `<button type="button" class="mm-toggle-btn" onclick="toggleGalhoMapa(this)" title="Recolher/Expandir">−</button>`
            : "";
        const htmlFilhos = temFilhos
            ? `<div class="mm-children">${no.filhos.map(f => renderizarNo(f, prof + 1)).join("")}</div>`
            : "";

        return `
            <div class="mm-node ${profCls} ${no.nivelCls}">
                <div class="mm-card">${no.html}${btnToggle}</div>
                ${htmlFilhos}
            </div>`;
    };

    // [CÓDIGO INSERIDO] - Gera nós planos com vínculo pai/filho para posicionamento radial em 360°
    if (mmLayout === "central") {
        let seqId = 0;
        const nosPlanos = [];

        const achatar = (no, prof, parentId) => {
            const id = `mmn_${seqId++}`;
            const temFilhos = Boolean(no.filhos && no.filhos.length > 0);
            // [CÓDIGO MODIFICADO] - Permite até 5 níveis de cores distintas no modo Central
            const profCls = prof === 0 ? "mm-raiz" : `mm-prof-${Math.min(prof, 5)}`;
            const btnToggle = (temFilhos && prof > 0)
                ? `<button type="button" class="mm-toggle-btn" onclick="toggleGalhoMapa(this)" title="Recolher/Expandir">−</button>`
                : "";

            // [CÓDIGO INSERIDO] - Define a faixa de largura proporcional ao volume de texto do balão
            const tamTexto = limparHtmlTexto(no.html).length;
            const tamCls = tamTexto <= 18 ? "mm-tam-1"
                : tamTexto <= 45 ? "mm-tam-2"
                : tamTexto <= 95 ? "mm-tam-3"
                : "mm-tam-4";

            // [CÓDIGO MODIFICADO] - Inclui a classe de largura proporcional no nó radial
            nosPlanos.push(`
                <div class="mm-radial-node ${profCls} ${no.nivelCls} ${tamCls}" data-id="${id}" data-parent="${parentId}" data-prof="${prof}">
                    <div class="mm-card">${no.html}${btnToggle}</div>
                </div>`);

            if (temFilhos) {
                no.filhos.forEach(f => achatar(f, prof + 1, id));
            }
        };

        achatar(raiz, 0, "");
        return `<div id="mm-radial-stage" class="mm-radial-stage"><svg id="mm-radial-svg" class="mm-radial-svg"></svg>${nosPlanos.join("")}</div>`;
    }

    return renderizarNo(raiz, 0);
}

// [CÓDIGO MODIFICADO] - Suporta recolher/expandir galhos no modo Árvore e no modo Central 360°
function toggleGalhoMapa(btn) {
    const radialNode = btn.closest(".mm-radial-node");
    if (radialNode) {
        const recolhido = radialNode.dataset.recolhido === "1";
        radialNode.dataset.recolhido = recolhido ? "0" : "1";
        btn.innerText = recolhido ? "−" : "+";
        posicionarMapaRadial(false);
        return;
    }

    const node = btn.closest(".mm-node");
    if (!node) return;
    const recolhido = node.classList.toggle("mm-recolhido");
    btn.innerText = recolhido ? "+" : "−";
}

// [CÓDIGO INSERIDO] - Distribui os tópicos em 360° equidistantes ao redor do centro e desenha os conectores SVG
function posicionarMapaRadial(centralizarViewport = false) {
    const stage = el("mm-radial-stage");
    const svg = el("mm-radial-svg");
    if (!stage || !svg) return;

    const todosNos = Array.from(stage.querySelectorAll(".mm-radial-node"));
    const mapaNos = Object.fromEntries(todosNos.map(n => [n.dataset.id, n]));
    const filhosPorPai = {};
    todosNos.forEach(n => {
        const pid = n.dataset.parent || "";
        filhosPorPai[pid] = filhosPorPai[pid] || [];
        filhosPorPai[pid].push(n);
    });

    const ocultoPorNivel = (n) => {
        const prof = Number(n.dataset.prof || 0);
        if (resumoNivelAtivo === 1 && (prof >= 2 || n.classList.contains("res-n2") || n.classList.contains("res-n3"))) return true;
        if (resumoNivelAtivo === 2 && (prof >= 3 || n.classList.contains("res-n3"))) return true;
        return false;
    };

    const raizEl = todosNos.find(n => n.dataset.prof === "0");
    if (!raizEl) return;

    const pos = {};
    const arestas = [];
    const visiveis = new Set([raizEl.dataset.id]);

    // [CÓDIGO MODIFICADO] - Oculta os nós via classe CSS para combinar com o classList.remove("res-oculto") abaixo
    todosNos.forEach(n => n.classList.add("res-oculto"));

    // [CÓDIGO INSERIDO] - Exibe a raiz antes de medir largura/altura reais
    raizEl.classList.remove("res-oculto");

    pos[raizEl.dataset.id] = { x: 0, y: 0 };

    // [CÓDIGO INSERIDO] - Registro global de caixas ocupadas para evitar sobreposição entre quaisquer balões do mapa
    const caixasOcupadas = [{
        id: raizEl.dataset.id,
        x: 0,
        y: 0,
        w: raizEl.offsetWidth || 180,
        h: raizEl.offsetHeight || 60
    }];

    // [CÓDIGO INSERIDO] - Verifica se uma posição candidata colide com qualquer balão já posicionado
    const colideComAlgum = (x, y, w, h, folga = 16) => {
        for (let i = 0; i < caixasOcupadas.length; i++) {
            const c = caixasOcupadas[i];
            const sobrepoeX = Math.abs(x - c.x) < (w + c.w) / 2 + folga;
            const sobrepoeY = Math.abs(y - c.y) < (h + c.h) / 2 + folga;
            if (sobrepoeX && sobrepoeY) return true;
        }
        return false;
    };

    const raioAteBorda = (elNo, ang) => {
        const w = (elNo.offsetWidth || 160) / 2;
        const h = (elNo.offsetHeight || 50) / 2;
        const cos = Math.abs(Math.cos(ang));
        const sin = Math.abs(Math.sin(ang));
        const dx = cos > 0.001 ? w / cos : Infinity;
        const dy = sin > 0.001 ? h / sin : Infinity;
        return Math.min(dx, dy);
    };

    // [CÓDIGO INSERIDO] - Calcula o peso (quantidade de descendentes visíveis) para distribuir ângulos proporcionalmente
    const pesoSubarvore = (elNo) => {
        if (elNo.dataset.recolhido === "1") return 1;
        const filhos = (filhosPorPai[elNo.dataset.id] || []).filter(n => !ocultoPorNivel(n));
        if (filhos.length === 0) return 1;
        return filhos.reduce((soma, f) => soma + pesoSubarvore(f), 0);
    };

    // [CÓDIGO INSERIDO] - Varre ângulos ao redor do ângulo ideal e sobe de órbita quando o espaço próximo está ocupado
    const encontrarPosicaoLivre = (paiEl, filhoEl, angIdeal, gapBase, maxDesvioAng) => {
        const pPai = pos[paiEl.dataset.id];
        filhoEl.classList.remove("res-oculto");
        const w = filhoEl.offsetWidth || 160;
        const h = filhoEl.offsetHeight || 50;

        const passoAng = 0.09; // ~5° por passo de varredura
        const passoOrbita = 62; // Distância extra ao saltar para uma órbita externa

        for (let orbita = 0; orbita < 8; orbita++) {
            const extraDist = orbita * passoOrbita;
            const limiteDesvio = Math.min(Math.PI * 0.95, maxDesvioAng + orbita * 0.22);
            const maxPassos = Math.ceil(limiteDesvio / passoAng);

            for (let p = 0; p <= maxPassos; p++) {
                const sinais = p === 0 ? [0] : [1, -1];
                for (const sinal of sinais) {
                    const ang = angIdeal + sinal * p * passoAng;
                    const dist = raioAteBorda(paiEl, ang) + raioAteBorda(filhoEl, ang) + gapBase + extraDist;
                    const x = pPai.x + Math.cos(ang) * dist;
                    const y = pPai.y + Math.sin(ang) * dist;

                    if (!colideComAlgum(x, y, w, h, 16)) {
                        return { x, y, w, h, ang };
                    }
                }
            }
        }

        // Fallback extremo: empurra na direção ideal caso todas as órbitas estejam lotadas
        const distFallback = raioAteBorda(paiEl, angIdeal) + raioAteBorda(filhoEl, angIdeal) + gapBase + 8 * passoOrbita;
        return {
            x: pPai.x + Math.cos(angIdeal) * distFallback,
            y: pPai.y + Math.sin(angIdeal) * distFallback,
            w,
            h,
            ang: angIdeal
        };
    };

    /* [CÓDIGO EXCLUÍDO] - Substituído por posicionamento em camadas (BFS) com ângulos proporcionais e múltiplas órbitas
    const filhosL1 = (filhosPorPai[raizEl.dataset.id] || []).filter(n => !ocultoPorNivel(n));
    const totalL1 = filhosL1.length;
    const gapL1 = 75 + Math.max(0, totalL1 - 4) * 14;
    const gapSub = 45;
    */

    // [CÓDIGO MODIFICADO] - Fila em largura (BFS): posiciona todo o nível 1 antes do nível 2, e assim por diante
    const fila = [{ el: raizEl, angPai: 0, setor: Math.PI * 2, prof: 0 }];

    while (fila.length > 0) {
        const atual = fila.shift();
        if (atual.prof > 0 && atual.el.dataset.recolhido === "1") continue;

        const filhos = (filhosPorPai[atual.el.dataset.id] || []).filter(n => !ocultoPorNivel(n));
        if (filhos.length === 0) continue;

        const pesos = filhos.map(f => pesoSubarvore(f));
        const pesoTotal = pesos.reduce((a, b) => a + b, 0);

        if (atual.prof === 0) {
            // 1º Nível: distribui os 360° proporcionalmente ao peso de cada galho
            const gapL1 = 55 + Math.max(0, filhos.length - 4) * 10;
            let angAcumulado = -Math.PI / 2;

            filhos.forEach((f, idx) => {
                const fatia = (pesos[idx] / pesoTotal) * (Math.PI * 2);
                const angIdeal = idx === 0 ? -Math.PI / 2 : angAcumulado + fatia / 2;
                if (idx === 0) angAcumulado = -Math.PI / 2 + fatia / 2;
                else angAcumulado += fatia;

                const escolhido = encontrarPosicaoLivre(atual.el, f, angIdeal, gapL1, Math.min(0.65, fatia * 0.45));
                pos[f.dataset.id] = { x: escolhido.x, y: escolhido.y };
                caixasOcupadas.push({ id: f.dataset.id, x: escolhido.x, y: escolhido.y, w: escolhido.w, h: escolhido.h });
                visiveis.add(f.dataset.id);
                arestas.push([atual.el.dataset.id, f.dataset.id]);

                const setorFilho = Math.min(Math.PI * 1.25, Math.max(0.85, fatia * 1.15));
                fila.push({ el: f, angPai: escolhido.ang, setor: setorFilho, prof: 1 });
            });
        } else {
            // Subníveis: calcula o ângulo ideal de cada filho dentro do leque e usa órbitas externas se necessário
            const gapSub = 36;
            const leque = filhos.length > 1
                ? Math.min(Math.PI * 1.35, Math.max(atual.setor, (filhos.length - 1) * 0.68))
                : 0;

            let cursorAng = atual.angPai - leque / 2;

            filhos.forEach((f, idx) => {
                const fatia = filhos.length > 1 ? (pesos[idx] / pesoTotal) * leque : 0;
                const angIdeal = filhos.length > 1 ? cursorAng + fatia / 2 : atual.angPai;
                cursorAng += fatia;

                const escolhido = encontrarPosicaoLivre(atual.el, f, angIdeal, gapSub, 0.55);
                pos[f.dataset.id] = { x: escolhido.x, y: escolhido.y };
                caixasOcupadas.push({ id: f.dataset.id, x: escolhido.x, y: escolhido.y, w: escolhido.w, h: escolhido.h });
                visiveis.add(f.dataset.id);
                arestas.push([atual.el.dataset.id, f.dataset.id]);

                const proxSetor = Math.max(0.75, fatia > 0 ? fatia * 1.1 : atual.setor * 0.85);
                fila.push({ el: f, angPai: escolhido.ang, setor: proxSetor, prof: atual.prof + 1 });
            });
        }
    }

    let minX = 0, maxX = 0, minY = 0, maxY = 0;
    visiveis.forEach(id => {
        const p = pos[id];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
    });

    const margem = 220;
    const offsetX = -minX + margem;
    const offsetY = -minY + margem;
    const largura = (maxX - minX) + margem * 2;
    const altura = (maxY - minY) + margem * 2;

    stage.style.width = `${largura}px`;
    stage.style.height = `${altura}px`;
    svg.setAttribute("viewBox", `0 0 ${largura} ${altura}`);

    visiveis.forEach(id => {
        const n = mapaNos[id];
        /* [CÓDIGO EXCLUÍDO]
        n.style.display = "block";
        */
        // [CÓDIGO MODIFICADO] - Controla visibilidade via classe CSS
        n.classList.remove("res-oculto");
        n.style.left = `${pos[id].x + offsetX}px`;
        n.style.top = `${pos[id].y + offsetY}px`;
    });

    svg.innerHTML = arestas.map(([idPai, idFilho]) => {
        const p1 = pos[idPai], p2 = pos[idFilho];
        const x1 = p1.x + offsetX, y1 = p1.y + offsetY;
        const x2 = p2.x + offsetX, y2 = p2.y + offsetY;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        return `<path d="M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}" />`;
    }).join("");

    if (centralizarViewport) {
        const vp = el("mm-viewport");
        if (vp) {
            vp.scrollLeft = Math.max(0, offsetX * mmZoom - vp.clientWidth / 2);
            vp.scrollTop = Math.max(0, offsetY * mmZoom - vp.clientHeight / 2);
        }
    }
}

function ajustarZoomMapa(delta) {
    mmZoom = delta === 0 ? 1 : Math.min(1.6, Math.max(0.4, +(mmZoom + delta).toFixed(2)));
    const canvas = el("mm-canvas");
    const label = el("mm-zoom-label");
    if (canvas) canvas.style.transform = `scale(${mmZoom})`;
    if (label) label.innerText = `${Math.round(mmZoom * 100)}%`;
}

function initPanMapaMental() {
    const vp = el("mm-viewport");
    if (!vp) return;

    let arrastando = false, startX = 0, startY = 0, scrollL = 0, scrollT = 0;

    vp.addEventListener("mousedown", (e) => {
        if (e.target.closest("button")) return;
        arrastando = true;
        vp.classList.add("arrastando");
        startX = e.pageX - vp.offsetLeft;
        startY = e.pageY - vp.offsetTop;
        scrollL = vp.scrollLeft;
        scrollT = vp.scrollTop;
    });

    window.addEventListener("mouseup", () => {
        arrastando = false;
        vp.classList.remove("arrastando");
    });

    vp.addEventListener("mousemove", (e) => {
        if (!arrastando) return;
        e.preventDefault();
        vp.scrollLeft = scrollL - ((e.pageX - vp.offsetLeft) - startX);
        vp.scrollTop = scrollT - ((e.pageY - vp.offsetTop) - startY);
    });

    // [CÓDIGO INSERIDO] - Reconhece gesto de pinça no touchpad e Ctrl + Scroll do mouse
    vp.addEventListener("wheel", (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();

        // Touchpad gera deltas pequenos e contínuos; roda do mouse gera passos maiores (~100)
        const delta = Math.abs(e.deltaY) < 50
            ? -e.deltaY * 0.01
            : (e.deltaY < 0 ? 0.1 : -0.1);

        ajustarZoomMapa(delta);
    }, { passive: false });
}
// [CÓDIGO INSERIDO] - Recolhe ou expande a barra lateral de resumos
function toggleSidebarResumos() {
    resSidebarRecolhida = !resSidebarRecolhida;
    const layout = document.querySelector("#secao-resumos .res-layout");
    if (layout) layout.classList.toggle("sidebar-recolhida", resSidebarRecolhida);

    const r = resumosDb.find(x => String(x.id) === String(resumoAtivoId));
    if (r) renderPainelResumo(r);
}

// [CÓDIGO INSERIDO] - Mostra ou oculta os metadados (ID, data e leituras)
function toggleInfoResumo() {
    const box = el("res-info-box");
    if (box) box.classList.toggle("res-oculto");
}

// [CÓDIGO MODIFICADO] - Usa a Fullscreen API nativa do navegador para ocupar o monitor inteiro
function toggleTelaCheiaResumo(forcarEstado) {
    const main = document.querySelector("#secao-resumos .res-main");
    if (!main) return;

    const ativar = typeof forcarEstado === "boolean" ? forcarEstado : !resTelaCheia;

    // [CÓDIGO INSERIDO] - Solicita ou encerra a tela cheia nativa do navegador
    if (ativar) {
        if (main.requestFullscreen && !document.fullscreenElement) {
            main.requestFullscreen().catch(() => {});
        }
    } else {
        if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
        }
    }

    resTelaCheia = ativar;
    main.classList.toggle("res-fullscreen", resTelaCheia);
    document.body.style.overflow = resTelaCheia ? "hidden" : "";

    const r = resumosDb.find(x => String(x.id) === String(resumoAtivoId));
    if (r) renderPainelResumo(r);
}

// [CÓDIGO INSERIDO] - Restaura o layout automaticamente ao sair da tela cheia nativa pelo Esc
document.addEventListener("fullscreenchange", () => {
    const emTelaCheiaNativa = Boolean(document.fullscreenElement);
    if (resTelaCheia !== emTelaCheiaNativa) {
        resTelaCheia = emTelaCheiaNativa;
        const main = document.querySelector("#secao-resumos .res-main");
        if (main) main.classList.toggle("res-fullscreen", resTelaCheia);
        document.body.style.overflow = resTelaCheia ? "hidden" : "";

        const r = resumosDb.find(x => String(x.id) === String(resumoAtivoId));
        if (r) renderPainelResumo(r);
    }
});

// [CÓDIGO INSERIDO] - Navega para o próximo (1) ou anterior (-1) resumo da lista filtrada
function navegarResumoTeclado(direcao) {
    const lista = obterResumosFiltradosOrdenados();
    if (!lista.length) return;

    const idxAtual = lista.findIndex(r => String(r.id) === String(resumoAtivoId));
    if (idxAtual === -1) {
        abrirResumo(lista[0].id);
        return;
    }

    const novoIdx = idxAtual + direcao;
    if (novoIdx >= 0 && novoIdx < lista.length) {
        abrirResumo(lista[novoIdx].id);
    }
}

// [CÓDIGO INSERIDO] - Atalhos de teclado: Esc sai da tela cheia e setas trocam de resumo
document.addEventListener("keydown", (e) => {
    const modoLeitura = el("res-modo-leitura");
    if (!modoLeitura || modoLeitura.offsetParent === null) return;

    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable) {
        return;
    }

    if (e.key === "Escape" && resTelaCheia) {
        e.preventDefault();
        toggleTelaCheiaResumo(false);
        return;
    }

    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        navegarResumoTeclado(1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        navegarResumoTeclado(-1);
    }
});