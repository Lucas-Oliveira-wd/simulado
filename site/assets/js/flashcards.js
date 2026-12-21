
// --- FLASHCARDS ---
function initFC() {
  toggleModeFC("estudo");
  // [CÓDIGO INSERIDO] - Inicializa a árvore de assuntos no modo estudo
  carregarAssuntos('fc-estudo');
}

function toggleModeFC(modo) {
  el("fc-modo-gerenciar").style.display =
    modo === "gerenciar" ? "block" : "none";
  el("fc-modo-estudo").style.display = modo === "estudo" ? "block" : "none";
  if (modo === "gerenciar") renderListaFC();
}

function renderListaFC() {
  let div = el("fc-lista"),
    filtro = el("fc-filtro-ger").value.toLowerCase();
  div.innerHTML = "";
  flashDb
    .filter(
      (f) =>
        f.frente.toLowerCase().includes(filtro) ||
        f.verso.toLowerCase().includes(filtro)
    )
    .forEach((f) => {
      div.innerHTML += `<div class="fc-item-lista"><div style="flex-grow:1" onclick="editarFC('${
        f.id
      }')"><div style="font-weight:bold; font-size:0.85em; color:var(--sec)">${
        f.disciplina
      } > ${f.assunto}</div><div>${f.frente.substring(
        0,
        40
      )}...</div></div><button class="btn-icon" style="color:red" onclick="delFC('${
        f.id
      }')">✖</button></div>`;
    });
}

function editarFC(id) {
  let f = flashDb.find((x) => String(x.id) === String(id));
  if (!f) return;
  el("fc-id").value = f.id;
  el("fc-disciplina").value = f.disciplina;
  carregarAssuntos("fc");
  // [CÓDIGO MODIFICADO] - Carrega os chips corretamente e evita acúmulo de tags antigas
  if (typeof setTags === "function" && Array.isArray(f.assuntos_ids)) {
    setTags("fc", f.assuntos_ids);
    el("fc-assunto").value = "";
  } else {
    el("fc-assunto").value = f.assunto;
  }
  el("fc-frente").value = f.frente;
  el("fc-verso").value = f.verso;
  el("fc-titulo-form").innerText = "Editar Cartão";
}

function limparFormFC() {
  el("fc-form").reset();
  el("fc-id").value = "";
  el("fc-titulo-form").innerText = "Novo Cartão";
  // [CÓDIGO INSERIDO] - Limpa os chips ao resetar o formulário
  if (typeof setTags === "function") setTags("fc", []);
}


async function delFC(id) {
  if (confirm("Excluir Flashcard?")) {
    await fetch(`${API}/flashcards/${id}`, { method: "DELETE" });
    flashDb = await (await fetch(`${API}/flashcards`)).json();
    renderListaFC();
  }
}
// [CÓDIGO MODIFICADO] - Salva Flashcard com suporte a múltiplas tags e edital ativo
el("fc-form").onsubmit = async (e) => {
  e.preventDefault();
  if (typeof adicionarTagInput === "function" && el("fc-assunto").value.trim()) {
    await adicionarTagInput("fc");
  }
  const tagsIds = typeof getTagsIds === "function" ? getTagsIds("fc") : [];

  let obj = {
    id: el("fc-id").value || undefined,
    disciplina: el("fc-disciplina").value,
    assunto: el("fc-assunto").value,
    assuntos_ids: tagsIds,
    edital_id: window.editalAtivoId || "",
    frente: el("fc-frente").value,
    verso: el("fc-verso").value,
  };
  let method = obj.id ? "PUT" : "POST";
  await fetch(`${API}/flashcards`, {
    method: method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(obj),
  });
  const editalParam = window.editalAtivoId ? `&edital_id=${window.editalAtivoId}` : "";
  flashDb = await (await fetch(`${API}/flashcards?t=${Date.now()}${editalParam}`)).json();
  limparFormFC();
  
  // [CÓDIGO MODIFICADO] - Corrigido o nome da função para setTags
  if (typeof setTags === "function") setTags("fc", []);
  
  renderListaFC();
  alert("Flashcard salvo!");
};


