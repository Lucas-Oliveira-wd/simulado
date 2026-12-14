window.flashIdx = 0;
// [CÓDIGO INSERIDO] - Guarda o ID do edital ativo (vazio = Todos os Editais)
window.editalAtivoId = localStorage.getItem("editalAtivoId") || "";
// [CÓDIGO INSERIDO] - Cache completo de assuntos (com parent_id) e estado das tags selecionadas
window.todosAssuntosDb = [];
window.tagState = { cad: [], edit: [], fc: [] };

window.API = "http://127.0.0.1:5000";

window.el = id => document.getElementById(id);

window.db = [];
window.opcoes = {};
window.flashDb = [];
window.flashPool = [];
window.flashIdx = 0;

let checkDupTimeout = null;
let sessao = { pool: [], idx: 0, acertos: 0, modo: '', timer: null, tempo: 0 };
let foco = null, ordCol = { c: null, d: 'asc' };

const header = el("main-header");
let headerOffset = 0;

const fmtListUlt = (type) => { if (foco) fmtList(foco, type); };

const nav = n => {
    document.querySelectorAll('.secao').forEach(s => s.style.display = 'none');
    el(`secao-${n}`).style.display = 'block';
    document.querySelectorAll('nav button').forEach(b => b.classList.remove('ativa'));
    if(el(`nav-${n}`)) el(`nav-${n}`).classList.add('ativa');

    if (n === 'banco') carrTab();
    if (n === 'caderno') carregarCaderno();
    if (n === 'estatisticas') {
        graf();
        renderizarHistoricoStats()
    } 
    if (n === 'flashcards') initFC();
    if (n === 'plano' && typeof initPlanoEstudos === 'function') initPlanoEstudos();
    // [CÓDIGO INSERIDO] - Inicializa a aba de Configurações
    if (n === 'configuracoes' && typeof initConfiguracoes === 'function') initConfiguracoes();
    el("floating-toolbar").style.display = "none";
    window.scrollTo(0, 0);
};

const showLoader = (txt) => { el("loader-msg").innerText = txt; el("loader-overlay").style.display = "flex"; }
const hideLoader = () => { el("loader-overlay").style.display = "none"; }

// [CÓDIGO MODIFICADO] - Aplica formatação visual no editor rico ou tags em inputs simples
const fmt = (elem, t) => {
    let c = typeof elem === 'string' ? el(elem) : elem;
    if (!c) return;

    if (c.classList && c.classList.contains('rich-editor-box')) {
        c.focus();
        const mapaCmd = { b: 'bold', i: 'italic', u: 'underline', sub: 'subscript', sup: 'superscript' };
        if (mapaCmd[t]) {
            document.execCommand(mapaCmd[t], false, null);
        } else if (t === 'mark') {
            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
                document.execCommand('insertHTML', false, `<mark>${sel.toString()}</mark>`);
            }
        }
        sincronizarEditorParaTextarea(c);
        return;
    }

    let s = c.selectionStart, e = c.selectionEnd;
    c.value = c.value.substring(0, s) + `<${t}>` + c.value.substring(s, e) + `</${t}>` + c.value.substring(e);
};

const fmtUlt = (t) => { if (foco) fmt(foco, t); };

// Função auxiliar para normalizar textos e ignorar maiúsculas/minúsculas/espaços
const normStr = (str) => String(str || "").trim().toLowerCase();



function showToolbar(elem) {
    foco = elem; const tb = el('floating-toolbar');
    const rect = elem.getBoundingClientRect();
    const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
    const scrollLeft = window.pageXOffset || document.documentElement.scrollLeft;
    tb.style.top = (rect.top + scrollTop - 40) + 'px';
    tb.style.left = (rect.left + scrollLeft) + 'px';
    tb.style.display = 'flex';
}

// [CÓDIGO MODIFICADO] - Mantém a toolbar aberta ao clicar dentro do editor rico
document.addEventListener('click', function (e) {
    if (!e.target.closest('input') && !e.target.closest('textarea') && !e.target.closest('.rich-editor-box') && !e.target.closest('.floating-toolbar')) {
        el('floating-toolbar').style.display = 'none';
    }
});

// Função do Tema Escuro
function toggleTema() {
    document.body.classList.toggle("dark-mode");
    localStorage.setItem("temaEscuro", document.body.classList.contains("dark-mode"));
}
// Carregar preferência ao iniciar
if (localStorage.getItem("temaEscuro") === "true") document.body.classList.add("dark-mode");



async function init() {
    try {
        // [CÓDIGO INSERIDO] - Carrega editais e atualiza título do sistema conforme o edital ativo
        const rEd = await fetch(`${API}/editais`);
        window.editaisDb = await rEd.json();
        if (localStorage.getItem("editalAtivoId") === null) {
            const ativo = window.editaisDb.find(e => e.ativo === 1);
            window.editalAtivoId = ativo ? String(ativo.id) : "";
        }
        const edAtual = window.editaisDb.find(e => String(e.id) === String(window.editalAtivoId));
        if (el("titulo-sistema-header")) {
            el("titulo-sistema-header").innerText = edAtual ? (edAtual.titulo_sistema || edAtual.nome) : "Todos os Editais";
        }
        // [CÓDIGO INSERIDO] - Aplica cores personalizadas e banca padrão do edital ativo
        if (edAtual) {
            document.documentElement.style.setProperty("--primary", edAtual.cor_primaria || "#006837");
            document.documentElement.style.setProperty("--acc", edAtual.cor_destaque || "#f39c12");
            if (el("cad-banca") && !el("cad-banca").value && edAtual.banca_padrao) {
                el("cad-banca").value = edAtual.banca_padrao;
            }
            if (el("imp-global-banca") && !el("imp-global-banca").value && edAtual.banca_padrao) {
                el("imp-global-banca").value = edAtual.banca_padrao;
            }
        }
        const qsEdital = window.editalAtivoId ? `?edital_id=${window.editalAtivoId}` : "";

        // [CÓDIGO MODIFICADO] - Carrega também /config na inicialização para disponibilizar window.configPlano
        let [r1, r2, r3, r4, r5] = await Promise.all([
            fetch(`${API}/questoes${qsEdital}`),
            fetch(`${API}/opcoes-dinamicas${qsEdital}`),
            fetch(`${API}/flashcards${qsEdital}`),
            fetch(`${API}/assuntos`),
            fetch(`${API}/config`)
        ]);
        db = await r1.json();
        opcoes = await r2.json();
        flashDb = await r3.json();
        window.todosAssuntosDb = await r4.json();
        // [CÓDIGO INSERIDO] - Popula as preferências do plano de estudos globalmente
        const cfgGeral = await r5.json();
        window.configPlano = {
            rotina_24h: false,
            incluir_assuntos: false,
            separar_teoria_questoes: false,
            preferencia_tq: "seguida",
            intervalo_min_valor: 24,
            intervalo_min_unidade: "horas",
            pomodoro_ativo: false,
            pomodoro_estudo: 50,
            pomodoro_pausa: 10,
            ...(cfgGeral.plano_opcoes || {})
        };


        popSelGeral();
        altTipo('cad');

        if (typeof initPraticarFiltros === 'function') {
            initPraticarFiltros();
        }

        // [CÓDIGO INSERIDO] - Carrega os perfis salvos de extração de PDF
        if (typeof carregarPerfisPDF === 'function') {
            carregarPerfisPDF();
        }

        if (el('secao-banco').style.display === 'block') carrTab();
        if (el('fc-modo-gerenciar').style.display === 'block') renderListaFC();

    } catch (e) { console.error(e); alert("Erro ao carregar dados."); }

    await carregarListaTextos();
}

