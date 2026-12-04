import asyncio
import threading
from pathlib import Path
from socketio.exceptions import TimeoutError as SocketTimeout

from authenticator import FaceAuthenticator
from welcome import GREETINGS, listen_greeting


class WelcomeFlow:
    def __init__(self, sio, voice):
        self.sio = sio
        self.voice = voice
        self.owner = None
        self.task = None
        self.stop = None
        self.face = None
        self.state = {"phase":"waiting"}

    def verified(self, sid=None):
        return self.state["phase"] == "verified" and (sid is None or self.owner == sid)

    def close(self):
        if self.stop: self.stop.set()
        if self.face: self.face.stop()
        if self.task and not self.task.done(): self.task.cancel()
        self.owner = self.face = self.task = None
        self.state = {"phase":"waiting"}

    def begin(self, sid, *, retry=False, greeting=None):
        if self.owner and self.owner != sid:
            return {"phase":"busy", "message":"A identificação está aberta em outra janela."}
        if self.owner == sid and (self.state["phase"] != "error" or not retry):
            return self.state
        self.close()
        self.owner = sid
        self.stop = threading.Event()
        self.task = asyncio.create_task(self.run(sid, self.stop, greeting))
        return self.state

    async def run(self, sid, stop, greeting):
        async def phase(name, **fields):
            if stop.is_set(): raise asyncio.CancelledError
            self.state = {"phase":name, **fields}
            await self.sio.emit("welcome_state", self.state, to=sid)

        narration = None
        try:
            await phase("listening")
            greeting = greeting or await asyncio.to_thread(listen_greeting, stop)
            if greeting not in GREETINGS or stop.is_set(): return
            text = greeting.capitalize() + "! Vou iniciar a verificação facial."
            await phase("reply", message=text)
            async def narrate():
                try:
                    audio = await self.voice(text)
                    if not stop.is_set():
                        await self.sio.call("welcome_reply", {"text":text, "audio":audio}, to=sid, timeout=14)
                except Exception:
                    pass

            narration = asyncio.create_task(narrate())
            await phase("face")
            async def frame(image):
                if not stop.is_set():
                    await self.sio.emit("auth_frame", {"image":image}, to=sid)
            face = await asyncio.to_thread(FaceAuthenticator, str(Path(__file__).with_name("reference.jpg")), None, frame)
            if stop.is_set(): return
            self.face = face
            if face.reference_landmarks is None:
                raise ValueError("Foto de referência indisponível. Cadastre uma foto pelo utilitário capture_face.py.")
            try:
                await asyncio.wait_for(face.start_authentication_loop(), timeout=35)
            except asyncio.TimeoutError:
                raise ValueError("Não consegui confirmar seu rosto. Olhe para a câmera com boa iluminação.")
            finally:
                face.stop()
            if not face.authenticated:
                raise ValueError("A câmera não retornou uma identificação. Confira se está disponível.")
            await phase("verified")
        except asyncio.CancelledError:
            raise
        except Exception as error:
            if not stop.is_set():
                message = str(error) if isinstance(error, ValueError) else "Confira o microfone, a câmera e o modelo de voz local."
                await phase("error", message=message, manual=self.state["phase"]=="listening")
        finally:
            if narration and not narration.done():
                narration.cancel()
                await asyncio.gather(narration, return_exceptions=True)
