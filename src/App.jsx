import Surface, { AnimatePresence } from './components/Surface';
import HoloMenu from './components/HoloMenu';
import { catalogProp } from './holoCatalog';
import { parseMusicCommand } from './musicCommand.mjs';
import React, { useEffect, useState, useRef } from 'react';
import io from 'socket.io-client';

import {HudPanel, Personalizar, Telemetry, useHud, useServices} from './components/Hud';
import WeatherPanel from './components/WeatherPanel';
import Modes,{modes,normalize} from './components/Modes';
import PersonalScreens from './components/PersonalScreens';
import {agenda, dayKey, moveDay, dueReminders, personalAction, todayNews, localSleepReport, parseReminderDraft, saveAgenda, retryCalendar} from './personal';
import ContextPanel from './components/ContextPanel';
import Visualizer from './components/Visualizer';
import TopAudioBar from './components/TopAudioBar';
import BrowserWindow from './components/BrowserWindow';
import ChatModule from './components/ChatModule';
import ToolsModule from './components/ToolsModule';
import { Mic, MicOff, Settings, X, Minus, Power, Video, VideoOff, Layout, Hand, Printer, Clock } from 'lucide-react';
// MemoryPrompt removed - memory is now actively saved to project
import ConfirmationPopup from './components/ConfirmationPopup';
import Startup from './components/Startup';
import KasaWindow from './components/KasaWindow';
import PrinterWindow from './components/PrinterWindow';
import SettingsWindow from './components/SettingsWindow';
import {useLocalVoice} from './useLocalVoice';

const CadWindow = React.lazy(() => import('./components/CadWindow'));



const socket = io('http://localhost:8000');
const { ipcRenderer } = window.require('electron');

