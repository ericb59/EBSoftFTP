'use strict';
/* EBSoftFTP — déclaration du serveur MCP dans les clients d'IA (bouton « Ajouter » des réglages).
   - Claude (application de bureau) : claude_desktop_config.json, clé mcpServers ;
   - Claude Code : par sa commande « claude mcp add-json », son fichier de réglages n'est pas modifié à la main ;
   - ChatGPT et Codex (application de bureau, ligne de commande, extension d'éditeur) : ~/.codex/config.toml.
   Seule l'entrée « ebsoftftp » est écrite ou retirée ; le reste du fichier est conservé tel quel. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { T } = require('../shared/i18n');

const NAME = 'ebsoftftp';
const WIN = process.platform === 'win32';

function createClients({ appPath, userData, dev, defaultUserData }) {
  // Essais automatiques : un faux dossier personnel, pour ne jamais toucher aux vrais réglages des clients
  const fake = dev && process.env.EBFTP_MCP_HOME;
  const home = fake || os.homedir();
  const appData = fake ? path.join(fake, 'AppData') : (process.env.APPDATA || path.join(home, 'AppData', 'Roaming'));

  // Commande que le client d'IA lancera : le programme d'EBSoftFTP en mode Node, avec le relais
  function command() {
    const args = [path.join(appPath, 'src', 'main', 'mcp-stdio.js')];
    if (userData !== defaultUserData) args.push('--userdata=' + userData);
    return { command: process.execPath, args, env: { ELECTRON_RUN_AS_NODE: '1' } };
  }
  // L'emplacement du programme doit être stable : ni version portable, ni image disque, ni copie temporaire de macOS
  function blocked() {
    const exe = process.execPath;
    if (process.env.PORTABLE_EXECUTABLE_DIR) return T('La version portable se décompresse à un emplacement différent à chaque lancement : installez EBSoftFTP avec le programme d\'installation pour le relier à une IA.');
    if (exe.includes('/AppTranslocation/') || /^\/Volumes\//.test(exe)) return T('Placez d\'abord EBSoftFTP dans le dossier Applications, puis relancez-le.');
    return '';
  }

  const same = (a, b) => !!a && a.command === b.command && JSON.stringify(a.args || []) === JSON.stringify(b.args) && (a.env || {}).ELECTRON_RUN_AS_NODE === '1';
  const writeSafe = (file, text) => { const tmp = file + '.ebsoftftp.tmp'; fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); };

  /* ------------------------------------------------ Claude (application) */
  const claudeFile = () => (WIN ? path.join(appData, 'Claude', 'claude_desktop_config.json') : process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json') : path.join(home, '.config', 'Claude', 'claude_desktop_config.json'));
  function claudeRead() {
    const file = claudeFile();
    if (!fs.existsSync(file)) return {};
    const text = fs.readFileSync(file, 'utf8');
    if (!text.trim()) return {};
    let d; try { d = JSON.parse(text); } catch (e) { throw new Error(T('Le fichier de réglages de Claude est illisible : il n\'a pas été modifié.') + ' (' + file + ')'); }
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error(T('Le fichier de réglages de Claude est illisible : il n\'a pas été modifié.'));
    return d;
  }
  const claude = {
    status() {
      const dir = path.dirname(claudeFile());
      let entry = null, error = '';
      try { entry = (claudeRead().mcpServers || {})[NAME] || null; } catch (e) { error = e.message; }
      return { found: fs.existsSync(dir), added: !!entry, current: same(entry, command()), file: claudeFile(), error };
    },
    add() {
      const file = claudeFile(), d = claudeRead();
      if (!d.mcpServers || typeof d.mcpServers !== 'object') d.mcpServers = {};
      d.mcpServers[NAME] = command();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      writeSafe(file, JSON.stringify(d, null, 2) + '\n');
    },
    remove() {
      const file = claudeFile();
      if (!fs.existsSync(file)) return;
      const d = claudeRead();
      if (d.mcpServers && d.mcpServers[NAME]) { delete d.mcpServers[NAME]; writeSafe(file, JSON.stringify(d, null, 2) + '\n'); }
    }
  };

  /* ---------------------------------------------------------- Claude Code */
  function claudeCli() {
    if (fake) return process.env.EBFTP_MCP_CLAUDE_CLI || '';
    const names = WIN ? ['claude.exe'] : ['claude'];
    const dirs = [path.join(home, '.local', 'bin'), path.join(home, '.claude', 'local'), path.join(home, '.claude', 'bin')]
      .concat(WIN ? [] : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'])
      .concat(String(process.env.PATH || '').split(path.delimiter));
    for (const dir of dirs) for (const n of names) { const p = dir && path.join(dir, n); try { if (p && fs.statSync(p).isFile()) return p; } catch (e) {} }
    return '';
  }
  const runCli = (cli, args) => new Promise((resolve, reject) => execFile(cli, args, { timeout: 30000, windowsHide: true }, (e, so, se) => (e ? reject(new Error(String(se || so || e.message).trim().slice(0, 400))) : resolve(String(so)))));
  const quote = (s) => (WIN ? '"' + String(s).replace(/"/g, '\\"') + '"' : '\'' + String(s).replace(/'/g, '\'\\\'\'') + '\'');
  const code = {
    status() {
      let entry = null;
      try { entry = (JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).mcpServers || {})[NAME] || null; } catch (e) {}
      const c = command();
      return { found: !!claudeCli() || fs.existsSync(path.join(home, '.claude.json')), cli: !!claudeCli(), added: !!entry, current: same(entry, c),
        manual: 'claude mcp add --scope user ' + NAME + ' --env ELECTRON_RUN_AS_NODE=1 -- ' + [c.command].concat(c.args).map(quote).join(' ') };
    },
    async add() {
      const cli = claudeCli();
      if (!cli) throw new Error(T('La commande « claude » est introuvable sur ce poste : copiez la commande et lancez-la dans un terminal.'));
      await runCli(cli, ['mcp', 'remove', '--scope', 'user', NAME]).catch(() => {});
      await runCli(cli, ['mcp', 'add-json', '--scope', 'user', NAME, JSON.stringify(Object.assign({ type: 'stdio' }, command()))]);
    },
    async remove() {
      const cli = claudeCli();
      if (!cli) throw new Error(T('La commande « claude » est introuvable sur ce poste.'));
      await runCli(cli, ['mcp', 'remove', '--scope', 'user', NAME]);
    }
  };

  /* ---------------------------------------------------- ChatGPT et Codex */
  const codexDir = () => (!fake && process.env.CODEX_HOME) || path.join(home, '.codex');
  const codexFile = () => path.join(codexDir(), 'config.toml');
  // Retire les tables [mcp_servers.ebsoftftp] et [mcp_servers.ebsoftftp.*] d'un texte TOML, sans toucher au reste
  function tomlStrip(text) {
    const out = []; let skip = false;
    for (const line of String(text).split(/\r?\n/)) {
      const m = /^\s*\[+\s*([^\]]+?)\s*\]+\s*(#.*)?$/.exec(line);
      if (m) { const k = m[1].replace(/["'\s]/g, ''); skip = k === 'mcp_servers.' + NAME || k.indexOf('mcp_servers.' + NAME + '.') === 0; }
      if (!skip) out.push(line);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n';
  }
  function tomlBlock() {
    const c = command(), q = (s) => JSON.stringify(String(s));
    return '[mcp_servers.' + NAME + ']\ncommand = ' + q(c.command) + '\nargs = [' + c.args.map(q).join(', ') + ']\nstartup_timeout_sec = 30\ntool_timeout_sec = 900\n\n[mcp_servers.' + NAME + '.env]\nELECTRON_RUN_AS_NODE = "1"\n';
  }
  const codex = {
    status() {
      let text = ''; try { text = fs.readFileSync(codexFile(), 'utf8'); } catch (e) {}
      const added = /^\s*\[\s*mcp_servers\.ebsoftftp\s*\]/m.test(text);
      const c = command();
      return { found: fs.existsSync(codexDir()), added, current: added && text.includes('command = ' + JSON.stringify(c.command)) && text.includes(JSON.stringify(c.args[0])), file: codexFile() };
    },
    add() {
      let text = ''; try { text = fs.readFileSync(codexFile(), 'utf8'); } catch (e) {}
      fs.mkdirSync(codexDir(), { recursive: true });
      const base = text.trim() ? tomlStrip(text) + '\n' : '';
      writeSafe(codexFile(), base + tomlBlock());
    },
    remove() {
      let text; try { text = fs.readFileSync(codexFile(), 'utf8'); } catch (e) { return; }
      writeSafe(codexFile(), tomlStrip(text));
    }
  };

  const ALL = { claude, code, codex };
  return {
    command, blocked,
    status: () => ({ blocked: blocked(), claude: claude.status(), code: code.status(), codex: codex.status(), json: JSON.stringify({ mcpServers: { [NAME]: command() } }, null, 2) }),
    async add(which) { const b = blocked(); if (b) throw new Error(b); if (!ALL[which]) throw new Error('?'); await ALL[which].add(); },
    async remove(which) { if (!ALL[which]) throw new Error('?'); await ALL[which].remove(); }
  };
}

module.exports = { createClients };
