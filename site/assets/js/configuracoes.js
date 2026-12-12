// [CÓDIGO INSERIDO] - Módulo de Configurações (Editais, Escopo e Taxonomia Pai/Filho)
let cfgEditais = [];
let cfgDisciplinas = [];
let cfgAssuntos = [];
let cfgAssuntosDoEdital = [];

async function initConfiguracoes() {
    showLoader("Carregando configurações...");
    try {
        const [rEd, rDisc, rAss] = await Promise.all([
            fetch(`${API}/editais`),
            fetch(`${API}/disciplinas`),
            fetch(`${API}/assuntos`)
        ]);
        cfgEditais = await rEd.json();
        cfgDisciplinas = await rDisc.json();
        cfgAssuntos = await rAss.json();

        renderSelectEditais();
        renderListaDisciplinas();
        renderChecksDisciplinasAssunto();
        renderSelectAssuntoPai();
        renderListaAssuntos();
        await carregarEscopoEditalSelecionado();
    } catch (e) {
        console.error(e);
        alert("Erro ao carregar configurações.");
    } finally {
        hideLoader();
    }
}

function alternarSubAbaConfig(aba) {
    el("cfg-painel-editais").style.display = aba === "editais" ? "block" : "none";
    el("cfg-painel-taxonomia").style.display = aba === "taxonomia" ? "block" : "none";
    el("btn-cfg-editais").classList.toggle("active", aba === "editais");
    el("btn-cfg-taxonomia").classList.toggle("active", aba === "taxonomia");
}

// --- EDITAIS ---
function renderSelectEditais() {
    const sel = el("cfg-select-edital");
    const selClone = el("cfg-novo-edital-clone");
    sel.innerHTML = `<option value="">-- Todos os Editais (Acervo Completo) --</option>`;
    selClone.innerHTML = `<option value="">Começar vazio...</option>`;

    cfgEditais.forEach(ed => {
        const selected = String(window.editalAtivoId) === String(ed.id) ? "selected" : "";
        sel.innerHTML += `<option value="${ed.id}" ${selected}>${ed.nome} (${ed.banca_padrao || "Sem banca"})</option>`;
        selClone.innerHTML += `<option value="${ed.id}">Clonar assuntos de: ${ed.nome}</option>`;
    });

    sel.onchange = carregarEscopoEditalSelecionado;
}

async function aplicarEditalAtivo() {
    const editalId = el("cfg-select-edital").value;
    window.editalAtivoId = editalId;
    localStorage.setItem("editalAtivoId", editalId);

    if (editalId) {
        await fetch(`${API}/editais/${editalId}/ativar`, { method: "PUT" });
    }

    showLoader("Aplicando edital...");
    await init();
    hideLoader();
    alert("Edital aplicado com sucesso!");
}

async function criarNovoEdital() {
    const nome = el("cfg-novo-edital-nome").value.trim();
    const titulo_sistema = el("cfg-novo-edital-titulo").value.trim();
    const banca_padrao = el("cfg-novo-edital-banca").value.trim();
    const clonar_de_id = el("cfg-novo-edital-clone").value;

    if (!nome) return alert("Informe o nome do edital.");

    const res = await fetch(`${API}/editais`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome, titulo_sistema, banca_padrao, clonar_de_id })
    });

    if (res.ok) {
        el("cfg-novo-edital-nome").value = "";
        el("cfg-novo-edital-titulo").value = "";
        el("cfg-novo-edital-banca").value = "";
        await initConfiguracoes();
        alert("Edital criado!");
    } else {
        const err = await res.json();
        alert("Erro: " + (err.erro || "Falha ao criar edital"));
    }
}

async function carregarEscopoEditalSelecionado() {
    const editalId = el("cfg-select-edital").value;

    // [CÓDIGO INSERIDO] - Chama a função para preencher/ocultar o painel de customização
    preencherCustomizacaoEdital(editalId);

    if (!editalId) {
        cfgAssuntosDoEdital = [];
        el("cfg-lista-escopo").innerHTML = "<p style='color:#777'>Selecione um edital acima para editar o escopo de disciplinas e assuntos.</p>";
        return;
    }
    const res = await fetch(`${API}/editais/${editalId}/assuntos`);
    cfgAssuntosDoEdital = await res.json();
    renderEscopoEdital();
}

// [CÓDIGO INSERIDO] - Preenche o painel de customização visual ao trocar o edital no select
function preencherCustomizacaoEdital(editalId) {
    const card = el("cfg-card-custom-edital");
    if (!card) return;
    const ed = cfgEditais.find(x => String(x.id) === String(editalId));
    if (!ed) {
        card.style.display = "none";
        return;
    }
    card.style.display = "block";
    el("cfg-edit-titulo").value = ed.titulo_sistema || ed.nome || "";
    el("cfg-edit-banca").value = ed.banca_padrao || "";
    el("cfg-edit-cor1").value = ed.cor_primaria || "#006837";
    el("cfg-edit-cor2").value = ed.cor_destaque || "#f39c12";
}

