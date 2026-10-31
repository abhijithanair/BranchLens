import { Injectable, signal } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class ThemeService {
  public isDark = signal<boolean>(true);

  constructor() {
    this.initTheme();
  }

  private initTheme(): void {
    const saved = localStorage.getItem('branchlens-theme');
    const isDarkTheme = saved ? saved === 'dark' : true;
    this.setDark(isDarkTheme);
  }

  public toggle(): void {
    this.setDark(!this.isDark());
  }

  public setDark(dark: boolean): void {
    this.isDark.set(dark);
    localStorage.setItem('branchlens-theme', dark ? 'dark' : 'light');
    if (dark) {
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.add('light');
    }
  }
}
