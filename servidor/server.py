from flask import Flask, render_template, redirect, request, url_for, jsonify, send_from_directory
from flask_cors import CORS
import os
import pdfplumber
import re
import uuid
import json
import numpy as np

# [CÓDIGO INSERIDO] - Importação necessária no topo do arquivo server.py
import html

# [CÓDIGO INSERIDO] - Importação do módulo SQLite
from database import (
    inicializar_banco,
    normalizar_texto_para_banco,
    carregar_questoes_db,
    inserir_questao_db,
    atualizar_questao_db,
    salvar_lista_questoes_db,
    excluir_questao_db,
    carregar_textos_db,
    salvar_texto_db,
    atualizar_texto_db,
    excluir_texto_db,
    carregar_flashcards_db,
    inserir_flashcard_db,
    atualizar_flashcard_db,
    excluir_flashcard_db,
    registrar_resposta_db,
    listar_historico_db,
    salvar_anotacao_db,
    atualizar_anotacao_db,
    excluir_anotacao_db,
    listar_anotacoes_db,
    extrair_opcoes_db,
    listar_editais_db,
    criar_edital_db,
    ativar_edital_db,
    listar_assuntos_edital_db,
    vincular_assunto_edital_db,
    desvincular_assunto_edital_db,

# [CÓDIGO INSERIDO] - Funções de taxonomia (Disciplinas e Assuntos Pai/Filho)
    listar_disciplinas_db,
    criar_disciplina_db,
    renomear_disciplina_db,
    excluir_disciplina_db,
    listar_assuntos_db,
    criar_assunto_db,
    atualizar_assunto_db,
    excluir_assunto_db,

# [CÓDIGO INSERIDO] - Funções de Resumos
    carregar_resumos_db,
    inserir_resumo_db,
    atualizar_resumo_db,
    registrar_leitura_resumo_db,
    excluir_resumo_db,

    atualizar_edital_db,

    listar_perfis_pdf_db,
    salvar_perfil_pdf_db,
    excluir_perfil_pdf_db
)

app = Flask(__name__)
CORS(app)

# [CÓDIGO INSERIDO] - Inicializa o banco SQLite ao iniciar o servidor
inicializar_banco()


# --- CONFIGURAÇÕES ---
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# [CÓDIGO INSERIDO] - Redireciona prints e erros do servidor para log.txt em tempo real
import sys
LOG_FILE = os.path.join(BASE_DIR, "log.txt")
sys.stdout = open(LOG_FILE, "a", encoding="utf-8", buffering=1)
sys.stderr = sys.stdout

DB_DIR = os.path.join(BASE_DIR, "../banco_de_dados")
UPLOAD_FOLDER = os.path.join(DB_DIR, "img", "q_img")
# [CÓDIGO INSERIDO] - Pasta dedicada para imagens inseridas no meio de textos, comentários, resumos e flashcards
INLINE_IMG_FOLDER = os.path.join(DB_DIR, "img", "inline")
os.makedirs(INLINE_IMG_FOLDER, exist_ok=True)
ARQ_CONFIG = os.path.join(DB_DIR, "config_sistema.json")
# [CÓDIGO INSERIDO] - Arquivo para salvar o plano de estudos montado
ARQ_PLANO = os.path.join(DB_DIR, "plano_estudos.json")

if not os.path.exists(UPLOAD_FOLDER):
    os.makedirs(UPLOAD_FOLDER, exist_ok=True)


# --- FUNÇÕES DE CONFIGURAÇÃO E PLANO ---
def carregar_config():
    if os.path.exists(ARQ_CONFIG):
        with open(ARQ_CONFIG, 'r', encoding='utf-8') as f:
            return json.load(f)
    return {"disciplinas_bloqueadas": [], "pesos_prova": {}}


def salvar_config(config):
    with open(ARQ_CONFIG, 'w', encoding='utf-8') as f:
        json.dump(config, f, ensure_ascii=False, indent=4)


# [CÓDIGO INSERIDO] - Salvar e carregar o plano de estudos
def carregar_plano():
    if os.path.exists(ARQ_PLANO):
        with open(ARQ_PLANO, 'r', encoding='utf-8') as f:
            return json.load(f)
    return {"grade": {}, "horas_por_disciplina": {}}


def salvar_plano(plano):
    with open(ARQ_PLANO, 'w', encoding='utf-8') as f:
        json.dump(plano, f, ensure_ascii=False, indent=4)


# [CÓDIGO INSERIDO] - Lógica Matemática MCDA: TOPSIS
def calcular_topsis(matriz_decisao, pesos_criterios, objetivos_criterios):
    """
    matriz_decisao: np.array onde linhas são disciplinas e colunas são critérios
    pesos_criterios: lista de pesos para os critérios (importância de cada critério)
    objetivos_criterios: lista de strings ('maximizacao' ou 'minimizacao')
    """
    # 1. Normalização da matriz
    norm_matrix = matriz_decisao / np.sqrt((matriz_decisao ** 2).sum(axis=0))

    # 2. Matriz ponderada
    weighted_matrix = norm_matrix * pesos_criterios

    # 3. Soluções ideais (Ideal Positiva e Ideal Negativa)
    # Lógica baseada em maximização/minimização
    v_ideal_pos = []
    v_ideal_neg = []

    for i, obj in enumerate(objetivos_criterios):
        if obj == 'maximizacao':
            # Para maximização (ex: Peso na Prova), o ideal positivo é o MÁXIMO
            v_ideal_pos.append(np.max(weighted_matrix[:, i]))
            v_ideal_neg.append(np.min(weighted_matrix[:, i]))
        else:
            # Para minimização (ex: Desempenho), o ideal positivo é o MÍNIMO (prioriza o que está pior)
            v_ideal_pos.append(np.min(weighted_matrix[:, i]))
            v_ideal_neg.append(np.max(weighted_matrix[:, i]))

    v_ideal_pos = np.array(v_ideal_pos)
    v_ideal_neg = np.array(v_ideal_neg)

    # 4. Cálculo das distâncias
    dist_pos = np.sqrt(((weighted_matrix - v_ideal_pos) ** 2).sum(axis=1))
    dist_neg = np.sqrt(((weighted_matrix - v_ideal_neg) ** 2).sum(axis=1))

    # 5. Proximidade relativa (Score final)
    scores = dist_neg / (dist_pos + dist_neg)
    return scores


