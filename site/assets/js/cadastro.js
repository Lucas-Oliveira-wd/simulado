// --- IMPORTAÇÃO PDF & DRAG DROP ---
async function lerPDF() {

  let lista = el("imp-lista-questoes");
  if (lista && lista.children.length > 0)
    if (!confirm("Substituir lista atual?")) return;
  
  let inp = el("imp-file");
  let gabInp = el("imp-gabarito-file"); // [INSERIDO]

  if (inp.files.length === 0) return alert("Selecione PDF");

  let fd = new FormData();
  fd.append("file", inp.files[0]);

  /*Envia a flag do modo prova para o backend */
  let isProva = el("imp-modo-prova").checked;

  // [INSERIDO] Se for modo prova e houver gabarito selecionado, anexa ao envio
  if (isProva && gabInp && gabInp.files.length > 0) {
    fd.append("gabarito", gabInp.files[0]);
  }

  let disciplinaAlvo = el("imp-disciplina").value;
  
  fd.append("disciplina", disciplinaAlvo);
  fd.append("is_prova", isProva);

  // [CÓDIGO INSERIDO] - Envia todas as regras customizadas do parser
  fd.append("config_parser", JSON.stringify(coletarConfigParser()));

  el("imp-preview-container").style.display = "none";
  el("imp-lista-questoes").innerHTML = "";
  showLoader("Lendo PDF...");

  try {
    let r = await fetch(`${API}/upload-pdf`, { method: "POST", body: fd });
    // [CÓDIGO MODIFICADO] Captura a mensagem de erro vinda do Python se o status não for OK
      if (!r.ok) {
        const errData = await r.json();
        throw new Error(errData.erro || "Erro desconhecido no servidor");
      }

    let questoes = await r.json();

    renderPreview(questoes);

  } catch (e) {
    // [MODIFICADO] Agora loga o erro real no console e mostra no alerta
      console.error("Falha no processamento:", e);
      alert("Erro ao ler PDF: " + e.message);
  } finally {
    hideLoader();
  }
}

