import Surface, { AnimatePresence } from './Surface';
import React, { useEffect, useState } from 'react';
import { AudioLines, BookUser, ChevronRight, History, Layers3, Radio, X } from 'lucide-react';

export default function ContextPanel({ panel, choose, project, socket, connected, authorized, muted, mic }) {
    const [context, setContext] = useState(null);
    useEffect(() => {
        let active = true;
        setContext(null);
        if (panel && connected && authorized) {
            socket.timeout(4500).emit('contexto_pessoal', (error, data) => {
                if (active) setContext(error || !data ? { error: 'O servidor não respondeu.' } : data);
            });
        }
        return () => { active = false; };
    }, [panel, connected, authorized, socket]);
    const lastReply = context?.turns?.filter(turn => turn.sender !== 'User').at(-1)?.text;
    const unavailable = !connected ? 'Conecte o servidor para consultar.' :
        !authorized ? 'Desbloqueie a sessão para consultar.' : !context ? 'Consultando…' : context.error;
    return <aside className="context-rail">
        <header className="rail-heading"><Layers3 size={15}/> Área de trabalho</header>
        <div className="project-line"><span>Projeto atual</span><strong>{project === 'temp' ? 'Sessão geral' : project}</strong></div>
        <div className="context-actions">
            <button aria-pressed={panel === 'memoria'} onClick={() => choose('memoria')}><BookUser/> Memória <ChevronRight/></button>
            <button aria-pressed={panel === 'retomar'} onClick={() => choose('retomar')}><History/> Retomar conversa <ChevronRight/></button>
        </div>
        <AnimatePresence mode="wait">{panel && <Surface key={panel} as="section" effect="pulse" className="context-card" aria-live="polite">
            <header><strong>{panel === 'memoria' ? 'Sobre você' : 'Última sessão'}</strong><button aria-label="Fechar contexto" onClick={() => choose(null)}><X size={15}/></button></header>
            {unavailable ? <p>{unavailable}</p> : panel === 'memoria' ? <p>{context.profile || 'Sua apresentação ainda não foi salva.'}</p> :
                context.summary?.length ? <><small>Assuntos que você trouxe</small><ul>{context.summary.map((line,i) => <li key={i}>{line}</li>)}</ul>{lastReply && <><small className="resume-label">Última resposta de Veronica</small><p>{lastReply.length > 400 ? lastReply.slice(0,397) + '…' : lastReply}</p></>}</> : <p>Ainda não há uma conversa anterior registrada.</p>}
        </Surface>}</AnimatePresence>
    </aside>;
}
