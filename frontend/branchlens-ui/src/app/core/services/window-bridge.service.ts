import { Injectable, NgZone } from '@angular/core';
import { Subject } from 'rxjs';

declare global {
  interface Window {
    chrome?: {
      webview?: {
        postMessage: (message: any) => void;
        addEventListener: (event: string, handler: (e: any) => void) => void;
        removeEventListener: (event: string, handler: (e: any) => void) => void;
      };
    };
    __BRANCHLENS__?: {
      apiBaseUrl: string;
      securityToken: string;
      platform: string;
    };
  }
}

@Injectable({
  providedIn: 'root'
})
export class WindowBridgeService {
  private folderSelectedSubject = new Subject<string>();
  public folderSelected$ = this.folderSelectedSubject.asObservable();

  constructor(private zone: NgZone) {
    this.initNativeListener();
  }

  private initNativeListener(): void {
    if (window.chrome?.webview) {
      window.chrome.webview.addEventListener('message', (event: any) => {
        this.zone.run(() => {
          const data = event.data;
          if (data && data.type === 'folderSelected' && data.path) {
            this.folderSelectedSubject.next(data.path);
          }
        });
      });
    }
  }

  public openFolderDialog(): void {
    if (window.chrome?.webview) {
      window.chrome.webview.postMessage({ action: 'openFolderDialog' });
    } else {
      // Browser fallback (e.g. during standalone web testing)
      const input = prompt('Enter absolute local Git repository path:');
      if (input && input.trim()) {
        this.folderSelectedSubject.next(input.trim());
      }
    }
  }

  public minimize(): void {
    window.chrome?.webview?.postMessage({ action: 'minimize' });
  }

  public maximize(): void {
    window.chrome?.webview?.postMessage({ action: 'maximize' });
  }

  public close(): void {
    window.chrome?.webview?.postMessage({ action: 'close' });
  }

  public drag(): void {
    window.chrome?.webview?.postMessage({ action: 'drag' });
  }

  public openFile(repoPath: string, filePath: string, lineNumber?: number): void {
    if (!repoPath || !filePath) return;
    window.chrome?.webview?.postMessage({ action: 'openFile', repoPath, filePath, lineNumber });
  }

  public isDesktop(): boolean {
    return !!window.chrome?.webview;
  }
}
