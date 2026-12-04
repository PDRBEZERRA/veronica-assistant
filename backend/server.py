import sys
import asyncio

# Fix for asyncio subprocess support on Windows
# MUST BE SET BEFORE OTHER IMPORTS
if sys.platform == 'win32':
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())

import socketio
import uvicorn
from fastapi import FastAPI
import asyncio
import threading
import sys
import os
import json
from datetime import datetime
from pathlib import Path



from dotenv import load_dotenv
from project_manager import ProjectManager
from voice import DEFAULT_VOICE, GEMINI_VOICES, installed_voices, synthesize
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from authenticator import FaceAuthenticator
from welcome_flow import WelcomeFlow
from welcome import GREETINGS
from brief_mail import read_important, outlook
from kasa_agent import KasaAgent

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

# Create a Socket.IO server
sio = socketio.AsyncServer(async_mode='asgi', cors_allowed_origins='*')
app = FastAPI()
app_socketio = socketio.ASGIApp(sio, app)

import signal

# --- SHUTDOWN HANDLER ---
def signal_handler(sig, frame):
    print(f'Recebido sinal {sig}. Encerrando…')
    # Clean up audio loop
    if audio_loop:
        try:
            print('Encerrando áudio…')
            audio_loop.stop() 
        except:
            pass
    # Force kill
    print('Forçando encerramento…')
    os._exit(0)

signal.signal(signal.SIGINT, signal_handler)
signal.signal(signal.SIGTERM, signal_handler)

# Global state
audio_loop = None
confirmation_owners = {}
loop_task = None
kasa_agent = KasaAgent()
SETTINGS_FILE = "settings.json"

DEFAULT_SETTINGS = {
    "voice": DEFAULT_VOICE.copy(),
    "face_auth_enabled": False, # Default OFF as requested
    "tool_permissions": {
        "generate_cad": True,
        "run_web_agent": True,
        "write_file": True,
        "read_directory": True,
        "read_file": True,
        "create_project": True,
        "switch_project": True,
        "list_projects": True
    },
    "printers": [], # List of {host, port, name, type}
    "kasa_devices": [], # List of {ip, alias, model}
    "camera_flipped": False # Invert cursor horizontal direction
}

SETTINGS = DEFAULT_SETTINGS.copy()

def load_settings():
    global SETTINGS
    if os.path.exists(SETTINGS_FILE):
        try:
            with open(SETTINGS_FILE, 'r') as f:
                loaded = json.load(f)
                # Merge with defaults to ensure new keys exist
                # Deep merge for tool_permissions would be better but shallow merge of top keys + tool_permissions check is okay for now
                for k, v in loaded.items():
                    if k == "tool_permissions" and isinstance(v, dict):
                         SETTINGS["tool_permissions"].update(v)
                    else:
                        SETTINGS[k] = v
            print(f'Configurações carregadas: {SETTINGS}')
        except Exception as e:
            print(f'Erro ao carregar configurações: {e}')

def save_settings():
    try:
        target = Path(SETTINGS_FILE)
        pending = target.with_suffix(".tmp")
        pending.write_text(json.dumps(SETTINGS, indent=4), encoding="utf-8")
        pending.replace(target)
        print('Configurações salvas.')
        return True
    except Exception as e:
        print(f'Erro ao salvar configurações: {e}')
        return False

# Load on startup
load_settings()

kasa_agent = KasaAgent(known_devices=SETTINGS.get("kasa_devices"))
# tool_permissions is now SETTINGS["tool_permissions"]

@app.on_event("startup")
async def startup_event():
    import sys
    print('Iniciando servidor')
    print(f'Versão do Python: {sys.version}')
    try:
        loop = asyncio.get_running_loop()
        print(f'Loop em execução: {type(loop)}')
        policy = asyncio.get_event_loop_policy()
        print(f'Política atual: {type(policy)}')
    except Exception as e:
        print(f'Erro ao verificar o loop: {e}')

    print('Iniciando controle Kasa…')
    await kasa_agent.initialize()

@app.get("/status")
async def status():
    return {"status": "running", "service": "Veronica Backend"}

@sio.event
async def connect(sid, environ):
    print(f'Cliente conectado: {sid}')
    await sio.emit('status', {'msg': 'Conexão com Veronica estabelecida'}, room=sid)


mode_styles = {}

@sio.event
async def mode_style(sid, data):
    if SETTINGS.get("face_auth_enabled") and not welcome.verified(sid): return
    style = str(data.get("style", ""))[:3000]
    mode_styles[sid] = style
    if audio_loop and audio_loop.session:
        await audio_loop.session.send(input="Estilo de conversa selecionado por Pedro: "+style, end_of_turn=True)

async def render_voice(text, on_chunk=None):
    voice = SETTINGS["voice"]
    if voice["mode"] == "windows":
        return await synthesize(voice.get("windows") or "", text)
    from voice import narrate_live
    return await asyncio.wait_for(narrate_live(text, voice["gemini"], on_chunk), timeout=35)

async def welcome_voice(text):
    from voice import cached_greeting
    return await cached_greeting(text, SETTINGS["voice"], render_voice)

welcome = WelcomeFlow(sio, welcome_voice)

