import React from 'react';
import { Mic, MicOff, Settings, Power, Video, VideoOff, Hand, Lightbulb, Printer, Globe, Orbit, Box } from 'lucide-react';

const ToolsModule = ({
    isConnected,
    socketConnected,
    isMuted,
    isVideoOn,
    isHandTrackingEnabled,
    showSettings,
    onTogglePower,
    onToggleMute,
    onToggleVideo,
    holoStage,onToggleHolo,
    onToggleSettings,

    onToggleHand,
    onToggleKasa,
    showKasaWindow,
    onTogglePrinter,
    showPrinterWindow,
    onToggleCad,
    showCadWindow,
    onToggleBrowser,
    showBrowserWindow,
    activeDragElement,

    position,
    onMouseDown
}) => {
    return (
        <div
            id="tools"
            onMouseDown={onMouseDown}
            className={`absolute px-6 py-3 transition-all duration-200 
                        backdrop-blur-xl bg-black/40 border border-white/10 shadow-2xl rounded-full`}
            style={{
                left: position.x,
                top: position.y,
                transform: 'translate(-50%, -50%)',
                pointerEvents: 'auto'
            }}
        >


            <div className="flex justify-center gap-6 relative z-10">
                {/* Power Button */}
                <button
                    data-tooltip={isConnected ? 'Desligar Veronica' : 'Ligar Veronica'}
                    aria-label={isConnected ? 'Desligar Veronica' : 'Ligar Veronica'}
                    aria-pressed={isConnected}
                    data-state={!isConnected ? 'inactive' : socketConnected ? 'connected' : 'active'}
                    onClick={onTogglePower}
                    className="tool-button p-3 rounded-full border-2 transition-all duration-300"
                >
                    <Power size={24} />
                </button>

                {/* Mute Button */}
                <button
                    data-tooltip={isMuted ? 'Ativar microfone' : 'Silenciar microfone'}
                    aria-label={isMuted ? 'Ativar microfone' : 'Silenciar microfone'}
                    aria-pressed={!isMuted}
                    data-state={isMuted ? 'muted' : 'active'}
                    onClick={onToggleMute}
                    disabled={!isConnected}
                    className="tool-button p-3 rounded-full border-2 transition-all duration-300"
                >
                    {isMuted ? <MicOff size={24} /> : <Mic size={24} />}
                </button>

                {/* Video Button */}
                <button
                    data-tooltip={isVideoOn ? 'Desativar câmera' : 'Ativar câmera'}
                    aria-label={isVideoOn ? 'Desativar câmera' : 'Ativar câmera'}
                    aria-pressed={isVideoOn}
                    data-state={isVideoOn ? 'active' : 'inactive'}
                    onClick={onToggleVideo}
                    className="tool-button p-3 rounded-full border-2 transition-all duration-300"
                >
                    {isVideoOn ? <Video size={24} /> : <VideoOff size={24} />}
                </button>

                <button data-tooltip={holoStage ? 'Fechar hologramas' : 'Abrir hologramas'}
                    aria-label={holoStage ? 'Fechar hologramas' : 'Abrir hologramas'}
                    aria-pressed={Boolean(holoStage)} data-state={holoStage ? 'active' : 'inactive'}
                    onClick={onToggleHolo}
                    className="tool-button p-3 rounded-full border-2 transition-all">
                    <Orbit size={24}/>
                </button>

                {/* Settings Button */}
                <button
                    data-tooltip="Configurações" aria-label="Configurações"
                    aria-pressed={showSettings} data-state={showSettings ? 'active' : 'inactive'}
                    onClick={onToggleSettings}
                    className="tool-button p-3 rounded-full border-2 transition-all"
                >
                    <Settings size={24} />
                </button>

                {/* Hand Tracking Toggle */}
                <button
                    data-tooltip={isHandTrackingEnabled ? 'Desativar gestos' : 'Ativar gestos'}
                    aria-label={isHandTrackingEnabled ? 'Desativar controle por gestos' : 'Ativar controle por gestos'}
                    aria-pressed={isHandTrackingEnabled} data-state={isHandTrackingEnabled ? 'active' : 'inactive'}
                    onClick={onToggleHand}
                    className="tool-button p-3 rounded-full border-2 transition-all duration-300"
                >
                    <Hand size={24} />
                </button>

                {/* Kasa Light Control */}
                <button
                    data-tooltip={showKasaWindow ? 'Fechar casa conectada' : 'Casa conectada'}
                    aria-label={showKasaWindow ? 'Fechar controles da casa conectada' : 'Abrir controles da casa conectada'}
                    aria-pressed={showKasaWindow} data-state={showKasaWindow ? 'active' : 'inactive'}
                    onClick={onToggleKasa}
                    className="tool-button p-3 rounded-full border-2 transition-all duration-300"
                >
                    <Lightbulb size={24} />
                </button>

                {/* 3D Printer Control */}
                <button
                    data-tooltip={showPrinterWindow ? 'Fechar impressoras' : 'Impressoras'}
                    aria-label={showPrinterWindow ? 'Fechar painel de impressoras' : 'Abrir painel de impressoras'}
                    aria-pressed={showPrinterWindow} data-state={showPrinterWindow ? 'active' : 'inactive'}
                    onClick={onTogglePrinter}
                    className="tool-button p-3 rounded-full border-2 transition-all duration-300"
                >
                    <Printer size={24} />
                </button>

                {/* CAD Agent Toggle */}
                <button
                    data-tooltip={showCadWindow ? 'Fechar CAD' : 'Modelos CAD'}
                    aria-label={showCadWindow ? 'Fechar modelos CAD' : 'Abrir modelos CAD'}
                    aria-pressed={showCadWindow} data-state={showCadWindow ? 'active' : 'inactive'}
                    onClick={onToggleCad}
                    className="tool-button p-3 rounded-full border-2 transition-all duration-300"
                >
                    <Box size={24} />
                </button>

                {/* Web Agent Toggle */}
                <button
                    data-tooltip={showBrowserWindow ? 'Fechar navegador' : 'Navegador'}
                    aria-label={showBrowserWindow ? 'Fechar navegador' : 'Abrir navegador'}
                    aria-pressed={showBrowserWindow} data-state={showBrowserWindow ? 'active' : 'inactive'}
                    onClick={onToggleBrowser}
                    className="tool-button p-3 rounded-full border-2 transition-all duration-300"
                >
                    <Globe size={24} />
                </button>
            </div>
        </div>
    );
};

export default ToolsModule;
