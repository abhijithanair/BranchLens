import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TitlebarComponent } from './layout/titlebar.component';
import { HeaderToolbarComponent } from './layout/header-toolbar.component';
import { SidebarComponent } from './layout/sidebar.component';
import { StatusBarComponent } from './layout/status-bar.component';
import { EmptyStateComponent } from './features/empty-state.component';
import { OverviewComponent } from './features/overview.component';
import { ExplorerComponent } from './features/explorer.component';
import { GraphComponent } from './features/graph.component';
import { GroupsComponent } from './features/groups.component';
import { InsightsComponent } from './features/insights.component';
import { ReviewComponent } from './features/review.component';
import { SettingsComponent } from './features/settings.component';
import { CoverageComponent } from './features/coverage.component';
import { CommandPaletteComponent } from './shared/command-palette.component';
import { StateService } from './core/services/state.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    TitlebarComponent,
    HeaderToolbarComponent,
    SidebarComponent,
    StatusBarComponent,
    EmptyStateComponent,
    OverviewComponent,
    ExplorerComponent,
    GraphComponent,
    GroupsComponent,
    InsightsComponent,
    ReviewComponent,
    SettingsComponent,
    CoverageComponent,
    CommandPaletteComponent
  ],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  constructor(public state: StateService) {}
}