@sio.event
async def start_welcome(sid, data=None):
    if not SETTINGS.get("face_auth_enabled"): return {"phase":"off"}
    data = data or {}
    manual = data.get("greeting")
    if manual and (manual not in GREETINGS or not welcome.state.get("manual")):
        return welcome.state
    return welcome.begin(sid, retry=data.get("retry") is True, greeting=manual)

@sio.event
async def briefing_voice(sid, data):
    if not welcome.verified(sid): return {"error":"Identificação necessária."}
    text = data.get("text", "")
    if not isinstance(text, str) or not 0 < len(text) <= 1800: return {"error":"Texto inválido."}
    from uuid import UUID
    from base64 import b64encode
    stream = data.get("stream")
    if stream:
        try: stream = str(UUID(stream))
        except (ValueError, TypeError, AttributeError): return {"error":"Pedido de áudio inválido."}
    async def chunk(pcm):
        await sio.emit("briefing_chunk_" + stream, b64encode(pcm).decode("ascii"), to=sid)
    try: return {"audio":await render_voice(text, chunk if stream else None)}
    except Exception: return {"error":"Narração indisponível."}

@sio.event
async def briefing_mail(sid):
    if not welcome.verified(sid): return {"error":"Identificação necessária."}
    try: return await asyncio.to_thread(read_important) or {"useOutlook":True}
    except Exception: return {"error":"Não consegui consultar a caixa IMAP configurada."}

@sio.event
async def briefing_outlook(sid):
    if not welcome.verified(sid): return {"error":"Identificação necessária."}
    try: return await asyncio.to_thread(outlook)
    except Exception: return {"error":"O Outlook não respondeu."}

@sio.event
async def face_reference(sid, data):
    if SETTINGS.get("face_auth_enabled"): return {"error":"Desative primeiro o reconhecimento na sessão desbloqueada."}
    if not isinstance(data, bytes) or not 0 < len(data) <= 8*1024*1024: return {"error":"Selecione uma foto de até 8 MB."}
    import cv2
    import numpy as np
    def store():
        image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
        if image is None: return False
        checker = FaceAuthenticator(str(Path(__file__).with_name("reference.jpg")))
        try:
            if checker._extract_landmarks(cv2.cvtColor(image,cv2.COLOR_BGR2RGB)) is None: return False
            path = Path(__file__).with_name("reference.jpg")
            temp = path.with_suffix(".new.jpg")
            if not cv2.imwrite(str(temp), image): return False
            temp.replace(path)
            return True
        finally:
            if checker.landmarker: checker.landmarker.close()
    try:
        if await asyncio.to_thread(store): return {"ok":True}
    except Exception: pass
    return {"error":"Não consegui identificar o rosto na foto."}

@sio.event
async def estado_servicos(sid):
    loop = audio_loop
    ativo = bool(loop and not loop.stop_event.is_set() and loop.session)
    stream = getattr(loop, "audio_stream", None)
    try:
        capturando = bool(ativo and stream and stream.is_active())
    except OSError:
        capturando = False
    entrada = bool(capturando and not loop.paused)
    return {"gemini_configurado": bool(os.getenv("GEMINI_API_KEY", "").strip()),
            "reconectando": bool(loop and getattr(loop, "connection_failed", False) and not ativo),
            "sessao": ativo, "iniciando": bool(loop and loop_task and not loop_task.done() and not ativo), "captura": capturando, "escuta": entrada,
            "nivel": loop.input_level if entrada else 0}

@sio.event
async def contexto_pessoal(sid):
    if SETTINGS.get("face_auth_enabled") and not welcome.verified(sid):
        return {"error": "Desbloqueie a sessão para ver o contexto."}
    root = Path(__file__).resolve().parent.parent
    previous = audio_loop.project_manager.previous_session if audio_loop else ProjectManager.read_session(root)
    return ProjectManager.panel_data(root, previous)

@sio.event
async def disconnect(sid):
    mode_styles.pop(sid, None)
    if welcome.owner == sid:
        welcome.close()
        await stop_audio(sid)
    for request_id, owner in list(confirmation_owners.items()):
        if owner == sid:
            confirmation_owners.pop(request_id, None)
            if audio_loop:
                audio_loop.resolve_tool_confirmation(request_id, False)
    print(f'Cliente desconectado: {sid}')

