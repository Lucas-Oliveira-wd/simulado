# [CÓDIGO INSERIDO] - Remove as colunas legadas disciplina/assunto de questoes e flashcards
import os
import sqlite3

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_DIR = os.path.join(BASE_DIR, "../banco_de_dados")
ARQ_SQLITE = os.path.join(DB_DIR, "banco_estudos.db")


def limpar():
    conn = sqlite3.connect(ARQ_SQLITE)
    cur = conn.cursor()

    # Trava de segurança: garante que a taxonomia relacional já foi populada
    qtd_qa = cur.execute("SELECT COUNT(*) FROM questao_assuntos").fetchone()[0]
    qtd_fa = cur.execute("SELECT COUNT(*) FROM flashcard_assuntos").fetchone()[0]
    if qtd_qa == 0 or qtd_fa == 0:
        print(f"[ABORTADO] Vínculos vazios (questao_assuntos={qtd_qa}, flashcard_assuntos={qtd_fa}).")
        conn.close()
        return

    # 1. Remove índices que referenciam as colunas antigas
    cur.execute("DROP INDEX IF EXISTS idx_questoes_disc_assunto;")
    cur.execute("DROP INDEX IF EXISTS idx_fc_disc_assunto;")

    # 2. Remove colunas legadas de questoes e flashcards (idempotente)
    for tabela in ("questoes", "flashcards"):
        cols = {row[1] for row in cur.execute(f"PRAGMA table_info({tabela})").fetchall()}
        for col in ("disciplina", "assunto"):
            if col in cols:
                cur.execute(f"ALTER TABLE {tabela} DROP COLUMN {col};")
                print(f"[OK] Coluna '{col}' removida de '{tabela}'.")

    conn.commit()

    # Auditoria final do schema
    cols_q = [row[1] for row in cur.execute("PRAGMA table_info(questoes)").fetchall()]
    cols_f = [row[1] for row in cur.execute("PRAGMA table_info(flashcards)").fetchall()]
    conn.close()

    print("\n=== LIMPEZA CONCLUÍDA ===")
    print("Colunas atuais em questoes:", cols_q)
    print("Colunas atuais em flashcards:", cols_f)


if __name__ == "__main__":
    limpar()