// [CÓDIGO INSERIDO] - Estado dos novos modos de revisão
let fcModoAtual = "carrossel";
let fcFila = [];
let fcCompIdx = 0;
let fcCompAcertos = 0;
let fcLigEstado = { pares: [], selEsq: null, selDir: null, acertados: new Set(), erros: 0 };

// [CÓDIGO MODIFICADO] - Inicia o modo selecionado (Carrossel, Comparação ou Ligação)
function iniciarEstudoFC() {
  let disc = el("fc-estudo-disc").value;
  const assuntosMarcados = Array.from(document.querySelectorAll(".chk-fc-assunto-filtro:checked"))
                                .map(chk => normStr(chk.value));

  flashPool = flashDb.filter((f) => {
      const matchDisc = (disc === "" || normStr(f.disciplina) === normStr(disc));
      // [CÓDIGO EXCLUÍDO]
      // const matchAssunto = (assuntosMarcados.length === 0 || assuntosMarcados.includes(normStr(f.assunto)));

      // [CÓDIGO MODIFICADO] - Suporta múltiplas tags separadas por vírgula
      const matchAssunto = (assuntosMarcados.length === 0 || String(f.assunto || "").split(",").some(a => assuntosMarcados.includes(normStr(a))));
      return matchDisc && matchAssunto;
  });

  if (flashPool.length === 0) return alert("Nenhum flashcard encontrado. Cadastre alguns na aba 'Gerenciar'.");

  flashPool = flashPool.sort(() => 0.5 - Math.random());
  fcModoAtual = el("fc-tipo-modo")?.value || "carrossel";
  el("fc-area-jogo").style.display = "block";

  if (fcModoAtual === "carrossel") {
      fcFila = [...flashPool];
      renderCarrosselFC();
  } else if (fcModoAtual === "comparacao") {
      fcCompIdx = 0;
      fcCompAcertos = 0;
      renderComparacaoFC();
  } else if (fcModoAtual === "ligacao") {
      iniciarLigacaoFC();
  }
}

// ==========================================
// MODO 1: CARROSSEL (FINAL DE FILA / DESCARTAR)
// ==========================================
// [CÓDIGO INSERIDO]
function renderCarrosselFC() {
  const container = el("fc-area-jogo");
  if (fcFila.length === 0) {
      container.innerHTML = `
          <div class="card" style="padding:30px; max-width:500px; margin:20px auto; text-align:center;">
              <h3>🎉 Sessão de Carrossel Concluída!</h3>
              <p>Todos os cartões foram descartados da fila.</p>
              <button class="btn-acao" style="width:auto;" onclick="el('fc-area-jogo').style.display='none'">Voltar</button>
          </div>`;
      return;
  }

  const c = fcFila[0];
  const frente = renderMarkup(c.frente);
  const verso = renderMarkup(c.verso);

  container.innerHTML = `
      <h3 style="margin-bottom:15px;">🎠 Restam ${fcFila.length} cartão(ões) na fila</h3>
      <div class="flip-card-container" id="card-carrossel" onclick="this.classList.toggle('virado')" style="margin:0 auto 20px;">
          <div class="flip-card-inner">
              <div class="flip-card-front">
                  <span class="fc-tag">${c.disciplina || "Geral"} > ${c.assunto || "Geral"}</span>
                  <div class="fc-front-content">${frente}</div>
                  <span style="font-size:0.8rem; color:#999; margin-top:20px;">(Clique para virar)</span>
              </div>
              <div class="flip-card-back">
                  <div style="font-size:0.85em; opacity:0.7; border-bottom:1px dashed #ccc; padding-bottom:8px; margin-bottom:10px; font-style:italic;">
                      ${frente}
                  </div>
                  <div class="fc-back-content">${verso}</div>
              </div>
          </div>
      </div>
      <div style="display:flex; justify-content:center; gap:12px; flex-wrap:wrap;">
          <button class="btn-acao" style="background:#f39c12; width:auto;" onclick="carrosselFinalFila()">🔁 Final de Fila</button>
          <button class="btn-acao" style="background:#27ae60; width:auto;" onclick="carrosselDescartar()">✅ Descartar da Sessão</button>
      </div>
  `;
  renderizarMath();
}

