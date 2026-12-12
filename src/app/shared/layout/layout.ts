import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { SidebarComponent } from '../sidebar/sidebar';
import { HeaderComponent } from '../header/header';
import { TourDockComponent } from '../../components/tour-dock/tour-dock.component';
import { AiCopilotDrawerComponent } from '../../components/ai-copilot-drawer/ai-copilot-drawer';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [CommonModule, RouterModule, SidebarComponent, HeaderComponent, TourDockComponent, AiCopilotDrawerComponent],
  templateUrl: './layout.html'
})
export class LayoutComponent {
  constructor(public authService: AuthService) {}
}
