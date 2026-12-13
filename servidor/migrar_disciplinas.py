# [CÓDIGO INSERIDO] - Script único para mover disciplinas específicas para dentro de "Conhecimentos Específicos"
import os
import shutil
import sqlite3
from datetime import datetime

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "../banco_de_dados/banco_estudos.db")

DISCIPLINA_DESTINO = "Conhecimentos Específicos"

DISCIPLINAS_MOVER = {
    "contabilidade de custos",
    "contabilidade gerencial",
    "matemática financeira",
    "contratação",
    "estatística",
}


def norm(txt):
    return str(txt or "").strip().lower()


def migrar():
    if not os.path.exists(DB_PATH):
        print(f"Banco não encontrado em: {DB_PATH}")
        return

    # 1. Backup de segurança automático
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_path = f"{DB_PATH}.bak_{ts}"
    shutil.copy2(DB_PATH, backup_path)
    print(f"Backup criado em: {backup_path}")

    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    cur = conn.cursor()

    # 2. Localiza a disciplina destino
    row_dest = cur.execute(
        "SELECT id, nome FROM disciplinas WHERE LOWER(TRIM(nome)) = LOWER(?)",
        (DISCIPLINA_DESTINO,)
    ).fetchone()

    if not row_dest:
        print(f"Disciplina '{DISCIPLINA_DESTINO}' não encontrada.")
        conn.close()
        return

    ce_id = row_dest["id"]
    ce_nome = row_dest["nome"]

    # 3. Seleciona estritamente as disciplinas declaradas em DISCIPLINAS_MOVER
    todas_discs = cur.execute("SELECT id, nome FROM disciplinas ORDER BY nome").fetchall()
    discs_mover = [d for d in todas_discs if norm(d["nome"]) in DISCIPLINAS_MOVER]

    if not discs_mover:
        print("Nenhuma disciplina encontrada para mover.")
        conn.close()
        return

    print(f"\nDisciplinas que serão movidas para '{ce_nome}':")
    for d in discs_mover:
        print(f"  - {d['nome']} (ID {d['id']})")

    for d in discs_mover:
        disc_id = d["id"]
        disc_nome = d["nome"].strip()

        # 3.1 Cria (ou reutiliza) o assunto pai com o nome da disciplina
        row_ass_pai = cur.execute(
            "SELECT id FROM assuntos WHERE LOWER(TRIM(nome)) = LOWER(?)",
            (disc_nome,)
        ).fetchone()

        if row_ass_pai:
            pai_id = row_ass_pai["id"]
            cur.execute("UPDATE assuntos SET parent_id = NULL WHERE id = ?", (pai_id,))
        else:
            cur.execute("INSERT INTO assuntos (nome, parent_id) VALUES (?, NULL)", (disc_nome,))
            pai_id = cur.lastrowid

        # Vincula o novo assunto pai à disciplina Conhecimentos Específicos
        cur.execute(
            "INSERT OR IGNORE INTO disciplina_assuntos (disciplina_id, assunto_id) VALUES (?, ?)",
            (ce_id, pai_id)
        )

        # 3.2 Move todos os assuntos dessa disciplina para Conhecimentos Específicos como filhos
        assuntos_filhos = cur.execute(
            "SELECT assunto_id FROM disciplina_assuntos WHERE disciplina_id = ?",
            (disc_id,)
        ).fetchall()

        for af in assuntos_filhos:
            aid = af["assunto_id"]
            cur.execute(
                "INSERT OR IGNORE INTO disciplina_assuntos (disciplina_id, assunto_id) VALUES (?, ?)",
                (ce_id, aid)
            )
            # Só define parent_id se ainda for raiz (preserva netos já existentes)
            if aid != pai_id:
                cur.execute(
                    "UPDATE assuntos SET parent_id = ? WHERE id = ? AND parent_id IS NULL",
                    (pai_id, aid)
                )

        # 3.3 Atualiza edital_assuntos (escopo dos editais)
        linhas_edital = cur.execute(
            "SELECT DISTINCT edital_id, assunto FROM edital_assuntos WHERE LOWER(TRIM(disciplina)) = LOWER(?)",
            (disc_nome,)
        ).fetchall()

        editais_afetados = set()
        for le in linhas_edital:
            editais_afetados.add(le["edital_id"])
            cur.execute(
                "INSERT OR IGNORE INTO edital_assuntos (edital_id, disciplina, assunto) VALUES (?, ?, ?)",
                (le["edital_id"], ce_nome, le["assunto"])
            )

        for eid in editais_afetados:
            cur.execute(
                "INSERT OR IGNORE INTO edital_assuntos (edital_id, disciplina, assunto) VALUES (?, ?, ?)",
                (eid, ce_nome, disc_nome)
            )

        cur.execute(
            "DELETE FROM edital_assuntos WHERE LOWER(TRIM(disciplina)) = LOWER(?)",
            (disc_nome,)
        )

        # 3.4 Atualiza anotações do caderno
        cur.execute(
            "UPDATE anotacoes SET disciplina = ? WHERE LOWER(TRIM(disciplina)) = LOWER(?)",
            (ce_nome, disc_nome)
        )

        # 3.5 Remove a disciplina antiga (ON DELETE CASCADE limpa disciplina_assuntos antigo)
        cur.execute("DELETE FROM disciplinas WHERE id = ?", (disc_id,))

    conn.commit()
    conn.close()
    print("\nMigração concluída com sucesso!")


if __name__ == "__main__":
    migrar()