@sio.event
async def start_audio(sid, data=None):
    global audio_loop, loop_task
    
    # Optional: Block if not authenticated
    # Only block if auth is ENABLED and not authenticated
    if SETTINGS.get("face_auth_enabled", False):
        if not welcome.verified(sid):
            print('Início do áudio bloqueado. Autenticação necessária.')
            await sio.emit('error', {'msg': 'Autenticação necessária'})
            return

    if not os.getenv("GEMINI_API_KEY"):
        await sio.emit("error", {"code": "gemini_key_missing", "msg": "Para conversar por voz, configure GEMINI_API_KEY no .env e reinicie a Veronica."}, room=sid)
        return

    print('Iniciando áudio…')
    
    device_index = None
    device_name = None
    if data:
        if 'device_index' in data:
            device_index = data['device_index']
        if 'device_name' in data:
            device_name = data['device_name']
            
    print(f'Dispositivo de entrada: {device_name}, índice {device_index}')
    
    def local_speech(text):
        tone = audio_loop.reply_tone if audio_loop else "neutro"
        asyncio.create_task(sio.emit("local_speech", {"text": text, "tom": tone}, room=sid))

    async def personal_action(name, args):
        if SETTINGS.get("face_auth_enabled") and not welcome.verified(sid):
            return {"error": "Desbloqueie a sessão."}
        timeout = {"criar_holograma": 90, "ativar_modo": 1200, "agir_no_computador": 1200, "tocar_musica": 150, "tocar_playlist": 210, "criar_compromisso": 50, "criar_lembrete": 50}.get(name, 20)
        result = await sio.call("personal_action", {"name": name, "args": args}, to=sid, timeout=timeout)
        if name == "ativar_modo" and result.get("personalidade"):
            mode_styles[sid] = result["personalidade"]
        return result

    def on_tool_confirmation(data):
        confirmation_owners[data["id"]] = sid
        asyncio.create_task(sio.emit('tool_confirmation_request', data, room=sid))

    def cancel_tool_confirmation(request_id):
        if confirmation_owners.get(request_id) == sid:
            confirmation_owners.pop(request_id, None)
            asyncio.create_task(sio.emit('tool_confirmation_cancelled', {'id': request_id}, room=sid))

    if audio_loop:
        if loop_task and (loop_task.done() or loop_task.cancelled()):
             print('A tarefa de áudio terminou. Reiniciando…')
             audio_loop = None
             loop_task = None
        else:
             audio_loop.on_local_speech = local_speech
             audio_loop.personal_action = personal_action
             audio_loop.on_tool_confirmation = on_tool_confirmation
             audio_loop.on_tool_confirmation_cancel = cancel_tool_confirmation
             print('Áudio em execução. Reconectando o cliente.')
             await sio.emit('status', {'msg': 'Veronica já está em execução'})
             return


    # Callback to send audio data to frontend
    def on_audio_data(data_bytes):
        # We need to schedule this on the event loop
        # This is high frequency, so we might want to downsample or batch if it's too much
        asyncio.create_task(sio.emit('audio_data', {'data': list(data_bytes)}))

    # Callback to send CAL data to frontend
    def on_cad_data(data):
        info = f"{len(data.get('vertices', []))} vertices" if 'vertices' in data else f"{len(data.get('data', ''))} bytes (STL)"
        print(f'Enviando dados CAD à interface: {info}')
        asyncio.create_task(sio.emit('cad_data', data))

    # Callback to send Browser data to frontend
    def on_web_data(data):
        print(f"Enviando dados do navegador à interface ({len(data.get('log', ''))} caracteres)")
        asyncio.create_task(sio.emit('browser_frame', data))
        
    # Callback to send Transcription data to frontend
    def on_transcription(data):
        # data = {"sender": "User"|"ADA", "text": "..."}
        asyncio.create_task(sio.emit('transcription', data))

    # Callback to send CAD status to frontend
    def on_cad_status(status):
        # status can be: 
        # - a string like "generating" (from ada.py handle_cad_request)
        # - a dict with {status, attempt, max_attempts, error} (from CadAgent)
        if isinstance(status, dict):
            print(f"Estado do CAD: {status.get('status')} (tentativa {status.get('attempt')}/ {status.get('max_attempts')})")
            asyncio.create_task(sio.emit('cad_status', status))
        else:
            # Legacy: simple string
            print(f'Estado do CAD: {status}')
            asyncio.create_task(sio.emit('cad_status', {'status': status}))

    # Callback to send CAD thoughts to frontend (streaming)
    def on_cad_thought(thought_text):
        asyncio.create_task(sio.emit('cad_thought', {'text': thought_text}))

    # Callback to send Project Update to frontend
    def on_project_update(project_name):
        print(f'Projeto atual: {project_name}')
        asyncio.create_task(sio.emit('project_update', {'project': project_name}))

    # Callback to send Device Update to frontend
    def on_device_update(devices):
        # devices is a list of dicts
        print(f'Dispositivos Kasa: {len(devices)}')
        asyncio.create_task(sio.emit('kasa_devices', devices))

    # Callback to send Error to frontend
    def on_error(msg):
        print(f'Enviando erro à interface: {msg}')
        asyncio.create_task(sio.emit('error', {'msg': msg}))

    # Initialize ADA
    try:
        print(f'Iniciando áudio com dispositivo {device_index}')
        from ada import AudioLoop
        audio_loop = AudioLoop(
            video_mode="none",
            voice=SETTINGS["voice"], on_local_speech=local_speech, 
            on_audio_data=on_audio_data,
            on_cad_data=on_cad_data,
            on_web_data=on_web_data,
            on_transcription=on_transcription,
            on_tool_confirmation=on_tool_confirmation,
            on_cad_status=on_cad_status,
            on_cad_thought=on_cad_thought,
            on_project_update=on_project_update,
            on_device_update=on_device_update,
            on_error=on_error,

            input_device_index=device_index,
            input_device_name=device_name,
            kasa_agent=kasa_agent
        )
        print('Áudio inicializado.')

        audio_loop.mode_style = lambda: mode_styles.get(sid, "")
        audio_loop.personal_action = personal_action
        audio_loop.on_tool_confirmation_cancel = cancel_tool_confirmation
        audio_loop.on_context_panel = lambda panel: asyncio.create_task(sio.emit("context_panel", {"panel": panel}, room=sid))

        # Apply current permissions
        audio_loop.update_permissions(SETTINGS["tool_permissions"])
        
        # Check initial mute state
        if data and data.get('muted', False):
            print('Microfone inicialmente silenciado.')
            audio_loop.set_paused(True)

        print('Criando tarefa de áudio…')
        loop_task = asyncio.create_task(audio_loop.run(after_briefing=welcome.verified(sid)))
        
        # Add a done callback to catch silent failures in the loop
        def handle_loop_exit(task):
            try:
                task.result()
            except asyncio.CancelledError:
                print('Áudio cancelado.')
            except Exception as e:
                print(f'Falha no áudio: {e}')
                # You could emit 'error' here if you have context
        
        loop_task.add_done_callback(handle_loop_exit)
        
        print('Veronica iniciada.')
        await sio.emit('status', {'msg': 'Veronica iniciada'})

        # Load saved printers
        saved_printers = SETTINGS.get("printers", [])
        if saved_printers and audio_loop.printer_agent:
            print(f'Carregando {len(saved_printers)} impressoras salvas…')
            for p in saved_printers:
                audio_loop.printer_agent.add_printer_manually(
                    name=p.get("name", p["host"]),
                    host=p["host"],
                    port=p.get("port", 80),
                    printer_type=p.get("type", "moonraker"),
                    camera_url=p.get("camera_url")
                )
        
        # Start Printer Monitor
        asyncio.create_task(monitor_printers_loop())
        
    except Exception as e:
        print(f'Erro ao iniciar Veronica: {e}')
        import traceback
        traceback.print_exc()
        await sio.emit('error', {'msg': f"Falha ao iniciar: {str(e)}"})
        audio_loop = None # Ensure we can try again