function carrosselFinalFila() {
  if (fcFila.length > 1) {
      const atual = fcFila.shift();
      fcFila.push(atual);
  }
  renderCarrosselFC();
}

function carrosselDescartar() {
  fcFila.shift();
  renderCarrosselFC();
}

// ==========================================
// MODO 2: COMPARAÇÃO PAR-A-PAR (DIGITAÇÃO FLEXÍVEL)
// ==========================================
// [CÓDIGO INSERIDO] - Normalização e distância de Levenshtein para tolerância de escrita
function _normComp(str) {
  return String(str || "")
      .replace(/<[^>]+>/g, " ")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^\w\s]/g, "")
      .replace(/\s+/g, " ")
      .trim();
}

function _similaridadeTexto(a, b) {
  const s1 = _normComp(a), s2 = _normComp(b);
  if (!s1 && !s2) return 1;
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;

  const m = s1.length, n = s2.length;
  const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
          const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
          dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
  }
  return 1 - dp[m][n] / Math.max(m, n);
}

function renderComparacaoFC() {
  const container = el("fc-area-jogo");
  if (fcCompIdx >= flashPool.length) {
      const perc = ((fcCompAcertos / flashPool.length) * 100).toFixed(0);
      container.innerHTML = `
          <div class="card" style="padding:30px; max-width:500px; margin:20px auto; text-align:center;">
              <h3>⌨️ Comparação Concluída!</h3>
              <p style="font-size:1.2rem;">Acertos: <b>${fcCompAcertos} / ${flashPool.length}</b> (${perc}%)</p>
              <button class="btn-acao" style="width:auto;" onclick="el('fc-area-jogo').style.display='none'">Voltar</button>
          </div>`;
      return;
  }

  const c = flashPool[fcCompIdx];
  const dir = el("fc-dir-comp")?.value || "verso_frente";
  const exibido = dir === "verso_frente" ? c.verso : c.frente;
  const labelAlvo = dir === "verso_frente" ? "Digite a Frente (Título/Termo):" : "Digite o Verso (Resposta):";

  container.innerHTML = `
      <div class="card" style="max-width:700px; margin:0 auto; padding:20px; text-align:left;">
          <div style="display:flex; justify-content:space-between; font-size:0.85rem; color:var(--sec); margin-bottom:10px;">
              <span><b>${c.disciplina || "Geral"} > ${c.assunto || "Geral"}</b></span>
              <span>Cartão ${fcCompIdx + 1} de ${flashPool.length}</span>
          </div>
          <div style="padding:15px; background:rgba(0,0,0,0.03); border-left:4px solid var(--purple); border-radius:4px; margin-bottom:15px;">
              ${renderMarkup(exibido)}
          </div>
          <label style="font-weight:bold; display:block; margin-bottom:6px;">${labelAlvo}</label>
          <textarea id="fc-comp-input" rows="3" style="width:100%; padding:10px;" placeholder="Digite sua resposta..."></textarea>
          <div style="margin-top:12px; display:flex; gap:10px;">
              <button id="btn-comp-validar" class="btn-acao" style="width:auto; margin:0;" onclick="validarComparacaoFC()">Verificar</button>
              <button id="btn-comp-prox" class="btn-acao" style="width:auto; margin:0; display:none; background:#3498db;" onclick="fcCompIdx++; renderComparacaoFC();">Próximo ➡</button>
          </div>
          <div id="fc-comp-feedback" style="margin-top:15px; display:none;"></div>
      </div>
  `;
  renderizarMath();
  el("fc-comp-input")?.focus();
}

