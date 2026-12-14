# [CÓDIGO INSERIDO] - Módulo dedicado de acesso ao banco SQLite (banco_estudos.db)
import os
import re
import sqlite3
from datetime import datetime
from threading import Lock
# [CÓDIGO INSERIDO] - Remove tags HTML para busca limpa no SQLite
import re

def _strip_html(texto):
    if not texto:
        return ""
    return re.sub(r"<[^>]+>", "", str(texto))

# [CÓDIGO INSERIDO] - Auxiliares de taxonomia (tags N:N e hierarquia recursiva)
import json

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_DIR = os.path.join(BASE_DIR, "../banco_de_dados")
ARQ_SQLITE = os.path.join(DB_DIR, "banco_estudos.db")

db_lock = Lock()


def get_conn():
    os.makedirs(DB_DIR, exist_ok=True)
    conn = sqlite3.connect(ARQ_SQLITE, timeout=10)
    conn.row_factory = sqlite3.Row
    # [CÓDIGO INSERIDO] - Disponibiliza strip_html() dentro das queries SQL
    conn.create_function("strip_html", 1, _strip_html)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def normalizar_texto_para_banco(texto):
    if not texto:
        return ""
    txt = str(texto)
    txt = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', '', txt)
    txt = txt.replace('\r\n', '\n').replace('\r', '\n')
    txt = re.sub(r'[ \t]+\n', '\n', txt)
    txt = re.sub(r'\n[ \t]+', '\n', txt)
    txt = re.sub(r'\n{3,}', '\n\n', txt)
    return txt.strip()


def inicializar_banco():
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        cur.executescript("""
            CREATE TABLE IF NOT EXISTS textos_apoio (
                id TEXT PRIMARY KEY,
                titulo TEXT,
                conteudo TEXT
            );

            CREATE TABLE IF NOT EXISTS questoes (
                id INTEGER PRIMARY KEY,
                banca TEXT,
                instituicao TEXT,
                ano TEXT,
                enunciado TEXT,
                disciplina TEXT,
                assunto TEXT,
                dificuldade TEXT,
                tipo TEXT,
                alt_a TEXT,
                alt_b TEXT,
                alt_c TEXT,
                alt_d TEXT,
                alt_e TEXT,
                gabarito TEXT,
                respondidas INTEGER DEFAULT 0,
                acertos INTEGER DEFAULT 0,
                imagem TEXT,
                comentarios TEXT,
                texto_apoio TEXT,
                data_insercao TEXT
            );

            CREATE TABLE IF NOT EXISTS flashcards (
                id INTEGER PRIMARY KEY,
                disciplina TEXT,
                assunto TEXT,
                frente TEXT,
                verso TEXT,
                acertos INTEGER DEFAULT 0,
                erros INTEGER DEFAULT 0,
                data_criacao TEXT
            );
            
            CREATE TABLE IF NOT EXISTS perfis_pdf (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nome TEXT UNIQUE NOT NULL,
                disciplina TEXT,
                assunto TEXT,
                banca TEXT,
                instituicao TEXT,
                ano TEXT,
                modo_prova INTEGER DEFAULT 0,
                padroes_ruido TEXT,
                regex_questao TEXT
            );

            CREATE TABLE IF NOT EXISTS historico_respostas (
                id INTEGER PRIMARY KEY,
                data TEXT,
                questao_id INTEGER,
                alternativa_marcada TEXT
            );

            CREATE TABLE IF NOT EXISTS anotacoes (
                id INTEGER PRIMARY KEY,
                data TEXT,
                questao_id INTEGER,
                disciplina TEXT,
                assunto TEXT,
                anotacao TEXT
            );

            CREATE TABLE IF NOT EXISTS editais (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nome TEXT UNIQUE NOT NULL,
                titulo_sistema TEXT,
                banca_padrao TEXT,
                ativo INTEGER DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS edital_assuntos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                edital_id INTEGER NOT NULL,
                disciplina TEXT NOT NULL,
                assunto TEXT NOT NULL,
                UNIQUE(edital_id, disciplina, assunto),
                FOREIGN KEY (edital_id) REFERENCES editais(id) ON DELETE CASCADE
            );
        """)
        # [CÓDIGO INSERIDO] - Garante colunas de customização visual na tabela editais
        cols_ed = [r[1] for r in cur.execute("PRAGMA table_info(editais)").fetchall()]
        if "cor_primaria" not in cols_ed:
            cur.execute("ALTER TABLE editais ADD COLUMN cor_primaria TEXT DEFAULT '#006837'")
        if "cor_destaque" not in cols_ed:
            cur.execute("ALTER TABLE editais ADD COLUMN cor_destaque TEXT DEFAULT '#f39c12'")
        # [CÓDIGO INSERIDO] - Coluna JSON para regras completas do parser customizado
        cols_pdf = [r[1] for r in cur.execute("PRAGMA table_info(perfis_pdf)").fetchall()]
        if "config_json" not in cols_pdf:
            cur.execute("ALTER TABLE perfis_pdf ADD COLUMN config_json TEXT DEFAULT '{}'")
        conn.commit()
        conn.close()



# [CÓDIGO INSERIDO] - Auxiliares de taxonomia (tags N:N e hierarquia recursiva)
import json


def _normalizar_lista_ids(valor):
    if not valor:
        return []
    if isinstance(valor, str):
        valor = valor.strip()
        if valor.startswith("["):
            try:
                valor = json.loads(valor)
            except Exception:
                valor = [v.strip() for v in valor.split(",") if v.strip()]
        else:
            valor = [v.strip() for v in valor.split(",") if v.strip()]
    return [int(v) for v in valor if str(v).strip().isdigit()]


def _obter_ou_criar_disciplina(cur, nome):
    nome_limpo = str(nome or "").strip()
    if not nome_limpo:
        return None
    row = cur.execute(
        "SELECT id FROM disciplinas WHERE LOWER(TRIM(nome)) = LOWER(?)",
        (nome_limpo,)
    ).fetchone()
    if row:
        return row["id"]
    cur.execute("INSERT INTO disciplinas (nome) VALUES (?)", (nome_limpo,))
    return cur.lastrowid


def _obter_ou_criar_assunto(cur, nome, disciplina_nome=""):
    nome_limpo = str(nome or "").strip()
    if not nome_limpo:
        return None
    row = cur.execute(
        "SELECT id FROM assuntos WHERE LOWER(TRIM(nome)) = LOWER(?)",
        (nome_limpo,)
    ).fetchone()
    if row:
        assunto_id = row["id"]
    else:
        cur.execute("INSERT INTO assuntos (nome, parent_id) VALUES (?, NULL)", (nome_limpo,))
        assunto_id = cur.lastrowid

    if disciplina_nome:
        disc_id = _obter_ou_criar_disciplina(cur, disciplina_nome)
        if disc_id:
            cur.execute(
                "INSERT OR IGNORE INTO disciplina_assuntos (disciplina_id, assunto_id) VALUES (?, ?)",
                (disc_id, assunto_id)
            )
    return assunto_id


