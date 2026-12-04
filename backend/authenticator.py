import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision
import cv2
import asyncio
import os
import base64
import numpy as np
import urllib.request

class FaceAuthenticator:
    # MediaPipe Face Landmarker model URL
    MODEL_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
    MODEL_PATH = os.path.join(os.path.dirname(__file__), "face_landmarker.task")
    
    def __init__(self, reference_image_path="reference.jpg", on_status_change=None, on_frame=None):
        """
        :param reference_image_path: Path to the user's reference photo.
        :param on_status_change: Async callback(is_authenticated: bool).
        :param on_frame: Async callback(frame_data_b64: str) to send frames to frontend.
        """
        self.reference_image_path = reference_image_path
        self.on_status_change = on_status_change
        self.on_frame = on_frame
        
        self.authenticated = False
        self.running = False
        self.reference_landmarks = None
        self.landmarker = None

        self._ensure_model()
        self._init_landmarker()
        self._load_reference()

    def _ensure_model(self):
        """Download the MediaPipe Face Landmarker model if not present."""
        if not os.path.exists(self.MODEL_PATH):
            print('Baixando modelo de reconhecimento facial…')
            try:
                urllib.request.urlretrieve(self.MODEL_URL, self.MODEL_PATH)
                print(f'Modelo baixado em {self.MODEL_PATH}')
            except Exception as e:
                print(f'Falha ao baixar modelo: {e}')

    def _init_landmarker(self):
        """Initialize the MediaPipe Face Landmarker."""
        if not os.path.exists(self.MODEL_PATH):
            print('Modelo facial indisponível.')
            return
        
        try:
            base_options = mp_python.BaseOptions(model_asset_path=self.MODEL_PATH)
            options = vision.FaceLandmarkerOptions(
                base_options=base_options,
                output_face_blendshapes=False,
                output_facial_transformation_matrixes=False,
                num_faces=1
            )
            self.landmarker = vision.FaceLandmarker.create_from_options(options)
            print('Reconhecimento facial iniciado.')
        except Exception as e:
            print(f'Falha ao iniciar reconhecimento facial: {e}')

    def _extract_landmarks(self, image_rgb):
        """
        Extract normalized face landmarks from an RGB image.
        Returns a flattened numpy array of (x, y, z) coordinates, or None if no face found.
        """
        if self.landmarker is None:
            return None
        
        try:
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=image_rgb)
            result = self.landmarker.detect(mp_image)
            
            if result.face_landmarks and len(result.face_landmarks) > 0:
                landmarks = result.face_landmarks[0]
                # Convert to numpy array of (x, y, z) coordinates
                coords = np.array([[lm.x, lm.y, lm.z] for lm in landmarks], dtype=np.float32)
                return coords.flatten()
            return None
        except Exception as e:
            print(f'Falha ao extrair pontos faciais: {e}')
            return None

    def _compare_landmarks(self, landmarks1, landmarks2, threshold=0.15):
        """
        Compare two landmark vectors using cosine similarity.
        Returns True if similarity is above (1 - threshold).
        """
        if landmarks1 is None or landmarks2 is None:
            return False
        
        # Normalize vectors
        norm1 = np.linalg.norm(landmarks1)
        norm2 = np.linalg.norm(landmarks2)
        
        if norm1 == 0 or norm2 == 0:
            return False
        
        # Cosine similarity
        similarity = np.dot(landmarks1, landmarks2) / (norm1 * norm2)
        
        # Threshold check (similarity should be close to 1 for a match)
        is_match = similarity > (1 - threshold)
        if is_match:
            print(f'Rosto reconhecido. Similaridade: {similarity:.4f}')
        return is_match

    def _load_reference(self):
        if not os.path.exists(self.reference_image_path):
            print(f'Foto de referência ausente em {self.reference_image_path}. Autenticação indisponível.')
            return

        try:
            print('Carregando foto de referência…')
            img_bgr = cv2.imread(self.reference_image_path)
            if img_bgr is None:
                print(f'Erro ao ler imagem: {self.reference_image_path}')
                return
            
            # Convert to RGB
            image_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
            
            self.reference_landmarks = self._extract_landmarks(image_rgb)
            
            if self.reference_landmarks is not None:
                print('Pontos faciais de referência extraídos.')
            else:
                print('Nenhum rosto na imagem de referência.')
        except Exception as e:
            print(f'Erro ao carregar referência: {e}')

    async def start_authentication_loop(self):
        if self.authenticated:
            print('Identidade já confirmada.')
            if self.on_status_change:
                await self.on_status_change(True)
            return

        if self.reference_landmarks is None:
             print('Sem pontos faciais de referência para autenticar.')
             return

        self.running = True
        print('Iniciando câmera para autenticação…')
        
        # Capture the current (main) event loop
        loop = asyncio.get_running_loop()
        
        # Use a separate thread for blocking camera/CV operations
        await asyncio.to_thread(self._run_cv_loop, loop)

        print('Autenticação encerrada.')
    
    def stop(self):
        print('Encerrando autenticação…')
        self.running = False

    def _run_cv_loop(self, loop):
        def try_open_camera(index):
            print(f'Abrindo câmera {index}…')
            cap = cv2.VideoCapture(index, cv2.CAP_DSHOW) if os.name == "nt" else cv2.VideoCapture(index)
            if os.name == "nt" and not cap.isOpened():
                cap.release()
                cap = cv2.VideoCapture(index)
            if not cap.isOpened():
                print(f'Falha ao abrir câmera {index}.')
                return None
            
            ret, frame = cap.read()
            if not ret:
                 print(f'Câmera {index} aberta, mas sem imagem.')
                 cap.release()
                 return None
            
            print(f'Imagem recebida da câmera {index}.')
            return cap

        video_capture = try_open_camera(0)
        
        if video_capture is None:
             print('Câmera 0 indisponível. Testando câmera 1…')
             video_capture = try_open_camera(1)

        if video_capture is None:
             print('Nenhuma câmera disponível para autenticação.')
             self.running = False
             return

        process_this_frame = True
        
        while self.running and not self.authenticated:
            ret, frame = video_capture.read()
            if not ret:
                print('Erro ao ler imagem da câmera.')
                break
            
            # Convert BGR to RGB
            rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            
            # Send frame to frontend if callback exists
            if self.on_frame:
                small_frame = cv2.resize(frame, (0, 0), fx=0.5, fy=0.5)
                _, buffer = cv2.imencode('.jpg', small_frame)
                b64_str = base64.b64encode(buffer).decode('utf-8')
                
                asyncio.run_coroutine_threadsafe(self.on_frame(b64_str), loop)

            # Process every other frame for performance
            if process_this_frame:
                current_landmarks = self._extract_landmarks(rgb_frame)
                
                if self._compare_landmarks(self.reference_landmarks, current_landmarks):
                    self.authenticated = True
                    print('Rosto reconhecido. Acesso liberado.')
                    if self.on_status_change:
                        asyncio.run_coroutine_threadsafe(self.on_status_change(True), loop)
                    self.running = False
                    break

            process_this_frame = not process_this_frame

        video_capture.release()