function validarComparacaoFC() {
  const digitado = el("fc-comp-input").value.trim();
  if (!digitado) return alert("Digite uma resposta para verificar.");

  const c = flashPool[fcCompIdx];
  const dir = el("fc-dir-comp")?.value || "verso_frente";
  const esperado = dir === "verso_frente" ? c.frente : c.verso;

  const sim = _similaridadeTexto(digitado, esperado);
  const acertou = sim >= 0.75; // 75% de similaridade já aceita pequenas variações

  if (acertou) fcCompAcertos++;

  // Salva no histórico de acertos/erros do flashcard
  c[acertou ? "acertos" : "erros"] = (c[acertou ? "acertos" : "erros"] || 0) + 1;
  fetch(`${API}/flashcards`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(c),
  }).catch(() => {});

  const fb = el("fc-comp-feedback");
  fb.style.display = "block";
  fb.style.padding = "12px";
  fb.style.borderRadius = "6px";
  fb.style.background = acertou ? "rgba(39, 174, 96, 0.15)" : "rgba(231, 76, 60, 0.15)";
  fb.style.borderLeft = `4px solid ${acertou ? "#27ae60" : "#e74c3c"}`;
  fb.innerHTML = `
      <div style="font-weight:bold; margin-bottom:6px;">
          ${acertou ? "✅ Correto!" : "❌ Incorreto"} (Similaridade: ${(sim * 100).toFixed(0)}%)
      </div>
      <div><b>Gabarito esperado:</b> ${renderMarkup(esperado)}</div>
  `;

  el("fc-comp-input").disabled = true;
  el("btn-comp-validar").style.display = "none";
  el("btn-comp-prox").style.display = "inline-block";
  renderizarMath();
}

// ==========================================
// MODO 3: LIGAÇÃO (TÍTULO × CONTEÚDO)
// ==========================================
// [CÓDIGO INSERIDO]
function iniciarLigacaoFC() {
  const lote = flashPool.slice(0, 6); // Até 6 pares por rodada para manter a tela limpa
  fcLigEstado = {
      pares: lote,
      esq: [...lote].sort(() => 0.5 - Math.random()),
      dir: [...lote].sort(() => 0.5 - Math.random()),
      selEsq: null,
      selDir: null,
      acertados: new Set(),
      erros: 0
  };
  renderLigacaoFC();
}

function renderLigacaoFC() {
  const container = el("fc-area-jogo");
  const { esq, dir, selEsq, selDir, acertados, erros, pares } = fcLigEstado;

  if (acertados.size === pares.length) {
      container.innerHTML = `
          <div class="card" style="padding:30px; max-width:500px; margin:20px auto; text-align:center;">
              <h3>🔗 Todos os pares ligados!</h3>
              <p>Pares corretos: <b>${pares.length}</b> | Tentativas erradas: <b>${erros}</b></p>
              <button class="btn-acao" style="width:auto;" onclick="iniciarEstudoFC()">Nova Rodada</button>
          </div>`;
      return;
  }

  const renderBtn = (item, lado) => {
      const ok = acertados.has(item.id);
      const sel = (lado === "esq" ? selEsq : selDir) === item.id;
      const bg = ok ? "rgba(39,174,96,0.2)" : (sel ? "rgba(52,152,219,0.25)" : "var(--bg-card, #fff)");
      const borda = ok ? "#27ae60" : (sel ? "#3498db" : "#ccc");
      const texto = lado === "esq" ? item.frente : item.verso;

      return `
          <div onclick="${ok ? "" : `selecionarLigacao('${lado}', ${item.id})`}"
               style="padding:12px; margin-bottom:10px; border:2px solid ${borda}; border-radius:6px; background:${bg}; cursor:${ok ? 'default' : 'pointer'}; opacity:${ok ? 0.6 : 1}; text-align:left;">
              ${renderMarkup(texto)}
          </div>`;
  };

  container.innerHTML = `
      <div style="max-width:900px; margin:0 auto;">
          <div style="display:flex; justify-content:space-between; margin-bottom:15px;">
              <h3>🔗 Ligue os Títulos aos Conteúdos</h3>
              <span>Pares: <b>${acertados.size}/${pares.length}</b> | Erros: <b style="color:#e74c3c;">${erros}</b></span>
          </div>
          <div style="display:grid; grid-template-columns: 1fr 1fr; gap:20px;">
              <div>
                  <h4 style="margin-top:0;">Títulos (Frente)</h4>
                  ${esq.map(i => renderBtn(i, "esq")).join("")}
              </div>
              <div>
                  <h4 style="margin-top:0;">Conteúdos (Verso)</h4>
                  ${dir.map(i => renderBtn(i, "dir")).join("")}
              </div>
          </div>
      </div>
  `;
  renderizarMath();
}

