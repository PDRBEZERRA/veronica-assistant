import Surface, { AnimatePresence } from './Surface';
import React,{useEffect,useState} from 'react';
import {Activity, ArrowLeft, CalendarDays, ExternalLink, Moon, Sunrise, Timer, Coffee, BedDouble, BatteryCharging, Newspaper, Plus, Radio, X} from 'lucide-react';
import {agenda, dayKey, duration, exportCalendar, googleCalendar, moveDay, personalAction, saveAgenda, syncCalendar, todayNews} from '../personal';
import '../personal.css';

const screens=[['hud','Central de comando',Radio],['sono','Monitoramento',Activity],['agenda','Agenda e lembretes',CalendarDays],['noticias','Radar de notícias',Newspaper]];
const fmt=d=>new Date(d+'T12:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'short'});
const elapsed=n=>n==null?'—':Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'min';
const sleepSeries = {
    sono: {label: 'Sono', title: 'Duração por noite'},
    descansos: {label: 'Descansos', title: 'Pausas de descanso por dia'},
    cochilos: {label: 'Cochilos', title: 'Cochilos por dia'}
};

function SleepView({data,date,setDate}){
    const row=data.sleep[date]||{},[edit,setEdit]=useState(false),[error,setError]=useState('');
    const days=Array.from({length:14},(_,i)=>moveDay(dayKey(),i-13));
    const [metric,setMetric]=useState('sono');
    const value=d=>metric==='sono'?duration(data.sleep[d]):data.sleep[d]?.[metric]??null;
    const max=Math.max(metric==='sono'?480:1,...days.map(d=>value(d)||0));
    const graphLabel=n=>metric==='sono'?elapsed(n):n+' '+metric;

    function save(e){
        e.preventDefault();const f=Object.fromEntries(new FormData(e.target));const patch={data:date};
        for(const k of ['dormiu','acordou','cochilos','descansos','minutos','descansado']){
            if(f[k]!=='')patch[k]=k==='descansado'?f[k]==='sim':['minutos','cochilos','descansos'].includes(k)?Number(f[k]):f[k];
        }
        try{personalAction('registrar_sono',patch);setEdit(false);setError('');}catch(e){setError(e.message);}
    }
    return <><div className="ps-heading"><div><small>MONITORAMENTO PESSOAL</small><h1>Diário de sono</h1><p>Horários e descanso que você relatou à Veronica.</p></div><button onClick={()=>setEdit(!edit)}><Plus size={16}/> Registrar</button></div>
        <label className="ps-date">Dia ao acordar <input type="date" value={date} max={dayKey()} onChange={e=>e.target.value&&setDate(e.target.value)}/></label>
        <div className="ps-metrics">{[
            ['sono', 'Intervalo de sono', elapsed(duration(row)), Timer],
            ['dormiu', 'Dormiu às', row.dormiu, Moon],
            ['acordou', 'Acordou às', row.acordou, Sunrise],
            ['cochilos', 'Cochilos', row.cochilos, BedDouble],
            ['descansos', 'Pausas de descanso', row.descansos ?? (row.descansou ? 'Sim' : '—'), Coffee],
            ['recuperacao', 'Acordou descansado', row.descansado == null ? '—' : row.descansado ? 'Sim' : 'Não', BatteryCharging]
        ].map(([id, label, value, Icon]) => <article key={id} data-metric={id}>
            <span className="ps-metric-icon"><Icon size={18} aria-hidden="true"/></span>
            <small>{label}</small><strong>{value ?? '—'}</strong>
        </article>)}</div>
        <AnimatePresence>{edit &&<Surface as="form" key={date} className="ps-form" onSubmit={save}>{[['dormiu','Dormiu às','time'],['acordou','Acordou às','time'],['minutos','Sono relatado (min)','number'],['cochilos','Cochilos no dia','number'],['descansos','Pausas de descanso','number']].map(([k,l,type])=><label key={k}>{l}<input name={k} type={type} min={type==='number'?'0':undefined} max={k==='minutos'?1440:['cochilos','descansos'].includes(k)?99:undefined} defaultValue={row[k]??''}/></label>)}<label>Acordou descansado?<select name="descansado" defaultValue={row.descansado==null?'':row.descansado?'sim':'nao'}><option value="">Sem relato</option><option value="sim">Sim</option><option value="nao">Não</option></select></label><button>Salvar registro</button>{error&&<p role="alert">{error}</p>}</Surface>}</AnimatePresence>
        <section className="ps-card ps-history" data-metric={metric}>
            <header>
                <div><small>ÚLTIMOS 14 DIAS</small><h2>{sleepSeries[metric].title}</h2></div>
                <div className="ps-series">
                    {Object.entries(sleepSeries).map(([id, series]) => (
                        <button key={id} data-metric={id} aria-pressed={metric === id} onClick={() => setMetric(id)}>
                            {series.label}
                        </button>
                    ))}
                </div>
            </header>
            <div className="ps-chart" aria-label={sleepSeries[metric].title + ' em 14 dias'}>{days.map(d=>{
            const n=value(d);return <button key={d} aria-label={fmt(d)+' · '+(n==null?'Sem dados':graphLabel(n))} title={fmt(d)+' · '+(n==null?'Sem dados':graphLabel(n))} onClick={()=>setDate(d)} aria-pressed={date===d}><span>{n!=null&&<i style={{height:Math.max(1,n/max*100)+'%'}}/>}</span><em>{d.slice(-2)}</em></button>;
        })}</div><p>{metric==='sono'?'Duração relatada ou intervalo entre dormir e acordar.':'Quantidade relatada por dia.'} Dias em branco aguardam um relato.</p></section>
    </>;
}
function AgendaView({data,range,setRange,date,setDate,draftReminder,clearDraft}){
    const [form,show]=useState(Boolean(draftReminder)),[feedback,setFeedback]=useState('');
    const [link,setLink]=useState(null),[connecting,setConnecting]=useState(false),[saving,setSaving]=useState(false);
    const electron=window.require('electron');
    useEffect(()=>{if(draftReminder)show(true)},[draftReminder]);
    useEffect(()=>{
        let active=true;
        const refresh=()=>electron.ipcRenderer.invoke('calendar-status').then(status=>{
            if(active)setLink(status);
        }).catch(()=>{if(active)setLink({error:'Não foi possível verificar a conexão.'});});
        refresh();
        window.addEventListener('personal-updated',refresh);
        return ()=>{active=false;window.removeEventListener('personal-updated',refresh);};
    },[electron.ipcRenderer]);
    async function connect(){
        setConnecting(true);setFeedback('');
        try{
            const result=await electron.ipcRenderer.invoke(link?.connected?'calendar-disconnect':'calendar-connect');
            if(result.error)setFeedback(result.error);
            else if(!result.cancelled)setLink(result);
        }catch{setFeedback('Não foi possível alterar a conexão com o Google Agenda.');}
        finally{setConnecting(false);}
    }
    async function save(e){
        e.preventDefault();
        const f=Object.fromEntries(new FormData(e.target));
        if(f.tipo==='criar_lembrete'&&!f.hora){setFeedback('Informe o horário do lembrete antes de salvar.');return;}
        setSaving(true);
        try{
            const result=await saveAgenda(f.tipo,f);
            setDate(f.data);clearDraft();show(false);setFeedback(result.mensagem);
        }catch(err){setFeedback(err.message);}
        finally{setSaving(false);}
    }
    const items=agenda(data,range,date);
    return <><div className="ps-heading"><div><small>PLANEJAMENTO PESSOAL</small><h1>Agenda e lembretes</h1></div><button onClick={()=>show(!form)}><Plus size={16}/> Adicionar</button></div>
        <section className="ps-card"><header><h2>Google Agenda</h2><button type="button" onClick={connect} disabled={!link || connecting}>{connecting?'Aguarde…':link?.connected?'Desconectar':'Conectar Google Agenda'}</button></header>
            <p>{connecting?'Conclua a autorização no navegador.':link?.error || (link?.connected?'Conta conectada. Os próximos compromissos e lembretes serão enviados à agenda principal.':'Conecte a conta que você usa no celular para salvar compromissos por voz.')}</p>
            {!link?.connected&&<details><summary>Como conectar minha conta</summary>
                <ol><li>No seu projeto do Google Cloud, ative a <button onClick={()=>electron.shell.openExternal('https://console.cloud.google.com/apis/library/calendar-json.googleapis.com')}>Google Calendar API</button>.</li>
                <li>Configure a tela de consentimento. Se o projeto estiver em teste, adicione seu e-mail em Público → Usuários de teste.</li>
                <li>Em <button onClick={()=>electron.shell.openExternal('https://console.cloud.google.com/auth/clients')}>Clientes OAuth</button>, crie um cliente do tipo “App para computador” e baixe o JSON.</li>
                <li>Clique em “Conectar Google Agenda”, escolha o arquivo e autorize a conta no navegador.</li></ol>
            </details>}
        </section>
        {feedback&&<p role="status">{feedback}</p>}
        <div className="ps-filter"><label className="ps-date">Data <input type="date" value={date} onChange={e=>e.target.value&&setDate(e.target.value)}/></label><div>{[['dia','Dia'],['semana','Semana'],['mes','Mês']].map(([k,l])=><button key={k} aria-pressed={range===k} onClick={()=>setRange(k)}>{l}</button>)}</div></div>
        <AnimatePresence>{form&&<Surface as="form" key={draftReminder?JSON.stringify(draftReminder):"manual"} className="ps-form" onSubmit={save}><label>Tipo<select name="tipo" defaultValue={draftReminder?"criar_lembrete":"criar_compromisso"}><option value="criar_compromisso">Compromisso</option><option value="criar_lembrete">Lembrete</option></select></label><label>Assunto<input required name="titulo" defaultValue={draftReminder?.titulo} maxLength="300"/></label><label>Data<input required name="data" type="date" defaultValue={date}/></label><label>Hora (opcional para compromissos)<input name="hora" type="time" defaultValue={draftReminder?.hora}/></label><button disabled={saving}>{saving?'Salvando…':'Salvar'}</button></Surface>}</AnimatePresence>
        <section className="ps-card"><header><h2>{items.length} {items.length===1?'item no período':'itens no período'}</h2><CalendarDays/></header>
        {!items.length&&<p>Sua agenda está livre neste período.</p>}{items.map(e=>{
            const status=link?.connected && link.profile===e.google?.profile && e.google?.status;
            return <div className="ps-event" data-kind={e.tipo} key={e.id}><time>{fmt(e.data)} · {e.hora || 'Dia inteiro'}</time><div><small>{e.tipo}</small><b>{e.titulo}</b></div>
                {status==='saved'?<small>Salvo no Google</small>:status==='pending'?<small>Envio pendente</small>:link?.connected?
                    <button onClick={()=>syncCalendar(e,link).then(r=>setFeedback(r.mensagem)).catch(err=>setFeedback(err.message))}>Enviar ao Google</button>:
                    <button onClick={()=>googleCalendar(e)}>Abrir no Google Agenda <ExternalLink size={13}/></button>}
                <button onClick={()=>exportCalendar(e)}>Baixar .ics</button></div>;
        })}</section>
        <p className="ps-help">Os lembretes locais tocam com a Verônica aberta. No celular, os avisos seguem as configurações do Google Agenda.</p></>;
}
function NewsView(){
    const [items,setItems]=useState(null),[err,setErr]=useState(false),[attempt,retry]=useState(0);
    useEffect(()=>{let active=true;setErr(false);todayNews().then(rows=>{if(active)setItems(rows)}).catch(()=>{if(active)setErr(true)});return()=>{active=false}},[attempt]);
    return <><div className="ps-heading"><div><small>INFORMAÇÃO</small><h1>Radar de notícias</h1><p>Destaques publicados hoje no feed brasileiro do Google Notícias.</p></div></div><section className="ps-card">{err?<><p>Não foi possível consultar o feed.</p><button onClick={()=>retry(attempt+1)}>Tentar novamente</button></>:!items?<p>Buscando manchetes…</p>:!items.length?<p>Ainda não há manchetes de hoje no feed.</p>:items.map(n=><button className="ps-news" key={n.url} onClick={()=>window.require('electron').ipcRenderer.send('abrir-noticia',n.url)}><small>{n.fonte} · {n.hora}</small><b>{n.titulo}</b><ExternalLink size={15}/></button>)}</section></>;
}
export default function PersonalScreens({view,go,menu,setMenu,range,setRange,date,setDate,input,setInput,send,lastMessage,draftReminder,clearDraft}){
    const [data,setData]=useState(()=>personalAction('snapshot'));
    useEffect(()=>{const refresh=()=>setData(personalAction('snapshot'));window.addEventListener('personal-updated',refresh);return()=>window.removeEventListener('personal-updated',refresh)},[]);
    useEffect(()=>{const close=e=>{if(e.key==='Escape'){if(menu)setMenu(false);else go('hud')}};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[go,menu,setMenu]);
    return <><AnimatePresence mode="wait">{view!=='hud'&&<Surface key={view} as="section" effect="wave" className="ps-screen" data-view={view}><button className="ps-back" onClick={()=>go('hud')}><ArrowLeft size={14}/> Central de comando</button>{view==='sono'?<SleepView {...{data,date,setDate}}/>:view==='agenda'?<AgendaView {...{data,range,setRange,date,setDate,draftReminder,clearDraft}}/>:<NewsView/>}<div className="ps-command">{lastMessage && <p aria-live="polite"><b>{({User:'Você',ADA:'Veronica'})[lastMessage.sender] || lastMessage.sender}</b> · {lastMessage.text}</p>}<form onSubmit={e=>{e.preventDefault();send({key:'Enter'})}}><input aria-label="Conversar com Veronica" placeholder="Converse com Veronica…" value={input} onChange={e=>setInput(e.target.value)}/><button disabled={!input.trim()}>Enviar</button></form></div></Surface>}</AnimatePresence>
        <AnimatePresence>{menu&&<Surface as="button" key="scrim" className="ps-scrim" aria-label="Fechar menu de telas" onClick={()=>setMenu(false)}/>}
        {menu&&<Surface as="nav" effect="drawer" key="menu" className="ps-drawer"><header>Telas<button aria-label="Fechar menu" onClick={()=>setMenu(false)}><X size={16}/></button></header>{screens.map(([id,label,Icon])=><button key={id} data-view={id} aria-pressed={view===id} onClick={()=>{go(id);setMenu(false)}}><Icon size={17}/>{label}</button>)}</Surface>}</AnimatePresence></>;
}