// [CÓDIGO MODIFICADO] - Renderização otimizada da prévia sem reconstruir innerHTML a cada questão
function renderPreview(lista) {
  let div = el("imp-lista-questoes");
  div.innerHTML = "";
  el("imp-titulo-preview").innerText = `Prévia (${lista.length})`;
  el("imp-preview-container").style.display = "block";

  const gBanca = el("imp-global-banca").value || "CESGRANRIO";
  const gInst = el("imp-global-inst").value || "";
  const gAno = el("imp-global-ano").value || "2025";
  const gAssunto = el("imp-assunto").value || "Geral";
  const modoProvaAtivo = el("imp-modo-prova").checked;

  // [CÓDIGO INSERIDO] - Gera o HTML das opções de texto de apoio uma única vez
  const listaTextosGlobal = (typeof cacheTextos !== "undefined" && Array.isArray(cacheTextos)) ? cacheTextos : [];
  const optionsTextoHtml = `<option value="">-- Sem Texto de Apoio --</option>` + listaTextosGlobal.map(t => {
    const tituloLimpo = String(t.titulo || "").replace(/<[^>]+>/g, "");
    const resumo = tituloLimpo + " - " + String(t.conteudo || "").replace(/<[^>]+>/g, "").substring(0, 50).replace(/\n/g, " ") + "...";
    return `<option value="${t.id}">${resumo}</option>`;
  }).join("");

  // [CÓDIGO INSERIDO] - Acumula todas as linhas em memória antes de jogar no DOM
  const fragmento = document.createDocumentFragment();

  lista.forEach((q, i) => {
    let statusHtml = q.ja_cadastrada
      ? `<span class="aviso-dup">⚠️ Já Cadastrada</span>`
      : "";
    let classeRow = q.ja_cadastrada ? "imp-row ja-cadastrada" : "imp-row";
    let optionsGab = `<option value="">?</option>`;
    let letrasGabarito = (q.tipo === "CE") ? ["C", "E"] : ["A", "B", "C", "D", "E"];

    letrasGabarito.forEach((l) => {
      let sel = q.gabarito === l ? "selected" : "";
      optionsGab += `<option value="${l}" ${sel}>${l}</option>`;
    });

    let areaAlternativas = "";
    if (q.tipo === "CE") {
      areaAlternativas = `<div class="area-alternativas-ce" style="padding:10px; color:#555; font-style:italic">Questão do tipo Certo/Errado (Sem alternativas A-E)</div>`;
    } else {
      // [CÓDIGO EXCLUÍDO]
      // areaAlternativas = `
      //   <div style="margin-top:5px; display:grid; gap:5px">
      //       <div class="input-group"><span>A)</span><input type="text" class="imp-alt-a" value="${q.alt_a}" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})"></div>
      //       <div class="input-group"><span>B)</span><input type="text" class="imp-alt-b" value="${q.alt_b}" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})"></div>
      //       <div class="input-group"><span>C)</span><input type="text" class="imp-alt-c" value="${q.alt_c}" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})"></div>
      //       <div class="input-group"><span>D)</span><input type="text" class="imp-alt-d" value="${q.alt_d}" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})"></div>
      //       <div class="input-group"><span>E)</span><input type="text" class="imp-alt-e" value="${q.alt_e}" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})"></div>
      //   </div>`;

      // [CÓDIGO MODIFICADO] - Alternativas convertidas para textarea com editor rico compacto
      areaAlternativas = `
        <div style="margin-top:5px; display:grid; gap:5px">
            <div class="input-group"><span>A)</span><textarea class="imp-alt-a input-com-toolbar alt-rich" rows="1" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})">${q.alt_a}</textarea></div>
            <div class="input-group"><span>B)</span><textarea class="imp-alt-b input-com-toolbar alt-rich" rows="1" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})">${q.alt_b}</textarea></div>
            <div class="input-group"><span>C)</span><textarea class="imp-alt-c input-com-toolbar alt-rich" rows="1" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})">${q.alt_c}</textarea></div>
            <div class="input-group"><span>D)</span><textarea class="imp-alt-d input-com-toolbar alt-rich" rows="1" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})">${q.alt_d}</textarea></div>
            <div class="input-group"><span>E)</span><textarea class="imp-alt-e input-com-toolbar alt-rich" rows="1" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})">${q.alt_e}</textarea></div>
        </div>`;
    }

    let bancaFinal = modoProvaAtivo ? gBanca : (q.banca || "");
    let instFinal = modoProvaAtivo ? gInst : (q.instituicao || "");
    let anoFinal = modoProvaAtivo ? gAno : (q.ano || "");
    let assuntoFinal = gAssunto ? gAssunto : (q.assunto || "Geral");
    let disciplinaLinha = q.disciplina || el("imp-disciplina").value;

    // [CÓDIGO INSERIDO] - Cria o elemento da linha e anexa ao fragmento
    const rowEl = document.createElement("div");
    rowEl.className = classeRow;
    rowEl.id = `imp-row-${i}`;
    rowEl.innerHTML = `
      <div style="width:40px; font-weight:bold; text-align:center">${i + 1}<div id="status-${i}">${statusHtml}</div></div>
      <div class="imp-meta">
          <input type="text" class="imp-banca" placeholder="Banca" value="${bancaFinal}" list="lista-bancas">
          <input type="text" class="imp-inst" placeholder="Instituição" value="${instFinal}" list="lista-instituicoes" style="font-size:0.85em">
          <input type="number" class="imp-ano" placeholder="Ano" value="${anoFinal}">

          <input type="text" class="imp-disciplina-ind" placeholder="Disciplina" value="${disciplinaLinha}" list="lista-disciplinas" style="font-size:0.85em; color:var(--primary)">

          <input type="text" class="imp-assunto-ind"
                 onfocus="atualizarSugestoesLinha(${i})"
                 placeholder="Assunto" value="${assuntoFinal}"
                 list="lista-assuntos" style="font-size:0.85em; color:var(--purple)">

          <select class="imp-dif"><option value="Médio">Médio</option><option value="Fácil">Fácil</option><option value="Difícil">Difícil</option></select>

          <div class="vinculo-texto-preview" style="margin-top: 5px;">
              <select class="sel-texto-apoio imp-input" style="width:100%; font-size:0.8em; color:var(--sec);">
                  ${optionsTextoHtml}
              </select>
          </div>
      </div>
      <div class="imp-content">
          <textarea class="imp-textarea imp-enunciado input-com-toolbar" rows="5" onfocus="showToolbar(this)" oninput="verificarDuplicidadeDinamica(${i})">${q.enunciado}</textarea>
          <div style="margin:5px 0"><input type="file" class="imp-imagem-file" accept="image/*" style="font-size:0.8em"></div>
          ${areaAlternativas}
          <div style="margin-top:10px">
              <label style="font-size:0.8rem; font-weight:bold; color:var(--sec)">Comentários:</label>
              <textarea class="imp-textarea imp-comentario input-com-toolbar" rows="15" style="font-size:0.85em;" onfocus="showToolbar(this)">${q.comentarios || ""}</textarea>
          </div>
      </div>
      <div class="imp-side-r">
        <div class="imp-gab"><select class="imp-gabarito">${optionsGab}</select></div>
        <div class="imp-acoes">
          <div class="imp-acoes-top">
            <button class="btn-icon" onclick="abrirPopupPreviewReal(${i})" title="Visualizar Questão Renderizada">👁️</button>
            <button class="btn-icon" style="color:#27ae60" onclick="salvarIndividual(${i})">💾</button>
            <button class="btn-icon" style="color:red" onclick="el('imp-row-${i}').remove()">✖</button>
          </div>
          <div class="imp-acoes-bottom">
            <button class="btn-icon" style="color:var(--purple); font-size: 0.7rem; font-weight: bold;"
                    onclick="preencherPadraoFigura(${i}, 'UPPER')" title="Preencher: Figura A)">FIG</button>
            <button class="btn-icon" style="color:var(--purple); font-size: 0.7rem; font-weight: bold;"
                    onclick="preencherPadraoFigura(${i}, 'lower')" title="Preencher: Figura a)">fig</button>
          </div>
        </div>
      </div>
    `;
    fragmento.appendChild(rowEl);
  });

  div.appendChild(fragmento);
  // [CÓDIGO INSERIDO] - Converte os textareas recém-criados da prévia em editores visuais
  if (typeof initRichEditors === "function") initRichEditors();
};

