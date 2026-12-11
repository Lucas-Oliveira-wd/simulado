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
)

app = Flask(__name__)
CORS(app)

# [CÓDIGO INSERIDO] - Inicializa o banco SQLite ao iniciar o servidor
inicializar_banco()


# --- CONFIGURAÇÕES ---
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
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


# --- RECONSTRUÇÃO DE TEXTO ---
def reconstruir_header_logico(texto, disciplina=""):

    if disciplina == "Contabilidade Gerencial" or disciplina == "Contabilidade de Custos":
        # CÓDIGO MODIFICADO: O pattern agora proíbe quebras de linha dentro dos grupos através de [^\r\n]*.
        # Cada grupo de palavras (G2 e G4) é interrompido obrigatoriamente no fim da linha.
        # G1: Linha 1 (Letras) | G2: Linha 2 (Palavras) | G3: Linha 3 (Letras) | G4: Linha 4 (Palavras)
        pattern = r"([A-ZÀ-Ú \t\-\–—]+)[\r\n]+\s*((?:QUESTÕES|ISTA|UESTÕES|LISTA)[^\r\n]*)[\r\n]+\s*([A-ZÀ-Ú \t\-\–—]+)[\r\n]+\s*([A-ZÀ-Ú \t]+)(?:\r?\n|$)"


        def resolver_match_cg(m):
            # CÓDIGO INSERIDO: Extração segura de até 4 grupos
            grupos = m.groups()

            # CÓDIGO INSERIDO: Atribuição direta para as 4 linhas detectadas
            raw_letras_l1 = grupos[0] or ""
            raw_palavras_l2 = grupos[1] or ""
            raw_letras_l3 = grupos[2] or ""
            raw_palavras_l4 = grupos[3] or ""

            # Unifica as pilhas de peças: L1+L3 (Letras) e L2+L4 (Palavras)
            raw_letras = (raw_letras_l1.strip() + " " + raw_letras_l3.strip()).strip()
            raw_palavras = (raw_palavras_l2.strip() + " " + raw_palavras_l4.strip()).strip()


            # Processa a intercalação com suporte a acentos e travessões
            matches_guia = list(re.finditer(r'([A-ZÀ-Ú]|\-|–|—)', raw_letras))
            palavras_quebradas = raw_palavras.split()
            stopwords = ["VERBAL", "TRAIÇOEIROS", "PARA", "COM", "DE", "DA", "DO", "DOS", "DAS",
                "EM", "QUE", "SE", "E", "O", "A", "AO", "AOS", "NAS", "NOS"]

            resultado_final = ""
            idx_p2 = 0

            # CÓDIGO MODIFICADO: Loop de encaixe peça por peça (letra -> palavra).
            for i, match in enumerate(matches_guia):
                token = match.group(1)

                # CÓDIGO INSERIDO: Antes de usar uma letra, verifica se as próximas palavras são stopwords.
                # Se forem, elas são encaixadas direto, sem consumir o token atual.
                while idx_p2 < len(palavras_quebradas):
                    palavra_candidata = palavras_quebradas[idx_p2].upper().strip(".,:;")
                    if palavra_candidata in stopwords:
                        resultado_final += palavras_quebradas[idx_p2] + " "
                        idx_p2 += 1
                    else:
                        break

                termo_para_adicionar = token
                if token not in ['-', '–', '—']:
                    # Encaixa a letra (token) no início da próxima palavra disponível.
                    if idx_p2 < len(palavras_quebradas):
                        termo_para_adicionar = token + palavras_quebradas[idx_p2]
                        idx_p2 += 1
                else:
                    # Normaliza hífens e travessões para o padrão do parser.
                    termo_para_adicionar = "-"

                resultado_final += termo_para_adicionar

                # Mantém o espaçamento original entre as peças se houver espaço no buffer de letras.
                if i < len(matches_guia) - 1:
                    if matches_guia[i + 1].start() > match.end():
                        resultado_final += " "

            # Adiciona qualquer sobra de palavras que não foram processadas.
            if idx_p2 < len(palavras_quebradas):
                resultado_final += " " + " ".join(palavras_quebradas[idx_p2:])

            return "\n" + re.sub(r'\s+', ' ', resultado_final).strip() + "\n"

        return re.sub(pattern, resolver_match_cg, texto)

    else:
        pattern = r"([A-Z\s\-\–]+)\n\s*((?:UESTÕES|ISTA).*)"

        def resolver_match(m):
            raw_letras = m.group(1)
            raw_palavras = m.group(2)

            matches_guia = list(re.finditer(r'([A-Z]|-)', raw_letras))
            palavras_quebradas = raw_palavras.split()
            stopwords = ["VERBAL", "TRAIÇOEIROS", "PARA", "COM", "DE", "DA", "DO", "DOS", "DAS", "EM", "QUE", "SE"]
            resultado_final = ""
            idx_p2 = 0
            for i, match in enumerate(matches_guia):
                token = match.group(1)
                termo_para_adicionar = token
                if token != '-':
                    while idx_p2 < len(palavras_quebradas):
                        palavra_atual = palavras_quebradas[idx_p2]
                        if palavra_atual.upper().strip(".,:;") in stopwords:
                            resultado_final += palavra_atual + " "
                            idx_p2 += 1
                        else:
                            break
                    if idx_p2 < len(palavras_quebradas):
                        termo_para_adicionar = token + palavras_quebradas[idx_p2]
                        idx_p2 += 1
                resultado_final += termo_para_adicionar
                if i < len(matches_guia) - 1:
                    fim_atual = match.end()
                    inicio_prox = matches_guia[i + 1].start()
                    if inicio_prox > fim_atual:
                        resultado_final += " "
            if idx_p2 < len(palavras_quebradas):
                resultado_final += " " + " ".join(palavras_quebradas[idx_p2:])

            final = "\n" + re.sub(r'\s+', ' ', resultado_final).strip() + "\n"

            return final

        return re.sub(pattern, resolver_match, texto)