def _sincronizar_tags_item(cur, tabela_ponte, col_item, item_id, dados, edital_id=None):
    ids_tags = _normalizar_lista_ids(dados.get("assuntos_ids"))

    # Compatibilidade com o formulário atual (disciplina + assunto em texto)
    if not ids_tags and dados.get("assunto"):
        nomes_assuntos = [a.strip() for a in str(dados.get("assunto")).split(",") if a.strip()]
        disc_nome = str(dados.get("disciplina") or "").strip()
        for nome_a in nomes_assuntos:
            aid = _obter_ou_criar_assunto(cur, nome_a, disc_nome)
            if aid:
                ids_tags.append(aid)

    cur.execute(f"DELETE FROM {tabela_ponte} WHERE {col_item} = ?", (int(item_id),))
    for aid in set(ids_tags):
        cur.execute(
            f"INSERT OR IGNORE INTO {tabela_ponte} ({col_item}, assunto_id) VALUES (?, ?)",
            (int(item_id), int(aid))
        )

    # Vincula ao edital ativo, se informado
    if edital_id and str(edital_id).isdigit() and ids_tags:
        rows = cur.execute(f"""
            SELECT DISTINCT d.nome AS disc, a.nome AS ass
            FROM assuntos a
            JOIN disciplina_assuntos da ON da.assunto_id = a.id
            JOIN disciplinas d ON d.id = da.disciplina_id
            WHERE a.id IN ({",".join("?" for _ in ids_tags)})
        """, list(ids_tags)).fetchall()
        for r in rows:
            cur.execute(
                "INSERT OR IGNORE INTO edital_assuntos (edital_id, disciplina, assunto) VALUES (?, ?, ?)",
                (int(edital_id), r["disc"], r["ass"])
            )


# [CÓDIGO MODIFICADO] - Recebe edital_id opcional para hidratar apenas disciplinas ativas no edital
# [CÓDIGO EXCLUÍDO]
# def _hidratar_tags_itens(cur, itens, tabela_ponte, col_item):
def _hidratar_tags_itens(cur, itens, tabela_ponte, col_item, edital_id=None):
    if not itens:
        return itens

    ids = [int(i["id"]) for i in itens]
    placeholders = ",".join("?" for _ in ids)

    # [CÓDIGO EXCLUÍDO]
    # if edital_id and str(edital_id).isdigit():
    #     rows = cur.execute(f"""
    #         SELECT
    #             tp.{col_item} AS item_id,
    #             a.id AS assunto_id,
    #             a.nome AS assunto_nome,
    #             d.nome AS disciplina_nome
    #         FROM {tabela_ponte} tp
    #         JOIN assuntos a ON a.id = tp.assunto_id
    #         LEFT JOIN disciplina_assuntos da ON da.assunto_id = a.id
    #         LEFT JOIN disciplinas d ON d.id = da.disciplina_id
    #         WHERE tp.{col_item} IN ({placeholders})
    #           AND EXISTS (
    #               SELECT 1 FROM edital_assuntos ea
    #               WHERE ea.edital_id = ?
    #                 AND LOWER(TRIM(ea.disciplina)) = LOWER(TRIM(d.nome))
    #                 AND LOWER(TRIM(ea.assunto)) = LOWER(TRIM(a.nome))
    #           )
    #         ORDER BY d.nome ASC, a.nome ASC
    #     """, ids + [int(edital_id)]).fetchall()

    # [CÓDIGO MODIFICADO] - Devolve todas as tags de assunto do item e filtra apenas as disciplinas pelo edital ativo
    if edital_id and str(edital_id).isdigit():
        rows = cur.execute(f"""
                SELECT
                    tp.{col_item} AS item_id,
                    a.id AS assunto_id,
                    a.nome AS assunto_nome,
                    CASE
                        WHEN EXISTS (
                            SELECT 1 FROM edital_assuntos ea
                            WHERE ea.edital_id = ?
                              AND LOWER(TRIM(ea.disciplina)) = LOWER(TRIM(d.nome))
                              AND LOWER(TRIM(ea.assunto)) = LOWER(TRIM(a.nome))
                        ) THEN d.nome
                        ELSE NULL
                    END AS disciplina_nome
                FROM {tabela_ponte} tp
                JOIN assuntos a ON a.id = tp.assunto_id
                LEFT JOIN disciplina_assuntos da ON da.assunto_id = a.id
                LEFT JOIN disciplinas d ON d.id = da.disciplina_id
                WHERE tp.{col_item} IN ({placeholders})
                ORDER BY d.nome ASC, a.nome ASC
            """, [int(edital_id)] + ids).fetchall()
    else:
        rows = cur.execute(f"""
            SELECT
                tp.{col_item} AS item_id,
                a.id AS assunto_id,
                a.nome AS assunto_nome,
                d.nome AS disciplina_nome
            FROM {tabela_ponte} tp
            JOIN assuntos a ON a.id = tp.assunto_id
            LEFT JOIN disciplina_assuntos da ON da.assunto_id = a.id
            LEFT JOIN disciplinas d ON d.id = da.disciplina_id
            WHERE tp.{col_item} IN ({placeholders})
            ORDER BY d.nome ASC, a.nome ASC
        """, ids).fetchall()

    mapa_assuntos = {}
    mapa_discs = {}
    for r in rows:
        iid = r["item_id"]
        mapa_assuntos.setdefault(iid, {})[r["assunto_id"]] = r["assunto_nome"]
        if r["disciplina_nome"]:
            mapa_discs.setdefault(iid, set()).add(r["disciplina_nome"])

    for item in itens:
        iid = int(item["id"])
        ass_dict = mapa_assuntos.get(iid, {})
        discs = sorted(list(mapa_discs.get(iid, set())))
        item["assuntos_ids"] = list(ass_dict.keys())
        item["assuntos_lista"] = [{"id": k, "nome": v} for k, v in ass_dict.items()]
        item["disciplinas_lista"] = discs
        item["assunto"] = ", ".join(ass_dict.values())
        item["disciplina"] = ", ".join(discs)

    return itens

