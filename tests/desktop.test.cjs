const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { unzipSync, strFromU8 } = require('fflate');
const { desktopAction } = require('../electron/desktop');

test('ações no Windows respeitam o alvo, o conteúdo aprovado e a recusa', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'veronica-acoes-'));
    t.after(() => fs.rm(root, {recursive:true, force:true}));
    let trashed, approvals = 0;
    const env = {app:{getPath:() => root}, shell:{trashItem: async p => { trashed = p; }}};
    const perform = (acao, alvo, extra={}, approve=async () => true) => desktopAction({acao, alvo, ...extra}, env, approve);
    const deny = async () => { approvals++; return false; };
    const note = path.join(root, 'Pessoal', 'nota.txt');

    assert.ok((await perform('criar_pasta','Pessoal',{},deny)).cancelado);
    await assert.rejects(fs.stat(path.dirname(note)));
    assert.ok((await perform('criar_pasta','Pessoal')).mensagem);
    assert.ok((await perform('criar_txt','Pessoal/nota',{conteudo:'a\r\nb'})).mensagem);
    assert.ok((await perform('criar_txt',note,{conteudo:'outro'})).error);
    assert.ok((await perform('editar_txt',note,{trecho_anterior:'b',conteudo:'c'},deny)).cancelado);
    assert.equal(await fs.readFile(note,'utf8'),'a\r\nb');
    assert.ok((await perform('editar_txt',note,{trecho_anterior:'b',conteudo:'c'})).mensagem);
    assert.equal(await fs.readFile(note,'utf8'),'a\r\nc');
    const changed = await perform('editar_txt',note,{conteudo:'perdido'},async () => {
        await fs.writeFile(note,'edição de fora'); return true;
    });
    assert.ok(changed.error);
    assert.equal(await fs.readFile(note,'utf8'),'edição de fora');
    assert.ok((await perform('apagar_arquivo',note,{},deny)).cancelado);
    assert.equal(trashed,undefined);
    assert.ok((await perform('apagar_arquivo',note)).mensagem);
    assert.equal(trashed,note);
    assert.ok((await perform('criar_docx','Pessoal/relatório',{conteudo:'Um & dois\nAção'})).mensagem);
    const content = unzipSync(await fs.readFile(path.join(root,'Pessoal','relatório.docx')));
    assert.match(strFromU8(content['word/document.xml']), /Um &amp; dois/);
    assert.ok((await perform('enviar_email','usuario@example.invalid',{assunto:'Teste',conteudo:'Rascunho'},deny)).cancelado);
    assert.equal(approvals,4);
});