def limpar_ruido(texto, disciplina="", modo_prova=False):

    if not modo_prova:
        texto = reconstruir_header_logico(texto, disciplina)

    if not texto:
        print("[ERRO] Extração de texto resultou em string vazia.")

    # Verificar o estado do texto IMEDIATAMENTE após a reconstrução
    titulos_pos_rec = re.findall(r'(?:QUESTÕES|LISTA).*', texto, re.IGNORECASE)


    # Normaliza a palavra GABARITO que pode vir espaçada ou quebrada
    texto = re.sub(r'G\s*\n?\s*A\s*B\s*A\s*R\s*I\s*T\s*O', 'Gabarito', texto, flags=re.IGNORECASE)

    patterns_to_remove = [
        r"PETROBRAS \(Nível Superior\) Português\s*\d*",
        r"TRANSPETRO \(Profissional Nível Superior - Ênfase 19: Engenharia de Produção\)",
        r"ANSA\s*\(.nfase\s*9\s*[\-\–\—]\s*Engenharia\s*de\s*Produ..o\)(?:\s*Conhecimentos\s*Espec.ficos)?\s*[\-\–\—]?\s*2026\s*\(Pós.Edital\)",
        r"[\-\–\—]\s*Lucas\s*de\s*Oliveira\s*",
        r"www\.estrategiaconcursos\.com\.br\s*\d*",
        r".*Ricardo Aciole.*",
        r"Equipe Português Estratégia Concursos, Felipe Luccas",
        r"Aula \d+",
        r"==\w+==",
        r"^\.\d+\.\.\)\.",
        r"10763321451",
        r"70925316407\s*[\-\–\—]\s*Lucas\s*de\s*Oliveira",  # Limpa sua marca d'água/ID de usuário
        r"70925316407"
    ]
    # [INSERIDO] Adiciona a limpeza de números purosx APENAS se NÃO for Modo Prova
    # Isso protege os números das questões no layout da Eletronuclear/Cesgranrio
    if not modo_prova:
        patterns_to_remove.append(r"^\s*\d+\s*$")

    if modo_prova == True:
        patterns_to_remove.extend([
            r"pcimarkpci\s[A-Za-z0-9:/=]+",  # Marcador de segurança PCI Concursos
            r"U3VuLCAyNyBBcHI.*",  # Fragmentos de data codificada
            r"www\.pciconcursos\.com\.br",  # Link do site de provas
            r"Pág\.\s*\d+",  # Numeração de página
            r"FAURGS\s*–\s*Edital.*",  # Cabeçalho repetitivo do edital
            r"SECRETARIA DA SAÚDE DO ESTADO DO RS.*",
            r"25\s*–\s*Engenheiro de Produção",
            r"EDITAL\sNo\s\d+/\d+",
            r"ELETROBRAS\s+TERMONUCLEAR\s+S\.A\.\s+-.*",
            r"ELETRONUCLEAR",
            r"(?s)LEIA\s+ATENTAMENTE\s+AS\s+INSTRUÇÕES\s+ABAIXO.*?www\.pciconcursos\.com\.br",
            r"CONHECIMENTOS\sBÁSICOS",
            r"CONHECIMENTOS\sESPECÍFICOS",
            r"LÍNGUA\sPORTUGUESA\sII",
            r"LÍNGUA\sINGLESA\sII",
            r"PROFISSIONAL\sDE\sNÍVEL\sSUPERIOR.*",
            r"FORMAÇÃO:\sENGENHEIRO\sDE\sPRODUÇÃO",
            r"LEIA\sATENTAMENTE\sAS\sINSTRUÇÕES\sABAIXO\.",
            r"zo2NzY2:UCLEAR",
            r"ELETRON"
        ])
    if disciplina == "Conhecimentos Específicos":
        patterns_to_remove.extend([
            # Fragmentos do cabeçalho/rodapé
            r"Prefeitura de Ponta Grossa.*",
            r"\(Pós[\W_]*Edital\)",

            # Fragmentos de professores e equipes (o .* apaga a linha inteira onde o nome aparecer)
            r".*Daniel Almeida.*",
            r".*Felipe Canella.*",
            r".*Antonio Daud.*",
            r".*Stefan Fantini.*",
            r".*Luciano Rosa.*",
            r".*Júlio Cardozo.*",
            r".*Equipe Exatas Estratégia Concursos.*",

            # Outros cabeçalhos de PDFs anteriores
            r"PETROBRAS \(Engenharia de Produção\)",
            r"TRANSPETRO\s*\(Profissional\s+(?:de\s+)?Nível\s+Superior\s*-\s*Ênfase\s*19:\s*Engenharia\s+de\s+Produção\)(?:\s*Conhecimentos\s+Específicos\s*-\s*\d{4})?",
            r"Conhecimentos Específicos",
            r"\(Parte de Engenharia de Produção\).*"
        ])
    elif disciplina == "Inglês":
        patterns_to_remove.extend([
            r"^.*PETROBRAS \(Nível Superior\) Inglês.*$",
            r"^.*Ena Smith.*$",
            r"^.*Available at:.*$",
            r"^\d+\s*de\s*[A-Z][a-z]+\s*de\s*\d+",
        ])
    elif disciplina == "Estatística":
        patterns_to_remove.extend([
            r"^.*PETROBRAS \(Engenharia de Produção\).*\n?",
            r"Conhecimentos Específicos",
            r"Equipe Exatas Estratégia Concursos",
        ])
    elif disciplina == "Matemática Financeira":
        patterns_to_remove.extend([
            r"PETROBRAS \(Engenharia de Produção\) Matemática Financeira\s*\d*",
            r"Equipe Exatas Estratégia Concursos",
        ])
    elif disciplina == "Contabilidade Gerencial":
        patterns_to_remove.extend([
            r"^.*PETROBRAS \(Engenharia de Produção\) Contabilidade Gerencial\s*\d*.*$\n?",
            r"^.*Luciano Rosa.*$\n?",
            r"^.*Júlio Cardozo.*$\n?"
        ])
    elif disciplina == "Contabilidade de Custos":
        patterns_to_remove.extend([
            r"^.*PETROBRAS \(Engenharia de Produção\) Contabilidade de Custos\s*\d*.*$\n?",
            r"^.*Eliseu Martins.*$\n?",
            r"^.*Júlio Cardozo.*$\n?",
            r"^.*Luciano Rosa.*$\n?"
        ])
    elif disciplina == "Raciocínio Lógico":
        patterns_to_remove.extend([
            r"ANSA\s*-\s*Raciocínio\s*Lógico\s*-\s*2026\s*\(Pós-Edital\)\s*\d*",
            # Limpa o cabeçalho/rodapé com número de página
            r"Equipe\s*Exatas\s*Estratégia\s*Concursos",  # Limpa a identificação da equipe
            r"08\s+de\s+Março\s+de\s+2026"
        ])
    elif disciplina == "Informática":
        patterns_to_remove.extend([
            r"ANSA - Noções de Informática - 2026 \(Pós-Edital\) \d*",
            r"Prefeitura de Ponta Grossa-PR \(Nível Médio e Superior\) Informática Básica - 2026 \(Pós-Edital\) \d*",
            r"Diego Carvalho, Equipe Informática e TI, Fernando Pedrosa Lopes , Paolla Ramos, Renato da Costa, Antonio Daud",
            # [MODIFICADO] \d+ torna o número da aula flexível
            r"Aula \d+ - Prof\. Diego Carvalho e Renato da Costa",
            # [INSERIDO] Remove a assinatura quando ela vier colada no fim do enunciado
            r" - Prof\. Diego Carvalho e Renato da Costa",
            r" - Prof\. Diego Carvalho e Emannuelle Gouveia",
            r" - Prof\. Diego Carvalho e Fernando Pedrosa",
            r"Diego Carvalho, Renato da Costa, Equipe Informática e TI"
        ])
    elif disciplina == "Matemática":
        patterns_to_remove.extend([
            r"Prefeitura de Ponta Grossa-PR \(Nível Médio e Superior\) Matemática - 2026 \(Pós-Edital\) \d*",
            r"Equipe Exatas Estratégia Concursos",
        ])
    elif disciplina == "Conhecimentos Gerais":
        patterns_to_remove.extend([
            r"Prefeitura de Ponta Grossa-PR \(Nível Médio e Superior\) Conhecimentos Gerais - 2026 \(Pós-Edital\) \d*",
            r"Sergio Henrique, Equipe Direito Constitucional Estratégia Concursos",
            r"- Equipe Direito Constitucional \(Somente em PDF\)",
    ])
    elif disciplina == "Contratação":
        patterns_to_remove.extend([
            r"Prefeitura de Ponta Grossa-PR \(Nível Médio e Superior\) Conhecimentos Gerais - 2026 \(Pós-Edital\) \d*",
            r"Sergio Henrique, Equipe Direito Constitucional Estratégia Concursos",
            r"- Equipe Direito Constitucional \(Somente em PDF\)",
    ])



    # Loop de limpeza com rastreamento de capturas
    for pattern in patterns_to_remove:
        # Busca todas as ocorrências antes de deletar
        matches = re.findall(pattern, texto, flags=re.MULTILINE | re.IGNORECASE | re.DOTALL)


        # Realiza a remoção efetiva
        texto = re.sub(pattern, "", texto, flags=re.MULTILINE | re.IGNORECASE)

    texto = re.sub(r'\n{3,}', '\n\n', texto)

    return texto


