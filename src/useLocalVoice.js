import { useCallback, useEffect, useRef, useState } from 'react';

export function useLocalVoice(socket, speakerId, enabled, onError) {
    const [speaking, setSpeaking] = useState(false);
    const current = useRef({ mode: 'gemini' });
    const generation = useRef(0);
    const player = useRef(null);
    const latest = useRef({});
    latest.current = {speakerId, enabled, onError};

    const cancel = useCallback(() => {
        generation.current++;
        if (player.current) {
            player.current.audio.pause();
            URL.revokeObjectURL(player.current.url);
            player.current = null;
        }
        setSpeaking(false);
    }, []);

    const speak = useCallback(async (text, tom = 'neutro') => {
        cancel();
        if (!text || !latest.current.enabled || current.current.mode !== 'windows' || !socket.connected) return;
        const request = generation.current;
        try {
            const result = await socket.timeout(35000).emitWithAck('synthesize_reply', {text, tom});
            if (generation.current !== request) return;
            if (!result?.audio) throw Error(result?.error || 'O servidor não retornou áudio.');
            const url = URL.createObjectURL(new Blob([result.audio], {type:'audio/wav'}));
            const audio = new Audio(url);
            player.current = {audio, url};
            const finished = () => { if (request === generation.current) cancel(); };
            audio.onended = finished;
            audio.onerror = () => {
                if (request === generation.current) latest.current.onError('Falha ao reproduzir a voz do Windows.');
                finished();
            };
            if (latest.current.speakerId && audio.setSinkId) await audio.setSinkId(latest.current.speakerId);
            if (request !== generation.current) return;
            await audio.play();
            if (request === generation.current) setSpeaking(true);
        } catch (error) {
            if (request === generation.current) {
                cancel();
                latest.current.onError(error.message || 'Falha ao reproduzir a voz do Windows.');
            }
        }
    }, [socket, cancel]);

    useEffect(() => {
        function settings({voice}) {
            if (!voice) return;
            if (current.current.mode !== voice.mode || current.current.windows !== voice.windows) cancel();
            current.current = voice;
        }
        const reply = ({text, tom}) => text ? speak(text, tom) : cancel();
        socket.on('settings', settings);
        socket.on('local_speech', reply);
        socket.on('disconnect', cancel);
        if (socket.connected) socket.emit('get_settings');
        return () => {
            socket.off('settings', settings);
            socket.off('local_speech', reply);
            socket.off('disconnect', cancel);
            cancel();
        };
    }, [socket, cancel, speak]);
    useEffect(() => { if (!enabled) cancel(); }, [enabled, cancel]);
    return {speak, cancel, speaking};
}