## --- QUESTÕES ---
def carregar_questoes_db(edital_id=None, filtros=None):
    conn = get_conn()
    cur = conn.cursor()

    # [CÓDIGO MODIFICADO] - Consulta normalizada sem colunas legadas disciplina/assunto
    # [CÓDIGO EXCLUÍDO]
    # query = "SELECT q.*, COALESCE(t.titulo, '') AS texto_titulo, COALESCE(t.conteudo, '') AS texto_conteudo FROM questoes q LEFT JOIN textos_apoio t ON q.texto_apoio = t.id WHERE 1=1"
    query = """
        SELECT DISTINCT
            q.*,
            COALESCE(t.titulo, '') AS texto_titulo,
            COALESCE(t.conteudo, '') AS texto_conteudo
        FROM questoes q
        LEFT JOIN textos_apoio t ON q.texto_apoio = t.id
        WHERE 1=1
    """
    params = []

    if edital_id and str(edital_id).lower() not in ("", "todos", "none", "null"):
        query += """
            AND EXISTS (
                SELECT 1
                FROM questao_assuntos qa
                JOIN assuntos a ON a.id = qa.assunto_id
                JOIN disciplina_assuntos da ON da.assunto_id = a.id
                JOIN disciplinas d ON d.id = da.disciplina_id
                JOIN edital_assuntos ea
                  ON ea.edital_id = ?
                 AND LOWER(TRIM(ea.disciplina)) = LOWER(TRIM(d.nome))
                 AND LOWER(TRIM(ea.assunto)) = LOWER(TRIM(a.nome))
                WHERE qa.questao_id = q.id
            )
        """
        params.append(int(edital_id))

    if filtros:
        if filtros.get("id") and str(filtros["id"]).isdigit():
            query += " AND q.id = ?"
            params.append(int(filtros["id"]))
        # [CÓDIGO EXCLUÍDO]
        # if filtros.get("texto"):
        #     query += " AND LOWER(q.enunciado) LIKE ?"
        #     params.append(f"%{filtros['texto'].lower()}%")

        # [CÓDIGO MODIFICADO] - Se for número, busca por ID exato OU no texto; ignora tags HTML (<b>, <i>, etc.)
        if filtros.get("texto"):
            termo = filtros["texto"].strip()
            if termo.isdigit():
                query += " AND (q.id = ? OR LOWER(strip_html(q.enunciado)) LIKE ?)"
                params.extend([int(termo), f"%{termo.lower()}%"])
            else:
                query += " AND LOWER(strip_html(q.enunciado)) LIKE ?"
                params.append(f"%{termo.lower()}%")

        if filtros.get("banca"):
            query += " AND UPPER(TRIM(q.banca)) = ?"
            params.append(filtros["banca"].strip().upper())
        if filtros.get("instituicao"):
            query += " AND UPPER(TRIM(q.instituicao)) = ?"
            params.append(filtros["instituicao"].strip().upper())
        if filtros.get("disciplina"):
            query += """
                AND EXISTS (
                    SELECT 1
                    FROM questao_assuntos qa
                    JOIN disciplina_assuntos da ON da.assunto_id = qa.assunto_id
                    JOIN disciplinas d ON d.id = da.disciplina_id
                    WHERE qa.questao_id = q.id
                      AND LOWER(TRIM(d.nome)) = ?
                )
            """
            params.append(filtros["disciplina"].strip().lower())
        if filtros.get("assunto_id") and str(filtros["assunto_id"]).isdigit():
            # [CÓDIGO INSERIDO] - Busca recursiva por Assunto Pai -> Filhos -> Netos
            query += """
                AND EXISTS (
                    WITH RECURSIVE arvore(id) AS (
                        SELECT id FROM assuntos WHERE id = ?
                        UNION ALL
                        SELECT a.id FROM assuntos a JOIN arvore ar ON a.parent_id = ar.id
                    )
                    SELECT 1 FROM questao_assuntos qa
                    WHERE qa.questao_id = q.id AND qa.assunto_id IN (SELECT id FROM arvore)
                )
            """
            params.append(int(filtros["assunto_id"]))

            # [CÓDIGO EXCLUÍDO]
            # elif filtros.get("assunto"):
            #     query += """
            #         AND EXISTS (
            #             WITH RECURSIVE arvore(id) AS (
            #                 SELECT id FROM assuntos WHERE LOWER(TRIM(nome)) = ?
            #                 UNION ALL
            #                 SELECT a.id FROM assuntos a JOIN arvore ar ON a.parent_id = ar.id
            #             )
            #             SELECT 1 FROM questao_assuntos qa
            #             WHERE qa.questao_id = q.id AND qa.assunto_id IN (SELECT id FROM arvore)
            #         )
            #     """
            #     params.append(filtros["assunto"].strip().lower())

        # [CÓDIGO MODIFICADO] - Suporta múltiplos assuntos (separados por vírgula) com busca recursiva
        elif filtros.get("assunto"):
            lista_ass = [a.strip().lower() for a in filtros["assunto"].split(",") if a.strip()]
            if lista_ass:
                placeholders_ass = ",".join("?" for _ in lista_ass)
                query += f"""
                            AND EXISTS (
                                WITH RECURSIVE arvore(id) AS (
                                    SELECT id FROM assuntos WHERE LOWER(TRIM(nome)) IN ({placeholders_ass})
                                    UNION ALL
                                    SELECT a.id FROM assuntos a JOIN arvore ar ON a.parent_id = ar.id
                                )
                                SELECT 1 FROM questao_assuntos qa
                                WHERE qa.questao_id = q.id AND qa.assunto_id IN (SELECT id FROM arvore)
                            )
                        """
                params.extend(lista_ass)

        if filtros.get("dificuldade"):
            query += " AND LOWER(TRIM(q.dificuldade)) = ?"
            params.append(filtros["dificuldade"].strip().lower())

    # [CÓDIGO MODIFICADO] - Ordenação dinâmica com whitelist de colunas seguras
    colunas_permitidas = {
        "id": "q.id",
        "data_insercao": "q.data_insercao",
        "banca": "LOWER(q.banca)",
        "instituicao": "LOWER(q.instituicao)",
        "ano": "CAST(q.ano AS INTEGER)",
        "dificuldade": "CASE q.dificuldade WHEN 'Fácil' THEN 1 WHEN 'Médio' THEN 2 WHEN 'Difícil' THEN 3 ELSE 4 END",
    }
    # [CÓDIGO EXCLUÍDO]
    # col_ord = colunas_permitidas.get(filtros.get("order_by"), "q.id")
    # dir_ord = "ASC" if filtros.get("order_dir") == "asc" else "DESC"

    # [CÓDIGO MODIFICADO] - Evita erro quando filtros for None
    f_dict = filtros or {}
    col_ord = colunas_permitidas.get(f_dict.get("order_by"), "q.id")
    dir_ord = "ASC" if f_dict.get("order_dir") == "asc" else "DESC"

    query += f" ORDER BY {col_ord} {dir_ord}, q.id DESC"

    rows = [dict(r) for r in cur.execute(query, params).fetchall()]
    # [CÓDIGO MODIFICADO] - Passa edital_id para não puxar disciplinas desativadas no edital
    # [CÓDIGO EXCLUÍDO] _hidratar_tags_itens(cur, rows, "questao_assuntos", "questao_id")
    _hidratar_tags_itens(cur, rows, "questao_assuntos", "questao_id", edital_id=edital_id)
    conn.close()
    return rows


