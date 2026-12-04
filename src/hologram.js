import {BoxGeometry, SphereGeometry, CylinderGeometry, ConeGeometry, TorusGeometry, WireframeGeometry, Matrix4, Euler, Quaternion, Vector3, Box3} from 'three';

const shapes={
    esfera:()=>new SphereGeometry(.5,12,8),
    caixa:()=>new BoxGeometry(1,1,1),
    cilindro:()=>new CylinderGeometry(.5,.5,1,12),
    cone:()=>new ConeGeometry(.5,1,12),
    anel:()=>new TorusGeometry(.38,.12,6,20)
};
function dog(){
    const parts=[];
    function part(forma,posicao,tamanho,ang=0){parts.push({forma,posicao,tamanho,rotacao:[0,0,ang]});}
    part('esfera',[0,0,0],[1.35,.65,.54]);
    part('esfera',[.56,.37,0],[.60,.62,.58]);
    part('esfera',[.85,.27,0],[.46,.26,.34]);
    part('esfera',[1.07,.31,0],[.12,.14,.19]);
    for(const z of [-.21,.21]){
        part('esfera',[.44,.36,z],[.28,.5,.15],-14);
        part('esfera',[.75,.46,z],[.09,.09,.09]);
        for(const x of [-.45,.4]){
            part('cilindro',[x,-.37,z],[.17,.59,.16]);
            part('esfera',[x+.04,-.66,z],[.24,.14,.18]);
        }
    }
    part('cone',[-.77,.22,0],[.20,.64,.20],40);
    return parts;
}
function triple(values,positive=false){
    if(!Array.isArray(values)||values.length!==3||values.some(n=>!Number.isFinite(n)||Math.abs(n)>1000||(positive&&n<=0)))throw Error('Dimensões inválidas no holograma.');
    return values;
}
export function makeHologram({nome,partes}){
    if(typeof nome!=='string'||!nome.trim())throw Error('Informe o nome do holograma.');
    const isDog=/\b(?:cachorro|cao|cachorrinho|dog)\b/.test(nome.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase());
    const useDog=isDog&&!partes?.length;
    const parts=useDog?dog():partes;
    if(!Array.isArray(parts)||!parts.length||parts.length>48)throw Error('Descreva o objeto com 1 a 48 peças tridimensionais.');
    const points=[];
    for(const part of parts){
        if(!Object.hasOwn(shapes,part.forma))throw Error('Forma desconhecida.');
        const position=new Vector3(...triple(part.posicao)),scale=new Vector3(...triple(part.tamanho,true));
        const angles=triple(part.rotacao??[0,0,0]).map(n=>n*Math.PI/180);
        const transform=new Matrix4().compose(position,new Quaternion().setFromEuler(new Euler(...angles)),scale);
        const shape=shapes[part.forma](),wire=new WireframeGeometry(shape);
        const attr=wire.attributes.position;
        for(let i=0;i<attr.count;i++){
            const p=new Vector3().fromBufferAttribute(attr,i).applyMatrix4(transform);
            points.push(p);
        }
        wire.dispose();shape.dispose();
    }
    return fromPoints(useDog?"cachorro":nome.trim(),points);
}
export function fromPoints(name,points){
    const bounds=new Box3().setFromPoints(points);
    const center=bounds.getCenter(new Vector3()),size=bounds.getSize(new Vector3());
    for(const point of points)point.sub(center).divideScalar(Math.max(size.x,size.y,size.z));
    return createModel(name,points);
}
export function createModel(name,points){
    return {name,points,roll:0,yaw:-.48,pitch:.12,zoom:1,anchor:{x:.5,y:.5},hands:[],holder:null,span:0,rotate:false,sprite:null};
}

