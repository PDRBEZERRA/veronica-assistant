import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Vector3 } from 'three';
import { fromPoints, createModel } from './hologram';

const cache = new Map();
async function readEdges(prop) {
    const url = new URL('./hologramas/'+prop.file+'.glb',document.baseURI);
    let bytes;
    if (url.protocol==='file:') {
        const data=await window.require('fs/promises').readFile(window.require('url').fileURLToPath(url));
        bytes=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
    } else {
        const response=await fetch(url);
        if (!response.ok) throw Error('Modelo indisponível: '+prop.name);
        bytes=await response.arrayBuffer();
    }
    const {scene}=await new GLTFLoader().parseAsync(bytes,'');
    scene.updateMatrixWorld(true);
    const points=[];
    scene.traverse(mesh=>{
        if (!mesh.isMesh) return;
        const geo=mesh.geometry,index=geo.index?.array;
        const count=geo.attributes.position.count, n=index?.length ?? count;
        const vertices=new Map(), edges=new Set();
        function vertex(i){
            if (!vertices.has(i)) vertices.set(i,mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld));
            return vertices.get(i);
        }
        for(let i=0;i+2<n;i+=3){
            for(let k=0;k<3;k++){
                const a=index?.[i+k] ?? i+k,b=index?.[i+(k+1)%3] ?? i+(k+1)%3;
                const key=Math.min(a,b)*count+Math.max(a,b);
                if(!edges.has(key)){edges.add(key);points.push(vertex(a).clone(),vertex(b).clone());}
            }
        }
        geo.dispose();
        for(const mat of [].concat(mesh.material)) mat.dispose();
        mesh.skeleton?.dispose();
    });
    if(!points.length) throw Error('O modelo não contém uma malha.');
    return fromPoints(prop.name,points).points;
}
export async function loadProp(prop){
    if(!cache.has(prop.file)) cache.set(prop.file,readEdges(prop).catch(e=>{cache.delete(prop.file);throw e;}));
    return createModel(prop.name,await cache.get(prop.file));
}
