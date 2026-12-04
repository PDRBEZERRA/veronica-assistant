import React from 'react';
import {ScanFace, Mic, ShieldCheck, RotateCcw} from 'lucide-react';

export default function AuthLock({state,frame,retry}) {
    const {phase,message,manual}=state;
    const verified=phase==='verified';
    const face=phase==='face';
    const Icon=verified?ShieldCheck:face?ScanFace:Mic;
    const title={waiting:'Preparando a escuta',listening:'Aguardando sua saudação',reply:message,face:'Olhe para a câmera',
        verified:'Identidade confirmada',offline:'Conectando ao servidor local',error:'Identificação em espera',busy:'Identificação em andamento'}[phase];
    return <div className="welcome-lock" data-phase={phase} aria-live="polite">
        <div className={'welcome-lens '+(verified?'confirmed':face&&frame?'scanning':'')}>{(face||verified) && frame ? <span className="welcome-feed"><img src={frame} alt="Câmera de verificação facial"/></span> : <Icon size={36}/>}</div>
        <div className="welcome-caption"><p className="brief-kicker">Identificação pessoal</p><h1>{title}</h1>
        {phase==='listening' && <p>Diga “bom dia”, “boa tarde” ou “boa noite”.</p>}
        {['error','busy'].includes(phase) && <p>{message}</p>}
        {['error','busy','offline'].includes(phase) && <button onClick={()=>retry()}><RotateCcw size={14}/> Tentar novamente</button>}
        {phase==='error' && manual && <div className="manual-greetings">{['bom dia','boa tarde','boa noite'].map(g=><button key={g} onClick={()=>retry(g)}>{g}</button>)}</div>}
        </div>
    </div>;
}
