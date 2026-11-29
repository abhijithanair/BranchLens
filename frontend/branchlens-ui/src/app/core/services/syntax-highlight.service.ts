import { Injectable, SecurityContext } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import * as monaco from 'monaco-editor/editor/editor.api.js';
import 'monaco-editor/languages/definitions/csharp/register.js';
import 'monaco-editor/languages/definitions/typescript/register.js';
import 'monaco-editor/languages/definitions/javascript/register.js';
import 'monaco-editor/languages/definitions/css/register.js';
import 'monaco-editor/languages/definitions/scss/register.js';
import 'monaco-editor/languages/definitions/less/register.js';
import 'monaco-editor/languages/definitions/html/register.js';
import 'monaco-editor/languages/definitions/xml/register.js';
import 'monaco-editor/languages/definitions/markdown/register.js';
import 'monaco-editor/languages/definitions/yaml/register.js';
import 'monaco-editor/languages/definitions/sql/register.js';
import 'monaco-editor/languages/definitions/powershell/register.js';
import 'monaco-editor/languages/definitions/shell/register.js';
import 'monaco-editor/languages/definitions/dockerfile/register.js';

@Injectable({
  providedIn: 'root'
})
export class SyntaxHighlightService {
  private initialized = false;

  constructor(private sanitizer: DomSanitizer) {
    this.ensureInitialized();
  }

  private ensureInitialized(): void {
    if (this.initialized) return;
    this.initialized = true;

    // Register lightweight Monarch tokenizer for JSON (avoids spawning json web worker)
    const registered = monaco.languages.getLanguages().some(l => l.id === 'json');
    if (!registered) {
      monaco.languages.register({ id: 'json', extensions: ['.json', '.jsonc'] });
    }
    monaco.languages.setMonarchTokensProvider('json', {
      defaultToken: '',
      tokenPostfix: '.json',
      tokenizer: {
        root: [
          [/[ \t\r\n]+/, ''],
          [/\/\/.*$/, 'comment'],
          [/\/\*/, 'comment', '@comment'],
          [/"([^"\\]|\\.)*"(?=\s*:)/, 'type.identifier'],
          [/"([^"\\]|\\.)*"/, 'string'],
          [/\b(true|false|null)\b/, 'keyword'],
          [/-?\d+(\.\d+)?([eE][+-]?\d+)?/, 'number'],
          [/[{}[\]]/, '@brackets'],
          [/[:,]/, 'delimiter']
        ],
        comment: [
          [/[^/*]+/, 'comment'],
          [/\*\//, 'comment', '@pop'],
          [/[/*]/, 'comment']
        ]
      }
    });
  }

  public setTheme(isDark: boolean): void {
    monaco.editor.setTheme(isDark ? 'vs-dark' : 'vs');
  }

  public detectLanguage(filePath: string): string {
    const normalized = (filePath || '').toLowerCase().replace(/\\/g, '/');
    const fileName = normalized.split('/').pop() || '';
    if (fileName === 'dockerfile' || fileName.startsWith('dockerfile.')) return 'dockerfile';

    const dotIdx = fileName.lastIndexOf('.');
    const ext = dotIdx >= 0 ? fileName.slice(dotIdx) : '';

    switch (ext) {
      case '.cs':
      case '.csx':
      case '.cake':
        return 'csharp';
      case '.ts':
      case '.tsx':
      case '.mts':
      case '.cts':
        return 'typescript';
      case '.js':
      case '.jsx':
      case '.mjs':
      case '.cjs':
        return 'javascript';
      case '.css':
        return 'css';
      case '.scss':
      case '.sass':
        return 'scss';
      case '.less':
        return 'less';
      case '.json':
      case '.jsonc':
        return 'json';
      case '.html':
      case '.htm':
      case '.cshtml':
      case '.razor':
        return 'html';
      case '.xml':
      case '.xaml':
      case '.csproj':
      case '.slnx':
      case '.props':
      case '.targets':
      case '.config':
      case '.svg':
        return 'xml';
      case '.md':
      case '.mdx':
        return 'markdown';
      case '.yml':
      case '.yaml':
        return 'yaml';
      case '.sql':
        return 'sql';
      case '.ps1':
      case '.psm1':
        return 'powershell';
      case '.sh':
      case '.bash':
      case '.zsh':
        return 'shell';
      default:
        return 'plaintext';
    }
  }

  public async highlightLines(lines: string[], filePath: string, isDark: boolean): Promise<SafeHtml[]> {
    if (lines.length === 0) return [];
    this.setTheme(isDark);
    const languageId = this.detectLanguage(filePath);

    if (languageId === 'plaintext') {
      return lines.map(l => this.escapeToSafeHtml(l));
    }

    try {
      const joined = lines.join('\n');
      const colorized = await monaco.editor.colorize(joined, languageId, { tabSize: 2 });
      const rawChunks = colorized.split('<br/>');
      return lines.map((rawLine, idx) => {
        const html = rawChunks[idx];
        if (!html) {
          return this.escapeToSafeHtml(rawLine);
        }
        return this.sanitizer.bypassSecurityTrustHtml(html);
      });
    } catch {
      return lines.map(l => this.escapeToSafeHtml(l));
    }
  }

  private escapeToSafeHtml(text: string): SafeHtml {
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const safe = this.sanitizer.sanitize(SecurityContext.HTML, escaped) ?? escaped;
    return this.sanitizer.bypassSecurityTrustHtml(safe);
  }
}
