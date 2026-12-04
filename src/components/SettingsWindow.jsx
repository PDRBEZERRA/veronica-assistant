import Surface from './Surface';
import React, { useState, useEffect } from 'react';
import VoiceSettings from './VoiceSettings';
import { X } from 'lucide-react';

export const TOOLS = [
    { id: 'generate_cad', label: 'Gerar modelo CAD' },
    { id: 'run_web_agent', label: 'Navegador', obrigatoria: true },
    { id: 'agir_no_computador', label: 'Ações no Windows', obrigatoria: true },
    { id: 'write_file', label: 'Escrever arquivo', obrigatoria: true },
    { id: 'read_directory', label: 'Ler pasta' },
    { id: 'read_file', label: 'Ler arquivo' },
    { id: 'create_project', label: 'Criar projeto' },
    { id: 'switch_project', label: 'Trocar de projeto' },
    { id: 'list_projects', label: 'Listar projetos' },
    { id: 'list_smart_devices', label: 'Listar dispositivos' },
    { id: 'control_light', label: 'Controlar luz' },
    { id: 'discover_printers', label: 'Buscar impressoras' },
    { id: 'print_stl', label: 'Imprimir modelo 3D' },
    { id: 'iterate_cad', label: 'Refinar modelo CAD' },
];

const SettingsWindow = ({
    socket,
    micDevices,
    speakerDevices,
    webcamDevices,
    selectedMicId,
    setSelectedMicId,
    selectedSpeakerId,
    setSelectedSpeakerId,
    selectedWebcamId,
    setSelectedWebcamId,
    cursorSensitivity,
    setCursorSensitivity,
    isCameraFlipped,
    setIsCameraFlipped,
    handleFileUpload,
    previewVoice,
    onClose
}) => {
    const [permissions, setPermissions] = useState({});
    const [faceAuthEnabled, setFaceAuthEnabled] = useState(false);
    const [faceSetup, setFaceSetup] = useState('');
    const [needsPhoto, setNeedsPhoto] = useState(false);

    useEffect(() => {
        // Request initial permissions
        socket.emit('get_settings');

        // Listen for updates
        const handleSettings = (settings) => {
            console.log("Configurações recebidas:", settings);
            if (settings) {
                if (settings.tool_permissions) setPermissions(settings.tool_permissions);
                if (typeof settings.face_auth_enabled !== 'undefined') {
                    setFaceAuthEnabled(settings.face_auth_enabled);
                    localStorage.setItem('face_auth_enabled', settings.face_auth_enabled);
                }
            }
        };

        socket.on('settings', handleSettings);
        // Also listen for legacy tool_permissions if needed, but 'settings' covers it
        // socket.on('tool_permissions', handlePermissions); 

        return () => {
            socket.off('settings', handleSettings);
        };
    }, [socket]);

    const togglePermission = (toolId) => {
        const currentVal = permissions[toolId] !== false; // Default True
        const nextVal = !currentVal;

        // Update local mostly for responsiveness, but socket roundtrip handles truth
        // setPermissions(prev => ({ ...prev, [toolId]: nextVal }));

        // Send update
        socket.emit('update_settings', { tool_permissions: { [toolId]: nextVal } });
    };

    const toggleFaceAuth = async () => {
        try {
            const result = await socket.timeout(8000).emitWithAck('update_settings', {face_auth_enabled:!faceAuthEnabled});
            setNeedsPhoto(!!result?.referenceRequired);
            setFaceSetup(result?.error || (result?.referenceRequired ? 'Escolha uma foto nítida, de frente, para ativar.' : ''));
        } catch { setFaceSetup('O servidor não respondeu. Tente novamente.'); }
    };
    const enroll = async file => {
        if (!file) return;
        try {
            const bitmap = await createImageBitmap(file);
            const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
            canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close();
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .88));
            const result = await socket.timeout(20000).emitWithAck('face_reference', await blob.arrayBuffer());
            if (!result.ok) throw Error(result.error);
            await toggleFaceAuth();
        } catch (err) { setFaceSetup(err.message || 'Não consegui cadastrar a foto.'); }
    };

    const toggleCameraFlip = () => {
        const newVal = !isCameraFlipped;
        setIsCameraFlipped(newVal);
        socket.emit('update_settings', { camera_flipped: newVal });
    };

    return (
        <Surface className="veronica-settings absolute top-20 right-10 bg-black/90 border border-violet-500/50 p-4 rounded-lg z-50 w-80 backdrop-blur-xl shadow-[0_0_30px_rgba(139,92,246,0.2)]">
            <div className="flex justify-between items-center mb-4 border-b border-violet-900/50 pb-2">
                <h2 className="text-violet-400 font-bold text-sm uppercase tracking-wider">Configurações</h2>
                <button onClick={onClose} className="text-violet-600 hover:text-violet-400">
                    <X size={16} />
                </button>
            </div>

            <VoiceSettings socket={socket} preview={previewVoice}/>

            {/* Authentication Section */}
            <div className="mb-6">
                <h3 className="text-violet-400 font-bold mb-3 text-xs uppercase tracking-wider opacity-80">Segurança</h3>
                <div className="flex items-center justify-between text-xs bg-gray-900/50 p-2 rounded border border-violet-900/30">
                    <span className="text-violet-100/80">Reconhecimento facial</span>
                    <button
                        onClick={toggleFaceAuth}
                        className={`relative w-8 h-4 rounded-full transition-colors duration-200 ${faceAuthEnabled ? 'bg-violet-500/80' : 'bg-gray-700'}`}
                    >
                        <div
                            className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full transition-transform duration-200 ${faceAuthEnabled ? 'translate-x-4' : 'translate-x-0'}`}
                        />
                    </button>
                </div>
            </div>

            {faceSetup && <p role="status" className="text-xs">{faceSetup}</p>}
            {needsPhoto && <label className="block my-3 text-sm">Foto de referência
                <input type="file" accept="image/jpeg,image/png" onChange={e => enroll(e.target.files?.[0])} />
            </label>}
            {/* Microphone Section */}
            <div className="mb-4">
                <h3 className="text-violet-400 font-bold mb-2 text-xs uppercase tracking-wider opacity-80">Microfone</h3>
                <select
                    value={selectedMicId}
                    onChange={(e) => setSelectedMicId(e.target.value)}
                    className="w-full bg-gray-900 border border-violet-800 rounded p-2 text-xs text-violet-100 focus:border-violet-400 outline-none"
                >
                    {micDevices.map((device, i) => (
                        <option key={device.deviceId} value={device.deviceId}>
                            {device.label || `Microfone ${i + 1}`}
                        </option>
                    ))}
                </select>
            </div>

            {/* Speaker Section */}
            <div className="mb-4">
                <h3 className="text-violet-400 font-bold mb-2 text-xs uppercase tracking-wider opacity-80">Saída de som</h3>
                <select
                    value={selectedSpeakerId}
                    onChange={(e) => setSelectedSpeakerId(e.target.value)}
                    className="w-full bg-gray-900 border border-violet-800 rounded p-2 text-xs text-violet-100 focus:border-violet-400 outline-none"
                >
                    {speakerDevices.map((device, i) => (
                        <option key={device.deviceId} value={device.deviceId}>
                            {device.label || `Saída de som ${i + 1}`}
                        </option>
                    ))}
                </select>
            </div>

            {/* Webcam Section */}
            <div className="mb-6">
                <h3 className="text-violet-400 font-bold mb-2 text-xs uppercase tracking-wider opacity-80">Webcam</h3>
                <select
                    value={selectedWebcamId}
                    onChange={(e) => setSelectedWebcamId(e.target.value)}
                    className="w-full bg-gray-900 border border-violet-800 rounded p-2 text-xs text-violet-100 focus:border-violet-400 outline-none"
                >
                    {webcamDevices.map((device, i) => (
                        <option key={device.deviceId} value={device.deviceId}>
                            {device.label || `Câmera ${i + 1}`}
                        </option>
                    ))}
                </select>
            </div>

            {/* Cursor Section */}
            <div className="mb-6">
                <div className="flex justify-between mb-2">
                    <h3 className="text-violet-400 font-bold text-xs uppercase tracking-wider opacity-80">Sensibilidade do cursor</h3>
                    <span className="text-xs text-violet-500">{cursorSensitivity}x</span>
                </div>
                <input
                    type="range"
                    min="1.0"
                    max="5.0"
                    step="0.1"
                    value={cursorSensitivity}
                    onChange={(e) => setCursorSensitivity(parseFloat(e.target.value))}
                    className="w-full accent-violet-400 cursor-pointer h-1 bg-gray-800 rounded-lg appearance-none"
                />
            </div>

            {/* Controle por gestos Section */}
            <div className="mb-6">
                <h3 className="text-violet-400 font-bold mb-3 text-xs uppercase tracking-wider opacity-80">Controle por gestos</h3>
                <div className="flex items-center justify-between text-xs bg-gray-900/50 p-2 rounded border border-violet-900/30">
                    <span className="text-violet-100/80">Espelhar câmera</span>
                    <button
                        onClick={toggleCameraFlip}
                        className={`relative w-8 h-4 rounded-full transition-colors duration-200 ${isCameraFlipped ? 'bg-violet-500/80' : 'bg-gray-700'}`}
                    >
                        <div
                            className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full transition-transform duration-200 ${isCameraFlipped ? 'translate-x-4' : 'translate-x-0'}`}
                        />
                    </button>
                </div>
            </div>

            {/* Tool Permissions Section */}
            <div className="mb-6">
                <h3 className="text-violet-400 font-bold mb-3 text-xs uppercase tracking-wider opacity-80">Confirmação de ferramentas</h3>
                <div className="space-y-2 max-h-40 overflow-y-auto pr-2 custom-scrollbar">
                    {TOOLS.map(tool => {
                        const isRequired = tool.obrigatoria || permissions[tool.id] !== false;
                        return (
                            <div key={tool.id} className="flex items-center justify-between text-xs bg-gray-900/50 p-2 rounded border border-violet-900/30">
                                <span className="text-violet-100/80">{tool.label}</span>
                                {tool.obrigatoria ? <span className="text-violet-300">Sempre perguntar</span> : <button
                                    onClick={() => togglePermission(tool.id)}
                                    className={`relative w-8 h-4 rounded-full transition-colors duration-200 ${isRequired ? 'bg-violet-500/80' : 'bg-gray-700'}`}
                                >
                                    <div
                                        className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full transition-transform duration-200 ${isRequired ? 'translate-x-4' : 'translate-x-0'}`}
                                    />
                                </button>}
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Memory Section */}
            <div>
                <h3 className="text-violet-400 font-bold mb-2 text-xs uppercase tracking-wider opacity-80">Memória</h3>
                <div className="flex flex-col gap-2">
                    <label className="text-[10px] text-violet-500/60 uppercase">Carregar arquivo de memória</label>
                    <input
                        type="file"
                        accept=".txt"
                        onChange={handleFileUpload}
                        className="text-xs text-violet-100 bg-gray-900 border border-violet-800 rounded p-2 file:mr-2 file:py-1 file:px-2 file:rounded-full file:border-0 file:text-[10px] file:font-semibold file:bg-violet-900 file:text-violet-400 hover:file:bg-violet-800 cursor-pointer"
                    />
                </div>
            </div>
        </Surface>
    );
};

export default SettingsWindow;
