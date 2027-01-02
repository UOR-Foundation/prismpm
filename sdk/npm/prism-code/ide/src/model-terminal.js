// The workbench's own terminal panel, answered by the Prism command line.
//
// The panel, its tabs, its find box, its renderer and its xterm.js are the workbench's (VS Code's terminal, through
// @codingame/monaco-vscode-terminal-service-override). VS Code's terminal expects a process behind it. In a browser
// there is none, so the "process" here is the command line of ../edit/terminal: the same fixed list of commands,
// judged by the same proved tables, as the plain edit page's terminal. There is no shell behind this panel.
//
// What differs from the plain page, and why:
//   - Output cannot carry a control sequence here either: the command line writes every command's output as text.
//     That is the whole defence in this panel, because the emulator and its handlers are the workbench's, not ours.
//   - Links and paste are handled by the workbench as VS Code handles them; the effects table is not asked.
//   - Flow control is VS Code's own acknowledgement of what it has drawn, counted in characters, put to the same
//     flow table.

import getTerminalOverride, { SimpleTerminalBackend, SimpleTerminalProcess } from '@codingame/monaco-vscode-terminal-service-override';
import { Emitter } from '@codingame/monaco-vscode-api/vscode/vs/base/common/event';

/**
 * The service override for `initialize`. `makeLine({ sink, echo, clear })` resolves a command line
 * (programs.mjs, createCommandLine) that writes through the three it is given. `seen` records each terminal made.
 * `host`, in a holospace that offers its shell (host-channel.mjs, terminal), makes the panel that shell's screen:
 * one terminal, the holospace's, with its commands, its files and its toolchain. Where it is refused, or there is no
 * holospace, the panel is the Prism command line as before.
 * A direct machine ({ arch, terminal(listener) }) takes precedence: its TTY receives exact input/output, not Prism commands.
 */
export function prismTerminal(makeLine, seen = [], host = null, machine = null) {
  let next = 0;
  class Process extends SimpleTerminalProcess {
    constructor(id, out) {
      super(id, id, '/workspace', out.event);
      this.out = out;
      // Output handed to the panel and not yet acknowledged as drawn: [characters left, drained].
      this.waiting = [];
      this.decoder = new TextDecoder('utf-8');
      // The panel names a terminal after its process. Left alone it shows the name of the machine's usual shell,
      // which this is not: nothing here is a shell. So the process says what it is.
      this.properties = new Emitter();
      this.onDidChangeProperty = this.properties.event;
    }
    async start() {
      const fire = (text) => { if (text) this.out.fire(text); };
      if (host) {
        try {
          this.hosted = await host.open({ cols: this.size?.[0] ?? 80, rows: this.size?.[1] ?? 24, write: fire, ended: () => fire('[the shell ended]') });
          if (this.size) this.hosted.resize(this.size[0], this.size[1]);
          seen.push(this);
          setTimeout(() => this.properties.fire({ type: 'title', value: this.hosted.name }), 0);
          return undefined;
        } catch { this.hosted = null; /* no shell is offered here: the command line below */ }
      }
      this.line = await makeLine({
        // A piece may end inside a character, so the decoder keeps what is unfinished for the next piece.
        // The panel acknowledges characters, in batches of 5000, so the piece is counted in characters and drained
        // as each batch comes: a piece is never left waiting on an acknowledgement that will not come.
        sink: (bytes, drained) => { const text = this.decoder.decode(bytes, { stream: true }); if (text) { this.waiting.push([text.length, drained]); fire(text); } return text.length; },
        echo: fire,
        // Clear the screen and what is above it, and put the cursor home.
        clear: () => fire('\x1b[2J\x1b[3J\x1b[H'),
      });
      seen.push(this);
      setTimeout(() => this.properties.fire({ type: 'title', value: 'prism model' }), 0);
      fire(this.line.greeting + '\r\n');
      this.line.editor.start();
      return undefined;
    }
    input(data) { if (this.hosted) this.hosted.input(data); else this.line?.editor.feed(data); }
    /** The panel has drawn this many more characters. */
    acknowledgeDataEvent(count) {
      let left = count;
      while (left > 0 && this.waiting.length) {
        const head = this.waiting[0];
        const taken = Math.min(left, head[0]);
        head[0] -= taken;
        left -= taken;
        head[1](taken);
        if (head[0] === 0) this.waiting.shift();
      }
    }
    sendSignal() { if (this.hosted) this.hosted.input(String.fromCharCode(3)); else this.line?.writer.stop(); }
    shutdown() { if (this.hosted) this.hosted.close(); else this.line?.writer.stop(); }
    resize(cols, rows) { this.size = [cols, rows]; this.hosted?.resize(cols, rows); }
    clearBuffer() {}
  }
  // The direct holospace machine is a separate, explicitly offered console. A refusal never becomes a Prism shell.
  class MachineProcess extends SimpleTerminalProcess {
    constructor(id, out) {
      super(id, id, '/workspace', out.event);
      this.out = out;
      this.properties = new Emitter();
      this.onDidChangeProperty = this.properties.event;
      this.closed = false;
      this.started = false;
    }
    async start() {
      if (this.closed || this.started) return undefined;
      this.started = true;
      const session = await machine.terminal((text) => { if (!this.closed && text) this.out.fire(text); });
      if (this.closed) { session?.close(); return undefined; }
      if (!session || typeof session.write !== 'function' || typeof session.close !== 'function') {
        session?.close?.();
        this.closed = true;
        throw new Error('The machine did not offer a terminal session');
      }
      this.session = session;
      if (this.size) session.resize?.(...this.size);
      seen.push(this);
      setTimeout(() => { if (!this.closed) this.properties.fire({ type: 'title', value: `${machine.arch} Linux` }); }, 0);
      return undefined;
    }
    input(data) { if (!this.closed) this.session?.write(data); }
    acknowledgeDataEvent() {}
    sendSignal() { this.input(String.fromCharCode(3)); }
    shutdown() {
      if (this.closed) return;
      this.closed = true;
      const session = this.session;
      this.session = null;
      session?.close();
    }
    resize(cols, rows) { this.size = [cols, rows]; if (!this.closed) this.session?.resize?.(cols, rows); }
    clearBuffer() {}
  }
  class Backend extends SimpleTerminalBackend {
    getDefaultSystemShell = async () => machine ? 'sh' : 'prism';
    createProcess = async () => machine ? new MachineProcess(++next, new Emitter()) : new Process(++next, new Emitter());
  }
  return getTerminalOverride(new Backend());
}