def inserir_questao_db(nova, edital_id=None):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()

        if not nova.get("id"):
            max_id = cur.execute("SELECT COALESCE(MAX(id), 0) FROM questoes").fetchone()[0]
            nova["id"] = int(max_id) + 1

        # [CÓDIGO MODIFICADO] - Removidas as colunas disciplina e assunto do INSERT
        # [CÓDIGO EXCLUÍDO]
        # INSERT INTO questoes (..., disciplina, assunto, ...) VALUES (...)
        cur.execute("""
            INSERT INTO questoes (
                id, banca, instituicao, ano, enunciado,
                dificuldade, tipo, alt_a, alt_b, alt_c, alt_d, alt_e,
                gabarito, respondidas, acertos, imagem, comentarios, texto_apoio, data_insercao
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            int(nova["id"]),
            nova.get("banca", ""),
            nova.get("instituicao", ""),
            str(nova.get("ano", "")),
            normalizar_texto_para_banco(nova.get("enunciado", "")),
            nova.get("dificuldade", "Médio"),
            nova.get("tipo", "ME"),
            normalizar_texto_para_banco(nova.get("alt_a", "")),
            normalizar_texto_para_banco(nova.get("alt_b", "")),
            normalizar_texto_para_banco(nova.get("alt_c", "")),
            normalizar_texto_para_banco(nova.get("alt_d", "")),
            normalizar_texto_para_banco(nova.get("alt_e", "")),
            nova.get("gabarito", ""),
            int(nova.get("respondidas", 0) or 0),
            int(nova.get("acertos", 0) or 0),
            nova.get("imagem", ""),
            normalizar_texto_para_banco(nova.get("comentarios", "")),
            nova.get("texto_apoio", ""),
            nova.get("data_insercao", "")
        ))

        # [CÓDIGO INSERIDO] - Salva tags N:N em questao_assuntos
        _sincronizar_tags_item(cur, "questao_assuntos", "questao_id", nova["id"], nova, edital_id=edital_id)

        conn.commit()
        conn.close()
        return nova["id"]


def atualizar_questao_db(dados_q):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        # [CÓDIGO MODIFICADO] - Removidas as colunas disciplina e assunto do UPDATE
        # [CÓDIGO EXCLUÍDO]
        # UPDATE questoes SET ..., disciplina = ?, assunto = ?, ... WHERE id = ?
        cur.execute("""
            UPDATE questoes SET
                banca = ?, instituicao = ?, ano = ?, enunciado = ?,
                dificuldade = ?, tipo = ?,
                alt_a = ?, alt_b = ?, alt_c = ?, alt_d = ?, alt_e = ?,
                gabarito = ?, imagem = ?, comentarios = ?, texto_apoio = ?
            WHERE id = ?
        """, (
            dados_q.get("banca", ""),
            dados_q.get("instituicao", ""),
            str(dados_q.get("ano", "")),
            normalizar_texto_para_banco(dados_q.get("enunciado", "")),
            dados_q.get("dificuldade", "Médio"),
            dados_q.get("tipo", "ME"),
            normalizar_texto_para_banco(dados_q.get("alt_a", "")),
            normalizar_texto_para_banco(dados_q.get("alt_b", "")),
            normalizar_texto_para_banco(dados_q.get("alt_c", "")),
            normalizar_texto_para_banco(dados_q.get("alt_d", "")),
            normalizar_texto_para_banco(dados_q.get("alt_e", "")),
            dados_q.get("gabarito", ""),
            dados_q.get("imagem", ""),
            normalizar_texto_para_banco(dados_q.get("comentarios", "")),
            dados_q.get("texto_apoio", ""),
            int(dados_q["id"])
        ))
        atualizado = cur.rowcount > 0

        # [CÓDIGO INSERIDO] - Atualiza tags se vieram no payload
        if atualizado and ("assuntos_ids" in dados_q or "assunto" in dados_q):
            _sincronizar_tags_item(cur, "questao_assuntos", "questao_id", dados_q["id"], dados_q)

        conn.commit()
        conn.close()
        return atualizado


def salvar_lista_questoes_db(lista_dados):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        for q in lista_dados:
            cur.execute("""
                INSERT OR REPLACE INTO questoes (
                    id, banca, instituicao, ano, enunciado,
                    dificuldade, tipo, alt_a, alt_b, alt_c, alt_d, alt_e,
                    gabarito, respondidas, acertos, imagem, comentarios, texto_apoio, data_insercao
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                int(q["id"]), q.get("banca", ""), q.get("instituicao", ""), str(q.get("ano", "")),
                normalizar_texto_para_banco(q.get("enunciado", "")),
                q.get("dificuldade", "Médio"), q.get("tipo", "ME"),
                normalizar_texto_para_banco(q.get("alt_a", "")),
                normalizar_texto_para_banco(q.get("alt_b", "")),
                normalizar_texto_para_banco(q.get("alt_c", "")),
                normalizar_texto_para_banco(q.get("alt_d", "")),
                normalizar_texto_para_banco(q.get("alt_e", "")),
                q.get("gabarito", ""), int(q.get("respondidas", 0) or 0), int(q.get("acertos", 0) or 0),
                q.get("imagem", ""), normalizar_texto_para_banco(q.get("comentarios", "")),
                q.get("texto_apoio", ""), q.get("data_insercao", "")
            ))
            _sincronizar_tags_item(cur, "questao_assuntos", "questao_id", q["id"], q)
        conn.commit()
        conn.close()

def excluir_questao_db(qid):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        cur.execute("DELETE FROM questoes WHERE id = ?", (int(qid),))
        removido = cur.rowcount > 0
        conn.commit()
        conn.close()
        return removido


# --- TEXTOS DE APOIO ---
def carregar_textos_db():
    conn = get_conn()
    rows = conn.execute("SELECT id, titulo, conteudo FROM textos_apoio").fetchall()
    conn.close()
    return [dict(r) for r in rows]


def salvar_texto_db(novo):
    with db_lock:
        conn = get_conn()
        conn.execute(
            "INSERT INTO textos_apoio (id, titulo, conteudo) VALUES (?, ?, ?)",
            (novo["id"], novo["titulo"], normalizar_texto_para_banco(novo["conteudo"]))
        )
        conn.commit()
        conn.close()
        return True