# [CÓDIGO MODIFICADO] - Substituído TOPSIS por SAW para tratar variáveis binárias corretamente
def calcular_saw(matriz_decisao, pesos_brutos, objetivos_criterios):
    """
    matriz_decisao: np.array (disciplinas x critérios)
    pesos_criterios: lista de pesos (soma deve ser 1.0)
    objetivos_criterios: ['maximizacao', 'minimizacao', ...]
    """

    # [CÓDIGO INSERIDO] - Normalização interna dos pesos (Soma = 1.0)
    # Isso torna irrelevante se o usuário digitou valores proporcionais ou normalizados
    soma_pesos = np.sum(pesos_brutos)
    pesos_criterios = np.array(pesos_brutos) / soma_pesos if soma_pesos != 0 else pesos_brutos


    # 1. Normalização Linear (Escalar)
    # r_ij = x_ij / max(x_j) para maximização
    # r_ij = min(x_j) / x_ij para minimização
    norm_matrix = np.zeros_like(matriz_decisao, dtype=float)

    for j in range(matriz_decisao.shape[1]):
        coluna = matriz_decisao[:, j]
        max_v = np.max(coluna)
        min_v = np.min(coluna)
        delta = max_v - min_v

        if delta == 0:
            norm_matrix[:, j] = 1.0 if max_v != 0 else 0.0
            continue

        if objetivos_criterios[j] == 'maximizacao':
            # Benefício: r = 1
            norm_matrix[:, j] = (coluna - min_v) / delta
        else:
            # [CÓDIGO MODIFICADO] - Custo (Inversão Linear): r = -1
            # Mantém a distância proporcional entre os pontos original e transformado
            norm_matrix[:, j] = (max_v - coluna) / delta

    # [CÓDIGO EXCLUÍDO (Lógica TOPSIS baseada em distância euclidiana)]:
    # norm_matrix = matriz_decisao / np.sqrt((matriz_decisao ** 2).sum(axis=0))
    # dist_pos = np.sqrt(((weighted_matrix - v_ideal_pos) ** 2).sum(axis=1))

    # 2. Soma Ponderada (Score Final)
    # S_i = Σ (w_j * r_ij)
    scores = np.dot(norm_matrix, pesos_criterios)

    return scores


# --- FUNÇÕES UTILITÁRIAS ---
def garantir_diretorio():
    if not os.path.exists(DB_DIR): os.makedirs(DB_DIR, exist_ok=True)


def limpar(texto):
    return str(texto).strip() if texto else ""

# --- NOVA FUNÇÃO: LIMPEZA PROFUNDA AO SALVAR ---
def normalizar_texto_para_banco(texto):
    if not texto: return ""
    txt = str(texto)

    # [CÓDIGO INSERIDO] - Remove caracteres de controle ilegais para o Excel (ASCII 0-31)
    # Mantém apenas \t (9), \n (10) e \r (13). O \x0c (decimal 12) é removido aqui.
    txt = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', '', txt)

    # 1. Remove caracteres de retorno de carro do Windows (\r)
    txt = txt.replace('\r\n', '\n').replace('\r', '\n')

    # 2. Remove espaços em branco no final de cada linha
    txt = re.sub(r'[ \t]+\n', '\n', txt)

    # Remove espaços em branco no início de cada linha
    txt = re.sub(r'\n[ \t]+', '\n', txt)

    # 3. Colapsa 3 ou mais quebras de linha em apenas 1 (para manter parágrafo, mas sem buracos)
    txt = re.sub(r'\n{3,}', '\n\n', txt)

    return txt.strip()


def normalizar_para_comparacao(texto):
    if not texto: return ""
    texto_sem_tags = re.sub(r'<[^>]+>', '', str(texto))
    # Remove TUDO que não for letra ou número (espaços, tabs, quebras de linha, pontuação)
    # Isso gera uma string "pura" para comparação infalível

    # [CÓDIGO INSERIDO] - Decodifica entidades HTML (ex: &quot; volta a ser ")
    # antes da remoção de caracteres não-alfanuméricos.
    texto_decodificado = html.unescape(texto_sem_tags)

    return re.sub(r'[\W_]+', '', texto_decodificado).lower().strip()


def sanitizar_texto(texto):
    if not texto: return ""

    # [CÓDIGO INSERIDO] - Substituição de aspas simples e duplas por entidades HTML.
    # Isso evita que o frontend corte o texto ao inseri-lo dentro de atributos value="..." nas tags <input>.
    texto = texto.replace('"', '&quot;').replace("'", '&#39;')

    # Remove hifens soltos de quebra de página
    texto = re.sub(r'-\s*\n\s*', '', texto)

    linhas = [l.strip() for l in texto.split('\n') if l.strip()]
    if not linhas: return ""
    resultado = []
    for i in range(len(linhas)):
        atual = linhas[i]
        if i < len(linhas) - 1:
            proxima = linhas[i + 1]
            pontuacao_final = re.search(r'[.:?!;]$', atual)

            # Verifica se a próxima linha parece um novo bloco (começa com letra maiúscula ou número)
            # [CÓDIGO MODIFICADO] - Atualizado o regex para reconhecer as novas entidades HTML (&quot; e &#39;) introduzidas acima
            # [CÓDIGO EXCLUÍDO]
            # comeca_novo_bloco = re.match(r'^(?:[A-Z"\'\(]|\d+\.|[a-e]\))', proxima)
            comeca_novo_bloco = re.match(r'^(?:[A-Z"\'\(]|&quot;|&#39;|\d+\.|[a-e]\))', proxima)

            if not pontuacao_final and not comeca_novo_bloco:
                resultado.append(atual + " ")
            elif pontuacao_final and comeca_novo_bloco:
                resultado.append(atual + "\n")
            else:
                resultado.append(atual + " ")
        else:
            resultado.append(atual)
    return "".join(resultado).strip()


def gerar_assinatura(q):
    return (
        normalizar_para_comparacao(q.get('enunciado')),
        normalizar_para_comparacao(q.get('alt_a')),
        normalizar_para_comparacao(q.get('alt_b')),
        normalizar_para_comparacao(q.get('alt_c')),
        normalizar_para_comparacao(q.get('alt_d')),
        normalizar_para_comparacao(q.get('alt_e'))
    )



# [CÓDIGO MODIFICADO] - Trata títulos com capitular quebrada (ex: G\nABARITO) e evita falsos positivos em frases
def extrair_mapa_gabaritos_local(texto_bloco, regex_gab_titulo="", regex_gab_tabela="", regex_bloco=""):
    mapa = {}
    if not regex_gab_tabela:
        return mapa

    trecho_gab = texto_bloco
    if regex_gab_titulo:
        m_ini = re.search(regex_gab_titulo, texto_bloco)
        # [CÓDIGO INSERIDO] - Fallback para título com letra capitular separada por quebra de linha (ex: "G\nABARITO")
        if not m_ini:
            regex_cap = re.sub(r'([A-Za-zÀ-ÿ])([A-Za-zÀ-ÿ]{3,})', r'\1\\s*\2', regex_gab_titulo, count=1)
            m_ini = re.search(regex_cap, texto_bloco)

        if m_ini:
            trecho_gab = texto_bloco[m_ini.end():]
            # [CÓDIGO MODIFICADO] - Encerra no delimitador de bloco, em título capitular (Q C\nUESTÕES) ou na 1ª questão comentada
            # [CÓDIGO MODIFICADO] - Aceita também meia-risca (–) e travessão (—)
            padroes_fim = [r'(?im)^\s*Q\s+C\s*\r?\n\s*UESTÕES\b', r'(?m)^\s*1\s*[\.\-–—\)]\s*\(']
            if regex_bloco:
                padroes_fim.insert(0, rf'(?im)^\s*(?:{regex_bloco})\b')
            for pf in padroes_fim:
                m_fim = re.search(pf, trecho_gab)
                if m_fim:
                    trecho_gab = trecho_gab[:m_fim.start()]
                    break

        # [CÓDIGO EXCLUÍDO]
        # print(f"[DEBUG TRECHO_GAB] regex_titulo={repr(regex_gab_titulo)} | regex_bloco={repr(regex_bloco)}")
        # print(
        #     f"[DEBUG TRECHO_GAB] achou_ini={bool(m_ini) if regex_gab_titulo else False} | tam_bloco={len(texto_bloco)} | tam_trecho={len(trecho_gab)}")
        # print(f"[DEBUG TRECHO_GAB] inicio_trecho={repr(trecho_gab[:150])}")

    matches = re.finditer(regex_gab_tabela, trecho_gab)
    for m in matches:
        # [CÓDIGO INSERIDO] - Só aceita se após a letra vier outro número, quebra de linha ou fim do trecho
        resto = trecho_gab[m.end():]
        if not re.match(r'[ \t]*(?:[\|\-–][ \t]*)?(?:\d+|$|\r?\n)', resto):
            continue
        val = m.group(2).upper()
        if val == "CERTO": val = "C"
        elif val == "ERRADO": val = "E"
        mapa[m.group(1)] = val
    return mapa