/**
 * Visualização de questões ainda não salvas na aba Importar
 * CODIGO MODIFICADO: Ajustado para ler diretamente dos inputs da linha e evitar erro de 'null'
 */
function abrirPopupPreviewReal(idx) {
    const row = document.getElementById('imp-row-' + idx);
    if (!row) return;

    // CAPTURA DE DADOS DOS INPUTS (Igual à sua estrutura original de classes)
    const enunciado = row.querySelector('.imp-enunciado').value;
    const gab = row.querySelector('.imp-gabarito').value;
    const coment = row.querySelector('.imp-comentario').value;
    const fileInput = row.querySelector('.imp-imagem-file');

    // CÓDIGO INSERIDO: Inicialização da variável imgHtml
    let imgHtml = "";

    // CÓDIGO MODIFICADO: Atribuição correta do let e tratamento da imagem local
    if (fileInput && fileInput.files && fileInput.files[0]) {
        const urlTemp = URL.createObjectURL(fileInput.files[0]);
        imgHtml = `<img src="${urlTemp}" style="max-width:100%; height:auto; margin: 15px 0; border: 1px solid #ccc; display:block;" onload="URL.revokeObjectURL(this.src)">`;
    }

    // CODIGO INSERIDO: Identifica se é Certo/Errado (CE) ou Múltipla Escolha (ME)
    // Verifica se o campo da alternativa B está vazio para definir o tipo
    const campoB = row.querySelector('.imp-alt-b');
    const isCE = (gab === "C" || gab === "E") && (!campoB || campoB.value.trim() === "");

    let altsHtml = "";
    if (!isCE) {
        ['a', 'b', 'c', 'd', 'e'].forEach(l => {
            const campoAlt = row.querySelector('.imp-alt-' + l);
            if (campoAlt && campoAlt.value.trim() !== "") {
                const destaque = gab.toUpperCase() === l.toUpperCase() ? "color: var(--green); font-weight: bold;" : "";
                altsHtml += `<p style="white-space: pre-wrap; ${destaque}"><strong>${l.toUpperCase()})</strong> ${campoAlt.value}</p>`;
            }
        });
    } else {
        const gabExtenso = (gab === "C") ? "Certo" : "Errado";
        altsHtml = `<p style="color: var(--green); font-weight: bold;">Gabarito: ${gabExtenso}</p>`;
    }

    // CODIGO MODIFICADO: Garante que o modal e o container existam para evitar erro de 'null'
    if (!el("modal-visualizacao-real")) {
        const m = document.createElement("div");
        m.id = "modal-visualizacao-real";
        m.className = "modal-overlay";
        m.innerHTML = `
            <div class="modal-content" style="max-width:800px; max-height:90vh; overflow-y:auto;">
                <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #ddd; padding-bottom:10px; margin-bottom:15px;">
                    <h3 style="margin:0">Visualização Renderizada (Tags Ativas)</h3>
                    <button onclick="el('modal-visualizacao-real').style.display='none'" class="btn-icon" style="font-size:1.5rem">✖</button>
                </div>
                <div id="conteudo-renderizado"></div>
            </div>`;
        document.body.appendChild(m);
    }

    /* CODIGO EXCLUIDO (Causa do erro de null se o ID não existir no HTML):
    el("visualiza-id-title").innerText = q.id;
    */

    el("conteudo-renderizado").innerHTML = `
        ${imgHtml}
        <div class="preview-q-enunciado" style="margin-bottom:20px; line-height:1.6; white-space: pre-wrap;">${enunciado}</div>
        <div class="preview-q-alternativas" style="margin-bottom:20px;">${altsHtml}</div>
        <div class="preview-q-comentarios" style="margin-top:20px; padding-top:10px; border-top:1px dashed #ccc;">
            <strong>Comentários:</strong><br>${coment}
        </div>
    `;

    el("modal-visualizacao-real").style.display = "flex";
}