def atualizar_texto_db(tid, titulo, conteudo):
    with db_lock:
        conn = get_conn()
        cur = conn.execute(
            "UPDATE textos_apoio SET titulo = ?, conteudo = ? WHERE id = ?",
            (titulo, normalizar_texto_para_banco(conteudo), str(tid))
        )
        ok = cur.rowcount > 0
        conn.commit()
        conn.close()
        return ok


def excluir_texto_db(tid):
    with db_lock:
        conn = get_conn()
        cur = conn.execute("DELETE FROM textos_apoio WHERE id = ?", (str(tid),))
        ok = cur.rowcount > 0
        conn.commit()
        conn.close()
        return ok


# --- FLASHCARDS ---
# --- FLASHCARDS ---
def carregar_flashcards_db(edital_id=None):
    conn = get_conn()
    cur = conn.cursor()
    query = "SELECT DISTINCT f.* FROM flashcards f WHERE 1=1"
    params = []

    if edital_id and str(edital_id).lower() not in ("", "todos", "none", "null"):
        query += """
            AND EXISTS (
                SELECT 1
                FROM flashcard_assuntos fa
                JOIN assuntos a ON a.id = fa.assunto_id
                JOIN disciplina_assuntos da ON da.assunto_id = a.id
                JOIN disciplinas d ON d.id = da.disciplina_id
                JOIN edital_assuntos ea
                  ON ea.edital_id = ?
                 AND LOWER(TRIM(ea.disciplina)) = LOWER(TRIM(d.nome))
                 AND LOWER(TRIM(ea.assunto)) = LOWER(TRIM(a.nome))
                WHERE fa.flashcard_id = f.id
            )
        """
        params.append(int(edital_id))

    query += " ORDER BY f.id ASC"
    rows = [dict(r) for r in cur.execute(query, params).fetchall()]
    # [CÓDIGO MODIFICADO] - Passa edital_id para não puxar disciplinas desativadas no edital
    # [CÓDIGO EXCLUÍDO] _hidratar_tags_itens(cur, rows, "flashcard_assuntos", "flashcard_id")
    _hidratar_tags_itens(cur, rows, "flashcard_assuntos", "flashcard_id", edital_id=edital_id)
    conn.close()
    return rows