function selecionarLigacao(lado, id) {
  if (lado === "esq") fcLigEstado.selEsq = id;
  else fcLigEstado.selDir = id;

  if (fcLigEstado.selEsq !== null && fcLigEstado.selDir !== null) {
      const acertou = fcLigEstado.selEsq === fcLigEstado.selDir;
      const card = fcLigEstado.pares.find(p => p.id === fcLigEstado.selEsq);

      if (acertou) {
          fcLigEstado.acertados.add(fcLigEstado.selEsq);
      } else {
          fcLigEstado.erros++;
      }

      if (card) {
          card[acertou ? "acertos" : "erros"] = (card[acertou ? "acertos" : "erros"] || 0) + 1;
          fetch(`${API}/flashcards`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(card),
          }).catch(() => {});
      }

      fcLigEstado.selEsq = null;
      fcLigEstado.selDir = null;
  }

  renderLigacaoFC();
}

function renderGrid() {
  let container = el("fc-area-jogo");
  
  // Cria o cabeçalho de progresso
  let html = `<h3 id="fc-progresso" style="margin-bottom:20px; text-align:center">Revisando ${flashPool.length} cartões</h3>`;
  
  // Abre o container do Grid
  html += `<div class="fc-grid-container">`;

  flashPool.forEach((c, index) => {
      // --- Lógica do Alfinete Aleatório Inline ---
      const posicoes = ["0%", "25%", "50%", "75%", "100%"];
      const posRandom = posicoes[Math.floor(Math.random() * posicoes.length)];
      const styleAlfinete = `background-position: center ${posRandom}`;
      // -------------------------------------------

      // Formata quebras de linha
      let frente = renderMarkup(c.frente);
      let verso = renderMarkup(c.verso);

      html += `
      <div class="fc-card-wrapper" id="card-${index}" onclick="virarCartaGrid(this)">
          <div class="flip-card-inner">

          <div class="alfinetes" style="${styleAlfinete}"></div>    

              <div class="flip-card-front">
                  
                  <span class="fc-tag">${c.disciplina} > ${c.assunto}</span>
                  <div class="fc-content-front">${frente}</div>
                  <span style="font-size:0.8rem; margin-top:auto; display:block; padding-top:20px">(Clique para virar)</span>
              </div>

              <div class="flip-card-back">
                  <div class="fc-content-front-recap" style="font-size: 0.85em; opacity: 0.7; border-bottom: 1px dashed #ccc; padding-bottom: 10px; margin-bottom: 10px; font-style: italic; color: var(--sec);">
                    ${frente}
                  </div>
                  <div class="fc-content-back">${verso}</div>
                  
                  <div class="fc-botoes-internos" onclick="event.stopPropagation()">
                      <button class="btn-acao" style="background:#e74c3c; width:auto" onclick="respGrid('${c.id}', false, ${index})">Errei 😓</button>
                      <button class="btn-acao" style="background:#27ae60; width:auto" onclick="respGrid('${c.id}', true, ${index})">Acertei 🤩</button>
                  </div>
              </div>

          </div>
      </div>`;
  });

  html += `</div>`; // Fecha Grid
  container.innerHTML = html;

  // [CÓDIGO INSERIDO] Renderiza as fórmulas após injetar o Grid no HTML
  renderizarMath();
}