async def monitor_printers_loop():
    """Background task to query printer status periodically."""
    print('Iniciando monitor de impressoras')
    while audio_loop and audio_loop.printer_agent:
        try:
            agent = audio_loop.printer_agent
            if not agent.printers:
                await asyncio.sleep(5)
                continue
                
            tasks = []
            for host, printer in agent.printers.items():
                if printer.printer_type.value != "unknown":
                    tasks.append(agent.get_print_status(host))
            
            if tasks:
                results = await asyncio.gather(*tasks, return_exceptions=True)
                for res in results:
                    if isinstance(res, Exception):
                        pass # Ignore errors for now
                    elif res:
                        # res is PrintStatus object
                        await sio.emit('print_status_update', res.to_dict())
                        
        except asyncio.CancelledError:
            print('Monitor de impressoras cancelado')
            break
        except Exception as e:
            print(f'Erro no monitor: {e}')
            
        await asyncio.sleep(2) # Update every 2 seconds for responsiveness

@sio.event
async def stop_audio(sid):
    global audio_loop
    if audio_loop:
        audio_loop.stop() 
        print('Encerrando áudio')
        audio_loop = None
        await sio.emit('status', {'msg': 'Veronica desligada'})

@sio.event
async def pause_audio(sid):
    global audio_loop
    if audio_loop:
        audio_loop.set_paused(True)
        print('Pausando áudio')
        await sio.emit('status', {'msg': 'Microfone pausado'})

@sio.event
async def resume_audio(sid):
    global audio_loop
    if audio_loop:
        audio_loop.set_paused(False)
        print('Retomando áudio')
        await sio.emit('status', {'msg': 'Microfone reativado'})

@sio.event
async def confirm_tool(sid, data):
    # data: { "id": "...", "confirmed": True/False }
    request_id = data.get('id')
    if confirmation_owners.get(request_id) != sid:
        return
    confirmation_owners.pop(request_id, None)
    confirmed = data.get('confirmed') is True and not voice_locked(sid)
    
    print(f'Confirmação recebida para {request_id}: {confirmed}')
    
    if audio_loop:
        audio_loop.resolve_tool_confirmation(request_id, confirmed)
    else:
        print('Áudio inativo. Não foi possível aplicar a confirmação.')

@sio.event
async def shutdown(sid, data=None):
    """Gracefully shutdown the server when the application closes."""
    global audio_loop, loop_task
    
    print("[SERVER] ========================================")
    print('Solicitação de encerramento recebida')
    print("[SERVER] ========================================")
    
    # Stop audio loop
    if audio_loop:
        print('Encerrando áudio…')
        audio_loop.stop()
        audio_loop = None
    
    # Cancel the loop task if running
    if loop_task and not loop_task.done():
        print('Cancelando tarefa de áudio…')
        loop_task.cancel()
        loop_task = None
    
    welcome.close()
    
    print('Encerramento concluído.')
    
    # Force exit immediately - os._exit bypasses cleanup but ensures termination
    os._exit(0)

@sio.event
async def user_input(sid, data):
    text = data.get('text')
    print(f'Mensagem recebida: {text}')
    
    if not audio_loop:
        print('Áudio inativo. Envio de texto indisponível.')
        return

    if not audio_loop.session:
        print('Sem sessão ativa para enviar texto.')
        return

    if text:
        print(f'Enviando ao modelo: {text}')
        
        # Log User Input to Project History
        if audio_loop and audio_loop.project_manager:
            audio_loop.project_manager.log_chat("User", text)
            
        # Use the same 'send' method that worked for audio, as 'send_realtime_input' and 'send_client_content' seem unstable in this env
        # INJECT VIDEO FRAME IF AVAILABLE (VAD-style logic for Text Input)
        if audio_loop and audio_loop._latest_image_payload:
            print('Incluindo quadro da câmera com o texto.')
            try:
                # Send frame first
                await audio_loop.session.send(input=audio_loop._latest_image_payload, end_of_turn=False)
            except Exception as e:
                print(f'Falha ao enviar quadro: {e}')
                
        await audio_loop.session.send(input=text, end_of_turn=True)
        print('Mensagem enviada ao modelo.')