def inserir_flashcard_db(fc, edital_id=None):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        if not fc.get("id"):
            max_id = cur.execute("SELECT COALESCE(MAX(id), 0) FROM flashcards").fetchone()[0]
            fc["id"] = int(max_id) + 1

        data_criacao = fc.get("data_criacao") or datetime.now().strftime("%d/%m/%Y")
        # [CÓDIGO MODIFICADO] - Removidas as colunas disciplina e assunto do INSERT
        # [CÓDIGO EXCLUÍDO]
        # INSERT INTO flashcards (id, disciplina, assunto, frente, verso, acertos, erros, data_criacao) VALUES (...)
        cur.execute("""
            INSERT INTO flashcards (id, frente, verso, acertos, erros, data_criacao)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (
            int(fc["id"]),
            fc.get("frente", ""),
            fc.get("verso", ""),
            int(fc.get("acertos", 0) or 0),
            int(fc.get("erros", 0) or 0),
            data_criacao
        ))

        _sincronizar_tags_item(cur, "flashcard_assuntos", "flashcard_id", fc["id"], fc, edital_id=edital_id)
        conn.commit()
        conn.close()
        return fc["id"]


def atualizar_flashcard_db(fc):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        atual = cur.execute("SELECT * FROM flashcards WHERE id = ?", (int(fc["id"]),)).fetchone()
        if not atual:
            conn.close()
            return False

        merged = dict(atual)
        merged.update(fc)
        # [CÓDIGO MODIFICADO] - Removidas as colunas disciplina e assunto do UPDATE
        # [CÓDIGO EXCLUÍDO]
        # UPDATE flashcards SET disciplina = ?, assunto = ?, frente = ?, verso = ?, acertos = ?, erros = ? WHERE id = ?
        cur.execute("""
            UPDATE flashcards
            SET frente = ?, verso = ?, acertos = ?, erros = ?
            WHERE id = ?
        """, (
            merged.get("frente", ""),
            merged.get("verso", ""),
            int(merged.get("acertos", 0) or 0),
            int(merged.get("erros", 0) or 0),
            int(fc["id"])
        ))

        if "assuntos_ids" in fc or "assunto" in fc:
            _sincronizar_tags_item(cur, "flashcard_assuntos", "flashcard_id", fc["id"], fc)

        conn.commit()
        conn.close()
        return True


def excluir_flashcard_db(fid):
    with db_lock:
        conn = get_conn()
        conn.execute("DELETE FROM flashcards WHERE id = ?", (int(fid),))
        conn.commit()
        conn.close()


# --- HISTÓRICO DE RESPOSTAS ---
def registrar_resposta_db(questao_id, alternativa_marcada):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        max_id = cur.execute("SELECT COALESCE(MAX(id), 0) FROM historico_respostas").fetchone()[0]
        proximo_id = int(max_id) + 1
        data_atual = datetime.now().strftime("%d/%m/%Y %H:%M")

        cur.execute("""
            INSERT INTO historico_respostas (id, data, questao_id, alternativa_marcada)
            VALUES (?, ?, ?, ?)
        """, (proximo_id, data_atual, int(questao_id), str(alternativa_marcada or "")))

        conn.commit()
        conn.close()
        return proximo_id


def listar_historico_db(edital_id=None):
    conn = get_conn()
    has_edital = bool(edital_id and str(edital_id).isdigit())
    params = []

    # [CÓDIGO MODIFICADO] - Filtra as disciplinas agregadas pelo edital ativo quando informado
    if has_edital:
        subquery_disc = """
            COALESCE((
                SELECT GROUP_CONCAT(DISTINCT d.nome)
                FROM questao_assuntos qa
                JOIN assuntos a ON a.id = qa.assunto_id
                JOIN disciplina_assuntos da ON da.assunto_id = a.id
                JOIN disciplinas d ON d.id = da.disciplina_id
                JOIN edital_assuntos ea
                  ON ea.edital_id = ?
                 AND LOWER(TRIM(ea.disciplina)) = LOWER(TRIM(d.nome))
                 AND LOWER(TRIM(ea.assunto)) = LOWER(TRIM(a.nome))
                WHERE qa.questao_id = h.questao_id
            ), 'Desconhecida')
        """
        params.append(int(edital_id))
    else:
        subquery_disc = """
            COALESCE((
                SELECT GROUP_CONCAT(DISTINCT d.nome)
                FROM questao_assuntos qa
                JOIN disciplina_assuntos da ON da.assunto_id = qa.assunto_id
                JOIN disciplinas d ON d.id = da.disciplina_id
                WHERE qa.questao_id = h.questao_id
            ), 'Desconhecida')
        """

    query = f"""
        SELECT
            h.id,
            h.data,
            h.questao_id AS q_id,
            h.alternativa_marcada,
            COALESCE(q.gabarito, '') AS gabarito,
            {subquery_disc} AS disciplina,
            COALESCE((
                SELECT GROUP_CONCAT(DISTINCT a.nome)
                FROM questao_assuntos qa
                JOIN assuntos a ON a.id = qa.assunto_id
                WHERE qa.questao_id = h.questao_id
            ), 'Desconhecido') AS assunto
        FROM historico_respostas h
        LEFT JOIN questoes q ON h.questao_id = q.id
        WHERE 1=1
    """

    if has_edital:
        query += """
            AND EXISTS (
                SELECT 1
                FROM questao_assuntos qa
                JOIN assuntos a ON a.id = qa.assunto_id
                JOIN disciplina_assuntos da ON da.assunto_id = a.id
                JOIN disciplinas d ON d.id = da.disciplina_id
                JOIN edital_assuntos ea
                  ON ea.edital_id = ?
                 AND LOWER(TRIM(ea.disciplina)) = LOWER(TRIM(d.nome))
                 AND LOWER(TRIM(ea.assunto)) = LOWER(TRIM(a.nome))
                WHERE qa.questao_id = h.questao_id
            )
        """
        params.append(int(edital_id))

    query += " ORDER BY h.id ASC"
    rows = conn.execute(query, params).fetchall()
    conn.close()

    logs = []
    for r in rows:
        alt_marcada = str(r["alternativa_marcada"] or "").strip()
        gabarito = str(r["gabarito"] or "").strip().upper()
        if alt_marcada in ("0", "1"):
            resultado_int = int(alt_marcada)
        else:
            resultado_int = 1 if alt_marcada.upper() == gabarito and gabarito != "" else 0

        disc_str = r["disciplina"]
        discs_list = [d.strip() for d in disc_str.split(",") if d.strip() and d.strip() != "Desconhecida"]

        logs.append({
            "id": r["id"],
            "data": r["data"],
            "q_id": r["q_id"],
            "disciplina": disc_str,
            "disciplinas_lista": discs_list,
            "assunto": r["assunto"],
            "alternativa_marcada": alt_marcada,
            "resultado": resultado_int
        })
    return logs



# [CÓDIGO INSERIDO] - CRUD de Resumos (migrados da antiga tabela flashcards)
def carregar_resumos_db(edital_id=None):
    conn = get_conn()
    cur = conn.cursor()
    query = "SELECT DISTINCT r.* FROM resumos r WHERE 1=1"
    params = []

    if edital_id and str(edital_id).lower() not in ("", "todos", "none", "null"):
        query += """
            AND EXISTS (
                SELECT 1
                FROM resumo_assuntos ra
                JOIN assuntos a ON a.id = ra.assunto_id
                JOIN disciplina_assuntos da ON da.assunto_id = a.id
                JOIN disciplinas d ON d.id = da.disciplina_id
                JOIN edital_assuntos ea
                  ON ea.edital_id = ?
                 AND LOWER(TRIM(ea.disciplina)) = LOWER(TRIM(d.nome))
                 AND LOWER(TRIM(ea.assunto)) = LOWER(TRIM(a.nome))
                WHERE ra.resumo_id = r.id
            )
        """
        params.append(int(edital_id))

    query += " ORDER BY r.id DESC"
    rows = [dict(r) for r in cur.execute(query, params).fetchall()]
    _hidratar_tags_itens(cur, rows, "resumo_assuntos", "resumo_id", edital_id=edital_id)
    conn.close()
    return rows


def inserir_resumo_db(res, edital_id=None):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        if not res.get("id"):
            max_id = cur.execute("SELECT COALESCE(MAX(id), 0) FROM resumos").fetchone()[0]
            res["id"] = int(max_id) + 1

        data_criacao = res.get("data_criacao") or datetime.now().strftime("%d/%m/%Y")
        cur.execute("""
            INSERT INTO resumos (id, frente, verso, leituras, data_criacao)
            VALUES (?, ?, ?, 0, ?)
        """, (
            int(res["id"]),
            res.get("frente", ""),
            res.get("verso", ""),
            data_criacao
        ))

        _sincronizar_tags_item(cur, "resumo_assuntos", "resumo_id", res["id"], res, edital_id=edital_id)
        conn.commit()
        conn.close()
        return res["id"]


def atualizar_resumo_db(res):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        atual = cur.execute("SELECT * FROM resumos WHERE id = ?", (int(res["id"]),)).fetchone()
        if not atual:
            conn.close()
            return False

        merged = dict(atual)
        merged.update(res)
        cur.execute("""
            UPDATE resumos
            SET frente = ?, verso = ?
            WHERE id = ?
        """, (
            merged.get("frente", ""),
            merged.get("verso", ""),
            int(res["id"])
        ))

        if "assuntos_ids" in res or "assunto" in res:
            _sincronizar_tags_item(cur, "resumo_assuntos", "resumo_id", res["id"], res)

        conn.commit()
        conn.close()
        return True


def registrar_leitura_resumo_db(rid):
    with db_lock:
        conn = get_conn()
        cur = conn.execute(
            "UPDATE resumos SET leituras = COALESCE(leituras, 0) + 1 WHERE id = ?",
            (int(rid),)
        )
        ok = cur.rowcount > 0
        leituras = 0
        if ok:
            leituras = conn.execute("SELECT leituras FROM resumos WHERE id = ?", (int(rid),)).fetchone()[0]
        conn.commit()
        conn.close()
        return ok, leituras


def excluir_resumo_db(rid):
    with db_lock:
        conn = get_conn()
        conn.execute("DELETE FROM resumos WHERE id = ?", (int(rid),))
        conn.commit()
        conn.close()

# --- CADERNO DE ANOTAÇÕES ---
def salvar_anotacao_db(questao_id, disciplina, assunto, anotacao):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        max_id = cur.execute("SELECT COALESCE(MAX(id), 0) FROM anotacoes").fetchone()[0]
        proximo_id = int(max_id) + 1
        data_atual = datetime.now().strftime("%d/%m/%Y %H:%M")

        cur.execute("""
            INSERT INTO anotacoes (id, data, questao_id, disciplina, assunto, anotacao)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (
            proximo_id,
            data_atual,
            int(questao_id) if questao_id is not None and str(questao_id).isdigit() else None,
            disciplina or "",
            assunto or "",
            anotacao or ""
        ))
        conn.commit()
        conn.close()
        return proximo_id


