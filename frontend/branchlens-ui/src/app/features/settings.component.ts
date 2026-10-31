import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ThemeService } from '../core/services/theme.service';
import { StateService } from '../core/services/state.service';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="h-full w-full p-6 bg-[var(--bg-canvas)] overflow-y-auto">
      <div class="max-w-3xl mx-auto space-y-6">
        <div>
          <div class="text-xs uppercase tracking-wider font-semibold text-[var(--text-muted)] mb-1">
            Preferences & Configuration
          </div>
          <h2 class="text-xl font-bold text-[var(--text-primary)]">
            Application Settings
          </h2>
        </div>

        <div class="space-y-4">
          
          <!-- Theme Setting -->
          <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
            <div>
              <div class="font-medium text-xs text-[var(--text-primary)]">Theme Appearance</div>
              <div class="text-[11px] text-[var(--text-muted)] mt-0.5">Toggle between dark obsidian developer theme and clean light theme.</div>
            </div>
            
            <button 
              (click)="theme.toggle()"
              class="px-3 py-1.5 rounded-md bg-[var(--bg-canvas)] border border-[var(--border-default)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)] transition-colors">
              {{ theme.isDark() ? 'Dark Theme (Active)' : 'Light Theme (Active)' }}
            </button>
          </div>

          <!-- Loopback Security Setting -->
          <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
            <div class="font-medium text-xs text-[var(--text-primary)]">Local Security & Request Protection</div>
            <p class="text-[11px] text-[var(--text-muted)] leading-relaxed">
              BranchLens communicates exclusively via a secured loopback Kestrel interface on <code class="font-mono text-indigo-400">127.0.0.1</code> with ephemeral ports and cryptographic token authentication (<code class="font-mono text-indigo-400">X-BranchLens-Token</code>).
            </p>
            <div class="flex items-center space-x-2 pt-1 text-[11px] text-emerald-400">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
              <span>Active and protected</span>
            </div>
          </div>

          <!-- Analysis Engine -->
          <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
            <div class="font-medium text-xs text-[var(--text-primary)]">Static Analysis Engines</div>
            <p class="text-[11px] text-[var(--text-muted)]">
              C# Roslyn SyntaxTree AST and TypeScript Compiler API engines run 100% locally on your machine with zero cloud connectivity.
            </p>
          </div>

        </div>
      </div>
    </div>
  `
})
export class SettingsComponent {
  constructor(
    public theme: ThemeService,
    public state: StateService
  ) {}
}
