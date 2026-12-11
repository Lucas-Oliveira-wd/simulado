import os
import shutil
import sqlite3
from datetime import datetime

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_DIR = os.path.join(BASE_DIR, "../banco_de_dados")
ARQ_SQLITE = os.path.join(DB_DIR, "banco_estudos.db")

def migrar():
    if not os.path.exists(ARQ_SQLITE):
        print(f"Banco não encontrado em: {ARQ_SQLITE}")
        return

    # 1. Backup de segurança
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_path = os.path.join(DB_DIR, f"banco_estudos_backup_{stamp}.db")
    shutil.copy2(ARQ_SQLITE, backup_path)
    print(f"Backup criado em: {backup_path}")

    conn = sqlite3.connect(ARQ_SQLITE)
    cur = conn.cursor()

    # Verifica se já foi migrado
    tabelas = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
    if "resumos" in tabelas:
        print("A tabela 'resumos' já existe. Migração abortada para evitar sobrescrita.")
        conn.close()
        return

    try:
        cur.execute("PRAGMA foreign_keys = OFF;")
        cur.execute("BEGIN TRANSACTION;")

        # 2. Renomeia flashcards -> resumos
        cur.execute("ALTER TABLE flashcards RENAME TO resumos;")

        # Adiciona coluna leituras se não existir
        cols = [r[1] for r in cur.execute("PRAGMA table_info(resumos)").fetchall()]
        if "leituras" not in cols:
            cur.execute("ALTER TABLE resumos ADD COLUMN leituras INTEGER DEFAULT 0;")

        # 3. Renomeia flashcard_assuntos -> resumo_assuntos
        if "flashcard_assuntos" in tabelas:
            cur.execute("ALTER TABLE flashcard_assuntos RENAME TO resumo_assuntos;")
            cols_ra = [r[1] for r in cur.execute("PRAGMA table_info(resumo_assuntos)").fetchall()]
            if "flashcard_id" in cols_ra:
                cur.execute("ALTER TABLE resumo_assuntos RENAME COLUMN flashcard_id TO resumo_id;")

        # 4. Cria as novas tabelas limpas de flashcards
        cur.execute("""
            CREATE TABLE IF NOT EXISTS flashcards (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                frente TEXT,
                verso TEXT,
                acertos INTEGER DEFAULT 0,
                erros INTEGER DEFAULT 0,
                data_criacao TEXT
            );
        """)

        cur.execute("""
            CREATE TABLE IF NOT EXISTS flashcard_assuntos (
                flashcard_id INTEGER NOT NULL,
                assunto_id INTEGER NOT NULL,
                PRIMARY KEY (flashcard_id, assunto_id),
                FOREIGN KEY (flashcard_id) REFERENCES flashcards(id) ON DELETE CASCADE,
                FOREIGN KEY (assunto_id) REFERENCES assuntos(id) ON DELETE CASCADE
            );
        """)

        conn.commit()
        cur.execute("PRAGMA foreign_keys = ON;")

        qtd_resumos = cur.execute("SELECT COUNT(*) FROM resumos").fetchone()[0]
        print(f"Migração concluída com sucesso! {qtd_resumos} registros movidos para 'resumos'.")
        print("Tabelas 'flashcards' e 'flashcard_assuntos' criadas vazias.")

    except Exception as e:
        conn.rollback()
        print(f"Erro na migração (rollback aplicado): {e}")
    finally:
        conn.close()

if __name__ == "__main__":
    migrar()