function renderCard() {
  if (flashIdx >= flashPool.length) {
    el("fc-area-jogo").style.display = "none";
    return alert("Revisão Concluída!");
  }

  // --- LÓGICA DO ALFINETE ALEATÓRIO ---
  const pinoEl = el("alfinetes"); // Certifique-se que a div tem id="alfinetes"
  if (pinoEl) {
      // As 5 posições verticais possíveis (0%, 25%, 50%, 75%, 100%)
      const posicoes = ["0%", "25%", "50%", "75%", "100%"];
      
      // Sorteia um índice de 0 a 4
      const indiceAleatorio = Math.floor(Math.random() * posicoes.length);
      
      // Aplica a posição: Center (horizontal) + Posição Sorteada (vertical)
      pinoEl.style.backgroundPosition = `center ${posicoes[indiceAleatorio]}`;
  }
  // -------------------------------------

  let c = flashPool[flashIdx];
  el("fc-progresso").innerText = `Cartão ${flashIdx + 1} de ${
    flashPool.length
  }`;
  el("fc-front-tag").innerText = `${c.disciplina} > ${c.assunto}`;
  el("fc-front-content").innerHTML = renderMarkup(c.frente);


  // --- MODIFICADO: O conteúdo do verso agora concatena o conteúdo da frente no topo ---
  // --- EXCLUÍDO: el("fc-back-content").innerHTML = c.verso.replace(/\n/g, "<br>"); ---
  el("fc-back-content").innerHTML = `
    <div style="font-size: 0.85em; opacity: 0.7; border-bottom: 1px dashed #ccc; padding-bottom: 10px; margin-bottom: 10px; font-style: italic;">
        ${renderMarkup(c.frente)}
    </div>
    ${c.verso.replace(/\n/g, "<br>")}
  `;
  // --- FIM DA MODIFICAÇÃO ---

  el("card-ativo").classList.remove("virado");
  el("fc-botoes").classList.remove("visivel");
}

function virarCartaGrid(elemento) {
    let inner = elemento.querySelector(".flip-card-inner");
    elemento.classList.toggle("virado");
}

function virarCarta() {
  el("card-ativo").classList.toggle("virado");
  if (el("card-ativo").classList.contains("virado"))
    el("fc-botoes").classList.add("visivel");
}

async function respGrid(id, acertou, index) {
  // 1. Atualiza no servidor (sem await para ser rápido visualmente)
  let c = flashDb.find(x => String(x.id) === String(id));
  if(c) {
      c[acertou ? "acertos" : "erros"]++;
      fetch(`${API}/flashcards`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(c),
      });
  }

  // 2. Efeito visual de "Concluído"
  let cardDiv = el(`card-${index}`);
  
  // Animação de saída
  cardDiv.style.transition = "all 0.5s ease";
  cardDiv.style.transform = "scale(0.8)";
  cardDiv.style.opacity = "0";

  // Remove do DOM após animação
  setTimeout(() => {
      cardDiv.remove();
      
      // Atualiza contagem
      let restantes = document.querySelectorAll('.fc-card-wrapper').length;
      // Se ainda tem cartas, atualiza o texto
      if (restantes > 0) {
        el("fc-progresso").innerText = `Restam ${restantes} cartões`;
      } else {
        alert("Revisão Concluída! 🎉");
        el("fc-area-jogo").style.display = "none"; // <--- A CORREÇÃO: Esconde a mesa
      }
  }, 500);
}

async function respFC(acertou) {
  let c = flashPool[flashIdx];
  c[acertou ? "acertos" : "erros"]++;
  await fetch(`${API}/flashcards`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(c),
  });
  flashIdx++;
  renderCard();
}

function abrirCriadorFlashcard(elementoBotao) {
  // 1. Limpa os campos (Manual, como você pediu)
  document.getElementById('modal-front').value = "";
  document.getElementById('modal-back').value = "";
  document.getElementById('modal-tag').value = ""; 

  // 2. Exibe o Modal
  const overlay = document.getElementById('modal-flashcard-overlay');
  overlay.style.display = 'flex';

  // 3. Inicializa o arraste (Drag)
  arrastarElemento(document.getElementById("modal-janela"));
}

