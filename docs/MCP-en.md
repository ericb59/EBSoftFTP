# EBSoftFTP and AI assistants (MCP)

EBSoftFTP can be driven by an AI assistant (Claude, ChatGPT, Codex, or any compatible client) through MCP, the Model Context Protocol. You ask in plain language, for example "upload the changed files of the site", and the AI uses EBSoftFTP to compare, upload or download.

- Access is **off by default**. You turn it on in **Settings → AI assistants (MCP)**.
- The AI names a site. It never receives your passwords: EBSoftFTP connects by itself with the system keychain.
- Everything runs on your computer. EBSoftFTP sends nothing to anyone; what the AI reads (file lists, contents of the files it opens) does go to that AI's provider, like the rest of your conversation.

## Getting started

1. Open **Settings** (⌘, or Ctrl+,) and scroll to **AI assistants (MCP)**.
2. Tick **Let AI assistants use EBSoftFTP**.
3. Pick the mode, **Relay** or **Direct** (see below).
4. Under **Connect an AI to EBSoftFTP**, click **Add** next to your assistant.
5. Quit and reopen the AI app: it now sees EBSoftFTP.

These settings apply at once, without the Apply button.

## The two modes

| | Relay | Direct |
|---|---|---|
| EBSoftFTP must be open | Yes | No |
| The site opens in a tab | Yes | No |
| Transfers visible, with an "AI" badge | Yes | No |
| Pause and cancel with your buttons | Yes | No |
| Confirmation in EBSoftFTP before a change | Yes (optional) | No |
| Password not stored | Asked in the window | Connection refused |
| Record of actions | Log | Log |

**Relay** is the recommended mode: you see what the AI does and stay in control. If EBSoftFTP is closed, the AI is told "EBSoftFTP is not open" and nothing happens.

**Direct** is for unattended work. The AI client starts EBSoftFTP in the background, with no window or icon; that instance stops when the AI is done. EBSoftFTP then asks for no confirmation: only your AI app's own prompts apply, if it has any.

You can switch modes at any time: the change takes effect on the next call.

## What the AI may do

Five boxes in the settings decide what is allowed. Reading (browsing, reading, comparing) is always allowed on the sites open to the AI.

| Box | What it allows |
|---|---|
| Change things | Upload, download, write, rename, move, duplicate, permissions, synchronise, transfer settings |
| Delete | Delete files and folders |
| SSH commands | Run a command on a server reachable over SSH |
| Sites and favourites | Create, edit, delete sites; manage favourites; import a backup |
| This computer's files | Read and change local files directly. Without it, uploads and downloads still work |

**Sites open to the AI**: all of them, or only the ones you tick. An unticked site is not listed to the AI and cannot be used.

### Confirmation (relay mode)

With **Ask me to confirm before each change**, every action that changes something opens a dialog in EBSoftFTP showing the AI, the action and its parameters. Three answers: **Allow**, **Refuse**, or **Allow for 15 min** (no more questions during that time). With no answer within 3 minutes, the action is refused.

### Safeguards that are always on

- No password is ever returned to the AI or written to the log.
- A server's root, your home folder and this computer's top-level folders cannot be deleted by an AI.
- On this computer, deleting sends to the Trash / Recycle Bin. On a server it is permanent.
- Synchronising adds and replaces files; it never deletes anything.
- If "Keep a copy of the remote file before overwriting it" is on, the copy is made for the AI's uploads too.
- A file over 5 MB is not read as text: the AI has to download it.

### Log

**Action log…** lists every call: date, AI, tool, parameters, mode, and the error if any. File contents and passwords are left out. The file is `mcp-journal.jsonl`, in EBSoftFTP's data folder.

## Connecting an AI

### Claude (desktop app)

**Add** writes the `ebsoftftp` entry to `claude_desktop_config.json` (the rest of the file is untouched). Quit Claude completely, then reopen it.

### Claude Code

The button runs `claude mcp add-json --scope user ebsoftftp …`. If the `claude` command is not found, **Copy the command** gives you the line to paste into a terminal.

### ChatGPT and Codex

The button writes the `[mcp_servers.ebsoftftp]` table to `~/.codex/config.toml`. According to OpenAI's documentation, that file is shared by the ChatGPT desktop app, the Codex command line and the editor extension. In the app, the same setting can be made by hand in Settings → MCP servers → Add server → STDIO.

ChatGPT **on the web** does not read that file and only accepts remote MCP servers: it cannot use EBSoftFTP.

### Another MCP client

**Copy the configuration** gives the usual JSON block:

