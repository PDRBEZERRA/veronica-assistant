import Surface, { AnimatePresence } from './Surface';
import React,{useEffect,useState} from 'react';
import {CloudSun,MapPin,Search,RefreshCw} from 'lucide-react';
import {defaultCity} from './Hud';

function trace(values){
    const lo=Math.min(...values), hi=Math.max(...values);
    return values.map((v,i)=>i*200/Math.max(1,values.length-1)+','+(29-24*(v-lo)/(hi-lo||1))).join(' ');
}
export default function WeatherPanel({hud}){
    const city=hud.prefs.city || defaultCity;
    const [query,setQuery]=useState(''),[search,setSearch]=useState(false),[cities,setCities]=useState([]),[hint,setHint]=useState('');
    const [data,setData]=useState(null),[error,setError]=useState(false),[attempt,retry]=useState(0);
    useEffect(()=>{
        let active=true; const controller=new AbortController(); setData(null);setError(false);
        async function load(){
            try {
                const variables='temperature_2m,relative_humidity_2m';
                const params=new URLSearchParams({latitude:city.latitude,longitude:city.longitude,current:variables,hourly:variables,past_hours:11,forecast_hours:1,timezone:'auto'});
                const res=await fetch('https://api.open-meteo.com/v1/forecast?'+params,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
                if(!res.ok)throw Error();
                const json=await res.json();
                if(!Number.isFinite(json.current.temperature_2m)||!Number.isFinite(json.current.relative_humidity_2m))throw Error();
                if(active){setData(json);setError(false);}
            }catch{if(active)setError(true);}
        }
        load();const timer=setInterval(load,15*60*1000);return ()=>{active=false;controller.abort();clearInterval(timer)};
    },[city.latitude,city.longitude,attempt]);
    useEffect(()=>{
        setCities([]);setHint('');
        if(!search||query.trim().length<2)return;
        const controller=new AbortController();
        const timer=setTimeout(async()=>{
            try{
                const res=await fetch('https://geocoding-api.open-meteo.com/v1/search?language=pt&count=5&name='+encodeURIComponent(query.trim()),{signal:controller.signal});
                if(!res.ok)throw Error();const json=await res.json();
                if(!controller.signal.aborted){setCities(json.results||[]);setHint(json.results?.length?'':'Nenhuma cidade encontrada.');}
            }catch{if(!controller.signal.aborted)setHint('Busca indisponível.');}
        },350);
        return ()=>{clearTimeout(timer);controller.abort();};
    },[query,search]);
    const humidity=data?.current.relative_humidity_2m;
    return <><header className="module-title"><CloudSun/> Clima externo <button aria-label="Escolher cidade" onClick={()=>setSearch(!search)}><MapPin size={14}/></button></header>
        <AnimatePresence mode="wait">{search ? <Surface key="search" className="city-search"><label><Search size={14}/><input autoFocus placeholder="Buscar cidade" aria-label="Buscar cidade" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        {cities.map(c=><button key={c.id} onClick={()=>{hud.update({city:{name:c.name,latitude:c.latitude,longitude:c.longitude}});setSearch(false);setQuery('')}}>{c.name} · {c.admin1 || c.country}</button>)}<small>{hint}</small></Surface> :
        <Surface key="weather"><div className="meteo"><div className="humidity" title="Umidade relativa do ar" style={{'--fill':(humidity??0)+'%'}}><b>{humidity??'—'}<small>%</small></b></div>
        <div><span className="city">{city.name}</span><strong>{data?data.current.temperature_2m.toLocaleString('pt-BR'):'—'}<small> °C</small></strong></div></div>
        {data && <svg className="climate-trace" viewBox="0 0 200 35" preserveAspectRatio="none" aria-label="Tendência de temperatura nas últimas 12 horas"><polyline points={trace(data.hourly.temperature_2m)} fill="none" stroke="currentColor" strokeWidth="1.4"/></svg>}
        <div className="weather-note"><span>{error?'Atualização indisponível':data?'Temperatura · 12 h':'Consultando clima…'}</span>{error?<button title="Atualizar clima" onClick={()=>retry(attempt+1)}><RefreshCw size={13}/></button>:<span>{data?.current.time.slice(11,16)}</span>}</div>
        <small className="meteo-source">Fonte: Open-Meteo</small></Surface>}</AnimatePresence></>;
}
