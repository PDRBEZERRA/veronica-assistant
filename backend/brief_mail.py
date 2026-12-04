"""Leitura da caixa de entrada sem alterar o estado das mensagens."""
import email
import imaplib
import os
import json
import subprocess
from pathlib import Path
from datetime import datetime, timedelta
from email.policy import default


def outlook():
    script = Path(__file__).with_name("brief_outlook.ps1").read_text(encoding="utf-8-sig")
    exe = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    run = subprocess.run([str(exe), "-NoProfile", "-NonInteractive", "-Command", script],
                         capture_output=True, timeout=15, check=True, creationflags=subprocess.CREATE_NO_WINDOW)
    return json.loads(run.stdout.decode("utf-8-sig"))

def read_important():
    host = os.getenv("VERONICA_IMAP_HOST")
    if not host:
        return None  # A interface tenta o perfil local do Outlook clássico.
    user = os.getenv("VERONICA_IMAP_USER")
    password = os.getenv("VERONICA_IMAP_PASSWORD")
    if not user or not password:
        raise ValueError("Complete a configuração IMAP da caixa de entrada.")
    with imaplib.IMAP4_SSL(host, timeout=10) as box:
        box.login(user, password)
        if box.select("INBOX", readonly=True)[0] != "OK":
            raise ValueError("Não foi possível ler a caixa de entrada.")
        since = datetime.now() - timedelta(days=7)
        month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()[since.month-1]
        since_key = f"{since.day:02}-{month}-{since.year}"
        gmail = b"X-GM-EXT-1" in box.capabilities
        if gmail:
            status, found = box.uid("SEARCH", None, "X-GM-RAW", '"newer_than:7d {is:important is:starred} {is:unread is:starred}"')
        else:
            status, found = box.uid("SEARCH", None, "SINCE", since_key, "OR", "FLAGGED",
                                    "(UNSEEN OR HEADER Importance high OR HEADER X-Priority 1 HEADER X-Priority 2)")
        if status != "OK":
            raise ValueError("A consulta IMAP não foi concluída.")
        items = []
        ids = found[0].split()[-40:]
        if ids:
            status, parts = box.uid("FETCH", b",".join(ids), "(UID FLAGS BODY.PEEK[HEADER.FIELDS (SUBJECT FROM IMPORTANCE X-PRIORITY)])")
            if status != "OK":
                raise ValueError("Falha ao consultar os cabeçalhos.")
            for meta, header in reversed([part for part in parts if isinstance(part, tuple)]):
                msg = email.message_from_bytes(header, policy=default)
                priority = (msg.get("Importance", "").lower() == "high" or msg.get("X-Priority", "").startswith(("1", "2"))
                            or b"\\Flagged" in meta)
                if gmail or priority:
                    items.append({"title": str(msg.get("Subject") or "Sem assunto"), "sender": str(msg.get("From") or "")})
                if len(items) == 3: break
        return {"source":"IMAP", "items":items}