import json
from datetime import datetime
from pathlib import Path

# ... (imports)

@sio.event
async def video_frame(sid, data):
    # data should contain 'image' which is binary (blob) or base64 encoded
    image_data = data.get('image')
    if image_data and audio_loop:
        # We don't await this because we don't want to block the socket handler
        # But send_frame is async, so we create a task
        asyncio.create_task(audio_loop.send_frame(image_data))

@sio.event
async def save_memory(sid, data):
    try:
        messages = data.get('messages', [])
        if not messages:
            print('Nenhuma mensagem para salvar.')
            return

        # Ensure directory exists
        memory_dir = Path("long_term_memory")
        memory_dir.mkdir(exist_ok=True)

        # Generate filename
        # Use provided filename if available, else timestamp
        provided_name = data.get('filename')
        
        if provided_name:
            # Simple sanitization
            if not provided_name.endswith('.txt'):
                provided_name += '.txt'
            # Prevent directory traversal
            filename = memory_dir / Path(provided_name).name 
        else:
            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            filename = memory_dir / f"memory_{timestamp}.txt"

        # Write to file
        with open(filename, 'w', encoding='utf-8') as f:
            for msg in messages:
                sender = msg.get('sender', 'Unknown')
                text = msg.get('text', '')
        print(f'Conversa salva em {filename}')
        await sio.emit('status', {'msg': 'Memória salva'})

    except Exception as e:
        print(f'Erro ao salvar memória: {e}')
        await sio.emit('error', {'msg': f"Falha ao salvar a memória: {str(e)}"})

@sio.event
async def upload_memory(sid, data):
    print('Recebida solicitação para carregar memória.')
    try:
        memory_text = data.get('memory', '')
        if not memory_text:
            print('Nenhum conteúdo de memória recebido.')
            return

        if not audio_loop:
             print('Áudio inativo. Memória indisponível.')
             await sio.emit('error', {'msg': "O áudio ainda não está ativo"})
             return
        
        if not audio_loop.session:
             print('Sem sessão ativa para carregar memória.')
             await sio.emit('error', {'msg': "Ainda não há uma sessão ativa"})
             return

        # Send to model
        print('Enviando memória ao modelo…')
        context_msg = f"System Notification: The user has uploaded a long-term memory file. Please load the following context into your understanding. The format is a text log of previous conversations:\n\n{memory_text}"
        
        await audio_loop.session.send(input=context_msg, end_of_turn=True)
        print('Memória enviada.')
        await sio.emit('status', {'msg': 'Memória carregada na conversa'})

    except Exception as e:
        print(f'Erro ao carregar memória: {e}')
        await sio.emit('error', {'msg': f"Falha ao carregar a memória: {str(e)}"})

@sio.event
async def discover_kasa(sid):
    print('Busca de dispositivos Kasa solicitada.')
    try:
        devices = await kasa_agent.discover_devices()
        await sio.emit('kasa_devices', devices)
        await sio.emit('status', {'msg': f"Dispositivos Kasa encontrados: {len(devices)}"})
        
        # Save to settings
        # devices is a list of full device info dicts. minimizing for storage.
        saved_devices = []
        for d in devices:
            saved_devices.append({
                "ip": d["ip"],
                "alias": d["alias"],
                "model": d["model"]
            })
        
        # Merge with existing to preserve any manual overrides? 
        # For now, just overwrite with latest scan result + previously known if we want to be fancy,
        # but user asked for "Any new devices that are scanned are added there".
        # A simple full persistence of current state is safest.
        SETTINGS["kasa_devices"] = saved_devices
        save_settings()
        print(f'Dispositivos Kasa salvos: {len(saved_devices)}')
        
    except Exception as e:
        print(f'Erro ao buscar dispositivos: {e}')
        await sio.emit('error', {'msg': f"Falha ao buscar dispositivos: {str(e)}"})

@sio.event
async def iterate_cad(sid, data):
    # data: { prompt: "make it bigger" }
    prompt = data.get('prompt')
    print(f'Refinamento CAD solicitado: {prompt}')
    
    if not audio_loop or not audio_loop.cad_agent:
        await sio.emit('error', {'msg': "Módulo CAD indisponível"})
        return

    try:
        # Notify user work has started
        await sio.emit('status', {'msg': 'Refinando o modelo...'})
        await sio.emit('cad_status', {'status': 'generating'})
        
        # Call the agent with project path
        cad_output_dir = str(audio_loop.project_manager.get_current_project_path() / "cad")
        result = await audio_loop.cad_agent.iterate_prototype(prompt, output_dir=cad_output_dir)
        
        if result:
            info = f"{len(result.get('data', ''))} bytes (STL)"
            print(f'Enviando modelo atualizado: {info}')
            await sio.emit('cad_data', result)
            # Save to Project
            if 'file_path' in result:
                saved_path = audio_loop.project_manager.save_cad_artifact(result['file_path'], prompt)
                if saved_path:
                    print(f'Modelo refinado salvo em {saved_path}')

            await sio.emit('status', {'msg': 'Modelo atualizado'})
        else:
            await sio.emit('error', {'msg': 'Falha ao atualizar o modelo'})
            
    except Exception as e:
        print(f'Erro ao refinar modelo: {e}')
        await sio.emit('error', {'msg': f"Erro ao refinar o modelo: {str(e)}"})

