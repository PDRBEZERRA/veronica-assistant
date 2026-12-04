const gap=(a,b,aspect)=>Math.hypot((a.x-b.x)*aspect,a.y-b.y);
const size=(h,a)=>Math.max(.001,gap(h[0],h[9],a));
// The fingertips can shorten in the camera image when the palm is angled.
// Requiring all four fingers to pass a high ratio made the gesture unreliable.
const open=(h,a)=>[8,12,16,20].filter(i=>
    gap(h[0],h[i],a)>1.08*gap(h[0],h[i-2],a)
).length>=3;

export function palmsCommand(state,hands,aspect,now){
    if(hands.length!==2 || !hands.every(h=>open(h,aspect))){
        state.nearSince=null;state.armed=false;return false;
    }
    const [a,b]=hands, scale=(size(a,aspect)+size(b,aspect))/2;
    const distance=gap(a[9],b[9],aspect)/scale;
    if(distance<2.8){
        state.nearSince??=now;
        if(now-state.nearSince>=120)state.armed=true;
    }else if(distance>3.05){
        const trigger=state.armed;
        state.nearSince=null;state.armed=false;
        return Boolean(trigger);
    }
    return false;
}

// A tap completes on release. A held object and a held menu button have separate owners.
export function menuPinch(state,hand,aspect,target,now){
    if(!hand){state.closed=false;state.owner=null;state.first=null;return {capture:false};}
    const ratio=gap(hand[4],hand[8],aspect)/size(hand,aspect);
    const closed=ratio<(state.closed ? .56 : .34);
    if(closed && !state.closed){state.owner=target;state.started=now;}
    const owner=state.owner;
    let action=null;
    if(!closed && state.closed){
        if(owner && owner===target && now-state.started<500){
            if(state.first===owner && now-state.released<750){action=owner;state.first=null;}
            else{state.first=owner;state.released=now;}
        }else state.first=null;
        state.owner=null;
    }
    if(now-state.released>750 || (target && target!==state.first))state.first=null;
    state.closed=closed;
    return {capture:Boolean(owner || (!closed && target)),action,armed:state.first};
}
