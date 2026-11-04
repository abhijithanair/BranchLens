import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';
import { Branch, BranchComparison, ChangedFile, ComparisonMode, Repository } from '../models/models';

@Injectable({
  providedIn: 'root'
})
export class ApiService {
  private get baseUrl(): string {
    return window.__BRANCHLENS__?.apiBaseUrl || 'http://127.0.0.1:5173';
  }

  private get securityToken(): string {
    return window.__BRANCHLENS__?.securityToken || '';
  }

  constructor(private http: HttpClient) {}

  private getHeaders(): HttpHeaders {
    let headers = new HttpHeaders({
      'Content-Type': 'application/json'
    });

    const token = this.securityToken;
    if (token) {
      headers = headers.set('X-BranchLens-Token', token);
    }

    return headers;
  }

  public openRepository(path: string): Promise<Repository> {
    return firstValueFrom(
      this.http.post<Repository>(
        `${this.baseUrl}/api/repositories/open`,
        { path },
        { headers: this.getHeaders() }
      )
    );
  }

  public getRecentRepositories(): Promise<Repository[]> {
    return firstValueFrom(
      this.http.get<Repository[]>(
        `${this.baseUrl}/api/repositories/recent`,
        { headers: this.getHeaders() }
      )
    );
  }

  public getBranches(path: string): Promise<Branch[]> {
    return firstValueFrom(
      this.http.get<Branch[]>(
        `${this.baseUrl}/api/repositories/branches`,
        {
          headers: this.getHeaders(),
          params: { path }
        }
      )
    );
  }

  public getStatus(path: string): Promise<{ currentBranch: string; isClean: boolean; uncommittedCount: number }> {
    return firstValueFrom(
      this.http.get<{ currentBranch: string; isClean: boolean; uncommittedCount: number }>(
        `${this.baseUrl}/api/repositories/status`,
        {
          headers: this.getHeaders(),
          params: { path }
        }
      )
    );
  }

  public compare(
    repositoryPath: string,
    baseRef: string,
    targetRef: string,
    mode: ComparisonMode = 'BranchMergeBase',
    includeFullContext: boolean = false
  ): Promise<BranchComparison> {
    return firstValueFrom(
      this.http.post<BranchComparison>(
        `${this.baseUrl}/api/comparison`,
        {
          repositoryPath,
          baseRef,
          targetRef,
          mode,
          includeFullContext
        },
        { headers: this.getHeaders() }
      )
    );
  }

  public getQuickFiles(
    repoPath: string,
    baseRef: string,
    targetRef: string,
    mode: ComparisonMode = 'BranchMergeBase'
  ): Promise<ChangedFile[]> {
    return firstValueFrom(
      this.http.get<ChangedFile[]>(
        `${this.baseUrl}/api/comparison/quick-files`,
        {
          headers: this.getHeaders(),
          params: {
            repoPath,
            baseRef,
            targetRef,
            mode
          }
        }
      )
    );
  }

  public getFileDiff(
    repoPath: string,
    filePath: string,
    baseRef: string,
    targetRef: string,
    isUncommitted: boolean
  ): Promise<{ diff: string }> {
    return firstValueFrom(
      this.http.get<{ diff: string }>(
        `${this.baseUrl}/api/comparison/diff`,
        {
          headers: this.getHeaders(),
          params: {
            repoPath,
            filePath,
            baseRef,
            targetRef,
            isUncommitted: isUncommitted.toString()
          }
        }
      )
    );
  }

  public getFileContent(repoPath: string, filePath: string, gitRef: string): Promise<{ content: string }> {
    return firstValueFrom(
      this.http.get<{ content: string }>(
        `${this.baseUrl}/api/comparison/content`,
        {
          headers: this.getHeaders(),
          params: { repoPath, filePath, gitRef }
        }
      )
    );
  }
}