@sio.event
async def generate_cad(sid, data):
    # data: { prompt: "make a cube" }
    prompt = data.get('prompt')
    print(f'Geração CAD solicitada: {prompt}')
    
    if not audio_loop or not audio_loop.cad_agent:
        await sio.emit('error', {'msg': "Módulo CAD indisponível"})
        return

    try:
        await sio.emit('status', {'msg': 'Gerando modelo...'})
        await sio.emit('cad_status', {'status': 'generating'})
        
        # Use generate_prototype based on prompt with project path
        cad_output_dir = str(audio_loop.project_manager.get_current_project_path() / "cad")
        result = await audio_loop.cad_agent.generate_prototype(prompt, output_dir=cad_output_dir)
        
        if result:
            info = f"{len(result.get('data', ''))} bytes (STL)"
            print(f'Enviando novo modelo: {info}')
            await sio.emit('cad_data', result)


            # Save to Project
            if 'file_path' in result:
                saved_path = audio_loop.project_manager.save_cad_artifact(result['file_path'], prompt)
                if saved_path:
                    print(f'Modelo salvo em {saved_path}')

            await sio.emit('status', {'msg': 'Modelo gerado'})
        else:
            await sio.emit('error', {'msg': 'Falha ao gerar o modelo'})
            
    except Exception as e:
        print(f'Erro ao gerar modelo: {e}')
        await sio.emit('error', {'msg': f"Erro na geração: {str(e)}"})

@sio.event
async def prompt_web_agent(sid, data):
    # data: { prompt: "find xyz" }
    prompt = data.get('prompt')
    print(f'Pedido de navegação: {prompt}')
    
    if not audio_loop or not audio_loop.web_agent:
        await sio.emit('error', {'msg': "Navegador indisponível"})
        return

    try:
        await sio.emit('status', {'msg': 'Navegação em andamento...'})
        
        # We assume web_agent has a run method or similar.
        # This might block the loop if not strictly async or offloaded.
        # Ideally web_agent.run is async.
        # And it should emit 'browser_snap' and logs automatically via hooks if setup.
        
        # We might need to launch this as a task if it's long running?
        # asyncio.create_task(audio_loop.web_agent.run(prompt))
        # But we want to catch errors here.
        
        # Based on typical agent design, run() is the entry point.
        await audio_loop.web_agent.run(prompt)
        
        await sio.emit('status', {'msg': 'Navegação concluída'})
        
    except Exception as e:
        print(f'Erro no navegador: {e}')
        await sio.emit('error', {'msg': f"Erro no navegador: {str(e)}"})

@sio.event
async def discover_printers(sid):
    print('Busca de impressoras solicitada.')
    
    # If audio_loop isn't ready yet, return saved printers from settings
    if not audio_loop or not audio_loop.printer_agent:
        saved_printers = SETTINGS.get("printers", [])
        if saved_printers:
            # Convert saved printers to the expected format
            printer_list = []
            for p in saved_printers:
                printer_list.append({
                    "name": p.get("name", p["host"]),
                    "host": p["host"],
                    "port": p.get("port", 80),
                    "printer_type": p.get("type", "unknown"),
                    "camera_url": p.get("camera_url")
                })
            print(f'Exibindo {len(printer_list)} impressoras salvas enquanto o áudio inicia.')
            await sio.emit('printer_list', printer_list)
            return
        else:
            await sio.emit('printer_list', [])
            await sio.emit('status', {'msg': "Conecte a Veronica para buscar impressoras"})
            return
        
    try:
        printers = await audio_loop.printer_agent.discover_printers()
        await sio.emit('printer_list', printers)
        await sio.emit('status', {'msg': f"Impressoras encontradas: {len(printers)}"})
    except Exception as e:
        print(f'Erro ao buscar impressoras: {e}')
        await sio.emit('error', {'msg': f"Falha ao buscar impressoras: {str(e)}"})

