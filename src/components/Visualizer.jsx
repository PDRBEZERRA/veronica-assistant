import React, { useEffect, useRef } from 'react';

const TAU = Math.PI * 2;
const STEPS = 96;

// The major axes span a half-turn: a circle's projected axis repeats after π.
const orbits = Array.from({ length: 7 }, (_, i) => ({
    node: i * Math.PI / 7,
    incline: [.97, 1.29, .69, 1.18, .47, 1.25, .87][i],
    phase: i * 2.39996,
    speed: (i % 2 ? -1 : 1) * (1.15 + .13 * i),
    tint: [4, -12, 8, -27, 0, -7, 12][i],
}));

function paintOrbit(ctx, orbit, angle, radius, front, hue, activity) {
    const node = orbit.node + angle * .30;
    const incline = orbit.incline + .11 * Math.sin(angle * .6 + orbit.phase);
    const cn = Math.cos(node), sn = Math.sin(node);
    const ci = Math.cos(incline), si = Math.sin(incline);
    const tint = Number(hue) + orbit.tint;
    function point(t) {
        const x = Math.cos(t), y = Math.sin(t);
        const z = y * si;
        const scale = radius / (1 - z * .13);
        return { x: (x * cn - y * ci * sn) * scale, y: (x * sn + y * ci * cn) * scale, z };
    }

    // Draw the far halves of all circles before the near halves and their particles.
    const start = front ? 0 : Math.PI;
    ctx.beginPath();
    for (let i = 0; i <= STEPS / 2; i++) {
        const p = point(start + TAU * i / STEPS);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = `hsla(${tint},85%,${front ? 78 : 66}%,${(front ? .66 : .28) + activity * .08})`;
    ctx.lineWidth = Math.max(.65, radius * (front ? .007 : .0048));
    ctx.stroke();

    for (let i = 0; i < 3; i++) {
        const t = orbit.phase + i * TAU / 3 + angle * orbit.speed;
        const p = point(t);
        if ((p.z >= 0) !== front) continue;
        const depth = (1 + p.z) / 2;
        const dot = Math.max(.8, radius * (i === 0 ? .022 : .009) * (.62 + depth));
        if (i === 0) {
            const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, dot * 4.6);
            glow.addColorStop(0, `hsla(${tint},100%,83%,.92)`);
            glow.addColorStop(.25, `hsla(${tint},100%,69%,.52)`);
            glow.addColorStop(1, `hsla(${tint},100%,65%,0)`);
            ctx.fillStyle = glow;
            ctx.fillRect(p.x - dot * 4.6, p.y - dot * 4.6, dot * 9.2, dot * 9.2);
        }
        ctx.fillStyle = `hsla(${tint},96%,${73 + 23 * depth}%,${.48 + .50 * depth})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, dot, 0, TAU);
        ctx.fill();
    }
}

export default function Visualizer({ speaking, intensity, width, height, hue = 269, playback }) {
    const canvasRef = useRef(null);
    const voice = useRef({ speaking, intensity });
    const animation = useRef({ angle: .4, beat: 0, activity: 0, level: 0 });
    useEffect(() => { voice.current = { speaking, intensity }; }, [speaking, intensity]);
    useEffect(() => {
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const size = Math.max(1, Math.min(width, height));
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = canvas.height = Math.round(size * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, size * dpr / 2, size * dpr / 2);
        const reduced = matchMedia('(prefers-reduced-motion: reduce)');
        let frame = 0, last = performance.now();
        function draw(now) {
            const state = animation.current;
            if (now - last < 32) {
                frame = requestAnimationFrame(draw);
                return;
            }
            const dt = Math.min((now - last) / 1000, .2);
            last = now;
            const input=playback?.current??voice.current;
            const target = input.speaking ? 1 : 0;
            state.activity += (target - state.activity) * (1 - Math.exp(-dt * (target ? 10 : 6)));
            state.level += ((input.intensity || 0) * target - state.level) * (1 - Math.exp(-dt * 12));
            const motion = reduced.matches ? .35 : 1;
            state.angle += dt * motion * (.62 + .45 * state.activity);
            state.beat += dt * motion * 7;
            const pulse = motion * (
                .006 + .008 * (1 - Math.cos(state.beat)) +
                state.activity * (.015 + .09 * (1 - Math.cos(state.beat))) +
                .04 * state.level
            );
            const radius = size * .355 * (1 + pulse);
            ctx.clearRect(-size / 2, -size / 2, size, size);
            for (const front of [false, true]) {
                for (const orbit of orbits) paintOrbit(ctx, orbit, state.angle, radius, front, hue, state.activity);
            }
            frame = requestAnimationFrame(draw);
        }
        draw(performance.now());
        return () => cancelAnimationFrame(frame);
    }, [width, height, hue, playback]);
    return <canvas ref={canvasRef} style={{ width: Math.min(width, height), maxWidth: '100%', height: 'auto' }}
        role="img" aria-label="Partículas em órbitas circulares em vários planos ao redor de um centro vazio" />;
}
