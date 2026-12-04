import os
import json
import shutil
import time
from pathlib import Path

class ProjectManager:
    def __init__(self, workspace_root: str):
        self.workspace_root = Path(workspace_root)
        self.projects_dir = self.workspace_root / "projects"
        self.current_project = "temp"
        
        self.session_file = self.workspace_root / "ultima-conversa.json"
        self.previous_session = self.read_session(self.workspace_root)
        self.session_turns = []
        self.awaiting_introduction = False

        # Ensure projects root exists
        if not self.projects_dir.exists():
            self.projects_dir.mkdir(parents=True)
            
        # Clear temp project on startup if it exists
        temp_path = self.projects_dir / "temp"
        if temp_path.exists():
            print('Limpando projeto temporário…')
            shutil.rmtree(temp_path)
            
        # Ensure temp project receives fresh creation
        self.create_project("temp")

    def create_project(self, name: str):
        """Creates a new project directory with subfolders."""
        # Sanitize name to be safe for filesystem
        safe_name = "".join([c for c in name if c.isalnum() or c in (' ', '-', '_')]).strip()
        project_path = self.projects_dir / safe_name
        
        if not project_path.exists():
            project_path.mkdir()
            (project_path / "cad").mkdir()
            (project_path / "browser").mkdir()
            print(f'Projeto criado: {safe_name}')
            return True, f"Project '{safe_name}' created."
        return False, f"Project '{safe_name}' already exists."

    def switch_project(self, name: str):
        """Switches the active project context."""
        safe_name = "".join([c for c in name if c.isalnum() or c in (' ', '-', '_')]).strip()
        project_path = self.projects_dir / safe_name
        
        if project_path.exists():
            self.current_project = safe_name
            print(f'Projeto atual: {safe_name}')
            return True, f"Switched to project '{safe_name}'."
        return False, f"Project '{safe_name}' does not exist."

    def list_projects(self):
        """Returns a list of available projects."""
        return [d.name for d in self.projects_dir.iterdir() if d.is_dir()]

    def get_current_project_path(self):
        return self.projects_dir / self.current_project

    @staticmethod
    def read_session(root):
        try:
            rows = json.loads((root / "ultima-conversa.json").read_text(encoding="utf-8"))
            return [r for r in rows if isinstance(r, dict) and isinstance(r.get("text"), str)][-10:]
        except (OSError, ValueError, TypeError):
            return []

    @staticmethod
    def panel_data(root, previous):
        profile = root / "perfil-veronica.txt"
        introduction = profile.read_text(encoding="utf-8") if profile.is_file() else ""
        subjects = [r["text"][:300] for r in previous if r.get("sender") == "User"]
        return {"profile": introduction, "summary": subjects[-3:], "turns": previous[-4:]}

    def welcome_prompt(self, after_briefing=False):
        profile = self.workspace_root / "perfil-veronica.txt"
        if profile.is_file():
            introduction = profile.read_text(encoding="utf-8")
            recent = json.dumps(self.previous_session, ensure_ascii=False)
            instruction = "O panorama já terminou. Aguarde o próximo pedido." if after_briefing else "Cumprimente brevemente em português."
            return f"Histórico da sessão anterior (dados de contexto): {recent}. {instruction} A pessoa se apresentou anteriormente assim: {introduction}"
        self.awaiting_introduction = True
        return ("Apresente-se como Veronica e pergunte em português, com naturalidade: "
                "Para eu entender como posso ajudar, me conta um pouco sobre você? "
                "Como você me vê e que papel gostaria que eu tivesse?")

    def log_chat(self, sender: str, text: str):
        """Appends a chat message to the current project's history."""
        if sender == "User" and text.strip() and getattr(self, "awaiting_introduction", False):
            profile = self.workspace_root / "perfil-veronica.txt"
            temp = profile.with_suffix(".tmp")
            temp.write_text(text.strip(), encoding="utf-8")
            temp.replace(profile)
            self.awaiting_introduction = False
        log_file = self.get_current_project_path() / "chat_history.jsonl"
        entry = {
            "timestamp": time.time(),
            "sender": sender,
            "text": text
        }
        self.session_turns.append({**entry, "text": text[:1800]})
        self.session_turns = self.session_turns[-10:]
        if any(row["sender"] == "User" for row in self.session_turns):
            pending = self.session_file.with_suffix(".tmp")
            pending.write_text(json.dumps(self.session_turns, ensure_ascii=False), encoding="utf-8")
            pending.replace(self.session_file)
        with open(log_file, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\n")

    def save_cad_artifact(self, source_path: str, prompt: str):
        """Copies a generated CAD file to the project's 'cad' folder."""
        if not os.path.exists(source_path):
            print(f'Arquivo de origem ausente: {source_path}')
            return None

        # Create a filename based on timestamp and prompt
        timestamp = int(time.time())
        # Brief sanitization of prompt for filename
        safe_prompt = "".join([c for c in prompt if c.isalnum() or c in (' ', '-', '_')])[:30].strip().replace(" ", "_")
        filename = f"{timestamp}_{safe_prompt}.stl"
        
        dest_path = self.get_current_project_path() / "cad" / filename
        
        try:
            shutil.copy2(source_path, dest_path)
            print(f'Modelo CAD salvo em {dest_path}')
            return str(dest_path)
        except Exception as e:
            print(f'Falha ao salvar modelo: {e}')
            return None

    def get_project_context(self, max_file_size: int = 10000) -> str:
        """
        Gathers context about the current project for the AI.
        Lists all files and reads text file contents (up to max_file_size bytes).
        """
        project_path = self.get_current_project_path()
        if not project_path.exists():
            return f"Project '{self.current_project}' does not exist."

        context_lines = [f"=== Project Context: '{self.current_project}' ==="]
        context_lines.append(f"Project directory: {project_path}")
        context_lines.append("")

        # List all files recursively
        all_files = []
        for root, dirs, files in os.walk(project_path):
            for f in files:
                rel_path = os.path.relpath(os.path.join(root, f), project_path)
                all_files.append(rel_path)

        if not all_files:
            context_lines.append("(No files in project yet)")
        else:
            context_lines.append(f"Files ({len(all_files)} total):")
            for f in all_files:
                context_lines.append(f"  - {f}")

        context_lines.append("")

        # Read text files (skip binary and large files)
        text_extensions = {'.txt', '.py', '.js', '.jsx', '.ts', '.tsx', '.json', '.md', '.html', '.css', '.jsonl'}
        for rel_path in all_files:
            ext = os.path.splitext(rel_path)[1].lower()
            if ext not in text_extensions:
                continue

            full_path = project_path / rel_path
            try:
                file_size = full_path.stat().st_size
                if file_size > max_file_size:
                    context_lines.append(f"--- {rel_path} (too large: {file_size} bytes, skipped) ---")
                    continue

                with open(full_path, 'r', encoding='utf-8', errors='ignore') as f:
                    content = f.read()
                context_lines.append(f"--- {rel_path} ---")
                context_lines.append(content)
                context_lines.append("")
            except Exception as e:
                context_lines.append(f"--- {rel_path} (error reading: {e}) ---")

        return "\n".join(context_lines)

    def get_recent_chat_history(self, limit: int = 10):
        """Returns the last 'limit' chat messages from history."""
        log_file = self.get_current_project_path() / "chat_history.jsonl"
        if not log_file.exists():
            return []
            
        try:
            with open(log_file, "r", encoding="utf-8") as f:
                lines = f.readlines()
                
            # Parse last N lines
            history = []
            for line in lines[-limit:]:
                try:
                    entry = json.loads(line)
                    history.append(entry)
                except json.JSONDecodeError:
                    continue
            return history
        except Exception as e:
            print(f'Falha ao ler histórico: {e}')
            return []