@sio.event
async def add_printer(sid, data):
    # data: { host: "192.168.1.50", name: "My Printer", type: "moonraker" }
    raw_host = data.get('host')
    name = data.get('name') or raw_host
    ptype = data.get('type', "moonraker")
    
    # Parse port if present
    if ":" in raw_host:
        host, port_str = raw_host.split(":")
        port = int(port_str)
    else:
        host = raw_host
        port = 80
    
    print(f'Adicionando impressora {host}:{port} ({ptype})')
    
    if not audio_loop or not audio_loop.printer_agent:
        await sio.emit('error', {'msg': "Módulo de impressão indisponível"})
        return
        
    try:
        # Add manually
        camera_url = data.get('camera_url')
        printer = audio_loop.printer_agent.add_printer_manually(name, host, port=port, printer_type=ptype, camera_url=camera_url)
        
        # Save to settings
        new_printer_config = {
            "name": name,
            "host": host,
            "port": port,
            "type": ptype,
            "camera_url": camera_url
        }
        
        # Check if already exists to avoid duplicates
        exists = False
        for p in SETTINGS.get("printers", []):
            if p["host"] == host and p["port"] == port:
                exists = True
                break
        
        if not exists:
            if "printers" not in SETTINGS:
                SETTINGS["printers"] = []
            SETTINGS["printers"].append(new_printer_config)
            save_settings()
            print(f'Impressora {name} salva.')
        
        # Probe to confirm/correct type
        print(f'Verificando o tipo em {host}…')
        # Try port 7125 (Moonraker) and 4408 (Fluidd/K1) 
        ports_to_try = [80, 7125, 4408]
        
        actual_type = "unknown"
        for port in ports_to_try:
             found_type = await audio_loop.printer_agent._probe_printer_type(host, port)
             if found_type.value != "unknown":
                 actual_type = found_type
                 # Update port if different
                 if port != 80:
                     printer.port = port
                 break
        
        if actual_type != "unknown" and actual_type != printer.printer_type:
             printer.printer_type = actual_type
             print(f'Tipo atualizado para {actual_type.value} na porta {printer.port}')
             
        # Refresh list for everyone
        printers = [p.to_dict() for p in audio_loop.printer_agent.printers.values()]
        await sio.emit('printer_list', printers)
        await sio.emit('status', {'msg': f"Impressora adicionada: {name}"})
        
    except Exception as e:
        print(f'Erro ao adicionar impressora: {e}')
        await sio.emit('error', {'msg': f"Falha ao adicionar impressora: {str(e)}"})

@sio.event
async def print_stl(sid, data):
    print(f'Pedido de impressão: {data}')
    # data: { stl_path: "path/to.stl" | "current", printer: "name_or_ip", profile: "optional" }
    
    if not audio_loop or not audio_loop.printer_agent:
        await sio.emit('error', {'msg': "Módulo de impressão indisponível"})
        return
        
    try:
        stl_path = data.get('stl_path', 'current')
        printer_name = data.get('printer')
        profile = data.get('profile')
        
        if not printer_name:
             await sio.emit('error', {'msg': "Selecione uma impressora"})
             return
             
        await sio.emit('status', {'msg': f"Preparando impressão para {printer_name}..."})
        
        # Get current project path for resolution
        current_project_path = None
        if audio_loop and audio_loop.project_manager:
            current_project_path = str(audio_loop.project_manager.get_current_project_path())
            print(f'Pasta do projeto: {current_project_path}')

        # Resolve STL path before slicing so we can preview it
        resolved_stl = audio_loop.printer_agent._resolve_file_path(stl_path, current_project_path)
        
        if resolved_stl and os.path.exists(resolved_stl):
            # Open the STL in the CAD module for preview
            try:
                import base64
                with open(resolved_stl, 'rb') as f:
                    stl_data = f.read()
                stl_b64 = base64.b64encode(stl_data).decode('utf-8')
                stl_filename = os.path.basename(resolved_stl)
                
                print(f'Abrindo STL no painel CAD: {stl_filename}')
                await sio.emit('cad_data', {
                    'format': 'stl',
                    'data': stl_b64,
                    'filename': stl_filename
                })
            except Exception as e:
                print(f'Prévia STL indisponível: {e}')
        
        # Progress Callback
        async def on_slicing_progress(percent, message):
            await sio.emit('slicing_progress', {
                'printer': printer_name,
                'percent': percent,
                'message': message
            })
            if percent < 100:
                 await sio.emit('status', {'msg': f"Fatiamento: {percent}%"})

        result = await audio_loop.printer_agent.print_stl(
            stl_path, 
            printer_name, 
            profile,
            progress_callback=on_slicing_progress,
            root_path=current_project_path
        )
        
        await sio.emit('print_result', result)
        await sio.emit('status', {'msg': f"Impressão: {result.get('status', 'unknown')}"})
        
    except Exception as e:
        print(f'Erro ao imprimir STL: {e}')
        await sio.emit('error', {'msg': f"Falha na impressão: {str(e)}"})

@sio.event
async def get_slicer_profiles(sid):
    """Get available OrcaSlicer profiles for manual selection."""
    print('Perfis de fatiamento solicitados.')
    if not audio_loop or not audio_loop.printer_agent:
        await sio.emit('error', {'msg': "Módulo de impressão indisponível"})
        return
    
    try:
        profiles = audio_loop.printer_agent.get_available_profiles()
        await sio.emit('slicer_profiles', profiles)
    except Exception as e:
        print(f'Erro ao obter perfis: {e}')
        await sio.emit('error', {'msg': f"Falha ao obter perfis: {str(e)}"})