# [CÓDIGO INSERIDO] - Parser universal guiado pelas regras customizadas do perfil
def parsear_questoes_custom(texto_bruto, cfg, mapa_externo=None):
    texto = texto_bruto or ""

    # 1. Remoção de ruídos customizados (um padrão/texto por linha)
    padroes_ruido = (cfg.get("padroes_ruido") or "").strip()
    if padroes_ruido:
        for linha in padroes_ruido.splitlines():
            pat = linha.strip()
            if not pat:
                continue
            try:
                texto = re.sub(pat, "", texto, flags=re.MULTILINE | re.IGNORECASE)
            except re.error:
                texto = texto.replace(pat, "")

    texto = re.sub(r'\n{3,}', '\n\n', texto)

    # 2. Segmentação opcional por blocos para extrair assunto do título
    extrair_assunto = bool(cfg.get("extrair_assunto_bloco", False))
    regex_bloco_str = (cfg.get("regex_bloco") or r'(?:QUESTÕES\s+COMENTADAS|LISTA\s+(?:DE|E)\s+QUESTÕES)').strip()

    if extrair_assunto and regex_bloco_str:
        padrao_bloco = re.compile(rf'((?:{regex_bloco_str})(?:.|\n)+?)(?=(?:{regex_bloco_str})|$)', re.IGNORECASE)
        blocos = [m.group(1) for m in padrao_bloco.finditer(texto)] or [texto]
    else:
        blocos = [texto]

    # 3. Parâmetros configuráveis de extração
    regex_q_str = (cfg.get("regex_questao") or r'(?:^|\n)\s*(\d+)\s*[\.\-–—\)]\s*(\([^)]+\))').strip()
    regex_alt_str = (cfg.get("regex_alternativas") or r'(?:^|\n|\s)\(?([A-E])\)').strip()
    regex_gab_str = (cfg.get("regex_gabarito") or r'(?:Gabarito|Gab\.?|Letra|Correta)[:\s\.]+(?:Alternativa\s+)?([A-E]|Certo|Errado|C|E)(?![a-z])').strip()
    regex_com_str = (cfg.get("regex_comentario") or r'Comentários?[:\s\-]*').strip()
    # [CÓDIGO MODIFICADO] - Aceita uma lista de separadores definida pelo usuário
    meta_seps = cfg.get("meta_separadores")
    if not isinstance(meta_seps, list) or not meta_seps:
        meta_seps = [(cfg.get("meta_separador") or "/").strip()]
    regex_meta_sep = "|".join(re.escape(s) for s in meta_seps if s)
    meta_ordem = [x.strip().lower() for x in (cfg.get("meta_ordem") or "banca,instituicao,ano").split(",") if x.strip()]

    pattern_q = re.compile(regex_q_str, re.MULTILINE | re.IGNORECASE)
    questoes = []

    for bloco in blocos:
        assunto_atual = cfg.get("assunto_padrao") or "Geral"
        if extrair_assunto:
            m_tit = re.match(rf'((?:{regex_bloco_str}).+?)(?:\n|$)', bloco.strip(), re.IGNORECASE)
            if m_tit:
                linha_tit = m_tit.group(1).strip()
                if "-" in linha_tit:
                    partes_t = [p.strip() for p in linha_tit.split("-") if p.strip()]
                    if len(partes_t) >= 2:
                        assunto_atual = partes_t[1].title()

        # [CÓDIGO EXCLUÍDO]
        # mapa_local = extrair_mapa_gabaritos_local(bloco)

        # [CÓDIGO MODIFICADO] - Envia as regras do frontend para o extrator da tabela de gabarito
        mapa_local = extrair_mapa_gabaritos_local(
            bloco,
            regex_gab_titulo=(cfg.get("regex_gab_titulo") or "").strip(),
            regex_gab_tabela=(cfg.get("regex_gab_tabela") or "").strip(),
            regex_bloco=regex_bloco_str
        )
        matches = list(pattern_q.finditer(bloco))

        for i, m in enumerate(matches):
            grupos = m.groups()
            q_num = str(i + 1)
            q_meta = ""

            if len(grupos) >= 2:
                q_num = grupos[0] or str(i + 1)
                q_meta = grupos[1] or ""
            elif len(grupos) == 1:
                if grupos[0] and grupos[0].isdigit():
                    q_num = grupos[0]
                else:
                    q_meta = grupos[0] or ""

            meta_dict = {
                "banca": cfg.get("banca_padrao") or "",
                "instituicao": cfg.get("inst_padrao") or "",
                "ano": cfg.get("ano_padrao") or ""
            }
            if q_meta:
                # [CÓDIGO MODIFICADO] - Extrai ano apenas com 4 dígitos (1900-2099)
                m_ano = re.search(r'\b(?:19|20)\d{2}\b', q_meta)
                ano_detectado = m_ano.group(0) if m_ano else ""
                if ano_detectado:
                    meta_dict["ano"] = ano_detectado

                # [CÓDIGO MODIFICADO] - Divide os metadados usando todos os separadores escolhidos na UI
                limpo = q_meta.strip("() ")
                partes = [p.strip() for p in re.split(regex_meta_sep, limpo) if p.strip()] if regex_meta_sep else [
                    limpo]
                # [CÓDIGO INSERIDO] - Remove o token do ano isolado das partes para não cair em instituição/banca
                if ano_detectado:
                    partes = [p for p in partes if p != ano_detectado]

                for idx_c, campo in enumerate(meta_ordem):

                    # [CÓDIGO INSERIDO] - Impede que o ano de 4 dígitos já encontrado seja sobrescrito por texto/UF
                    if campo == "ano" and ano_detectado:
                        continue

                    if idx_c < len(partes) and campo in meta_dict:
                        meta_dict[campo] = partes[idx_c]

            start_idx = m.end()
            end_idx = matches[i + 1].start() if i + 1 < len(matches) else len(bloco)
            corpo_bruto = bloco[start_idx:end_idx]
            corpo_bruto = re.split(r'\n\s*Gabarito\s+1[\.\s]', corpo_bruto, flags=re.IGNORECASE)[0]

            gabarito = ""
            if regex_gab_str:
                m_gabs = list(re.finditer(regex_gab_str, corpo_bruto, re.IGNORECASE))
                if m_gabs:
                    g_raw = m_gabs[-1].group(1).upper()
                    gabarito = "C" if g_raw in ("CERTO", "C") else ("E" if g_raw in ("ERRADO", "E") else g_raw)

            q_idx_norm = str(int(q_num)) if q_num.isdigit() else q_num
            # [CÓDIGO INSERIDO] - Rastreia a origem do gabarito atribuído
            origem_gab = "regex_corpo" if gabarito else "vazio"
            if not gabarito and mapa_externo and q_idx_norm in mapa_externo:
                gabarito = mapa_externo[q_idx_norm]
                origem_gab = "mapa_externo"
            elif not gabarito and q_num in mapa_local:
                gabarito = mapa_local[q_num]
                origem_gab = "mapa_local"

            if q_num in ("9", "10", "11", "19", "21"):
                print(
                    f"[DEBUG GAB] Q{q_num} | gab='{gabarito}' | origem={origem_gab} | mapa_local={mapa_local.get(q_num)}")

            comentario_extraido = ""
            corpo_sem_com = corpo_bruto
            if regex_com_str:
                partes_com = re.split(regex_com_str, corpo_bruto, maxsplit=1, flags=re.IGNORECASE)
                corpo_sem_com = partes_com[0].strip()
                if len(partes_com) > 1:
                    comentario_extraido = partes_com[1].strip()

            partes_alt = re.split(regex_alt_str, corpo_sem_com, flags=re.IGNORECASE)
            alts = {"A": "", "B": "", "C": "", "D": "", "E": ""}
            if len(partes_alt) > 2:
                tipo = "ME"
                enunciado = sanitizar_texto(partes_alt[0].strip())
                for k in range(1, len(partes_alt), 2):
                    letra = partes_alt[k].upper()
                    if letra in alts and k + 1 < len(partes_alt):
                        alts[letra] = sanitizar_texto(partes_alt[k + 1].strip())
            else:
                tipo = "CE"
                enunciado = sanitizar_texto(corpo_sem_com)

            if enunciado:
                questoes.append({
                    "temp_id": str(uuid.uuid4()),
                    "banca": meta_dict["banca"],
                    "instituicao": meta_dict["instituicao"],
                    "ano": meta_dict["ano"],
                    "assunto": assunto_atual,
                    "enunciado": enunciado,
                    "alt_a": alts["A"], "alt_b": alts["B"], "alt_c": alts["C"],
                    "alt_d": alts["D"], "alt_e": alts["E"],
                    "gabarito": gabarito,
                    "dificuldade": "Médio",
                    "tipo": tipo,
                    "imagem": "",
                    "comentarios": comentario_extraido
                })

    return questoes


