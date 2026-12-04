const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const scope = 'https://www.googleapis.com/auth/calendar.events.owned';
const endpoint = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

function eventBody(item) {
    const {id, titulo, data, hora} = item;
    if (!/^[0-9a-f-]{36}$/i.test(id) || typeof titulo !== 'string' || !titulo.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(data) || (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora))) throw Error('Compromisso inválido.');
    const day = new Date(data+'T00:00:00Z');
    if (!Number.isFinite(+day) || day.toISOString().slice(0,10)!==data) throw Error('Data inválida.');
    const body = {id:id.replaceAll('-','').toLowerCase(),summary:titulo,
        extendedProperties:{private:{veronicaId:id}},reminders:{useDefault:true}};
    if (hora) {
        const start = new Date(data+'T'+hora);
        body.start = {dateTime:start.toISOString()};
        body.end = {dateTime:new Date(+start+15*60000).toISOString()};
    } else {
        body.start = {date:data};
        body.end = {date:new Date(+day+86400000).toISOString().slice(0,10)};
    }
    return body;
}

async function insertEvent(token, item, request=fetch) {
    const body = eventBody(item);
    const headers = {Authorization:'Bearer '+token,'Content-Type':'application/json'};
    let response = await request(endpoint,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(9000)});
    // The first POST might have succeeded even if its response never reached this PC.
    if (response.status===409) response=await request(endpoint+'/'+body.id,{headers,signal:AbortSignal.timeout(9000)});
    if (!response.ok) {
        const err=Error('O Google Agenda respondeu com HTTP '+response.status+'.');
        err.retryable=response.status===429 || response.status>=500; throw err;
    }
    const saved=await response.json();
    if (saved.id!==body.id || saved.extendedProperties?.private?.veronicaId!==item.id || saved.status==='cancelled')
        throw Error('O Google não confirmou este compromisso.');
    return saved.id;
}

async function exchange(fields) {
    const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams(fields),signal:AbortSignal.timeout(9000)});
    const data=await res.json();
    if (!res.ok || !data.access_token) {
        const err=Error(data.error==='invalid_grant'?'Conecte sua conta Google novamente em Telas → Agenda.':'O Google não autorizou o acesso à agenda.');
        err.expired=data.error==='invalid_grant'; err.retryable=res.status>=500 || res.status===429; throw err;
    }
    return data;
}

async function authorize(client, shell) {
    const state=crypto.randomBytes(24).toString('hex'), verifier=crypto.randomBytes(48).toString('base64url');
    let complete;
    const callback=new Promise(resolve=>{complete=resolve;});
    const server=http.createServer((req,res)=>{
        const url=new URL(req.url,'http://127.0.0.1');
        if (req.method!=='GET' || url.pathname!=='/' || url.searchParams.get('state')!==state) {res.writeHead(404).end();return;}
        const code=url.searchParams.get('code');
        res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}).end(
            code?'Volte à Verônica para conferir a conexão.':'Autorização cancelada. Você pode voltar à Verônica.');
        complete(code);
    });
    let timer;
    try {
        await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
        const redirect_uri='http://127.0.0.1:'+server.address().port+'/';
        const params=new URLSearchParams({client_id:client.client_id,redirect_uri,response_type:'code',scope,
            state,code_challenge:crypto.createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',
            access_type:'offline',prompt:'select_account consent'});
        timer=setTimeout(()=>complete(null),180000);
        await shell.openExternal('https://accounts.google.com/o/oauth2/v2/auth?'+params);
        const code=await callback;
        if (!code) throw Error('Autorização cancelada ou expirada.');
        const tokens=await exchange({...client,redirect_uri,code,code_verifier:verifier,grant_type:'authorization_code'});
        if (!tokens.refresh_token) throw Error('O Google não concedeu acesso contínuo. Tente conectar novamente.');
        return tokens.refresh_token;
    } finally {clearTimeout(timer);server.close();server.closeAllConnections?.();}
}

function registerCalendar({app,ipcMain,shell,safeStorage,dialog}, getWindow) {
    const file=path.join(app.getPath('userData'),'google-calendar.bin');
    async function read() {
        try {return JSON.parse(safeStorage.decryptString(await fs.readFile(file)));}
        catch(err){if(err.code==='ENOENT')return {};throw Error('O Windows não conseguiu ler a conexão do Google Agenda.');}
    }
    async function save(profile) {
        const temp=file+'.tmp';
        await fs.writeFile(temp,safeStorage.encryptString(JSON.stringify(profile)));
        await fs.rename(temp,file);
    }
    let queue=Promise.resolve();
    function handle(name,fn) {
        ipcMain.handle('calendar-'+name,(event,arg)=>{
            const win=getWindow();
            if (!win || event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame) return {error:'Janela indisponível.'};
            const invoke=()=>fn(win,arg);
            const task=name==='status'?invoke():queue.then(invoke);
            if(name!=='status')queue=task.catch(()=>{});
            return task.catch(err=>({error:err.message,retryable:err.retryable===true || ['TypeError','TimeoutError'].includes(err.name)}));
        });
    }
    handle('status',async()=>{const p=await read();return {connected:!!p.refresh,profile:p.refresh?p.id:null};});
    handle('connect',async win=>{
        const p=await read();
        if(p.refresh)return {connected:true,profile:p.id};
        let client=p.client;
        if(!client){
            const pick=await dialog.showOpenDialog(win,{title:'Escolha o JSON OAuth para aplicativo de computador',properties:['openFile'],filters:[{name:'Credenciais OAuth',extensions:['json']}]});
            if(pick.canceled)return {cancelled:true};
            let installed;
            try {installed=JSON.parse((await fs.readFile(pick.filePaths[0],'utf8')).replace(/^\uFEFF/, '')).installed;} catch {}
            if(!installed?.client_id?.endsWith('.apps.googleusercontent.com') || !installed.client_secret)
                throw Error('Escolha o JSON de um cliente OAuth do tipo Aplicativo para computador.');
            client={client_id:installed.client_id,client_secret:installed.client_secret};
        }
        const refresh=await authorize(client,shell);
        const id=crypto.randomUUID();
        await save({id,client,refresh});
        return {connected:true,profile:id};
    });
    handle('disconnect',async()=>{await fs.rm(file,{force:true});return {connected:false};});
    handle('insert',async(_win,{item,profile})=>{
        const p=await read();
        if(!p.refresh || p.id!==profile)throw Error('Confira a conta conectada em Telas → Agenda.');
        let tokens;
        try {tokens=await exchange({...p.client,refresh_token:p.refresh,grant_type:'refresh_token'});}
        catch(err){if(err.expired)await save({client:p.client});throw err;}
        const id=await insertEvent(tokens.access_token,item);
        return {id};
    });
}

module.exports={registerCalendar,eventBody,insertEvent};