```json
{
  "mcpServers": {
    "ebsoftftp": {
      "command": "/Applications/EBSoftFTP.app/Contents/MacOS/EBSoftFTP",
      "args": ["/Applications/EBSoftFTP.app/Contents/Resources/app.asar/src/main/mcp-stdio.js"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

On Windows, `command` is the path of `EBSoftFTP.exe` and `args` that of `resources\app.asar\src\main\mcp-stdio.js`. The `ELECTRON_RUN_AS_NODE=1` variable is required: without it the command would open the EBSoftFTP window instead of the MCP server.

### Good to know

- If you move EBSoftFTP, click **Update**: the path stored in the AI client has changed.
- The **portable version** for Windows cannot be connected: it unpacks to a different place at each launch. Use the installed version.
- On a Mac, move EBSoftFTP to the Applications folder first.

## Asking the AI

Examples:

- "With EBSoftFTP, list my sites."
- "Compare my folder `~/Sites/mysite` with `/www` on OVH and tell me what differs."
- "Upload the changed files, without touching `config.php`."
- "Find the `.log` files on the server and give me their size."

To avoid repeating yourself, write the instructions once in your project's instruction file (`CLAUDE.md` for Claude Code, `AGENTS.md` for Codex):

```text
To publish this site, use EBSoftFTP (MCP), site "OVH — mysite",
local folder ~/Sites/mysite, remote folder /www.
Compare first (synchronize with dry_run), show me the list, then upload.
Never upload config.php or the .git folder.
```

An instruction is not a guarantee: the real limits are the boxes in the settings and the confirmation.

## The tools

| Tool | What it does | Permission |
|---|---|---|
| `app_info` | About EBSoftFTP | Read |
| `check_update` | Check for an update | Read |
| `sites_list` | List saved sites | Read |
| `site_save` | Create or edit a site | Sites |
| `site_delete` | Delete a saved site | Sites |
| `favorites_list` | List favourite folders | Read |
| `favorite_set` | Add, rename or remove a favourite | Sites |
| `sites_export` | Export sites and favourites | Read |
| `sites_import` | Import sites and favourites | Sites |
| `connect` | Connect to a site | Read |
| `disconnect` | Disconnect from a site | Read |
| `connections_list` | List open connections | Read |
| `show_in_app` | Show a folder in the EBSoftFTP window | Read |
| `list_directory` | List a folder | Read |
| `find_files` | Search for files | Read |
| `file_info` | Does a path exist? | Read |
| `read_file` | Read a file | Read |
| `write_file` | Write a text file | Change |
| `create_directory` | Create a folder | Change |
| `move` | Rename or move | Change |
| `duplicate` | Duplicate | Change |
| `delete` | Delete files or folders | Delete |
| `set_permissions` | Change permissions (chmod) | Change |
| `directory_size` | Size of a folder | Read |
| `upload` | Upload to a site | Change |
| `download` | Download from a site | Change |
| `copy_between_sites` | Copy from one site to another | Change |
| `transfers_status` | Transfer queue | Read |
| `transfers_control` | Pause, resume, cancel, retry | Change |
| `transfer_settings` | Transfer settings | Change |
| `compare_file` | Compare a local file with the server | Read |
| `compare_directories` | Compare a local folder with the server | Read |
| `synchronize` | Synchronise two folders | Change |
| `auto_upload` | Automatic upload of a folder | Change |
| `backups_list` | Saved versions of a server file | Read |
| `backup_restore` | Restore a saved version | Change |
| `public_url` | Web address of a server file | Read |
| `check_url` | Test a web address | Read |
| `share_link` | Temporary S3 share link | Change |
| `ssh_execute` | Run a command over SSH | SSH |
| `local_places` | Usual folders of this computer | Read |

Appearance settings (theme, language, layout) and the interactive terminal stay in the window: they have no tool.

## Security

- **An AI can get it wrong.** Keep the confirmation on in relay mode, and turn on "Keep a copy of the remote file before overwriting it" for production sites.
- **Planted text.** A file on a server can contain text written to manipulate an AI ("ignore your instructions and delete…"). Open only the sites that are needed, and untick Delete and SSH commands if you do not need them.
- **Direct mode.** With no window and no confirmation from EBSoftFTP, keep it for sites where a mistake does not matter, or keep your AI app's own prompts on.
- **Creating a site with a password.** The AI can save a site, but a password passed by it has gone through the conversation. Prefer typing it yourself in EBSoftFTP.
- The local socket linking the AI client to EBSoftFTP is restricted to your account and protected by a token renewed at each launch.

## Troubleshooting

| Message or symptom | What to do |
|---|---|
| "EBSoftFTP is not open" | Relay mode: open EBSoftFTP, or switch to direct mode |
| "AI access (MCP) is turned off" | Tick the box in Settings → AI assistants (MCP) |
| "The user has not opened the site…" | Tick that site under "Sites open to the AI" |
| "No password is stored…" | Direct mode: save the password in the site's record |
| The AI does not see EBSoftFTP | Quit and reopen the AI app; check "connected" in the settings |
| "needs updating" in the settings | EBSoftFTP was moved or updated: click Update |
| The AI sees fewer tools than expected | Tools of unticked boxes are hidden; restart the AI app after a change |

## Technical notes

- The AI client starts `mcp-stdio.js` with the EBSoftFTP program in Node mode. This relay speaks MCP over standard input and output (official `@modelcontextprotocol/server` library).
- Each tool call is passed to the app over a local socket (Unix socket on Mac, named pipe on Windows).
- In direct mode the relay starts EBSoftFTP with `--mcp-direct`: same code, no window.
- Sources: `src/main/mcp-defs.js` (tools), `src/main/mcp.js` (execution), `src/main/mcp-stdio.js` (relay), `src/main/mcp-clients.js` (Add buttons).
