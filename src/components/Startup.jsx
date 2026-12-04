import Surface, { AnimatePresence } from './Surface';
import React, {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {motion,useIsPresent,useReducedMotion} from 'framer-motion';
import {Activity,BrainCircuit,CalendarDays,Check,ChevronRight,CloudSun,Cpu,Landmark,Mail,ScanLine,Volume2,VolumeX,X} from 'lucide-react';
import Visualizer from './Visualizer';
import AuthLock from './AuthLock';
import {accents,collectBriefing,titles} from '../briefing';
import {cue,speakLine,prepareLine} from '../briefAudio';
import '../briefing.css';

const icons=[CloudSun,CalendarDays,Mail,Cpu,BrainCircuit,Landmark,Activity];
const ipc=window.require('electron').ipcRenderer;

function BriefCard({data,i,mini,open,activeRow=-1}) {
    const Icon=icons[i];
    return <article data-card={i} style={{'--accent':accents[i]}} className={'brief-card '+(mini?'mini':'featured')} aria-label={titles[i]}>
        <header><span className="brief-icon"><Icon size={19}/></span><div><small>{titles[i]}</small><h2>{data.title}</h2></div></header>
        {!mini && <div className="brief-body">
            {data.image && <img src={data.image} referrerPolicy="no-referrer" alt="" onError={e=>{e.currentTarget.hidden=true;}}/>}
            {data.excerpt && <p>{data.excerpt}</p>}
            {data.value && <strong className="brief-number">{data.value}</strong>}
            {!!data.metrics?.length && <dl>{data.metrics.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
            {!!data.rows.length && <ul>{(i===2?data.rows:data.rows.slice(0,4)).map(([k,v],j)=><li key={j} data-reading={j===activeRow}><small>{k}</small><span>{v}</span></li>)}</ul>}
            {!data.value && !data.rows.length && !data.metrics?.length && i!==3 && i!==4 && i!==5 && <p>{data.speech}</p>}
        </div>}
        {mini && <div className="brief-preview">
            {data.image && <img referrerPolicy="no-referrer" alt="" src={data.image} onError={e=>{e.currentTarget.hidden=true;}}/>}
            {data.value && <strong>{data.value}</strong>}
            {data.metrics?.length>0 && <p>{data.metrics.slice(0,3).map(([k,v])=>k+' '+v).join(' · ')}</p>}
            {data.rows.slice(0,2).map(([k,v],j)=><p key={j}>{k} · {v}</p>)}
            {!data.metrics?.length && !data.rows.length && <p>{data.excerpt||(!data.image && data.speech)}</p>}
        </div>}
        <footer>{data.source}{data.stamp && ' · '+data.stamp}</footer>
        {mini && <button className="brief-reopen" aria-label={'Rever '+titles[i]} onClick={open}/>}
    </article>;
}

function Panorama({socket,prefs,finish,muted,toggleMute,report}) {
    const [cards,setCards]=useState(null),[ready,setReady]=useState([]),[index,setIndex]=useState(0),[seen,setSeen]=useState(0);
    const [activeRow,setActiveRow]=useState(-1);
    const reduce=useReducedMotion();
    const visible=useIsPresent();
    const job=useRef(null), clipCache=useRef(new Map()), mutedRef=useRef(false);
    const focus=useRef(null), tray=useRef(null), flight=useRef(null), cleanup=useRef(null);
    mutedRef.current=muted;
    const prepare=useCallback((i,card,row=0)=>{
        const key=i+'.'+row;
        const mail=i===2 && card.rows.length>0;
        const text=mail?(row===0?'E-mails importantes. ':'')+card.rows[row][1]+', de '+card.rows[row][0]+'.':titles[i]+'. '+card.speech;
        if(!clipCache.current.has(key)){
            const request=prepareLine(socket,text);
            clipCache.current.set(key,request);
            request.ready.then(audio=>{if(!audio)clipCache.current.delete(key);});
        }
        return clipCache.current.get(key);
    },[socket]);
    function changeCard(target){
        cleanup.current?.();
        const node=focus.current?.querySelector('.featured');
        if(node){
            flight.current={clone:node.cloneNode(true),from:node.getBoundingClientRect(),id:node.dataset.card};
        }
        setIndex(target);
    }
    const changeRef=useRef(changeCard);
    changeRef.current=changeCard;
    useLayoutEffect(()=>{
        const outgoing=flight.current;
        flight.current=null;
        const target=outgoing && tray.current?.querySelector('[data-card="'+outgoing.id+'"]');
        if(!target)return;
        const rail=tray.current;
        const tile=target.getBoundingClientRect(), viewport=rail.getBoundingClientRect();
        if(tile.right>viewport.right)rail.scrollLeft+=tile.right-viewport.right+6;
        if(tile.left<viewport.left)rail.scrollLeft-=viewport.left-tile.left+6;
        const to=target.getBoundingClientRect(), {clone,from}=outgoing;
        clone.setAttribute('aria-hidden','true');
        Object.assign(clone.style,{position:'fixed',inset:'auto',left:from.left+'px',top:from.top+'px',width:from.width+'px',height:from.height+'px',margin:'0',zIndex:8,pointerEvents:'none',transformOrigin:'top left',animation:'none'});
        rail.closest('.brief-hud-overlay').appendChild(clone);
        const timing={duration:reduce?420:650,easing:'cubic-bezier(.22,.75,.22,1)'};
        const travel=clone.animate([{transform:'none',opacity:1},{transform:'translate('+(to.left-from.left)+'px,'+(to.top-from.top)+'px) scale('+to.width/from.width+','+to.height/from.height+')',opacity:0.15}],timing);
        const reveal=target.animate([{opacity:0},{opacity:0,offset:.55},{opacity:1}],timing);
        function clear(){travel.onfinish=null;travel.cancel();reveal.cancel();clone.remove();cleanup.current=null;}
        cleanup.current=clear;travel.onfinish=clear;
        return clear;
    },[index,reduce]);
    useEffect(()=>{
        let active=true;
        if (!job.current) {
            const completed=new Set();
            const jobState={completed,notify:null};
            jobState.promise=Promise.all([collectBriefing(socket,prefs,(i,card)=>{
                if(i===0 && jobState.notify && !mutedRef.current)prepare(i,card);
                completed.add(i);jobState.notify?.([...completed]);
            }),new Promise(r=>setTimeout(r,1100))]).then(([data])=>data);
            job.current=jobState;
        }
        const task=job.current;task.notify=setReady;setReady([...task.completed]);
        task.promise.then(data=>{if(active)setCards(data);});
        return ()=>{active=false;task.notify=null;};
    },[socket,prefs,prepare]);
    const next=useCallback(()=>{
        if(index+1>=cards.length)finish();
        else changeRef.current(index+1);
    },[index,cards,finish]);
    useEffect(()=>{
        if(!cards || !visible)return;
        setSeen(n=>Math.max(n,index));
        setActiveRow(-1);
        const control=new AbortController();
        if(muted){
            const timer=setTimeout(next,5400);
            return ()=>clearTimeout(timer);
        }
        async function narrate(){
            try{
                try{cue();}catch{}
                const card=cards[index],mail=index===2&&card.rows.length>0;
                const count=mail?card.rows.length:1;
                for(let row=0;row<count&&!control.signal.aborted;row++){
                    const current=prepare(index,card,row);
                    if(row+1<count)prepare(index,card,row+1);
                    else if(cards[index+1])prepare(index+1,cards[index+1]);
                    let highlighted=false;
                    await current.play(control.signal,level=>{
                        if(control.signal.aborted)return;
                        report(level);
                        if(mail && level>.012 && !highlighted){highlighted=true;setActiveRow(row);}
                    });
                }
            }catch(error){
                console.warn('Narração do cartão interrompida.',error);
            }finally{
                if(!control.signal.aborted)next();
            }
        }
        narrate();
        return ()=>{control.abort();report(0);};
    },[cards,index,muted,next,prepare,report,visible]);
    useEffect(()=>{
        if(activeRow<0)return;
        const body=focus.current?.querySelector('.brief-body');
        const row=body?.querySelector('[data-reading=true]');
        if(!row)return;
        const diff=row.getBoundingClientRect().bottom-body.getBoundingClientRect().bottom;
        if(diff>0)body.scrollBy({top:diff+4,behavior:reduce?'instant':'smooth'});
    },[activeRow,reduce]);
    const pending=titles.findIndex((_,i)=>!ready.includes(i));
    return <motion.section className="brief-presentation" initial={{opacity:0}} animate={{opacity:1}} transition={{delay:reduce ? .14 : .24,duration:reduce ? .2 : .45}}>
        {!cards ? <div className="brief-scan" role="status"><ScanLine size={24}/><p className="brief-kicker">Panorama pessoal</p><h1>{pending<0?'Panorama pronto':['Consultando o clima','Conferindo a agenda','Verificando os e-mails','Consultando tecnologia','Consultando inteligência artificial','Consultando política','Lendo o diário de saúde'][pending]}</h1>
            <div className="brief-source-list">{titles.map((v,i)=><span key={v} className={ready.includes(i)?'done':i===pending?'current':''}>{ready.includes(i)?<Check size={12}/>:<i/>}{v}</span>)}</div>
            <progress value={ready.length} max={7}/></div> :
        <><div ref={focus} className="brief-focus" aria-live="polite">{<BriefCard data={cards[index]} i={index} key={index} activeRow={activeRow}/>}</div>
        <div ref={tray} className="brief-tray" aria-label="Assuntos apresentados">{cards.map((c,i)=>i<=seen && i!==index ?
            <BriefCard key={i} data={c} i={i} mini open={()=>changeCard(i)}/> : null)}</div></>}
        <div className="brief-navigation"><button onClick={toggleMute} aria-label={muted?'Ativar narração':'Silenciar narração'}>{muted?<VolumeX/>:<Volume2/>}</button>
            {cards && index+1<cards.length && <button onClick={next}>Pular assunto <ChevronRight size={15}/></button>}
            <button onClick={finish}>Encerrar resumo</button></div>
    </motion.section>;
}

export default function Startup({socket,children}) {
    const [state,setState]=useState({phase:'waiting'}),[frame,setFrame]=useState(null),[finished,setFinished]=useState(false),[present,setPresent]=useState(false);
    const [prefs]=useState(()=>{try{return JSON.parse(localStorage.getItem('veronica.hud.v1'))||{};}catch{return {};}});
    const [muted,setMuted]=useState(false),[speaking,setSpeaking]=useState(false);
    const silent=useRef(false),playback=useRef({speaking:false,intensity:0}),lastScan=useRef(-Infinity),lastSound=useRef(-Infinity);
    const report=useCallback(level=>{
        const now=performance.now();
        if(level>.012)lastSound.current=now;
        const active=level>0 && now-lastSound.current<160;
        if(playback.current.speaking!==active)setSpeaking(active);
        playback.current={speaking:active,intensity:level};
    },[]);
    const effect=useRef(null);
    function toggleMute(){
        silent.current=!silent.current;setMuted(silent.current);
        if(silent.current){effect.current?.();reply.current?.abort();report(0);}
    }
    const version=useRef(0), reply=useRef(null),phase=useRef('waiting'),unlocked=useRef(false);
    const apply=useCallback(s=>{
        if(!s?.phase)return;
        if(s.phase==='verified'||s.phase==='off')unlocked.current=true;
        // A brief Socket.IO reconnect should not send an already-unlocked user
        // back through the greeting and face scan. The reconnect still starts
        // server-side verification for the new socket; only its interim UI
        // states are kept behind the current dashboard.
        if(unlocked.current&&!['verified','off'].includes(s.phase))return;
        if(s.phase!==phase.current){
            if(s.phase!=='face')effect.current?.();
            if(s.phase==='reply'){
                lastScan.current=performance.now();
                if(!silent.current)effect.current=cue('greeting');
            }
            if(s.phase==='verified' && !silent.current)effect.current=cue('verified');
            if(s.phase!=='face' && s.phase!=='reply')reply.current?.abort();
        }
        phase.current=s.phase;setState(s);
        if(s.phase!=='face' && s.phase!=='verified')setFrame(null);
        if(s.phase!=='verified'){setPresent(false);setFinished(false);}
    },[]);
    const begin=useCallback(async(greeting)=>{
        const attempt=++version.current;
        if (!socket.connected){apply({phase:'offline'});socket.connect();return;}
        try {
            const data=await socket.timeout(8000).emitWithAck('start_welcome',{retry:true,greeting});
            if(attempt===version.current)apply(data);
        }catch{if(attempt===version.current)apply({phase:'offline'});}
    },[socket,apply]);
    useEffect(()=>{
        const update=s=>{version.current++;apply(s);};
        const connected=()=>begin();
        const offline=async()=>{
            const attempt=++version.current;
            reply.current?.abort();
            if(phase.current==='off')return;
            const wasStarting=['waiting','offline'].includes(phase.current);
            apply({phase:'offline'});
            if(wasStarting && await ipc.invoke('panorama-acesso-offline').catch(()=>false) &&
                attempt===version.current && !socket.connected)apply({phase:'off'});
        };
        const camera=s=>{
            if(phase.current!=='face' || !s?.image)return;
            setFrame('data:image/jpeg;base64,'+s.image);
            const now=performance.now();
            if(!silent.current && now-lastScan.current>1450){lastScan.current=now;effect.current=cue('scan');}
        };
        const speak=async({text,audio},ack)=>{
            if(!['reply','face'].includes(phase.current)){ack?.({done:true});return;}
            reply.current?.abort();const controller=new AbortController();reply.current=controller;
            try{if(!silent.current)await speakLine(text,audio,controller.signal,report);}finally{if(reply.current===controller)report(0);ack?.({done:true});}
        };
        socket.on('connect',connected);socket.on('connect_error',offline);socket.on('disconnect',offline);socket.on('welcome_changed',connected);
        socket.on('welcome_state',update);socket.on('auth_frame',camera);socket.on('welcome_reply',speak);
        if(socket.connected)connected();
        return ()=>{version.current++;effect.current?.();reply.current?.abort();socket.off('connect',connected);socket.off('connect_error',offline);socket.off('disconnect',offline);socket.off('welcome_changed',connected);
            socket.off('welcome_state',update);socket.off('auth_frame',camera);socket.off('welcome_reply',speak);};
    },[socket,begin,apply,report]);
    useEffect(()=>{
        if(state.phase==='verified'){reply.current?.abort();const t=setTimeout(()=>{setPresent(true);setFrame(null);},560);return ()=>clearTimeout(t);}
    },[state.phase]);
    const finish=useCallback(()=>setFinished(true),[]);
    if(state.phase==='off' || (state.phase==='verified' && present)){
        const briefingActive=state.phase==='verified' && !finished;
        return <>
            {typeof children==='function' ? children({briefingActive,briefPlayback:playback,briefSpeaking:speaking}) : children}
            <AnimatePresence>{briefingActive && <Surface as="aside" className="brief-hud-overlay" aria-label="Panorama pessoal">
                <Panorama socket={socket} prefs={prefs} finish={finish} muted={muted} toggleMute={toggleMute} report={report}/>
            </Surface>}</AnimatePresence>
        </>;
    }
    return <main className="brief-shell">
        <header className="brief-titlebar"><b>VERONICA</b><span>Acesso pessoal</span><button className="welcome-mute" onClick={toggleMute} aria-label={muted?'Ativar sons da abertura':'Silenciar abertura'}>{muted?<VolumeX size={17}/>:<Volume2 size={17}/>}</button><button aria-label="Fechar Verônica" onClick={()=>ipc.send('window-close')}><X size={17}/></button></header>
        <div className="brief-orbit" aria-hidden="true"><Visualizer hue={prefs.hue??269} width={650} height={650} playback={playback}/></div>
        <div className="brief-speaking" data-active={speaking} aria-hidden={!speaking}>Falando</div>
        <AuthLock state={state} frame={frame} retry={begin}/>
    </main>;
}
