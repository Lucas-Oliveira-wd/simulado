import os  # [CÓDIGO INSERIDO]
import sqlite3

# [CÓDIGO INSERIDO] - Monta o caminho absoluto apontando para simulado/banco_de_dados/banco_estudos.db
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "..", "banco_de_dados", "banco_estudos.db")

# [CÓDIGO EXCLUÍDO]
# conn = sqlite3.connect("banco_estudos.db")

# [CÓDIGO MODIFICADO] - Abre o banco no caminho correto
conn = sqlite3.connect(DB_PATH)
cur = conn.cursor()

cur.execute("DELETE FROM historico_respostas WHERE questao_id NOT IN (SELECT id FROM questoes)")
cur.execute("DELETE FROM anotacoes WHERE questao_id IS NOT NULL AND questao_id NOT IN (SELECT id FROM questoes)")
cur.execute("DELETE FROM questao_assuntos WHERE questao_id NOT IN (SELECT id FROM questoes)")

conn.commit()
cur.execute("VACUUM")
conn.close()

print("Limpeza de registros órfãos concluída em:", DB_PATH)  # [CÓDIGO MODIFICADO]