# Nova função para processar o PDF de respostas
def extrair_gabarito_externo(texto):
    if not texto: return {}
    mapa = {}

    # [CÓDIGO INSERIDO] - Lógica para o formato tabular do CEBRASPE (Item ... Gabarito ...)
    # Procura a linha de números e a linha de respostas logo abaixo
    linhas = texto.split('\n')
    for i in range(len(linhas) - 1):
        linha_atual = linhas[i].strip()
        if re.search(r'(?i)^Item\s+', linha_atual):
            num_line = re.sub(r'(?i)^Item\s+', '', linha_atual)
            gab_line = ""
            # Procura a linha "Gabarito" nas próximas 2 linhas para garantir o par
            for j in range(i + 1, min(i + 3, len(linhas))):
                if re.search(r'(?i)^Gabarito\s+', linhas[j].strip()):
                    gab_line = re.sub(r'(?i)^Gabarito\s+', '', linhas[j].strip())
                    break

            if num_line and gab_line:
                numeros = num_line.split()
                respostas = gab_line.split()
                # Pareia os números com as respostas correspondentes
                for n, r in zip(numeros, respostas):
                    # Filtra o '0' que o Cebraspe usa como preenchimento de tabela no PDF
                    if n.isdigit() and int(n) > 0:
                        mapa[str(int(n))] = r.upper()

    # [CÓDIGO MODIFICADO] - Fallback para layouts padrão (1 A, 2 B...) expandido para X (anulada)
    # padrao = re.compile(r'(?i)(?:^|\s)(\d{1,3})[\s\.\-]+\s*([A-E])(?!\w)')
    padrao = re.compile(r'(?i)(?:^|\s)(\d{1,3})[\s\.\-]+\s*([A-EX])(?!\w)')
    matches = padrao.findall(texto)

    for q_num, letra in matches:
        chave = str(int(q_num))
        # Adiciona apenas se não foi capturado pela lógica tabular acima
        if chave not in mapa and int(chave) < 200:
            mapa[chave] = letra.upper()

    return mapa

def extrair_texto_pdf(caminho_arquivo, modo_prova=False):
    texto = ""
    with pdfplumber.open(caminho_arquivo) as pdf:
        for page in pdf.pages:
            if modo_prova:
                largura = page.width
                altura = page.height
                meio = largura / 2

                # Define as áreas de recorte (esquerda e direita) com margem de segurança
                caixa_esq = (0, 0, meio - 5, altura)
                caixa_dir = (meio + 5, 0, largura, altura)

                texto_esq = page.crop(caixa_esq).extract_text() or ""
                texto_dir = page.crop(caixa_dir).extract_text() or ""

                # Junta garantindo que a coluna esquerda venha antes da direita por página
                texto += texto_esq + "\n" + texto_dir + "\n"
            else:
                texto += (page.extract_text() or "") + "\n"
    return texto


# --- CRUD BASE ---
def verificar_questoes():
    inicializar_banco()

# [CÓDIGO INSERIDO] - Wrapper usada pela rota /upload-pdf
def carregar_questoes(edital_id=None, filtros=None):
    return carregar_questoes_db(edital_id=edital_id, filtros=filtros)


def salvar_questoes(dados):
    salvar_lista_questoes_db(dados)


def inserir_questao(nova, edital_id=None):
    return inserir_questao_db(nova, edital_id=edital_id)


def verificar_tabela_textos():
    inicializar_banco()


def carregar_todos_textos():
    return carregar_textos_db()


def salvar_novo_texto(novo_texto):
    try:
        return salvar_texto_db(novo_texto)
    except Exception as e:
        print(f"--- ERRO AO SALVAR TEXTO NO SQLITE: {e} ---")
        return False


def verificar_flashcards():
    inicializar_banco()