@sio.event
async def control_kasa(sid, data):
    # data: { ip, action: "on"|"off"|"brightness"|"color", value: ... }
    ip = data.get('ip')
    action = data.get('action')
    print(f'Controle Kasa: {ip} → {action}')
    
    try:
        success = False
        if action == "on":
            success = await kasa_agent.turn_on(ip)
        elif action == "off":
            success = await kasa_agent.turn_off(ip)
        elif action == "brightness":
            val = data.get('value')
            success = await kasa_agent.set_brightness(ip, val)
        elif action == "color":
            # value is {h, s, v} - convert to tuple for set_color
            h = data.get('value', {}).get('h', 0)
            s = data.get('value', {}).get('s', 100)
            v = data.get('value', {}).get('v', 100)
            success = await kasa_agent.set_color(ip, (h, s, v))
        
        if success:
            await sio.emit('kasa_update', {
                'ip': ip,
                'is_on': True if action == "on" else (False if action == "off" else None),
                'brightness': data.get('value') if action == "brightness" else None,
            })
 
        else:
             await sio.emit('error', {'msg': f"Falha ao controlar o dispositivo {ip}"})

    except Exception as e:
         print(f'Erro ao controlar dispositivo: {e}')
         await sio.emit('error', {'msg': f"Erro no controle Kasa: {str(e)}"})

def voice_locked(sid):
    return SETTINGS.get("face_auth_enabled") and not welcome.verified(sid)


@sio.event
async def voice_options(sid):
    try:
        local = await installed_voices()
        return {"local": local, "gemini": GEMINI_VOICES, "voice": SETTINGS["voice"]}
    except (OSError, RuntimeError, ValueError, asyncio.TimeoutError):
        return {"local": [], "gemini": GEMINI_VOICES, "voice": SETTINGS["voice"],
                "error": "Não foi possível listar as vozes do Windows."}


@sio.event
async def select_voice(sid, choice):
    if voice_locked(sid):
        return {"error": "Desbloqueie a Veronica para mudar a voz."}
    if not isinstance(choice, dict) or choice.get("mode") not in ("gemini", "windows"):
        return {"error": "Selecione uma saída de voz válida."}
    mode = choice["mode"]
    name = choice.get("name")
    if mode == "windows":
        options = await voice_options(sid)
        names = [v["name"] for v in options["local"]]
    else:
        names = GEMINI_VOICES
    if name not in names:
        return {"error": "Essa voz está indisponível."}
    voice = {**SETTINGS["voice"], "mode": mode, mode: name}
    previous = SETTINGS["voice"]
    SETTINGS["voice"] = voice
    if not save_settings():
        SETTINGS["voice"] = previous
        return {"error": "Não foi possível salvar a preferência de voz."}
    if audio_loop:
        audio_loop.set_voice(voice)
    await sio.emit("settings", SETTINGS)
    return {"voice": voice}


@sio.event
async def synthesize_reply(sid, data):
    voice = SETTINGS["voice"]
    if voice_locked(sid) or voice["mode"] != "windows":
        return {"error": "A voz local está desativada."}
    text = data.get("text") if isinstance(data, dict) else None
    if not isinstance(text, str) or not text.strip() or len(text) > 24000:
        return {"error": "O texto está vazio ou é longo demais para a voz local."}
    try:
        return {"audio": await synthesize(voice["windows"], text, data.get("tom", "neutro"))}
    except (OSError, RuntimeError, asyncio.TimeoutError):
        return {"error": "Falha na síntese de voz. Confira a voz instalada nas configurações."}


@sio.event
async def get_settings(sid):
    await sio.emit('settings', SETTINGS)

@sio.event
async def update_settings(sid, data):
    # Generic update
    print(f'Atualizando configurações: {data}')
    
    # Handle specific keys if needed
    if "tool_permissions" in data:
        SETTINGS["tool_permissions"].update(data["tool_permissions"])
        if audio_loop:
            audio_loop.update_permissions(SETTINGS["tool_permissions"])
            
    if "face_auth_enabled" in data:
        enabled = data["face_auth_enabled"] is True
        if SETTINGS.get("face_auth_enabled") and not welcome.verified(sid):
            return {"error":"Identificação necessária."}
        if enabled and not Path(__file__).with_name("reference.jpg").exists():
            return {"referenceRequired":True}
        if enabled != SETTINGS.get("face_auth_enabled"):
            SETTINGS["face_auth_enabled"] = enabled
            if not save_settings():
                SETTINGS["face_auth_enabled"] = not enabled
                return {"error":"Falha ao salvar a configuração."}
            welcome.close()
            if enabled: await stop_audio(sid)
            await sio.emit("welcome_changed")

    if "camera_flipped" in data:
        SETTINGS["camera_flipped"] = data["camera_flipped"]
        print(f"Espelhamento da câmera: {data['camera_flipped']}")

    save_settings()
    # Broadcast new full settings
    await sio.emit('settings', SETTINGS)
    return {'ok':True}


# Deprecated/Mapped for compatibility if frontend still uses specific events
@sio.event
async def get_tool_permissions(sid):
    await sio.emit('tool_permissions', SETTINGS["tool_permissions"])

@sio.event
async def update_tool_permissions(sid, data):
    print(f'Atualizando permissões: {data}')
    SETTINGS["tool_permissions"].update(data)
    save_settings()
    
    if audio_loop:
        audio_loop.update_permissions(SETTINGS["tool_permissions"])
    # Broadcast update to all
    await sio.emit('tool_permissions', SETTINGS["tool_permissions"])

if __name__ == "__main__":
    uvicorn.run(
        "server:app_socketio", 
        host="127.0.0.1", 
        port=8000, 
        reload=False, # Reload enabled causes spawn of worker which might miss the event loop policy patch
        loop="asyncio",
        reload_excludes=["temp_cad_gen.py", "output.stl", "*.stl"]
    )