function pop(elAlvo, arr, def, usarDatalist = false) {
    if (!elAlvo) return;
    let html = def && !usarDatalist ? `<option value="">${def}</option>` : "";
    if (arr && arr.length > 0) {
        arr.forEach(x => html += `<option value="${x}">${usarDatalist ? '' : x}</option>`);
    }
    elAlvo.innerHTML = html;
}

function popSelGeral() {
    pop(el("lista-bancas"), opcoes.bancas, "", true);
    pop(el("lista-instituicoes"), opcoes.instituicoes, "", true);
    pop(el("lista-disciplinas"), opcoes.disciplinas, "", true);
    ['busca', 'prat', 'prova', 'fc-estudo'].forEach(p => {
        if (el(`${p}-banca`)) pop(el(`${p}-banca`), opcoes.bancas, "Todas as Bancas");
        if (el(`${p}-instituicao`)) pop(el(`${p}-instituicao`), opcoes.instituicoes, "Instituição...");
        let idDisc = (p === 'fc-estudo') ? 'fc-estudo-disc' : `${p}-disciplina`;
        if (el(idDisc)) pop(el(idDisc), opcoes.disciplinas, "Disciplina...");
    });
    // [CÓDIGO INSERIDO] - Inicializa a árvore de assuntos do Banco já com todas as disciplinas
    carregarAssuntos('busca');
}

// [CÓDIGO INSERIDO] - Monta o rótulo hierárquico "Pai > Filho"
function labelAssuntoHierarquia(assuntoObj) {
    if (!assuntoObj || !assuntoObj.parent_id) return assuntoObj ? assuntoObj.nome : "";
    const pai = window.todosAssuntosDb.find(x => String(x.id) === String(assuntoObj.parent_id));
    return pai ? `${pai.nome} > ${assuntoObj.nome}` : assuntoObj.nome;
}

function carregarAssuntos(prefixo, disciplinaManual = null) {


    let idDisc = (prefixo === 'fc-estudo') ? 'fc-estudo-disc' : `${prefixo}-disciplina`;
    let elDisc = el(idDisc);
    let disc = disciplinaManual || (elDisc ? elDisc.value : "");

    if (['cad', 'imp', 'edit', 'fc'].includes(prefixo)) {
        let listaAss = el("lista-assuntos");
        let html = "";
        if (opcoes.assuntos) {
            let lista = opcoes.assuntos.filter(a => a.disciplina === disc);
            lista.forEach(a => html += `<option value="${a.nome}">`);
        }
        listaAss.innerHTML = html;
    }
    
    // [CÓDIGO EXCLUÍDO]
    // else if (prefixo === 'prat' || prefixo === 'fc-estudo') {
    //     const containerId = prefixo === 'prat' ? "prat-assuntos-filtros" : "fc-assuntos-filtros";
    //     const classCheck = prefixo === 'prat' ? "chk-assunto-filtro" : "chk-fc-assunto-filtro";
    //     renderSeletorArvoreAssuntos(containerId, classCheck, { disciplina: disc, labelBotao: "Filtrar Assuntos" });
    // }

    // [CÓDIGO MODIFICADO] - Inclui o Banco ('busca') no seletor em árvore com recarga automática
    else if (prefixo === 'prat' || prefixo === 'fc-estudo' || prefixo === 'busca') {
        const mapa = {
            'prat':      { id: "prat-assuntos-filtros",  cls: "chk-assunto-filtro",       cb: null },
            'fc-estudo': { id: "fc-assuntos-filtros",    cls: "chk-fc-assunto-filtro",    cb: null },
            'busca':     { id: "busca-assuntos-filtros", cls: "chk-busca-assunto-filtro", cb: () => filtrar() }
        };
        const cfg = mapa[prefixo];
        renderSeletorArvoreAssuntos(cfg.id, cfg.cls, { disciplina: disc, labelBotao: "Filtrar Assuntos", onChange: cfg.cb });
    }

    else {
        let selAss = el(`${prefixo}-assunto`);
        if (!selAss) return;
        let html = '<option value="">Todos Assuntos</option>';
        if (opcoes.assuntos) {
            let lista = opcoes.assuntos.filter(a => a.disciplina === disc);
            lista.forEach(a => html += `<option value="${a.nome}">${a.nome}</option>`);
        }
        selAss.innerHTML = html;
    }
}

// [CÓDIGO INSERIDO] - Gera a lista de checkboxes baseada na disciplina selecionada
function renderizarCheckboxesAssuntos(disc) {
    const container = el("prat-assuntos-filtros"); // Div que deve existir na sua seção-praticar
    if (!container) return;

    container.innerHTML = "";
    if (!disc) {
        container.innerHTML = "<small style='color:var(--sec)'>Selecione uma disciplina para ver os assuntos...</small>";
        return;
    }

    if (opcoes.assuntos) {
        const lista = opcoes.assuntos.filter(a => normStr(a.disciplina) === normStr(disc));
        
        if (lista.length === 0) {
            container.innerHTML = "<small>Nenhum assunto encontrado.</small>";
            return;
        }

        lista.forEach(a => {
            container.innerHTML += `
                <label style="display:flex; gap:8px; margin-bottom:6px; font-size:0.9rem; cursor:pointer; align-items:center;">
                    <input type="checkbox" class="chk-assunto-filtro" value="${a.nome}">
                    <span>${a.nome}</span>
                </label>`;
        });
    }
}



window.onscroll = function () {
    if (window.scrollY > headerOffset) {
    header.classList.add("sticky");
    document.body.classList.add("header-espaco");
    } else {
    header.classList.remove("sticky");
    document.body.classList.remove("header-espaco");
    }
};



// MODIFICADO: Atualização do onload para inicializar as áreas específicas
window.onload = async () => {
    await init();
    // [CÓDIGO INSERIDO] - Converte textareas .input-com-toolbar em editores visuais
    initRichEditors();
    nav('cadastro');
    headerOffset = el('secao-cadastro').offsetTop;
    
    // INSERIDO: Inicialização individual das áreas de importação
    initDragDropUniversal("drop-area-questoes", "imp-file");
    initDragDropUniversal("drop-area-gabarito", "imp-gabarito-file");

    // EXCLUÍDO: setupDragDrop(); 
};

// [CÓDIGO MODIFICADO] - Cria listas visuais no editor rico ou tags <ul>/<ol> em inputs simples
const fmtList = (elem, type) => {
    let c = typeof elem === 'string' ? el(elem) : elem;
    if (!c) return;

    if (c.classList && c.classList.contains('rich-editor-box')) {
        c.focus();
        document.execCommand(type === 'ol' ? 'insertOrderedList' : 'insertUnorderedList', false, null);
        sincronizarEditorParaTextarea(c);
        return;
    }

    let s = c.selectionStart;
    let e = c.selectionEnd;
    let sel = c.value.substring(s, e);
    if (!sel.trim()) return;

    let linhas = sel.split('\n');
    let itensLista = linhas
        .map(linha => {
            let textoLimpo = linha.trim();
            return textoLimpo ? `\t<li>${textoLimpo}</li>` : '';
        })
        .filter(item => item !== '')
        .join('\n');

    let resultado = `<${type}>\n${itensLista}\n</${type}>`;
    c.value = c.value.substring(0, s) + resultado + c.value.substring(e);
};