async function salvarCustomizacaoEdital() {
    const editalId = el("cfg-select-edital").value;
    if (!editalId) return;
    const res = await fetch(`${API}/editais/${editalId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            titulo_sistema: el("cfg-edit-titulo").value,
            banca_padrao: el("cfg-edit-banca").value,
            cor_primaria: el("cfg-edit-cor1").value,
            cor_destaque: el("cfg-edit-cor2").value
        })
    });
    if (res.ok) {
        await initConfiguracoes();
        if (String(window.editalAtivoId) === String(editalId)) await init();
        alert("Customização guardada!");
    }
}

function renderEscopoEdital() {
    const editalId = el("cfg-select-edital").value;
    const container = el("cfg-lista-escopo");
    if (!editalId) return;

    const termo = normStr(el("cfg-busca-escopo").value);
    const ativosSet = new Set(cfgAssuntosDoEdital.map(x => `${normStr(x.disciplina)}||${normStr(x.assunto)}`));

    // Agrupa assuntos por disciplina
    const mapa = {};
    cfgAssuntos.forEach(a => {
        const discs = a.disciplinas_nomes ? a.disciplinas_nomes.split(",").map(s => s.trim()).filter(Boolean) : ["Sem Disciplina"];
        discs.forEach(d => {
            if (termo && !normStr(d).includes(termo) && !normStr(a.nome).includes(termo)) return;
            if (!mapa[d]) mapa[d] = [];
            mapa[d].push(a.nome);
        });
    });

    const disciplinasOrdenadas = Object.keys(mapa).sort((a, b) => a.localeCompare(b));
    if (disciplinasOrdenadas.length === 0) {
        container.innerHTML = "<p style='color:#777'>Nenhum assunto encontrado.</p>";
        return;
    }

    let html = "";
    disciplinasOrdenadas.forEach(disc => {
        html += `<div style="margin-bottom:12px; padding-bottom:8px; border-bottom:1px solid #eee;">
            <strong style="color:var(--primary); display:block; margin-bottom:6px;">${disc}</strong>
            <div style="display:flex; flex-wrap:wrap; gap:8px;">`;
        mapa[disc].sort((a, b) => a.localeCompare(b)).forEach(ass => {
            const checked = ativosSet.has(`${normStr(disc)}||${normStr(ass)}`) ? "checked" : "";
            html += `
                <label style="display:inline-flex; align-items:center; gap:5px; padding:4px 8px; border:1px solid #ddd; border-radius:4px; font-size:0.85rem; cursor:pointer;">
                    <input type="checkbox" ${checked} onchange="toggleAssuntoEdital('${editalId}', this.checked, ${JSON.stringify(disc).replace(/"/g, '&quot;')}, ${JSON.stringify(ass).replace(/"/g, '&quot;')})">
                    <span>${ass}</span>
                </label>`;
        });
        html += `</div></div>`;
    });
    container.innerHTML = html;
}

async function toggleAssuntoEdital(editalId, marcar, disciplina, assunto) {
    const res = await fetch(`${API}/editais/${editalId}/assuntos`, {
        method: marcar ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ disciplina, assunto })
    });
    if (res.ok) {
        if (String(window.editalAtivoId) === String(editalId)) {
            notificarAlteracaoBanco();
        }
    }
}

// --- TAXONOMIA: DISCIPLINAS ---
function renderListaDisciplinas() {
    const div = el("cfg-lista-disciplinas");
    div.innerHTML = cfgDisciplinas.map(d => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 8px; border-bottom:1px solid #eee;">
            <span>${d.nome}</span>
            <div style="display:flex; gap:5px;">
                <button class="btn-icon" onclick="renomearDisciplina(${d.id}, ${JSON.stringify(d.nome).replace(/"/g, '&quot;')})" title="Renomear">✏️</button>
                <button class="btn-icon" onclick="excluirDisciplina(${d.id})" title="Excluir">🗑️</button>
            </div>
        </div>
    `).join("");
}

async function criarDisciplina() {
    const nome = el("cfg-nova-disciplina").value.trim();
    if (!nome) return;
    const res = await fetch(`${API}/disciplinas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome })
    });
    if (res.ok) {
        el("cfg-nova-disciplina").value = "";
        await initConfiguracoes();
    } else {
        const err = await res.json();
        alert("Erro: " + (err.erro || "Falha ao criar"));
    }
}

async function renomearDisciplina(id, nomeAtual) {
    const novo = prompt("Novo nome da disciplina:", nomeAtual);
    if (!novo || !novo.trim()) return;
    const res = await fetch(`${API}/disciplinas/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: novo.trim() })
    });
    if (res.ok) {
        await initConfiguracoes();
        notificarAlteracaoBanco();
    }
}

