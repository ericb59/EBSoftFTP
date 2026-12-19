'use strict';
/* EBSoftFTP — relais MCP lancé par le client d'IA (Claude, ChatGPT / Codex…).

   Il est démarré avec le programme d'EBSoftFTP en mode Node (ELECTRON_RUN_AS_NODE=1) :
       EBSoftFTP  …/src/main/mcp-stdio.js  [--userdata=<dossier des données>]
   Il parle MCP sur l'entrée et la sortie standard, et transmet chaque appel d'outil à l'application par un socket
   local (voir mcp.js). Selon le mode choisi dans les réglages :
     - relais : il se connecte à l'application ouverte ;
     - direct : il lance une instance d'EBSoftFTP sans fenêtre, qui s'arrête avec lui.
   Rien d'autre que du MCP ne doit sortir sur la sortie standard. */
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { TOOLS, INSTRUCTIONS, readSettings } = require('./mcp-defs');

const ROOT = path.join(__dirname, '..', '..');
const argOf = (k) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : ''; };
function defaultUserData() {
  const home = os.homedir();
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'EBSoftFTP');
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'EBSoftFTP');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'EBSoftFTP');
}
const USERDATA = argOf('userdata') || process.env.EBFTP_USERDATA || defaultUserData();
let VERSION = '0.0.0';
try { VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch (e) {}

// Réglages relus à chaque appel : l'utilisateur peut les changer pendant que l'IA travaille
function settings() {
  try { return readSettings((JSON.parse(fs.readFileSync(path.join(USERDATA, 'config.json'), 'utf8')).prefs || {}).mcp); }
  catch (e) { return readSettings(null); }
}

/* ------------------------------------------------ liaison avec l'application */
let link = null, child = null, nextId = 1;

function openLink(file, kind) {
  return new Promise((resolve, reject) => {
    let ep;
    try { ep = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return reject(new Error('no endpoint')); }
    const sock = net.connect(ep.socket);
    const l = { sock, kind, alive: false, wait: new Map() };
    let buf = '', settled = false;
    const fail = (e) => { l.alive = false; for (const w of l.wait.values()) w.reject(new Error('The connection to EBSoftFTP was lost.')); l.wait.clear(); if (link === l) link = null; if (!settled) { settled = true; reject(e || new Error('closed')); } };
    const timer = setTimeout(() => { sock.destroy(); fail(new Error('timeout')); }, 5000);
    sock.setEncoding('utf8');
    sock.on('connect', () => sock.write(JSON.stringify({ t: 'hello', token: ep.token }) + '\n'));
    sock.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(line); } catch (e) { continue; }
        if (m.t === 'ready') { clearTimeout(timer); l.alive = true; settled = true; resolve(l); }
        else if (m.t === 'result') { const w = l.wait.get(m.id); if (w) { l.wait.delete(m.id); w.resolve({ content: m.content, isError: m.isError || undefined }); } }
      }
    });
    sock.on('error', (e) => { clearTimeout(timer); fail(e); });
    sock.on('close', () => { clearTimeout(timer); fail(); });
  });
}

async function relayLink() {
  try { return await openLink(path.join(USERDATA, 'mcp-endpoint.json'), 'relay'); }
  catch (e) { throw new Error('EBSoftFTP is not open. In relay mode the app window must be running: ask the user to open EBSoftFTP, then try again. (They can switch to direct mode in Settings → AI assistants to work without the window.)'); }
}

async function directLink() {
  const file = path.join(USERDATA, 'mcp-direct-' + process.pid + '.json');
  try { fs.rmSync(file, { force: true }); } catch (e) {}
  if (!child) {
    const packed = /app\.asar$/.test(ROOT);
    const exe = process.versions.electron ? process.execPath : require('electron'); // lancé par node pendant le développement
    const env = Object.assign({}, process.env);
    delete env.ELECTRON_RUN_AS_NODE;
    if (argOf('userdata') || process.env.EBFTP_USERDATA) env.EBFTP_USERDATA = USERDATA;
    child = spawn(exe, (packed ? [] : [ROOT]).concat(['--mcp-direct=' + file]), { env, stdio: 'ignore', windowsHide: true });
    child.on('exit', () => { child = null; });
    child.on('error', () => { child = null; });
  }
  for (let i = 0; i < 300; i++) { // l'instance écrit ce fichier quand elle est prête
    if (fs.existsSync(file)) { try { return await openLink(file, 'direct'); } catch (e) { /* pas encore à l'écoute */ } }
    if (!child) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  stopChild();
  throw new Error('EBSoftFTP could not start in the background (direct mode).');
}
function stopChild() { if (child) { try { child.kill(); } catch (e) {} child = null; } }

async function call(client, tool, args) {
  const s = settings();
  if (!s.enabled) return { content: [{ type: 'text', text: 'Error: AI access (MCP) is turned off in EBSoftFTP. The user enables it in EBSoftFTP → Settings → AI assistants.' }], isError: true };
  if (link && (!link.alive || link.kind !== s.mode)) { try { link.sock.destroy(); } catch (e) {} link = null; if (s.mode === 'relay') stopChild(); }
  if (!link) link = await (s.mode === 'relay' ? relayLink() : directLink());
  const l = link, id = nextId++;
  return new Promise((resolve, reject) => {
    l.wait.set(id, { resolve, reject });
    l.sock.write(JSON.stringify({ t: 'call', id, client, tool, args: args || {} }) + '\n');
  });
}

/* ------------------------------------------------------------- serveur MCP */
const { Server } = require('@modelcontextprotocol/server');
const { serveStdio } = require('@modelcontextprotocol/server/stdio');

function listTools() {
  const s = settings();
  return TOOLS.filter((t) => t.cat === 'read' || s.allow[t.cat]).map((t) => ({
    name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema,
    annotations: { title: t.title, readOnlyHint: t.cat === 'read', destructiveHint: !!t.destructive, openWorldHint: true }
  }));
}

serveStdio(() => {
  const server = new Server({ name: 'ebsoftftp', title: 'EBSoftFTP', version: VERSION }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });
  server.setRequestHandler('tools/list', async () => ({ tools: listTools() }));
  server.setRequestHandler('tools/call', async (req) => {
    let client = '';
    try { client = (server.getClientVersion() || {}).name || ''; } catch (e) {}
    try { return await call(client, req.params.name, req.params.arguments); }
    catch (e) { return { content: [{ type: 'text', text: 'Error: ' + ((e && e.message) || String(e)) }], isError: true }; }
  });
  return server;
}, { onerror: (e) => { try { process.stderr.write('ebsoftftp-mcp: ' + ((e && e.message) || e) + '\n'); } catch (x) {} } });

// Le client d'IA a fermé : tout s'arrête, y compris l'instance lancée en mode direct
const bye = () => { stopChild(); try { fs.rmSync(path.join(USERDATA, 'mcp-direct-' + process.pid + '.json'), { force: true }); } catch (e) {} process.exit(0); };
process.stdin.on('end', bye);
process.stdin.on('close', bye);
process.on('SIGTERM', bye);
process.on('SIGINT', bye);
