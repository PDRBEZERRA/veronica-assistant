import React,{forwardRef,useImperativeHandle,useRef,useState} from 'react';
import {props} from '../holoCatalog';
import {palmsCommand,menuPinch} from '../holoGestures';

export default forwardRef(function HoloMenu({onSelect,throwEnabled,onThrow,onCenter,hasModel},ref){
    const [view,setView]=useState(''),[recent,setRecent]=useState(()=>{
        try{const files=JSON.parse(localStorage.getItem('veronica.holo.recent')||'[]');
            return files.map(file=>props.find(p=>p.file===file)).filter(Boolean);
        }catch{return [];}
    });
    const [error,setError]=useState('');
    const root=useRef(null),cursor=useRef(null),hover=useRef(null),gesture=useRef({});
    function navigate(value){setView(value);setError('');gesture.current.first=null;}
    async function select(p){
        try{
            await onSelect(p);
            const updated=[p,...recent.filter(item=>item!==p)];
            setRecent(updated);localStorage.setItem('veronica.holo.recent',JSON.stringify(updated.map(item=>item.file)));
            navigate('');
        }catch(e){setError(e.message);}
    }
    useImperativeHandle(ref,()=>({frame(hands,aspect,flipped,holding,now){
        const s=gesture.current;
        if(!holding && palmsCommand(s,hands,aspect,now)){navigate(view?'':'home');return true;}
        let target=null, hand=hands[0];
        if(hands.length===2 && s.wrist){
            const dist=h=>Math.hypot((h[0].x-s.wrist.x)*aspect,h[0].y-s.wrist.y);
            if(dist(hands[1])<dist(hand))hand=hands[1];
        }
        s.wrist=hand?.[0];
        const pointer=cursor.current;
        if(!pointer || !root.current)return false;
        pointer.hidden=!view||!hand||holding;
        if(!pointer.hidden){
            const box=root.current.getBoundingClientRect();
            const x=(flipped?1-hand[8].x:hand[8].x)*box.width,y=hand[8].y*box.height;
            pointer.style.left=x+'px';pointer.style.top=y+'px';
            const hit=document.elementFromPoint(box.left+x,box.top+y)?.closest('[data-holo-choice]');
            if(hit && !hit.disabled && root.current.contains(hit))target=hit;
        }
        const tap=menuPinch(s,hand,aspect,target,now);
        if(hover.current!==target)hover.current?.removeAttribute('data-aim');
        hover.current=target;
        if(target)target.dataset.aim=tap.armed===target?'armed':'hover';
        tap.action?.click();
        return !holding && tap.capture;
    }}));
    const button=(label,action,extra={})=><button type="button" key={label} data-holo-choice="" onClick={action} {...extra}>{label}</button>;
    const items=view==='recent'?recent:props;
    return <div className="holo-menu" ref={root}>
        <span className="holo-pointer" hidden ref={cursor}/>
        {!view ? button('Catálogo',()=>navigate('home'),{className:'holo-launch'}) :
        <nav aria-label="Menu holográfico">
            {view==='home'?<>
                {button('Biblioteca',()=>navigate('recent'))}
                {button('Objetos 3D',()=>navigate('objects'))}
                {button('Ferramentas',()=>navigate('tools'))}
            </>:<>
                <strong>{{recent:'Biblioteca · Recentes',objects:'Objetos 3D',tools:'Ferramentas'}[view]}</strong>
                {view==='tools'?<>
                    {button('Arremesso · '+(throwEnabled?'ligado':'desligado'),onThrow,{'aria-pressed':throwEnabled})}
                    {button('Centralizar objeto',onCenter,{disabled:!hasModel})}
                </>:items.length?items.map(p=>button(p.name,()=>select(p))):<small>Os objetos usados aparecem aqui.</small>}
                {button('Voltar',()=>navigate('home'))}
            </>}
            {button('Fechar menu',()=>navigate(''))}
        </nav>}
        {error&&<span role="alert">{error}</span>}
    </div>;
});