def carregar_flashcards(edital_id=None):
    return carregar_flashcards_db(edital_id=edital_id)


def extrair_opcoes_do_banco(edital_id=None):
    return extrair_opcoes_db(edital_id=edital_id)


def verificar_caderno_anotacoes():
    inicializar_banco()


#Função para gerar id automático
def obter_proximo_id(valores):
    """
    Recebe uma lista de valores brutos (números, strings ou None)
    e retorna o maior valor numérico encontrado + 1.
    """
    if not valores:
        return 1
    # Filtra apenas o que pode ser convertido em número positivo
    ids = [int(v) for v in valores if v is not None and str(v).isdigit()]
    return max(ids) + 1 if ids else 1


def verificar_historico():
    inicializar_banco()


def gerar_cronograma_inteligente(disciplinas_df, slots_disponiveis):
    """
    disciplinas_df: DataFrame com ['materia', 'score_topsis', 'carga_horaria_total']
    slots_disponiveis: Lista de tuplas/objetos com (dia, horario)
    """

    # --- CÓDIGO INSERIDO: Ordenação por Ranking TOPSIS ---
    # Garante que a prioridade de preenchimento siga o ranking
    disciplinas = disciplinas_df.sort_values(by='score_topsis', ascending=False).to_dict('records')
    # -----------------------------------------------------

    cronograma = {}
    horas_alocadas = {d['materia']: 0 for d in disciplinas}
    ultimo_assunto_dia = {dia: None for dia in set(d for d, h in slots_disponiveis)}

    # ----------------------------------------------------

    # --- CÓDIGO EXCLUÍDO (SIMULADO) ---
    # for slot in slots_disponiveis:
    #     materia = disciplinas_ordenadas_alfabeticamente[i]
    #     cronograma[slot] = materia
    # ----------------------------------

    for dia, horario in slots_disponiveis:
        materia_escolhida = "Descanso"

        for d in disciplinas:
            nome = d['materia']

            # --- CÓDIGO INSERIDO: Lógica de Validação de Restrições ---

            # 1. Verifica se a matéria ainda tem carga horária pendente
            if horas_alocadas[nome] >= d['carga_horaria_total']:
                continue

            # 2. Verifica se a matéria já atingiu o limite diário (Espaçamento/Fadiga)
            blocos_hoje = list(cronograma.values()).count((dia, nome))  # Simulação de busca

            # 3. Inteligência de Sequência (Blocagem)
            # Se começamos uma matéria, devemos terminar o bloco mínimo antes de trocar

            # 4. Se passou nas validações e é a top rank, seleciona
            materia_escolhida = nome
            break
            # ---------------------------------------------------------

        cronograma[(dia, horario)] = materia_escolhida
        if materia_escolhida != "Descanso":
            horas_alocadas[materia_escolhida] += 0.5
            ultimo_assunto_dia[dia] = materia_escolhida

    return cronograma



# --- ROTAS ---

# [CÓDIGO INSERIDO] - Salvar customização visual e banca padrão do edital
@app.route("/editais/<int:edital_id>", methods=["PUT"])
def atualizar_edital(edital_id):
    data = request.json or {}
    ok = atualizar_edital_db(
        edital_id=edital_id,
        titulo_sistema=data.get("titulo_sistema", ""),
        banca_padrao=data.get("banca_padrao", ""),
        cor_primaria=data.get("cor_primaria", "#006837"),
        cor_destaque=data.get("cor_destaque", "#f39c12"),
    )
    return jsonify({"status": "Atualizado"}) if ok else (jsonify({"erro": "Edital não encontrado"}), 404)

# [CÓDIGO INSERIDO] - Rota para cálculo de horas via TOPSIS
@app.route("/plan/calculate", methods=["POST"])
def calculate_plan_hours():
    try:
        data = request.json
        horas_totais = float(data["horas_semanais"])
        criterios_user = data["criterios"]
        pesos_globais = data["pesos_globais"]
        edital_id = data.get("edital_id")

        # [CÓDIGO EXCLUÍDO] - Leitura antiga via openpyxl (ARQ_HISTORICO)
        # verificar_historico()
        # questoes_db = carregar_questoes()
        # mapa_questoes = {str(q['id']): q for q in questoes_db if q['id'] is not None}
        # wb = load_workbook(ARQ_HISTORICO, data_only=True);
        # ws = wb.active
        # hist = [] ...

        # [CÓDIGO INSERIDO] - Busca histórico já cruzado com disciplinas via SQLite
        hist = listar_historico_db(edital_id=edital_id)

        disciplinas, matriz = [], []

        for c in criterios_user:
            d = c['disciplina']
            disciplinas.append(d)
            peso_prova = float(c['valor_prova'])

            # [CÓDIGO MODIFICADO] - Usa as chaves 'resultado' e 'disciplina' retornadas por listar_historico_db
            # tentativas = [h['res'] for h in hist if h['disc'] == d]
            tentativas = [h['resultado'] for h in hist if h['disciplina'] == d]
            taxa_acerto = sum(tentativas) / len(tentativas) if tentativas else 0.5

            valor_tipo = float(c['valor_tipo'])
            matriz.append([peso_prova, taxa_acerto, valor_tipo])

        objetivos = ["maximizacao", "minimizacao", "maximizacao"]
        scores = calcular_saw(np.array(matriz), pesos_globais, objetivos)

        total_score = sum(scores)
        resultado = {}
        for i, d in enumerate(disciplinas):
            porcentagem = (scores[i] / total_score) if total_score > 0 else 0
            resultado[d] = round((porcentagem * horas_totais) * 2) / 2

        return jsonify(resultado)
    except KeyError as ek:
        return jsonify({"erro": f"Chave ausente: {str(ek)}"}), 400
    except Exception as e:
        return jsonify({"erro": str(e)}), 500


# [CÓDIGO INSERIDO] - Salvar e Carregar Plano
@app.route("/plan", methods=["GET", "POST"])
def manage_plan():
    if request.method == "POST":
        salvar_plano(request.json)
        return jsonify({"status": "Plano salvo"})
    return jsonify(carregar_plano())


@app.route("/config", methods=["GET", "POST"])
def handle_config():
    if request.method == "POST": salvar_config(request.json); return jsonify({"status": "OK"})
    return jsonify(carregar_config())


@app.route("/historico", methods=["POST"])
def registrar_resposta():
    data = request.json
    try:
        # [CÓDIGO EXCLUÍDO] - Gravação antiga via openpyxl (ARQ_HISTORICO)
        # verificar_historico()
        # wb = load_workbook(ARQ_HISTORICO)
        # ws = wb.active
        # valores_id = [r[0].value for r in ws.iter_rows(min_row=2)]
        # proximo_id = obter_proximo_id(valores_id)
        # ws.append([proximo_id, data_atual, data.get("questao_id"), data.get("alternativa_marcada")])
        # wb.save(ARQ_HISTORICO)

        # [CÓDIGO INSERIDO] - Gravação direta no SQLite
        proximo_id = registrar_resposta_db(
            data.get("questao_id"),
            data.get("alternativa_marcada")
        )
        return jsonify({"status": "Resposta logada!", "id": proximo_id}), 201
    except Exception as e:
        return jsonify({"erro": str(e)}), 500


