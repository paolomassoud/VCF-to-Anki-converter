function unfoldVCardLines(text) {
    const norm = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    return norm.replace(/\n[ \t]/g, m => m.slice(1));
}

function splitCards(unfolded) {
    const blocks = [], lines = unfolded.split(/\n/);
    let cur = null;
    for (const raw of lines) {
        const line = raw.trimEnd();
        if (/^BEGIN:VCARD$/i.test(line)) { cur = []; continue; }
        if (cur && /^END:VCARD$/i.test(line)) { blocks.push(cur); cur = null; continue; }
        if (cur) cur.push(line);
    }
    return blocks;
}

function decodeQuotedPrintableUTF8(str) {
    const bytes = [];
    str.replace(/=([A-Fa-f0-9]{2})|([^=]+)/g, (m, hex, text) => {
        if (hex) bytes.push(parseInt(hex, 16));
        else if (text) for (let i = 0; i < text.length; i++) bytes.push(text.charCodeAt(i));
    });
    return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
}

function decodeValue(value, params) {
    const p = params.toUpperCase();
    if (/ENCODING=QUOTED-PRINTABLE/.test(p)) return decodeQuotedPrintableUTF8(value.replace(/=\n/g, ""));
    return value.replace(/\\,/g, ',').replace(/\\;/g, ';');
}

function pickName(fields) {
    if (fields.fn) return fields.fn;
    if (fields.n) {
        const parts = fields.n.split(';');
        return [parts[3], parts[1], parts[2], parts[0], parts[4]].filter(Boolean).join(' ').trim();
    }
    return null;
}

function cleanPhone(num) {
    let s = num.replace(/^tel:/i, '').trim();
    return s; 
}

function parseVCard(text) {
    const unfolded = unfoldVCardLines(text);
    const cards = splitCards(unfolded);
    const results = [];
    for (const lines of cards) {
        const fields = { fn: null, n: null, tels: [] };
        for (const line of lines) {
            const m = line.match(/^([^:;]+)([^:]*)\:(.*)$/);
            if (!m) continue;
            const key = m[1].toUpperCase();
            const params = m[2] || '';
            const value = decodeValue(m[3] || '', params);
            if (key === 'FN') fields.fn = value.trim();
            else if (key === 'N') fields.n = value;
            else if (key === 'TEL') fields.tels.push(value.trim());
        }
        const name = pickName(fields);
        const phones = fields.tels.flatMap(t => t.split(',').map(x => cleanPhone(x))).filter(Boolean); 
        if (name && phones.length) results.push({ name, phones: [...new Set(phones)] });
    }
    return results;
}

function escapeHtml(s) {
    return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
}

function toTSV(rows) {
    const sep = "\t";
    const bom = "\uFEFF";
    const text = rows.map(r => `${r.front}${sep}${r.back}`).join("\n");
    return new Blob([bom + text], { type: 'text/tab-separated-values;charset=utf-8' });
}

const fileInput = document.getElementById('vcfFile');
const parseBtn = document.getElementById('parseBtn');
const statsEl = document.getElementById('stats');
const previewBody = document.getElementById('previewBody');
const downloadBtn = document.getElementById('downloadBtn');

let lastRows = [];

parseBtn.addEventListener('click', async () => {
    const file = fileInput.files?.[0];
    if (!file) return alert('Choose a .vcf file');
    const buffer = await file.arrayBuffer();
    const text = new TextDecoder("utf-8").decode(buffer);
    const contacts = parseVCard(text);
    const rows = contacts.flatMap(c => c.phones.map(p => ({ front: c.name, back: p })));
    lastRows = rows;
    statsEl.textContent = `Parsed ${contacts.length} contacts to ${rows.length} cards.`;
    previewBody.innerHTML = rows.map(r => `<tr><td>${escapeHtml(r.front)}</td><td>${escapeHtml(r.back)}</td></tr>`).join('');
    downloadBtn.disabled = rows.length === 0;
});

downloadBtn.addEventListener('click', () => {
    if (!lastRows.length) return;
    const blob = toTSV(lastRows);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Contacts_Anki.tsv';
    a.click();
});