function atualizarTodosSelectsTexto() {
  const selects = document.querySelectorAll('.sel-texto-apoio');

  // [CÓDIGO INSERIDO] - Monta o HTML das opções uma única vez fora do loop dos selects
  const htmlOpcoes = '<option value="">-- Sem Texto de Apoio --</option>' +
    cacheTextos.map(t => {
      let resumo = t.titulo + " - " + t.conteudo.substring(0, 50).replace(/\n/g, " ") + "...";
      return `<option value="${t.id}">${resumo}</option>`;
    }).join('');

  selects.forEach(sel => {
    const valorAtual = sel.value;
    // [CÓDIGO EXCLUÍDO]
    // sel.innerHTML = '<option value="">-- Sem Texto de Apoio --</option>';
    // cacheTextos.forEach(t => {
    //   let resumo = t.titulo + " - " + t.conteudo.substring(0, 50).replace(/\n/g, " ") + "...";
    //   sel.innerHTML += `<option value="${t.id}">${resumo}</option>`;
    // });

    // [CÓDIGO MODIFICADO] - Atribuição única no DOM
    sel.innerHTML = htmlOpcoes;
    sel.value = valorAtual;
  });
}

// INSERIDO: Função universal para aplicar Drag and Drop em qualquer container e redirecionar para um input específico
function initDragDropUniversal(containerId, inputId) {
    const area = el(containerId);
    const input = el(inputId);
    if (!area || !input) return;

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        area.addEventListener(eventName, e => {
            e.preventDefault();
            e.stopPropagation();
        }, false);
    });

    // Modifica a área visualmente quando o arquivo está sobre ela
    ['dragenter', 'dragover'].forEach(eventName => {
        area.addEventListener(eventName, () => {
            area.style.background = "#e1f5fe"; // Cor de destaque suave
            area.style.borderColor = "var(--primary)";
        }, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        area.addEventListener(eventName, () => {
            area.style.background = "transparent";
            area.style.borderColor = "#ccc";
        }, false);
    });

    // Redireciona o arquivo solto para o input específico
    area.addEventListener('drop', e => {
        const files = e.dataTransfer.files;
        if (files.length > 0) {
            input.files = files;
            // Dispara o evento change caso haja lógica vinculada à seleção manual
            input.dispatchEvent(new Event('change'));
        }
    }, false);
}


// --- LÓGICA DE FORMULÁRIOS E TABELA ---
function altTipo(p) {
  let t = el(`${p}-tipo`).value,
    d = el(`${p}-container-alt`),
    s = el(`${p}-gabarito`);
  s.innerHTML = "";
  if (t === "ME") {
    d.style.display = "block";
    ["A", "B", "C", "D", "E"].forEach(
      (l) => (s.innerHTML += `<option value="${l}">${l}</option>`)
    );
  } else {
    d.style.display = "none";
    s.innerHTML = `<option value="C">Certo</option><option value="E">Errado</option>`;
  }
}



/**
 * Renderiza a lista de textos no corpo da tabela
 * CODIGO INSERIDO
 */
function renderListaTextos() {
    const campoBusca = document.getElementById("busca-texto-banco");
    const tbody = document.getElementById("corpo-tabela-textos");

    if (!campoBusca || !tbody) return;

    // Remove espaços do início/fim da busca para não falhar o filtro
    const busca = campoBusca.value.toLowerCase().trim();
    tbody.innerHTML = "";

    const filtrados = cacheTextos.filter(t => {
        const id = String(t.id || "").toLowerCase();
         
        // [CÓDIGO EXCLUÍDO]
        // const titulo = String(t.titulo || "").toLowerCase();
        // const conteudo = String(t.conteudo || "").toLowerCase();

        // [CÓDIGO MODIFICADO] - Remove tags HTML antes de filtrar textos de apoio
        const titulo = String(t.titulo || "").replace(/<[^>]+>/g, "").toLowerCase();
        const conteudo = String(t.conteudo || "").replace(/<[^>]+>/g, "").toLowerCase();

        return id.includes(busca) || titulo.includes(busca) || conteudo.includes(busca);
    });

    filtrados.forEach(t => {
        const txtConteudo = String(t.conteudo || "");
        const previa = txtConteudo.length > 100 ? txtConteudo.substring(0, 100) + "..." : txtConteudo;
        tbody.innerHTML += `
            <tr style="border-bottom: 1px solid var(--dark-light);">
                <td style="padding: 12px;">${t.id}</td>
                <td style="font-weight: bold;">${t.titulo}</td>
                <td style="font-size: 0.85rem; color: #888;">${previa}</td>
                <td style="text-align: center; white-space: nowrap;">
                    <button class="btn-icon" onclick="abrirModalTexto('${t.id}')" title="Editar">✏️</button>
                    <button class="btn-icon" onclick="excluirTextoApi('${t.id}')" title="Excluir" style="color: var(--red);">🗑️</button>
                </td>
            </tr>
        `;
    });
}



async function excluirTextoApi(id) {
    const vinculadas = db.filter(q => String(q.texto_apoio) === String(id));
    let msg = "Excluir este texto permanentemente?";
    if (vinculadas.length > 0) {
        msg = `Este texto está em ${vinculadas.length} questões. Elas ficarão sem texto. Confirmar exclusão?`;
    }

    if (!confirm(msg)) return;

    try {
        const resp = await fetch(`${API}/textos`, {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: id })
        });

        if (resp.ok) {
            cacheTextos = cacheTextos.filter(x => String(x.id) !== String(id));
            renderListaTextos();
        } else {
            alert("Erro ao excluir do servidor.");
        }
    } catch (e) {
        console.error("Erro:", e);
    }
}



