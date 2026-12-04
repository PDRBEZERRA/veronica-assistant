const assert = require('node:assert/strict');
const {test} = require('node:test');
const {randomUUID, createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {eventBody, insertEvent, registerCalendar} = require('../electron/google-calendar');

const prova = {id:randomUUID(), titulo:'Prova de física', data:'2026-12-31'};
const json = (body, status=200) => new Response(JSON.stringify(body), {status});

test('dia inteiro atravessa a virada do ano e evento com hora preserva o horário local', () => {
    const day = eventBody(prova);
    assert.deepEqual(day.start, {date:'2026-12-31'});
    assert.deepEqual(day.end, {date:'2027-01-01'});
    const timed = eventBody({...prova, hora:'23:55'});
    assert.equal(+new Date(timed.start.dateTime), +new Date(2026,11,31,23,55));
    assert.equal(+new Date(timed.end.dateTime), +new Date(2027,0,1,0,10));
    assert.throws(()=>eventBody({...prova,data:'2026-02-30'}));
});

test('se o Google grava mas a conexão cai, uma repetição recupera o mesmo evento', async () => {
    const events = new Map();
    async function request(url, options) {
        if(options.method !== 'POST') return json(events.get(url.split('/').pop()));
        const event = JSON.parse(options.body);
        if(events.has(event.id)) return json({},409);
        events.set(event.id,event);
        throw new TypeError('rede indisponível');
    }
    await assert.rejects(insertEvent('token',prova,request));
    assert.equal(await insertEvent('token',prova,request),eventBody(prova).id);
    assert.equal(events.size,1);
    await assert.rejects(insertEvent('token',prova,async (_url,options)=>options.method==='POST'?json({},409):json({id:eventBody(prova).id})),/não confirmou/);
});

test('conexão OAuth do desktop, callback local e criação na agenda principal', async t => {
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'veronica-calendar-'));
    t.after(()=>fs.rm(dir,{recursive:true,force:true}));
    const credentials=path.join(dir,'client.json');
    await fs.writeFile(credentials,JSON.stringify({installed:{client_id:'test.apps.googleusercontent.com',client_secret:'somente-teste'}}));
    let challenge, refreshes=0;
    const localFetch=globalThis.fetch;
    t.mock.method(globalThis,'fetch',async(url,options)=>{
        if(url==='https://oauth2.googleapis.com/token'){
            if(options.body.get('grant_type')==='authorization_code'){
                assert.equal(options.body.get('code'),'test-code');
                assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'),challenge);
                return json({access_token:'teste',refresh_token:'renovavel'});
            }
            assert.equal(options.body.get('refresh_token'),'renovavel');
            refreshes++;
            return json({access_token:'renovado'});
        }
        assert.equal(url,'https://www.googleapis.com/calendar/v3/calendars/primary/events');
        assert.equal(options.headers.Authorization,'Bearer renovado');
        return json(JSON.parse(options.body));
    });
    const handlers={}, frame={},win={webContents:{mainFrame:frame}};
    const electron={
        app:{getPath:()=>dir},ipcMain:{handle:(n,f)=>{handlers[n]=f;}},
        safeStorage:{encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()},
        dialog:{showOpenDialog:async()=>({filePaths:[credentials]})},
        shell:{openExternal:async url=>{
            const auth=new URL(url);
            assert.equal(auth.origin,'https://accounts.google.com');
            assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
            challenge=auth.searchParams.get('code_challenge');
            const callback=new URL(auth.searchParams.get('redirect_uri'));
            callback.searchParams.set('code','test-code');
            assert.equal((await localFetch(callback)).status,404);
            callback.searchParams.set('state',auth.searchParams.get('state'));
            assert.equal((await localFetch(callback)).status,200);
        }}
    };
    registerCalendar(electron,()=>win);
    const invoke=(name,arg)=>handlers['calendar-'+name]({sender:win.webContents,senderFrame:frame},arg);
    assert.equal((await invoke('status')).connected,false);
    const link=await invoke('connect');
    assert.equal(link.connected,true);
    registerCalendar(electron,()=>win); // nova sessão lendo o vínculo do disco
    assert.deepEqual(await invoke('status'),link);
    assert.ok((await invoke('insert',{item:prova,profile:'outra-conta'})).error);
    assert.deepEqual(await invoke('insert',{item:prova,profile:link.profile}),{id:eventBody(prova).id});
    assert.equal(refreshes,1);
    await invoke('disconnect');
    assert.equal((await invoke('status')).connected,false);
});