async function excluirDisciplina(id) {
    if (!confirm("Excluir esta disciplina? Os assuntos continuarão existindo, apenas perderão o vínculo com ela.")) return;
    const res = await fetch(`${API}/disciplinas/${id}`, { method: "DELETE" });
    if (res.ok) {
        await initConfiguracoes();
        notificarAlteracaoBanco();
    }
}

// --- TAXONOMIA: ASSUNTOS (PAI/FILHO E VÍNCULOS) ---
function renderChecksDisciplinasAssunto(selecionados = []) {
    const setSel = new Set(selecionados.map(Number));
    el("cfg-assunto-discs-checks").innerHTML = cfgDisciplinas.map(d => `
        <label style="display:inline-flex; align-items:center; gap:4px; font-size:0.85rem; cursor:pointer;">
            <input type="checkbox" class="chk-cfg-assunto-disc" value="${d.id}" ${setSel.has(d.id) ? "checked" : ""}>
            <span>${d.nome}</span>
        </label>
    `).join("");
}

function renderSelectAssuntoPai(ignorarId = null) {
    const sel = el("cfg-assunto-pai");
    sel.innerHTML = `<option value="">-- Sem Assunto Pai (Raiz) --</option>`;
    cfgAssuntos
        .filter(a => String(a.id) !== String(ignorarId))
        .forEach(a => {
            sel.innerHTML += `<option value="${a.id}">${a.nome}</option>`;
        });
}

function limparFormAssunto() {
    el("cfg-assunto-id").value = "";
    el("cfg-assunto-nome").value = "";
    renderSelectAssuntoPai(null);
    el("cfg-assunto-pai").value = "";
    renderChecksDisciplinasAssunto([]);
    el("btn-salvar-assunto").innerText = "Salvar Assunto";
}

function editarAssunto(id) {
    const a = cfgAssuntos.find(x => x.id === id);
    if (!a) return;
    el("cfg-assunto-id").value = a.id;
    el("cfg-assunto-nome").value = a.nome;
    renderSelectAssuntoPai(a.id);
    el("cfg-assunto-pai").value = a.parent_id || "";
    renderChecksDisciplinasAssunto(a.disciplinas_ids || []);
    el("btn-salvar-assunto").innerText = "Atualizar Assunto";
}

async function salvarAssunto() {
    const id = el("cfg-assunto-id").value;
    const nome = el("cfg-assunto-nome").value.trim();
    const parent_id = el("cfg-assunto-pai").value || null;
    const disciplinas_ids = Array.from(document.querySelectorAll(".chk-cfg-assunto-disc:checked")).map(c => Number(c.value));

    if (!nome) return alert("Informe o nome do assunto.");

    const url = id ? `${API}/assuntos/${id}` : `${API}/assuntos`;
    const method = id ? "PUT" : "POST";

    const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome, parent_id, disciplinas_ids })
    });

    if (res.ok) {
        limparFormAssunto();
        await initConfiguracoes();
        notificarAlteracaoBanco();
    } else {
        const err = await res.json();
        alert("Erro: " + (err.erro || "Falha ao salvar assunto"));
    }
}

async function excluirAssunto(id) {
    if (!confirm("Excluir este assunto? Subassuntos dele passarão a ser raiz.")) return;
    const res = await fetch(`${API}/assuntos/${id}`, { method: "DELETE" });
    if (res.ok) {
        await initConfiguracoes();
        notificarAlteracaoBanco();
    }
}

function renderListaAssuntos() {
    const termo = normStr(el("cfg-busca-assunto").value);
    const mapaPorId = Object.fromEntries(cfgAssuntos.map(a => [a.id, a]));
    const filtrados = cfgAssuntos.filter(a =>
        !termo || normStr(a.nome).includes(termo) || normStr(a.disciplinas_nomes).includes(termo)
    );

    el("cfg-lista-assuntos").innerHTML = filtrados.map(a => {
        const nomePai = a.parent_id && mapaPorId[a.parent_id] ? `<span style="color:var(--purple); font-size:0.8rem;">↳ filho de: <b>${mapaPorId[a.parent_id].nome}</b></span>` : "";
        return `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:8px; border-bottom:1px solid #eee;">
                <div>
                    <strong>${a.nome}</strong> ${nomePai}
                    <div style="font-size:0.8rem; color:#666;">${a.disciplinas_nomes || "Sem disciplina vinculada"}</div>
                </div>
                <div style="display:flex; gap:5px;">
                    <button class="btn-icon" onclick="editarAssunto(${a.id})" title="Editar / Agrupar">✏️</button>
                    <button class="btn-icon" onclick="excluirAssunto(${a.id})" title="Excluir">🗑️</button>
                </div>
            </div>
        `;
    }).join("");
}