function visualizarQuestaoBanco(id) {
    const q = db.find(x => String(x.id) === String(id));
    if (!q) return alert("Questão não encontrada no banco local.");

    // CODIGO INSERIDO: Busca o texto de apoio se houver vínculo no cache global
    let txtHtml = "";
    if (q.texto_apoio && q.texto_apoio !== "0" && q.texto_apoio !== 0) {
        const textoObj = cacheTextos.find(t => String(t.id) === String(q.texto_apoio));
        if (textoObj) {
            txtHtml = `
                <div class="texto-apoio-box" style="margin-bottom:20px; padding:15px; background:#f4f4f4; border-left:4px solid var(--purple); border-radius:4px;">
                    <h4 style="margin-top:0; color:var(--purple);">${textoObj.titulo}</h4>
                    <div style="font-size:0.95rem; line-height:1.6; white-space: pre-wrap; color:#333;">${textoObj.conteudo}</div>
                </div>
            `;
        }
    }

    let imgHtml = q.imagem 
        ? `<img src="${API}/img/q_img/${q.imagem}" style="max-width:100%; height:auto; margin: 15px 0; border: 1px solid #ccc; display:block;">` 
        : "";

    // CODIGO MODIFICADO: Verificação de tipo de questão (ME ou CE)
    let altsHtml = "";
    if (q.tipo === "ME") {
        ["a", "b", "c", "d", "e"].forEach(l => {
            if (q[`alt_${l}`]) {
                const destaque = q.gabarito.toUpperCase() === l.toUpperCase() ? "color: var(--green); font-weight: bold;" : "";
                altsHtml += `<p style="white-space: pre-wrap; ${destaque}"><strong>${l.toUpperCase()})</strong> ${q['alt_'+l]}</p>`;
            }
        });
    } else {
        // Lógica para Certo/Errado
        const gabExtenso = q.gabarito === "C" ? "Certo" : "Errado";
        altsHtml = `<p style="color: var(--green); font-weight: bold;">Gabarito: ${gabExtenso}</p>`;
    }

    if (!el("modal-visualizacao-real")) {
        const m = document.createElement("div");
        m.id = "modal-visualizacao-real";
        m.className = "modal-overlay";
        m.innerHTML = `<div class="modal-content" style="max-width:800px; max-height:90vh; overflow-y:auto;">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #ddd; padding-bottom:10px; margin-bottom:15px;">
                <h3 style="margin:0">Visualização Banco (ID: <span id="visualiza-id-title"></span>)</h3>
                <button onclick="el('modal-visualizacao-real').style.display='none'" class="btn-icon" style="font-size:1.5rem">✖</button>
            </div>
            <div id="conteudo-renderizado"></div>
        </div>`;
        document.body.appendChild(m);
    }

    el("visualiza-id-title").innerText = q.id;

    el("conteudo-renderizado").innerHTML = `
        ${txtHtml}
        <div style="margin-bottom:20px; line-height:1.6; white-space: pre-wrap;">${q.enunciado}</div>
        ${imgHtml}
        <div style="margin-bottom:20px;">${altsHtml}</div>
        <div class="preview-q-comentarios" style="margin-top:20px; padding-top:10px; border-top:1px dashed #ccc;">
            <strong>Comentários:</strong><br>${q.comentarios || "Sem comentários registrados."}
        </div>
    `;
    el("modal-visualizacao-real").style.display = "flex";
    renderizarMath();
}




function repararTextoSmart(idElemento = null) {

  let textarea = (typeof foco !== 'undefined' && foco) ? foco : document.activeElement;

  if (typeof idElemento !== 'undefined' && idElemento) {
      textarea = document.getElementById(idElemento);
  }

  // Validação: Se não for um textarea ou input de texto, para aqui
  if (!textarea || (textarea.tagName !== 'TEXTAREA' && textarea.type !== 'text')) {
      console.warn("Nenhum campo de texto selecionado para reparo. Clique dentro do campo antes de apertar o botão.");
      return;
  }

  // 2. Verifica Seleção
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const temSelecao = start !== end;

  // Define qual texto processar (Seleção ou Tudo)
  let textoOriginal = temSelecao ? textarea.value.substring(start, end) : textarea.value;

  let linhas = textoOriginal.split('\n');
  let resultado = [];
  
  for (let i = 0; i < linhas.length; i++) {
      let atual = linhas[i].trim();
      
      // Se for a última linha, salva e encerra
      if (i === linhas.length - 1) {
          if (atual) resultado.push(atual);
          break;
      }

      let proxima = linhas[i+1].trim();

      // Linha vazia = parágrafo manual intencional
      if (!atual) {
          resultado.push(""); 
          continue;
      }

      // --- LÓGICA DE DETECÇÃO ---
      // 1. Termina com pontuação forte? (. : ? ! ;)
      const pontuacaoFinal = /[.:?!;]$/.test(atual);
      
      // 2. Próxima linha começa com Maiúscula, Número, Aspas ou Marcador?
      const comecaNovoBloco = /^(?:["'“‘\(\[]*[A-Z0-9]|-[A-Z]|•)/.test(proxima);

      if (pontuacaoFinal && comecaNovoBloco) {
          // Parece um fim de frase real -> Mantém a quebra
          resultado.push(atual); 
      } else {
          // Parece quebra de PDF no meio da frase -> Junta com a próxima
          linhas[i+1] = atual + " " + proxima;
      }
  }

  let textoProcessado = resultado.join('\n');

  // 3. Aplica o resultado
  if (temSelecao) {
      // Reconstrói o valor preservando o que estava antes e depois da seleção
      const antes = textarea.value.substring(0, start);
      const depois = textarea.value.substring(end);
      textarea.value = antes + textoProcessado + depois;

      // (Opcional) Mantém a seleção no texto novo para facilitar ajustes
      textarea.selectionStart = start;
      textarea.selectionEnd = start + textoProcessado.length;
  } else {
      textarea.value = textoProcessado;
  }
  
  // Dispara evento de input para salvar alterações
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
};

document.addEventListener('DOMContentLoaded', () => {
    // Busca os elementos diretamente pelas tags e classes que você já tem
    const hamburger = document.querySelector('.hamburger');
    const navMenu = document.querySelector('#main-header nav');

    if (hamburger && navMenu) {
        // Evento de clique no botão hambúrguer / X
        hamburger.addEventListener('click', () => {
            hamburger.classList.toggle('active');
            navMenu.classList.toggle('active');
        });

        // Evento para fechar o menu lateral ao clicar em um botão
        const navButtons = navMenu.querySelectorAll('button');
        navButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                hamburger.classList.remove('active');
                navMenu.classList.remove('active');
            });
        });
    }
});

// core.js

/**
 * Transforma um container em um seletor de checkboxes múltiplo com busca.
 * @param {string} containerId - ID do elemento pai.
 * @param {Array} lista - Array de strings ou objetos.
 * @param {string} classCheck - Classe para identificar os checkboxes depois.
 * * @param {string} labelBotao - Texto que aparecerá no botão (VALOR PADRÃO ADICIONADO)
 */
function renderSeletorMultiplo(containerId, lista, classCheck, labelBotao = "Selecionar...") {
    const container = el(containerId);
    if (!container || !lista) return;

    // Estilização do container pai para permitir posicionamento absoluto do filho
    container.style.position = "relative";

    // Criar cabeçalho com Busca e "Selecionar Todos"
    container.innerHTML = `
        <button type="button" class="btn-dropdown-multi" onclick="toggleDropdownMulti('${containerId}')" 
                style="width:100%; display:flex; justify-content:space-between; align-items:center;">
            <span>${labelBotao}</span>
            <span class="seta-drop">▼</span>
        </button>

        <div class="multi-select-floating" id="drop-${containerId}" style="display:none;">
            <div class="multi-select-header">
                <input type="text" placeholder="Buscar..." oninput="filtrarCheckbox(this, '${containerId}')">
                <label>
                    <input type="checkbox" class="chk-input-reset" onchange="toggleTodosCheckboxes(this, '${containerId}')"> Todos
                </label>
            </div>
            <div class="multi-select-list">
                ${lista.map(item => `
                    <label class="chk-item-label">
                        <input type="checkbox" class="${classCheck} chk-input-reset" value="${item}">
                        <span>${item}</span>
                    </label>
                `).join('')}
            </div>
        </div>
    `;
}

// Função para abrir/fechar
function toggleDropdownMulti(id) {
    const drop = el(`drop-${id}`);
    const isVisible = drop.style.display === "block";
    
    // Fecha todos os outros abertos antes de abrir este
    document.querySelectorAll('.multi-select-floating').forEach(d =>{
        d.style.display = 'none'// [CÓDIGO INSERIDO] Remove o z-index do pai para não conflitar
        if(d.parentElement) d.parentElement.style.zIndex = "auto";
    });
    
    if (!isVisible) {
        drop.style.display = "block";
        // [CÓDIGO INSERIDO] Eleva o container pai imediato para garantir o topo
        drop.parentElement.style.zIndex = "1001"; 
    }
}