const distance=(a,b,aspect)=>Math.hypot((a.x-b.x)*aspect,a.y-b.y);
// Match by wrist position: MediaPipe can swap the order of its two results.
function updateHands(previous,landmarks,aspect){
    const remaining=new Set(previous);
    const ordered=landmarks.map(hand=>{
        const wrist=hand[0];
        const midpoint={x:(hand[4].x+hand[8].x)/2,y:(hand[4].y+hand[8].y)/2};
        return {wrist,midpoint,ratio:distance(hand[4],hand[8],aspect)/Math.max(.001,distance(hand[0],hand[9],aspect))};
    });
    const pairs=ordered.flatMap(input=>previous.map(state=>({input,state,gap:distance(input.wrist,state.wrist,aspect)}))).sort((a,b)=>a.gap-b.gap);
    for(const {input,state,gap} of pairs){
        if(gap<.30 && !input.state && remaining.delete(state))input.state=state;
    }
    return ordered.map(({state,wrist,midpoint,ratio})=>{
        state??={closed:false,point:midpoint};
        const wasClosed=state.closed;
        state.closed=ratio<(wasClosed ? .56 : .34);
        state.justClosed=state.closed&&!wasClosed;
        state.wrist=wrist;
        state.point={x:state.point.x+.55*(midpoint.x-state.point.x),y:state.point.y+.55*(midpoint.y-state.point.y)};
        return state;
    });
}
export function trackHologram(model,hands,aspect,now=performance.now()){
    const dt=Math.max(.016,Math.min(.12,(now-(model.sampleTime??now))/1000));
    model.sampleTime=now;
    const previousHolder=model.holder;
    model.hands=updateHands(model.hands,hands,aspect);
    const closed=model.hands.filter(hand=>hand.closed);
    let held=model.holder;
    if(!closed.includes(held)){
        held=closed.find(hand=>hand.justClosed && distance(hand.point,model.anchor,aspect)<.19*model.zoom+.035);
        if(!held && model.span && closed.length===1)held=closed[0];
        model.holder=held;
        model.lastPoint=held?.point;
        model.span=0;
    }
    if(!held){
        if(previousHolder && model.throwEnabled && model.hands.includes(previousHolder) && !model.rotate
            && Math.hypot(model.vx||0,model.vy||0)>.75) model.flying=true;
        return;
    }
    model.flying=false;
    const other=closed.find(hand=>hand!==held);
    if(other){
        const span=Math.max(.025,distance(held.point,other.point,aspect));
        const angle=Math.atan2(other.point.y-held.point.y,(other.point.x-held.point.x)*aspect);
        if(model.span){
            model.zoom=Math.min(4,Math.max(.3,model.zoom*span/model.span));
            model.roll+=Math.atan2(Math.sin(angle-model.angle),Math.cos(angle-model.angle));
        }
        model.angle=angle;
        model.vx=model.vy=0;
        model.span=span;
    }else if(!model.span){
        const dx=held.point.x-model.lastPoint.x,dy=held.point.y-model.lastPoint.y;
        model.vx=dx/dt;model.vy=dy/dt;
        if(model.rotate){model.yaw+=dx*10;model.pitch+=dy*8;}
        else{
            model.anchor.x=Math.max(0,Math.min(1,model.anchor.x+dx));
            model.anchor.y=Math.max(0,Math.min(1,model.anchor.y+dy));
        }
    }else model.span=0;
    model.lastPoint=held.point;
}

function renderSprite(model,canvas){
    if(canvas.width!==640 || canvas.height!==640)canvas.width=canvas.height=640;
    const ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,640,640);
    const scale=320,originX=320,originY=320;
    const cy=Math.cos(model.yaw),sy=Math.sin(model.yaw),cx=Math.cos(model.pitch),sx=Math.sin(model.pitch);
    const paths=[new Path2D(),new Path2D(),new Path2D()];
    let ax,ay,az;
    for(let i=0;i<model.points.length;i++){
        const p=model.points[i],x=p.x*cy+p.z*sy,z=p.z*cy-p.x*sy;
        const depth=z*cx+p.y*sx, k=scale/(1-depth*.32);
        const px=originX+x*k,py=originY-(p.y*cx-z*sx)*k;
        if(i%2===0){ax=px;ay=py;az=depth;}
        else{const path=paths[depth+az<-.16?0:depth+az>.22?2:1];path.moveTo(ax,ay);path.lineTo(px,py);}
    }
    ctx.save();
    const colors=['rgba(66,161,209,.28)','rgba(80,220,245,.66)','rgba(181,255,255,.96)'];
    paths.forEach((path,i)=>{ctx.strokeStyle=colors[i];ctx.lineWidth=1+i*.45;ctx.stroke(path);});
    ctx.restore();
    model.sprite=canvas;
    model.spriteYaw=model.yaw;model.spritePitch=model.pitch;
}

export function advanceThrow(model,dt){
    if(!model.flying)return;
    model.anchor.x=Math.max(0,Math.min(1,model.anchor.x+model.vx*dt));
    model.anchor.y=Math.max(0,Math.min(1,model.anchor.y+model.vy*dt));
    const friction=Math.exp(-6*dt);
    model.vx*=friction;model.vy*=friction;
    if(Math.hypot(model.vx,model.vy)<.025)model.flying=false;
}

export function drawHologram(layer,model,display=model){
    const canvas=layer.firstElementChild;
    if(model.sprite!==canvas || model.spriteYaw!==model.yaw || model.spritePitch!==model.pitch)renderSprite(model,canvas);
    layer.style.transform='translate3d('+display.x*100+'%,'+display.y*100+'%,0)';
    canvas.style.transform='translate(-50%,-50%) scale('+display.zoom+')'+(model.roll?' rotate('+model.roll+'rad)':'');
}
