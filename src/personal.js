const storageKey = 'veronica.personal.v1';
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export const dayKey = (d=new Date()) => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
export function moveDay(key, n) {
    const d = new Date(key+'T12:00:00');
    d.setDate(d.getDate()+n);
    return dayKey(d);
}
export function parseReminderDraft(text, priorText='', today=dayKey()){
    const trigger=text.match(/(?:me lembre|me lembra|lembre-me)/i);
    if(!trigger)return {titulo:'',data:today,hora:''};
    const body=text.slice(trigger.index+trigger[0].length);
    const normalized=body.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const data=/\bamanha\b/.test(normalized)?moveDay(today,1):today;
    const clock=normalized.match(/\bas\s+(\d{1,2})(?:[:h](\d{2})?)?(?![:\d])/);
    const hour=clock?Number(clock[1]):NaN,minute=clock?.[2]?Number(clock[2]):0;
    const hora=Number.isInteger(hour)&&hour>=0&&hour<24&&minute<60
        ?String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0'):'';
    const titulo=normalized.includes('disso')?priorText.trim():body
        .replace(/(^|[\s,])(?:hoje|amanhã|amanha)(?=$|[\s,!.])/gi,' ')
        .replace(/(?:às|as|a)\s+\d{1,2}(?:[:h]\d{0,2})?/gi,' ')
        .replace(/^\s*(?:de|para)\s+/i,'')
        .replace(/\s+/g,' ').replace(/^[,;:.-]+|[,;:.-]+$/g,'').trim();
    return {titulo,data,hora};
}
const validDay = key => typeof key==='string' && /^\d{4}-\d\d-\d\d$/.test(key) && dayKey(new Date(key+'T12:00:00'))===key;
function load(){
    const raw=localStorage.getItem(storageKey);
    return raw?JSON.parse(raw):{sleep:{},events:[]};
}
function persist(data){
    localStorage.setItem(storageKey,JSON.stringify(data));
    window.dispatchEvent(new Event('personal-updated'));
}
export function duration(row){
    if(Number.isInteger(row?.minutos))return row.minutos;
    if(!row?.dormiu || !row.acordou)return null;
    const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
    const diff=(minutes(row.acordou)-minutes(row.dormiu)+1440)%1440;
    return diff||null;
}
export function agenda(data,period='dia',date=dayKey()){
    if(!validDay(date))throw Error('Data inválida.');
    let start=date,end=moveDay(date,1);
    if(period==='semana'){
        start=moveDay(date,-((new Date(date+'T12:00').getDay()+6)%7));end=moveDay(start,7);
    }else if(period==='mes'){
        start=date.slice(0,7)+'-01';
        const next=new Date(start+'T12:00');next.setMonth(next.getMonth()+1);end=dayKey(next);
    }
    return data.events.filter(e=>e.data>=start && e.data<end).sort((a,b)=>(a.data+a.hora).localeCompare(b.data+b.hora));
}
export function personalAction(action,args={}){
    const data=load();
    if(action==='snapshot')return data;
    if(action==='consultar_agenda')return {itens:agenda(data,args.periodo,args.data)};
    if(action==='consultar_sono')return {dias:Object.values(data.sleep).sort((a,b)=>b.data.localeCompare(a.data)).slice(0,30)};
    if(!validDay(args.data))throw Error('Informe uma data válida.');
    if(action==='registrar_sono'){
        if(args.data>dayKey())throw Error('Registre um dia que já ocorreu.');
        const row={...data.sleep[args.data],data:args.data};
        let changed=false;
        for(const k of ['dormiu','acordou','minutos','cochilos','descansos','descansou','descansado']){
            const v=args[k];if(v===undefined || v===null || v==='')continue;
            if(['dormiu','acordou'].includes(k) && !timePattern.test(v))throw Error('Use horários no formato HH:MM.');
            if(k==='minutos' && (!Number.isInteger(v)||v<0||v>1440))throw Error('Duração inválida.');
            if(['cochilos','descansos'].includes(k) && (!Number.isInteger(v)||v<0||v>99))throw Error('Quantidade inválida.');
            if(['descansou','descansado'].includes(k) && typeof v!=='boolean')throw Error('Informe se acordou descansado.');
            row[k]=v;changed=true;
        }
        if(!changed)throw Error('Faltam dados do relato.');
        if(args.descansos!=null)row.descansou=row.descansos>0;
        else if(args.descansou===false)row.descansos=0;
        else if(args.descansou===true && row.descansos===0)delete row.descansos;
        data.sleep[row.data]=row;persist(data);return {registro:row};
    }
    if(action==='criar_lembrete'||action==='criar_compromisso'){
        const titulo=String(args.titulo||'').trim();
        const hora=args.hora ?? '';
        if(!titulo || (hora || action==='criar_lembrete') && !timePattern.test(hora))throw Error('Informe o assunto e uma hora válida.');
        const tipo=action==='criar_lembrete'?'Lembrete':'Compromisso';
        const existing=data.events.find(e=>e.tipo===tipo && e.data===args.data && e.hora===hora && e.titulo.toLocaleLowerCase()===titulo.slice(0,300).toLocaleLowerCase());
        if(existing)return {item:existing};
        if(tipo==='Lembrete' && new Date(args.data+'T'+args.hora)<=new Date())throw Error('Escolha um horário futuro.');
        const item={id:crypto.randomUUID(),tipo,titulo:titulo.slice(0,300),data:args.data,hora};
        data.events.push(item);persist(data);return {item};
    }
    throw Error('Ação desconhecida.');
}
export function dueReminders(now=new Date()){
    const data=load();const due=data.events.filter(e=>e.tipo==='Lembrete'&&!e.notified && new Date(e.data+'T'+e.hora)<=now);
    if(due.length){for(const item of due)item.notified=true;persist(data);}
    return due;
}
const calendarIPC = (action,args) => window.require('electron').ipcRenderer.invoke('calendar-'+action,args);
const publishing=new Map();
function markCalendar(id, google){
    const data=load(), item=data.events.find(e=>e.id===id);
    if(item){item.google=google;persist(data);}
}
async function publish(item, profile) {
    markCalendar(item.id,{status:'pending',profile});
    let result;
    try {result=await calendarIPC('insert',{item,profile});}
    catch {result={retryable:true};}
    const status=result.id?'saved':result.retryable?'pending':'error';
    markCalendar(item.id,{status,profile});
    return {item,google:status,mensagem:result.id?'Salvo na Verônica e na agenda principal do Google.':
        status==='pending'?'Salvo na Verônica. O envio ao Google está pendente e será tentado novamente com o app aberto.':
        'Salvo somente na Verônica. '+result.error};
}
export async function syncCalendar(item, link) {
    if(!link?.connected)return {item,google:'local',mensagem:'Salvo somente na Verônica. Conecte o Google Agenda em Telas → Agenda.'};
    if(item.google?.status==='saved' && item.google.profile===link.profile)return {item,google:'saved',mensagem:'Este evento já está salvo no Google Agenda.'};
    const key=link.profile+item.id;
    if(!publishing.has(key))publishing.set(key,publish(item,link.profile).finally(()=>publishing.delete(key)));
    return publishing.get(key);
}
export async function saveAgenda(action,args){
    const {item}=personalAction(action,args);
    let link;
    try {link=await calendarIPC('status');}
    catch {return {item,google:'local',mensagem:'Salvo na Verônica. Não consegui verificar a conexão com o Google.'};}
    return syncCalendar(item,link);
}
let retrying=false;
export async function retryCalendar(){
    if(retrying)return;
    retrying=true;
    try{
        const pending=load().events.filter(e=>e.google?.status==='pending');
        if(!pending.length)return;
        const link=await calendarIPC('status');
        for(const item of pending.filter(e=>e.google.profile===link.profile && link.connected)){
            const result=await syncCalendar(item,link);
            if(result.google==='pending')break;
        }
    }finally{retrying=false;}
}
export function exportCalendar(item){
    const start=new Date(item.data+'T'+item.hora);
    const stamp=d=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
    const escape=s=>s.replaceAll('\\','\\\\').replace(/\r?\n/g,'\\n').replace(/[,;]/g,m=>'\\'+m);
    const title=escape(item.titulo);
    const dates=item.hora?['DTSTART:'+stamp(start),'DTEND:'+stamp(new Date(+start+15*60000))]:
        ['DTSTART;VALUE=DATE:'+item.data.replaceAll('-',''),'DTEND;VALUE=DATE:'+moveDay(item.data,1).replaceAll('-','')];
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Veronica//Agenda//PT-BR','BEGIN:VEVENT','UID:'+item.id+'@veronica.local','DTSTAMP:'+stamp(new Date()),...dates,'SUMMARY:'+title,'BEGIN:VALARM','TRIGGER:PT0M','ACTION:DISPLAY','DESCRIPTION:'+title,'END:VALARM','END:VEVENT','END:VCALENDAR'];
    const url=URL.createObjectURL(new Blob([lines.join('\r\n')+'\r\n'],{type:'text/calendar;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='veronica-'+item.data+'.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
let newsCache;
let pendingNews;
export async function todayNews(){
    if(newsCache && newsCache.day===dayKey() && Date.now()-newsCache.time<600000)return newsCache.items;
    if (!pendingNews) pendingNews = fetchTodayNews().finally(() => { pendingNews = null; });
    return pendingNews;
}

async function fetchTodayNews() {
    const xml=await window.require('electron').ipcRenderer.invoke('noticias-hoje');
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    if(doc.querySelector('parsererror')||!doc.querySelector('channel'))throw Error('O feed de notícias está indisponível.');
    const items=[];
    for(const item of doc.querySelectorAll('item')){
        const get=tag=>item.querySelector(tag)?.textContent?.trim() || '';
        const when=new Date(get('pubDate'));const url=get('link');
        if(dayKey(when)!==dayKey() || !url.startsWith('https://news.google.com/'))continue;
        items.push({titulo:get('title'),fonte:get('source'),url,hora:when.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})});
        if(items.length===8)break;
    }
    newsCache={day:dayKey(),time:Date.now(),items};return items;
}

export function googleCalendar(item){
    const start=new Date(item.data+'T'+item.hora);
    const iso=d=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
    const dates=item.hora?iso(start)+'/'+iso(new Date(+start+15*60000)):[item.data,moveDay(item.data,1)].map(d=>d.replaceAll('-','')).join('/');
    const params=new URLSearchParams({action:'TEMPLATE',text:item.titulo,dates});
    window.require('electron').shell.openExternal('https://calendar.google.com/calendar/render?'+params);
}

export function localSleepReport(sentence){
    const t=sentence.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    if (/[?"“”]/.test(t) || /\b(se|talvez|amanha|anteontem|passad[oa]|disse que|acho que|lembre|lembra|exemplo|sera que)\b/.test(t)) return null;
    if (/\b(segunda|terca|quarta|quinta|sexta|sabado|domingo|dia \d+)\b|\d{1,4}[-/]\d{1,2}/.test(t)) return null;
    function readTime(verb) {
        const pattern = new RegExp('\\b' + verb + '\\s+(?:(?:ontem|hoje)\\s+)?as?\\s+(\\d{1,2})(?:[:h](\\d{2})?)?(?![:\\dh])(?:\\s+da\\s+(manha|tarde|noite|madrugada))?');
        const match = t.match(pattern);
        if (!match) return;
        let hour = Number(match[1]);
        if (hour < 12 && ['tarde', 'noite'].includes(match[3])) hour += 12;
        return String(hour).padStart(2, '0') + ':' + (match[2] || '00');
    }
    if (/\bnao dormi\b/.test(t)) return null;
    const bed = readTime('dormi'), wake = readTime('acordei');
    // A noite iniciada ontem termina hoje quando os horários atravessam a meia-noite.
    const wokeYesterday = /\bacordei ontem\b|\bontem (?:eu )?acordei\b/.test(t);
    const crossedMidnight = bed && wake && bed > wake;
    const yesterday = /\bontem\b/.test(t) && !/\bhoje\b/.test(t);
    const report = {data: wokeYesterday || (yesterday && !crossedMidnight) ? moveDay(dayKey(), -1) : dayKey()};
    if (bed) report.dormiu = bed;
    if (wake) report.acordou = wake;
    const hours=t.match(/\bdormi\s+(?:por\s+)?(\d{1,2})\s*(?:horas?\b|h\b)(?:\s*e?\s*(\d{1,2})\s*min)?/);
    if(hours && !(Number(hours[1])>=13 && /acordei/.test(t)))report.minutos=Number(hours[1])*60+Number(hours[2]||0);
    const counts={uma:1,duas:2,tres:3,quatro:4};
    for(const [verb,field] of [['descansei','descansos'],['cochilei','cochilos']]){
        if(t.includes('nao '+verb)){report[field]=0;continue;}
        const match=t.match(new RegExp('\\b'+verb+'\\s+(\\d+|uma|duas|tres|quatro)\\s+vez(?:es)?\\b'));
        if(match)report[field]=counts[match[1]]??Number(match[1]);
    }
    if(/\bdescansei\b/.test(t))report.descansou=!/\bnao descansei\b/.test(t);
    if(/\bacordei (?:bem )?descansad[oa]\b/.test(t))report.descansado=true;
    if(/\bacordei cansad[oa]\b/.test(t))report.descansado=false;
    return Object.keys(report).length>1?report:null;
}