// Fechar ao clicar fora
document.addEventListener('click', (e) => {
    if (!e.target.closest('.secao')) return; // ignore fora da área útil
    if (!e.target.closest('.multi-select-floating') && !e.target.closest('.btn-dropdown-multi')) {
        document.querySelectorAll('.multi-select-floating').forEach(d => d.style.display = 'none');
    }
});

// Auxiliar: Filtro em tempo real
function filtrarCheckbox(input, containerId) {
    const termo = normStr(input.value);
    const labels = el(containerId).querySelectorAll('.chk-item-label');
    labels.forEach(lbl => {
        const txt = normStr(lbl.innerText);
        lbl.style.display = txt.includes(termo) ? 'flex' : 'none';
    });
}

// Auxiliar: Toggle Global
function toggleTodosCheckboxes(master, containerId) {
    const checkboxes = el(containerId).querySelectorAll('.multi-select-list input[type="checkbox"]');
    checkboxes.forEach(chk => {
        if (chk.parentElement.style.display !== 'none') {
            chk.checked = master.checked;
        }
    });
}

// INSERIDO: Configuração global do MathJax
window.MathJax = {
    tex: {
        inlineMath: [['$', '$'], ['\\(', '\\)']],
        displayMath: [['$$', '$$'], ['\\[', '\\]']],
        processEscapes: true
    },
    options: {
        skipHtmlTags: ['script', 'noscript', 'style', 'textarea', 'pre']
    }
};

// CÓDIGO INSERIDO
function renderizarMath() {
    console.log("=== INICIANDO CHAMADA DO MATHJAX ===");
    console.log("1. Configuração atual em window.MathJax:", window.MathJax);

    if (typeof MathJax !== 'undefined' && MathJax.typesetPromise) {
        // Limpa o estado dos elementos na página para forçar reavaliação
        MathJax.typesetClear();
        
        // Limpa contadores e referências do MathJax
        if (MathJax.texReset) {
            MathJax.texReset();
        }

        const containerEnunciado = document.querySelector(".enunciado");
        if (containerEnunciado) {
            console.log("2. HTML do container do enunciado ANTES do MathJax:", containerEnunciado.innerHTML);
        }
        
        // Dispara a conversão de forma assíncrona
        MathJax.typesetPromise().then(() => {
            console.log("3. MathJax concluiu o processamento sem erros.");
            const containerEnunciadoApos = document.querySelector(".enunciado");
            if (containerEnunciadoApos) {
                console.log("4. HTML do container do enunciado APÓS o MathJax:", containerEnunciadoApos.innerHTML);
            }
            console.log("======================================");
        }).catch(function (err) {
            console.error('Erro ao renderizar Math:', err);
        });
    } else {
        console.log("Atenção: MathJax não encontrado no momento da chamada. Tentando novamente em 500ms...");
        // Se a biblioteca MathJax ainda estiver carregando via async, tenta novamente em 500ms
        setTimeout(renderizarMath, 500);
    }
}

