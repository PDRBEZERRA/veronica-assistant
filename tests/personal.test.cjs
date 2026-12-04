const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {test, beforeEach} = require('node:test');

// O renderer usa ES modules e o restante do projeto Electron usa CommonJS.
const personal = import('data:text/javascript;base64,' +
    readFileSync(require.resolve('../src/personal.js')).toString('base64'));
beforeEach(() => {
    const values = new Map();
    Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value)
    }});
    globalThis.window = new EventTarget();
});

test('relato da noite e correção de pausas ficam no mesmo dia', async () => {
    const {dayKey, duration, localSleepReport, personalAction} = await personal;
    const report = localSleepReport('Dormi ontem às 23h30 e acordei hoje às 7h. Descansei duas vezes e cochilei uma vez.');
    assert.equal(report.data, dayKey());
    personalAction('registrar_sono', report);
    personalAction('registrar_sono', localSleepReport('Na verdade, não descansei.'));
    const {dias} = personalAction('consultar_sono');
    assert.equal(dias.length, 1);
    assert.equal(duration(dias[0]), 450);
    assert.equal(dias[0].cochilos, 1);
    assert.equal(dias[0].descansos, 0);
    assert.equal(dias[0].descansou, false);
});

test('hipótese e pergunta não viram registros', async () => {
    const {localSleepReport} = await personal;
    assert.equal(localSleepReport('E se eu dormi às 23h?'), null);
    assert.equal(localSleepReport('Ela disse que dormi oito horas'), null);
});

test('rascunho de lembrete entende assunto antes ou depois da data e horário', async () => {
    const {parseReminderDraft} = await personal;
    assert.deepEqual(parseReminderDraft('Me lembra amanhã às 9h de ligar para Ana', '', '2026-06-01'), {
        titulo:'ligar para Ana',data:'2026-06-02',hora:'09:00'
    });
    assert.deepEqual(parseReminderDraft('Me lembre de enviar o relatório para Ana amanhã às 09:30', '', '2026-06-01'), {
        titulo:'enviar o relatório para Ana',data:'2026-06-02',hora:'09:30'
    });
    assert.deepEqual(parseReminderDraft('Me lembra disso hoje às 9', 'Revisar o projeto', '2026-06-01'), {
        titulo:'Revisar o projeto',data:'2026-06-01',hora:'09:00'
    });
});

test('semana atravessa o mês e lembrete vencido avisa uma única vez', async () => {
    const {agenda, dayKey, dueReminders, moveDay, personalAction} = await personal;
    const eventos = {events: ['2026-11-29','2026-11-30','2026-12-01','2026-12-07'].map(data => ({data, hora:'10:00'}))};
    assert.deepEqual(agenda(eventos, 'semana', '2026-12-01').map(x => x.data), ['2026-11-30','2026-12-01']);
    assert.equal(agenda(eventos, 'mes', '2026-12-01').length, 2);
    const data = moveDay(dayKey(), 1);
    const args = {data, hora:'10:00', titulo:'Revisar projeto'};
    const {item} = personalAction('criar_lembrete', args);
    assert.equal(personalAction('criar_lembrete', args).item.id, item.id);
    assert.equal(dueReminders().length, 0);
    assert.deepEqual(dueReminders(new Date(data+'T10:00')).map(x => x.id), [item.id]);
    assert.equal(dueReminders(new Date(data+'T10:01')).length, 0);
});

test('pedido por voz salva sem cliques e retoma envio pendente apenas na conta original', async () => {
    const {saveAgenda,retryCalendar,personalAction}=await personal;
    const args={titulo:'Prova de história',data:'2027-01-15'};
    let profile=null,online=false,inserts=0;
    window.require=()=>({ipcRenderer:{invoke:async(name,{item}={})=>{
        if(name==='calendar-status')return {connected:!!profile,profile};
        assert.equal(name,'calendar-insert');
        inserts++;
        if(!online)throw new TypeError('offline');
        return {id:item.id};
    }}});
    assert.equal((await saveAgenda('criar_compromisso',args)).google,'local');
    profile='pessoal';
    assert.equal((await saveAgenda('criar_compromisso',args)).google,'pending');
    profile='outra';
    online=true;
    await retryCalendar();
    assert.equal(inserts,1);
    profile='pessoal';
    await retryCalendar();
    assert.equal((await saveAgenda('criar_compromisso',args)).google,'saved');
    assert.equal(inserts,2);
    const {events}=personalAction('snapshot');
    assert.equal(events.length,1);
    assert.equal(events[0].hora,'');
    assert.equal(events[0].google.status,'saved');
});