// [CÓDIGO INSERIDO] - Função de renderização para impressão/PDF de Resumos
// [CÓDIGO MODIFICADO] - Função de renderização para impressão/PDF de Resumos
function imprimirResumoFC() {
    let disc = el("fc-estudo-disc").value;
    const assuntosMarcados = Array.from(document.querySelectorAll(".chk-fc-assunto-filtro:checked"))
                                  .map(chk => normStr(chk.value));

    let filtrados = flashDb.filter((f) => {
        const matchDisc = (disc === "" || normStr(f.disciplina) === normStr(disc));
        const matchAssunto = (assuntosMarcados.length === 0 || assuntosMarcados.includes(normStr(f.assunto)));
        return matchDisc && matchAssunto;
    });

    if (filtrados.length === 0) return alert("Nenhum resumo encontrado para os filtros selecionados.");

    // 1. Lógica de Agrupamento por Assunto
    let agrupados = {};
    filtrados.forEach(f => {
        let assunto = f.assunto || "Geral";
        if (!agrupados[assunto]) {
            agrupados[assunto] = [];
        }
        agrupados[assunto].push(f);
    });

    // 2. Montagem do HTML Base e Estilos
    let html = `
    <!DOCTYPE html>
    <html lang="pt-br">
    <head>
        <meta charset="UTF-8">
        <title>Resumo - ${disc ? disc : 'Geral'}</title>
        <script>
            window.MathJax = {
                tex: { inlineMath: [['$', '$'], ['\\\\(', '\\\\)']], displayMath: [['$$', '$$'], ['\\\\[', '\\\\]']], processEscapes: true },
                /* [CORREÇÃO] Retornando ao padrão: o MathJax DEVE processar listas e parágrafos */
                options: { skipHtmlTags: ['script', 'noscript', 'style', 'textarea', 'pre'], ignoreHtmlClass: 'mathjax-ignore' }
            };
        </script>
        <script id="MathJax-script" async src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js"></script>
        <style>
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 20px; line-height: 1.6; color: #333; }
            h1 { text-align: center; color: #2c3e50; border-bottom: 2px solid #3498db; padding-bottom: 10px; margin-bottom: 30px; }
            
            .assunto-header { color: #2c3e50; border-bottom: 2px solid #27ae60; padding-bottom: 5px; margin-top: 40px; margin-bottom: 20px; text-transform: uppercase; page-break-after: avoid; }
            .resumo-item { margin-bottom: 25px; padding: 15px; border: 1px solid #ecf0f1; border-radius: 8px; page-break-inside: avoid; background-color: #f9f9f9; }
            .frente-titulo { font-size: 1.15em; font-weight: bold; margin-bottom: 15px; color: #2980b9; border-bottom: 1px dashed #bdc3c7; padding-bottom: 8px; }
            .frente-titulo p { margin: 0; } 
            .verso-corpo { color: #2c3e50; padding-left: 10px; border-left: 3px solid #3498db; }
            
            table { width: 100%; border-collapse: collapse; margin-top: 10px; }
            th, td { border: 1px solid #bdc3c7; padding: 8px; text-align: left; }
            th { background-color: #ecf0f1; }
            
            @media print {
                body { margin: 0; background: white; }
                .resumo-item { border: 1px solid #ccc; background-color: transparent; margin-bottom: 15px; }
                .assunto-header { margin-top: 25px; }
                @page { margin: 1.5cm; }
                
                /* [CORREÇÃO] Esconde os textos brutos que o leitor de tela do navegador sobrepõe às fórmulas */
                mjx-assistive-mml, .MathJax_Preview, .MathJax_Hover_Frame { display: none !important; }
            }
        </style>
    </head>
    <body>
        <h1>Resumo de Estudo ${disc ? '- ' + disc : ''}</h1>
    `;

    // 3. Iteração pelos Assuntos Agrupados
    for (let assunto in agrupados) {
        html += `<h2 class="assunto-header">${assunto}</h2>`;

        agrupados[assunto].forEach(f => {
            let frenteHtml = f.frente;
            let versoHtml = f.verso;

            html += `
                <div class="resumo-item">
                    <div class="frente-titulo">${frenteHtml}</div>
                    <div class="verso-corpo">${versoHtml}</div>
                </div>
            `;
        });
    }

    html += `
        <script>
            window.onload = function() {
                setTimeout(() => {
                    window.print();
                }, 1500); 
            };
        </script>
    </body>
    </html>
    `;

    let printWindow = window.open('', '_blank');
    printWindow.document.write(html);
    printWindow.document.close();
}