function renderMarkup(str) {
    if (!str) return "";

    console.log("--- DIAGNÓSTICO RENDER MARKUP ---");
    console.log("String original recebida:", str);

    // [CÓDIGO MODIFICADO] - Proteção via classe ignorada
    // Envolve os cifrões de moeda na classe que o MathJax foi instruído a pular
    /* CÓDIGO EXCLUÍDO
    str = str.replace(/R\$/gi, '<span class="mathjax-ignore">R$</span>');
    str = str.replace(/US\$/gi, '<span class="mathjax-ignore">US$</span>');
    */
    
    /* CÓDIGO INSERIDO */
    // Captura o 'R$' padrão e também versões com caracteres Unicode matemáticos (ex: 𝑹$)
    str = str.replace(/(R|r|𝑹|𝒓)\$/g, '<span class="mathjax-ignore">$1$</span>');
    str = str.replace(/US\$/gi, '<span class="mathjax-ignore">US$</span>');
    str = str.replace(/(^|\s)\$(\s?\d)/g, '$1<span class="mathjax-ignore">$</span>$2');
    /* FIM DO CÓDIGO INSERIDO */
    
    // Varredura e Limpeza de Tabelas "Sujas"
    str = str.replace(/<(table|thead|tbody|tfoot|tr|th|td)([^>]*)>/gi, function(match, tag, atributos) {
        let limpo = atributos.replace(/bgcolor=["'][^"']*["']/gi, ""); 
        limpo = limpo.replace(/background-color\s*:[^;'">]*;?/gi, ""); 
        limpo = limpo.replace(/background\s*:\s*(white|#fff|#ffffff)\s*;?/gi, ""); 
        return `<${tag}${limpo}>`;
    });

    // 1. Definição das Tags de Bloco (Sensores de Interrupção)
    const tagsBloco = /<\/?(table|thead|tbody|tr|th|td|ul|ol|li|h[1-6]|hr|div|p|blockquote|small|section|header|footer)[^>]*>/gi;
    
    let resultado = "";
    let emParagrafo = false;
    let nivelNesting = 0;

    // 2. Split mantendo as tags. O segredo está em limpar o array de resíduos vazios.
    const partes = str.split(/(<\/?(?:table|thead|tbody|tr|th|td|ul|ol|li|h[1-6]|hr|div|p|blockquote|small|section|header|footer)[^>]*>)/gi);

    partes.forEach(parte => {
        if (parte === undefined) return;

        // Identifica se a parte atual é uma tag de bloco
        const ehTagBloco = parte.match(tagsBloco);

        if (ehTagBloco) {
            // Se detectou a tag, mata o parágrafo IMEDIATAMENTE (Interrupção Forçada)
            if (emParagrafo) {
                resultado += "</p>";
                emParagrafo = false;
            }

            // Controle de profundidade para não criar <p> dentro de tabelas/listas
            if (parte.startsWith("</")) {
                nivelNesting = Math.max(0, nivelNesting - 1);
            } else if (!parte.match(/<\s*hr[^>]*>/i)) {
                nivelNesting++;
            }
            resultado += parte;
        } else {
            // Lógica de Texto: Só processa se estivermos fora de uma estrutura (Nesting == 0)
            if (nivelNesting > 0) {
                resultado += parte;
            } else {
                // Aqui tratamos os "Alarmes Falsos":
                // Se a parte contém apenas espaços ou quebras de linha, ela NÃO deve abrir um <p>
                let linhas = parte.split("\n");
                
                linhas.forEach(linha => {
                    let conteudoLimpo = linha.trim();
                    
                    if (conteudoLimpo.length > 0) {
                        if (!emParagrafo) {
                            resultado += "<p>";
                            emParagrafo = true;
                        }
                        resultado += linha;
                        /*Fecha o parágrafo ao final de cada linha com conteúdo para garantir a quebra de linha no HTML */
                        resultado += "</p>";
                        emParagrafo = false;
                    };
                });
            }
        }
    });

    if (emParagrafo) resultado += "</p>";

    let retornoFinal = resultado.replace(/<p>\s*<\/p>/gi, "").trim();
    console.log("String de saída do renderMarkup:", retornoFinal);
    console.log("---------------------------------");
    return retornoFinal;
};


// [CÓDIGO INSERIDO] - Lógica de notificação de atualização manual do banco
function notificarAlteracaoBanco() {
    let aviso = document.getElementById("aviso-atualizacao-db");
    
    // Cria o elemento na primeira vez que for chamado
    if (!aviso) {
        aviso = document.createElement("div");
        aviso.id = "aviso-atualizacao-db";
        aviso.style.cssText = "position: fixed; bottom: 30px; right: 30px; background: var(--dark-bg); border: 1px solid var(--primary); padding: 15px 20px; border-radius: 8px; box-shadow: 0 4px 10px rgba(0,0,0,0.3); z-index: 9999; display: flex; align-items: center; gap: 15px;";
        aviso.innerHTML = `
            <span style="color: var(--text); font-size: 0.95rem; font-weight: bold;">O banco de dados foi modificado.</span>
            <button onclick="executarAtualizacaoManual()" class="btn-prim" style="padding: 6px 15px; font-size: 0.85rem; margin: 0;">Atualizar Página</button>
        `;
        document.body.appendChild(aviso);
    }
    
    aviso.style.display = "flex";
};

async function executarAtualizacaoManual() {
    const aviso = document.getElementById("aviso-atualizacao-db");
    if (aviso) aviso.style.display = "none";
    
    showLoader("Sincronizando banco de dados...");
    await init();
    hideLoader();
};

// INSERIDO: Configuração global do MathJax
window.MathJax = {
    tex: {
        inlineMath: [['$', '$'], ['\\(', '\\)']],
        displayMath: [['$$', '$$'], ['\\[', '\\]']],
        processEscapes: true
    },
    options: {
        skipHtmlTags: ['script', 'noscript', 'style', 'textarea', 'pre'],
        ignoreHtmlClass: 'mathjax-ignore' /* CÓDIGO INSERIDO: Instrução para o MathJax pular esta classe */
    }
};

// [CÓDIGO INSERIDO] - Componente reutilizável de Múltiplas Tags (Cadastro, Edição e Flashcards)
function setTags(prefixo, ids = []) {
    window.tagState[prefixo] = [...new Set((ids || []).map(Number).filter(Boolean))];
    renderTags(prefixo);
}

function getTagsIds(prefixo) {
    return window.tagState[prefixo] || [];
}

function removerTag(prefixo, id) {
    window.tagState[prefixo] = (window.tagState[prefixo] || []).filter(x => x !== Number(id));
    renderTags(prefixo);
}

function renderTags(prefixo) {
    const container = el(`${prefixo}-tags-chips`);
    if (!container) return;
    const ids = window.tagState[prefixo] || [];

    if (ids.length === 0) {
        container.innerHTML = `<small style="color:#888;">Nenhuma tag adicionada</small>`;
        return;
    }

    container.innerHTML = ids.map(id => {
        const obj = window.todosAssuntosDb.find(a => a.id === id);
        const label = obj ? labelAssuntoHierarquia(obj) : `ID ${id}`;
        return `
            <span style="display:inline-flex; align-items:center; gap:6px; background:var(--purple); color:#fff; padding:3px 9px; border-radius:14px; font-size:0.8rem;">
                ${label}
                <button type="button" onclick="removerTag('${prefixo}', ${id})" style="background:none; border:none; color:#fff; cursor:pointer; font-weight:bold; padding:0; line-height:1;">×</button>
            </span>`;
    }).join("");
}

async function adicionarTagInput(prefixo) {
    const input = el(`${prefixo}-assunto`);
    if (!input) return;
    const raw = input.value.trim();
    if (!raw) return;

    // Permite digitar múltiplos assuntos separados por vírgula
    const partes = raw.split(",").map(s => s.trim()).filter(Boolean);
    const discInput = el(`${prefixo}-disciplina`);
    const discNome = discInput ? discInput.value.trim() : "";

    for (const nomeDigitado of partes) {
        // Se veio "Pai > Filho", pega o nome do filho
        const nomeLimpo = nomeDigitado.includes(">") ? nomeDigitado.split(">").pop().trim() : nomeDigitado;
        let existente = window.todosAssuntosDb.find(a => normStr(a.nome) === normStr(nomeLimpo));

        if (!existente) {
            // Cria o assunto automaticamente no SQLite e vincula à disciplina se informada
            let disciplinas_ids = [];
            if (discNome) {
                const rD = await fetch(`${API}/disciplinas`);
                const discs = await rD.json();
                const dObj = discs.find(d => normStr(d.nome) === normStr(discNome));
                if (dObj) disciplinas_ids.push(dObj.id);
            }
            const res = await fetch(`${API}/assuntos`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ nome: nomeLimpo, parent_id: null, disciplinas_ids })
            });
            if (res.ok) {
                const novo = await res.json();
                existente = { id: novo.id, nome: nomeLimpo, parent_id: null, disciplinas_ids, disciplinas_nomes: discNome };
                window.todosAssuntosDb.push(existente);
            }
        }

        if (existente && !window.tagState[prefixo].includes(existente.id)) {
            window.tagState[prefixo].push(existente.id);
        }
    }

    input.value = "";
    renderTags(prefixo);
};


// [CÓDIGO INSERIDO] - Motor de Editor Rico (WYSIWYG) e Imagens Inline (Múltiplas Camadas)
(function injetarEstilosRichEditor() {
    if (document.getElementById("style-rich-editor")) return;
    const st = document.createElement("style");
    st.id = "style-rich-editor";
    st.textContent = `
        .rich-editor-box {
            width: 100%;
            min-height: 90px;
            max-height: 450px;
            overflow-y: auto;
            padding: 10px 12px;
            border: 1px solid #ccc;
            border-radius: 5px;
            background: var(--bg-card, #fff);
            color: var(--text, #222);
            line-height: 1.55;
            font-family: inherit;
            font-size: 0.95rem;
            box-sizing: border-box;
            margin-bottom: 10px;
            white-space: pre-wrap;
        }
        .rich-editor-box:focus {
            outline: none;
            border-color: var(--primary, #27ae60);
            box-shadow: 0 0 0 2px rgba(39, 174, 96, 0.15);
        }
        .rich-editor-box img.img-inline {
            max-width: 100%;
            height: auto;
            display: block;
            margin: 10px 0;
            border-radius: 6px;
            border: 1px solid #ddd;
        }
        /* [CÓDIGO INSERIDO] - Versão compacta do editor rico para alternativas */
        .rich-editor-box.alt-rich-box {
            min-height: 38px !important;
            max-height: 220px;
            padding: 6px 10px;
            margin-bottom: 0;
            flex: 1;
        }
        .rich-editor-box.alt-rich-box img.img-inline {
            max-height: 120px;
            width: auto;
            margin: 4px 0;
        }
    `;
    document.head.appendChild(st);
})();

function sincronizarEditorParaTextarea(editorDiv) {
    const ta = editorDiv._linkedTextarea;
    if (!ta) return;
    const htmlLimpo = editorDiv.innerHTML.trim();
    // Usa o setter nativo para evitar loop recursivo
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    nativeSetter.call(ta, htmlLimpo === '<br>' ? '' : htmlLimpo);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
}

function initRichEditors() {
    const textareas = document.querySelectorAll('textarea.input-com-toolbar');
    const nativeDesc = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');

    textareas.forEach(ta => {
        if (ta.dataset.richInit === "1") return;
        ta.dataset.richInit = "1";

        const editor = document.createElement('div');
        editor.className = ta.classList.contains('alt-rich') ? 'rich-editor-box alt-rich-box' : 'rich-editor-box';
        editor.contentEditable = 'true';
        editor.dataset.modoCodigo = '0';
        editor._linkedTextarea = ta;
        ta._linkedEditor = editor;

        // Altura proporcional às rows originais do textarea
        const rows = parseInt(ta.getAttribute('rows') || '4', 10);
        editor.style.minHeight = Math.max(80, Math.min(rows * 22, 320)) + 'px';
        editor.innerHTML = ta.value || '';

        ta.style.display = 'none';
        ta.parentNode.insertBefore(editor, ta.nextSibling);

        editor.addEventListener('focus', () => showToolbar(editor));
        editor.addEventListener('input', () => sincronizarEditorParaTextarea(editor));

        // Colar imagem diretamente com Ctrl+V
        editor.addEventListener('paste', async (e) => {
            const items = (e.clipboardData || window.clipboardData)?.items;
            if (!items) return;
            for (const item of items) {
                if (item.type && item.type.startsWith('image/')) {
                    e.preventDefault();
                    const file = item.getAsFile();
                    if (file) await uploadEInserirImagemInline(file, editor);
                    return;
                }
            }
        });

        // [CÓDIGO INSERIDO] - Permite arrastar e soltar imagens do Windows direto no editor rico
        editor.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
        });

        editor.addEventListener('drop', async (e) => {
            const files = e.dataTransfer?.files;
            if (!files || !files.length) return;
            const imgFile = Array.from(files).find(f => f.type && f.type.startsWith('image/'));
            if (imgFile) {
                e.preventDefault();
                e.stopPropagation();
                await uploadEInserirImagemInline(imgFile, editor);
            }
        });

        // Sincroniza quando qualquer script faz el('...').value = novoTexto
        Object.defineProperty(ta, 'value', {
            get() {
                return nativeDesc.get.call(this);
            },
            set(val) {
                nativeDesc.set.call(this, val);
                if (this._linkedEditor && this._linkedEditor.dataset.modoCodigo === '0') {
                    this._linkedEditor.innerHTML = val || '';
                }
            }
        });

        // Limpa o editor visual quando o formulário dá reset()
        if (ta.form && !ta.form.dataset.richResetBound) {
            ta.form.dataset.richResetBound = "1";
            ta.form.addEventListener('reset', () => {
                setTimeout(() => {
                    ta.form.querySelectorAll('textarea.input-com-toolbar').forEach(t => {
                        if (t._linkedEditor) t._linkedEditor.innerHTML = '';
                    });
                }, 0);
            });
        }
    });
}

