import Surface, { AnimatePresence } from './Surface';
import React, {useEffect, useRef, useState} from 'react';
import {Activity, Cpu, GripHorizontal, SlidersHorizontal, RotateCcw, Move, X} from 'lucide-react';

const key = 'veronica.hud.v1';
export const defaultCity = {name:'São Paulo', latitude:-23.55, longitude:-46.63};
export function useHud() {
    const [prefs,setPrefs] = useState(()=>{
        try { return JSON.parse(localStorage.getItem(key)) || {}; } catch {return {};}
    });
    const [editing,setEditing] = useState(false);
    useEffect(()=>{localStorage.setItem(key, JSON.stringify(prefs));},[prefs]);
    const update = values => setPrefs(old => ({...old,...values}));
    const position = (id,xy) => setPrefs(old=>({...old,positions:{...old.positions,[id]:xy}}));
    return {prefs,update,position,editing,setEditing};
}
export function HudPanel({id,title,hud,children,emphasis=false}) {
    const ref=useRef(null), drag=useRef(null);
    const [draft,setDraft]=useState(null);
    const xy=draft || hud.prefs.positions?.[id];
    function move(e){
        if(!drag.current) return;
        const {box,area,dx,dy}=drag.current;
        const clamp = v => Math.max(0,Math.min(1,v));
        const next=[clamp((e.clientX-area.left-dx)/Math.max(1,area.width-box.width)),clamp((e.clientY-area.top-dy)/Math.max(1,area.height-box.height))];
        drag.current.next=next;setDraft(next);
    }
    return <section ref={ref} data-widget={id} data-emphasis={emphasis?'active':undefined} className={'hud-widget '+(xy?'placed ':'')+(hud.editing?'unlocked':'')} style={xy?{'--px':xy[0]*100+'%','--py':xy[1]*100+'%','--dx':-xy[0]*100+'%','--dy':-xy[1]*100+'%'}:{}}>
        {hud.editing && <button className="drag-grip" title={'Arrastar '+title} aria-label={'Arrastar '+title}
            onPointerDown={e=>{const box=ref.current.getBoundingClientRect();drag.current={box,area:ref.current.parentElement.getBoundingClientRect(),dx:e.clientX-box.left,dy:e.clientY-box.top};e.currentTarget.setPointerCapture(e.pointerId);}}
            onPointerMove={move} onPointerCancel={()=>{drag.current=null;setDraft(null);}}
            onPointerUp={()=>{if(drag.current?.next)hud.position(id,drag.current.next);drag.current=null;setDraft(null);}}><GripHorizontal size={16}/></button>}
        {children}
    </section>;
}
export function Personalizar({hud}) {
    const {prefs,editing,setEditing,update}=hud;
    useEffect(()=>{if(!editing)return;const key=e=>{if(e.key==='Escape')setEditing(false)};window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);},[editing,setEditing]);
    return <div className="hud-manager">
        <button className="manage-btn" onClick={()=>setEditing(!editing)} aria-expanded={editing}><SlidersHorizontal size={14}/>{editing?'Concluir edição':'Personalizar HUD'}</button>
        <AnimatePresence>{editing && <Surface className="manage-menu"><header><b>Personalizar HUD</b><button aria-label="Fechar personalização" onClick={()=>setEditing(false)}><X size={15}/></button></header><label>Cor do HUD</label>
        <div className="swatches">{[[269,'Violeta'],[191,'Ciano'],[151,'Verde'],[36,'Âmbar'],[325,'Rosa']].map(([h,name])=><button style={{background:'hsl('+h+' 82% 66%)'}} key={h} aria-label={name} title={name} aria-pressed={(prefs.hue??269)===h} onClick={()=>update({hue:h})}/>)}</div>
        <p><Move size={15}/> Arraste os painéis pela alça superior.</p>
        <button className="reset-hud" onClick={()=>update({positions:{},hue:269})}><RotateCcw size={13}/> Restaurar layout e cor</button></Surface>}</AnimatePresence>
    </div>;
}
export function useServices(socket,connected){
    const [state,set]=useState(null);
    useEffect(()=>{
        set(null);
        if(!connected)return;
        let active=true,timer;
        function read(){socket.timeout(2000).emit('estado_servicos',(error,data)=>{
            if(!active)return;
            set(error?null:data);
            timer=setTimeout(read,500);
        });}
        read();return ()=>{active=false;clearTimeout(timer)};
    },[socket,connected]);
    return state;
}
export function Telemetry({service,connected,aiStatus,micState,history,mic}){
    const listen=service?.escuta;
    const points=history.map((v,i)=>i*6+','+(31-v*29)).join(' ');
    const state=(value,yes,no)=>!connected?'Offline':!service?'Aguardando':value?yes:no;
    return <><header className="module-title"><Activity/> Sinal de entrada</header><div className="chart-legend"><span>Amplitude</span><b>{Math.round((history.at(-1)||0)*100)}%</b></div>
        <svg className="scope" viewBox="0 0 234 36" preserveAspectRatio="none" aria-label="Histórico do nível do microfone"><path d="M0 10H234 M0 21H234 M0 32H234" stroke="currentColor" opacity=".12"/><polyline fill="none" stroke="currentColor" strokeWidth="1.6" points={points}/></svg>
        <div className="frequency">{mic.map((v,i)=><i key={i} style={{height:(micState==='Ativo'?Math.max(2,v/8):2)+'px'}}/>)}</div><small>Espectro de áudio</small>
        <header className="module-title second"><Cpu/> Núcleo de serviços</header>
        <dl className="service-list">{[['Servidor local',connected?'Online':'Offline',connected],['Núcleo de IA',connected ? aiStatus : 'Offline', service?.sessao],['Microfone',micState,micState==='Ativo'],['Reconhecimento de voz',state(listen,'Escutando',aiStatus==='Configurar Gemini'?'Requer Gemini':service?.captura?'Silenciado':'Em espera'),listen]].map(([label,value,on])=><div key={label}><dt>{label}</dt><dd className={on?'on':''} data-state={value}><i/>{value}</dd></div>)}</dl></>;
}