function App({briefingActive,briefPlayback,briefSpeaking}) {
    const [panel, setPanel] = useState(null);
    function revealContext(text) {
        const words = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (/\b(memoria|memorias)\b|(?:lembra|sabe|guardou).*sobre mim|quem (?:eu )?sou/.test(words)) setPanel('memoria');
        else if (/retom[ae]|conversa anterior|ultima (?:sessao|conversa)|onde paramos|(?:que|qual).*conversando/.test(words)) setPanel('retomar');
        else if (/(?:crie|criar|gere|gerar|modele|faca|abra|quero).*\b(cad|modelo|3d)\b/.test(words)) setShowCadWindow(true);
    }
    const [screen, setScreen] = useState('hud');
    const [showModes,setShowModes]=useState(false);
    const [activeMode,setActiveMode]=useState(null);
    const switchingMode=useRef(false);
    async function activateMode(name){
        const normal=normalize(name)==='normal';
        const mode=modes().find(row=>normalize(row.name)===normalize(name));
        if(!normal && !mode)return {error:'Modo desconhecido.',disponiveis:modes().map(x=>x.name)};
        if(switchingMode.current)return {error:'Uma ativação está em andamento.'};
        switchingMode.current=true;
        try {
            setActiveMode(normal?null:mode);
            const persona=normal?'Retome sua personalidade padrão.':mode.purpose+'. '+mode.persona;
            const results=[];
            if(!normal){
                for(const alvo of mode.apps.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)){
                    const r=await ipcRenderer.invoke('acao-windows',{acao:'abrir_app',alvo});
                    results.push(r.error||r.mensagem);
                }
                for(const path of mode.files||[]){
                    const result=await ipcRenderer.invoke('abrir-documento-modo',path);
                    results.push(result.error||result.mensagem);
                }
                if(mode.music){
                    const r=mode.song.trim()?await ipcRenderer.invoke('tocar-musica',{titulo:mode.song.trim()}):await ipcRenderer.invoke('abrir-player');
                    results.push(r.error||r.mensagem);
                }
            }
            return {modo:normal?'normal':mode.name,personalidade:persona,resultados:results};
        }finally{switchingMode.current=false;}
    }
    async function chooseMode(name){
        try{
            const result=await activateMode(name);
            addMessage('Sistema',result.error||['Modo '+result.modo,...result.resultados].join(' · '));
            if(!result.error){setShowModes(false);socket.emit('mode_style',{style:result.personalidade});}
        }catch(error){addMessage('Sistema',error.message);}
    }
    const [screenMenu, setScreenMenu] = useState(false);
    const [agendaRange, setAgendaRange] = useState('dia');
    const [screenDate, setScreenDate] = useState(dayKey);
    const [draftReminder,setDraftReminder]=useState(null);
    const [reminderNotice,setReminderNotice] = useState('');
    const [status, setStatus] = useState('Desconectada');
    const [socketConnected, setSocketConnected] = useState(socket.connected); // Track socket connection reactively
    const hud = useHud();
    const service = useServices(socket,socketConnected);
    const [micState, setMicState] = useState('Silenciado');
    const [levelHistory, setLevelHistory] = useState(() => Array(40).fill(0));
    const [speaking,setSpeaking] = useState(false);
    const speechTimer=useRef(null);
    const [isConnected, setIsConnected] = useState(true); // Power state DEFAULT ON
    const [isMuted, setIsMuted] = useState(true); // Mic state DEFAULT MUTED
    const [isVideoOn, setIsVideoOn] = useState(false); // Video state
    const [messages, setMessages] = useState([]);
    const [inputValue, setInputValue] = useState('');
    const [cadData, setCadData] = useState(null);
    const [cadThoughts, setCadThoughts] = useState(''); // Streaming AI thoughts
    const [cadRetryInfo, setCadRetryInfo] = useState({ attempt: 1, maxAttempts: 3, error: null }); // Retry status
    const [browserData, setBrowserData] = useState({ image: null, logs: [] });
    // showMemoryPrompt removed - memory is now actively saved to project
    const [confirmationRequest, setConfirmationRequest] = useState(null); // { id, tool, args }
    const [kasaDevices, setKasaDevices] = useState([]);
    const [showKasaWindow, setShowKasaWindow] = useState(false);
    const [showPrinterWindow, setShowPrinterWindow] = useState(false);
    const [showCadWindow, setShowCadWindow] = useState(false);
    const [showBrowserWindow, setShowBrowserWindow] = useState(false);

    // Printing workflow status (for top toolbar display)
    const [slicingStatus, setSlicingStatus] = useState({ active: false, percent: 0, message: '' });
    const [activePrintStatus, setActivePrintStatus] = useState(null); // {printer, progress_percent, time_elapsed, state}
    const [printerCount, setPrinterCount] = useState(0); // Count of connected printers
    const [currentTime, setCurrentTime] = useState(new Date()); // Live clock


    // RESTORED STATE
    const [voiceLevel, setVoiceLevel] = useState(0);
    const [micAudioData, setMicAudioData] = useState(new Array(32).fill(0));
    const [fps, setFps] = useState(0);

    // Device states - microphones, speakers, webcams
    const [micDevices, setMicDevices] = useState([]);
    const [speakerDevices, setSpeakerDevices] = useState([]);
    const [webcamDevices, setWebcamDevices] = useState([]);

    // Selected device IDs - restored from localStorage
    const [selectedMicId, setSelectedMicId] = useState(() => localStorage.getItem('selectedMicId') || '');
    const [selectedSpeakerId, setSelectedSpeakerId] = useState(() => localStorage.getItem('selectedSpeakerId') || '');
    const [selectedWebcamId, setSelectedWebcamId] = useState(() => localStorage.getItem('selectedWebcamId') || '');
    const [showSettings, setShowSettings] = useState(false);
    const [currentProject, setCurrentProject] = useState('temp');

    // Modular Mode State
    const [isModularMode, setIsModularMode] = useState(false);
    const [elementPositions, setElementPositions] = useState({
        video: { x: 40, y: 80 }, // Initial positions (approximate)
        visualizer: { x: window.innerWidth / 2, y: window.innerHeight / 2 - 150 },
        chat: { x: window.innerWidth / 2, y: window.innerHeight / 2 + 100 },
        cad: { x: window.innerWidth / 2 + 300, y: window.innerHeight / 2 },
        browser: { x: window.innerWidth / 2 - 300, y: window.innerHeight / 2 },
        kasa: { x: window.innerWidth / 2 + 350, y: window.innerHeight / 2 - 100 },
        printer: { x: window.innerWidth / 2 - 350, y: window.innerHeight / 2 - 100 },
        tools: { x: window.innerWidth / 2, y: window.innerHeight - 100 } // Fixed bottom OFFSET
    });

    const [elementSizes, setElementSizes] = useState({
        visualizer: { w: 550, h: 350 },
        chat: { w: 550, h: 220 },
        tools: { w: 500, h: 80 }, // Approx
        cad: { w: 400, h: 400 },
        browser: { w: 550, h: 380 },
        video: { w: 320, h: 180 },
        kasa: { w: 300, h: 380 }, // Approx
        printer: { w: 380, h: 380 } // Approx
    });
    const [activeDragElement, setActiveDragElement] = useState(null);

    // Z-Index Stacking Order (last element = highest z-index)
    const [zIndexOrder, setZIndexOrder] = useState([
        'visualizer', 'chat', 'tools', 'video', 'cad', 'browser', 'kasa', 'printer'
    ]);

    // Hand Control State
    const cursorPositionRef = useRef({ x: 0, y: 0 });
    const cursorElementRef = useRef(null);
    const [isPinching, setIsPinching] = useState(false);
    const [isHandTrackingEnabled, setIsHandTrackingEnabled] = useState(false); // DEFAULT OFF
    const [cursorSensitivity, setCursorSensitivity] = useState(2.0);
    const [isCameraFlipped, setIsCameraFlipped] = useState(false); // Gesture control camera flip

    // Refs for Loop Access (Avoiding Closure Staleness)
    const isHandTrackingEnabledRef = useRef(false); // DEFAULT OFF
    const cursorSensitivityRef = useRef(2.0);
    const isCameraFlippedRef = useRef(false);
    const handLandmarkerRef = useRef(null);
    const handConnectionsRef = useRef(null);
    const trackerJob=useRef(null),cameraJob=useRef(null),cameraGeneration=useRef(0),videoFrame=useRef({type:null,id:null});
    const lastTransmission=useRef(-Infinity),encodingFrame=useRef(false);
    const holoLayer=useRef(null),holoMenu=useRef(null),throwing=useRef(false);
    const [throwEnabled,setThrowEnabled]=useState(false);
    const trackerCanvas=useRef(null),lastInference=useRef(-Infinity);
    const [rotateHolo,setRotateHolo]=useState(false);
    const hologram=useRef(null),holoRequest=useRef(0);
    const holoAnimationFrame=useRef(null),holoRenderState=useRef(null);
    const hologramApiRef=useRef(null);
    const [holoName,setHoloName]=useState('');
    const [holoStage,setHoloStage]=useState('');
    const holoActive=useRef(false),holoOwnsCamera=useRef(false);
    function ensureTracker(){
        if(!trackerJob.current){
            const job=import('./handTracker').then(({createTracker,HAND_CONNECTIONS})=>{
                handConnectionsRef.current=HAND_CONNECTIONS;
                return createTracker();
            }).then(tracker=>{
                if(trackerJob.current!==job){tracker.close();throw Error('Rastreamento encerrado.');}
                handLandmarkerRef.current=tracker;
                return tracker;
            }).catch(error=>{
                if(trackerJob.current===job)trackerJob.current=null;
                throw error;
            });
            trackerJob.current=job;
        }
        return trackerJob.current;
    }
    useEffect(()=>{
        if(isHandTrackingEnabled)ensureTracker().catch(e=>addMessage('Sistema','Rastreamento indisponível: '+e.message));
    },[isHandTrackingEnabled]);
    function renderHologramFrame(now){
        const model=hologram.current,layer=holoLayer.current;
        if(!holoActive.current||!model){
            holoAnimationFrame.current=null;
            return;
        }
        if(!layer){
            holoAnimationFrame.current=requestAnimationFrame(renderHologramFrame);
            return;
        }
        const state=holoRenderState.current;
        if(state){
            const elapsed=Math.min(100,now-state.time);
            hologramApiRef.current.advanceThrow(model,elapsed/1000);
            const smoothing=1-Math.exp(-elapsed/40);
            state.x+=(model.anchor.x-state.x)*smoothing;
            state.y+=(model.anchor.y-state.y)*smoothing;
            state.zoom+=(model.zoom-state.zoom)*smoothing;
            state.time=now;
            hologramApiRef.current.drawHologram(layer,model,state);
        }
        holoAnimationFrame.current=requestAnimationFrame(renderHologramFrame);
    }
    function startHologramRenderer(model){
        if(holoAnimationFrame.current!==null)cancelAnimationFrame(holoAnimationFrame.current);
        holoRenderState.current={x:model.anchor.x,y:model.anchor.y,zoom:model.zoom,time:performance.now()};
        holoAnimationFrame.current=requestAnimationFrame(renderHologramFrame);
    }
    function clearHologram(){
        holoRequest.current++;
        if(holoAnimationFrame.current!==null)cancelAnimationFrame(holoAnimationFrame.current);
        holoAnimationFrame.current=null;holoRenderState.current=null;
        hologram.current=null;setHoloName('');setHoloStage('');
        holoActive.current=false;holoOwnsCamera.current=false;
    }
    function closeHoloStage(){
        if(holoOwnsCamera.current)stopVideo();
        else clearHologram();
    }
    const holoAction=useRef(null);
    holoAction.current=async args=>{
        const ticket=++holoRequest.current;
        let model=null;
        if(args){
            const api=await import('./hologram');
            if(ticket!==holoRequest.current)throw Error('Abertura cancelada.');
            hologramApiRef.current=api;
            const prop=!args.partes?.length && catalogProp(args.nome);
            model=prop ? await (await import('./glbHologram')).loadProp(prop) : api.makeHologram(args);
            if(ticket!==holoRequest.current)throw Error('Abertura cancelada.');
            model.throwEnabled=throwing.current;
        }
        if(!holoActive.current)holoOwnsCamera.current=!isVideoOnRef.current && !cameraJob.current;
        holoActive.current=true;setHoloStage('loading');setScreen('hud');
        try{
            await startVideo();
            if(ticket!==holoRequest.current)throw Error('Abertura cancelada.');
            await ensureTracker();
            if(ticket!==holoRequest.current)throw Error('Abertura cancelada.');
            hologram.current=model;
            if(model)startHologramRenderer(model);
            setRotateHolo(false);setHoloName(model?.name||'');setHoloStage('ready');
            return {mensagem:model?'Holograma de '+model.name+' pronto. Faça uma pinça sobre ele para pegar.':'Câmera pronta para hologramas.'};
        }catch(error){
            if(ticket===holoRequest.current)closeHoloStage();
            throw error;
        }
    };
    const cursorTrailRef = useRef([]); // Stores last N positions for trail
    const [ripples, setRipples] = useState([]); // Visual ripples on click

    // Web Audio Context for Mic Visualization
    const audioContextRef = useRef(null);
    const analyserRef = useRef(null);
    const sourceRef = useRef(null);
    const animationFrameRef = useRef(null);

    // Video Refs
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const transmissionCanvasRef = useRef(null); // Dedicated canvas for resizing payload
    const videoIntervalRef = useRef(null);
    const lastFrameTimeRef = useRef(0);
    const frameCountRef = useRef(0);
    const lastVideoTimeRef = useRef(-1);
    const lastDrawnVideoTimeRef = useRef(-1);

    // Ref to track video state for the loop (avoids closure staleness)
    const isVideoOnRef = useRef(false);
    const isModularModeRef = useRef(false);
    const elementPositionsRef = useRef(elementPositions);
    const activeDragElementRef = useRef(null);
    const lastActiveDragElementRef = useRef(null);
    const lastCursorPosRef = useRef({ x: 0, y: 0 });
    const lastWristPosRef = useRef({ x: 0, y: 0 }); // For stable fist gesture tracking

    // Smoothing and Snapping Refs
    const smoothedCursorPosRef = useRef({ x: 0, y: 0 });
    const snapStateRef = useRef({ isSnapped: false, element: null, snapPos: { x: 0, y: 0 } });

    // Mouse Drag Refs
    const dragOffsetRef = useRef({ x: 0, y: 0 });
    const isDraggingRef = useRef(false);

    // Update refs when state changes
    useEffect(() => {
        isModularModeRef.current = isModularMode;
        elementPositionsRef.current = elementPositions;
        isHandTrackingEnabledRef.current = isHandTrackingEnabled;
        cursorSensitivityRef.current = cursorSensitivity;
        isCameraFlippedRef.current = isCameraFlipped;
        console.log("[Ref Sync] Camera flipped ref updated to:", isCameraFlipped);
    }, [isModularMode, elementPositions, isHandTrackingEnabled, cursorSensitivity, isCameraFlipped]);

    // Live Clock Update
    useEffect(() => {
        const timer = setInterval(() => {
            setCurrentTime(new Date());
        }, 1000);
        return () => clearInterval(timer);
    }, []);

    // Centering Logic (Startup & Resize)
    useEffect(() => {
        const centerElements = () => {
            const width = window.innerWidth;
            const height = window.innerHeight;

            // Calculate available vertical space
            // Tools is fixed at bottom ~100px space
            const toolsY = height - 100;
            // ToolsModule uses translate(-50%, -50%). So its Center Y.
            // Let's reserve bottom 140px for tools to be safe and float it nicely.
            const toolsCenterY = height - 100;

            const gap = 20;

            // Chat: Anchor is Top-Center (translate(-50%, 0)).
            // We want Chat Bottom to be above Tools Top.
            // Tools Top = toolsCenterY - (ToolsHeight/2) approx 40 = height - 140;
            const chatBottomLimit = height - 140;

            // Dynamic Height Calculation to fit screen
            // Standard Heights
            let vizH = Math.min(510, height * 0.5);
            let chatH = Math.min(180, height * 0.2);
            const topBarHeight = 60;

            // Total needed: TopBar + Viz + Gap + Chat + Gap + Tools (140 reserved)
            const totalNeeded = topBarHeight + vizH + gap + chatH + gap + 140;

            if (height < totalNeeded) {
                // Scale down
                const available = height - topBarHeight - 140 - (gap * 2);
                // Allocate 60% to Viz, 40% to Chat
                vizH = available * 0.69;
                chatH = available - vizH;
            }

            // Positions
            // Visualizer (Center Anchored)
            // Top of Viz = TopBarHeight. Center = TopBarHeight + VizH/2
            const vizY = topBarHeight + (vizH / 2); // Removed buffer

            // Chat (Top Anchored)
            // Top of Chat = TopBarHeight + VizH + Gap
            const chatY = topBarHeight + vizH + gap;

            setElementSizes(prev => ({
                ...prev,
                visualizer: { w: Math.min(600, width * 0.8), h: vizH },
                chat: { w: Math.min(600, width * 0.9), h: chatH }
            }));

            setElementPositions(prev => ({
                ...prev,
                visualizer: {
                    x: width / 2,
                    y: vizY
                },
                chat: {
                    x: width / 2,
                    y: chatY
                },
                tools: {
                    x: width / 2,
                    y: toolsCenterY
                }
            }));
        };

        // Center on mount
        centerElements();

        // Center on resize
        window.addEventListener('resize', centerElements);
        return () => window.removeEventListener('resize', centerElements);
    }, []);

    // Utility: Clamp position to viewport so component stays fully visible
    const clampToViewport = (pos, size) => {
        const margin = 10;
        const topBarHeight = 60;
        const width = window.innerWidth;
        const height = window.innerHeight;

        return {
            x: Math.max(size.w / 2 + margin, Math.min(width - size.w / 2 - margin, pos.x)),
            y: Math.max(size.h / 2 + margin + topBarHeight, Math.min(height - size.h / 2 - margin, pos.y))
        };
    };

    // Utility: Get z-index for an element based on stacking order
    const getZIndex = (id) => {
        const baseZ = 30; // Above background elements
        const index = zIndexOrder.indexOf(id);
        return baseZ + (index >= 0 ? index : 0);
    };

    // Utility: Bring element to front (highest z-index)
    const bringToFront = (id) => {
        setZIndexOrder(prev => {
            const filtered = prev.filter(el => el !== id);
            return [...filtered, id]; // Move to end = highest z-index
        });
    };

    // Ref to track if model has been auto-connected (prevents duplicate connections)
    const hasAutoConnectedRef = useRef(false);

    // Auto-Connect Model on Start (Only after Auth and devices loaded)
    useEffect(() => {
        // Only auto-connect once: when socket connected, authenticated, and devices loaded
        if (!briefingActive && isConnected && socketConnected && micDevices.length > 0 && !hasAutoConnectedRef.current) {
            const timer = setTimeout(() => {
                hasAutoConnectedRef.current = true;
                socket.emit('discover_kasa');
                socket.emit('discover_printers');
                const index = micDevices.findIndex(d => d.deviceId === selectedMicId);
                const queryDevice = micDevices.find(d => d.deviceId === selectedMicId);
                const deviceName = queryDevice ? queryDevice.label : null;
                console.log("Conectando ao modelo com o dispositivo:", deviceName, "Índice:", index);

                setStatus('Conectando…');
                socket.emit('start_audio', {
                    device_index: index >= 0 ? index : null,
                    device_name: deviceName,
                    muted: isMuted
                });
            }, 500);
            return () => clearTimeout(timer);
        }
    }, [briefingActive, isConnected, socketConnected, micDevices, selectedMicId, isMuted]);

    useEffect(() => {
        // Socket IO Setup
        const connected = () => {
            setStatus('Conectada');
            setSocketConnected(true);
            socket.emit('get_settings');
        };
        const disconnected = () => {
            hasAutoConnectedRef.current = false;
            setStatus('Desconectada');
            setSocketConnected(false);
        };
        socket.on('connect', connected);
        socket.on('disconnect', disconnected);
        socket.on('status', (data) => {
            addMessage('Sistema', data.msg);
            // Update status bar based on backend messages
            if (data.msg === 'Veronica iniciada') {
                setStatus('Veronica conectada');
            } else if (data.msg === 'Veronica desligada') {
                setStatus('Conectada');
            }
        });
        socket.on('audio_data', (data) => {
            const bytes = data.data;
            const samples = Math.floor(bytes.length / 2);
            if (!samples) return;
            let sumSquares = 0;
            for (let i = 0; i < samples; i++) {
                const low = bytes[2 * i], high = bytes[2 * i + 1];
                const signed = (high < 128 ? high : high - 256) * 256 + low;
                sumSquares += (signed / 32768) ** 2;
            }
            setVoiceLevel(Math.min(1, 4 * Math.sqrt(sumSquares / samples)));
            setSpeaking(true);
            clearTimeout(speechTimer.current);
            speechTimer.current = setTimeout(() => setSpeaking(false), samples / 24000 * 1000 + 140);
        });
        const applySettings = (settings) => {
            console.log("[Settings] Received:", settings);
            if (settings && typeof settings.face_auth_enabled !== 'undefined') {
                localStorage.setItem('face_auth_enabled', settings.face_auth_enabled);
            }
            if (typeof settings.camera_flipped !== 'undefined') {
                console.log("[Settings] Camera flip set to:", settings.camera_flipped);
                setIsCameraFlipped(settings.camera_flipped);
            }
        };
        socket.on('settings', applySettings);
        socket.on('error', (data) => {
            if (data.code === 'gemini_key_missing' || data.msg?.includes('GEMINI_API_KEY')) {
                setStatus('Configurar Gemini');
            } else if (/falha ao iniciar|autenticação necessária/i.test(data.msg || '')) {
                setStatus('Falha na conexão');
            }
            console.error("Erro de conexão:", data);
            addMessage('Sistema', `Erro: ${data.msg}`);
        });
        socket.on('cad_data', (data) => {
            console.log("Dados CAD recebidos:", data);
            setCadData(data);
            setCadThoughts(''); // Clear thoughts when generation complete
            setShowCadWindow(true); // Open window when data arrives
            // Auto-show the window if it's hidden, clamped to viewport
            if (!elementPositions.cad) {
                const size = { w: 400, h: 400 };
                const clamped = clampToViewport({ x: window.innerWidth / 2 + 150, y: window.innerHeight / 2 }, size);
                setElementPositions(prev => ({
                    ...prev,
                    cad: clamped
                }));
            }
        });
        socket.on('cad_status', (data) => {
            console.log("Estado do CAD:", data);
            // Extract retry info from extended payload
            if (data.attempt) {
                setCadRetryInfo({
                    attempt: data.attempt,
                    maxAttempts: data.max_attempts || 3,
                    error: data.error
                });
            }
            if (data.status === 'generating' || data.status === 'retrying') {
                setCadData({ format: 'loading' });
                setShowCadWindow(true);
                if (data.status === 'generating' && data.attempt === 1) {
                    setCadThoughts(''); // Clear previous thoughts for new generation
                }
                // Auto-show the window, clamped to viewport
                if (!elementPositions.cad) {
                    const size = { w: 400, h: 400 };
                    const clamped = clampToViewport({ x: window.innerWidth / 2 + 150, y: window.innerHeight / 2 }, size);
                    setElementPositions(prev => ({
                        ...prev,
                        cad: clamped
                    }));
                }
            } else if (data.status === 'failed') {
                // Keep loading state but show error
                setCadData({ format: 'loading' });
            }
        });
        socket.on('cad_thought', (data) => {
            // Append streaming thought text
            setCadThoughts(prev => prev + data.text);
        });
        socket.on('browser_frame', (data) => {
            setBrowserData(prev => ({
                image: data.image,
                logs: [...prev.logs, data.log].filter(l => l).slice(-50) // Keep last 50 logs
            }));
            setShowBrowserWindow(true);
            // Auto-show browser window if hidden, clamped to viewport
            if (!elementPositions.browser) {
                const size = { w: 550, h: 380 };
                const clamped = clampToViewport({ x: window.innerWidth / 2 - 200, y: window.innerHeight / 2 }, size);
                setElementPositions(prev => ({
                    ...prev,
                    browser: clamped
                }));
            }
        });

        // Handle streaming transcription
        let utterance = '';
        socket.on('context_panel', ({panel}) => {
            if (panel === 'memoria' || panel === 'retomar') setPanel(panel);
        });
        socket.on('transcription', (data) => {
            if (data.sender === 'User') {
                utterance = (utterance + data.text).slice(-1500);
                revealContext(utterance);
            } else utterance = '';
            setMessages(prev => {
                const lastMsg = prev[prev.length - 1];

                // If the last message is from the same sender, append the chunk
                if (lastMsg && lastMsg.sender === data.sender) {
                    // Create a NEW object instead of mutating (prevents React StrictMode duplication)
                    return [
                        ...prev.slice(0, -1),
                        {
                            ...lastMsg,
                            text: lastMsg.text + data.text
                        }
                    ];
                } else {
                    // New message block
                    return [...prev, {
                        sender: data.sender,
                        text: data.text,
                        time: new Date().toLocaleTimeString('pt-BR')
                    }];
                }
            });
        });

        // Handle tool confirmation requests
        socket.on('tool_confirmation_request', (data) => {
            console.log("Solicitação de confirmação recebida:", data);
            setConfirmationRequest(data);
        });
        socket.on('tool_confirmation_cancelled', data => {
            setConfirmationRequest(current => current?.id === data.id ? null : current);
        });

        // Handle Print Window Request (from CadWindow)
        socket.on('request_print_window', () => {
            setShowPrinterWindow(true);
            const size = { w: 380, h: 380 };
            const clamped = clampToViewport({ x: window.innerWidth / 2, y: window.innerHeight / 2 }, size);
            setElementPositions(prev => ({
                ...prev,
                printer: clamped
            }));
        });

        // Kasa Devices
        socket.on('kasa_devices', (devices) => {
            console.log("Dispositivos Kasa:", devices);
            setKasaDevices(devices);
        });

        socket.on('kasa_update', (data) => {
            setKasaDevices(prev => prev.map(d => {
                if (d.ip === data.ip) {
                    // Update only fields that are not null/undefined
                    return {
                        ...d,
                        is_on: data.is_on !== null ? data.is_on : d.is_on,
                        brightness: data.brightness !== null ? data.brightness : d.brightness
                    };
                }
                return d;
            }));
        });

        socket.on('project_update', (data) => {
            console.log("Atualização do projeto:", data.project);
            setCurrentProject(data.project);
            addMessage('Sistema', `Projeto atual: ${data.project}`);
        });

        // Track printer count for toolbar display
        socket.on('printer_list', (list) => {
            console.log('Impressoras encontradas:', list.length);
            setPrinterCount(list.length);
        });

        // Slicing progress for top toolbar
        socket.on('slicing_progress', (data) => {
            console.log('Progresso do fatiamento:', data);
            setSlicingStatus({
                active: data.percent < 100,
                percent: data.percent,
                message: data.message
            });
        });

        // Print status for top toolbar - track active prints
        socket.on('print_status_update', (data) => {
            console.log('Estado da impressão:', data);
            // Only show in toolbar if actively printing
            if (data.state && data.state.toLowerCase().includes('print')) {
                setActivePrintStatus({
                    printer: data.printer,
                    progress_percent: data.progress_percent,
                    time_elapsed: data.time_elapsed,
                    state: data.state
                });
            } else if (data.state && (data.state.toLowerCase() === 'idle' || data.state.toLowerCase() === 'standby' || data.state.toLowerCase() === 'complete')) {
                // Clear if print finished or idle
                setActivePrintStatus(null);
            }
        });



        // Get All Media Devices (Microphones, Speakers, Webcams)
        navigator.mediaDevices.enumerateDevices().then(devs => {
            const audioInputs = devs.filter(d => d.kind === 'audioinput');
            const audioOutputs = devs.filter(d => d.kind === 'audiooutput');
            const videoInputs = devs.filter(d => d.kind === 'videoinput');

            setMicDevices(audioInputs);
            setSpeakerDevices(audioOutputs);
            setWebcamDevices(videoInputs);

            // Restore saved microphone or use first available
            const savedMicId = localStorage.getItem('selectedMicId');
            if (savedMicId && audioInputs.some(d => d.deviceId === savedMicId)) {
                setSelectedMicId(savedMicId);
            } else if (audioInputs.length > 0) {
                setSelectedMicId(audioInputs[0].deviceId);
            }

            // Restore saved speaker or use first available
            const savedSpeakerId = localStorage.getItem('selectedSpeakerId');
            if (savedSpeakerId && audioOutputs.some(d => d.deviceId === savedSpeakerId)) {
                setSelectedSpeakerId(savedSpeakerId);
            } else if (audioOutputs.length > 0) {
                setSelectedSpeakerId(audioOutputs[0].deviceId);
            }

            // Restore saved webcam or use first available
            const savedWebcamId = localStorage.getItem('selectedWebcamId');
            if (savedWebcamId && videoInputs.some(d => d.deviceId === savedWebcamId)) {
                setSelectedWebcamId(savedWebcamId);
            } else if (videoInputs.length > 0) {
                setSelectedWebcamId(videoInputs[0].deviceId);
            }
        });

        return () => {
            socket.off('connect', connected);
            socket.off('disconnect', disconnected);
            socket.off('status');
            socket.off('settings', applySettings);
            clearTimeout(speechTimer.current);
            socket.off('audio_data');
            socket.off('cad_data');
            socket.off('cad_thought');
            socket.off('cad_status');
            socket.off('browser_frame');
            socket.off('transcription');
            socket.off('context_panel');
            socket.off('tool_confirmation_request');
            socket.off('tool_confirmation_cancelled');
            socket.off('kasa_devices');
            socket.off('printer_list');
            socket.off('slicing_progress');
            socket.off('print_status_update');
            socket.off('error');

            stopMicVisualizer();
            stopVideo();
            trackerJob.current=null;
            handLandmarkerRef.current?.close();handLandmarkerRef.current=null;
        };
    }, []);

    // Initial check in case we are already connected (fix race condition)
    useEffect(() => {
        if (socket.connected) {
            setStatus('Conectada');
            socket.emit('get_settings');
        }
    }, []);

    // Persist device selections to localStorage when they change
    useEffect(() => {
        if (selectedMicId) {
            localStorage.setItem('selectedMicId', selectedMicId);
            console.log('Microfone salvo:', selectedMicId);
        }
    }, [selectedMicId]);

    useEffect(() => {
        if (selectedSpeakerId) {
            localStorage.setItem('selectedSpeakerId', selectedSpeakerId);
            console.log('Saída de som salva:', selectedSpeakerId);
        }
    }, [selectedSpeakerId]);

    useEffect(() => {
        if (selectedWebcamId) {
            localStorage.setItem('selectedWebcamId', selectedWebcamId);
            console.log('Câmera salva:', selectedWebcamId);
        }
    }, [selectedWebcamId]);

    // Start/Stop Mic Visualizer
    useEffect(() => {
        if (!isConnected || isMuted) {
            setMicState('Silenciado');
            setMicAudioData(Array(32).fill(0));
            setLevelHistory(Array(40).fill(0));
            return;
        }
        setMicState('Abrindo');
        const capture = { cancelled: false };
        startMicVisualizer(selectedMicId, capture);
        return () => { capture.cancelled = true; stopMicVisualizer(); };
    }, [selectedMicId, isConnected, isMuted]);

    const startMicVisualizer = async (deviceId, capture) => {
        stopMicVisualizer();
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: deviceId ? { deviceId: { exact: deviceId } } : true
            });

            if (capture.cancelled) { stream.getTracks().forEach(track=>track.stop()); return; }
            const track = stream.getAudioTracks()[0];
            track.onended = () => {
                if (!capture.cancelled) { stopMicVisualizer(); setMicState('Desconectado'); setMicAudioData(Array(32).fill(0)); setLevelHistory(Array(40).fill(0)); }
            };
            audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)();
            analyserRef.current = audioContextRef.current.createAnalyser();
            analyserRef.current.fftSize = 64;

            sourceRef.current = audioContextRef.current.createMediaStreamSource(stream);
            sourceRef.current.connect(analyserRef.current);

            let lastSample = -Infinity;
            const waveform = new Uint8Array(analyserRef.current.fftSize);
            setMicState('Ativo');
            const updateMicData = () => {
                if (!analyserRef.current) return;
                const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
                analyserRef.current.getByteFrequencyData(dataArray);
                setMicAudioData(Array.from(dataArray));
                if (performance.now() - lastSample >= 250) {
                    analyserRef.current.getByteTimeDomainData(waveform);
                    const power = waveform.reduce((sum, sample) => sum + ((sample - 128) / 128) ** 2, 0);
                    const rms = Math.sqrt(power / waveform.length);
                    setLevelHistory(values => [...values.slice(1), rms]);
                    lastSample = performance.now();
                }
                animationFrameRef.current = requestAnimationFrame(updateMicData);
            };

            updateMicData();
        } catch (err) {
            if (capture.cancelled) return;
            stopMicVisualizer();
            setMicState(err.name === 'NotAllowedError' ? 'Permissão negada' : 'Indisponível');
            console.error("Erro ao acessar o microfone:", err);
        }
    };

    const stopMicVisualizer = () => {
        if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
        if (sourceRef.current) {
            sourceRef.current.mediaStream.getTracks().forEach(track=>track.stop());
            sourceRef.current.disconnect();
            sourceRef.current=null;
        }
        if (audioContextRef.current && audioContextRef.current.state !== 'closed') audioContextRef.current.close();
        audioContextRef.current=null;
        analyserRef.current=null;
    };

    const scheduleVideoFrame = callback => {
        const video=videoRef.current;
        if(video && typeof video.requestVideoFrameCallback==='function'){
            videoFrame.current={type:'video',id:video.requestVideoFrameCallback(callback)};
        }else{
            videoFrame.current={type:'animation',id:requestAnimationFrame(callback)};
        }
    };

    const cancelVideoFrame = () => {
        const {type,id}=videoFrame.current;
        const video=videoRef.current;
        if(type==='video' && typeof video?.cancelVideoFrameCallback==='function')video.cancelVideoFrameCallback(id);
        else if(type==='animation')cancelAnimationFrame(id);
        videoFrame.current={type:null,id:null};
    };

    function startVideo(){
        if(isVideoOnRef.current)return Promise.resolve();
        if(!cameraJob.current)cameraJob.current=openCamera(cameraGeneration.current).finally(()=>{cameraJob.current=null;});
        return cameraJob.current;
    }
    const openCamera = async (generation) => {
        try {
            // Request 1080p resolution with selected webcam
            const constraints = {
                video: {
                    width: { ideal: 1920 },
                    height: { ideal: 1080 },
                    aspectRatio: 16 / 9
                }
            };

            // Use selected webcam if available
            if (selectedWebcamId) {
                constraints.video.deviceId = { exact: selectedWebcamId };
            }

            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            if(generation!==cameraGeneration.current || !videoRef.current){
                stream.getTracks().forEach(track=>track.stop());throw Error('Abertura da câmera cancelada.');
            }
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                // The muted video element starts playback through its autoPlay attribute.
            }

            // Initialize the transmission canvas
            if (!transmissionCanvasRef.current) {
                transmissionCanvasRef.current = document.createElement('canvas');
                transmissionCanvasRef.current.width = 640;
                transmissionCanvasRef.current.height = 360;
                console.log("Transmissão de imagem inicializada (640 × 360).");
            }

            setIsVideoOn(true);
            isVideoOnRef.current = true; // Update ref for loop

            console.log("Iniciando vídeo com a câmera:", selectedWebcamId || "default");
            scheduleVideoFrame(predictWebcam);

        } catch (err) {
            console.error("Erro ao acessar a câmera:", err);
            if(err.name==='NotAllowedError')throw Error('Autorize a câmera nas configurações de privacidade do Windows.');
            if(err.name==='OverconstrainedError'||err.name==='NotFoundError')throw Error('Câmera indisponível. Confira a webcam selecionada nas configurações da Verônica.');
            throw Error('Falha ao abrir a webcam: '+err.message);
        }
    };

    const predictWebcam = () => {
        // Use ref for checking state to avoid closure staleness
        if (!videoRef.current || !canvasRef.current || !isVideoOnRef.current) {
            return;
        }

        // Check if video has valid dimensions to prevent MediaPipe crash
        if (videoRef.current.readyState < 2 || videoRef.current.videoWidth === 0 || videoRef.current.videoHeight === 0) {
            scheduleVideoFrame(predictWebcam);
            return;
        }

        const frameTime=videoRef.current.currentTime;
        if(frameTime===lastDrawnVideoTimeRef.current){
            scheduleVideoFrame(predictWebcam);
            return;
        }
        lastDrawnVideoTimeRef.current=frameTime;

        // 1. Draw Video to Local Display Canvas (Native Resolution)
        const ctx = canvasRef.current.getContext('2d');

        // Ensure canvas matches video dimensions
        if (canvasRef.current.width !== videoRef.current.videoWidth || canvasRef.current.height !== videoRef.current.videoHeight) {
            canvasRef.current.width = videoRef.current.videoWidth;
            canvasRef.current.height = videoRef.current.videoHeight;
        }

        if(!holoActive.current){
            ctx.drawImage(videoRef.current,0,0,ctx.canvas.width,ctx.canvas.height);

        }

        const transCanvas=transmissionCanvasRef.current;
        const nowMs=performance.now();
        if(isConnected && socket.connected && transCanvas && !encodingFrame.current && nowMs-lastTransmission.current>=160){
            lastTransmission.current=nowMs;
            encodingFrame.current=true;
            const generation=cameraGeneration.current;
            transCanvas.getContext('2d').drawImage(videoRef.current,0,0,transCanvas.width,transCanvas.height);
            transCanvas.toBlob(blob=>{
                encodingFrame.current=false;
                if(blob && generation===cameraGeneration.current && socket.connected)socket.emit('video_frame',{image:blob});
            },'image/jpeg',.6);
        }

        // 3. Hand Tracking
        let startTimeMs = performance.now();
        // Use Ref for toggle check
        if ((holoActive.current || isHandTrackingEnabledRef.current) && handLandmarkerRef.current && videoRef.current.currentTime !== lastVideoTimeRef.current && startTimeMs-lastInference.current >= (holoActive.current ? 32 : 50)) {
            lastVideoTimeRef.current = videoRef.current.currentTime;
            lastInference.current = startTimeMs;
            let input=videoRef.current;
            const small=trackerCanvas.current??(trackerCanvas.current=document.createElement('canvas'));
            const width=Math.min(640,input.videoWidth),height=Math.round(input.videoHeight*width/input.videoWidth);
            if(small.width!==width || small.height!==height){small.width=width;small.height=height;}
            small.getContext('2d').drawImage(input,0,0,width,height);
            input=small;
            const results=handLandmarkerRef.current.detectForVideo(input,startTimeMs);

            // Log every 100 frames to confirm loop is running
            if (frameCountRef.current % 100 === 0) {
                console.log("Última detecção:", results.landmarks.length > 0 ? "Mão encontrada" : "Nenhuma mão");
            }

            const aspect=ctx.canvas.width/ctx.canvas.height;
            const captured=holoActive.current && holoMenu.current?.frame(results.landmarks,aspect,isCameraFlippedRef.current,
                Boolean(hologram.current?.holder),startTimeMs);
            if(hologram.current){
                hologramApiRef.current.trackHologram(hologram.current,captured?[]:results.landmarks,aspect,startTimeMs);
            }else if (!holoActive.current && results.landmarks && results.landmarks.length > 0) {
                const landmarks = results.landmarks[0];

                // Log on first detection
                if (cursorPositionRef.current.x === 0 && cursorPositionRef.current.y === 0) {
                    console.log("Primeira mão detectada.", landmarks);
                }

                // Index Finger Tip (8)
                const indexTip = landmarks[8];
                // Thumb Tip (4)
                const thumbTip = landmarks[4];

                // Map to Screen Coords with Sensitivity Scaling
                // Sensitivity: Map center 50% of camera to 100% of screen.
                const SENSITIVITY = cursorSensitivityRef.current;

                // Apply camera flip if enabled (horizontal mirror)
                const rawX = isCameraFlippedRef.current ? (1 - indexTip.x) : indexTip.x;

                // 1. Normalize and Scale X
                let normX = (rawX - 0.5) * SENSITIVITY + 0.5;
                // Clamp to [0, 1]
                normX = Math.max(0, Math.min(1, normX));

                // 2. Normalize and Scale Y
                let normY = (indexTip.y - 0.5) * SENSITIVITY + 0.5;
                normY = Math.max(0, Math.min(1, normY));

                const targetX = normX * window.innerWidth;
                const targetY = normY * window.innerHeight;

                // 1. Smoothing (Lerp)
                // Factor 0.2 = smooth but responsive. Lower = smoother/slower.
                const lerpFactor = 0.2;
                smoothedCursorPosRef.current.x = smoothedCursorPosRef.current.x + (targetX - smoothedCursorPosRef.current.x) * lerpFactor;
                smoothedCursorPosRef.current.y = smoothedCursorPosRef.current.y + (targetY - smoothedCursorPosRef.current.y) * lerpFactor;

                let finalX = smoothedCursorPosRef.current.x;
                let finalY = smoothedCursorPosRef.current.y;

                // 2. Snap-to-Button Logic
                const SNAP_THRESHOLD = 50; // Pixels to snap
                const UNSNAP_THRESHOLD = 100; // Pixels to unsnap (Hysteresis)

                if (snapStateRef.current.isSnapped) {
                    // Check if we should unsnap
                    const dist = Math.sqrt(
                        Math.pow(finalX - snapStateRef.current.snapPos.x, 2) +
                        Math.pow(finalY - snapStateRef.current.snapPos.y, 2)
                    );

                    if (dist > UNSNAP_THRESHOLD) {
                        // REMOVE HIGHLIGHT
                        if (snapStateRef.current.element) {
                            snapStateRef.current.element.classList.remove('snap-highlight');
                            snapStateRef.current.element.style.boxShadow = '';
                            snapStateRef.current.element.style.backgroundColor = '';
                            snapStateRef.current.element.style.borderColor = '';
                        }

                        snapStateRef.current = { isSnapped: false, element: null, snapPos: { x: 0, y: 0 } };
                    } else {
                        // Stay snapped
                        finalX = snapStateRef.current.snapPos.x;
                        finalY = snapStateRef.current.snapPos.y;
                    }
                } else {
                    // Check if we should snap
                    // Find all interactive elements
                    const targets = Array.from(document.querySelectorAll('button, input, select, .draggable'));
                    let closest = null;
                    let minDist = Infinity;

                    for (const el of targets) {
                        const rect = el.getBoundingClientRect();
                        const centerX = rect.left + rect.width / 2;
                        const centerY = rect.top + rect.height / 2;
                        const dist = Math.sqrt(Math.pow(finalX - centerX, 2) + Math.pow(finalY - centerY, 2));

                        if (dist < minDist) {
                            minDist = dist;
                            closest = { el, centerX, centerY };
                        }
                    }

                    if (closest && minDist < SNAP_THRESHOLD) {
                        snapStateRef.current = {
                            isSnapped: true,
                            element: closest.el,
                            snapPos: { x: closest.centerX, y: closest.centerY }
                        };
                        finalX = closest.centerX;
                        finalY = closest.centerY;

                        // SNAP HIGHLIGHT Logic
                        closest.el.classList.add('snap-highlight');
                        // Add some inline style for the glow if class isn't enough (using imperative for speed)
                        closest.el.style.boxShadow = '0 0 20px rgba(179, 135, 253, 0.6)';
                        closest.el.style.backgroundColor = 'rgba(6, 182, 212, 0.2)';
                        closest.el.style.borderColor = 'rgba(179, 135, 253, 1)';
                    }
                }

                // Update Cursor Loop
                cursorPositionRef.current.x = finalX;
                cursorPositionRef.current.y = finalY;
                if (cursorElementRef.current) {
                    cursorElementRef.current.style.transform = `translate3d(${finalX}px, ${finalY}px, 0) translate(-50%, -50%)`;
                }

                // Trail Logic: Removed per user request

                // Pinch Detection (Distance between Index and Thumb)
                const distance = Math.sqrt(
                    Math.pow(indexTip.x - thumbTip.x, 2) + Math.pow(indexTip.y - thumbTip.y, 2)
                );

                const isPinchNow = distance < 0.05; // Threshold
                if (isPinchNow && !isPinching) {
                    // Click Triggered
                    console.log("Clique em", finalX, finalY);

                    // Ripple Effect: Removed per user request

                    const el = document.elementFromPoint(finalX, finalY);
                    if (el) {
                        // Find closest clickable element (button, input, etc.)
                        const clickable = el.closest('button, input, a, [role="button"]');
                        if (clickable && typeof clickable.click === 'function') {
                            clickable.click();
                        } else if (typeof el.click === 'function') {
                            el.click();
                        }
                    }
                }
                setIsPinching(isPinchNow);

                // Fist Detection for Gesture-Based Dragging (Popup Windows Only)
                // Detects if all fingers are folded (tips closer to wrist than MCPs)
                const isFingerFolded = (tipIdx, mcpIdx) => {
                    const tip = landmarks[tipIdx];
                    const mcp = landmarks[mcpIdx];
                    const wrist = landmarks[0];
                    const distTip = Math.sqrt(Math.pow(tip.x - wrist.x, 2) + Math.pow(tip.y - wrist.y, 2));
                    const distMcp = Math.sqrt(Math.pow(mcp.x - wrist.x, 2) + Math.pow(mcp.y - wrist.y, 2));
                    return distTip < distMcp; // Folded if tip is closer
                };

                const isFist = isFingerFolded(8, 5) && isFingerFolded(12, 9) && isFingerFolded(16, 13) && isFingerFolded(20, 17);

                // Get wrist position in screen coordinates (stable reference for fist gesture)
                const wrist = landmarks[0];
                const wristRawX = isCameraFlippedRef.current ? (1 - wrist.x) : wrist.x;
                const wristNormX = Math.max(0, Math.min(1, (wristRawX - 0.5) * SENSITIVITY + 0.5));
                const wristNormY = Math.max(0, Math.min(1, (wrist.y - 0.5) * SENSITIVITY + 0.5));
                const wristScreenX = wristNormX * window.innerWidth;
                const wristScreenY = wristNormY * window.innerHeight;

                if (isFist) {
                    if (!activeDragElementRef.current) {
                        // Only check popup windows (draggable elements)
                        const draggableElements = ['cad', 'browser', 'kasa', 'printer'];

                        for (const id of draggableElements) {
                            const el = document.getElementById(id);
                            if (el) {
                                const rect = el.getBoundingClientRect();
                                // Use the cursor position from before fist was made for hit detection
                                if (finalX >= rect.left && finalX <= rect.right && finalY >= rect.top && finalY <= rect.bottom) {
                                    activeDragElementRef.current = id;
                                    bringToFront(id);
                                    // Lock the initial wrist position when starting drag
                                    lastWristPosRef.current = { x: wristScreenX, y: wristScreenY };
                                    break;
                                }
                            }
                        }
                    }

                    if (activeDragElementRef.current) {
                        // Use WRIST movement (not index finger) for stable dragging
                        // The wrist doesn't move when making a fist
                        const dx = wristScreenX - lastWristPosRef.current.x;
                        const dy = wristScreenY - lastWristPosRef.current.y;

                        // Update position only if there's actual movement
                        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
                            updateElementPosition(activeDragElementRef.current, dx, dy);
                        }

                        // Update last wrist position
                        lastWristPosRef.current = { x: wristScreenX, y: wristScreenY };
                    }
                } else {
                    activeDragElementRef.current = null;
                }

                // Sync state for visual feedback (only on change)
                if (activeDragElementRef.current !== lastActiveDragElementRef.current) {
                    setActiveDragElement(activeDragElementRef.current);
                    lastActiveDragElementRef.current = activeDragElementRef.current;
                }

                lastCursorPosRef.current = { x: finalX, y: finalY };

                // Draw Skeleton
                drawSkeleton(ctx, landmarks);
            }

        }

        // 4. FPS Calculation
        const now = performance.now();
        frameCountRef.current++;
        if (now - lastFrameTimeRef.current >= 1000) {
            setFps(frameCountRef.current);
            frameCountRef.current = 0;
            lastFrameTimeRef.current = now;
        }

        if (isVideoOnRef.current) {
            scheduleVideoFrame(predictWebcam);
        }
    };

    const drawSkeleton = (ctx, landmarks) => {
        ctx.strokeStyle = '#00FFFF';
        ctx.lineWidth = 2;

        // Connections
        const connections = handConnectionsRef.current;
        for (const connection of connections) {
            const start = landmarks[connection.start];
            const end = landmarks[connection.end];
            ctx.beginPath();
            ctx.moveTo(start.x * canvasRef.current.width, start.y * canvasRef.current.height);
            ctx.lineTo(end.x * canvasRef.current.width, end.y * canvasRef.current.height);
            ctx.stroke();
        }
    };

    const stopVideo = () => {
        cameraGeneration.current++;clearHologram();
        cancelVideoFrame();lastVideoTimeRef.current=-1;lastDrawnVideoTimeRef.current=-1;
        if (videoRef.current && videoRef.current.srcObject) {
            videoRef.current.srcObject.getTracks().forEach(track => track.stop());
            videoRef.current.srcObject = null;
        }
        setIsVideoOn(false);
        isVideoOnRef.current = false; // Update ref
        setFps(0);
    };

    const toggleVideo = () => {
        if (isVideoOn) {
            stopVideo();
        } else {
            startVideo().catch(err=>addMessage('Sistema',err.message));
        }
    };

    const localVoice = useLocalVoice(socket, selectedSpeakerId, isConnected,
        message => addMessage('Sistema', message));

    const addMessage = (sender, text) => {
        if (sender === 'Veronica') localVoice.speak(text);
        setMessages(prev => [...prev, { sender, text, time: new Date().toLocaleTimeString('pt-BR') }]);
    };

    const togglePower = () => {
        if (isConnected) {
            socket.emit('stop_audio');
            setIsConnected(false);
            hasAutoConnectedRef.current = false;
        } else {
            setIsConnected(true);
        }
    };

    const toggleMute = () => {
        if (!isConnected) return; // Can't mute if not connected

        if (isMuted) {
            socket.emit('resume_audio');
            setIsMuted(false);
        } else {
            socket.emit('pause_audio');
            setIsMuted(true);
        }
    };

    useEffect(()=>{
        
        async function action({name,args={}}, reply){
            try {
                let result;
                if(name==='criar_holograma'){
                    try{result=await holoAction.current(args);}
                    catch(error){addMessage('Sistema','Holograma: '+error.message);throw error;}
                }
                else if(name==='remover_holograma'){closeHoloStage();result={mensagem:'Holograma removido.'};}
                else if(name==='ativar_modo'){result=await activateMode(args.nome);}else if(name==='agir_no_computador'){
                    result = await ipcRenderer.invoke('acao-windows', args);
                }else if(name==='tocar_musica'){
                    result = await ipcRenderer.invoke('tocar-musica', args);
                }else if(name==='tocar_playlist'){
                    result = await ipcRenderer.invoke('tocar-playlist', args);
                }else if(name==='noticias_hoje'){
                    setScreen('noticias');
                    result={manchetes:await todayNews()};
                }else if(name==='criar_compromisso' || name==='criar_lembrete'){
                    result=await saveAgenda(name,args);
                }else{
                    if(!['registrar_sono','consultar_sono','consultar_agenda'].includes(name))throw Error('Ação indisponível.');
                    result=personalAction(name,args);
                    const sleep=name.endsWith('sono');
                    setScreenDate(args.data || dayKey());
                    if(!sleep)setAgendaRange(args.periodo || 'dia');
                    setScreen(sleep?'sono':'agenda');
                }
                setScreenMenu(false);
                reply(result);
            }catch(error){reply({error:error.message});}
        }
        function alarms(){
            for(const item of dueReminders()){
                setReminderNotice(item.titulo);
                addMessage('Sistema','Lembrete: '+item.titulo);
                ipcRenderer.send('notificar-lembrete',item.titulo);
            }
        }
        alarms();
        const timer=setInterval(alarms,15000);
        const retry=()=>retryCalendar().catch(()=>{});
        retry();const calendarTimer=setInterval(retry,60000);
        window.addEventListener('online',retry);
        socket.on('personal_action',action);
        return ()=>{clearInterval(timer);clearInterval(calendarTimer);window.removeEventListener('online',retry);socket.off('personal_action',action);};
    },[]);

    const handleSend = (e) => {
        if (e.key === 'Enter' && inputValue.trim()) {
            localVoice.cancel();
            const modeCommand=inputValue.trim().match(/^(?:ver[oô]nica[, ]+)?modo\s+(.+?)[.!]?$/i);
            if(modeCommand){chooseMode(modeCommand[1]);setInputValue('');return;}
            revealContext(inputValue);
            const words=inputValue.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
            const newsRequest = /noticias.*hoje|manchetes.*hoje/.test(words);
            const reminderRequest = /\b(me lembre|me lembra|lembre-me)\b/.test(words);
            const agendaRequest = !reminderRequest && /^(?:veronica[,!]?\s+)?(?:minha agenda\b|(?:meus )?compromissos\b|(?:mostr\w*|abr\w*|consult\w*|ver|quais|como esta|o que)\b.*\b(?:agenda|compromissos)\b)/.test(words);
            const range = words.includes('semana') ? 'semana' : /\bmes\b/.test(words) ? 'mes' : 'dia';
            const date = words.includes('amanha') ? moveDay(dayKey(), 1) : dayKey();
            if (newsRequest) setScreen('noticias');
            if(/(?:abra|mostrar|meu|meus).*\b(monitoramento|diario de sono|historico de sono)\b/.test(words))setScreen('sono');
            addMessage('Você', inputValue);
            const musicRequest = parseMusicCommand(inputValue);
            if (musicRequest) {
                const { channel, args } = musicRequest;
                if (channel === 'tocar-playlist' && !args.playlist) {
                    addMessage('Veronica', 'Qual playlist você quer ouvir? Diga “toque a playlist” seguido do nome.');
                } else {
                    ipcRenderer.invoke(channel, args)
                        .then(result => addMessage(result.error ? 'Sistema' : 'Veronica', result.error || result.mensagem))
                        .catch(() => addMessage('Sistema', 'Falha ao chamar o Pear Desktop.'));
                }
            } else if (socket.connected && service?.sessao) {
                socket.emit('user_input', { text: inputValue });
            } else {
                try {
                    const report = !reminderRequest && !agendaRequest && !newsRequest && localSleepReport(inputValue);
                    if(report){
                        personalAction('registrar_sono',report);setScreenDate(report.data);setScreen('sono');
                        addMessage('Veronica','Registrei seu relato no diário de sono.');
                    }else if(reminderRequest){
                        const prior=messages.slice().reverse().find(m=>['Você','User'].includes(m.sender))?.text || '';
                        const draft=parseReminderDraft(inputValue,prior);
                        setDraftReminder(draft);setAgendaRange('dia');setScreenDate(draft.data);setScreen('agenda');setScreenMenu(false);
                        addMessage('Veronica',draft.titulo
                            ? 'Preparei o lembrete na Agenda. Confira o assunto, a data e o horário e salve para confirmar.'
                            : 'O que devo lembrar? Deixei o formulário aberto na Agenda.');
                    } else if (agendaRequest) {
                        setDraftReminder(null);
                        setAgendaRange(range);setScreenDate(date);setScreen('agenda');
                        const items = agenda(personalAction('snapshot'), range, date);
                        const first = items[0];
                        addMessage('Veronica', first
                            ? `Você tem ${items.length} ${items.length === 1 ? 'item' : 'itens'} no período. Primeiro: ${first.titulo}, dia ${first.data.split('-').reverse().join('/')}${first.hora ? ' às '+first.hora : ', dia inteiro'}.`
                            : 'Sua agenda está livre nesse período.');
                    } else if (newsRequest) {
                        todayNews().then(items => addMessage('Veronica', items.length
                            ? items.slice(0, 3).map(item => item.titulo).join(' • ')
                            : 'Ainda não há manchetes de hoje no feed.'))
                            .catch(() => addMessage('Sistema', 'Não foi possível consultar as notícias agora.'));
                    } else if (!/agenda|monitoramento|historico de sono|diario de sono/.test(words)) {
                        addMessage('Sistema','A conversa com o Gemini está desconectada. Os registros manuais estão disponíveis em Telas.');
                    }
                }catch(error){addMessage('Sistema',error.message);}
            }
            setInputValue('');
        }
    };

    const handleMinimize = () => ipcRenderer.send('window-minimize');
    const handleMaximize = () => ipcRenderer.send('window-maximize');

    // Close Application - memory is now actively saved to project, no prompt needed
    const handleCloseRequest = () => {
        // Emit shutdown signal to backend for graceful shutdown
        // Use volatile emit with timeout fallback to ensure window closes even if server is unresponsive
        const closeWindow = () => ipcRenderer.send('window-close');

        if (socket.connected) {
            console.log('Solicitando o encerramento do servidor…');
            socket.emit('shutdown', {}, (ack) => {
                // This callback may not be called if server uses os._exit
                console.log('Encerramento confirmado');
                closeWindow();
            });
            // Fallback: close after 500ms if ack doesn't come back
            setTimeout(closeWindow, 500);
        } else {
            // Socket not connected, just close
            closeWindow();
        }
    };

    const handleFileUpload = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const textContent = event.target.result;
                // Just send the text content directly
                if (typeof textContent === 'string' && textContent.length > 0) {
                    socket.emit('upload_memory', { memory: textContent });
                    addMessage('Sistema', 'Carregando memória…');
                } else {
                    addMessage('Sistema', 'Arquivo de memória vazio ou inválido');
                }
            } catch (err) {
                console.error("Erro ao ler arquivo:", err);
                addMessage('Sistema', 'Erro ao ler o arquivo de memória');
            }
        };
        reader.readAsText(file);
    };

    // handleCancelClose removed - no longer using memory prompt

    const handleConfirmTool = () => {
        if (confirmationRequest) {
            socket.emit('confirm_tool', { id: confirmationRequest.id, confirmed: true });
            setConfirmationRequest(null);
        }
    };

    const handleDenyTool = () => {
        if (confirmationRequest) {
            socket.emit('confirm_tool', { id: confirmationRequest.id, confirmed: false });
            setConfirmationRequest(null);
        }
    };

    // Updated Bounds Checking Logic
    const updateElementPosition = (id, dx, dy) => {
        setElementPositions(prev => {
            const currentPos = prev[id];
            const size = elementSizes[id] || { w: 100, h: 100 }; // Fallback
            let newX = currentPos.x + dx;
            let newY = currentPos.y + dy;

            // Bounds Logic
            // Depends on anchor point.
            // Visualizer, Tools, Cad, Browser, Kasa: translate(-50%, -50%) -> Center Anchor
            // Chat: translate(-50%, 0) -> Top-Center Anchor
            // Video: Top-Left Anchor (default div)

            const width = window.innerWidth;
            const height = window.innerHeight;
            const margin = 0; // Strict bounds

            if (id === 'chat') {
                // Anchor: Top-Center (x is center, y is top)
                // X Bounds: size.w/2 <= x <= width - size.w/2
                newX = Math.max(size.w / 2 + margin, Math.min(width - size.w / 2 - margin, newX));
                // Y Bounds: 0 <= y <= height - size.h
                newY = Math.max(margin, Math.min(height - size.h - margin, newY));

            } else if (id === 'video') {
                // Anchor: Top-Left
                newX = Math.max(margin, Math.min(width - size.w - margin, newX));
                newY = Math.max(margin, Math.min(height - size.h - margin, newY));

            } else {
                // Anchor: Center
                newX = Math.max(size.w / 2 + margin, Math.min(width - size.w / 2 - margin, newX));
                newY = Math.max(size.h / 2 + margin, Math.min(height - size.h / 2 - margin, newY));
            }

            return {
                ...prev,
                [id]: {
                    x: newX,
                    y: newY
                }
            };
        });
    };

    // --- MOUSE DRAG HANDLERS ---
    const handleMouseDown = (e, id) => {
        console.log(`Início do arraste em ${id}`, { target: e.target.tagName });

        // Fixed elements that should never be draggable (even in modular mode)
        const fixedElements = ['visualizer', 'chat', 'video', 'tools'];
        if (fixedElements.includes(id)) {
            console.log(`[MouseDrag] ${id} é um elemento fixo`);
            return;
        }

        // Bring clicked element to front (z-index)
        bringToFront(id);

        // Prevent dragging if interacting with inputs, buttons, or canvas (for 3D controls)
        const tagName = e.target.tagName.toLowerCase();
        if (tagName === 'input' || tagName === 'button' || tagName === 'textarea' || tagName === 'canvas' || e.target.closest('button')) {
            console.log("Arraste bloqueado pelo controle selecionado");
            return;
        }

        // Check if clicking on a drag handle section (data-drag-handle attribute)
        const isDragHandle = e.target.closest('[data-drag-handle]');
        if (!isDragHandle && !isModularModeRef.current) {
            // If not clicking a drag handle and modular mode is off, don't drag
            // This allows popup windows to have dedicated drag areas
            console.log("Arraste indisponível fora do modo modular");
            return;
        }

        const elPos = elementPositions[id];
        if (!elPos) return;

        // Calculate offset based on anchor point
        // Most are Center Anchored (x, y is center)
        // Chat is Top-Center Anchored (x is center, y is top)
        // Video is Top-Left Anchored (x is left, y is top)

        // We want: MousePos = ElementPos + Offset
        // So: Offset = MousePos - ElementPos
        dragOffsetRef.current = {
            x: e.clientX - elPos.x,
            y: e.clientY - elPos.y
        };

        setActiveDragElement(id);
        activeDragElementRef.current = id;
        isDraggingRef.current = true;

        window.addEventListener('mousemove', handleMouseDrag);
        window.addEventListener('mouseup', handleMouseUp);
    };

    const handleMouseDrag = (e) => {
        if (!isDraggingRef.current || !activeDragElementRef.current) return;

        const id = activeDragElementRef.current;
        const currentPos = elementPositionsRef.current[id];
        if (!currentPos) return;

        // Target Position = MousePos - Offset
        // But we want delta for updateElementPosition??
        // actually updateElementPosition takes dx, dy.
        // Let's just set the position directly or calculate delta.
        // Since updateElementPosition has bounds logic, let's use it, but we need delta from PREVIOUS position?
        // OR we can refactor updateElementPosition to take absolute.
        // Let's stick to calculating new position and manually updating state with bounds logic inside a setter.

        // Actually, updateElementPosition uses setElementPositions(prev => ...).
        // Let's duplicate bounds logic for mouse drag to be precise or reuse.
        // reusing updateElementPosition requires calculating dx/dy from *current state* which might be lagging in the closure?
        // No, functional update is fine.

        // But for smooth mouse drag, absolute position is better.
        const rawNewX = e.clientX - dragOffsetRef.current.x;
        const rawNewY = e.clientY - dragOffsetRef.current.y;

        setElementPositions(prev => {
            const size = elementSizes[id] || { w: 100, h: 100 }; // Fallback
            let newX = rawNewX;
            let newY = rawNewY;

            const width = window.innerWidth;
            const height = window.innerHeight;
            const margin = 0;

            if (id === 'chat') {
                newX = Math.max(size.w / 2 + margin, Math.min(width - size.w / 2 - margin, newX));
                newY = Math.max(margin, Math.min(height - size.h - margin, newY));
            } else if (id === 'video') {
                newX = Math.max(margin, Math.min(width - size.w - margin, newX));
                newY = Math.max(margin, Math.min(height - size.h - margin, newY));
            } else {
                newX = Math.max(size.w / 2 + margin, Math.min(width - size.w / 2 - margin, newX));
                newY = Math.max(size.h / 2 + margin, Math.min(height - size.h / 2 - margin, newY));
            }

            return {
                ...prev,
                [id]: { x: newX, y: newY }
            };
        });
    };

    const handleMouseUp = () => {
        isDraggingRef.current = false;
        setActiveDragElement(null);
        activeDragElementRef.current = null;
        window.removeEventListener('mousemove', handleMouseDrag);
        window.removeEventListener('mouseup', handleMouseUp);
    };

    const needsKey = service?.gemini_configurado === false || (!service?.sessao && status === 'Configurar Gemini');
    const aiStatus = !isConnected ? 'Desligado' : service?.sessao ? 'Conectado' : needsKey ? 'Configurar Gemini'
        : service?.reconectando ? 'Reconectando' : service?.iniciando ? 'Conectando' : status === 'Falha na conexão' ? status : 'Em espera';
    const liveStatus = !socketConnected ? 'Desconectada' : !isConnected ? 'Desligada' : briefingActive ? (briefSpeaking ? 'Falando' : 'Panorama pessoal') : localVoice.speaking || speaking ? 'Falando'
        : service?.escuta ? 'Escutando' : needsKey ? 'Modo local' : service?.sessao ? 'Em espera' : aiStatus;

    const toggleKasaWindow = () => {
        if (!showKasaWindow) {
            // Maybe trigger discover instantly?
            if (kasaDevices.length === 0) socket.emit('discover_kasa');
        }
        setShowKasaWindow(!showKasaWindow);
    };

    const togglePrinterWindow = () => {
        setShowPrinterWindow(!showPrinterWindow);
    };



    return (
        <div style={{"--hue":activeMode?.hue ?? hud.prefs.hue ?? 269}} className="command-shell instrument-hud h-screen w-screen bg-black text-violet-100 font-mono overflow-hidden flex flex-col relative selection:bg-violet-900 selection:text-white">

            {/* --- PREMIUM UI LAYER --- */}

            {/* --- PREMIUM UI LAYER --- */}

            {/* --- PREMIUM UI LAYER --- */}

            {/* Hand Cursor - Only show if tracking is enabled */}
            {isVideoOn && isHandTrackingEnabled && !holoStage && (
                <div
                    ref={cursorElementRef}
                    className="fixed left-0 top-0 w-6 h-6 pointer-events-none z-[100]"
                    style={{ transform: 'translate3d(0, 0, 0) translate(-50%, -50%)', willChange: 'transform' }}
                >
                    <div className={`w-full h-full border-2 rounded-full transition-transform duration-75 ${isPinching ? 'bg-violet-400 border-violet-400 scale-75 shadow-[0_0_15px_rgba(179,135,253,0.8)]' : 'border-violet-400 shadow-[0_0_10px_rgba(179,135,253,0.3)]'}`}>
                        <div className="absolute top-1/2 left-1/2 w-1 h-1 bg-white rounded-full -translate-x-1/2 -translate-y-1/2" />
                    </div>
                </div>
            )}

            <div aria-hidden="true" className="veronica-field" />
            {/* Top Bar (Draggable) */}
            <div className="z-50 flex items-center justify-between p-2 border-b border-violet-500/20 bg-black/40 backdrop-blur-md select-none sticky top-0" style={{ WebkitAppRegion: 'drag' }}>
                <div className="flex items-center gap-4 pl-2">
                    <div className="v-mark" aria-hidden="true">V</div>
                    <h1 className="text-xl font-bold tracking-[0.2em] text-violet-400 drop-shadow-[0_0_10px_rgba(179,135,253,0.5)]">
                        Veronica
                    </h1>
                    <span className="hud-brand-sub">Assistente pessoal</span>
                    {/* FPS Counter */}
                    {isVideoOn && (
                        <div className="text-[10px] text-green-500 border border-green-900 px-1 rounded ml-2">
                            FPS: {fps}
                        </div>
                    )}
                    {/* Connected Printers Count */}
                    {printerCount > 0 && (
                        <div className="flex items-center gap-1.5 text-[10px] text-green-400 border border-green-500/30 bg-green-500/10 px-2 py-0.5 rounded ml-2">
                            <Printer size={10} className="text-green-400" />
                            <span>{printerCount} impressora{printerCount !== 1 ? 's' : ''}</span>
                        </div>
                    )}
                    {/* Connected Smart Devices Count */}
                    {kasaDevices.length > 0 && (
                        <div className="flex items-center gap-1.5 text-[10px] text-yellow-400 border border-yellow-500/30 bg-yellow-500/10 px-2 py-0.5 rounded ml-2">
                            <span>💡</span>
                            <span>{kasaDevices.length} dispositivo{kasaDevices.length !== 1 ? 's' : ''}</span>
                        </div>
                    )}
                </div>

                <button className="ps-menu-button" onClick={()=>setShowModes(true)}>{activeMode?'Modo '+activeMode.name:'Modos'}</button>
                <button className="ps-menu-button" aria-expanded={screenMenu} onClick={()=>setScreenMenu(!screenMenu)}><Layout size={15}/> Telas</button>
                <Personalizar hud={hud}/>
                {/* Top Visualizer (User Mic) */}
                <div className="hidden">
                    <TopAudioBar audioData={micAudioData} />
                </div>

                <div className="flex items-center gap-2 pr-2" style={{ WebkitAppRegion: 'no-drag' }}>
                    {/* Live Clock */}
                    <div className="flex items-center gap-1.5 text-[11px] text-violet-300/70 font-mono px-2">
                        <Clock size={12} className="text-violet-500/50" />
                        <span>{currentTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <button aria-label="Minimizar" onClick={handleMinimize} className="p-1 hover:bg-violet-900/50 rounded text-violet-500 transition-colors">
                        <Minus size={18} />
                    </button>
                    <button aria-label="Maximizar ou restaurar" onClick={handleMaximize} className="p-1 hover:bg-violet-900/50 rounded text-violet-500 transition-colors">
                        <div className="w-[14px] h-[14px] border-2 border-current rounded-[2px]" />
                    </button>
                    <button aria-label="Fechar" onClick={handleCloseRequest} className="p-1 hover:bg-red-900/50 rounded text-red-500 transition-colors">
                        <X size={18} />
                    </button>
                </div>
            </div>

            {/* Main Content */}
            <div className={'command-deck flex-1 relative z-10 ' + (isModularMode ? 'modular' : '')}>
                <AnimatePresence>{showModes&&<Modes close={()=>setShowModes(false)} activate={chooseMode}/>}</AnimatePresence>
                {<PersonalScreens view={screen} go={setScreen} menu={screenMenu} setMenu={setScreenMenu} range={agendaRange} setRange={setAgendaRange} date={screenDate} setDate={setScreenDate} input={inputValue} setInput={setInputValue} send={handleSend} lastMessage={messages.at(-1)} draftReminder={draftReminder} clearDraft={()=>setDraftReminder(null)}/>}
                <AnimatePresence>{reminderNotice && <Surface className="ps-notice" role="alert"><b>Lembrete</b> {reminderNotice}<button aria-label="Fechar lembrete" onClick={()=>setReminderNotice('')}>×</button></Surface>}</AnimatePresence>
                <HudPanel id="services" title="serviços" hud={hud} emphasis={!socketConnected || !isConnected}><Telemetry service={service} connected={socketConnected} aiStatus={aiStatus} micState={micState} history={levelHistory} mic={micAudioData}/></HudPanel>
                <HudPanel id="weather" title="clima" hud={hud}><WeatherPanel hud={hud}/></HudPanel>
                <HudPanel id="context" title="contexto" hud={hud} emphasis={Boolean(panel)}><ContextPanel panel={panel} choose={setPanel} socket={socket} connected={socketConnected} authorized={true} project={currentProject} muted={isMuted} mic={micAudioData}/></HudPanel>
                <div className="core-heading" role="status" data-status={liveStatus}><span>{liveStatus}</span><i aria-hidden="true"/></div>
                {/* Central Visualizer (AI Audio) */}
                <div
                    id="visualizer"
                    className={`absolute flex items-center justify-center transition-all duration-200 
                        overflow-visible
                        ${isModularMode ? (activeDragElement === 'visualizer' ? 'ring-2 ring-green-500 bg-green-500/10' : 'ring-1 ring-yellow-500/30 bg-yellow-500/5') + ' rounded-2xl pointer-events-auto' : 'rounded-2xl pointer-events-none'}
                    `}
                    style={{
                        left: elementPositions.visualizer.x,
                        top: elementPositions.visualizer.y,
                        transform: 'translate(-50%, -50%)',
                        width: elementSizes.visualizer.w,
                        height: elementSizes.visualizer.h
                    }}
                    onMouseDown={(e) => handleMouseDown(e, 'visualizer')}
                >

                    <div className="relative z-20">
                        <Visualizer playback={briefingActive ? briefPlayback : undefined} hue={activeMode?.hue ?? hud.prefs.hue ?? 269}
                            speaking={localVoice.speaking || (isConnected && socketConnected && speaking)}
                            intensity={speaking && !localVoice.speaking ? voiceLevel : 0}
                            width={elementSizes.visualizer.w}
                            height={elementSizes.visualizer.h}
                        />
                    </div>
                    {isModularMode && <div className={`absolute top-2 right-2 text-xs font-bold tracking-widest z-20 ${activeDragElement === 'visualizer' ? 'text-green-500' : 'text-yellow-500/50'}`}>NÚCLEO</div>}
                </div>

                {/* Video Feed Overlay */}


                <div
                    id="video"
                    className={`fixed bottom-4 right-4 transition-all duration-200 
                        ${isVideoOn ? 'opacity-100' : 'opacity-0 pointer-events-none'} 
                        backdrop-blur-md bg-black/40 border border-white/10 shadow-xl rounded-xl
                    `}
                    style={{ zIndex: holoStage?45:20, ...(holoStage?{bottom:"12vh",right:"3vw"}:{}) }}
                >

                    {/* Compact Display Container (1080p Source) */}
                    <div style={holoStage?{width:"min(82vw, 110vh, 1080px)"}:undefined} className="relative border border-violet-500/30 rounded-lg overflow-hidden shadow-[0_0_20px_rgba(139,92,246,0.1)] w-80 aspect-video bg-black/80">
                        {/* Hidden Video Element (Source) */}
                        <video ref={videoRef} autoPlay muted style={{opacity:holoStage?1:0,transform:isCameraFlipped?'scaleX(-1)':'none'}} className="absolute inset-0 w-full h-full object-fill" />

                        <div className="absolute top-2 left-2 text-[10px] text-violet-400 bg-black/60 backdrop-blur px-2 py-0.5 rounded border border-violet-500/20 z-10 font-bold tracking-wider">{holoName||(holoStage?'HOLOGRAMAS':'CÂMERA')}</div>
                        <AnimatePresence>{holoStage&&<Surface className="holo-controls">
                        <HoloMenu ref={holoMenu} hasModel={Boolean(holoName)} throwEnabled={throwEnabled}
                            onSelect={p=>holoAction.current({nome:p.name})}
                            onThrow={()=>{throwing.current=!throwing.current;setThrowEnabled(throwing.current);
                                if(hologram.current){hologram.current.throwEnabled=throwing.current;hologram.current.flying=false;}}}
                            onCenter={()=>{const m=hologram.current;if(m){m.anchor={x:.5,y:.5};m.zoom=1;m.roll=0;m.flying=false;}}}/>
                        <button className="absolute top-2 right-2 z-10 bg-black/80 rounded px-2" onClick={closeHoloStage}>Fechar hologramas</button>
                        {holoName&&<button className="absolute left-2 top-10 z-10 bg-black/80 rounded px-2" aria-pressed={rotateHolo}
                            onClick={()=>{if(hologram.current){hologram.current.rotate=!rotateHolo;setRotateHolo(!rotateHolo);}}}>{rotateHolo?'Voltar a mover':'Girar'}</button>}
                        <p className="absolute bottom-2 left-2 z-10 bg-black/80 rounded px-2 text-xs">{holoStage==='loading'?'Preparando rastreamento…':holoName?(rotateHolo?'Pinça e arraste para girar':'Pinça sobre o objeto para mover · Solte para fixar')+' · Duas pinças para ajustar o tamanho':'Aproxime e separe as palmas para abrir o catálogo · Duas pinças para escolher.'}</p></Surface>}</AnimatePresence>

                        <AnimatePresence>{holoName&&<Surface key={holoName} className="absolute inset-0 pointer-events-none" style={{transform:isCameraFlipped?'scaleX(-1)':'none'}}>
                            <div ref={holoLayer} className="absolute inset-0" style={{willChange:'transform'}}>
                                <canvas width={640} height={640} style={{height:'64%',width:'auto',maxWidth:'none',willChange:'transform'}}/>
                            </div>
                        </Surface>}</AnimatePresence>
                        {/* Canvas for Displaying Video + Skeleton (Ensures overlap) */}
                        <canvas
                            ref={canvasRef}
                            className="absolute inset-0 w-full h-full opacity-80"
                            style={{ display:holoStage?'none':undefined, transform: isCameraFlipped ? 'scaleX(-1)' : 'none' }}
                        />
                    </div>
                </div>

                {/* Settings Modal - Moved outside Video so it shows independently */}
                <AnimatePresence>{showSettings && (
                    <SettingsWindow
                        previewVoice={localVoice.speak}
                        socket={socket}
                        micDevices={micDevices}
                        speakerDevices={speakerDevices}
                        webcamDevices={webcamDevices}
                        selectedMicId={selectedMicId}
                        setSelectedMicId={setSelectedMicId}
                        selectedSpeakerId={selectedSpeakerId}
                        setSelectedSpeakerId={setSelectedSpeakerId}
                        selectedWebcamId={selectedWebcamId}
                        setSelectedWebcamId={setSelectedWebcamId}
                        cursorSensitivity={cursorSensitivity}
                        setCursorSensitivity={setCursorSensitivity}
                        isCameraFlipped={isCameraFlipped}
                        setIsCameraFlipped={setIsCameraFlipped}
                        handleFileUpload={handleFileUpload}
                        onClose={() => setShowSettings(false)}
                    />
                )}</AnimatePresence>

                {/* CAD Window Overlay - Moved outside of Video so it can show independently */}
                <AnimatePresence>{showCadWindow && (
                    <Surface
                        id="cad"
                        className={`absolute flex flex-col transition-all duration-200 
                        backdrop-blur-xl bg-black/40 border border-white/10 shadow-2xl overflow-hidden rounded-2xl
                        ${activeDragElement === 'cad' ? 'ring-2 ring-green-500 bg-green-500/10' : ''}
                    `}
                        style={{
                            left: elementPositions.cad?.x || window.innerWidth / 2,
                            top: elementPositions.cad?.y || window.innerHeight / 2,
                            transform: 'translate(-50%, -50%)',
                            width: `${elementSizes.cad.w}px`,
                            height: `${elementSizes.cad.h}px`,
                            pointerEvents: 'auto',
                            zIndex: getZIndex('cad')
                        }}
                        onMouseDown={(e) => handleMouseDown(e, 'cad')}
                    >
                        {/* Drag Handle Header */}
                        <div
                            data-drag-handle
                            className="h-8 bg-gray-900/80 border-b border-violet-500/20 flex items-center justify-between px-3 cursor-grab active:cursor-grabbing shrink-0"
                        >
                            <span className="text-xs font-bold tracking-widest text-violet-500/70">MODELO CAD</span>
                            <button
                                onClick={() => setShowCadWindow(false)}
                                className="text-gray-400 hover:text-red-400 hover:bg-red-500/20 p-1 rounded transition-colors"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="relative z-20 flex-1 min-h-0">
                            <React.Suspense fallback={null}>
                                <CadWindow
                                    data={cadData}
                                    thoughts={cadThoughts}
                                    retryInfo={cadRetryInfo}
                                    onClose={() => setShowCadWindow(false)}
                                    socket={socket}
                                />
                            </React.Suspense>
                        </div>
                    </Surface>
                )}</AnimatePresence>


                {/* Browser Window Overlay */}
                <AnimatePresence>{showBrowserWindow && (
                    <Surface
                        id="browser"
                        className={`absolute flex flex-col transition-all duration-200 
                        backdrop-blur-xl bg-black/40 border border-white/10 shadow-2xl overflow-hidden rounded-lg
                        ${activeDragElement === 'browser' ? 'ring-2 ring-green-500 bg-green-500/10' : ''}
                    `}
                        style={{
                            left: elementPositions.browser?.x || window.innerWidth / 2 - 200,
                            top: elementPositions.browser?.y || window.innerHeight / 2,
                            transform: 'translate(-50%, -50%)',
                            width: `${elementSizes.browser.w}px`,
                            height: `${elementSizes.browser.h}px`,
                            pointerEvents: 'auto',
                            zIndex: getZIndex('browser')
                        }}
                        onMouseDown={(e) => handleMouseDown(e, 'browser')}
                    >

                        <div className="relative z-20 w-full h-full">
                            <BrowserWindow
                                imageSrc={browserData.image}
                                logs={browserData.logs}
                                onClose={() => setShowBrowserWindow(false)}
                                socket={socket}
                            />
                        </div>
                    </Surface>
                )}</AnimatePresence>


                {/* Chat Module */}
                <HudPanel id="conversation" title="conversa" hud={hud} emphasis={liveStatus==='Escutando'||liveStatus==='Falando'}><ChatModule
                    messages={messages}
                    inputValue={inputValue}
                    setInputValue={setInputValue}
                    handleSend={handleSend}
                    isModularMode={isModularMode}
                    activeDragElement={activeDragElement}
                    position={elementPositions.chat}
                    width={elementSizes.chat.w}
                    height={elementSizes.chat.h}
                    onMouseDown={(e) => handleMouseDown(e, 'chat')}
                />

                </HudPanel>
                {/* Footer Controls / Tools Module */}
                <div className="z-20 flex justify-center pb-10 pointer-events-none">
                    <ToolsModule
                        isConnected={isConnected}
                        socketConnected={socketConnected}
                        isMuted={isMuted}
                        isVideoOn={isVideoOn}
                        isHandTrackingEnabled={isHandTrackingEnabled}
                        showSettings={showSettings}
                        onTogglePower={togglePower}
                        onToggleMute={toggleMute}
                        onToggleVideo={toggleVideo}
                        holoStage={holoStage}
                        onToggleHolo={()=>holoStage?closeHoloStage():holoAction.current(null).catch(error=>addMessage('Sistema','Holograma: '+error.message))}
                        onToggleSettings={() => setShowSettings(!showSettings)}
                        onToggleHand={() => setIsHandTrackingEnabled(!isHandTrackingEnabled)}
                        onToggleKasa={toggleKasaWindow}
                        showKasaWindow={showKasaWindow}
                        onTogglePrinter={togglePrinterWindow}
                        showPrinterWindow={showPrinterWindow}
                        onToggleCad={() => setShowCadWindow(!showCadWindow)}
                        showCadWindow={showCadWindow}
                        onToggleBrowser={() => setShowBrowserWindow(!showBrowserWindow)}
                        showBrowserWindow={showBrowserWindow}
                        activeDragElement={activeDragElement}
                        position={elementPositions.tools}
                        onMouseDown={(e) => handleMouseDown(e, 'tools')}
                    />
                </div>

                {/* Kasa Window */}
                <AnimatePresence>{showKasaWindow && (
                    <KasaWindow
                        socket={socket}
                        position={elementPositions.kasa}
                        activeDragElement={activeDragElement}
                        setActiveDragElement={setActiveDragElement}
                        devices={kasaDevices}
                        onClose={() => setShowKasaWindow(false)}
                        onMouseDown={(e) => handleMouseDown(e, 'kasa')}
                        zIndex={getZIndex('kasa')}
                    />
                )}</AnimatePresence>

                {/* Printer Window */}
                <AnimatePresence>{showPrinterWindow && (
                    <PrinterWindow
                        socket={socket}
                        onClose={() => setShowPrinterWindow(false)}
                        position={elementPositions.printer}
                        onMouseDown={(e) => handleMouseDown(e, 'printer')}
                        activeDragElement={activeDragElement}
                        setActiveDragElement={setActiveDragElement}
                        zIndex={getZIndex('printer')}
                    />
                )}</AnimatePresence>

                {/* Memory Prompt removed - memory is now actively saved to project */}

                {/* Tool Confirmation Modal */}
                <AnimatePresence>{confirmationRequest && <ConfirmationPopup key={confirmationRequest.id}
                    request={confirmationRequest}
                    onConfirm={handleConfirmTool}
                    onDeny={handleDenyTool}
                />}</AnimatePresence>
            </div>
        </div>
    );
}

export default function Veronica() {
    return <Startup socket={socket}>{props=><App {...props}/>}</Startup>;
}