function abrirSeletorImagemInline() {
    if (!foco) return alert("Clique dentro de um campo de texto primeiro.");
    const picker = el("inline-img-picker");
    if (picker) {
        picker.value = "";
        picker.click();
    }
}

async function handleSeletorImagemInline(input) {
    if (!input.files || !input.files.length) return;
    const alvo = foco;
    await uploadEInserirImagemInline(input.files[0], alvo);
}

async function uploadEInserirImagemInline(file, alvo) {
    const fd = new FormData();
    fd.append('file', file);

    try {
        showLoader("A enviar imagem...");
        const resp = await fetch(`${API}/upload-img-inline`, { method: 'POST', body: fd });
        const data = await resp.json();
        hideLoader();

        if (!resp.ok || !data.url) {
            return alert(data.erro || "Erro ao enviar imagem.");
        }

        // [CÓDIGO MODIFICADO] - Insere imagem limpa sem parágrafos vazios quando o alvo for alternativa
        const ehAlt = alvo && alvo.classList && alvo.classList.contains('alt-rich-box');
        const imgHtml = ehAlt
            ? `<img src="${API}${data.url}" class="img-inline" alt="Imagem">`
            : `<p><img src="${API}${data.url}" class="img-inline" alt="Imagem"></p><p><br></p>`;

        if (alvo && alvo.classList && alvo.classList.contains('rich-editor-box')) {
            alvo.focus();
            document.execCommand('insertHTML', false, imgHtml);
            sincronizarEditorParaTextarea(alvo);
        } else if (alvo && typeof alvo.value === 'string') {
            const s = alvo.selectionStart || alvo.value.length;
            alvo.value = alvo.value.substring(0, s) + imgHtml + alvo.value.substring(s);
            alvo.dispatchEvent(new Event('input', { bubbles: true }));
        }
    } catch (e) {
        hideLoader();
        console.error("Erro no upload inline:", e);
        alert("Falha na ligação ao enviar a imagem.");
    }
}

function toggleModoCodigoEditor() {
    if (!foco) return;
    if (foco.classList && foco.classList.contains('rich-editor-box')) {
        const ta = foco._linkedTextarea;
        if (!ta) return;
        sincronizarEditorParaTextarea(foco);
        foco.dataset.modoCodigo = '1';
        foco.style.display = 'none';
        ta.style.display = 'block';
        ta.focus();
        showToolbar(ta);
    } else if (foco._linkedEditor) {
        const ed = foco._linkedEditor;
        ed.innerHTML = foco.value || '';
        ed.dataset.modoCodigo = '0';
        foco.style.display = 'none';
        ed.style.display = 'block';
        ed.focus();
        showToolbar(ed);
    }
}

// --- SELETOR HIERÁRQUICO DE ASSUNTOS (ESTILO ÁRVORE) ---
(function injetarEstilosArvoreAssuntos() {
    if (document.getElementById("style-arvore-assuntos")) return;
    const st = document.createElement("style");
    st.id = "style-arvore-assuntos";
    st.textContent = `
        .arvore-lista { max-height: 280px; overflow-y: auto; padding: 4px 0; }
        .arvore-row { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-bottom: 1px solid rgba(0,0,0,0.05); font-size: 0.85rem; }
        .arvore-row:hover { background: rgba(0,0,0,0.03); }
        .arvore-chk-col { flex: 0 0 20px; display: flex; align-items: center; justify-content: center; }
        .arvore-conteudo { flex: 1; display: flex; align-items: center; gap: 4px; min-width: 0; }
        .arvore-seta { width: 16px; text-align: center; cursor: pointer; user-select: none; font-size: 0.75rem; color: #555; flex-shrink: 0; }
        .arvore-seta-vazia { width: 16px; flex-shrink: 0; }
        .arvore-label { cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    `;
    document.head.appendChild(st);
})();

window._arvoreCallbacks = window._arvoreCallbacks || {};