@app.route("/historico", methods=["GET"])
def listar_historico():
    try:
        # [CÓDIGO EXCLUÍDO] - Leitura antiga via openpyxl (ARQ_HISTORICO)
        # verificar_historico()
        # questoes_db = carregar_questoes()
        # mapa_questoes = {str(q['id']): q for q in questoes_db if q['id'] is not None}
        # wb = load_workbook(ARQ_HISTORICO, data_only=True)
        # ws = wb.active ...

        # [CÓDIGO INSERIDO] - Leitura via LEFT JOIN SQLite
        edital_id = request.args.get("edital_id")
        logs = listar_historico_db(edital_id=edital_id)
        return jsonify(logs)
    except Exception as e:
        return jsonify({"erro": str(e)}), 500


@app.route('/img/q_img/<filename>')
def serve_image(filename):
    return send_from_directory(UPLOAD_FOLDER, filename)

# [CÓDIGO INSERIDO] - Servir e receber upload de imagens inline
@app.route('/img/inline/<filename>')
def serve_inline_image(filename):
    return send_from_directory(INLINE_IMG_FOLDER, filename)


@app.route('/upload-img-inline', methods=['POST'])
def upload_img_inline():
    arq = request.files.get('file')
    if not arq or not arq.filename:
        return jsonify({"erro": "Nenhuma imagem enviada"}), 400

    ext = arq.filename.rsplit('.', 1)[-1].lower() if '.' in arq.filename else 'png'
    if ext not in ('png', 'jpg', 'jpeg', 'gif', 'webp'):
        ext = 'png'

    nome_img = f"{uuid.uuid4()}.{ext}"
    arq.save(os.path.join(INLINE_IMG_FOLDER, nome_img))
    return jsonify({"url": f"/img/inline/{nome_img}", "filename": nome_img}), 201

def serve_image(filename): return send_from_directory(UPLOAD_FOLDER, filename)


@app.route("/anotacoes", methods=["POST"])
def salvar_anotacao():
    data = request.json
    try:
        # [CÓDIGO EXCLUÍDO] - Gravação antiga via openpyxl (ARQ_ANOTACOES)
        # verificar_caderno_anotacoes()
        # wb = load_workbook(ARQ_ANOTACOES)
        # ws = wb.active ...
        # wb.save(ARQ_ANOTACOES)

        # [CÓDIGO INSERIDO] - Inserção direta no SQLite
        proximo_id = salvar_anotacao_db(
            data.get("questao_id"),
            data.get("disciplina"),
            data.get("assunto"),
            data.get("anotacao")
        )
        return jsonify({"status": "Anotação salva!", "id": proximo_id}), 201
    except Exception as e:
        return jsonify({"erro": str(e)}), 500


@app.route("/anotacoes", methods=["PUT", "DELETE"])
def gerenciar_anotacoes():
    data = request.json
    alvo_id = data.get("id")
    if not alvo_id:
        return jsonify({"erro": "ID não informado"}), 400

    try:
        # [CÓDIGO EXCLUÍDO] - Edição/Exclusão antiga via openpyxl (ARQ_ANOTACOES)
        # wb = load_workbook(ARQ_ANOTACOES)
        # ws = wb.active ...
        # wb.save(ARQ_ANOTACOES)

        # [CÓDIGO INSERIDO] - Atualização/Exclusão direta no SQLite
        if request.method == "DELETE":
            if excluir_anotacao_db(alvo_id):
                return jsonify({"status": "Removido"})
            return jsonify({"erro": "Anotação não encontrada no banco"}), 404

        if request.method == "PUT":
            if atualizar_anotacao_db(alvo_id, data.get("anotacao")):
                return jsonify({"status": "Atualizado"})
            return jsonify({"erro": "Anotação não encontrada no banco"}), 404
    except Exception as e:
        return jsonify({"erro": str(e)}), 500


@app.route("/anotacoes", methods=["GET"])
def listar_anotacoes():
    try:
        # [CÓDIGO EXCLUÍDO] - Leitura antiga via openpyxl (ARQ_ANOTACOES)
        # verificar_caderno_anotacoes()
        # wb = load_workbook(ARQ_ANOTACOES, data_only=True)
        # ws = wb.active ...

        # [CÓDIGO INSERIDO] - Leitura direta no SQLite
        return jsonify(listar_anotacoes_db())
    except Exception as e:
        return jsonify({"erro": f"Falha ao ler anotações: {str(e)}"}), 500

@app.route("/questoes", methods=["GET"])
def get_q():
    # [CÓDIGO MODIFICADO] - Filtragem, hidratação de texto_apoio e ordenação executadas via SQLite
    edital_id = request.args.get('edital_id')
    filtros = {
        "id": request.args.get('id', '').strip(),
        "texto": request.args.get('texto', '').strip(),
        "banca": request.args.get('banca', '').strip(),
        "instituicao": request.args.get('instituicao', '').strip(),
        "disciplina": request.args.get('disciplina', '').strip(),
        "assunto": request.args.get('assunto', '').strip(),
        "dificuldade": request.args.get('dificuldade', '').strip(),
        "sort_by": request.args.get('sort_by', 'id').strip(),
        "sort_dir": request.args.get('sort_dir', 'DESC').strip(),

        # [CÓDIGO INSERIDO] - Parâmetros de ordenação
        "order_by": request.args.get("order_by", "").strip(),
        "order_dir": request.args.get("order_dir", "desc").strip().lower(),
    }

    dados = carregar_questoes_db(edital_id=edital_id, filtros=filtros)

    page = request.args.get('page')
    if page:
        try:
            page = int(page)
            per_page = 50
            total_items = len(dados)
            total_pages = (total_items + per_page - 1) // per_page

            if page > total_pages and total_pages > 0:
                page = total_pages
            if page < 1:
                page = 1

            start = (page - 1) * per_page
            end = start + per_page

            return jsonify({
                "items": dados[start:end],
                "total": total_items,
                "pagina_atual": page,
                "total_paginas": total_pages if total_pages > 0 else 1
            })
        except ValueError:
            pass

    return jsonify(dados)

@app.route("/questoes", methods=["POST"])
def post_q():
    from datetime import datetime

    nova = {}
    arq = None
    if request.content_type and request.content_type.startswith('multipart'):
        nova = request.form.to_dict()
        arq = request.files.get('imagem_file')
    else:
        nova = request.json

    edital_id = nova.get("edital_id") or request.args.get("edital_id")
    dados = carregar_questoes_db()

    if arq and arq.filename:
        ext = arq.filename.rsplit('.', 1)[1].lower()
        nome_img = f"{uuid.uuid4()}.{ext}"
        arq.save(os.path.join(UPLOAD_FOLDER, nome_img))
        nova["imagem"] = nome_img
    else:
        nova["imagem"] = nova.get("imagem", "")

    if not nova.get("data_insercao"):
        nova["data_insercao"] = datetime.now().strftime("%d/%m/%Y %H:%M")

    sig = gerar_assinatura(nova)
    if any(gerar_assinatura(q) == sig for q in dados):
        return jsonify({"erro": "Duplicada"}), 409

    nova.update({"respondidas": 0, "acertos": 0})
    # [CÓDIGO MODIFICADO] - Inserção instantânea no SQLite
    novo_id = inserir_questao_db(nova, edital_id=edital_id)

    return jsonify({"mensagem": "Salvo", "id": novo_id}), 201


