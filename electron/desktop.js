const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { promisify } = require('node:util');
const { zipSync, strToU8 } = require('fflate');

const run = promisify(execFile);
const labels = {
    abrir_app: 'Abrir aplicativo', criar_pasta: 'Criar pasta', criar_txt: 'Criar arquivo TXT',
    criar_docx: 'Criar documento Word', editar_txt: 'Editar arquivo TXT', apagar_arquivo: 'Mover arquivo para a Lixeira',
    desinstalar: 'Desinstalar programa', enviar_email: 'Enviar e-mail',
};

function value(input, field) {
    if (typeof input !== 'string' || !input.trim()) throw Error('Informe ' + field + '.');
    return input.trim();
}

function normalized(text) {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

async function windows(action, fields = {}) {
    const script = await fs.readFile(path.join(__dirname, 'windows-actions.ps1'), 'utf8');
    const executable = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const result = await new Promise((resolve, reject) => {
        const proc = execFile(executable, ['-NoProfile', '-NonInteractive', '-Command', script.trimStart()],
            { windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' },
            (error, output) => error ? reject(Error('O Windows não confirmou a operação. Confira o aplicativo antes de repetir.')) : resolve(output));
        proc.stdin.on('error', () => {});
        proc.stdin.end(JSON.stringify({ action, ...fields }));
    });
    return JSON.parse(result);
}

function choose(entries, requested) {
    const query = normalized(value(requested, 'o nome do aplicativo'));
    const exact = entries.filter(item => normalized(item.Name) === query ||
        (item.DisplayVersion && normalized(item.Name + ' ' + item.DisplayVersion) === query));
    const matches = exact.length ? exact : entries.filter(item => normalized(item.Name).includes(query));
    if (!matches.length) throw Error('Não encontrei esse programa instalado. Confira o nome no Windows.');
    if (matches.length !== 1) throw Error('Encontrei mais de uma correspondência. Especifique o programa: ' +
        matches.slice(0, 7).map(m => [m.Name, m.DisplayVersion].filter(Boolean).join(' ')).join(', '));
    return matches[0];
}

function filePath(input, app, extension) {
    const name = value(input, 'o caminho').replaceAll('/', '\\');
    const parts = name.split('\\');
    if (/^\\\\|^[A-Za-z]:(?!\\)|^\\(?!\\)/.test(name) || parts.some((p, i) =>
        p === '..' || (i || !/^[A-Za-z]:$/.test(p)) &&
        (/[<>:"|?*\x00-\x1f]/.test(p) || /[ .]$/.test(p) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))) {
        throw Error('Informe um caminho local do Windows com nome de arquivo válido.');
    }
    const aliases = { desktop:'desktop', 'area de trabalho':'desktop', documentos:'documents', documents:'documents', downloads:'downloads' };
    const first = normalized(parts[0]);
    const folder = Object.hasOwn(aliases, first) ? aliases[first] : null;
    let target = path.isAbsolute(name) ? path.normalize(name) :
        path.join(app.getPath(folder || 'desktop'), ...(folder ? parts.slice(1) : parts));
    if (!path.basename(target) || (folder && parts.length === 1)) throw Error('Informe o nome do item dentro da pasta.');
    if (extension && !path.extname(target)) target += extension;
    if (extension && path.extname(target).toLowerCase() !== extension) throw Error('Use a extensão ' + extension + '.');
    return target;
}

function docx(text) {
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw Error('O documento contém caracteres de controle inválidos.');
    const esc = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const body = text.split(/\r\n|\n|\r/).map(line => '<w:p><w:r>' + line.split('\t').map(t =>
        '<w:t xml:space="preserve">' + esc(t) + '</w:t>').join('<w:tab/>') + '</w:r></w:p>').join('');
    return zipSync({
        '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
        '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
        'word/document.xml': strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '<w:sectPr/></w:body></w:document>'),
    });
}

function updatedText(original, replacement, old) {
    let encoding = 'utf-8', bom = 0;
    if (original.subarray(0, 2).equals(Buffer.from([255,254]))) { encoding = 'utf-16le'; bom = 2; }
    else if (original.subarray(0, 3).equals(Buffer.from([239,187,191]))) bom = 3;
    let text;
    try { text = new TextDecoder(encoding, { fatal: true }).decode(original.subarray(bom)); }
    catch { throw Error('A codificação do TXT não foi reconhecida. Salve em UTF-8 ou UTF-16 LE antes de editar.'); }
    if (text.includes('\0')) throw Error('O conteúdo do arquivo não parece ser texto.');
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const newText = replacement.replace(/\r\n|\r|\n/g, eol);
    let result = newText;
    if (old) {
        const find = old.replace(/\r\n|\r|\n/g, eol);
        const start = text.indexOf(find);
        if (start < 0 || text.indexOf(find, start + 1) >= 0) throw Error('Indique um trecho que apareça exatamente uma vez no TXT.');
        result = text.slice(0,start) + newText + text.slice(start + find.length);
    }
    return Buffer.concat([original.subarray(0,bom), Buffer.from(result, encoding === 'utf-16le' ? 'utf16le' : 'utf8')]);
}

async function plan(args, { app, shell }) {
    const { acao, alvo, conteudo, trecho_anterior, assunto } = args;
    if (!Object.hasOwn(labels, acao)) throw Error('Ação desconhecida.');
    if (acao === 'abrir_app' || acao === 'desinstalar') {
        const opening = acao === 'abrir_app';
        const entry = choose(await windows(opening ? 'apps' : 'packages'), alvo);
        const details = [entry.Name, entry.DisplayVersion, entry.Publisher].filter(Boolean).join('\n');
        return { details, execute: async () => {
            if (opening) {
                await run(path.join(process.env.SystemRoot, 'explorer.exe'), ['shell:AppsFolder\\' + entry.AppID])
                    .catch(error => { if (error.code !== 1) throw error; }); // Explorer may hand off to its existing process.
                return 'Abertura solicitada ao Windows: ' + entry.Name;
            }
            const current = choose(await windows('packages'), alvo);
            if (current.PSPath !== entry.PSPath || current.PackageFullName !== entry.PackageFullName || current.DisplayVersion !== entry.DisplayVersion)
                throw Error('A instalação mudou. Solicite a desinstalação novamente.');
            if (entry.PackageFullName) {
                await windows('removePackage', {package:entry.PackageFullName});
                return 'Aplicativo removido desta conta do Windows: ' + entry.Name;
            }
            const flags = ['uninstall','--name',entry.Name,'--exact','--interactive'];
            if (entry.DisplayVersion) flags.push('--version',entry.DisplayVersion);
            const exe = path.join(process.env.LOCALAPPDATA,'Microsoft','WindowsApps','winget.exe');
            try { await run(exe, flags, { windowsHide:true, maxBuffer: 4 * 1024 * 1024 }); }
            catch { throw Error('O Windows não confirmou a desinstalação pelo WinGet. Confira Aplicativos instalados.'); }
            const remaining = await windows('packages');
            if (remaining.some(item => item.PSPath === entry.PSPath)) return 'O desinstalador terminou. O programa ainda aparece na lista do Windows.';
            return 'Desinstalação concluída: ' + entry.Name;
        }};
    }
    if (acao === 'enviar_email') {
        const recipient = value(alvo, 'o e-mail do destinatário');
        if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(recipient)) throw Error('Informe um único endereço de e-mail.');
        const subject = value(assunto, 'o assunto');
        const body = value(conteudo, 'o texto da mensagem');
        if (/[\r\n]/.test(subject)) throw Error('O assunto deve ocupar uma linha.');
        return { details: 'Para: ' + recipient + '\nAssunto: ' + subject + '\n\n' + body, execute: async () => {
            const result = await windows('email', {recipient, subject, body});
            if (result.submitted) return 'E-mail encaminhado para envio pelo Outlook.';
            await shell.openExternal('mailto:' + recipient + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body));
            return 'Rascunho aberto no aplicativo de e-mail. Clique em Enviar para concluir.';
        }};
    }

    const editing = acao === 'editar_txt', deleting = acao === 'apagar_arquivo';
    const extension = acao === 'criar_docx' ? '.docx' : ['editar_txt','criar_txt'].includes(acao) ? '.txt' : '';
    const requested = filePath(alvo, app, extension);
    const parent = await fs.realpath(path.dirname(requested));
    const target = path.join(parent, path.basename(requested));
    const info = await fs.lstat(target).catch(e => { if (e.code !== 'ENOENT') throw e; });
    if (editing || deleting) {
        if (!info?.isFile() || info.isSymbolicLink()) throw Error('Informe um arquivo existente: ' + target);
    } else if (info) throw Error('Já existe um item nesse caminho: ' + target);
    if (!deleting && acao !== 'criar_pasta' && typeof conteudo !== 'string') throw Error('Informe o conteúdo do arquivo.');
    const original = editing ? await fs.readFile(target) : null;
    const output = editing ? updatedText(original, conteudo, trecho_anterior) : null;
    let details = target;
    if (editing) details += trecho_anterior ? '\n\nSubstituir:\n' + trecho_anterior + '\n\nPor:\n' + conteudo : '\n\nSubstituir todo o texto por:\n' + conteudo;
    else if (typeof conteudo === 'string' && !deleting) details += '\n\n' + conteudo;
    return { details, execute: async () => {
        if (await fs.realpath(path.dirname(requested)) !== parent) throw Error('O destino mudou. Peça a ação novamente.');
        const unchanged = async () => {
            const now = await fs.lstat(target);
            if (!now.isFile() || now.ino !== info.ino || now.size !== info.size || now.mtimeMs !== info.mtimeMs ||
                (editing && !(await fs.readFile(target)).equals(original))) throw Error('O arquivo mudou durante a autorização.');
        };
        if (acao === 'criar_pasta') { await fs.mkdir(target); return 'Pasta criada: ' + target; }
        if (deleting) { await unchanged(); await shell.trashItem(target); return 'Arquivo movido para a Lixeira: ' + target; }
        const temp = path.join(parent, '.veronica-' + randomUUID() + '.tmp');
        const data = editing ? output : acao === 'criar_docx' ? docx(conteudo) : Buffer.from(conteudo);
        await fs.writeFile(temp, data, {flag:'wx'}).catch(async err => { if (err.code !== 'EEXIST') await fs.rm(temp,{force:true}); throw err; });
        try {
            if (editing) { await unchanged(); await fs.rename(temp, target); }
            else await fs.copyFile(temp, target, require('node:fs').constants.COPYFILE_EXCL);
        } finally { await fs.rm(temp, {force:true}); }
        return (editing ? 'Texto atualizado: ' : 'Arquivo criado: ') + target;
    }};
}

let pending = false;
async function desktopAction(args, environment, approve) {
    if (pending) return {error:'Já existe uma ação do computador em andamento.'};
    pending = true;
    try {
        const action = await plan(args, environment);
        if (!await approve(labels[args.acao], action.details)) return {cancelado:true, mensagem:'Ação cancelada.'};
        return {mensagem:await action.execute()};
    } catch (err) { return {error:err.message}; }
    finally { pending = false; }
}

module.exports = { desktopAction };