def extrair_mapa_gabaritos_local(texto_bloco):

    mapa = {}
    # Procura por número + (ponto/traço opcional) + (LETRA opcional) + A-E
    # Ex: "1. A", "1. Letra A", "01 - A"
    padrao_tabela = r'\b(\d+)[\.\-\s]+\s*(?:[Ll][Ee][Tt][Rr][Aa])?\s*([A-E]|Certo|Errado|C|E)(?=[\s\d\.\-]|$)'
    matches = re.finditer(padrao_tabela, texto_bloco, re.IGNORECASE)
    for m in matches:
        val = m.group(2).upper()
        if val == "CERTO": val = "C"
        elif val == "ERRADO": val = "E"
        mapa[m.group(1)] = val
    return mapa


def parsear_questoes(texto_bruto, disciplina="", modo_prova=False, mapa_externo=None):
    if modo_prova == False:
        texto_limpo = limpar_ruido(texto_bruto, disciplina)

        desc_g1 = ["Português",
                   "Conhecimentos Específicos",
                   "Estatística",
                   "Matemática Financeira",
                   "Contabilidade Gerencial",
                   "Contabilidade de Custos",
                   "Raciocínio Lógico",
                   "Informática",
                   "Matemática",
                   "Conhecimentos Gerais",
                   "Contratação"]

        desc_g2 = ["Conhecimentos Específicos",
                   "Estatística",
                   "Matemática Financeira",
                   "Contabilidade Gerencial",
                   "Contabilidade de Custos",
                   "Raciocínio Lógico",
                   "Informática",
                    "Matemática",
                   "Conhecimentos Gerais",
                   "Contratação"]

        questoes = []

        if disciplina in desc_g1:

            # Segmentação por Blocos Lógicos
            regex_divisao_blocos = re.compile(
                r'((?:QUESTÕES\s+COMENTADAS|LISTA\s+(?:DE|E)\s+QUESTÕES)(?:.|\n)+?)(?=(?:QUESTÕES\s+COMENTADAS|LISTA\s+(?:DE|E)\s+QUESTÕES)|$)',
                re.IGNORECASE)

            ###############################         trava temporária            ############################################
            #########       blocos = [m.group(1) for m in regex_divisao_blocos.finditer(texto_limpo)]      #################
            ################################################################################################################

            # CÓDIGO MODIFICADO: Captura e log de segmentação
            matches_blocos = list(regex_divisao_blocos.finditer(texto_limpo))
            blocos = [m.group(1) for m in matches_blocos]

            if not blocos:
                blocos = [texto_limpo]

            assunto_atual = "Geral"

            for idx_bloco, bloco in enumerate(blocos):
                # CÓDIGO INSERIDO: Debug do início exato do bloco para conferir o re.match
                bloco_clean = bloco.strip()

                # Detecta o assunto do bloco pelo título
                match_titulo = re.match(r'((?:QUESTÕES\s+COMENTADAS|LISTA\s+(?:DE|E)\s+QUESTÕES).+?)(?:\n|$)', bloco,
                                    re.IGNORECASE)

                if match_titulo:
                    linha_completa = match_titulo.group(1).strip()


                    idx_primeiro_hifen = linha_completa.find('-')
                    idx_ultimo_hifen = linha_completa.rfind('-')


                    if idx_primeiro_hifen != -1 and idx_ultimo_hifen != -1 and idx_primeiro_hifen < idx_ultimo_hifen:
                        assunto_raw = linha_completa[idx_primeiro_hifen + 1: idx_ultimo_hifen].strip()
                        assunto_atual = re.sub(r'Cesgranrio', '', assunto_raw.title(), flags=re.IGNORECASE).strip()
                    elif "CORRELAÇÃO" in linha_completa.upper():
                        assunto_atual = "Correlação Verbal"
                    elif "SINTÁTICAS" in linha_completa.upper():
                        assunto_atual = "Funções Sintáticas"
                    elif "SEMÂNTICO" in linha_completa.upper():
                        assunto_atual = "Campo Semântico"
                    elif "SINÔNIMO" in linha_completa.upper():
                        assunto_atual = "Sinônimos e Antônimos"
                    elif "DENOTAÇÃO" in linha_completa.upper():
                        assunto_atual = "Denotação e Conotação"

                banca = "CESGRANRIO"
                instituicao = ""
                ano = "2025"

                # Extrai o mapa de respostas contido neste bloco (agora pega inline também)
                mapa_gabaritos_local = extrair_mapa_gabaritos_local(bloco)

                if disciplina == "Português":
                    # Regex estrita para identificar início de questão
                    pattern_questao = re.compile(
                        r'^\s*(\d+)\.\s*(?:\(?)\s*((?:\(|CESGRANRIO|FGV|CEBRASPE|FCC|VUNESP|INSTITUTO|BANCO|PETROBRAS|EQUIPE|[A-Z][a-zçãõâêô]+).+?)\s*(?:\)?)\s*$',
                        re.MULTILINE
                    )

                # CÓDIGO INSERIDO: Pattern flexível para Contabilidade Gerencial (Metadados sem número ou com número)
                elif disciplina in ["Contabilidade Gerencial", "Raciocínio Lógico", "Matemática"]:
                # O (?:(\d+)\s*[\.\-\)]\s*)? torna a captura do número opcional no início da questão.
                # O padrão ([^)]+) captura o conteúdo dos parênteses em múltiplas linhas devido ao re.S.
                    pattern_questao = re.compile(
                    r'(?:^|\n)\s*(?:(\d+)\s*[\.\-\)]\s*)?(\((?:CESGRANRIO|QUADRIX|FGV|CEBRASPE|FCC|VUNESP|INSTITUTO|'
                    r'BANCO|PETROBRAS|CFC|CVM|BNDES|FAFIPA|NC UFPR|FEPESE|IBGP|FUNDEP|FAURGS|FUNDATEC|LEGALLE|FUMARC|AOCP|'
                    r'IBFC|ANS|CONSULPLAN|FAUEL|IDECAN|SELECON|CENTEC|FBC|ACCESS|IBADE|IBAM|Instituto Consulplan|IADES|COSEAC)[^)]+\))',
                    re.IGNORECASE | re.S)


                elif disciplina in desc_g2:
                    # Sem ^ (início de linha) e sem $ (fim de linha). Pega inline.
                    pattern_questao = re.compile(r'(?:^|\n)\s*(\d+)\s*[\.\-–—\)]\s*(\(.*?\))', re.MULTILINE)

                matches_questoes = list(pattern_questao.finditer(bloco))

                # --- Extração do Conteúdo do Texto de Apoio ---
                texto_apoio_bloco = ""

                for i, m in enumerate(matches_questoes):
                    q_numero = m.group(1) if m.group(1) else str(i + 1)
                    q_meta = m.group(2)

                    if disciplina == "Português":
                        # Filtro para evitar falsos positivos (como "1. Noções..." no índice)
                        if not re.search(r'^\(|CESGRANRIO|FGV|CEBRASPE|FCC|VUNESP|INSTITUTO|BANCO|PETROBRAS',
                                         q_meta.upper().strip()):
                            continue
                    elif disciplina in desc_g2:
                        if len(q_meta) < 3:
                            continue


                    start_index = m.end()
                    end_index = matches_questoes[i + 1].start() if i + 1 < len(matches_questoes) else len(bloco)


                    q_conteudo_bruto = bloco[start_index:end_index]


                    # Remover tabela de gabarito do final do texto da questão
                    # Se encontrar "Gabarito 1." ou "Gabarito 1 ", corta o texto ali.
                    # Isso evita que a tabela vá para a Alternativa E da última questão.
                    q_conteudo_bruto = re.split(r'\n\s*Gabarito\s+1[\.\s]', q_conteudo_bruto, flags=re.IGNORECASE)[0]

                    # INSERÇÃO: Detecção Universal de Certo/Errado
                    tipo = "ME"
                    if re.search(r'\(\s*\)\s*(?:Certo|Errado)|(?:Certo|Errado)\s*\(\s*\)|julgue\s+o\s+item|julgue\s+os\s+itens', q_conteudo_bruto, re.IGNORECASE):
                        tipo = "CE"

                    # Processamento de metadados (Banca, Ano, etc)
                    # CORREÇÃO: Busca o ano via regex (19xx ou 20xx) antes de quebrar a string
                    match_ano = re.search(r'\b(19|20)\d{2}\b', q_meta)
                    if match_ano:
                        ano = match_ano.group(0)

                    # Remove o ano encontrado da string para limpar a área para Banca/Instituição
                    meta_sem_ano = q_meta
                    if match_ano:
                        meta_sem_ano = q_meta.replace(ano, "")

                    meta_limpa = meta_sem_ano.replace("–", "/").replace("-", "/")

                    # Removemos parênteses extras que podem sobrar após a limpeza
                    partes_meta = [p.strip().replace('(', '').replace(')', '') for p in meta_limpa.split('/') if p.strip()]

                    # Filtra strings vazias resultantes
                    partes_meta = [p for p in partes_meta if p.strip()]

                    if len(partes_meta) > 0:
                        banca_cand = partes_meta[0].replace('(', '')
                        if len(banca_cand) > 2: banca = banca_cand
                    if len(partes_meta) > 1: instituicao = partes_meta[1].replace(')', '')

                    #substituindo BB por Banco do Brasil
                    if instituicao == "BB": instituicao = "Banco do Brasil"

                    # Busca Gabarito
                    gabarito = ""
                    # 1. Prioridade: Comentário local (questões comentadas)
                    if disciplina == "Português":
                        gabarito_pattern_local = r'(?:Gabarito|Gab\.?|Letra|Correta)[:\s\.]+\s*([A-E])'
                    else:
                        # 2. [A-E](?![a-z]): Pega a letra A-E SÓ SE não tiver letra minúscula depois (Evita o A de Alternativa).
                        gabarito_pattern_local = r'(?:Gabarito|Gab\.?|Letra|Correta)[:\s\.]+\s*(?:(?:Alternativa|Opção)\s+)?(?:[\"“\']\s*)?([A-Ea-e])(?:[\"”\']\.?)?(?![a-z])'
                    matches_gab = list(re.finditer(gabarito_pattern_local, q_conteudo_bruto.strip(), re.IGNORECASE))
                    if matches_gab:
                        gab_raw = matches_gab[-1].group(1).upper()
                        if gab_raw in ["CERTO", "C"]:
                            gabarito = "C"
                        elif gab_raw in ["ERRADO", "E"]:
                            gabarito = "E"
                        else:
                            gabarito = gab_raw

                    # 2. Fallback: Mapa local (listas de questões)
                    # Só usa se não achou no comentário E se não parece ter comentário no texto
                    if not gabarito and q_numero in mapa_gabaritos_local:
                        if "Comentário" not in q_conteudo_bruto and "COMENTÁRIO" not in q_conteudo_bruto.upper():
                            gabarito = mapa_gabaritos_local[q_numero]

                    partes_coment = re.split(r"(?i)Comentários?[:\s\-]*", q_conteudo_bruto, maxsplit=1)

                    comentario_extraido = ""
                    if len(partes_coment) > 1:
                        comentario_extraido = partes_coment[1].strip()
                        # Remove qualquer resquício de pontuação ou número de página no início
                        comentario_extraido = re.sub(r'^[:\-\s\d\.]+', '', comentario_extraido)

                    # --- EXTRAÇÃO DO ENUNCIADO/ALTERNATIVAS (Corte anterior ao comentário) ---
                    content_no_comments = partes_coment[0].strip()
                    content_no_comments = re.sub(r'www\.estrategia.*', '', content_no_comments)


                    # Separação Enunciado/Alternativas
                    if tipo == "CE":
                        enunciado = re.sub(r'\(\s*\)\s*(?:Certo|Errado)|(?:Certo|Errado)\s*\(\s*\)', '', content_no_comments,
                                           flags=re.IGNORECASE)
                        enunciado = sanitizar_texto(enunciado)
                        alts = {"A": "", "B": "", "C": "", "D": "", "E": ""}
                    else:
                        # CÓDIGO MODIFICADO: Interceptação exclusiva para evitar sobreposição de lógica
                        if disciplina == "Contabilidade Gerencial" or disciplina == "Contabilidade de Custos":
                            # 1. Normaliza o padrão específico "A - texto" ou "A texto" -> "A) "
                            content_no_comments = re.sub(r'(?<!^)\n\s*([A-E])(?:\s*-\s*|\s+)', r'\n\1) ',
                                                         content_no_comments)
                            # 2. Também aplica a normalização de "(A)" -> "A) " para esta disciplina
                            content_no_comments = re.sub(r'(?i)(?:^|\s)\(([A-E])\)(?=\s)', r'\n\1)', content_no_comments)
                        # --- CORREÇÃO PARA FORMATO (A), (B)... ---
                        elif disciplina in desc_g2:
                            content_no_comments = re.sub(r'(?:^|\s)\(([A-E])\)(?=\s)', r'\n\1)', content_no_comments)


                        if disciplina == "Contabilidade Gerencial":
                            parts_alt = re.split(r'(?i)(?:^|\n|\s)([A-E])\)', content_no_comments)
                        else:
                            parts_alt = re.split(r'(?i)(?:^|\n|\s)([A-E])\)', content_no_comments, flags=re.IGNORECASE)
                        enunciado = sanitizar_texto(parts_alt[0].strip())
                        alts = {"A": "", "B": "", "C": "", "D": "", "E": ""}
                        if len(parts_alt) > 1:
                            for k in range(1, len(parts_alt), 2):
                                letra = parts_alt[k].upper()
                                if k + 1 < len(parts_alt):
                                    alts[letra] = sanitizar_texto(parts_alt[k + 1].strip())

                        if disciplina == "Informática" and not alts["A"] and not alts["B"]:
                            tipo = "CE"

                    if enunciado:
                        if (tipo == "ME" and (alts["A"] or alts["B"])) or (tipo == "CE"):
                            questao_final = {
                                "temp_id": str(uuid.uuid4()),
                                "banca": banca, "instituicao": instituicao, "ano": ano,
                                "assunto": assunto_atual, "enunciado": enunciado,
                                "alt_a": alts["A"], "alt_b": alts["B"], "alt_c": alts["C"], "alt_d": alts["D"],
                                "alt_e": alts["E"],
                                "gabarito": gabarito, "dificuldade": "Médio", "tipo": tipo, "imagem": "",
                                "comentarios": comentario_extraido
                            }

                            questoes.append(questao_final)


        elif disciplina == "Inglês":

            # Segmentação por Blocos Lógicos
            regex_divisao_blocos = re.compile(
                r'((?:QUESTÕES\s+COMENTADAS|LISTA\s+(?:DE|E)\s+QUESTÕES)(?:.|\n)+?)(?=(?:QUESTÕES\s+COMENTADAS|LISTA\s+(?:DE|E)\s+QUESTÕES)|$)',
                re.IGNORECASE)

            blocos = [m.group(1) for m in regex_divisao_blocos.finditer(texto_limpo)]

            if not blocos:
                blocos = [texto_limpo]

            assunto_atual = "Interpretação de Texto"

            for bloco in blocos:

                banca = "CESGRANRIO"
                instituicao = ""
                ano = "2025"

                # O regex busca: Qualquer coisa -> Hífen/Travessão -> (Instituição) -> Hífen/Travessão -> (Banca)
                match_meta_ing = re.search(r'.+?\s*[-–]\s*(.+?)\s*[-–]\s*(.+?)\s*(?:\n|$)', bloco[:600])
                if match_meta_ing:
                    instituicao = match_meta_ing.group(1).strip()  # Grupo 1: BNDES
                    banca = match_meta_ing.group(2).strip()  # Grupo 2: CESGRANRIO
                # Extrai o mapa de respostas contido neste bloco (agora pega inline também)
                mapa_gabaritos_local = extrair_mapa_gabaritos_local(bloco)

                # --- NOVO FILTRO DE UNICIDADE ---
                # Identifica todos os inícios (Número + Espaço + Letra Maiúscula)
                pattern_questao = re.compile(r'\b(\d+)[\.\s\)]+\s*(?=[A-Z])')
                todos_matches = list(pattern_questao.finditer(bloco))

                matches_questoes = []
                numeros_vistos = set()

                for idx, m in enumerate(todos_matches):
                    q_num = m.group(1)
                    pos_match = m.start()

                    # Define o fim da janela de busca: o início do próximo número encontrado ou o fim do bloco
                    prox_pos_candidata = todos_matches[idx + 1].start() if idx + 1 < len(todos_matches) else len(bloco)
                    janela_de_texto = bloco[m.end():prox_pos_candidata]

                    # VALIDAÇÃO: Não importa se o enunciado é longo.
                    # Se for uma QUESTÃO, as alternativas (A e B) DEVEM aparecer antes do próximo número.
                    # Se for um NÚMERO DE LINHA (margem), as alternativas nunca aparecerão.
                    tem_alts = re.search(r'\bA[\)\.]|\(A\)', janela_de_texto) and \
                               re.search(r'\bB[\)\.]|\(B\)', janela_de_texto)
                    if q_num not in numeros_vistos and tem_alts:
                        matches_questoes.append(m)
                        numeros_vistos.add(q_num)

                matches_questoes.sort(key=lambda m: m.start())

                for i, m in enumerate(matches_questoes):
                    q_numero = m.group(1)
                    start_index = m.end()
                    end_index = matches_questoes[i + 1].start() if i + 1 < len(matches_questoes) else len(bloco)

                    # O end_index define o limite da questão atual. Se estiver errado, a questão "engole" a próxima.
                    if i + 1 < len(matches_questoes):
                        prox_match = matches_questoes[i + 1]
                        end_index = prox_match.start()

                    else:
                        end_index = len(bloco)
                    # 1. PEGA O BLOCO BRUTO (GIGANTE)
                    q_conteudo_bruto = bloco[start_index:end_index]

                    # 2. BUSCA O GABARITO (Independente do corte)
                    gabarito = ""
                    match_gab = re.search(r'(?i)GABARITO\s*:\s*([A-E])(?![a-z])', q_conteudo_bruto)
                    if match_gab:
                        gabarito = match_gab.group(1).upper()
                    elif q_numero in mapa_gabaritos_local:
                        gabarito = mapa_gabaritos_local[q_numero]

                    # 3. IDENTIFICAÇÃO DO ENUNCIADO PARA CRIAR A ÂNCORA
                    # Fazemos o split temporário apenas no bloco bruto
                    temp_norm = re.sub(r'(?:^|\s)\(([A-E])\)(?=\s)', r'\n\1)', q_conteudo_bruto)
                    parts_alt_temp = re.split(r'\b([A-E])\)', temp_norm, flags=re.IGNORECASE)

                    enunciado_temp = parts_alt_temp[0].strip()
                    limiar = 15
                    # Pega os primeiros 15 caracteres do enunciado para ser a âncora de repetição
                    ancora = enunciado_temp[:limiar] if len(enunciado_temp) >= limiar else enunciado_temp

                    # 4. CORTE DA REPETIÇÃO (Limpando o vazamento para a Alt E)
                    corpo_util = q_conteudo_bruto
                    comentarios_extraidos = "" # Inicializa vazio

                    if ancora:
                        # Padroniza espaços para a busca ser robusta contra quebras de linha do PDF
                        padrao_ancora = re.sub(r'\s+', r'\\s+', re.escape(ancora))
                        matches_ancora = list(re.finditer(padrao_ancora, q_conteudo_bruto, re.IGNORECASE))

                        # Se achou a repetição (segunda ocorrência), corta ali
                        if len(matches_ancora) > 1:
                            posicao_corte = matches_ancora[1].start()
                            corpo_util = q_conteudo_bruto[:posicao_corte].strip()

                            # TUDO após o corte vira comentário
                            comentarios_extraidos = q_conteudo_bruto[posicao_corte:].strip()
                        else:
                            # Fallback: Se não achou a repetição do texto, corta se o número da questão se repetir
                            # Isso evita o efeito dominó se a tradução começar com "11. De acordo..."
                            match_num = re.search(rf'\n\s*{q_numero}\s+', q_conteudo_bruto[limiar:])
                            if match_num:
                                posicao_corte = limiar + match_num.start()
                                corpo_util = q_conteudo_bruto[:posicao_corte].strip()
                                # TUDO após o corte vira comentário
                                comentarios_extraidos = q_conteudo_bruto[posicao_corte:].strip()


                    # 5. SEPARAÇÃO FINAL DAS ALTERNATIVAS (Agora no corpo já cortado)
                    content_final = re.sub(r'(?:^|\s)\(([A-E])\)(?=\s)', r'\n\1)', corpo_util)
                    parts_alt = re.split(r'\b([A-E])\)', content_final, flags=re.IGNORECASE)

                    enunciado = sanitizar_texto(parts_alt[0].strip())
                    alts = {"A": "", "B": "", "C": "", "D": "", "E": ""}

                    if len(parts_alt) > 1:
                        for k in range(1, len(parts_alt), 2):
                            letra = parts_alt[k].upper()
                            if k + 1 < len(parts_alt):
                                alts[letra] = sanitizar_texto(parts_alt[k + 1].strip())

                    # 6. SALVAMENTO
                    if enunciado and (alts["A"] or alts["B"]):
                        questoes.append({
                            "temp_id": str(uuid.uuid4()),
                            "banca": banca, "instituicao": instituicao, "ano": ano,
                            "assunto": assunto_atual, "enunciado": enunciado,
                            "alt_a": alts["A"], "alt_b": alts["B"], "alt_c": alts["C"],
                            "alt_d": alts["D"], "alt_e": alts["E"],
                            "gabarito": gabarito, "dificuldade": "Médio", "tipo": "ME",
                            "imagem": "", "comentarios": comentarios_extraidos
                        })

    else:

        # MODO PROVA: Parser Universal e Estrutural Corrigido
        print(f"\n--- [DEBUG] INICIANDO MODO PROVA (PARSER UNIVERSAL) ---")

        texto_limpo = limpar_ruido(texto_bruto, disciplina, modo_prova)

        # Normaliza alternativas para garantir o split: (A) ou A. viram A)
        texto_limpo = re.sub(r'(?i)(?:^|\s)\(?([A-E])\)(?=\s|\n)', r'\n\1) ', texto_limpo)

        # [CÓDIGO MODIFICADO] - Agora aceita Espaço OU Quebra de linha após o número
        # Isso permite capturar "1 Dado..." e "1. \n Dado..."
        segmentos = re.split(r'(?:^|\n)\s*(\d{1,3})[\.\)]?\s+(?=[A-ZÀ-Ú“"\(])', texto_limpo)

        questoes = []
        mapa_local = extrair_mapa_gabaritos_local(texto_limpo)

        for i in range(1, len(segmentos), 2):
            q_num_raw = segmentos[i]
            corpo = segmentos[i + 1]

            # [CÓDIGO MODIFICADO] - Lógica dinâmica para definir tipo
            # Se encontrar "A)", é ME. Se não, é CE.
            tem_alternativas = re.search(r'[A-E]\)', corpo)
            tipo_detectado = "ME" if tem_alternativas else "CE"

            # [CÓDIGO EXCLUÍDO] - Removida a trava obrigatória de A) e B)
            # if not (re.search(r'A\)', corpo) and re.search(r'B\)', corpo)): continue

            # Remove números de linha residuais (comum em textos de apoio)
            corpo = re.sub(r'(?:^|\n)\s*\d{1,2}\.\s', ' ', corpo)

            # Separação Enunciado/Alternativas
            if tipo_detectado == "ME":
                partes_alt = re.split(r'\n\s*([A-E])\)', corpo, flags=re.IGNORECASE)
                enunciado = sanitizar_texto(partes_alt[0].strip())
                alts = {"A": "", "B": "", "C": "", "D": "", "E": ""}
                if len(partes_alt) > 1:
                    for k in range(1, len(partes_alt), 2):
                        letra = partes_alt[k].upper()
                        if k + 1 < len(partes_alt): alts[letra] = sanitizar_texto(partes_alt[k + 1].strip())
            else:
                # Se for CE, o corpo inteiro é o enunciado
                enunciado = sanitizar_texto(corpo.strip())
                alts = {"A": "", "B": "", "C": "", "D": "", "E": ""}

            q_idx_norm = str(int(q_num_raw))
            gabarito_final = ""

            if mapa_externo and q_idx_norm in mapa_externo:
                gabarito_final = mapa_externo[q_idx_norm]
            elif q_num_raw in mapa_local:
                gabarito_final = mapa_local[q_num_raw]

            if enunciado:
                questoes.append({
                    "temp_id": str(uuid.uuid4()),
                    "enunciado": enunciado,
                    "alt_a": alts["A"], "alt_b": alts["B"], "alt_c": alts["C"],
                    "alt_d": alts["D"], "alt_e": alts["E"],
                    "gabarito": gabarito_final,
                    "tipo": tipo_detectado  # Agora é dinâmico!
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
    if not is_prova and not disciplina:
        return jsonify({"erro": "⚠️ Erro: Nenhuma disciplina selecionada."}), 400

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
        novas = parsear_questoes(texto_pdf, disciplina, is_prova, mapa_externo);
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


if __name__ == "__main__":
    # O host '0.0.0.0' libera o acesso para qualquer dispositivo na mesma rede
    app.run(host='0.0.0.0', port=5000, debug=True)