def atualizar_anotacao_db(aid, anotacao):
    with db_lock:
        conn = get_conn()
        cur = conn.execute("UPDATE anotacoes SET anotacao = ? WHERE id = ?", (anotacao, int(aid)))
        ok = cur.rowcount > 0
        conn.commit()
        conn.close()
        return ok


def excluir_anotacao_db(aid):
    with db_lock:
        conn = get_conn()
        cur = conn.execute("DELETE FROM anotacoes WHERE id = ?", (int(aid),))
        ok = cur.rowcount > 0
        conn.commit()
        conn.close()
        return ok


def listar_anotacoes_db():
    conn = get_conn()
    rows = conn.execute("""
        SELECT id, data, questao_id AS q_id, disciplina, assunto, anotacao AS texto
        FROM anotacoes
        ORDER BY id DESC
    """).fetchall()
    conn.close()
    return [dict(r) for r in rows]


## --- OPÇÕES DINÂMICAS E TAXONOMIA ---
def extrair_opcoes_db(edital_id=None):
    conn = get_conn()
    cur = conn.cursor()

    bancas = [
        r[0] for r in cur.execute(
            "SELECT DISTINCT UPPER(TRIM(banca)) FROM questoes WHERE banca IS NOT NULL AND TRIM(banca) != '' ORDER BY 1"
        ).fetchall()
    ]
    instituicoes = [
        r[0] for r in cur.execute(
            "SELECT DISTINCT UPPER(TRIM(instituicao)) FROM questoes WHERE instituicao IS NOT NULL AND TRIM(instituicao) != '' ORDER BY 1"
        ).fetchall()
    ]

    if edital_id and str(edital_id).isdigit():
        rows_da = cur.execute("""
            SELECT DISTINCT d.nome AS disciplina, a.id AS assunto_id, a.nome AS assunto, a.parent_id
            FROM edital_assuntos ea
            JOIN disciplinas d ON LOWER(TRIM(d.nome)) = LOWER(TRIM(ea.disciplina))
            JOIN assuntos a ON LOWER(TRIM(a.nome)) = LOWER(TRIM(ea.assunto))
            WHERE ea.edital_id = ?
            ORDER BY d.nome ASC, a.nome ASC
        """, (int(edital_id),)).fetchall()
    else:
        rows_da = cur.execute("""
            SELECT DISTINCT d.nome AS disciplina, a.id AS assunto_id, a.nome AS assunto, a.parent_id
            FROM disciplinas d
            LEFT JOIN disciplina_assuntos da ON da.disciplina_id = d.id
            LEFT JOIN assuntos a ON a.id = da.assunto_id
            ORDER BY d.nome ASC, a.nome ASC
        """).fetchall()

    conn.close()

    disciplinas = sorted({r["disciplina"] for r in rows_da if r["disciplina"]})
    assuntos_final = [
        {"id": r["assunto_id"], "nome": r["assunto"], "disciplina": r["disciplina"], "parent_id": r["parent_id"]}
        for r in rows_da if r["assunto"]
    ]

    if not disciplinas:
        disciplinas = ["Geral"]
    if not bancas:
        bancas = ["BANCA PADRÃO"]

    return {
        "bancas": bancas,
        "instituicoes": instituicoes,
        "disciplinas": disciplinas,
        "assuntos": assuntos_final
    }

# [CÓDIGO MODIFICADO] - Inclui cor_primaria e cor_destaque na listagem
def listar_editais_db():
    conn = get_conn()
    rows = conn.execute(
        "SELECT id, nome, titulo_sistema, banca_padrao, cor_primaria, cor_destaque, ativo FROM editais ORDER BY id ASC"
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


# [CÓDIGO INSERIDO] - Atualiza a customização (título, banca e cores) de um edital
def atualizar_edital_db(edital_id, titulo_sistema, banca_padrao, cor_primaria, cor_destaque):
    with db_lock:
        conn = get_conn()
        cur = conn.execute("""
            UPDATE editais
            SET titulo_sistema = ?, banca_padrao = ?, cor_primaria = ?, cor_destaque = ?
            WHERE id = ?
        """, (
            (titulo_sistema or "").strip(),
            (banca_padrao or "").strip(),
            (cor_primaria or "#006837").strip(),
            (cor_destaque or "#f39c12").strip(),
            int(edital_id)
        ))
        ok = cur.rowcount > 0
        conn.commit()
        conn.close()
        return ok

def criar_edital_db(nome, titulo_sistema="", banca_padrao="", clonar_de_id=None):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO editais (nome, titulo_sistema, banca_padrao, ativo) VALUES (?, ?, ?, 0)",
            (nome.strip(), (titulo_sistema or f"Concurso {nome}").strip(), (banca_padrao or "").strip())
        )
        novo_id = cur.lastrowid

        if clonar_de_id and str(clonar_de_id).isdigit():
            cur.execute("""
                INSERT OR IGNORE INTO edital_assuntos (edital_id, disciplina, assunto)
                SELECT ?, disciplina, assunto FROM edital_assuntos WHERE edital_id = ?
            """, (novo_id, int(clonar_de_id)))

        conn.commit()
        conn.close()
        return novo_id


def ativar_edital_db(edital_id):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        cur.execute("UPDATE editais SET ativo = 0")
        cur.execute("UPDATE editais SET ativo = 1 WHERE id = ?", (int(edital_id),))
        ok = cur.rowcount > 0
        conn.commit()
        conn.close()
        return ok


