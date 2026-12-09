# [CÓDIGO INSERIDO] - Script incremental para criar a taxonomia (Disciplinas, Assuntos Pai/Filho e Tags N:N)
import os
import sqlite3

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_DIR = os.path.join(BASE_DIR, "../banco_de_dados")
ARQ_SQLITE = os.path.join(DB_DIR, "banco_estudos.db")

# Assuntos genéricos que NÃO devem ser fundidos entre disciplinas diferentes
ASSUNTOS_GENERICOS = {"conceitos básicos", "geral", "introdução", "revisão"}


def normalizar_disciplina(nome):
    txt = str(nome or "").strip()
    if txt.lower() == "fundamentos de engenharia":
        return "Fundamentos de Engenharia"
    return txt


def evoluir():
    if not os.path.exists(ARQ_SQLITE):
        print(f"[ERRO] Banco não encontrado em: {ARQ_SQLITE}")
        return

    conn = sqlite3.connect(ARQ_SQLITE)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    cur.executescript("""
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS disciplinas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT UNIQUE NOT NULL
        );

        CREATE TABLE IF NOT EXISTS assuntos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            parent_id INTEGER NULL,
            FOREIGN KEY (parent_id) REFERENCES assuntos(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS disciplina_assuntos (
            disciplina_id INTEGER NOT NULL,
            assunto_id INTEGER NOT NULL,
            PRIMARY KEY (disciplina_id, assunto_id),
            FOREIGN KEY (disciplina_id) REFERENCES disciplinas(id) ON DELETE CASCADE,
            FOREIGN KEY (assunto_id) REFERENCES assuntos(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS questao_assuntos (
            questao_id INTEGER NOT NULL,
            assunto_id INTEGER NOT NULL,
            PRIMARY KEY (questao_id, assunto_id),
            FOREIGN KEY (questao_id) REFERENCES questoes(id) ON DELETE CASCADE,
            FOREIGN KEY (assunto_id) REFERENCES assuntos(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS flashcard_assuntos (
            flashcard_id INTEGER NOT NULL,
            assunto_id INTEGER NOT NULL,
            PRIMARY KEY (flashcard_id, assunto_id),
            FOREIGN KEY (flashcard_id) REFERENCES flashcards(id) ON DELETE CASCADE,
            FOREIGN KEY (assunto_id) REFERENCES assuntos(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_assuntos_parent ON assuntos(parent_id);
        CREATE INDEX IF NOT EXISTS idx_qa_assunto ON questao_assuntos(assunto_id);
        CREATE INDEX IF NOT EXISTS idx_fa_assunto ON flashcard_assuntos(assunto_id);
    """)

    # Limpa tabelas de taxonomia caso o script seja reexecutado durante testes
    cur.executescript("""
        DELETE FROM questao_assuntos;
        DELETE FROM flashcard_assuntos;
        DELETE FROM disciplina_assuntos;
        DELETE FROM assuntos;
        DELETE FROM disciplinas;
    """)

    # Normaliza grafia divergente na tabela questoes e flashcards
    cur.execute("UPDATE questoes SET disciplina = 'Fundamentos de Engenharia' WHERE LOWER(TRIM(disciplina)) = 'fundamentos de engenharia'")
    cur.execute("UPDATE flashcards SET disciplina = 'Fundamentos de Engenharia' WHERE LOWER(TRIM(disciplina)) = 'fundamentos de engenharia'")

    mapa_disc_id = {}      # lower(nome) -> id
    mapa_assunto_id = {}   # chave_unica -> id

    def obter_ou_criar_disciplina(nome_raw):
        nome = normalizar_disciplina(nome_raw)
        if not nome:
            return None
        chave = nome.lower()
        if chave not in mapa_disc_id:
            cur.execute("INSERT INTO disciplinas (nome) VALUES (?)", (nome,))
            mapa_disc_id[chave] = cur.lastrowid
        return mapa_disc_id[chave]

    def obter_ou_criar_assunto(nome_raw, disc_nome=""):
        nome = str(nome_raw or "").strip()
        if not nome:
            return None

        # Desambigua nomes genéricos (ex: "Conceitos Básicos" -> "Conceitos Básicos (Informática)")
        if nome.lower() in ASSUNTOS_GENERICOS and disc_nome:
            nome_final = f"{nome} ({disc_nome})"
        else:
            nome_final = nome

        chave = nome_final.lower()
        if chave not in mapa_assunto_id:
            cur.execute("INSERT INTO assuntos (nome, parent_id) VALUES (?, NULL)", (nome_final,))
            mapa_assunto_id[chave] = cur.lastrowid
        return mapa_assunto_id[chave]

    # 1. Popular a partir das QUESTÕES
    questoes = cur.execute("SELECT id, disciplina, assunto FROM questoes").fetchall()
    vinc_q = 0
    for q in questoes:
        d_nome = normalizar_disciplina(q["disciplina"])
        d_id = obter_ou_criar_disciplina(d_nome)
        a_id = obter_ou_criar_assunto(q["assunto"], d_nome)

        if d_id and a_id:
            cur.execute(
                "INSERT OR IGNORE INTO disciplina_assuntos (disciplina_id, assunto_id) VALUES (?, ?)",
                (d_id, a_id)
            )
        if a_id:
            cur.execute(
                "INSERT OR IGNORE INTO questao_assuntos (questao_id, assunto_id) VALUES (?, ?)",
                (q["id"], a_id)
            )
            vinc_q += 1

    # 2. Popular a partir dos FLASHCARDS
    flashcards = cur.execute("SELECT id, disciplina, assunto FROM flashcards").fetchall()
    vinc_f = 0
    for f in flashcards:
        d_nome = normalizar_disciplina(f["disciplina"])
        d_id = obter_ou_criar_disciplina(d_nome)
        a_id = obter_ou_criar_assunto(f["assunto"], d_nome)

        if d_id and a_id:
            cur.execute(
                "INSERT OR IGNORE INTO disciplina_assuntos (disciplina_id, assunto_id) VALUES (?, ?)",
                (d_id, a_id)
            )
        if a_id:
            cur.execute(
                "INSERT OR IGNORE INTO flashcard_assuntos (flashcard_id, assunto_id) VALUES (?, ?)",
                (f["id"], a_id)
            )
            vinc_f += 1

    conn.commit()

    # Diagnóstico final
    total_d = cur.execute("SELECT COUNT(*) FROM disciplinas").fetchone()[0]
    total_a = cur.execute("SELECT COUNT(*) FROM assuntos").fetchone()[0]
    total_da = cur.execute("SELECT COUNT(*) FROM disciplina_assuntos").fetchone()[0]
    compartilhados = cur.execute("""
        SELECT a.nome, GROUP_CONCAT(d.nome, ', ') AS discs
        FROM disciplina_assuntos da
        JOIN assuntos a ON a.id = da.assunto_id
        JOIN disciplinas d ON d.id = da.disciplina_id
        GROUP BY a.id
        HAVING COUNT(da.disciplina_id) > 1
    """).fetchall()

    conn.close()

    print("\n=== TAXONOMIA CRIADA COM SUCESSO ===")
    print(f"Disciplinas cadastradas: {total_d}")
    print(f"Assuntos únicos cadastrados: {total_a}")
    print(f"Vínculos Disciplina <-> Assunto: {total_da}")
    print(f"Tags vinculadas a Questões: {vinc_q}")
    print(f"Tags vinculadas a Flashcards: {vinc_f}")
    print(f"\nAssuntos compartilhados entre múltiplas disciplinas ({len(compartilhados)}):")
    for row in compartilhados:
        print(f"  - {row['nome']}  -->  [{row['discs']}]")


if __name__ == "__main__":
    evoluir()