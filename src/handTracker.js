import {FilesetResolver, HandLandmarker} from '@mediapipe/tasks-vision';
import loader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import wasm from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';
import basicLoader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url';
import basicWasm from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url';

export const HAND_CONNECTIONS = HandLandmarker.HAND_CONNECTIONS;

export async function createTracker(){
    const simd=await FilesetResolver.isSimdSupported();
    const binary=new URL(simd?wasm:basicWasm,document.baseURI);
    const files={wasmLoaderPath:new URL(simd?loader:basicLoader,document.baseURI).href,
        wasmBinaryPath:binary.href};
    const model=new URL('./hand_landmarker.task',document.baseURI);
    const bytes=model.protocol==='file:'?await window.require('fs/promises').readFile(window.require('url').fileURLToPath(model)):
        new Uint8Array(await (await fetch(model)).arrayBuffer());
    const options={runningMode:'VIDEO',numHands:2,baseOptions:{modelAssetBuffer:bytes,delegate:'GPU'}};
    // Chromium can fetch Vite URLs directly. For packaged files, give the
    // browser loader a fetchable URL backed by the exact emitted WASM bytes.
    let objectUrl;
    if(binary.protocol==='file:'){
        const buffer=await window.require('fs/promises').readFile(window.require('url').fileURLToPath(binary));
        objectUrl=URL.createObjectURL(new Blob([buffer],{type:'application/wasm'}));
        files.wasmBinaryPath=objectUrl;
    }
    try{
        try{return await HandLandmarker.createFromOptions(files,options);}
        catch{options.baseOptions.delegate='CPU';return await HandLandmarker.createFromOptions(files,options);}
    }finally{if(objectUrl)URL.revokeObjectURL(objectUrl);}
}