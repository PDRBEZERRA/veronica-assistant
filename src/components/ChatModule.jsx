import { MessageSquare, Send } from 'lucide-react';
import React, { useEffect, useRef } from 'react';

const ChatModule = ({
    messages,
    inputValue,
    setInputValue,
    handleSend,
    isModularMode,
    activeDragElement,
    position,
    width = 672, // default max-w-2xl
    height,
    onMouseDown
}) => {
    const messagesEndRef = useRef(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    return (
        <div
            id="chat"
            onMouseDown={onMouseDown}
            className={`absolute flex flex-col px-6 py-4 pointer-events-auto transition-all duration-200 
            backdrop-blur-xl bg-black/40 border border-white/10 shadow-2xl rounded-2xl
            ${isModularMode ? (activeDragElement === 'chat' ? 'ring-2 ring-green-500' : 'ring-1 ring-yellow-500/30') : ''}
        `}
            style={{
                left: position.x,
                top: position.y,
                transform: 'translate(-50%, 0)', // Aligned top-center
                width: width,
                height: height
            }}
        >


            <header className="rail-heading"><MessageSquare size={15}/> Conversa</header>
            <div
                className="flex flex-1 min-h-0 flex-col gap-3 overflow-y-auto mb-3 scrollbar-hide relative z-10"
            >
                {messages.length === 0 && <p className="text-sm text-violet-200/80">As mensagens da sessão aparecem aqui.</p>}
                {messages.slice(-80).map((msg, i) => (
                    <div key={i} data-speaker={msg.sender} className="chat-turn text-sm border-l-2 border-violet-800/50 pl-3 py-1">
                        <span className="text-violet-600 font-mono text-xs opacity-70">[{msg.time}]</span> <span className="font-bold text-violet-300 drop-shadow-sm">{({ User: 'Você', ADA: 'Veronica' })[msg.sender] || msg.sender}</span>
                        <div className="text-gray-300 mt-1 leading-relaxed">{msg.text}</div>
                    </div>
                ))}
                <div ref={messagesEndRef} />
            </div>

            <div className="flex shrink-0 gap-2 relative z-10">
                <input
                    type="text"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={handleSend}
                    placeholder="Escreva para Veronica…"
                    className="flex-1 bg-black/40 border border-violet-700/30 rounded-lg p-3 text-violet-50 focus:outline-none focus:border-violet-400 focus:ring-1 focus:ring-violet-400/50 transition-all placeholder-violet-800/50 backdrop-blur-sm"
                />
                <button className="send-message" title="Enviar mensagem" disabled={!inputValue.trim()} onClick={() => handleSend({key:'Enter'})}><Send size={16}/></button>
            </div>
            {isModularMode && <div className={`absolute -top-6 left-0 text-xs font-bold tracking-widest ${activeDragElement === 'chat' ? 'text-green-500' : 'text-yellow-500/50'}`}>CONVERSA</div>}
        </div>
    );
};

export default ChatModule;
