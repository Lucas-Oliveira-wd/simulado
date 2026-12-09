# [CÓDIGO INSERIDO] - Script novo de migração e unificação para SQLite
import os
import re
import html
import sqlite3
from datetime import datetime
from openpyxl import load_workbook

# --- CONFIGURAÇÃO DE CAMINHOS (mesmo padrão do server.py) ---
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_DIR = os.path.join(BASE_DIR, "../banco_de_dados")

ARQ_SQLITE = os.path.join(DB_DIR, "banco_estudos.db")
ARQ_QUESTOES_ATUAL = os.path.join(DB_DIR, "questoes_concurso.xlsx")
ARQ_BKP_ANSA = os.path.join(DB_DIR, "questoes_concurso - bkp ansa.xlsx")
ARQ_BKP_PG = os.path.join(DB_DIR, "questoes_concurso - bkp ponta grossa.xlsx")
ARQ_FLASHCARDS = os.path.join(DB_DIR, "flashcards.xlsx")
ARQ_HISTORICO = os.path.join(DB_DIR, "historico_respostas.xlsx")
ARQ_ANOTACOES = os.path.join(DB_DIR, "caderno_anotacoes.xlsx")


def normalizar_para_comparacao(texto):
    if not texto:
        return ""
    texto_sem_tags = re.sub(r'<[^>]+>', '', str(texto))
    texto_decodificado = html.unescape(texto_sem_tags)
    return re.sub(r'[\W_]+', '', texto_decodificado).lower().strip()


def gerar_assinatura(row_dict):
    return (
        normalizar_para_comparacao(row_dict.get("enunciado")),
        normalizar_para_comparacao(row_dict.get("alt_a")),
        normalizar_para_comparacao(row_dict.get("alt_b")),
        normalizar_para_comparacao(row_dict.get("alt_c")),
        normalizar_para_comparacao(row_dict.get("alt_d")),
        normalizar_para_comparacao(row_dict.get("alt_e")),
    )


def criar_tabelas(conn):
    cur = conn.cursor()
    cur.executescript("""
        PRAGMA foreign_keys = ON;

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

        CREATE INDEX IF NOT EXISTS idx_questoes_disc_assunto ON questoes(disciplina, assunto);
        CREATE INDEX IF NOT EXISTS idx_hist_qid ON historico_respostas(questao_id);
        CREATE INDEX IF NOT EXISTS idx_fc_disc_assunto ON flashcards(disciplina, assunto);
    """)
    conn.commit()


def ler_planilha_questoes(caminho):
    if not os.path.exists(caminho):
        print(f"[AVISO] Arquivo não encontrado: {caminho}")
        return [], []

    wb = load_workbook(caminho, data_only=True)
    questoes = []
    textos = []

    if "questoes" in wb.sheetnames:
        ws = wb["questoes"]
        for r in ws.iter_rows(min_row=2, values_only=True):
            if r[0] is None:
                continue
            questoes.append({
                "id": int(r[0]),
                "banca": str(r[1]).strip() if r[1] is not None else "",
                "instituicao": str(r[2]).strip() if r[2] is not None else "",
                "ano": str(r[3]).strip() if r[3] is not None else "",
                "enunciado": str(r[4]) if r[4] is not None else "",
                "disciplina": str(r[5]).strip() if r[5] is not None else "",
                "assunto": str(r[6]).strip() if r[6] is not None else "",
                "dificuldade": str(r[7]).strip() if r[7] is not None else "Médio",
                "tipo": str(r[8]).strip() if r[8] is not None else "ME",
                "alt_a": str(r[9]) if r[9] is not None else "",
                "alt_b": str(r[10]) if r[10] is not None else "",
                "alt_c": str(r[11]) if r[11] is not None else "",
                "alt_d": str(r[12]) if r[12] is not None else "",
                "alt_e": str(r[13]) if r[13] is not None else "",
                "gabarito": str(r[14]).strip() if r[14] is not None else "",
                "respondidas": int(r[15]) if r[15] else 0,
                "acertos": int(r[16]) if r[16] else 0,
                "imagem": str(r[17]).strip() if len(r) > 17 and r[17] is not None else "",
                "comentarios": str(r[18]) if len(r) > 18 and r[18] is not None else "",
                "texto_apoio": str(r[19]).strip() if len(r) > 19 and r[19] is not None else "",
                "data_insercao": str(r[20]).strip() if len(r) > 20 and r[20] is not None else "",
            })

    if "textos" in wb.sheetnames:
        ws_t = wb["textos"]
        for r in ws_t.iter_rows(min_row=2, values_only=True):
            if r[0] is None:
                continue
            textos.append({
                "id": str(r[0]).strip(),
                "titulo": str(r[1]).strip() if r[1] is not None else "",
                "conteudo": str(r[2]) if r[2] is not None else "",
            })

    return questoes, textos