function verificarDuplicidadeDinamica(index) {
  clearTimeout(checkDupTimeout);
  checkDupTimeout = setTimeout(async () => {
    let row = el(`imp-row-${index}`);
    let enunciado = row.querySelector(".imp-enunciado").value;
    let iA = row.querySelector(".imp-alt-a");
    let iB = row.querySelector(".imp-alt-b");
    let iC = row.querySelector(".imp-alt-c");
    let iD = row.querySelector(".imp-alt-d");
    let iE = row.querySelector(".imp-alt-e");
    let payload = {
      enunciado: enunciado,
      alt_a: iA ? iA.value : "",
      alt_b: iB ? iB.value : "",
      alt_c: iC ? iC.value : "",
      alt_d: iD ? iD.value : "",
      alt_e: iE ? iE.value : ""
    };

    if (!payload.enunciado) return;

    try {
      const resp = await fetch(`${API}/check-duplicidade`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      
      const data = await resp.json();
      
      // Atualiza o feedback visual e textual
      el(`status-${index}`).innerHTML = data.existe
        ? `<span class="aviso-dup">⚠️ Já Cadastrada</span>`
        : "";
      
      row.classList.toggle("ja-cadastrada", data.existe);
      
    } catch (e) {
      console.error("Erro na verificação de duplicidade:", e);
    }
  }, 200);
}

function preencherPadraoFigura(index, format) {
    const row = el(`imp-row-${index}`);
    if (!row) return;

    // Define as letras de acordo com a escolha do usuário
    const letras = format === 'UPPER' 
        ? ['A', 'B', 'C', 'D', 'E'] 
        : ['a', 'b', 'c', 'd', 'e'];

    // Localiza e preenche cada campo de alternativa
    letras.forEach((letra, i) => {
        const char = String.fromCharCode(65 + i).toLowerCase(); // mapeia a, b, c, d, e para a classe CSS
        const input = row.querySelector(`.imp-alt-${char}`);
        if (input) {
            input.value = `Figura ${letra})`;
        }
    });

    // Dispara a verificação de duplicidade para atualizar a assinatura da questão
    verificarDuplicidadeDinamica(index);
}

async function salvarIndividual(index) {
  let r = el(`imp-row-${index}`);
  let disc = r.querySelector(".imp-disciplina-ind").value || el("imp-disciplina").value;

  if (!disc) return alert("Digite/Selecione a Disciplina base.");
  let assuntoFinal =
    r.querySelector(".imp-assunto-ind").value ||
    el("imp-assunto").value ||
    "Geral";

  const formData = new FormData();
  formData.append("disciplina", disc);
  formData.append("banca", r.querySelector(".imp-banca").value);
  formData.append("instituicao", r.querySelector(".imp-inst").value);
  formData.append("ano", r.querySelector(".imp-ano").value);
  formData.append("dificuldade", r.querySelector(".imp-dif").value);
  formData.append("enunciado", r.querySelector(".imp-enunciado").value);
  formData.append("comentarios", r.querySelector(".imp-comentario").value);

  // ---  Só lê as alternativas se o input existir ---
  let iA = r.querySelector(".imp-alt-a"),
    iB = r.querySelector(".imp-alt-b");
  let iC = r.querySelector(".imp-alt-c"),
    iD = r.querySelector(".imp-alt-d"),
    iE = r.querySelector(".imp-alt-e");

  formData.append("alt_a", iA ? iA.value : "");
  formData.append("alt_b", iB ? iB.value : "");
  formData.append("alt_c", iC ? iC.value : "");
  formData.append("alt_d", iD ? iD.value : "");
  formData.append("alt_e", iE ? iE.value : "");

  formData.append("gabarito", r.querySelector(".imp-gabarito").value);

  let tipoDetectado = iA ? "ME" : "CE"; //Detecta o tipo de questão
  formData.append("tipo", tipoDetectado);

  formData.append("disciplina", disc);
  formData.append("assunto", assuntoFinal);

  // Captura o texto de apoio SELECIONADO NA LINHA ATUAL
  let selectTexto = r.querySelector(".sel-texto-apoio");
  formData.append("texto_apoio", selectTexto ? selectTexto.value : "");

  let fileInput = r.querySelector(".imp-imagem-file");
  if (fileInput && fileInput.files[0])
    formData.append("imagem_file", fileInput.files[0]);

  if (!formData.get("enunciado") || !formData.get("gabarito"))
    return alert("Dados incompletos.");

  try {
    const response = await fetch(`${API}/questoes`, {
      method: "POST",
      body: formData,
    });
    if (response.ok) {
      r.classList.add("sucesso-salvo");
      r.querySelector(
        ".imp-acoes"
      ).innerHTML = `<span style="color:green; font-weight:bold">Salva!</span>`;
      // [CÓDIGO EXCLUÍDO]
      // A chamada global foi inativada para não engasgar o servidor ao salvar questões do PDF.
      // init();

      // [CÓDIGO INSERIDO] - Dispara o aviso de sincronização pendente
      notificarAlteracaoBanco();

    } else if (response.status === 409) {
      alert("Duplicada!");
    } else {
      alert("Erro ao salvar.");
    }
  } catch (e) {
    alert("Erro conexao");
  }
}

el("form-cadastro").onsubmit = async (e) => {
  e.preventDefault();
  const formData = new FormData();
  formData.append("banca", el("cad-banca").value);
  formData.append("instituicao", el("cad-instituicao").value);
  formData.append("ano", el("cad-ano").value);
  formData.append("enunciado", el("cad-enunciado").value);
  formData.append("disciplina", el("cad-disciplina").value);
  formData.append("assunto", el("cad-assunto").value);
  formData.append("dificuldade", el("cad-dificuldade").value);
  formData.append("tipo", el("cad-tipo").value);
  formData.append("gabarito", el("cad-gabarito").value);
  formData.append("comentarios", el("cad-comentario").value);
  formData.append("texto_apoio", document.querySelector("#form-cadastro .sel-texto-apoio").value);
  formData.append("alt_a", el("cad-alt-a").value);
  formData.append("alt_b", el("cad-alt-b").value);
  formData.append("alt_c", el("cad-alt-c").value);
  formData.append("alt_d", el("cad-alt-d").value);
  formData.append("alt_e", el("cad-alt-e").value);
  let fileInput = el("cad-imagem");
  if (fileInput.files[0]) formData.append("imagem_file", fileInput.files[0]);
  try {
    const r = await fetch(`${API}/questoes`, {
      method: "POST",
      body: formData,
    });
    if (r.status === 409) return alert("Duplicada!");
    if (r.ok) {
      alert("Salvo!");
      e.target.reset();
      fileInput.value = "";
      altTipo("cad");
      // [CÓDIGO EXCLUÍDO]
      // A chamada global foi inativada. Se o usuário for para a aba Banco, o carrTab() buscará os dados atualizados.
      // init();

      // [CÓDIGO INSERIDO] - Dispara o aviso de sincronização pendente
      notificarAlteracaoBanco();
    } else throw new Error();
  } catch (err) {
    alert("Erro ao salvar.");
  }
};



// Função para replicar o assunto global em tempo real
function aplicarAssuntoGlobal() {
  let valorGlobal = el("imp-assunto").value;
  let inputsIndividuais = document.querySelectorAll(".imp-assunto-ind");

  inputsIndividuais.forEach((inp) => {
    // Só sobrescreve se o global não estiver vazio
    if (valorGlobal.trim() !== "") {
      inp.value = valorGlobal;
    }
  });
}

// Função para alternar a visibilidade dos campos de prova baseada no checkbox
function toggleCamposProva() {
    const checkbox = el('imp-modo-prova');
    const container = document.querySelector('.imp-prova'); 
    const containerGab = el('container-imp-gabarito'); 
    
    const displayStyle = checkbox.checked ? 'block' : 'none';

    // Aplica a visibilidade ao container de metadados (Banca, Instituição, Ano)
    if (container) {
        container.style.display = displayStyle;
    }

    // Aplica a visibilidade ao container do input de PDF de Gabarito
    if (containerGab) {
        containerGab.style.display = displayStyle;
    }
}

/**
 * [CÓDIGO INSERIDO]
 * Aplica valores dos inputs globais para todas as questões na lista de prévia
 */
function aplicarMetaGlobal(tipo) {
    const valorGlobal = el(`imp-global-${tipo === 'assunto' ? 'assunto' : tipo}`).value;
    const classeAlvo = {
        'assunto': '.imp-assunto-ind',
        'banca': '.imp-banca',
        'inst': '.imp-inst',
        'ano': '.imp-ano'
    }[tipo];

    document.querySelectorAll(classeAlvo).forEach(inp => {
        if (valorGlobal.trim() !== "") inp.value = valorGlobal;
    });
}

// [INSERIDO] Função global para atualizar o datalist de assuntos baseada na disciplina da linha focada
function atualizarSugestoesLinha(index) {
    const row = document.getElementById('imp-row-' + index);
    if (!row) return;

    // [INSERIDO] Localiza o input de disciplina dentro da linha específica
    const inputDisciplina = row.querySelector('.imp-disciplina-ind');
    const disciplinaLinha = inputDisciplina ? inputDisciplina.value : "";
    
    // [INSERIDO] Atualiza o datalist 'lista-assuntos' com a disciplina desta linha
    if (disciplinaLinha) {
        carregarAssuntos('imp', disciplinaLinha); 
    }
};

// [CÓDIGO INSERIDO] - Carregar, aplicar, guardar e eliminar Perfis de PDF
let perfisPdfCache = [];

async function carregarPerfisPDF() {
    const sel = el("imp-perfil-select");
    if (!sel) return;
    try {
        const resp = await fetch(`${API}/perfis-pdf`);
        perfisPdfCache = await resp.json();
        sel.innerHTML = `<option value="">-- Perfil de Extração (Padrão) --</option>` +
            perfisPdfCache.map(p => `<option value="${p.id}">${p.nome}</option>`).join("");
    } catch (e) {
        console.error("Erro ao carregar perfis PDF:", e);
    }
}

function aplicarPerfilPDF() {
    const id = el("imp-perfil-select").value;
    const p = perfisPdfCache.find(x => String(x.id) === String(id));
    if (!p) return;

    el("imp-perfil-nome").value = p.nome || "";
    el("imp-disciplina").value = p.disciplina || "";
    if (typeof carregarAssuntos === "function") carregarAssuntos("imp");
    el("imp-assunto").value = p.assunto || "";
    el("imp-global-banca").value = p.banca || "";
    el("imp-global-inst").value = p.instituicao || "";
    el("imp-global-ano").value = p.ano || "";
    el("imp-modo-prova").checked = Boolean(p.modo_prova);
    toggleCamposProva();
    if (el("imp-padroes-ruido")) el("imp-padroes-ruido").value = p.padroes_ruido || "";

    // [CÓDIGO INSERIDO] - Restaura as regras do parser salvas no perfil
    try {
        aplicarConfigParser(JSON.parse(p.config_json || "{}"));
    } catch {
        aplicarConfigParser({});
    }
}

async function salvarPerfilPDF() {
    const nome = el("imp-perfil-nome").value.trim();
    if (!nome) return alert("Indique um nome para o perfil.");

    const payload = {
        nome,
        disciplina: el("imp-disciplina").value,
        assunto: el("imp-assunto").value,
        banca: el("imp-global-banca").value,
        instituicao: el("imp-global-inst").value,
        ano: el("imp-global-ano").value,
        modo_prova: el("imp-modo-prova").checked,
        padroes_ruido: el("imp-padroes-ruido")?.value || "",
        regex_questao: "",
        // [CÓDIGO INSERIDO] - Salva o JSON completo das regras do parser
        config_json: coletarConfigParser(),
    };

    const resp = await fetch(`${API}/perfis-pdf`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    if (resp.ok) {
        await carregarPerfisPDF();
        alert("Perfil de PDF guardado!");
    }
}

async function excluirPerfilPDF() {
    const id = el("imp-perfil-select").value;
    if (!id) return alert("Selecione um perfil para eliminar.");
    if (!confirm("Eliminar este perfil de extração?")) return;

    const resp = await fetch(`${API}/perfis-pdf/${id}`, { method: "DELETE" });
    if (resp.ok) {
        el("imp-perfil-nome").value = "";
        await carregarPerfisPDF();
    }
};

// [CÓDIGO INSERIDO] - Estado e gestão visual da lista de ruídos
let impRuidosLista = [];

function _escaparRegex(texto) {
    return String(texto || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}



function removerRuidoUI(idx) {
    impRuidosLista.splice(idx, 1);
    renderListaRuidosUI();
}

// [CÓDIGO INSERIDO] - Estado e compilador dos blocos (Legos) de ruído
let impLegoAtual = [];

function atualizarPlaceholderLego() {
    const tipo = el("imp-lego-tipo")?.value;
    const inp = el("imp-lego-valor");
    if (!inp) return;
    const placeholders = {
        texto: "Ex: Aula ",
        num_intervalo: "Ex: 0-9 ou 1-9",
        num_qualquer: "(não precisa digitar)",
        letra_intervalo: "Ex: A-Z ou a-z",
        espaco: "(não precisa digitar)",
        simbolos: "Ex: .-/"
    };
    inp.placeholder = placeholders[tipo] || "";
    inp.disabled = (tipo === "num_qualquer" || tipo === "espaco");
    if (inp.disabled) inp.value = "";
}

// [CÓDIGO MODIFICADO] - Assume padrão 0-9 / A-Z se clicar em + Bloco sem digitar o intervalo
function adicionarBlocoLego() {
    const tipo = el("imp-lego-tipo")?.value || "texto";
    let valor = el("imp-lego-valor")?.value || "";

    // [CÓDIGO INSERIDO] - Valores padrão para intervalos quando o input está vazio
    if (!valor && tipo === "num_intervalo") valor = "0-9";
    if (!valor && tipo === "letra_intervalo") valor = "A-Z";

    if (!["num_qualquer", "espaco"].includes(tipo) && !valor) return;

    impLegoAtual.push({ tipo, valor });
    if (el("imp-lego-valor")) el("imp-lego-valor").value = "";
    renderLegoAtual();
}

function removerBlocoLego(idx) {
    impLegoAtual.splice(idx, 1);
    renderLegoAtual();
}

function limparBlocosLego() {
    impLegoAtual = [];
    renderLegoAtual();
}

function _blocoParaRegex(b) {
    if (b.tipo === "texto") return _escaparRegex(b.valor);
    if (b.tipo === "num_intervalo") return `[${b.valor}]`;
    if (b.tipo === "num_qualquer") return `\\d+`;
    if (b.tipo === "letra_intervalo") return `[${b.valor}]`;
    if (b.tipo === "espaco") return `\\s+`;
    if (b.tipo === "simbolos") return `[${_escaparRegex(b.valor)}]`;
    return _escaparRegex(b.valor);
}

function _blocoLabel(b) {
    if (b.tipo === "texto") return `Texto: "${b.valor}"`;
    if (b.tipo === "num_intervalo") return `Núm: [${b.valor}]`;
    if (b.tipo === "num_qualquer") return `Número (\\d+)`;
    if (b.tipo === "letra_intervalo") return `Letra: [${b.valor}]`;
    if (b.tipo === "espaco") return `Espaço`;
    if (b.tipo === "simbolos") return `Símb: [${b.valor}]`;
    return b.valor;
}

function renderLegoAtual() {
    const div = el("imp-lego-preview");
    if (!div) return;
    if (impLegoAtual.length === 0) {
        div.innerHTML = `<small style="color:#888;">Monte os blocos acima (ex: [Texto: "Aula "] + [Núm: 0-9] + [Núm: 0-9])...</small>`;
        return;
    }
    div.innerHTML = impLegoAtual.map((b, i) => `
        <span style="display:inline-flex; align-items:center; gap:5px; background:var(--purple); color:#fff; padding:3px 8px; border-radius:12px; font-size:0.8rem;">
            ${_blocoLabel(b)}
            <button type="button" onclick="removerBlocoLego(${i})" style="background:none; border:none; color:#fff; cursor:pointer; font-weight:bold; padding:0;">×</button>
        </span>
    `).join("<span>+</span>");
}

function adicionarRuidoUI() {
    // [CÓDIGO EXCLUÍDO]
    // const chk = el("imp-novo-ruido-linha");

    // [CÓDIGO INSERIDO] - Lê o modo selecionado no combobox
    const modo = el("imp-novo-ruido-modo")?.value || "linha";
    let blocos = [...impLegoAtual];

    // Se o usuário digitou no input e clicou direto em salvar sem clicar "+ Bloco"
    if (blocos.length === 0 && el("imp-lego-valor")?.value) {
        blocos.push({ tipo: el("imp-lego-tipo")?.value || "texto", valor: el("imp-lego-valor").value });
        el("imp-lego-valor").value = "";
    }
    if (blocos.length === 0) return;

    const regexGerada = blocos.map(_blocoParaRegex).join("");
    const resumo = blocos.map(_blocoLabel).join(" + ");

    // [CÓDIGO MODIFICADO] - Salva o modo mantendo linha_inteira por compatibilidade
    impRuidosLista.push({
        resumo,
        regex: regexGerada,
        blocos,
        modo,
        linha_inteira: modo === "linha"
    });

    limparBlocosLego();
    renderListaRuidosUI();
};

function renderListaRuidosUI() {
    const div = el("imp-lista-ruidos");
    if (!div) return;
    if (impRuidosLista.length === 0) {
        div.innerHTML = `<small style="color:#888;">Nenhum ruído configurado.</small>`;
        return;
    }
    // [CÓDIGO INSERIDO] - Mapa de rótulos para os 3 modos de exclusão
    const mapaModoTxt = {
        linha: "linha inteira",
        sozinho: "sozinho na linha",
        trecho: "apenas o trecho"
    };
    div.innerHTML = impRuidosLista.map((r, i) => {
        // [CÓDIGO INSERIDO] - Fallback para regras salvas antes da criação do campo 'modo'
        const modoItem = r.modo || (r.linha_inteira ? "linha" : "trecho");
        return `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:5px 8px; background:#f4f4f4; border-radius:4px;">
            <span>
                <b>${r.resumo || r.texto}</b>
                <!-- [CÓDIGO MODIFICADO] - Exibe o modo a partir de mapaModoTxt -->
                <small style="color:var(--purple); margin-left:6px;">(${mapaModoTxt[modoItem] || "apenas o trecho"})</small>
            </span>
            <button type="button" class="btn-icon" style="color:red;" onclick="removerRuidoUI(${i})">✖</button>
        </div>
    `;
    }).join("");
};

// [CÓDIGO INSERIDO] - Coleta as regras visuais (incluindo múltiplos separadores e Legos de ruído)
function coletarConfigParser() {
    // [CÓDIGO INSERIDO] - Monta as regexes da tabela de gabarito a partir da UI
    const gabTituloTxt = (el("imp-ui-gab-titulo")?.value || "").trim();
    const gabTabelaTipo = el("imp-ui-gab-tabela")?.value || "num_ponto";

    const mapaGabTabela = {
        num_ponto: "\\b(\\d{1,3})\\.[ \\t]+(CERTO|ERRADO|Certo|Errado|[A-E])(?=[ \\t\\r\\n]|$)",
        num_hifen: "\\b(\\d{1,3})[ \\t]*-[ \\t]*(CERTO|ERRADO|Certo|Errado|[A-E])(?=[ \\t\\r\\n]|$)",
        num_letra: "\\b(\\d{1,3})[.\\- \\t]+Letra[ \\t]+([A-E])(?=[ \\t\\r\\n]|$)",
        num_espaco: "\\b(\\d{1,3})[ \\t]+(CERTO|ERRADO|Certo|Errado|[A-E])(?=[ \\t\\r\\n]|$)",
        nenhum: ""
    };

    const regexGabTitulo = gabTituloTxt ? `(?im)^\\s*${_escaparRegex(gabTituloTxt)}\\s*$` : "";
    const regexGabTabela = mapaGabTabela[gabTabelaTipo] ?? mapaGabTabela.num_ponto;

    const inicioTipo = el("imp-ui-inicio-q")?.value || "num_meta";
    const altFmt = el("imp-ui-alt-formato")?.value || "fecha_par";
    const altCaixa = el("imp-ui-alt-caixa")?.value || "ambas";
    const gabPadrao = el("imp-ui-gab-padrao")?.value || "auto";
    const comPadrao = el("imp-ui-comentario")?.value ?? "Comentários?[:\\s\\-]*";

    const mapaInicio = {
        num_meta: "(?:^|\\n)\\s*(\\d+)\\s*[\\.\\-–—\\)]\\s*(\\([^)]+\\))",
        num_meta_opc: "(?:^|\\n)\\s*(?:(\\d+)\\s*[\\.\\-–—\\)]\\s*)?(\\([^)]+\\))",
        num_ponto: "(?:^|\\n)\\s*(\\d{1,3})[\\.\\)]\\s+(?=[A-ZÀ-Ú“\"\\(])",
        num_espaco: "(?:^|\\n)\\s*(\\d{1,3})\\s+(?=[A-ZÀ-Ú“\"\\(])"
    };

    const faixaLetra = altCaixa === "maiuscula" ? "A-E" : (altCaixa === "minuscula" ? "a-e" : "A-Ea-e");
    const mapaAlt = {
        fecha_par: `(?:^|\\n|\\s)([${faixaLetra}])\\)`,
        ambos_par: `(?:^|\\n|\\s)\\(([${faixaLetra}])\\)`,
        ponto: `(?:^|\\n)\\s*([${faixaLetra}])\\.\\s+`,
        hifen: `(?:^|\\n)\\s*([${faixaLetra}])\\s*-\\s+`
    };

    const mapaGab = {
        auto: "(?:Gabarito|Gab\\.?|Letra|Correta)[:\\s\\.]+(?:(?:Alternativa|Opção)\\s+)?([A-E]|Certo|Errado|C|E)(?![a-z])",
        gab_simples: "Gabarito[:\\s\\.]+([A-E]|Certo|Errado|C|E)(?![a-z])",
        gab_letra: "Gabarito[:\\s\\.]+Letra\\s+([A-E])(?![a-z])",
        letra_simples: "Letra[:\\s\\.]+([A-E])(?![a-z])",
        nenhum: ""
    };

    const metaSeps = Array.from(document.querySelectorAll(".chk-meta-sep:checked")).map(c => c.value);
    const sepExtras = (el("imp-meta-sep-extra")?.value || "").split(/\s+/).filter(Boolean);
    const metaSeparadores = [...new Set([...metaSeps, ...sepExtras])];

    // [CÓDIGO MODIFICADO] - Compila os 3 modos de exclusão de ruído
    const padroesRuidoStr = impRuidosLista.map(r => {
        const base = r.regex || _escaparRegex(r.texto || "");
        const modo = r.modo || (r.linha_inteira ? "linha" : "trecho");
        if (modo === "sozinho") return `^\\s*(?:${base})\\s*$`;
        if (modo === "linha") return `^.*${base}.*$`;
        return base;
    }).join("\n");

    return {
        regex_questao: mapaInicio[inicioTipo] || mapaInicio.num_meta,
        regex_alternativas: mapaAlt[altFmt] || mapaAlt.fecha_par,
        regex_gabarito: mapaGab[gabPadrao] ?? mapaGab.auto,
        regex_comentario: comPadrao,
        meta_separadores: metaSeparadores.length ? metaSeparadores : ["/"],
        meta_ordem: el("imp-meta-ordem")?.value || "banca,instituicao,ano",
        regex_bloco: el("imp-regex-bloco")?.value.trim() || "",
        extrair_assunto_bloco: Boolean(el("imp-extrair-assunto")?.checked),
        padroes_ruido: padroesRuidoStr,
        banca_padrao: el("imp-global-banca")?.value || "",
        inst_padrao: el("imp-global-inst")?.value || "",
        ano_padrao: el("imp-global-ano")?.value || "",
        assunto_padrao: el("imp-assunto")?.value || "Geral",
        // [CÓDIGO INSERIDO] - Envia as regexes da tabela de gabarito para o backend
        regex_gab_titulo: regexGabTitulo,
        regex_gab_tabela: regexGabTabela,
        ui_builder: {
            // [CÓDIGO INSERIDO] - Salva a seleção da tabela de gabarito no perfil
            gabTituloTxt,
            gabTabelaTipo,

            inicioTipo,
            altFmt,
            altCaixa,
            gabPadrao,
            comPadrao,
            metaSepExtras: el("imp-meta-sep-extra")?.value || "",
            ruidos: impRuidosLista
        }
    };
}

// [CÓDIGO INSERIDO] - Restaura as regras visuais ao selecionar um perfil salvo
function aplicarConfigParser(cfg = {}) {

    const ui = cfg.ui_builder || {};

    // [CÓDIGO INSERIDO] - Restaura título e formato da tabela de gabarito
    if (el("imp-ui-gab-titulo") && ui.gabTituloTxt !== undefined) el("imp-ui-gab-titulo").value = ui.gabTituloTxt;
    if (el("imp-ui-gab-tabela") && ui.gabTabelaTipo) el("imp-ui-gab-tabela").value = ui.gabTabelaTipo;

    
    if (el("imp-ui-inicio-q") && ui.inicioTipo) el("imp-ui-inicio-q").value = ui.inicioTipo;
    if (el("imp-ui-alt-formato") && ui.altFmt) el("imp-ui-alt-formato").value = ui.altFmt;
    if (el("imp-ui-alt-caixa") && ui.altCaixa) el("imp-ui-alt-caixa").value = ui.altCaixa;
    if (el("imp-ui-gab-padrao") && ui.gabPadrao) el("imp-ui-gab-padrao").value = ui.gabPadrao;
    if (el("imp-ui-comentario") && ui.comPadrao !== undefined) el("imp-ui-comentario").value = ui.comPadrao;

    const sepsSalvos = Array.isArray(cfg.meta_separadores) ? cfg.meta_separadores : [cfg.meta_separador || "/"];
    document.querySelectorAll(".chk-meta-sep").forEach(chk => {
        chk.checked = sepsSalvos.includes(chk.value);
    });
    if (el("imp-meta-sep-extra")) el("imp-meta-sep-extra").value = ui.metaSepExtras || "";

    if (el("imp-meta-ordem")) el("imp-meta-ordem").value = cfg.meta_ordem || "banca,instituicao,ano";
    if (el("imp-regex-bloco")) el("imp-regex-bloco").value = cfg.regex_bloco || "QUESTÕES COMENTADAS|LISTA DE QUESTÕES";
    if (el("imp-extrair-assunto")) el("imp-extrair-assunto").checked = Boolean(cfg.extrair_assunto_bloco);

    impRuidosLista = Array.isArray(ui.ruidos) ? [...ui.ruidos] : [];
    renderListaRuidosUI();
}