function renderSeletorArvoreAssuntos(containerId, classCheck, opts = {}) {
    const container = el(containerId);
    if (!container) return;

    const { disciplina = "", labelBotao = "Filtrar Assuntos", onChange = null } = opts;
    window._arvoreCallbacks[containerId] = { onChange, labelBotao, classCheck };

    const todos = (opcoes.assuntos || []).filter(a => !disciplina || normStr(a.disciplina) === normStr(disciplina));
    const nos = [];

    const montarSubarvore = (lista, parentDomId, nivelBase) => {
        const idsNoEscopo = new Set(lista.map(x => String(x.id)));
        const filhosPorPai = {};
        lista.forEach(a => {
            const pid = (a.parent_id && idsNoEscopo.has(String(a.parent_id))) ? String(a.parent_id) : "__RAIZ__";
            filhosPorPai[pid] = filhosPorPai[pid] || [];
            filhosPorPai[pid].push(a);
        });

        const percorrer = (pid, domPai, nivel) => {
            const listaFilhos = (filhosPorPai[pid] || []).sort((a, b) => a.nome.localeCompare(b.nome));
            listaFilhos.forEach(item => {
                const domId = `ass_${item.id}_${Math.random().toString(36).slice(2, 6)}`;
                const temFilhos = Boolean(filhosPorPai[String(item.id)]?.length);
                nos.push({ domId, parentDomId: domPai, nivel, nome: item.nome, temFilhos, isDisc: false });
                if (temFilhos) percorrer(String(item.id), domId, nivel + 1);
            });
        };
        percorrer("__RAIZ__", parentDomId, nivelBase);
    };

    if (disciplina) {
        montarSubarvore(todos, "", 0);
    } else {
        const porDisc = {};
        todos.forEach(a => {
            const d = a.disciplina || "Geral";
            porDisc[d] = porDisc[d] || [];
            porDisc[d].push(a);
        });
        Object.keys(porDisc).sort().forEach((d, idx) => {
            const domDisc = `disc_${idx}`;
            nos.push({ domId: domDisc, parentDomId: "", nivel: 0, nome: d, temFilhos: true, isDisc: true });
            montarSubarvore(porDisc[d], domDisc, 1);
        });
    }

    container.style.position = "relative";
    container.innerHTML = `
        <button type="button" class="btn-dropdown-multi" id="btn-arvore-${containerId}" onclick="toggleDropdownMulti('${containerId}')"
                style="width:100%; display:flex; justify-content:space-between; align-items:center;">
            <span>${labelBotao}</span>
            <span class="seta-drop">▼</span>
        </button>
        <div class="multi-select-floating" id="drop-${containerId}" style="display:none; min-width:260px;">
            <div class="multi-select-header" style="padding:6px;">
                <input type="text" placeholder="Busque por um item..." oninput="filtrarArvoreAssuntos(this, '${containerId}')" style="width:100%;">
            </div>
            <div class="arvore-lista">
                ${nos.length === 0 ? `<div style="padding:8px; color:#888; font-size:0.82rem;">Nenhum assunto disponível.</div>` : nos.map(n => `
                    <div class="arvore-row" data-node="${n.domId}" data-parent="${n.parentDomId}" data-nivel="${n.nivel}" data-aberto="0" style="display:${n.nivel === 0 ? 'flex' : 'none'};">
                        <div class="arvore-chk-col">
                            <input type="checkbox" class="${n.isDisc ? '' : classCheck} chk-arvore-no chk-input-reset"
                                   value="${n.nome.replace(/"/g, '&quot;')}"
                                   data-node="${n.domId}" data-parent="${n.parentDomId}"
                                   onchange="onToggleArvoreAssunto(this, '${containerId}')">
                        </div>
                        <div class="arvore-conteudo" style="padding-left:${n.nivel * 18}px;">
                            ${n.temFilhos
                                ? `<span class="arvore-seta" onclick="toggleNoArvore('${containerId}', '${n.domId}')">▸</span>`
                                : `<span class="arvore-seta-vazia"></span>`}
                            <span class="arvore-label" onclick="${n.temFilhos ? `toggleNoArvore('${containerId}', '${n.domId}')` : `this.closest('.arvore-row').querySelector('input').click()`}" title="${n.nome.replace(/"/g, '&quot;')}">${n.nome}</span>
                        </div>
                    </div>
                `).join("")}
            </div>
        </div>
    `;
}

function toggleNoArvore(containerId, nodeId) {
    const drop = el(`drop-${containerId}`);
    if (!drop) return;
    const rowPai = drop.querySelector(`.arvore-row[data-node="${nodeId}"]`);
    if (!rowPai) return;

    const abrir = rowPai.dataset.aberto !== "1";
    rowPai.dataset.aberto = abrir ? "1" : "0";
    const seta = rowPai.querySelector(".arvore-seta");
    if (seta) seta.innerText = abrir ? "▾" : "▸";

    const atualizarDescendentes = (pid, visivel) => {
        drop.querySelectorAll(`.arvore-row[data-parent="${pid}"]`).forEach(filho => {
            filho.style.display = visivel ? "flex" : "none";
            if (!visivel) {
                atualizarDescendentes(filho.dataset.node, false);
            } else if (filho.dataset.aberto === "1") {
                atualizarDescendentes(filho.dataset.node, true);
            }
        });
    };
    atualizarDescendentes(nodeId, abrir);
}

function onToggleArvoreAssunto(chk, containerId) {
    const drop = el(`drop-${containerId}`);
    if (!drop) return;

    // 1. Cascata para baixo (marca/desmarca todos os filhos)
    const marcarFilhos = (pid, estado) => {
        drop.querySelectorAll(`.chk-arvore-no[data-parent="${pid}"]`).forEach(f => {
            f.checked = estado;
            f.indeterminate = false;
            marcarFilhos(f.dataset.node, estado);
        });
    };
    marcarFilhos(chk.dataset.node, chk.checked);

    // 2. Atualização para cima (estado marcado / indeterminado dos pais)
    let pidAtual = chk.dataset.parent;
    while (pidAtual) {
        const paiChk = drop.querySelector(`.chk-arvore-no[data-node="${pidAtual}"]`);
        if (!paiChk) break;
        const filhos = Array.from(drop.querySelectorAll(`.chk-arvore-no[data-parent="${pidAtual}"]`));
        const todosMarcados = filhos.every(f => f.checked);
        const algumMarcado = filhos.some(f => f.checked || f.indeterminate);

        paiChk.checked = todosMarcados;
        paiChk.indeterminate = !todosMarcados && algumMarcado;
        pidAtual = paiChk.dataset.parent;
    }

    // 3. Atualiza contador no botão e dispara callback
    const cfg = window._arvoreCallbacks[containerId];
    if (cfg) {
        const qtd = drop.querySelectorAll(`.${cfg.classCheck}:checked`).length;
        const btnSpan = el(`btn-arvore-${containerId}`)?.querySelector("span");
        if (btnSpan) btnSpan.innerText = qtd > 0 ? `${cfg.labelBotao} (${qtd})` : cfg.labelBotao;
        if (typeof cfg.onChange === "function") cfg.onChange();
    }
}

function filtrarArvoreAssuntos(input, containerId) {
    const drop = el(`drop-${containerId}`);
    if (!drop) return;
    const termo = normStr(input.value);
    const rows = Array.from(drop.querySelectorAll(".arvore-row"));

    if (!termo) {
        rows.forEach(r => {
            r.style.display = r.dataset.nivel === "0" ? "flex" : "none";
            r.dataset.aberto = "0";
            const seta = r.querySelector(".arvore-seta");
            if (seta) seta.innerText = "▸";
        });
        return;
    }

    const visiveis = new Set();
    const mapaRows = Object.fromEntries(rows.map(r => [r.dataset.node, r]));

    rows.forEach(r => {
        if (normStr(r.querySelector(".arvore-label")?.innerText).includes(termo)) {
            visiveis.add(r.dataset.node);
            // Mantém o caminho dos pais visível
            let pid = r.dataset.parent;
            while (pid && mapaRows[pid]) {
                visiveis.add(pid);
                pid = mapaRows[pid].dataset.parent;
            }
        }
    });

    rows.forEach(r => {
        const mostrar = visiveis.has(r.dataset.node);
        r.style.display = mostrar ? "flex" : "none";
        const seta = r.querySelector(".arvore-seta");
        if (seta) seta.innerText = mostrar ? "▾" : "▸";
    });
}