@app.route("/questoes", methods=["PUT"])
def put_q():
    load = {}
    arq = None
    if request.content_type and request.content_type.startswith('multipart'):
        load = request.form.to_dict()
        arq = request.files.get('imagem_file')
    else:
        load = request.json

    if isinstance(load, list):
        salvar_lista_questoes_db(load)
        return jsonify({"status": "ok"})

    dados = carregar_questoes_db()
    for q in dados:
        if str(q["id"]) == str(load["id"]):
            img_antiga = q.get("imagem", "")
            q.update(load)
            if arq and arq.filename:
                ext = arq.filename.rsplit('.', 1)[1].lower()
                nome_img = f"{uuid.uuid4()}.{ext}"
                arq.save(os.path.join(UPLOAD_FOLDER, nome_img))
                q["imagem"] = nome_img
            else:
                if not load.get("imagem"):
                    q["imagem"] = img_antiga

            # [CÓDIGO INSERIDO] - Garante que assuntos_ids e edital_id cheguem ao database.py
            if "assuntos_ids" in request.form:
                q["assuntos_ids"] = request.form.get("assuntos_ids")
            if "edital_id" in request.form:
                q["edital_id"] = request.form.get("edital_id")

            atualizar_questao_db(q)
            return jsonify({"status": "Atualizado"})
    return jsonify({"erro": "404"}), 404

@app.route("/check-duplicidade", methods=["POST"])
def check_dup():
    payload = request.json
    sig = gerar_assinatura(payload)
    if not payload.get("enunciado"):
        return jsonify({"existe": False})
    dados = carregar_questoes_db()
    return jsonify({"existe": any(gerar_assinatura(q) == sig for q in dados)})


@app.route("/questoes/<string:id>", methods=["DELETE"])
def del_q(id):
    try:
        # [CÓDIGO MODIFICADO] - Delete direto por ID no SQLite
        if not excluir_questao_db(id):
            return jsonify({"status": "Questão não encontrada"}), 404
        return jsonify({"status": "Removido"})
    except Exception as e:
        print(f"Erro ao excluir: {e}")
        return jsonify({"erro": str(e)}), 500

@app.route("/flashcards", methods=["GET", "POST", "PUT"])
def handle_fc():
    try:
        if request.method == "GET":
            # [CÓDIGO MODIFICADO] - Leitura SQLite com filtro opcional de edital
            edital_id = request.args.get("edital_id")
            return jsonify(carregar_flashcards_db(edital_id=edital_id))

        load = request.json
        if request.method == "POST":
            edital_id = load.get("edital_id") or request.args.get("edital_id")
            novo_id = inserir_flashcard_db(load, edital_id=edital_id)
            return jsonify({"mensagem": "Salvo", "id": novo_id}), 201

        if request.method == "PUT":
            if atualizar_flashcard_db(load):
                return jsonify({"status": "Atualizado"})
            return jsonify({"erro": "404"}), 404

    except Exception as e:
        print(f"Erro Flashcards: {e}")
        return jsonify({"erro": str(e)}), 500


@app.route("/flashcards/<string:id>", methods=["DELETE"])
def del_fc(id):
    excluir_flashcard_db(id)
    return jsonify({"status": "Ok"})


# [CÓDIGO INSERIDO] - Rotas de Resumos
@app.route("/resumos", methods=["GET", "POST", "PUT"])
def rota_resumos():
    if request.method == "GET":
        edital_id = request.args.get("edital_id", "").strip()
        return jsonify(carregar_resumos_db(edital_id=edital_id or None))

    dados = request.json or {}
    if request.method == "POST":
        novo_id = inserir_resumo_db(dados, edital_id=dados.get("edital_id"))
        return jsonify({"status": "Criado", "id": novo_id})

    if request.method == "PUT":
        ok = atualizar_resumo_db(dados)
        return jsonify({"status": "Atualizado"}) if ok else (jsonify({"erro": "404"}), 404)


@app.route("/resumos/<int:rid>", methods=["DELETE"])
def rota_del_resumo(rid):
    excluir_resumo_db(rid)
    return jsonify({"status": "Excluído"})


@app.route("/resumos/<int:rid>/leitura", methods=["POST"])
def rota_leitura_resumo(rid):
    ok, leituras = registrar_leitura_resumo_db(rid)
    if not ok:
        return jsonify({"erro": "404"}), 404
    return jsonify({"status": "OK", "leituras": leituras})


@app.route("/upload-pdf", methods=["POST"])
def upload_pdf():

    f = request.files.get('file');
    f_gab = request.files.get('gabarito')  # [INSERIDO]

    disciplina = request.form.get('disciplina', '')
    is_prova = request.form.get('is_prova') == 'true'

    if not f: return jsonify({"erro": "Sem arquivo"}), 400
    # [CÓDIGO EXCLUÍDO]
    # if not is_prova and not disciplina:
    #     return jsonify({"erro": "⚠️ Erro: Nenhuma disciplina selecionada."}), 400

    # [CÓDIGO INSERIDO] - Lê a configuração customizada enviada pelo frontend
    config_parser = {}
    raw_cfg = request.form.get('config_parser', '').strip()
    if raw_cfg:
        try:
            config_parser = json.loads(raw_cfg)
        except Exception:
            config_parser = {}

    p = os.path.join(BASE_DIR, "temp.pdf");
    p_gab = os.path.join(BASE_DIR, "temp_gab.pdf")  # [INSERIDO]

    f.save(p)
    try:
        mapa_externo = {}
        # [INSERIDO] Processamento do arquivo de gabarito se enviado
        if f_gab:
            f_gab.save(p_gab)
            texto_gab = extrair_texto_pdf(p_gab, False)
            mapa_externo = extrair_gabarito_externo(texto_gab)
            if os.path.exists(p_gab): os.remove(p_gab)

        texto_pdf = extrair_texto_pdf(p, is_prova)
        # [CÓDIGO EXCLUÍDO]
        # novas = parsear_questoes(texto_pdf, disciplina, is_prova, mapa_externo);

        # [CÓDIGO MODIFICADO] - Parser customizado como motor único
        novas = parsear_questoes_custom(texto_pdf, config_parser, mapa_externo)
        banco = carregar_questoes();
        sigs = {gerar_assinatura(q) for q in banco}
        for n in novas: n['ja_cadastrada'] = gerar_assinatura(n) in sigs

        return jsonify(novas)
    except Exception as e:
        import traceback
        print("--- ERRO NO PROCESSAMENTO DO PDF ---")
        traceback.print_exc()
        return jsonify({"erro": str(e)}), 500
    finally:
        if os.path.exists(p): os.remove(p)