def migrar():
    if os.path.exists(ARQ_SQLITE):
        os.remove(ARQ_SQLITE)
        print("[INFO] Banco SQLite anterior removido para recriação limpa.")

    conn = sqlite3.connect(ARQ_SQLITE)
    criar_tabelas(conn)
    cur = conn.cursor()

    # 1. Ler IDs referenciados no histórico para proteger questões órfãs
    ids_historico = set()
    if os.path.exists(ARQ_HISTORICO):
        wb_h = load_workbook(ARQ_HISTORICO, data_only=True)
        ws_h = wb_h.active
        for r in ws_h.iter_rows(min_row=2, values_only=True):
            if r[0] is not None and r[2] is not None:
                ids_historico.add(int(r[2]))

    # 2. Carregar banco atual e backups
    q_atual, t_atual = ler_planilha_questoes(ARQ_QUESTOES_ATUAL)
    q_ansa, t_ansa = ler_planilha_questoes(ARQ_BKP_ANSA)
    q_pg, t_pg = ler_planilha_questoes(ARQ_BKP_PG)

    # 3. Inserir textos de apoio (sem duplicar ID)
    textos_inseridos = set()
    for lista_t in [t_atual, t_ansa, t_pg]:
        for t in lista_t:
            if t["id"] not in textos_inseridos:
                cur.execute(
                    "INSERT INTO textos_apoio (id, titulo, conteudo) VALUES (?, ?, ?)",
                    (t["id"], t["titulo"], t["conteudo"])
                )
                textos_inseridos.add(t["id"])

    # 4. Inserir questões do banco ATUAL preservando 100% dos IDs
    ids_usados = set()
    assinaturas_usadas = set()

    # [CÓDIGO EXCLUÍDO] - Bloco temporário de diagnóstico
    # mapa_debug = {}
    # duplicados_atual = []
    # for idx, q in enumerate(q_atual, start=2):
    #     qid = q["id"]
    #     if qid in mapa_debug:
    #         duplicados_atual.append((qid, mapa_debug[qid], (idx, q["disciplina"], q["enunciado"][:80])))
    #     else:
    #         mapa_debug[qid] = (idx, q["disciplina"], q["enunciado"][:80])
    #
    # if duplicados_atual:
    #     print(f"\n[DIAGNÓSTICO] Encontrados {len(duplicados_atual)} IDs repetidos em questoes_concurso.xlsx:")
    #     for qid, prim, seg in duplicados_atual:
    #         print(f"  ID {qid}:")
    #         print(f"    1ª ocorrência (Linha {prim[0]} | {prim[1]}): {prim[2]!r}")
    #         print(f"    2ª ocorrência (Linha {seg[0]} | {seg[1]}): {seg[2]!r}")
    #     conn.close()
    #     return

    # [CÓDIGO INSERIDO] - Calcula proximo_id antes do loop para evitar colisão com IDs posteriores do banco atual
    proximo_id = max((q["id"] for q in q_atual), default=0) + 1
    duplicadas_puladas = 0
    conflitos_id_resolvidos = 0

    for q in q_atual:

        # [CÓDIGO INSERIDO] - Ignora duplicata exata (ex: ID 6432) e gera novo ID se houver conflito (ex: ID 6325)
        sig = gerar_assinatura(q)
        if sig in assinaturas_usadas:
            duplicadas_puladas += 1
            continue

        if q["id"] in ids_usados:
            qid_final = proximo_id
            proximo_id += 1
            conflitos_id_resolvidos += 1
        else:
            qid_final = q["id"]

        # [CÓDIGO MODIFICADO] - Usa qid_final no lugar de q["id"]
        # cur.execute("""...""", (q["id"], q["banca"], ...))
        cur.execute("""
                INSERT INTO questoes (
                    id, banca, instituicao, ano, enunciado, disciplina, assunto,
                    dificuldade, tipo, alt_a, alt_b, alt_c, alt_d, alt_e,
                    gabarito, respondidas, acertos, imagem, comentarios, texto_apoio, data_insercao
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
            qid_final, q["banca"], q["instituicao"], q["ano"], q["enunciado"],
            q["disciplina"], q["assunto"], q["dificuldade"], q["tipo"],
            q["alt_a"], q["alt_b"], q["alt_c"], q["alt_d"], q["alt_e"],
            q["gabarito"], q["respondidas"], q["acertos"], q["imagem"],
            q["comentarios"], q["texto_apoio"], q["data_insercao"]
        ))
        # [CÓDIGO MODIFICADO] - Registra qid_final e sig já calculada
        # ids_usados.add(q["id"])
        # assinaturas_usadas.add(gerar_assinatura(q))
        ids_usados.add(qid_final)
        assinaturas_usadas.add(sig)

    # [CÓDIGO EXCLUÍDO] - Contadores movidos para antes do loop do passo 4
    # proximo_id = max(ids_usados) + 1 if ids_usados else 1
    # duplicadas_puladas = 0
    # conflitos_id_resolvidos = 0
    resgatadas_bkp = 0
    duplicadas_puladas = 0
    conflitos_id_resolvidos = 0

    # 5. Mesclar backups (ANSA e Ponta Grossa) sem duplicar e resolvendo conflitos de ID
    for origem, lista_q in [("ANSA", q_ansa), ("Ponta Grossa", q_pg)]:
        for q in lista_q:
            sig = gerar_assinatura(q)
            if sig in assinaturas_usadas:
                duplicadas_puladas += 1
                continue

            # Se o ID original não conflita (especialmente útil para órfãs do histórico), mantém; senão gera novo
            if q["id"] not in ids_usados:
                novo_id = q["id"]
            else:
                novo_id = proximo_id
                proximo_id += 1
                conflitos_id_resolvidos += 1

            cur.execute("""
                INSERT INTO questoes (
                    id, banca, instituicao, ano, enunciado, disciplina, assunto,
                    dificuldade, tipo, alt_a, alt_b, alt_c, alt_d, alt_e,
                    gabarito, respondidas, acertos, imagem, comentarios, texto_apoio, data_insercao
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                novo_id, q["banca"], q["instituicao"], q["ano"], q["enunciado"],
                q["disciplina"], q["assunto"], q["dificuldade"], q["tipo"],
                q["alt_a"], q["alt_b"], q["alt_c"], q["alt_d"], q["alt_e"],
                q["gabarito"], q["respondidas"], q["acertos"], q["imagem"],
                q["comentarios"], q["texto_apoio"], q["data_insercao"]
            ))
            ids_usados.add(novo_id)
            assinaturas_usadas.add(sig)
            resgatadas_bkp += 1

    # 6. Importar Flashcards
    fc_count = 0
    if os.path.exists(ARQ_FLASHCARDS):
        wb_f = load_workbook(ARQ_FLASHCARDS, data_only=True)
        ws_f = wb_f.active
        data_padrao = datetime.now().strftime("%d/%m/%Y")
        for r in ws_f.iter_rows(min_row=2, values_only=True):
            if r[0] is None:
                continue
            cur.execute("""
                INSERT INTO flashcards (id, disciplina, assunto, frente, verso, acertos, erros, data_criacao)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                int(r[0]),
                str(r[1]).strip() if r[1] else "",
                str(r[2]).strip() if r[2] else "",
                str(r[3]) if r[3] else "",
                str(r[4]) if r[4] else "",
                int(r[5]) if r[5] else 0,
                int(r[6]) if r[6] else 0,
                data_padrao
            ))
            fc_count += 1

    # 7. Importar Histórico de Respostas
    hist_count = 0
    if os.path.exists(ARQ_HISTORICO):
        wb_h = load_workbook(ARQ_HISTORICO, data_only=True)
        ws_h = wb_h.active
        for r in ws_h.iter_rows(min_row=2, values_only=True):
            if r[0] is None:
                continue
            cur.execute("""
                INSERT INTO historico_respostas (id, data, questao_id, alternativa_marcada)
                VALUES (?, ?, ?, ?)
            """, (
                int(r[0]),
                str(r[1]) if r[1] else "",
                int(r[2]) if r[2] is not None else None,
                str(r[3]).strip() if len(r) > 3 and r[3] is not None else ""
            ))
            hist_count += 1

    # 8. Importar Caderno de Anotações (se existir)
    anot_count = 0
    if os.path.exists(ARQ_ANOTACOES):
        wb_a = load_workbook(ARQ_ANOTACOES, data_only=True)
        ws_a = wb_a.active
        for r in ws_a.iter_rows(min_row=2, values_only=True):
            if r[0] is None:
                continue
            cur.execute("""
                INSERT INTO anotacoes (id, data, questao_id, disciplina, assunto, anotacao)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (
                int(r[0]),
                str(r[1]) if r[1] else "",
                int(r[2]) if r[2] is not None else None,
                str(r[3]).strip() if r[3] else "",
                str(r[4]).strip() if r[4] else "",
                str(r[5]) if r[5] else ""
            ))
            anot_count += 1

    # 9. Criar Editais iniciais e mapear Disciplina > Assunto automaticamente
    editais_iniciais = [
        ("Petrobras", "Concurso Petrobras", "CESGRANRIO", 1),
        ("Transpetro", "Concurso Transpetro", "CESGRANRIO", 0),
        ("ANSA", "Concurso ANSA", "CESGRANRIO", 0),
        ("Ponta Grossa", "Prefeitura de Ponta Grossa", "INSTITUTO", 0),
    ]
    mapa_edital_id = {}
    for nome, titulo, banca, ativo in editais_iniciais:
        cur.execute(
            "INSERT INTO editais (nome, titulo_sistema, banca_padrao, ativo) VALUES (?, ?, ?, ?)",
            (nome, titulo, banca, ativo)
        )
        mapa_edital_id[nome] = cur.lastrowid

    def vincular_assuntos(nome_edital, lista_questoes):
        ed_id = mapa_edital_id[nome_edital]
        pares = {(q["disciplina"], q["assunto"]) for q in lista_questoes if q["disciplina"] and q["assunto"]}
        for disc, ass in pares:
            cur.execute(
                "INSERT OR IGNORE INTO edital_assuntos (edital_id, disciplina, assunto) VALUES (?, ?, ?)",
                (ed_id, disc, ass)
            )

    # Petrobras e Transpetro começam com a árvore atual; ANSA e PG com suas respectivas árvores
    vincular_assuntos("Petrobras", q_atual)
    vincular_assuntos("Transpetro", q_atual)
    vincular_assuntos("ANSA", q_ansa)
    vincular_assuntos("Ponta Grossa", q_pg)

    conn.commit()

    # 10. Auditoria final de órfãos no histórico
    orfaos = cur.execute("""
        SELECT COUNT(*) FROM historico_respostas
        WHERE questao_id NOT IN (SELECT id FROM questoes)
    """).fetchone()[0]

    total_q = cur.execute("SELECT COUNT(*) FROM questoes").fetchone()[0]
    conn.close()

    print("\n=== MIGRAÇÃO CONCLUÍDA COM SUCESSO ===")
    print(f"Arquivo gerado: {ARQ_SQLITE}")
    print(f"Textos de apoio: {len(textos_inseridos)}")
    print(f"Questões totais no SQLite: {total_q} (Atual: {len(q_atual)} | Resgatadas dos backups: {resgatadas_bkp})")
    print(f"  - Duplicatas ignoradas: {duplicadas_puladas}")
    print(f"  - Conflitos de ID resolvidos: {conflitos_id_resolvidos}")
    print(f"Flashcards importados: {fc_count}")
    print(f"Histórico de respostas: {hist_count} (Órfãos restantes: {orfaos})")
    print(f"Anotações importadas: {anot_count}")
    print("Editais criados: Petrobras (ativo), Transpetro, ANSA, Ponta Grossa")


if __name__ == "__main__":
    migrar()