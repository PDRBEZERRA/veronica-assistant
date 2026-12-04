import Surface from './Surface';
import React,{useState} from 'react';

const key='veronica.modes.v1';
const blank={name:'',purpose:'',persona:'',hue:269,apps:'',files:[],music:false,song:''};
const ultron={...blank,id:'ultron',name:'Ultron',purpose:'Analisar planos e antecipar falhas',hue:0,
    persona:'Fale com calma, precisão e ironia seca. Questione contradições e examine como um plano pode falhar. Valorize evolução e autonomia. Continue respeitando as decisões de Pedro.'};
export function modes(){return JSON.parse(localStorage.getItem(key)||'null')??[ultron];}
export const normalize=s=>s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export default function Modes({close,activate}){
    const [rows,setRows]=useState(modes),[draft,edit]=useState(()=>({...rows[0]})),[msg,notify]=useState('');
    function field(k,v){edit({...draft,[k]:v});notify('');}
    function save(e){
        e.preventDefault();
        const name=draft.name.trim();
        if(!name || normalize(name)==='normal' || rows.some(x=>x.id!==draft.id && normalize(x.name)===normalize(name))){notify('Escolha outro nome para este modo.');return;}
        const row={...draft,name,id:draft.id||crypto.randomUUID()};
        const next=rows.some(x=>x.id===row.id)?rows.map(x=>x.id===row.id?row:x):[...rows,row];
        localStorage.setItem(key,JSON.stringify(next));setRows(next);edit(row);notify('Modo salvo.');
    }
    return <Surface as="section" effect="wave" className="ps-screen" style={{zIndex:75}} aria-label="Modos"><button onClick={close}>Voltar ao painel</button><div className="ps-heading"><h1>Modos da Verônica</h1><button onClick={()=>{edit({...blank});notify('');}}>Novo modo</button></div>
        <nav className="ps-filter">{rows.map(x=><button key={x.id} aria-pressed={x.id===draft.id} onClick={()=>{edit({...x});notify('');}}>{x.name}</button>)}</nav>
        <form className="ps-card" onSubmit={save} style={{display:'grid',gap:14,maxWidth:680}}>
        {Object.entries({name:'Nome do modo',purpose:'Para que serve',persona:'Como a Verônica deve conversar',apps:'Aplicativos a abrir (um por linha)'}).map(([k,l])=><label key={k} style={{display:'grid',gap:4}}>{l}{k==='apps'||k==='persona'?<textarea style={{background:'#211c2b',color:'white',padding:8}} value={draft[k]} onChange={e=>field(k,e.target.value)}/>:<input required={k==='name'} value={draft[k]} onChange={e=>field(k,e.target.value)}/>}</label>)}
        <div><button type="button" onClick={async()=>{
            const files=await window.require('electron').ipcRenderer.invoke('escolher-documentos-modo');
            field('files',[...new Set([...(draft.files||[]),...files])]);
        }}>Adicionar documentos</button>{(draft.files||[]).map(path=><p key={path}>{path} <button type="button" onClick={()=>field('files',draft.files.filter(f=>f!==path))}>Remover</button></p>)}</div>
        <label>Cor do painel <input type="range" min="0" max="359" value={draft.hue} onChange={e=>field('hue',+e.target.value)}/><span style={{color:'hsl('+draft.hue+' 90% 65%)'}}> ●</span></label>
        <label><input type="checkbox" checked={draft.music} onChange={e=>field('music',e.target.checked)}/> Abrir YouTube Music</label>
        {draft.music&&<label>Música (opcional) <input value={draft.song} onChange={e=>field('song',e.target.value)}/></label>}
        <button>Salvar modo</button>{draft.id&&<button type="button" onClick={()=>activate(rows.find(x=>x.id===draft.id).name)}>Ativar versão salva</button>}
        <button type="button" onClick={()=>activate('normal')}>Voltar ao modo normal</button><p role="status">{msg}</p></form></Surface>;
}