def listar_assuntos_edital_db(edital_id):
    conn = get_conn()
    rows = conn.execute(
        "SELECT id, disciplina, assunto FROM edital_assuntos WHERE edital_id = ? ORDER BY disciplina, assunto",
        (int(edital_id),)
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def vincular_assunto_edital_db(edital_id, disciplina, assunto):
    with db_lock:
        conn = get_conn()
        conn.execute(
            "INSERT OR IGNORE INTO edital_assuntos (edital_id, disciplina, assunto) VALUES (?, ?, ?)",
            (int(edital_id), disciplina.strip(), assunto.strip())
        )
        conn.commit()
        conn.close()


def desvincular_assunto_edital_db(edital_id, disciplina, assunto):
    with db_lock:
        conn = get_conn()
        conn.execute(
            "DELETE FROM edital_assuntos WHERE edital_id = ? AND LOWER(TRIM(disciplina)) = ? AND LOWER(TRIM(assunto)) = ?",
            (int(edital_id), disciplina.strip().lower(), assunto.strip().lower())
        )
        conn.commit()
        conn.close()



# [CÓDIGO INSERIDO] - CRUD de Disciplinas, Assuntos (Pai/Filho) e Vínculos N:N
def listar_disciplinas_db():
    conn = get_conn()
    rows = conn.execute("SELECT id, nome FROM disciplinas ORDER BY nome ASC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


def criar_disciplina_db(nome):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        cur.execute("INSERT INTO disciplinas (nome) VALUES (?)", (nome.strip(),))
        novo_id = cur.lastrowid
        conn.commit()
        conn.close()
        return novo_id


def renomear_disciplina_db(disc_id, novo_nome):
    with db_lock:
        conn = get_conn()
        cur = conn.execute("UPDATE disciplinas SET nome = ? WHERE id = ?", (novo_nome.strip(), int(disc_id)))
        ok = cur.rowcount > 0
        conn.commit()
        conn.close()
        return ok


def excluir_disciplina_db(disc_id):
    with db_lock:
        conn = get_conn()
        cur = conn.execute("DELETE FROM disciplinas WHERE id = ?", (int(disc_id),))
        ok = cur.rowcount > 0
        conn.commit()
        conn.close()
        return ok


def listar_assuntos_db():
    conn = get_conn()
    rows = conn.execute("""
        SELECT
            a.id,
            a.nome,
            a.parent_id,
            GROUP_CONCAT(d.id) AS disciplinas_ids,
            GROUP_CONCAT(d.nome, ', ') AS disciplinas_nomes
        FROM assuntos a
        LEFT JOIN disciplina_assuntos da ON da.assunto_id = a.id
        LEFT JOIN disciplinas d ON d.id = da.disciplina_id
        GROUP BY a.id
        ORDER BY a.nome ASC
    """).fetchall()
    conn.close()
    res = []
    for r in rows:
        d = dict(r)
        d["disciplinas_ids"] = [int(x) for x in str(d["disciplinas_ids"]).split(",")] if d["disciplinas_ids"] else []
        d["disciplinas_nomes"] = d["disciplinas_nomes"] or ""
        res.append(d)
    return res


def _eh_descendente(cur, possivel_filho_id, alvo_id):
    row = cur.execute("""
        WITH RECURSIVE descendentes(id) AS (
            SELECT id FROM assuntos WHERE parent_id = ?
            UNION ALL
            SELECT a.id FROM assuntos a JOIN descendentes d ON a.parent_id = d.id
        )
        SELECT 1 FROM descendentes WHERE id = ? LIMIT 1
    """, (int(alvo_id), int(possivel_filho_id))).fetchone()
    return row is not None


def criar_assunto_db(nome, parent_id=None, disciplinas_ids=None):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        pid = int(parent_id) if parent_id and str(parent_id).isdigit() else None
        cur.execute("INSERT INTO assuntos (nome, parent_id) VALUES (?, ?)", (nome.strip(), pid))
        novo_id = cur.lastrowid

        for did in _normalizar_lista_ids(disciplinas_ids):
            cur.execute(
                "INSERT OR IGNORE INTO disciplina_assuntos (disciplina_id, assunto_id) VALUES (?, ?)",
                (did, novo_id)
            )
        conn.commit()
        conn.close()
        return novo_id


def atualizar_assunto_db(assunto_id, nome=None, parent_id="MANTER", disciplinas_ids=None):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        aid = int(assunto_id)

        atual = cur.execute("SELECT * FROM assuntos WHERE id = ?", (aid,)).fetchone()
        if not atual:
            conn.close()
            return False, "Assunto não encontrado"

        novo_nome = nome.strip() if nome is not None and nome.strip() else atual["nome"]

        if parent_id == "MANTER":
            novo_pid = atual["parent_id"]
        elif parent_id is None or str(parent_id).strip() == "":
            novo_pid = None
        else:
            novo_pid = int(parent_id)
            if novo_pid == aid or _eh_descendente(cur, novo_pid, aid):
                conn.close()
                return False, "Ciclo detectado: um assunto não pode ser filho de si mesmo ou de um subassunto seu."

        cur.execute("UPDATE assuntos SET nome = ?, parent_id = ? WHERE id = ?", (novo_nome, novo_pid, aid))

        if disciplinas_ids is not None:
            cur.execute("DELETE FROM disciplina_assuntos WHERE assunto_id = ?", (aid,))
            for did in _normalizar_lista_ids(disciplinas_ids):
                cur.execute(
                    "INSERT OR IGNORE INTO disciplina_assuntos (disciplina_id, assunto_id) VALUES (?, ?)",
                    (did, aid)
                )

        conn.commit()
        conn.close()
        return True, "Atualizado"


def excluir_assunto_db(assunto_id):
    with db_lock:
        conn = get_conn()
        cur = conn.execute("DELETE FROM assuntos WHERE id = ?", (int(assunto_id),))
        ok = cur.rowcount > 0
        conn.commit()
        conn.close()
        return ok

# [CÓDIGO INSERIDO] - CRUD de Perfis de Extração de PDF
def listar_perfis_pdf_db():
    conn = get_conn()
    rows = conn.execute("SELECT * FROM perfis_pdf ORDER BY nome ASC").fetchall()
    conn.close()
    return [dict(r) for r in rows]

# [CÓDIGO MODIFICADO] - Inclui config_json no salvamento do perfil
def salvar_perfil_pdf_db(dados):
    with db_lock:
        conn = get_conn()
        cur = conn.cursor()
        cfg_str = dados.get("config_json", "{}")
        if not isinstance(cfg_str, str):
            cfg_str = json.dumps(cfg_str, ensure_ascii=False)

        cur.execute("""
            INSERT INTO perfis_pdf (nome, disciplina, assunto, banca, instituicao, ano, modo_prova, padroes_ruido, regex_questao, config_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(nome) DO UPDATE SET
                disciplina = excluded.disciplina,
                assunto = excluded.assunto,
                banca = excluded.banca,
                instituicao = excluded.instituicao,
                ano = excluded.ano,
                modo_prova = excluded.modo_prova,
                padroes_ruido = excluded.padroes_ruido,
                regex_questao = excluded.regex_questao,
                config_json = excluded.config_json
        """, (
            dados.get("nome", "").strip(),
            dados.get("disciplina", ""),
            dados.get("assunto", ""),
            dados.get("banca", ""),
            dados.get("instituicao", ""),
            str(dados.get("ano", "")),
            1 if dados.get("modo_prova") else 0,
            dados.get("padroes_ruido", ""),
            dados.get("regex_questao", ""),
            cfg_str
        ))
        conn.commit()
        conn.close()
        return True

def excluir_perfil_pdf_db(pid):
    with db_lock:
        conn = get_conn()
        cur = conn.execute("DELETE FROM perfis_pdf WHERE id = ?", (int(pid),))
        ok = cur.rowcount > 0
        conn.commit()
        conn.close()
        return ok