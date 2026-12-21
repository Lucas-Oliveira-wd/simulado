// [CÓDIGO INSERIDO] - Módulo dedicado de Resumos (Barra Lateral, Ordenamento, Leituras e Níveis)
let resumosDb = [];
let resumoAtivoId = null;
let resumoNivelAtivo = 3; // 1 = Tópicos principais | 2 = Subtópicos | 3 = Completo
let resumoExpandido = true;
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
    el("res-contador-lista").innerText = `${lista.length} resumo(s)`;

    if (lista.length === 0) {
        container.innerHTML = `<div style="color:#888; font-size:0.85rem; padding:10px;">Nenhum resumo encontrado.</div>`;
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
                <div style="font-size:0.75rem; color:#888; margin-top:2px;">
                    👁️ ${r.leituras || 0} • ${r.data_criacao || "-"}
                </div>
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

function renderPainelResumo(r) {
    const painel = el("res-painel-leitura");
    if (!painel) return;

    painel.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; border-bottom:1px solid #eee; padding-bottom:12px; margin-bottom:15px;">
            <div>
                <div style="font-size:0.82rem; color:var(--purple); font-weight:bold;">
                    ${r.disciplina || "Geral"} › ${r.assunto || "Sem Assunto"}
                </div>
                <h3 style="margin:6px 0 4px;">${renderMarkup(r.frente)}</h3>
                <div style="font-size:0.8rem; color:#777;">
                    ID #${r.id} • Criado em ${r.data_criacao || "-"} • <span id="res-badge-leituras">👁️ ${r.leituras || 0} leitura(s)</span>
                </div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button class="btn-padrao" onclick="alternarExpansaoResumo()">${resumoExpandido ? "🔽 Recolher" : "🔼 Expandir"}</button>
                <button class="btn-padrao" onclick="editarResumo('${r.id}')">✏️ Editar</button>
                <button class="btn-padrao" style="background:#e74c3c; color:white;" onclick="excluirResumo('${r.id}')">🗑️</button>
            </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px; flex-wrap:wrap; gap:8px;">
            <div class="res-niveis-bar">
                <span style="font-size:0.82rem; color:#777;">Nível de detalhe:</span>
                <button class="btn-nivel ${resumoNivelAtivo === 1 ? 'ativo' : ''}" onclick="setNivelResumo(1)">Nível 1 (Tópicos)</button>
                <button class="btn-nivel ${resumoNivelAtivo === 2 ? 'ativo' : ''}" onclick="setNivelResumo(2)">Nível 2 (Subtópicos)</button>
                <button class="btn-nivel ${resumoNivelAtivo === 3 ? 'ativo' : ''}" onclick="setNivelResumo(3)">Nível 3 (Completo)</button>
            </div>
        </div>

        <div id="res-corpo-conteudo" class="res-corpo nivel-${resumoNivelAtivo}" style="display:${resumoExpandido ? 'block' : 'none'}; line-height:1.65;">
            ${renderMarkup(r.verso)}
        </div>
    `;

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
    el("res-painel-leitura").innerHTML = `<div style="text-align:center; color:#888; padding:60px 20px;">Resumo excluído. Selecione outro na barra lateral.</div>`;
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

