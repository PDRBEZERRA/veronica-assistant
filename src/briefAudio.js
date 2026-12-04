const tones={
    greeting:[[330,174,0,.14,.11],[330,174,.19,.14,.1],[392,196,.38,.21,.12]],
    scan:[[465,610,0,.095,.027],[790,720,.13,.065,.016]],
    verified:[[392,370,0,.062,.065],[494,466,.08,.062,.065],[587,554,.16,.062,.07],[740,698,.24,.075,.07],[988,784,.34,.21,.095]],
    card:[[1550,1180,0,.075,.035],[2090,1840,.018,.06,.012]]
};
export function cue(kind='card'){
    const AudioCtx=window.AudioContext||window.webkitAudioContext;
    if(!AudioCtx)return;
    let ctx;
    try{ctx=new AudioCtx();}catch{return;}
    const stop=()=>{if(ctx.state!=='closed')ctx.close().catch(()=>{});};
    const notes=tones[kind];
    notes.forEach(([from,to,offset,duration,volume],i)=>{
        const osc=ctx.createOscillator(),gain=ctx.createGain(),start=ctx.currentTime+offset;
        osc.type=kind==='greeting'?'triangle':'sine';
        osc.frequency.setValueAtTime(from,start);
        osc.frequency.exponentialRampToValueAtTime(to,start+duration);
        gain.gain.setValueAtTime(.0001,start);
        gain.gain.exponentialRampToValueAtTime(volume,start+.009);
        gain.gain.exponentialRampToValueAtTime(.0001,start+duration);
        osc.connect(gain);gain.connect(ctx.destination);
        if(i===notes.length-1)osc.onended=stop;
        osc.start(start);osc.stop(start+duration+.01);
    });
    return stop;
}

// Measure only the voice output. Interface tones use a separate signal path.
function outputMeter(context,report){
    const analyser=context.createAnalyser();
    analyser.fftSize=512;analyser.connect(context.destination);
    const samples=new Float32Array(analyser.fftSize);
    function measure(){
        analyser.getFloatTimeDomainData(samples);
        let sum=0;
        for(const sample of samples)sum+=sample*sample;
        report(Math.min(1,Math.sqrt(sum/samples.length)*5));
    }
    const timer=setInterval(measure,45);
    return {input:analyser,close(){clearInterval(timer);analyser.disconnect();report(0);}};
}

export function speakLine(text, bytes, signal, report) {
    if (signal.aborted) return Promise.resolve();
    return new Promise(resolve=>{
        let audio, url, context, meter;
        const finish=()=>{
            clearTimeout(timer);signal.removeEventListener('abort',finish);
            if(audio){audio.ontimeupdate=audio.onended=audio.onerror=null;audio.pause();}
            if(meter)meter.close();
            if(context)context.close().catch(()=>{});
            if(url) URL.revokeObjectURL(url);
            resolve();
        };
        let timer=setTimeout(finish,12000);
        const progressed=()=>{clearTimeout(timer);timer=setTimeout(finish,12000);};
        signal.addEventListener('abort',finish,{once:true});
        if(bytes){
            url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
            audio=new Audio(url);audio.ontimeupdate=progressed;audio.onended=finish;audio.onerror=finish;
            if(report){
                try{
                    context=new AudioContext();
                    if(context.state==='running'){
                        meter=outputMeter(context,report);
                        context.createMediaElementSource(audio).connect(meter.input);
                    }
                }catch{ /* The media element can still play directly. */ }
            }
            audio.play().catch(()=>{finish();});
        }else finish();
    });
}


// Keep only the complete clip for replays. While it is rendering, a listener
// can start playing the PCM blocks that have already arrived.
export function prepareLine(socket,text) {
    const stream=crypto.randomUUID(), event='briefing_chunk_'+stream;
    const blocks=[];
    let consumer=null, complete=false;
    const receive=encoded=>{
        const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
        const pcm=new Int16Array(bytes.buffer);
        blocks.push(pcm);
        consumer?.(pcm);
    };
    socket.on(event,receive);
    const ready=socket.timeout(38000).emitWithAck('briefing_voice',{text,stream})
        .then(result=>result?.audio).catch(()=>null).finally(()=>{
            complete=true;socket.off(event,receive);blocks.length=0;
        });
    async function play(signal,report){
        if(signal.aborted)return;
        if(complete)return speakLine(text,await ready,signal,report);
        let context, meter, useWav=false, tail=0, lastEnded=Promise.resolve();
        function enqueue(pcm){
            if(!pcm.length || signal.aborted || useWav)return;
            if(!context){
                try{context=new AudioContext();}catch{useWav=true;return;}
                if(context.state!=='running'){useWav=true;return;}
            }
            const buffer=context.createBuffer(1,pcm.length,24000);
            const channel=buffer.getChannelData(0);
            for(let i=0;i<pcm.length;i++)channel[i]=pcm[i]/32768;
            const node=context.createBufferSource();node.buffer=buffer;
            if(report && !meter)meter=outputMeter(context,report);
            node.connect(meter?.input??context.destination);
            lastEnded=new Promise(resolve=>{node.onended=resolve;});
            const start=Math.max(context.currentTime+.035,tail);
            node.start(start);tail=start+buffer.duration;
        }
        let stop;
        const stopped=new Promise(resolve=>{stop=resolve;});
        signal.addEventListener('abort',stop,{once:true});
        try{
            consumer=enqueue;blocks.forEach(enqueue);
            const audio=await Promise.race([ready,stopped]);
            if(signal.aborted)return;
            if(tail)await Promise.race([lastEnded,stopped]);
            else await speakLine(text,audio,signal,report);
        }finally{
            if(consumer===enqueue)consumer=null;
            signal.removeEventListener('abort',stop);
            if(meter)meter.close();
            if(context)await context.close().catch(()=>{});
        }
    }
    return {ready,play};
}
