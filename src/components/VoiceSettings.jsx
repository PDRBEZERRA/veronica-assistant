import React, {useEffect, useState} from 'react';
import {Volume2} from 'lucide-react';

export default function VoiceSettings({socket, preview}) {
    const [options, setOptions] = useState(null);
    const [voice, setVoice] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
        let active = true;
        async function load() {
            try {
                const result = await socket.timeout(12000).emitWithAck('voice_options');
                if (active) { setOptions(result); setVoice(result.voice); setError(result.error || ''); }
            } catch {
                if (active) setError('O servidor local precisa estar atualizado e conectado para selecionar a voz.');
            }
        }
        function changed(settings) { if (settings.voice) setVoice(settings.voice); }
        function offline() { setOptions(null); setError('Aguardando o servidor local.'); }
        socket.on('settings', changed);
        socket.on('connect', load);
        socket.on('disconnect', offline);
        if (socket.connected) load(); else offline();
        return () => { active = false; socket.off('settings', changed); socket.off('connect', load); socket.off('disconnect', offline); };
    }, [socket]);

    async function select(mode, name) {
        setBusy(true);
        try {
            const result = await socket.timeout(12000).emitWithAck('select_voice', {mode, name});
            if (result.error) throw Error(result.error);
            setVoice(result.voice); setError('');
        } catch (err) {
            setError(err.message || 'Falha ao salvar a voz.');
        } finally { setBusy(false); }
    }
    const local = voice?.mode === 'windows';
    return <section className="voice-settings">
        <h3><Volume2 size={15}/> Voz da Veronica</h3>
        {options && voice ? <>
            <label>Reproduzir com<select value={voice.mode} disabled={busy} onChange={e => {
                const mode = e.target.value;
                const installed = options.local.find(v => v.name === voice.windows) || options.local[0];
                select(mode, mode === 'windows' ? installed?.name : voice.gemini);
            }}>
                <option value="gemini">Gemini Live</option>
                <option value="windows" disabled={!options.local.length}>Voz do Windows</option>
            </select></label>
            <label>Voz<select value={local ? voice.windows : voice.gemini} disabled={busy} onChange={e => select(voice.mode, e.target.value)}>
                {local ? options.local.map(v => <option value={v.name} key={v.name}>{v.name} · {v.lang}</option>)
                       : options.gemini.map(name => <option key={name}>{name}</option>)}
            </select></label>
            {local ? <button type="button" disabled={busy} onClick={() => preview('Olá! Eu sou a Veronica. Esta é a minha voz neste computador.')}>Ouvir amostra</button>
                   : <p>O timbre do Gemini é aplicado ao iniciar a próxima sessão de voz.</p>}
        </> : !error && <p>Buscando vozes…</p>}
        {error && <p role="alert">{error}</p>}
    </section>;
}
