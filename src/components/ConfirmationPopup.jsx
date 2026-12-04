import Surface from './Surface';
import { TOOLS } from './SettingsWindow';
import React from 'react';

const ConfirmationPopup = ({ request, onConfirm, onDeny }) => {
    if (!request) return null;
    const calendarAction = request.tool === 'criar_lembrete' || request.tool === 'criar_compromisso';
    const item = request.args && typeof request.args === 'object' ? request.args : {};
    const itemDate = typeof item.data === 'string' ? item.data : '';
    const itemTitle = typeof item.titulo === 'string' ? item.titulo : '';
    const itemTime = typeof item.hora === 'string' ? item.hora : '';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(itemDate) ? new Date(itemDate+'T12:00:00') : null;
    const dateLabel = date && date.toISOString().slice(0,10) === itemDate
        ? date.toLocaleDateString('pt-BR',{weekday:'long',day:'2-digit',month:'long',year:'numeric'})
        : itemDate || 'Data não informada';
    const reminder = request.tool === 'criar_lembrete';

    return (
        <Surface className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <div className="relative w-full max-w-lg p-8 bg-black/90 border border-violet-500/30 rounded-3xl shadow-[0_0_50px_rgba(179,135,253,0.15)] backdrop-blur-2xl transform transition-all scale-100">


                {/* Header with Icon */}
                <div className="flex items-center gap-4 mb-6 relative z-10">
                    <div className="p-3 rounded-full bg-violet-900/30 border border-violet-500/50 text-violet-400 shadow-[0_0_15px_rgba(179,135,253,0.2)]">
                        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-violet-400 tracking-wider font-mono drop-shadow-sm">
                            {calendarAction ? 'CONFIRMAR AGENDAMENTO' : 'AUTORIZAÇÃO NECESSÁRIA'}
                        </h2>
                        <p className="text-xs text-violet-600 font-mono tracking-widest uppercase">
                            {calendarAction ? 'Confirmação de Veronica' : 'Solicitação de Veronica'}
                        </p>
                    </div>
                </div>

                {/* Content */}
                <div className="mb-8 space-y-4 relative z-10">
                    <p className="text-gray-300 leading-relaxed text-sm">
                        {calendarAction
                            ? 'Confira os dados. Nada será salvo se você negar; ao confirmar, a Veronica salvará localmente e informará o estado da sincronização com o Google.'
                            : 'Confira a ação e os parâmetros antes de autorizar.'}
                    </p>

                    <div className="space-y-2">
                        <div className="bg-violet-950/30 border border-violet-800/50 rounded-xl overflow-hidden">
                            <div className="bg-violet-900/40 px-4 py-2 border-b border-violet-800/50 flex justify-between items-center">
                                <span className="text-xs text-violet-400 font-bold uppercase tracking-wider">{calendarAction?'Ação':'Função'}</span>
                            </div>
                            <div className="p-4">
                                <div className="text-white font-mono text-lg font-medium">{calendarAction?(reminder?'Salvar lembrete':'Salvar compromisso'):TOOLS.find(tool => tool.id === request.tool)?.label || request.tool}</div>
                            </div>
                        </div>

                        <div className="bg-violet-950/30 border border-violet-800/50 rounded-xl overflow-hidden">
                            <div className="bg-violet-900/40 px-4 py-2 border-b border-violet-800/50 flex justify-between items-center">
                                <span className="text-xs text-violet-400 font-bold uppercase tracking-wider">{calendarAction?'Resumo':'Parâmetros'}</span>
                            </div>
                            <div className="p-4 bg-black/20">
                                {calendarAction
                                    ? <dl className="space-y-2 text-sm text-gray-200">
                                        <div><dt className="text-violet-400">Assunto</dt><dd>{itemTitle || 'Não informado'}</dd></div>
                                        <div><dt className="text-violet-400">Data</dt><dd>{dateLabel}</dd></div>
                                        <div><dt className="text-violet-400">Horário</dt><dd>{itemTime || 'Dia inteiro'}</dd></div>
                                    </dl>
                                    : <pre className="text-xs text-gray-300 font-mono overflow-x-auto whitespace-pre-wrap leading-relaxed">
                                        {JSON.stringify(request.args, null, 2)}
                                    </pre>}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Actions */}
                <div className="flex gap-4 relative z-10">
                    <button
                        onClick={onDeny}
                        className="flex-1 px-4 py-3.5 rounded-xl border border-red-500/30 bg-red-950/40 text-red-400 hover:bg-red-900/60 hover:border-red-500 hover:text-red-300 transition-all duration-200 font-bold tracking-wider uppercase text-xs"
                    >
                        {calendarAction ? 'Não salvar' : 'Negar'}
                    </button>
                    <button
                        onClick={onConfirm}
                        className="flex-1 px-4 py-3.5 rounded-xl border border-violet-500/30 bg-violet-950/40 text-violet-400 hover:bg-violet-900/60 hover:border-violet-400 hover:text-violet-300 transition-all duration-200 font-bold tracking-wider uppercase text-xs shadow-[0_0_20px_rgba(179,135,253,0.1)] hover:shadow-[0_0_30px_rgba(179,135,253,0.25)] relative overflow-hidden group"
                    >
                        <span className="relative z-10">{calendarAction ? 'Salvar' : 'Autorizar'}</span>
                        <div className="absolute inset-0 bg-violet-400/10 translate-y-full group-hover:translate-y-0 transition-transform duration-300"></div>
                    </button>
                </div>
            </div>
        </Surface>
    );
};

export default ConfirmationPopup;
