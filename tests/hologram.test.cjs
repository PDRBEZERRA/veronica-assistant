const assert = require('node:assert/strict');
const {test} = require('node:test');
const {build} = require('esbuild');

const hologram = build({
    entryPoints: [require.resolve('../src/hologram.js')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false
}).then(({outputFiles}) => import('data:text/javascript;base64,' +
    Buffer.from(outputFiles[0].text).toString('base64')));

function hand(x, closed) {
    const points = Array.from({length: 21}, () => ({x, y: 0.5}));
    points[0] = {x, y: 0.5};
    points[9] = {x, y: 0.3};
    const spread = closed ? 0.015 : 0.06;
    points[4] = {x: x - spread, y: 0.5};
    points[8] = {x: x + spread, y: 0.5};
    return points;
}

function createBox(api) {
    return api.makeHologram({
        nome: 'caixa de teste',
        partes: [{forma: 'caixa', posicao: [0, 0, 0], tamanho: [1, 1, 1]}]
    });
}

test('pinch drag is smoothed and remains attached until release', async () => {
    const api = await hologram;
    const model = createBox(api);
    const aspect = 16 / 9;
    api.trackHologram(model, [hand(0.5, false)], aspect);
    api.trackHologram(model, [hand(0.5, true)], aspect);
    assert.ok(model.holder);

    api.trackHologram(model, [hand(0.6, true)], aspect);
    assert.ok(model.anchor.x > 0.5 && model.anchor.x < 0.6);
    const heldX = model.anchor.x;
    api.trackHologram(model, [hand(0.6, false)], aspect);
    api.trackHologram(model, [hand(0.6, false)], aspect);
    assert.equal(model.anchor.x, heldX);
});

test('two-hand scale survives MediaPipe changing hand order', async () => {
    const api = await hologram;
    const model = createBox(api);
    const aspect = 16 / 9;
    api.trackHologram(model, [hand(0.5, true), hand(0.8, true)], aspect);
    api.trackHologram(model, [hand(0.45, true), hand(0.85, true)], aspect);
    const zoom = model.zoom;
    api.trackHologram(model, [hand(0.85, true), hand(0.45, true)], aspect);
    assert.ok(zoom > 1);
    assert.ok(model.zoom > zoom);
});

test('renderer applies interpolated position and scale without changing the model target', async () => {
    const api = await hologram;
    const model = createBox(api);
    const canvas = {style: {}};
    const layer = {firstElementChild: canvas, style: {}};
    model.sprite = canvas;
    model.spriteYaw = model.yaw;
    model.spritePitch = model.pitch;

    api.drawHologram(layer, model, {x: 0.7, y: 0.3, zoom: 1.5});

    assert.equal(layer.style.transform, 'translate3d(70%,30%,0)');
    assert.equal(canvas.style.transform, 'translate(-50%,-50%) scale(1.5)');
    assert.deepEqual(model.anchor, {x: 0.5, y: 0.5});
    assert.equal(model.zoom, 1);
});

test('a segunda pinça gira o modelo sem trocar de mão ao inverter a ordem da detecção', async () => {
    const api=await hologram, m=createBox(api);
    api.trackHologram(m,[hand(.5,true),hand(.8,true)],1,0);
    const lifted=hand(.8,true).map(p=>({...p,y:p.y-.12}));
    api.trackHologram(m,[lifted,hand(.5,true)],1,40);
    assert.ok(m.roll<0 && m.roll>-.6);
});

test('arremesso exige soltura rápida e desacelera depois', async () => {
    const api=await hologram,m=createBox(api);m.throwEnabled=true;
    api.trackHologram(m,[hand(.5,true)],1,0);
    api.trackHologram(m,[hand(.65,true)],1,32);
    api.trackHologram(m,[hand(.65,false)],1,64);
    assert.equal(m.flying,true);
    const x=m.anchor.x, speed=m.vx;api.advanceThrow(m,.032);
    assert.ok(m.anchor.x>x && m.vx<speed);
});

test('somente a segunda soltura rápida sobre o mesmo botão seleciona o objeto', async () => {
    const {menuPinch}=await import('../src/holoGestures.js');
    const state={},target={};
    const tap=(closed,time)=>menuPinch(state,hand(.5,closed),1,target,time);
    tap(false,0);tap(true,80);
    assert.equal(tap(false,175).armed,target);
    tap(true,260);
    assert.equal(tap(false,355).action,target);
    assert.equal(tap(false,390).action,null);
    tap(true,420);assert.equal(tap(false,1240).armed,null);
});

test('o gesto de palmas só dispara uma vez depois de aproximar e afastar', async () => {
    const {palmsCommand}=await import('../src/holoGestures.js');
    const palm=x=>{
        const h=hand(x,false);
        for(const i of [8,12,16,20]){h[i].y=.12;h[i-2].y=.32;}
        return h;
    };
    const state={},near=[palm(.43),palm(.57)],far=[palm(.1),palm(.9)];
    assert.equal(palmsCommand(state,near,1,0),false);
    assert.equal(palmsCommand(state,near,1,200),false);
    assert.equal(palmsCommand(state,far,1,230),true);
    assert.equal(palmsCommand(state,far,1,260),false);
});

test('o gesto de palmas tolera dedos vistos em ângulo e aproximação menos extrema', async () => {
    const {palmsCommand}=await import('../src/holoGestures.js');
    const palm=x=>{
        const h=hand(x,false);
        // Four fingers extended with a shortened fingertip-to-wrist distance,
        // as happens when the hand is turned slightly away from the camera.
        for(const [tip,pip] of [[8,6],[12,10],[16,14],[20,18]]){
            h[pip]={x,y:.31};h[tip]={x,y:.105};
        }
        h[9]={x,y:.3};
        return h;
    };
    const state={},near=[palm(.32),palm(.68)],far=[palm(.12),palm(.88)];
    assert.equal(palmsCommand(state,near,1,0),false);
    assert.equal(palmsCommand(state,near,1,150),false);
    assert.equal(state.armed,true);
    assert.equal(palmsCommand(state,far,1,180),true);
});
