import {agenda, dayKey, duration, personalAction} from './personal';
import {defaultCity} from './components/Hud';

export const titles = ['Clima','Agenda','E-mails importantes','Tecnologia','Inteligência artificial','Política','Saúde'];
export const accents = ['#70def4','#9eb7ff','#ffbb83','#68dcce','#c49aff','#84afff','#80d6a9'];
const ipc = () => window.require('electron').ipcRenderer;
const card = (title, source, speech, rows = [], extra = {}) => ({title,source,speech,rows,...extra});

async function weather(city) {
    const params = new URLSearchParams({latitude:city.latitude,longitude:city.longitude,timezone:'auto',forecast_days:1,
        current:'temperature_2m,relative_humidity_2m,wind_speed_10m',daily:'temperature_2m_min,temperature_2m_max,precipitation_probability_max'});
    const response = await fetch('https://api.open-meteo.com/v1/forecast?'+params,{signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw Error();
    const {current:c,daily:d} = await response.json();
    const number = n => Number.isFinite(n) ? n.toLocaleString('pt-BR',{maximumFractionDigits:1}) : '—';
    if (!Number.isFinite(c?.temperature_2m)) throw Error();
    const temp = number(c.temperature_2m);
    return card(city.name,'Open-Meteo',`Em ${city.name}, faz ${temp} graus. A mínima prevista é de ${number(d.temperature_2m_min[0])} e a máxima de ${number(d.temperature_2m_max[0])} graus.`,[],{
        value:temp+'°', metrics:[['Mín. / máx.',number(d.temperature_2m_min[0])+'° / '+number(d.temperature_2m_max[0])+'°'],['Chuva',number(d.precipitation_probability_max[0])+'%'],['Umidade',number(c.relative_humidity_2m)+'%'],['Vento',number(c.wind_speed_10m)+' km/h']]});
}

async function news(category) {
    const xml = await ipc().invoke('panorama-noticias',category);
    const doc = new DOMParser().parseFromString(xml,'text/xml');
    const channel = doc.querySelector('channel');
    if (!channel) throw Error();
    const now = Date.now();
    const items = [...channel.querySelectorAll('item')].filter(item=>{
        const date = Date.parse(item.querySelector('pubDate')?.textContent);
        return date <= now + 3600000 && date >= now - 7*86400000;
    }).sort((a,b)=>Date.parse(b.querySelector('pubDate').textContent)-Date.parse(a.querySelector('pubDate').textContent));
    if (!items.length) return card('Sem manchetes recentes','Últimos sete dias','Sem manchetes recentes nesta categoria.');
    const item = items[0];
    const source = item.querySelector('source')?.textContent || channel.querySelector('title')?.textContent || 'RSS';
    const headline = (item.querySelector('title')?.textContent || '').replace(' - '+source,'').trim();
    if (!headline) throw Error();
    const media = [...item.getElementsByTagName('*')].find(n=>['thumbnail','content','enclosure'].includes(n.localName) && /^https:\/\//.test(n.getAttribute('url')||'') && !/audio|video/.test(n.getAttribute('type')||''));
    const description = item.querySelector('description')?.textContent || '';
    const encoded = item.getElementsByTagNameNS('*','encoded')[0]?.textContent || '';
    const html = description + encoded;
    const image = media?.getAttribute('url') || item.querySelector('imagem-destaque')?.textContent?.trim() ||
        html.match(/<img\b[^>]*?\bsrc=["'](https:\/\/[^"'\s]+)/i)?.[1];
    const template = document.createElement('template');
    template.innerHTML = description.replace(/<[^>]*>/g, ' ');
    const summary = template.content.textContent.replace(/\s+/g,' ').split(/\s+O post\s/i)[0].trim();
    const stamp = new Date(item.querySelector('pubDate').textContent).toLocaleDateString('pt-BR',{day:'2-digit',month:'short'});
    return card(headline,source,`${headline}. Fonte: ${source}.`,[],{
        image:image?.startsWith('https://')?image:null,stamp,
        excerpt:summary && !summary.startsWith(headline) ? summary.slice(0,175)+(summary.length>175?'…':'') : '',
    });
}

function health() {
    const rows = personalAction('consultar_sono').dias;
    const last = rows[0];
    if (!last) return card('Sem registros de saúde','Diário de sono da Verônica','Seu diário ainda não tem registros de sono ou descanso.');
    const date = last.data.split('-').reverse().join('/');
    const minutes = duration(last);
    const metrics = [];
    if (minutes != null) metrics.push(['Sono',Math.floor(minutes/60)+'h '+minutes%60+'min']);
    if (last.cochilos != null) metrics.push(['Cochilos',String(last.cochilos)]);
    if (last.descansos != null) metrics.push(['Pausas',String(last.descansos)]);
    if (last.descansado != null) metrics.push(['Ao acordar',last.descansado?'Descansado':'Cansado']);
    return card('Último registro · '+date,'Diário de sono da Verônica','Seu último registro é de '+date+'. '+metrics.map(([k,v])=>k+': '+v).join('. '),[],{metrics});
}

export function sources(socket, prefs) {
    const request = (event, timeout) => socket.timeout(timeout).emitWithAck(event);
    const outlook = request('briefing_outlook',18000).catch(()=>({error:true}));
    return [
        () => weather(prefs.city || defaultCity),
        async () => {
            const data = await outlook;
            const rows = agenda(personalAction('snapshot'),'dia',dayKey()).map(e=>[e.hora || 'Dia inteiro',e.titulo]);
            for (const e of data.events || []) if (!rows.some(([h,t])=>h===e.time && t===e.title)) rows.push([e.time,e.title]);
            rows.sort((a,b)=>a[0].localeCompare(b[0]));
            const source = data.error || data.calendarError ? 'Agenda local · Outlook indisponível' : data.connected ? 'Verônica e Outlook' : 'Agenda da Verônica';
            const title = rows.length ? rows.length+' compromisso'+(rows.length===1?'':'s') : 'Agenda livre';
            return card(title,source,rows.length ? 'Na agenda de hoje: '+rows.slice(0,3).map(([h,t])=>h+', '+t).join('. ') : 'Você não tem compromissos hoje na agenda consultada.',rows);
        },
        async () => {
            let data = await request('briefing_mail',18000);
            if (data.useOutlook) {
                const out = await outlook;
                if (out.error || out.mailError) throw Error();
                if (!out.connected) return card('Caixa de entrada desconectada','E-mail','Não há uma caixa de e-mail conectada para consultar.');
                data={source:'Outlook',items:out.mail};
            }
            if (!Array.isArray(data.items)) throw Error();
            const rows=data.items.map(i=>[i.sender,i.title]);
            return card(rows.length ? 'Pedem sua atenção' : 'Sem e-mails em destaque',data.source+' · últimos sete dias',rows.length ?
                'Entre seus e-mails importantes: '+rows.map(([s,t])=>t+', de '+s).join('. ') : 'Não encontrei mensagens recentes sinalizadas ou marcadas como importantes.',rows);
        },
        ()=>news('tecnologia'), ()=>news('ia'), ()=>news('politica'), health
    ];
}

export async function collectBriefing(socket,prefs,onReady) {
    return Promise.all(sources(socket,prefs).map(async (load,i)=>{
        let result;
        try {result=await load();}
        catch {result=card('Consulta indisponível',titles[i],'Não consegui consultar '+titles[i].toLocaleLowerCase('pt-BR')+' agora.');}
        onReady(i,result);
        return result;
    }));
}