@app.route("/opcoes-dinamicas", methods=["GET"])
def get_opcoes():
    # [CÓDIGO MODIFICADO] - Passa edital_id opcional para filtrar disciplinas e assuntos
    edital_id = request.args.get("edital_id")
    return jsonify(extrair_opcoes_db(edital_id=edital_id))


@app.route("/textos", methods=["GET", "POST", "PUT", "DELETE"])
def handle_textos():
    if request.method == "GET":
        return jsonify(carregar_textos_db())

    if request.method == "POST":
        data = request.json
        if not data.get("conteudo"):
            return jsonify({"erro": "Vazio"}), 400

        novo = {
            "id": str(uuid.uuid4()),
            "titulo": data.get("titulo", "Sem Título"),
            "conteudo": data.get("conteudo")
        }
        if salvar_texto_db(novo):
            return jsonify(novo), 201
        return jsonify({"erro": "Erro ao salvar no banco"}), 500

    if request.method == "PUT":
        data = request.json
        if atualizar_texto_db(data.get("id"), data.get("titulo"), data.get("conteudo")):
            return jsonify({"status": "Atualizado"})
        return jsonify({"erro": "Texto não encontrado"}), 404

    if request.method == "DELETE":
        data = request.json
        if excluir_texto_db(data.get("id")):
            return jsonify({"status": "Excluído"})
        return jsonify({"erro": "ID não encontrado"}), 404


# [CÓDIGO INSERIDO] - Rotas para gerenciamento de Editais e árvore Edital > Disciplina > Assuntos
@app.route("/editais", methods=["GET", "POST"])
def handle_editais():
    if request.method == "GET":
        return jsonify(listar_editais_db())

    data = request.json
    nome = (data.get("nome") or "").strip()
    if not nome:
        return jsonify({"erro": "Nome do edital é obrigatório"}), 400

    try:
        novo_id = criar_edital_db(
            nome=nome,
            titulo_sistema=data.get("titulo_sistema", ""),
            banca_padrao=data.get("banca_padrao", ""),
            clonar_de_id=data.get("clonar_de_id")
        )
        return jsonify({"status": "Criado", "id": novo_id}), 201
    except Exception as e:
        return jsonify({"erro": str(e)}), 400


@app.route("/editais/<int:edital_id>/ativar", methods=["PUT"])
def ativar_edital(edital_id):
    if ativar_edital_db(edital_id):
        return jsonify({"status": "Edital ativado"})
    return jsonify({"erro": "Edital não encontrado"}), 404


@app.route("/editais/<int:edital_id>/assuntos", methods=["GET", "POST", "DELETE"])
def handle_edital_assuntos(edital_id):
    if request.method == "GET":
        return jsonify(listar_assuntos_edital_db(edital_id))

    data = request.json
    disciplina = (data.get("disciplina") or "").strip()
    assunto = (data.get("assunto") or "").strip()
    if not disciplina or not assunto:
        return jsonify({"erro": "Disciplina e assunto são obrigatórios"}), 400

    if request.method == "POST":
        vincular_assunto_edital_db(edital_id, disciplina, assunto)
        return jsonify({"status": "Vinculado"}), 201

    if request.method == "DELETE":
        desvincular_assunto_edital_db(edital_id, disciplina, assunto)
        return jsonify({"status": "Desvinculado"})

# [CÓDIGO INSERIDO] - Rotas de Taxonomia (Disciplinas e Assuntos Pai/Filho)
@app.route("/disciplinas", methods=["GET", "POST"])
def handle_disciplinas():
    if request.method == "GET":
        return jsonify(listar_disciplinas_db())

    data = request.json
    nome = (data.get("nome") or "").strip()
    if not nome:
        return jsonify({"erro": "Nome da disciplina é obrigatório"}), 400
    try:
        novo_id = criar_disciplina_db(nome)
        return jsonify({"status": "Criada", "id": novo_id}), 201
    except Exception as e:
        return jsonify({"erro": str(e)}), 400


@app.route("/disciplinas/<int:disc_id>", methods=["PUT", "DELETE"])
def handle_disciplina_item(disc_id):
    if request.method == "DELETE":
        if excluir_disciplina_db(disc_id):
            return jsonify({"status": "Excluída"})
        return jsonify({"erro": "Disciplina não encontrada"}), 404

    data = request.json
    nome = (data.get("nome") or "").strip()
    if not nome:
        return jsonify({"erro": "Novo nome é obrigatório"}), 400
    if renomear_disciplina_db(disc_id, nome):
        return jsonify({"status": "Atualizada"})
    return jsonify({"erro": "Disciplina não encontrada"}), 404


@app.route("/assuntos", methods=["GET", "POST"])
def handle_assuntos():
    if request.method == "GET":
        return jsonify(listar_assuntos_db())

    data = request.json
    nome = (data.get("nome") or "").strip()
    if not nome:
        return jsonify({"erro": "Nome do assunto é obrigatório"}), 400
    try:
        novo_id = criar_assunto_db(
            nome=nome,
            parent_id=data.get("parent_id"),
            disciplinas_ids=data.get("disciplinas_ids", [])
        )
        return jsonify({"status": "Criado", "id": novo_id}), 201
    except Exception as e:
        return jsonify({"erro": str(e)}), 400


@app.route("/assuntos/<int:assunto_id>", methods=["PUT", "DELETE"])
def handle_assunto_item(assunto_id):
    if request.method == "DELETE":
        if excluir_assunto_db(assunto_id):
            return jsonify({"status": "Excluído"})
        return jsonify({"erro": "Assunto não encontrado"}), 404

    data = request.json
    ok, msg = atualizar_assunto_db(
        assunto_id=assunto_id,
        nome=data.get("nome"),
        parent_id=data.get("parent_id", "MANTER"),
        disciplinas_ids=data.get("disciplinas_ids")
    )
    if ok:
        return jsonify({"status": msg})
    return jsonify({"erro": msg}), 400


# [CÓDIGO INSERIDO] - Rotas de Perfis de Extração de PDF
@app.route("/perfis-pdf", methods=["GET", "POST"])
def handle_perfis_pdf():
    if request.method == "GET":
        return jsonify(listar_perfis_pdf_db())
    dados = request.json or {}
    if not (dados.get("nome") or "").strip():
        return jsonify({"erro": "Nome do perfil é obrigatório"}), 400
    salvar_perfil_pdf_db(dados)
    return jsonify({"status": "Guardado"}), 201


@app.route("/perfis-pdf/<int:pid>", methods=["DELETE"])
def del_perfil_pdf(pid):
    return jsonify({"status": "Excluído"}) if excluir_perfil_pdf_db(pid) else (jsonify({"erro": "404"}), 404)


if __name__ == "__main__":
    # O host '0.0.0.0' libera o acesso para qualquer dispositivo na mesma rede
    app.run(host='0.0.0.0', port=5000, debug=True)

