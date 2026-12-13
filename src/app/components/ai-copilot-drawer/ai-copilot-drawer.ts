import { Component, signal, OnInit, OnDestroy, effect, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AiService } from '../../services/ai.service';
import { AuthService } from '../../services/auth.service';
import { ContextService } from '../../services/context.service';

export interface AiAttachmentSummary {
  id: string;
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  storageProvider: string;
  downloadUrl: string;
  previewUrl?: string | null;
}

export interface AiChatMessage {
  id?: string;
  role: 'user' | 'assistant';
  text: string;
  provider?: string;
  tools?: string[];
  actionCards?: any[];
  timestamp: string;
  feedbackRating?: 1 | -1 | null;
  imagePreviewUrl?: string;
  attachment?: AiAttachmentSummary | null;
}

export interface AiChatSession {
  id: string;
  title: string;
  updatedAt: string;
  messageCount?: number;
  messages?: AiChatMessage[];
}

@Component({
  selector: 'app-ai-copilot-drawer',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './ai-copilot-drawer.html'
})
export class AiCopilotDrawerComponent implements OnInit, OnDestroy {
  public promptInput = signal<string>('');
  public isProcessing = signal<boolean>(false);
  public isTrainingMl = signal<boolean>(false);
  public showMlStudio = signal<boolean>(false);
  public actionFeedback = signal<string | null>(null);
  private lastGreetingIndex = -1;

  // ── Floating Window (Draggable, Resizable, Minimizable, Non-Blocking) ──
  public windowX = signal<number>(Math.max(16, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 540));
  public windowY = signal<number>(24);
  public windowWidth = signal<number>(520);
  public windowHeight = signal<number>(Math.min(720, Math.max(480, (typeof window !== 'undefined' ? window.innerHeight : 800) - 56)));
  public isMinimized = signal<boolean>(false);
  public isExpanded = signal<boolean>(false);
  private preExpandBounds: { x: number; y: number; w: number; h: number } | null = null;

  private dragState: { startX: number; startY: number; origX: number; origY: number } | null = null;
  private resizeState: {
    edge: 'left' | 'right' | 'bottom' | 'bottom-left' | 'bottom-right';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null = null;

  private readonly boundMouseMove = (e: MouseEvent) => this.onGlobalMouseMove(e);
  private readonly boundMouseUp = () => this.onGlobalMouseUp();

  // ── Chat History Sidebar (Account-Synced PostgreSQL) ──
  public showHistorySidebar = signal<boolean>(false);
  public chatSessions = signal<AiChatSession[]>([]);
  public activeSessionId = signal<string>('');
  public historySearchQuery = signal<string>('');
  public isLoadingHistory = signal<boolean>(false);
  public isLoadingSessionDetail = signal<boolean>(false);
  public historySyncMode = signal<'cloud' | 'offline'>('cloud');
  public confirmingClearAllHistory = signal<boolean>(false);
  public isClearingHistory = signal<boolean>(false);

  // ── Model Selector & Quota Exhaustion Alerts ──
  public selectedProvider = signal<'Auto' | 'Gemini' | 'Groq' | 'Offline'>('Auto');
  public quotaAlertBanner = signal<string | null>(null);
  public isAllCloudExhausted = signal<boolean>(false);

  // ── Voice Input (Speech-to-Text), Hands-Free Mode & Voice Output (TTS) ──
  public isVoiceSupported = typeof window !== 'undefined' && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  public isTtsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  public isListening = signal<boolean>(false);
  public autoReadReplies = signal<boolean>(false);
  public handsFreeVoiceMode = signal<boolean>(false);
  public speakingMessageIndex = signal<number | null>(null);
  private speechRecognition: any = null;

  // ── Multi-Format File Attachment (Images, PDF, CSV, DOCX, TXT → Cloudinary) ──
  public attachedImageBase64 = signal<string | null>(null);
  public attachedImageMime = signal<string | null>(null);
  public attachedImageName = signal<string | null>(null);
  public attachedFileSize = signal<number>(0);
  public isAttachedFileImage = signal<boolean>(false);

  // ── Proactive Daily Briefing & Live SSE Progress Streaming ──
  public dailyBriefing = signal<any>(null);
  public isLoadingBriefing = signal<boolean>(false);
  public liveProgressStep = signal<string | null>(null);
  public streamingAssistantText = signal<string>('');

  // Inline Interactive Product Creation Form Model (used inside ProductCreationWizard card)
  public inlineProductForm = {
    name: '',
    sellingPrice: null as number | null,
    costPrice: null as number | null,
    initialStockQuantity: null as number | null
  };

  // Inline Interactive Inventory Update Form Model (used inside InventoryUpdateWizard card)
  public inlineInventoryForm = {
    productNameOrSku: '',
    quantity: null as number | null,
    mode: 'Add' as 'Add' | 'Set'
  };

  // Wave 1-3 Inline Interactive Creation Form Models
  public inlineCustomerForm = {
    firstName: '',
    lastName: '',
    phone: '',
    email: ''
  };

  public inlineStaffForm = {
    firstName: '',
    lastName: '',
    email: '',
    roleName: 'Cashier',
    storeName: ''
  };

  public inlineStoreForm = {
    name: '',
    code: '',
    city: '',
    address: '',
    phone: ''
  };

  public inlinePromotionForm = {
    name: '',
    type: 'Percent',
    value: null as number | null,
    code: '',
    minPurchase: null as number | null,
    durationDays: 30
  };

  public inlineTenantForm = {
    businessName: '',
    contactEmail: '',
    adminFirstName: '',
    adminLastName: '',
    adminEmail: '',
    plan: 'Starter'
  };

  public inlineInventoryOrderForm = {
    transferType: 'HqToStore',
    sourceStoreName: '',
    destinationStoreName: '',
    productNameOrSku: '',
    quantity: null as number | null,
    driverName: '',
    driverPhone: '',
    vehiclePlateNumber: '',
    notes: ''
  };

  public inlineRequisitionForm = {
    requestingStoreName: '',
    productNameOrSku: '',
    quantity: null as number | null,
    notes: ''
  };

  public inlineCategoryForm = {
    name: ''
  };

  public inlineRoleForm = {
    name: '',
    systemRole: 'Cashier',
    description: ''
  };

  public inlineCouponForm = {
    promotionNameOrCode: '',
    couponCode: '',
    maxUses: 50,
    expiryDays: 30
  };

  public inlineTerminalForm = {
    label: '',
    storeName: '',
    ipAddress: ''
  };

  public inlineRechargeForm = {
    cardNumberOrQuery: '',
    amount: null as number | null,
    paymentMethod: 'Cash'
  };

  public inlineTransferForm = {
    sourceCardNumber: '',
    destinationCardNumber: '',
    amount: null as number | null
  };

  public inlineGiftCardLinkForm = {
    cardNumber: '',
    customerQuery: '',
    unlink: false
  };

  public inlineLoyaltyForm = {
    enabled: true,
    earnRate: 100,
    redeemRate: 1,
    minRedemptionPoints: 50
  };

  // Safe lightweight Markdown renderer for bold, inline code, and line breaks
  public formatMarkdown(raw: string | null | undefined): string {
    if (!raw) return '';
    const escaped = raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return escaped
      .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code style="padding:1px 5px;border-radius:4px;background:rgba(79,70,229,0.12);font-family:monospace;font-size:11px;">$1</code>')
      .replace(/\n/g, '<br>');
  }

  public messages = signal<AiChatMessage[]>([]);

  constructor(
    public aiService: AiService,
    public authService: AuthService,
    public contextService: ContextService,
    private router: Router
  ) {
    effect(() => {
      const isOpen = this.aiService.isCopilotOpen();
      if (isOpen) {
        untracked(() => {
          this.isMinimized.set(false);
          this.loadSessionsFromServer();
          if (this.messages().length === 0) {
            this.startNewChat();
          }
          this.aiService.getStatus().then(st => this.syncQuotaStateFromStatus(st)).catch(() => {});
          this.loadDailyBriefingSilently();
        });
      }
    }, { allowSignalWrites: true });
  }

  ngOnInit() {
    this.restoreWindowPreferences();
    this.loadSessionsFromServer();
    this.startNewChat();
    this.aiService.getStatus().then(st => this.syncQuotaStateFromStatus(st)).catch(() => {});
    if (typeof window !== 'undefined') {
      window.addEventListener('mousemove', this.boundMouseMove);
      window.addEventListener('mouseup', this.boundMouseUp);
    }
  }

  ngOnDestroy() {
    this.stopSpeaking();
    this.stopListening();
    if (typeof window !== 'undefined') {
      window.removeEventListener('mousemove', this.boundMouseMove);
      window.removeEventListener('mouseup', this.boundMouseUp);
    }
  }

  // ── Window Drag, Resize, Expand & Minimize ────────────────────────────

  private getWindowPrefsKey(): string {
    return 'retailos_ai_window_prefs_v1';
  }

  private restoreWindowPreferences() {
    if (typeof window === 'undefined') return;
    try {
      const savedProvider = localStorage.getItem('retailos_ai_preferred_provider') as any;
      if (savedProvider && ['Auto', 'Gemini', 'Groq', 'Offline'].includes(savedProvider)) {
        this.selectedProvider.set(savedProvider);
      }
      const savedAutoRead = localStorage.getItem('retailos_ai_autoread');
      if (savedAutoRead === 'true') this.autoReadReplies.set(true);
      const savedHandsFree = localStorage.getItem('retailos_ai_handsfree');
      if (savedHandsFree === 'true') {
        this.handsFreeVoiceMode.set(true);
        this.autoReadReplies.set(true);
      }

      const raw = localStorage.getItem(this.getWindowPrefsKey());
      if (raw) {
        const p = JSON.parse(raw);
        const w = Math.min(Math.max(360, Number(p.w) || 520), Math.floor(window.innerWidth * 0.94));
        const h = Math.min(Math.max(420, Number(p.h) || 680), Math.floor(window.innerHeight * 0.94));
        const x = Math.min(Math.max(8, Number(p.x) || window.innerWidth - w - 20), Math.max(8, window.innerWidth - w - 8));
        const y = Math.min(Math.max(8, Number(p.y) || 20), Math.max(8, window.innerHeight - 100));
        this.windowWidth.set(w);
        this.windowHeight.set(h);
        this.windowX.set(x);
        this.windowY.set(y);
      } else {
        const w = Math.min(520, Math.floor(window.innerWidth * 0.92));
        const h = Math.min(720, Math.max(480, window.innerHeight - 56));
        this.windowWidth.set(w);
        this.windowHeight.set(h);
        this.windowX.set(Math.max(12, window.innerWidth - w - 20));
        this.windowY.set(24);
      }
    } catch {}
  }

  private saveWindowPreferences() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(this.getWindowPrefsKey(), JSON.stringify({
        x: this.windowX(),
        y: this.windowY(),
        w: this.windowWidth(),
        h: this.windowHeight()
      }));
    } catch {}
  }

  public startDrag(event: MouseEvent) {
    const target = event.target as HTMLElement | null;
    if (target && (target.closest('button') || target.closest('select') || target.closest('input'))) {
      return;
    }
    event.preventDefault();
    this.isExpanded.set(false);
    this.dragState = {
      startX: event.clientX,
      startY: event.clientY,
      origX: this.windowX(),
      origY: this.windowY()
    };
  }

  public startResize(event: MouseEvent, edge: 'left' | 'right' | 'bottom' | 'bottom-left' | 'bottom-right') {
    event.preventDefault();
    event.stopPropagation();
    this.isExpanded.set(false);
    this.resizeState = {
      edge,
      startX: event.clientX,
      startY: event.clientY,
      origX: this.windowX(),
      origY: this.windowY(),
      origW: this.windowWidth(),
      origH: this.windowHeight()
    };
  }

  private onGlobalMouseMove(event: MouseEvent) {
    if (this.dragState) {
      const dx = event.clientX - this.dragState.startX;
      const dy = event.clientY - this.dragState.startY;
      const maxX = Math.max(8, window.innerWidth - Math.min(this.windowWidth(), 240));
      const maxY = Math.max(8, window.innerHeight - 64);
      this.windowX.set(Math.min(Math.max(8 - this.windowWidth() + 140, this.dragState.origX + dx), maxX));
      this.windowY.set(Math.min(Math.max(8, this.dragState.origY + dy), maxY));
      return;
    }

    if (this.resizeState) {
      const dx = event.clientX - this.resizeState.startX;
      const dy = event.clientY - this.resizeState.startY;
      const minW = this.showHistorySidebar() ? 560 : 360;
      const maxW = Math.floor(window.innerWidth * 0.94);
      const minH = 420;
      const maxH = Math.floor(window.innerHeight * 0.94);

      if (this.resizeState.edge === 'right' || this.resizeState.edge === 'bottom-right') {
        const nextW = Math.min(Math.max(minW, this.resizeState.origW + dx), maxW);
        this.windowWidth.set(nextW);
      }
      if (this.resizeState.edge === 'left' || this.resizeState.edge === 'bottom-left') {
        const nextW = Math.min(Math.max(minW, this.resizeState.origW - dx), maxW);
        const appliedDelta = this.resizeState.origW - nextW;
        this.windowWidth.set(nextW);
        this.windowX.set(Math.max(8, this.resizeState.origX + appliedDelta));
      }
      if (this.resizeState.edge === 'bottom' || this.resizeState.edge === 'bottom-left' || this.resizeState.edge === 'bottom-right') {
        const nextH = Math.min(Math.max(minH, this.resizeState.origH + dy), maxH);
        this.windowHeight.set(nextH);
      }
    }
  }

  private onGlobalMouseUp() {
    if (this.dragState || this.resizeState) {
      this.dragState = null;
      this.resizeState = null;
      this.saveWindowPreferences();
    }
  }

  public toggleExpand() {
    if (typeof window === 'undefined') return;
    if (!this.isExpanded()) {
      this.preExpandBounds = {
        x: this.windowX(),
        y: this.windowY(),
        w: this.windowWidth(),
        h: this.windowHeight()
      };
      const w = Math.min(980, Math.floor(window.innerWidth * 0.92));
      const h = Math.floor(window.innerHeight * 0.90);
      this.windowWidth.set(w);
      this.windowHeight.set(h);
      this.windowX.set(Math.max(12, Math.floor((window.innerWidth - w) / 2)));
      this.windowY.set(Math.max(12, Math.floor((window.innerHeight - h) / 2)));
      this.isExpanded.set(true);
    } else {
      if (this.preExpandBounds) {
        this.windowX.set(this.preExpandBounds.x);
        this.windowY.set(this.preExpandBounds.y);
        this.windowWidth.set(this.preExpandBounds.w);
        this.windowHeight.set(this.preExpandBounds.h);
      }
      this.isExpanded.set(false);
    }
  }

  public toggleMinimize() {
    this.isMinimized.update(v => !v);
  }

  public toggleHistorySidebar() {
    this.showHistorySidebar.update(v => !v);
    if (this.showHistorySidebar()) {
      this.loadSessionsFromServer();
      if (this.windowWidth() < 640 && typeof window !== 'undefined') {
        const targetW = Math.min(720, Math.floor(window.innerWidth * 0.92));
        const diff = targetW - this.windowWidth();
        this.windowWidth.set(targetW);
        this.windowX.set(Math.max(12, this.windowX() - diff));
      }
    }
  }

  // ── Account-Synced PostgreSQL Chat History (Private Per User) ─────────

  private isServerSessionGuid(id: string | null | undefined): boolean {
    if (!id) return false;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  }

  private getHistoryStorageKey(): string {
    const user = this.authService.currentUser();
    const userId = user?.email || user?.name || 'anon';
    const tenantId = this.contextService.effectiveTenantId() || 'global';
    return `retailos_ai_chat_history_${userId}_${tenantId}`;
  }

  private formatMessageTime(iso: string | null | undefined): string {
    try {
      const d = iso ? new Date(iso) : new Date();
      return d.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  public async loadSessionsFromServer() {
    this.isLoadingHistory.set(true);
    try {
      const rows = await this.aiService.getChatHistorySessions(undefined, 40);
      const mapped: AiChatSession[] = (rows || []).map((r: any) => ({
        id: r.id,
        title: r.title || 'Untitled conversation',
        updatedAt: r.updatedAt || r.createdAt || new Date().toISOString(),
        messageCount: typeof r.messageCount === 'number' ? r.messageCount : 0
      }));
      this.chatSessions.set(mapped);
      this.historySyncMode.set('cloud');
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(this.getHistoryStorageKey(), JSON.stringify(mapped));
        } catch {}
      }
    } catch {
      this.historySyncMode.set('offline');
      if (typeof window !== 'undefined') {
        try {
          const raw = localStorage.getItem(this.getHistoryStorageKey());
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              this.chatSessions.set(parsed);
            }
          }
        } catch {}
      }
    } finally {
      this.isLoadingHistory.set(false);
    }
  }

  public filteredChatSessions(): AiChatSession[] {
    const q = this.historySearchQuery().trim().toLowerCase();
    const list = this.chatSessions();
    if (!q) return list;
    return list.filter(s =>
      s.title.toLowerCase().includes(q) ||
      (s.messages || []).some(m => m.text.toLowerCase().includes(q))
    );
  }

  public async loadChatSession(session: AiChatSession) {
    this.stopSpeaking();
    this.activeSessionId.set(session.id);
    this.actionFeedback.set(null);

    if (this.isServerSessionGuid(session.id)) {
      this.isLoadingSessionDetail.set(true);
      try {
        const detail = await this.aiService.getChatSessionDetail(session.id);
        const mapped: AiChatMessage[] = (detail?.messages || []).map((m: any) => ({
          id: m.id,
          role: m.role === 'user' ? 'user' : 'assistant',
          text: m.text || '',
          provider: m.provider || undefined,
          tools: Array.isArray(m.tools) ? m.tools : [],
          actionCards: Array.isArray(m.actionCards) ? m.actionCards : [],
          timestamp: this.formatMessageTime(m.createdAt),
          feedbackRating: m.feedbackRating === 1 ? 1 : (m.feedbackRating === -1 ? -1 : null),
          imagePreviewUrl: m.attachment?.previewUrl || undefined,
          attachment: m.attachment || null
        }));
        this.messages.set(mapped.length > 0 ? mapped : [
          {
            role: 'assistant',
            text: this.buildDynamicWelcomeMessage(),
            provider: 'RetailOS AI Agent • Synced',
            tools: [],
            actionCards: [],
            timestamp: this.formatMessageTime(null)
          }
        ]);
      } catch {
        this.actionFeedback.set('Could not load conversation from server.');
      } finally {
        this.isLoadingSessionDetail.set(false);
      }
    } else if (session.messages && session.messages.length > 0) {
      this.messages.set([...session.messages]);
    }
  }

  public async deleteChatSession(sessionId: string, event: MouseEvent) {
    event.stopPropagation();
    const next = this.chatSessions().filter(s => s.id !== sessionId);
    this.chatSessions.set(next);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(this.getHistoryStorageKey(), JSON.stringify(next));
      } catch {}
    }
    if (this.activeSessionId() === sessionId) {
      this.startNewChat();
    }
    if (this.isServerSessionGuid(sessionId)) {
      try {
        await this.aiService.deleteChatHistorySession(sessionId);
        this.actionFeedback.set('✓ Chat removed from your synced history.');
      } catch {
        this.actionFeedback.set('Could not delete chat on server — refreshing list.');
        this.loadSessionsFromServer().catch(() => {});
      }
    }
  }

  public requestClearAllHistory() {
    if (this.chatSessions().length === 0) return;
    this.confirmingClearAllHistory.set(true);
  }

  public cancelClearAllHistory() {
    this.confirmingClearAllHistory.set(false);
  }

  public async confirmClearAllHistory() {
    if (this.isClearingHistory()) return;
    this.isClearingHistory.set(true);
    try {
      const res = await this.aiService.clearAllChatHistorySessions();
      const count = res?.archivedCount ?? this.chatSessions().length;
      this.chatSessions.set([]);
      this.confirmingClearAllHistory.set(false);
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem(this.getHistoryStorageKey());
        } catch {}
      }
      this.startNewChat();
      this.actionFeedback.set(`✓ Cleared ${count} saved chat(s) from your account history.`);
    } catch {
      // Fallback: if offline, clear local cache so user isn't stuck
      this.chatSessions.set([]);
      this.confirmingClearAllHistory.set(false);
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem(this.getHistoryStorageKey());
        } catch {}
      }
      this.startNewChat();
      this.actionFeedback.set('Cleared local cached history (server unreachable).');
    } finally {
      this.isClearingHistory.set(false);
    }
  }

  public formatSessionTime(iso: string): string {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('en-NG', { month: 'short', day: 'numeric' }) + ' ' +
        d.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  // ── Model Selector & Quota Status Helpers ─────────────────────────────

  public setPreferredProvider(val: 'Auto' | 'Gemini' | 'Groq' | 'Offline') {
    this.selectedProvider.set(val);
    if (typeof window !== 'undefined') {
      try { localStorage.setItem('retailos_ai_preferred_provider', val); } catch {}
    }
    this.actionFeedback.set(`AI Engine set to ${val === 'Auto' ? 'Auto (Gemini → Groq Failover)' : val}`);
  }

  public getProviderOption(name: string): any {
    const list: any[] = this.aiService.systemStatus()?.availableProviders || [];
    return list.find(p => p.name?.toLowerCase() === name.toLowerCase()) || null;
  }

  private syncQuotaStateFromStatus(status: any) {
    if (!status) return;
    if (status.allCloudQuotasExhausted) {
      this.isAllCloudExhausted.set(true);
      this.quotaAlertBanner.set('Token quota exhausted on both Gemini and Groq — running on Offline ML.NET Safety Net.');
    } else if (status.isFailoverActive && status.failoverReason) {
      this.isAllCloudExhausted.set(false);
      this.quotaAlertBanner.set(status.failoverReason);
    } else if (!status.isFailoverActive) {
      this.isAllCloudExhausted.set(false);
      this.quotaAlertBanner.set(null);
    }
  }

  public async retryCloudProvidersNow() {
    this.isProcessing.set(true);
    try {
      const st = await this.aiService.resetFailoverCooldowns();
      this.syncQuotaStateFromStatus(st);
      this.quotaAlertBanner.set(null);
      this.isAllCloudExhausted.set(false);
      this.actionFeedback.set('✓ Provider cooldowns cleared — retrying live cloud models.');
    } catch {
      this.actionFeedback.set('Could not reset provider cooldowns.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  // ── Voice Input (Web Speech Recognition) & Voice Output (TTS) ─────────

  public toggleVoiceInput() {
    if (!this.isVoiceSupported) {
      this.actionFeedback.set('Voice input requires Chrome or Edge browser.');
      return;
    }
    if (this.isListening()) {
      this.stopListening();
      return;
    }

    try {
      const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const rec = new SpeechRec();
      rec.lang = 'en-NG';
      rec.interimResults = true;
      rec.continuous = false;

      const baseText = this.promptInput().trim();
      rec.onstart = () => this.isListening.set(true);
      rec.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        const combined = baseText ? `${baseText} ${transcript.trim()}` : transcript.trim();
        this.promptInput.set(combined);
      };
      rec.onerror = (err: any) => {
        this.isListening.set(false);
        if (err?.error === 'not-allowed') {
          this.actionFeedback.set('Microphone permission denied. Allow mic access in your browser bar.');
        }
      };
      rec.onend = () => {
        this.isListening.set(false);
        this.speechRecognition = null;
        if (this.handsFreeVoiceMode() && this.promptInput().trim().length > 1) {
          this.sendPrompt();
        }
      };

      this.speechRecognition = rec;
      rec.start();
    } catch {
      this.isListening.set(false);
      this.actionFeedback.set('Could not start microphone voice capture.');
    }
  }

  public stopListening() {
    if (this.speechRecognition) {
      try { this.speechRecognition.stop(); } catch {}
      this.speechRecognition = null;
    }
    this.isListening.set(false);
  }

  public toggleHandsFreeVoiceMode() {
    this.handsFreeVoiceMode.update(v => !v);
    if (this.handsFreeVoiceMode()) {
      this.autoReadReplies.set(true);
      this.actionFeedback.set('🎙️ Hands-Free Voice ON — speak and it will auto-send & read replies aloud!');
    } else {
      this.actionFeedback.set('Hands-Free auto-send turned off.');
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('retailos_ai_handsfree', String(this.handsFreeVoiceMode()));
        localStorage.setItem('retailos_ai_autoread', String(this.autoReadReplies()));
      } catch {}
    }
  }

  // ── Multi-Format File Attachment (Images, PDF, CSV, DOCX, TXT → Cloudinary) ──

  public onImageFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file) return;
    this.readAndAttachFile(file);
    input.value = '';
  }

  public onPromptPaste(event: ClipboardEvent) {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind === 'file') {
        const file = items[i].getAsFile();
        if (file) {
          this.readAndAttachFile(file);
          event.preventDefault();
          break;
        }
      }
    }
  }

  public onDragOver(event: DragEvent) {
    event.preventDefault();
  }

  public onDropFile(event: DragEvent) {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      this.readAndAttachFile(file);
    }
  }

  private readAndAttachFile(file: File) {
    const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';
    const allowedExts = new Set(['jpg', 'jpeg', 'png', 'webp', 'pdf', 'csv', 'docx', 'txt']);
    const isImg = file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp'].includes(ext);

    if (!isImg && !allowedExts.has(ext)) {
      this.actionFeedback.set('Supported files: Images (JPG, PNG, WEBP), PDF, CSV, DOCX, and TXT.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      this.actionFeedback.set('File must be under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const resolvedMime = file.type || (
        ext === 'pdf' ? 'application/pdf'
          : (ext === 'csv' ? 'text/csv'
              : (ext === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                  : (ext === 'txt' ? 'text/plain' : 'image/jpeg')))
      );
      this.attachedImageBase64.set(dataUrl);
      this.attachedImageMime.set(resolvedMime);
      this.attachedImageName.set(file.name || 'uploaded-file');
      this.attachedFileSize.set(file.size);
      this.isAttachedFileImage.set(isImg);
      this.actionFeedback.set(`📎 Attached "${file.name}" (${this.formatFileSize(file.size)}) — tap Send to analyze & save to Cloudinary.`);
    };
    reader.readAsDataURL(file);
  }

  public clearAttachedImage() {
    this.attachedImageBase64.set(null);
    this.attachedImageMime.set(null);
    this.attachedImageName.set(null);
    this.attachedFileSize.set(0);
    this.isAttachedFileImage.set(false);
  }

  public formatFileSize(bytes: number | null | undefined): string {
    const b = Number(bytes || 0);
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  }

  public getFileTypeIcon(fileName?: string | null, contentType?: string | null): string {
    const name = (fileName || '').toLowerCase();
    const mime = (contentType || '').toLowerCase();
    if (mime.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/.test(name)) return '🖼️';
    if (mime.includes('pdf') || name.endsWith('.pdf')) return '📄';
    if (mime.includes('csv') || name.endsWith('.csv')) return '📊';
    if (mime.includes('word') || name.endsWith('.docx')) return '📝';
    return '📎';
  }

  public async openOrDownloadAttachment(att: AiAttachmentSummary) {
    if (!att?.id) return;
    try {
      const blob = await this.aiService.downloadAttachmentBlob(att.id);
      const url = URL.createObjectURL(blob);
      const isInlinePreviewable = att.contentType.startsWith('image/') || att.contentType === 'application/pdf';
      if (isInlinePreviewable) {
        window.open(url, '_blank');
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = att.fileName || 'download';
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      this.actionFeedback.set('Could not download attachment from server.');
    }
  }

  // ── Proactive Morning Briefing (#2) ──────────────────────────────────

  public loadDailyBriefingSilently() {
    this.aiService.getDailyBriefing()
      .then(rep => this.dailyBriefing.set(rep))
      .catch(() => {});
  }

  public async openDailyBriefingInChat() {
    if (this.isLoadingBriefing()) return;
    this.isLoadingBriefing.set(true);
    this.actionFeedback.set(null);
    try {
      const rep = await this.aiService.getDailyBriefing();
      this.dailyBriefing.set(rep);
      const card = {
        cardType: 'DailyBriefingCard',
        title: `Daily Retail Briefing (${rep.totalAlerts} Alert(s))`,
        subtitle: rep.totalAlerts === 0
          ? `All clear across your ${rep.roleScope} scope`
          : `${rep.criticalAlerts} critical • ${rep.expiringWithin14DaysCount} expiry • ${rep.stockoutRiskCount} low stock • ${rep.pendingDeliveryCount} pending deliveries`,
        statusBadge: rep.criticalAlerts > 0 ? `${rep.criticalAlerts} Critical` : (rep.totalAlerts > 0 ? 'Attention' : 'All Clear'),
        severity: rep.criticalAlerts > 0 ? 'Danger' : (rep.totalAlerts > 0 ? 'Warning' : 'Success'),
        primaryActionLabel: 'Open Dashboard',
        primaryActionEndpoint: '/api/ai/intelligence/daily-briefing',
        payload: rep
      };
      this.appendAssistantActionResult(rep.summary, 'DeepSystemIntelligenceAiTools.GetProactiveDailyBriefing', card);
    } catch {
      this.actionFeedback.set('Could not load Daily Briefing right now.');
    } finally {
      this.isLoadingBriefing.set(false);
    }
  }

  // ── One-Click Invoice Scan Line Confirmation (#1) ─────────────────────

  public async confirmInvoiceLineAction(line: any) {
    if (!line || this.isProcessing()) return;
    this.isProcessing.set(true);
    this.actionFeedback.set(null);
    try {
      if (line.existsInCatalog && line.matchedProductName) {
        const res = await this.aiService.updateInventoryInteractive({
          productNameOrSku: line.matchedSku || line.matchedProductName,
          quantity: Number(line.quantity || 1),
          mode: 'Add',
          storeId: this.contextService.effectiveStoreId() || null,
          tenantId: this.contextService.effectiveTenantId() || null,
          commitNow: true
        });
        line._confirmed = true;
        this.actionFeedback.set(`✓ ${res.promptQuestionOrSummary}`);
        this.appendAssistantActionResult(res.promptQuestionOrSummary, 'VisionInvoice.ReceiveStock');
      } else {
        const res = await this.aiService.createProductInteractive({
          name: line.extractedName,
          sellingPrice: Number(line.suggestedSellingPrice || line.unitCost || 1000),
          costPrice: line.unitCost ? Number(line.unitCost) : null,
          initialStockQuantity: Number(line.quantity || 1),
          storeId: this.contextService.effectiveStoreId() || null,
          tenantId: this.contextService.effectiveTenantId() || null,
          commitNow: true
        });
        line._confirmed = true;
        this.actionFeedback.set(`✓ ${res.promptQuestionOrSummary}`);
        this.appendAssistantActionResult(res.promptQuestionOrSummary, 'VisionInvoice.CreateProduct');
      }
    } catch (e: any) {
      this.actionFeedback.set(e?.error?.message || 'Could not apply scanned invoice line.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  // ── Thumbs Up / Down Feedback on Assistant Replies (#6) ──────────────

  public async rateMessage(msg: AiChatMessage, index: number, rating: 1 | -1) {
    const nextRating: 1 | -1 | null = msg.feedbackRating === rating ? null : rating;
    this.messages.update(list => list.map((m, i) => i === index ? { ...m, feedbackRating: nextRating } : m));

    if (msg.id && this.isServerSessionGuid(msg.id)) {
      try {
        await this.aiService.submitMessageFeedback(msg.id, nextRating ?? 0);
        this.actionFeedback.set(nextRating === 1 ? '👍 Thanks! Feedback saved.' : (nextRating === -1 ? '👎 Feedback recorded for accuracy review.' : 'Feedback cleared.'));
      } catch {}
    } else {
      this.actionFeedback.set(nextRating === 1 ? '👍 Thanks for your feedback!' : (nextRating === -1 ? '👎 Feedback noted.' : null));
    }
  }

  // ── One-Click CSV Export & Printable Report for AI Data Cards (#3) ───

  public canExportCard(card: any): boolean {
    const exportable = new Set([
      'ProductDeepProfile', 'StaffPerformanceLeaderboard', 'TerminalPerformanceLeaderboard',
      'TillSessionDeepList', 'PurchaseCardForensics', 'AuditLogDeepList',
      'CategoryDeepList', 'InventoryLedger', 'GiftCardBalanceList',
      'ExpiringBatchesReport', 'InvoiceScanDraft', 'CustomerDeepProfile'
    ]);
    return exportable.has(card?.cardType);
  }

  private buildCardExportRows(card: any): { headers: string[]; rows: string[][] } {
    const p = card?.payload || {};
    switch (card?.cardType) {
      case 'ProductDeepProfile':
        return {
          headers: ['Product', 'SKU', 'Store', 'Stock Available', 'Selling Price (NGN)', 'Price Source', 'Status'],
          rows: (p.storeBreakdowns || []).map((s: any) => [p.name, p.masterSku, s.storeName, s.quantityAvailable, s.sellingPrice, s.priceSource, s.stockStatus])
        };
      case 'StaffPerformanceLeaderboard':
        return {
          headers: ['Rank', 'Staff Name', 'Employee No', 'Role', 'Store', 'Sales Count', 'Units Sold', 'Revenue (NGN)', 'Avg Basket'],
          rows: (p.staff || []).map((s: any) => [s.rank, s.fullName, s.employeeNo, s.roleName, s.storeName, s.completedTransactions, s.totalUnitsSold, s.totalRevenue, s.averageBasket])
        };
      case 'TerminalPerformanceLeaderboard':
        return {
          headers: ['Rank', 'Terminal Code', 'Label', 'Store', 'Status', 'Sales Count', 'Revenue (NGN)', 'Avg Ticket'],
          rows: (p.terminals || []).map((t: any) => [t.rank, t.terminalCode, t.label, t.storeName, t.status, t.completedTransactions, t.totalRevenue, t.averageTicket])
        };
      case 'TillSessionDeepList':
        return {
          headers: ['Terminal', 'Store', 'Cashier', 'Status', 'Opening Float', 'Sales Total', 'Closing Cash', 'Variance'],
          rows: (p.sessions || []).map((s: any) => [s.terminalLabel, s.storeName, s.cashierName, s.status, s.openingFloat, s.salesTotal, s.closingCash ?? '', s.variance ?? ''])
        };
      case 'PurchaseCardForensics':
        return {
          headers: ['Reference', 'Type', 'Store', 'Terminal', 'Staff', 'Buyer Type', 'Buyer Name', 'Payment / Card', 'Amount (NGN)', 'Timestamp'],
          rows: (p.records || []).map((r: any) => [r.referenceNumber, r.recordType, r.storeName, r.terminalName, r.staffName, r.buyerType, r.buyerName, (r.paymentDetails || []).join(' | '), r.amount, r.timestamp])
        };
      case 'AuditLogDeepList':
        return {
          headers: ['Action', 'Entity Type', 'Entity ID', 'Actor', 'Store', 'Changes', 'Timestamp'],
          rows: (p.entries || []).map((a: any) => [a.action, a.entityType, a.entityId, a.actorName, a.storeName || '', a.changesSummary || '', a.createdAt])
        };
      case 'CategoryDeepList':
        return {
          headers: ['Category', 'Products', 'Active SKUs', 'Total Stock Units', 'Retail Valuation (NGN)'],
          rows: (p.categories || []).map((c: any) => [c.name, c.productCount, c.activeVariantCount, c.totalStockUnits, c.totalRetailValuation])
        };
      case 'InventoryLedger':
        return {
          headers: ['Product', 'SKU', 'Store', 'On Hand', 'Available', 'Reorder Point', 'Status'],
          rows: (p.items || []).map((i: any) => [i.productName, i.sku, i.storeName, i.quantityOnHand, i.quantityAvailable, i.reorderPoint, i.status])
        };
      case 'GiftCardBalanceList':
        return {
          headers: ['Card Number', 'Holder', 'Store', 'Balance (NGN)', 'Initial Value', 'Status'],
          rows: (p.cards || []).map((c: any) => [c.cardNumber, c.customerName || 'Anonymous', c.storeName || '', c.balance, c.initialValue, c.isActive ? 'Active' : 'Inactive'])
        };
      case 'ExpiringBatchesReport':
        return {
          headers: ['Product', 'SKU', 'Store', 'Batch #', 'Qty Available', 'Expiry Date', 'Status'],
          rows: (p.batches || []).map((b: any) => [b.productName, b.sku, b.storeName, b.batchNumber, b.quantityAvailable, b.expiryDate || '', b.status])
        };
      case 'InvoiceScanDraft':
        return {
          headers: ['Extracted Item', 'Matched SKU', 'Quantity', 'Unit Cost', 'Suggested Price', 'Batch', 'Expiry', 'Action'],
          rows: (p.lines || []).map((l: any) => [l.extractedName, l.matchedSku || 'NEW', l.quantity, l.unitCost ?? '', l.suggestedSellingPrice ?? '', l.batchNumber || '', l.expiryDate || '', l.recommendedAction])
        };
      case 'CustomerDeepProfile':
        return {
          headers: ['Receipt #', 'Store', 'Cashier', 'Terminal', 'Amount (NGN)', 'Status', 'Date'],
          rows: (p.recentPurchases || []).map((r: any) => [r.receiptNumber, r.storeName, r.cashierName, r.terminalName, r.grandTotal, r.status, r.createdAt])
        };
      default:
        return { headers: [], rows: [] };
    }
  }

  public exportCardToCsv(card: any) {
    const { headers, rows } = this.buildCardExportRows(card);
    if (headers.length === 0) return;
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(esc).join(','), ...rows.map(r => r.map(esc).join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `retailos-ai-${(card.cardType || 'report').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.actionFeedback.set(`📥 Exported ${rows.length} row(s) to CSV.`);
  }

  public printCardReport(card: any) {
    const { headers, rows } = this.buildCardExportRows(card);
    const win = window.open('', '_blank', 'width=960,height=720');
    if (!win) return;
    const th = headers.map(h => `<th style="text-align:left;padding:8px;border-bottom:2px solid #e5e7eb;font-size:11px;text-transform:uppercase;color:#6b7280;">${h}</th>`).join('');
    const tr = rows.map(r => `<tr>${r.map(v => `<td style="padding:7px 8px;border-bottom:1px solid #f3f4f6;font-size:12px;">${String(v ?? '')}</td>`).join('')}</tr>`).join('');
    win.document.write(`<!DOCTYPE html><html><head><title>${card.title} — RetailOS AI Report</title>
      <style>body{font-family:'Segoe UI',system-ui,sans-serif;margin:24px;color:#111827;} .top{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #4f46e5;padding-bottom:12px;margin-bottom:16px;} table{width:100%;border-collapse:collapse;} @media print{.no-print{display:none;}}</style></head>
      <body><div class="top"><div><h2 style="margin:0;">${card.title}</h2><div style="font-size:12px;color:#6b7280;margin-top:4px;">${card.subtitle || ''} • Generated ${new Date().toLocaleString()}</div></div>
      <button class="no-print" onclick="window.print()" style="background:#4f46e5;color:#fff;border:none;padding:8px 16px;border-radius:6px;font-weight:700;cursor:pointer;">🖨️ Print / Save PDF</button></div>
      <table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></body></html>`);
    win.document.close();
  }

  public toggleAutoReadReplies() {
    this.autoReadReplies.update(v => !v);
    if (typeof window !== 'undefined') {
      try { localStorage.setItem('retailos_ai_autoread', String(this.autoReadReplies())); } catch {}
    }
    if (!this.autoReadReplies()) {
      this.stopSpeaking();
    }
  }

  private cleanTextForSpeech(raw: string): string {
    return (raw || '')
      .replace(/\*\*\*(.+?)\*\*\*/g, '$1')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/₦/g, 'Naira ')
      .replace(/[#*_~]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  public speakMessage(text: string, index: number) {
    if (!this.isTtsSupported) {
      this.actionFeedback.set('Text-to-Speech is not supported in this browser.');
      return;
    }
    if (this.speakingMessageIndex() === index) {
      this.stopSpeaking();
      return;
    }

    this.stopSpeaking();
    const cleaned = this.cleanTextForSpeech(text);
    if (!cleaned) return;

    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.lang = 'en-US';
    utterance.rate = 1.02;
    utterance.onend = () => this.speakingMessageIndex.set(null);
    utterance.onerror = () => this.speakingMessageIndex.set(null);

    this.speakingMessageIndex.set(index);
    window.speechSynthesis.speak(utterance);
  }

  public stopSpeaking() {
    if (this.isTtsSupported) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    this.speakingMessageIndex.set(null);
  }

  private getGreetingPrefix(): string {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  private getUserFirstName(): string {
    const user = this.authService.currentUser();
    if (user?.name) {
      return user.name.split(' ')[0];
    }
    if (user?.email) {
      const part = user.email.split('@')[0];
      return part.charAt(0).toUpperCase() + part.slice(1);
    }
    return 'Admin';
  }

  public buildDynamicWelcomeMessage(): string {
    const timeGreeting = this.getGreetingPrefix();
    const userName = this.getUserFirstName();
    const tenant = this.contextService.selectedTenant()?.businessName;
    const store = this.contextService.selectedStore()?.name;

    const scopeText = tenant && store
      ? `${tenant} (${store})`
      : (tenant ? tenant : (store ? store : 'your retail network'));

    const pool = [
      `${timeGreeting}, ${userName}! How can I help you manage ${scopeText} today?`,
      `Hey ${userName} — ready when you are. Want to check registered tenants, review stock levels, or handle gift cards?`,
      `${timeGreeting}, ${userName}. Ask me anything about ${scopeText}, sales performance, or inventory.`,
      `Hi ${userName}! I'm connected to your live RetailOS database and ML.NET models. What should we look into first?`,
      `Welcome back, ${userName}. Let me know if you want to inspect tenants, create products, or automate stock updates.`,
      `${timeGreeting}, ${userName}! What are we working on for ${scopeText} right now?`,
      `Hello ${userName} — I'm here and ready. Tell me what you'd like to check or set up today.`,
      `Good to see you, ${userName}. Ask for live company data, gift card balances, product creation, or stock forecasts anytime.`
    ];

    let idx = Math.floor(Math.random() * pool.length);
    if (idx === this.lastGreetingIndex && pool.length > 1) {
      idx = (idx + 1) % pool.length;
    }
    this.lastGreetingIndex = idx;
    return pool[idx];
  }

  public startNewChat() {
    this.stopSpeaking();
    this.activeSessionId.set('');
    const status = this.aiService.systemStatus();
    const providerLabel = status?.hasApiKeyConfigured
      ? (status.isFailoverActive
          ? `${status.effectiveProvider || 'Groq'} Failover Live • ML.NET`
          : `${status.effectiveProvider || status.activeProvider || 'Gemini'} Live • ML.NET`)
      : 'Offline ML.NET Mode • Live DB';

    this.actionFeedback.set(null);
    this.messages.set([
      {
        role: 'assistant',
        text: this.buildDynamicWelcomeMessage(),
        provider: providerLabel,
        tools: [],
        actionCards: [],
        timestamp: new Date().toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })
      }
    ]);
  }

  usePreset(text: string) {
    this.promptInput.set(text);
    this.sendPrompt();
  }

  async sendPrompt() {
    const text = this.promptInput().trim();
    const fileBase64 = this.attachedImageBase64();
    const fileMime = this.attachedImageMime();
    const fileName = this.attachedImageName();
    const fileSize = this.attachedFileSize();
    const isImageFile = this.isAttachedFileImage();
    if ((!text && !fileBase64) || this.isProcessing()) return;

    this.stopListening();

    // Instant voice read-aloud command if user asks "read that out loud" / "read it to me"
    const lower = text.toLowerCase();
    if (!fileBase64 && /\b(read\s+(that|it|this|last|aloud|out\s+loud)|speak\s+(that|it|aloud))\b/.test(lower)) {
      const msgs = this.messages();
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].role === 'assistant') {
          this.promptInput.set('');
          this.speakMessage(msgs[i].text, i);
          return;
        }
      }
    }

    const history = this.messages()
      .slice(-6)
      .map(m => ({ role: m.role, content: m.text }));

    const effectivePrompt = text || `Analyze uploaded file '${fileName || 'document'}' and extract products, quantities, costs, batch numbers, expiry dates, or key insights.`;
    const now = new Date().toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' });
    const userMsgIdx = this.messages().length;
    this.messages.update(list => [...list, {
      role: 'user',
      text: effectivePrompt,
      imagePreviewUrl: isImageFile && fileBase64 ? fileBase64 : undefined,
      attachment: fileBase64 ? {
        id: '',
        fileName: fileName || 'uploaded-file',
        contentType: fileMime || 'application/octet-stream',
        fileSizeBytes: fileSize,
        storageProvider: 'Uploading…',
        downloadUrl: ''
      } : null,
      timestamp: now
    }]);
    this.promptInput.set('');
    this.clearAttachedImage();
    this.isProcessing.set(true);
    this.liveProgressStep.set(fileBase64 ? `📎 Uploading & reading '${fileName || 'file'}'...` : '🧠 Connecting to RetailOS AI...');
    this.streamingAssistantText.set('');
    this.actionFeedback.set(null);

    try {
      const storeId = this.contextService.selectedStoreId() || undefined;
      const tenantId = this.contextService.effectiveTenantId() || null;
      const serverSessionId = this.isServerSessionGuid(this.activeSessionId()) ? this.activeSessionId() : null;
      const res = await this.aiService.copilotChatStream(
        {
          prompt: effectivePrompt,
          storeId,
          tenantId,
          currentPage: this.router.url,
          history,
          preferredProvider: this.selectedProvider(),
          sessionId: serverSessionId,
          imageBase64: isImageFile ? fileBase64 : null,
          imageMimeType: isImageFile ? fileMime : null,
          attachmentBase64: fileBase64,
          attachmentFileName: fileName,
          attachmentMimeType: fileMime
        },
        {
          onStep: (label) => this.liveProgressStep.set(label),
          onChunk: (chunk) => this.streamingAssistantText.update(prev => prev + chunk)
        }
      );

      if (res.userAttachment) {
        this.messages.update(list => list.map((m, i) =>
          i === userMsgIdx ? { ...m, attachment: res.userAttachment, imagePreviewUrl: m.imagePreviewUrl || res.userAttachment.previewUrl || undefined } : m
        ));
      }

      // Sync inline form defaults if a ProductCreationWizard or InventoryUpdateWizard card was returned
      for (const c of (res.actionCards || [])) {
        if (c.cardType === 'ProductCreationWizard' && c.payload) {
          this.inlineProductForm = {
            name: c.payload.name || '',
            sellingPrice: c.payload.sellingPrice || null,
            costPrice: c.payload.costPrice || null,
            initialStockQuantity: c.payload.initialStockQuantity || null
          };
        } else if (c.cardType === 'InventoryUpdateWizard' && c.payload) {
          this.inlineInventoryForm = {
            productNameOrSku: c.payload.productName || '',
            quantity: null,
            mode: 'Add'
          };
        } else if (c.cardType === 'CustomerCreationWizard' && c.payload) {
          this.inlineCustomerForm = {
            firstName: c.payload.firstName || '',
            lastName: c.payload.lastName || '',
            phone: c.payload.phone || '',
            email: c.payload.email || ''
          };
        } else if (c.cardType === 'StaffCreationWizard' && c.payload) {
          this.inlineStaffForm = {
            firstName: c.payload.firstName || '',
            lastName: c.payload.lastName || '',
            email: c.payload.email || '',
            roleName: c.payload.resolvedRoleName || c.payload.resolvedSystemRole || 'Cashier',
            storeName: c.payload.resolvedStoreName || ''
          };
        } else if (c.cardType === 'StoreCreationWizard' && c.payload) {
          this.inlineStoreForm = {
            name: c.payload.name || '',
            code: c.payload.code || '',
            city: c.payload.city || '',
            address: c.payload.address || '',
            phone: c.payload.phone || ''
          };
        } else if (c.cardType === 'PromotionCreationWizard' && c.payload) {
          this.inlinePromotionForm = {
            name: c.payload.name || '',
            type: c.payload.type || 'Percent',
            value: c.payload.value || null,
            code: c.payload.code || '',
            minPurchase: null,
            durationDays: 30
          };
        } else if (c.cardType === 'TenantCreationWizard' && c.payload) {
          this.inlineTenantForm = {
            businessName: c.payload.businessName || '',
            contactEmail: c.payload.contactEmail || '',
            adminFirstName: c.payload.adminFirstName || '',
            adminLastName: c.payload.adminLastName || '',
            adminEmail: c.payload.adminEmail || c.payload.contactEmail || '',
            plan: c.payload.plan || 'Starter'
          };
        } else if (c.cardType === 'InventoryOrderCreationWizard' && c.payload) {
          this.inlineInventoryOrderForm = {
            transferType: c.payload.transferType || 'HqToStore',
            sourceStoreName: c.payload.sourceStoreName || '',
            destinationStoreName: c.payload.destinationStoreName || '',
            productNameOrSku: c.payload.productSku ? `${c.payload.productName} (${c.payload.productSku})` : (c.payload.productName || ''),
            quantity: c.payload.quantity || null,
            driverName: c.payload.driverName || '',
            driverPhone: c.payload.driverPhone || '',
            vehiclePlateNumber: c.payload.vehiclePlateNumber || '',
            notes: c.payload.notes || ''
          };
        } else if (c.cardType === 'StockRequisitionCreationWizard' && c.payload) {
          this.inlineRequisitionForm = {
            requestingStoreName: c.payload.requestingStoreName || '',
            productNameOrSku: c.payload.productSku ? `${c.payload.productName} (${c.payload.productSku})` : (c.payload.productName || ''),
            quantity: c.payload.quantity || null,
            notes: c.payload.notes || ''
          };
        } else if (c.cardType === 'CategoryCreationWizard' && c.payload) {
          this.inlineCategoryForm = { name: c.payload.name || '' };
        } else if (c.cardType === 'RoleCreateConfirm' && c.payload) {
          this.inlineRoleForm = {
            name: c.payload.name || '',
            systemRole: c.payload.resolvedSystemRole || 'Cashier',
            description: c.payload.description || ''
          };
        } else if (c.cardType === 'CouponCreateConfirm' && c.payload) {
          this.inlineCouponForm = {
            promotionNameOrCode: c.payload.result?.promotionName || c.payload.request?.promotionNameOrCode || '',
            couponCode: c.payload.result?.couponCode || c.payload.request?.couponCode || '',
            maxUses: c.payload.result?.maxUses || c.payload.request?.maxUses || 50,
            expiryDays: 30
          };
        } else if (c.cardType === 'TerminalCreationWizard' && c.payload) {
          this.inlineTerminalForm = {
            label: c.payload.label || '',
            storeName: c.payload.storeName || '',
            ipAddress: ''
          };
        } else if (c.cardType === 'GiftCardRechargeDraft' && c.payload) {
          this.inlineRechargeForm = {
            cardNumberOrQuery: c.payload.cardNumberOrQuery || '',
            amount: c.payload.amount || null,
            paymentMethod: c.payload.paymentMethod || 'Cash'
          };
        } else if (c.cardType === 'GiftCardTransferConfirm' && c.payload) {
          this.inlineTransferForm = {
            sourceCardNumber: c.payload.sourceCardNumber || '',
            destinationCardNumber: c.payload.destinationCardNumber || '',
            amount: c.payload.amount || null
          };
        } else if (c.cardType === 'GiftCardLinkConfirm' && c.payload?.request) {
          this.inlineGiftCardLinkForm = {
            cardNumber: c.payload.request.cardNumber || '',
            customerQuery: c.payload.request.customerQuery || '',
            unlink: Boolean(c.payload.request.unlink)
          };
        } else if (c.cardType === 'LoyaltySettingsConfirm' && c.payload) {
          this.inlineLoyaltyForm = {
            enabled: c.payload.enabled ?? true,
            earnRate: c.payload.earnRate ?? 100,
            redeemRate: c.payload.redeemRate ?? 1,
            minRedemptionPoints: c.payload.minRedemptionPoints ?? 50
          };
        }
      }

      this.messages.update(list => [
        ...list,
        {
          id: res.assistantMessageId || undefined,
          role: 'assistant',
          text: res.reply,
          provider: res.providerUsed,
          tools: res.executedTools || [],
          actionCards: res.actionCards || [],
          timestamp: new Date().toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' }),
          feedbackRating: null
        }
      ]);
      if (res.sessionId) {
        this.activeSessionId.set(res.sessionId);
        this.loadSessionsFromServer().catch(() => {});
      }

      // Update Quota Exhaustion Banner & live status immediately
      if (res.isQuotaWarning || res.quotaAlertBanner || res.allCloudQuotasExhausted || res.providerUsed?.includes('Failover')) {
        this.quotaAlertBanner.set(res.quotaAlertBanner || 'Primary provider hit token quota limit — automatic backup active.');
        this.isAllCloudExhausted.set(Boolean(res.allCloudQuotasExhausted));
        this.aiService.getStatus().then(st => this.syncQuotaStateFromStatus(st)).catch(() => {});
      } else if (res.providerUsed?.includes('Live')) {
        this.quotaAlertBanner.set(null);
        this.isAllCloudExhausted.set(false);
      }

      // Optional hands-free Auto-Read aloud
      if ((this.autoReadReplies() || this.handsFreeVoiceMode()) && res.reply) {
        const lastIdx = this.messages().length - 1;
        this.speakMessage(res.reply, lastIdx);
      }
    } catch (err: any) {
      this.messages.update(list => [
        ...list,
        {
          role: 'assistant',
          text: err?.error?.message || 'Could not reach RetailOS AI Agent endpoint. Make sure POS.Api is running.',
          timestamp: new Date().toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      this.isProcessing.set(false);
      this.liveProgressStep.set(null);
      this.streamingAssistantText.set('');
    }
  }

  async trainMlModel(type: 'categorizer' | 'forecaster' | 'intent') {
    this.isTrainingMl.set(true);
    this.actionFeedback.set(null);
    try {
      const res = type === 'categorizer'
        ? await this.aiService.trainCategorizer()
        : (type === 'forecaster'
            ? await this.aiService.trainForecaster()
            : await this.aiService.trainIntentClassifier());
      this.actionFeedback.set(`✓ ${res.summary}`);
    } catch (e: any) {
      this.actionFeedback.set('Failed to train ML.NET model.');
    } finally {
      this.isTrainingMl.set(false);
    }
  }

  async submitInlineProductCreation(card: any) {
    if (!this.inlineProductForm.name?.trim() || !this.inlineProductForm.sellingPrice || this.inlineProductForm.sellingPrice <= 0) {
      this.actionFeedback.set('Please enter at least Product Name and Selling Price (₦) to create the product.');
      return;
    }

    this.isProcessing.set(true);
    this.actionFeedback.set(null);
    try {
      const res = await this.aiService.createProductInteractive({
        name: this.inlineProductForm.name.trim(),
        sellingPrice: Number(this.inlineProductForm.sellingPrice),
        costPrice: this.inlineProductForm.costPrice ? Number(this.inlineProductForm.costPrice) : null,
        initialStockQuantity: this.inlineProductForm.initialStockQuantity ? Number(this.inlineProductForm.initialStockQuantity) : null,
        storeId: this.contextService.effectiveStoreId() || null,
        tenantId: this.contextService.effectiveTenantId() || null,
        commitNow: true
      });
      this.actionFeedback.set(`✓ ${res.promptQuestionOrSummary}`);
      this.appendAssistantActionResult(
        res.promptQuestionOrSummary,
        'CatalogInventoryAiTools.InteractiveCreateProduct'
      );
      this.inlineProductForm = { name: '', sellingPrice: null, costPrice: null, initialStockQuantity: null };
    } catch (e: any) {
      this.actionFeedback.set(e?.error?.message || 'Failed to create product.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  async submitInlineInventoryUpdate(card: any) {
    if (!this.inlineInventoryForm.productNameOrSku?.trim() || this.inlineInventoryForm.quantity === null || this.inlineInventoryForm.quantity < 0) {
      this.actionFeedback.set('Please enter a Product Name/SKU and a valid Quantity.');
      return;
    }

    this.isProcessing.set(true);
    this.actionFeedback.set(null);
    try {
      const res = await this.aiService.updateInventoryInteractive({
        productNameOrSku: this.inlineInventoryForm.productNameOrSku.trim(),
        quantity: Number(this.inlineInventoryForm.quantity),
        mode: this.inlineInventoryForm.mode,
        storeId: this.contextService.effectiveStoreId() || null,
        tenantId: this.contextService.effectiveTenantId() || null,
        commitNow: true
      });
      this.actionFeedback.set(`✓ ${res.promptQuestionOrSummary}`);
      this.appendAssistantActionResult(
        res.promptQuestionOrSummary,
        'CatalogInventoryAiTools.InteractiveUpdateInventory'
      );
      this.inlineInventoryForm = { productNameOrSku: '', quantity: null, mode: 'Add' };
    } catch (e: any) {
      this.actionFeedback.set(e?.error?.message || 'Failed to update inventory.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  private appendAssistantActionResult(text: string, toolName: string, extraCard?: any) {
    const actionCards = extraCard ? [extraCard] : [];
    this.messages.update(list => [
      ...list,
      {
        role: 'assistant',
        text,
        provider: 'RetailOS AI Agent • Live DB',
        tools: [toolName],
        actionCards,
        timestamp: new Date().toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })
      }
    ]);

    const sid = this.activeSessionId();
    if (this.isServerSessionGuid(sid)) {
      this.aiService.appendChatSessionMessage(sid, {
        role: 'assistant',
        text,
        provider: 'RetailOS AI Agent • Live DB',
        tools: [toolName],
        actionCards
      }).then(() => this.loadSessionsFromServer()).catch(() => {});
    }
  }

  async submitInlineCustomerCreation() {
    if (!this.inlineCustomerForm.firstName?.trim() || (!this.inlineCustomerForm.phone?.trim() && !this.inlineCustomerForm.email?.trim())) {
      this.actionFeedback.set('Please enter First Name and either Phone Number or Email.');
      return;
    }
    this.isProcessing.set(true);
    this.actionFeedback.set(null);
    try {
      const res = await this.aiService.createCustomerInteractive({
        firstName: this.inlineCustomerForm.firstName.trim(),
        lastName: this.inlineCustomerForm.lastName?.trim() || null,
        phone: this.inlineCustomerForm.phone?.trim() || null,
        email: this.inlineCustomerForm.email?.trim() || null,
        storeId: this.contextService.effectiveStoreId() || null,
        commitNow: true
      });
      this.actionFeedback.set(`✓ ${res.promptQuestionOrSummary}`);
      this.appendAssistantActionResult(res.promptQuestionOrSummary, 'PeopleAndOrgAiTools.InteractiveCreateCustomer');
      this.inlineCustomerForm = { firstName: '', lastName: '', phone: '', email: '' };
    } catch (e: any) {
      this.actionFeedback.set(e?.error?.message || 'Failed to create customer.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  async submitInlineStaffCreation() {
    if (!this.inlineStaffForm.firstName?.trim() || !this.inlineStaffForm.lastName?.trim() || !this.inlineStaffForm.email?.trim()) {
      this.actionFeedback.set('Please enter First Name, Last Name, and Email Address for the staff member.');
      return;
    }
    this.isProcessing.set(true);
    this.actionFeedback.set(null);
    try {
      const res = await this.aiService.createStaffInteractive({
        firstName: this.inlineStaffForm.firstName.trim(),
        lastName: this.inlineStaffForm.lastName.trim(),
        email: this.inlineStaffForm.email.trim(),
        roleName: this.inlineStaffForm.roleName?.trim() || 'Cashier',
        storeName: this.inlineStaffForm.storeName?.trim() || null,
        storeId: this.contextService.effectiveStoreId() || null,
        commitNow: true
      });
      this.actionFeedback.set(`✓ Staff created (${res.employeeNo}) — temporary credentials ready below!`);
      this.appendAssistantActionResult(
        res.promptQuestionOrSummary,
        'PeopleAndOrgAiTools.InteractiveCreateStaff',
        {
          cardType: 'StaffCredentialsCard',
          title: `Staff Created: ${res.firstName} ${res.lastName}`,
          subtitle: `${res.resolvedRoleName} • ${res.resolvedStoreName || 'All Stores'} • Employee #${res.employeeNo}`,
          statusBadge: 'One-Time Credentials',
          severity: 'Success',
          primaryActionLabel: 'Open Staff Page',
          payload: res
        }
      );
      this.inlineStaffForm = { firstName: '', lastName: '', email: '', roleName: 'Cashier', storeName: '' };
    } catch (e: any) {
      this.actionFeedback.set(e?.error?.message || 'Failed to create staff member.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  async submitInlineStoreCreation() {
    if (!this.inlineStoreForm.name?.trim() || !this.inlineStoreForm.city?.trim()) {
      this.actionFeedback.set('Please enter Store Name and City.');
      return;
    }
    this.isProcessing.set(true);
    this.actionFeedback.set(null);
    try {
      const res = await this.aiService.createStoreInteractive({
        name: this.inlineStoreForm.name.trim(),
        code: this.inlineStoreForm.code?.trim() || null,
        city: this.inlineStoreForm.city.trim(),
        address: this.inlineStoreForm.address?.trim() || null,
        phone: this.inlineStoreForm.phone?.trim() || null,
        commitNow: true
      });
      this.actionFeedback.set(`✓ ${res.promptQuestionOrSummary}`);
      this.appendAssistantActionResult(res.promptQuestionOrSummary, 'PeopleAndOrgAiTools.InteractiveCreateStore');
      this.inlineStoreForm = { name: '', code: '', city: '', address: '', phone: '' };
    } catch (e: any) {
      this.actionFeedback.set(e?.error?.message || 'Failed to create store.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  async submitInlinePromotionCreation() {
    if (!this.inlinePromotionForm.name?.trim() || !this.inlinePromotionForm.value || this.inlinePromotionForm.value <= 0) {
      this.actionFeedback.set('Please enter Promotion Name and Discount Value.');
      return;
    }
    this.isProcessing.set(true);
    this.actionFeedback.set(null);
    try {
      const res = await this.aiService.createPromotionInteractive({
        name: this.inlinePromotionForm.name.trim(),
        type: this.inlinePromotionForm.type,
        value: Number(this.inlinePromotionForm.value),
        code: this.inlinePromotionForm.code?.trim() || null,
        minPurchase: this.inlinePromotionForm.minPurchase ? Number(this.inlinePromotionForm.minPurchase) : null,
        durationDays: this.inlinePromotionForm.durationDays || 30,
        storeId: this.contextService.effectiveStoreId() || null,
        commitNow: true
      });
      this.actionFeedback.set(`✓ ${res.promptQuestionOrSummary}`);
      this.appendAssistantActionResult(res.promptQuestionOrSummary, 'MarketingAndSupplyChainAiTools.InteractiveCreatePromotion');
      this.inlinePromotionForm = { name: '', type: 'Percent', value: null, code: '', minPurchase: null, durationDays: 30 };
    } catch (e: any) {
      this.actionFeedback.set(e?.error?.message || 'Failed to create promotion.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  async submitInlineTenantCreation() {
    if (!this.inlineTenantForm.businessName?.trim() || !this.inlineTenantForm.contactEmail?.trim() || !this.inlineTenantForm.adminFirstName?.trim() || !this.inlineTenantForm.adminLastName?.trim()) {
      this.actionFeedback.set('Please fill Business Name, Contact Email, and Owner Admin First & Last Name.');
      return;
    }
    this.isProcessing.set(true);
    this.actionFeedback.set(null);
    try {
      const res = await this.aiService.createTenantInteractive({
        businessName: this.inlineTenantForm.businessName.trim(),
        contactEmail: this.inlineTenantForm.contactEmail.trim(),
        adminFirstName: this.inlineTenantForm.adminFirstName.trim(),
        adminLastName: this.inlineTenantForm.adminLastName.trim(),
        adminEmail: this.inlineTenantForm.adminEmail?.trim() || this.inlineTenantForm.contactEmail.trim(),
        plan: this.inlineTenantForm.plan || 'Starter',
        commitNow: true
      });
      this.actionFeedback.set(`✓ Tenant onboarded: ${res.businessName}`);
      this.appendAssistantActionResult(
        res.promptQuestionOrSummary,
        'PeopleAndOrgAiTools.InteractiveCreateTenant',
        {
          cardType: 'TenantCredentialsCard',
          title: `Tenant Created: ${res.businessName}`,
          subtitle: `Slug: ${res.slug} • Plan: ${res.plan} • Owner: ${res.adminEmail}`,
          statusBadge: 'One-Time Owner Password',
          severity: 'Success',
          primaryActionLabel: 'Open Tenants Page',
          payload: res
        }
      );
      this.inlineTenantForm = { businessName: '', contactEmail: '', adminFirstName: '', adminLastName: '', adminEmail: '', plan: 'Starter' };
    } catch (e: any) {
      this.actionFeedback.set(e?.error?.message || 'Failed to create tenant.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  async executeActionCard(card: any, printFormat: 'A4Grid' | 'ThermalLabel' = 'A4Grid') {
    this.isProcessing.set(true);
    this.actionFeedback.set(null);
    try {
      if (card.cardType === 'GiftCardBatchPrint') {
        const payload = card.payload || {};
        const issued = await this.aiService.executeBatchIssueGiftCards({
          quantity: payload.quantityRequested || 1000,
          initialValue: payload.initialValuePerCard || 5000,
          issuingStoreId: this.contextService.effectiveStoreId() || null,
          activateNow: true,
          printFormat
        });
        this.actionFeedback.set(`✓ Created ${issued.quantityCreated} gift cards (${issued.batchReference}) & opened Print Studio!`);
        this.aiService.openGiftCardPrintStudio(issued, printFormat);
      } else if (card.cardType === 'GiftCardBalanceList') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/gift-cards']);
      } else if (card.cardType === 'EmptyGiftCardsAudit') {
        const res = await this.aiService.deactivateEmptyGiftCards();
        this.actionFeedback.set(`✓ ${res.message}`);
      } else if (card.cardType === 'GiftCardSecurityAction') {
        const p = card.payload || {};
        const res = await this.aiService.executeGiftCardSecurityAction(
          p.cardNumberOrQuery || 'GC-8842',
          p.actionType || 'Block',
          'Confirmed from RetailOS AI Agent',
          true
        );
        this.actionFeedback.set(`✓ ${res.summary}`);
      } else if (card.cardType === 'GiftCardRechargeDraft') {
        const cardNo = this.inlineRechargeForm.cardNumberOrQuery?.trim() || card.payload?.cardNumberOrQuery;
        const amt = Number(this.inlineRechargeForm.amount || card.payload?.amount || 0);
        if (!cardNo || amt <= 0) {
          this.actionFeedback.set('Please enter both Gift Card Number and a Top-Up Amount (> 0).');
          return;
        }
        const res = await this.aiService.rechargeGiftCardByAi({
          cardNumberOrQuery: cardNo,
          amount: amt,
          paymentMethod: this.inlineRechargeForm.paymentMethod || 'Cash',
          notes: 'Top-up confirmed via RetailOS AI Agent',
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, 'GiftCardAiTools.RechargeGiftCard');
      } else if (card.cardType === 'GiftCardDeleteDraft') {
        const p = card.payload || {};
        if (!p.matchedCount) {
          this.aiService.isCopilotOpen.set(false);
          this.router.navigate(['/app/gift-cards']);
          return;
        }
        const res = await this.aiService.deleteGiftCardsByFilter({
          filterPrefixOrQuery: p.filterPrefixOrQuery || null,
          onlyAiGenerated: Boolean(p.onlyAiGenerated),
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, 'GiftCardAiTools.DeleteGiftCardsByFilter');
      } else if (card.cardType === 'ProductCreationWizard') {
        if (card.payload?.wasCreated) {
          this.aiService.isCopilotOpen.set(false);
          this.router.navigate(['/app/products']);
        } else {
          await this.submitInlineProductCreation(card);
        }
      } else if (card.cardType === 'CategoryCreationWizard') {
        if (card.payload?.wasCreated) {
          this.aiService.isCopilotOpen.set(false);
          this.router.navigate(['/app/categories']);
        } else {
          const catName = this.inlineCategoryForm.name?.trim();
          if (!catName) {
            this.actionFeedback.set('Please enter a Category Name.');
            return;
          }
          const res = await this.aiService.createCategoryInteractive({
            name: catName,
            tenantId: this.contextService.effectiveTenantId() || null,
            commitNow: true
          });
          this.actionFeedback.set(`✓ ${res.summary}`);
          this.appendAssistantActionResult(res.summary, 'CatalogInventoryAiTools.InteractiveCreateCategory');
          this.inlineCategoryForm = { name: '' };
        }
      } else if (card.cardType === 'InventoryOrderCreationWizard') {
        if (!this.inlineInventoryOrderForm.destinationStoreName?.trim() || !this.inlineInventoryOrderForm.productNameOrSku?.trim() || !this.inlineInventoryOrderForm.quantity || this.inlineInventoryOrderForm.quantity <= 0) {
          this.actionFeedback.set('Please select Destination Store, Product, and enter Quantity (> 0).');
          return;
        }
        const res = await this.aiService.executeAiConfirmation('/api/ai/inventory-orders/create-interactive', {
          transferType: this.inlineInventoryOrderForm.transferType || 'HqToStore',
          sourceStoreName: this.inlineInventoryOrderForm.sourceStoreName?.trim() || null,
          destinationStoreName: this.inlineInventoryOrderForm.destinationStoreName.trim(),
          productNameOrSku: this.inlineInventoryOrderForm.productNameOrSku.trim(),
          quantity: Number(this.inlineInventoryOrderForm.quantity),
          driverName: this.inlineInventoryOrderForm.driverName?.trim() || null,
          driverPhone: this.inlineInventoryOrderForm.driverPhone?.trim() || null,
          vehiclePlateNumber: this.inlineInventoryOrderForm.vehiclePlateNumber?.trim() || null,
          notes: this.inlineInventoryOrderForm.notes?.trim() || null,
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.promptQuestionOrSummary}`);
        this.appendAssistantActionResult(res.promptQuestionOrSummary, 'MarketingAndSupplyChainAiTools.InteractiveCreateInventoryOrder');
        this.inlineInventoryOrderForm = { transferType: 'HqToStore', sourceStoreName: '', destinationStoreName: '', productNameOrSku: '', quantity: null, driverName: '', driverPhone: '', vehiclePlateNumber: '', notes: '' };
      } else if (card.cardType === 'StockRequisitionCreationWizard') {
        if (!this.inlineRequisitionForm.productNameOrSku?.trim() || !this.inlineRequisitionForm.quantity || this.inlineRequisitionForm.quantity <= 0) {
          this.actionFeedback.set('Please select a Product and enter Quantity (> 0).');
          return;
        }
        const res = await this.aiService.executeAiConfirmation('/api/ai/requisitions/create-interactive', {
          requestingStoreName: this.inlineRequisitionForm.requestingStoreName?.trim() || null,
          requestingStoreId: this.contextService.effectiveStoreId() || null,
          productNameOrSku: this.inlineRequisitionForm.productNameOrSku.trim(),
          quantity: Number(this.inlineRequisitionForm.quantity),
          notes: this.inlineRequisitionForm.notes?.trim() || null,
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.promptQuestionOrSummary}`);
        this.appendAssistantActionResult(res.promptQuestionOrSummary, 'MarketingAndSupplyChainAiTools.InteractiveCreateStockRequisition');
        this.inlineRequisitionForm = { requestingStoreName: '', productNameOrSku: '', quantity: null, notes: '' };
      } else if (card.cardType === 'TerminalCreationWizard') {
        if (!this.inlineTerminalForm.label?.trim()) {
          this.actionFeedback.set('Please enter a Terminal Label (e.g., Front Counter Lane 1).');
          return;
        }
        const res = await this.aiService.executeAiConfirmation('/api/ai/terminals/create-interactive', {
          label: this.inlineTerminalForm.label.trim(),
          storeName: this.inlineTerminalForm.storeName?.trim() || null,
          storeId: this.contextService.effectiveStoreId() || null,
          ipAddress: this.inlineTerminalForm.ipAddress?.trim() || null,
          commitNow: true
        });
        this.actionFeedback.set(`✓ Registered terminal ${res.terminalCode} — Pairing Code ready!`);
        const pairCard = res.pairingCode ? {
          cardType: 'TerminalPairingCard',
          title: `Terminal Registered: ${res.label}`,
          subtitle: `${res.terminalCode} • ${res.storeName}`,
          statusBadge: '6-Digit Pairing Code',
          severity: 'Success',
          primaryActionLabel: 'Open Terminals Page',
          payload: res
        } : undefined;
        this.appendAssistantActionResult(res.summary, 'OperationsAndIntelligenceAiTools.InteractiveCreateTerminal', pairCard);
        this.inlineTerminalForm = { label: '', storeName: '', ipAddress: '' };
      } else if (card.cardType === 'TerminalPairingCard') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/terminals']);
      } else if (card.cardType === 'InventoryUpdateWizard') {
        if (card.payload?.wasUpdated) {
          this.aiService.isCopilotOpen.set(false);
          this.router.navigate(['/app/inventory']);
        } else {
          await this.submitInlineInventoryUpdate(card);
        }
      } else if (card.cardType === 'InventoryLedger') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/inventory']);
      } else if (card.cardType === 'TenantDirectory' || card.cardType === 'OnboardingDraft') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/tenants']);
      } else if (card.cardType === 'StoreDirectory') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/stores']);
      } else if (card.cardType === 'RetailOverview') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/products']);
      } else if (card.cardType === 'StockRequisitionDraft') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/inventory/requisitions']);
      } else if (card.cardType === 'StorePerformanceComparison') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/reports']);
      } else if (card.cardType === 'BulkPriceUpdateDraft') {
        const items: any[] = card.payload?.items || [];
        const updates = items.map(i => ({ variantId: i.variantId, newPrice: i.proposedPrice }));
        const res = await this.aiService.applyBulkPriceUpdate(updates);
        this.actionFeedback.set(`✓ ${res.message}`);
      } else if (card.cardType === 'CustomerCreationWizard') {
        await this.submitInlineCustomerCreation();
      } else if (card.cardType === 'StaffCreationWizard') {
        await this.submitInlineStaffCreation();
      } else if (card.cardType === 'StoreCreationWizard') {
        await this.submitInlineStoreCreation();
      } else if (card.cardType === 'PromotionCreationWizard') {
        await this.submitInlinePromotionCreation();
      } else if (card.cardType === 'TenantCreationWizard') {
        await this.submitInlineTenantCreation();
      } else if (card.cardType === 'CustomerDirectory' || card.cardType === 'CustomerDeepProfile') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/customers']);
      } else if (card.cardType === 'StaffDirectory' || card.cardType === 'StaffCredentialsCard' || card.cardType === 'StaffPerformanceLeaderboard') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/staff']);
      } else if (card.cardType === 'TenantCredentialsCard') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/tenants']);
      } else if (card.cardType === 'RoleDirectory') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/roles']);
      } else if (card.cardType === 'ProductDirectory' || card.cardType === 'ProductCatalogList' || card.cardType === 'ProductDeepProfile') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/products']);
      } else if (card.cardType === 'CategoryDirectory' || card.cardType === 'CategoryDeepList') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/categories']);
      } else if (card.cardType === 'TerminalPerformanceLeaderboard') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/terminals']);
      } else if (card.cardType === 'TillSessionDeepList') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/till-sessions']);
      } else if (card.cardType === 'PurchaseCardForensics') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/transactions']);
      } else if (card.cardType === 'AuditLogDeepList') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/audit-logs']);
      } else if (card.cardType === 'ExpiringBatchesReport' || card.cardType === 'InvoiceScanDraft') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/inventory']);
      } else if (card.cardType === 'DailyBriefingCard') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/dashboard']);
      } else if (card.cardType === 'PromotionDirectory') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/promotions']);
      } else if (card.cardType === 'LoyaltyOverview') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/loyalty']);
      } else if (card.cardType === 'StockRequisitionList') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/inventory/requisitions']);
      } else if (card.cardType === 'InventoryOrderList') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/inventory']);
      } else if (card.cardType === 'TerminalDirectory') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/terminals']);
      } else if (card.cardType === 'TransactionReadOnlyList') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/transactions']);
      } else if (card.cardType === 'TillSessionReadOnlyList') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/till-sessions']);
      } else if (card.cardType === 'ExecutiveAnalyticsReport') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/reports']);
      } else if (card.cardType === 'AuditLogReadOnlyList') {
        this.aiService.isCopilotOpen.set(false);
        this.router.navigate(['/app/audit-logs']);
      } else if (card.cardType === 'SoftDeactivateConfirm') {
        const p = card.payload || {};
        if (!p.found) return;
        const res = await this.aiService.executeAiConfirmation('/api/ai/soft-deactivate', {
          entityType: p.entityType,
          targetQuery: p.targetQuery,
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, `SoftDeactivate.${p.entityType}`);
      } else if (card.cardType === 'StaffLifecycleConfirm') {
        const p = card.payload || {};
        if (!p.staffFound) { this.router.navigate(['/app/staff']); return; }
        const res = await this.aiService.executeAiConfirmation('/api/ai/staff/lifecycle', {
          staffQuery: p.staffQuery,
          action: p.action,
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        const credsCard = res.generatedPassword ? {
          cardType: 'StaffCredentialsCard',
          title: `Temporary Credentials: ${res.staffName}`,
          subtitle: res.email || '',
          statusBadge: 'One-Time Credentials',
          severity: 'Success',
          primaryActionLabel: 'Open Staff Page',
          payload: res
        } : undefined;
        this.appendAssistantActionResult(res.summary, 'PeopleAndOrgAiTools.ExecuteStaffLifecycle', credsCard);
      } else if (card.cardType === 'RoleCreateConfirm') {
        const name = this.inlineRoleForm.name?.trim() || card.payload?.name;
        if (!name) { this.actionFeedback.set('Please enter a Role Name.'); return; }
        const res = await this.aiService.executeAiConfirmation('/api/ai/roles/create-interactive', {
          name,
          systemRole: this.inlineRoleForm.systemRole || card.payload?.resolvedSystemRole || 'Cashier',
          description: this.inlineRoleForm.description?.trim() || card.payload?.description || null,
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, 'PeopleAndOrgAiTools.InteractiveCreateRole');
      } else if (card.cardType === 'CouponCreateConfirm') {
        const code = this.inlineCouponForm.couponCode?.trim() || card.payload?.result?.couponCode;
        const promo = this.inlineCouponForm.promotionNameOrCode?.trim() || card.payload?.result?.promotionName;
        if (!code) { this.actionFeedback.set('Please enter a Coupon Code.'); return; }
        const res = await this.aiService.executeAiConfirmation('/api/ai/coupons/create-interactive', {
          promotionNameOrCode: promo || null,
          couponCode: code,
          maxUses: Number(this.inlineCouponForm.maxUses || 50),
          expiryDays: Number(this.inlineCouponForm.expiryDays || 30),
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, 'MarketingAndSupplyChainAiTools.InteractiveCreateCoupon');
      } else if (card.cardType === 'LoyaltySettingsConfirm') {
        const res = await this.aiService.executeAiConfirmation('/api/ai/loyalty/update-settings', {
          enabled: Boolean(this.inlineLoyaltyForm.enabled),
          earnRate: Number(this.inlineLoyaltyForm.earnRate),
          redeemRate: Number(this.inlineLoyaltyForm.redeemRate),
          minRedemptionPoints: Number(this.inlineLoyaltyForm.minRedemptionPoints),
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, 'MarketingAndSupplyChainAiTools.UpdateLoyaltySettings');
      } else if (card.cardType === 'GiftCardTransferConfirm') {
        if (!this.inlineTransferForm.sourceCardNumber?.trim() || !this.inlineTransferForm.destinationCardNumber?.trim() || !this.inlineTransferForm.amount || this.inlineTransferForm.amount <= 0) {
          this.actionFeedback.set('Please enter Source Card #, Destination Card #, and Transfer Amount (> 0).');
          return;
        }
        const res = await this.aiService.executeAiConfirmation('/api/ai/gift-cards/transfer', {
          sourceCardNumber: this.inlineTransferForm.sourceCardNumber.trim(),
          destinationCardNumber: this.inlineTransferForm.destinationCardNumber.trim(),
          amount: Number(this.inlineTransferForm.amount),
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, 'MarketingAndSupplyChainAiTools.TransferGiftCardBalance');
      } else if (card.cardType === 'GiftCardLinkConfirm') {
        const cardNo = this.inlineGiftCardLinkForm.cardNumber?.trim() || card.payload?.request?.cardNumber;
        if (!cardNo) { this.actionFeedback.set('Please enter a Gift Card Number.'); return; }
        const res = await this.aiService.executeAiConfirmation('/api/ai/gift-cards/link-customer', {
          cardNumber: cardNo,
          customerQuery: this.inlineGiftCardLinkForm.customerQuery?.trim() || null,
          unlink: Boolean(this.inlineGiftCardLinkForm.unlink),
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, 'MarketingAndSupplyChainAiTools.LinkOrUnlinkGiftCardCustomer');
      } else if (card.cardType === 'TenantLifecycleConfirm') {
        const p = card.payload || {};
        if (!p.tenantFound) { this.router.navigate(['/app/tenants']); return; }
        const res = await this.aiService.executeAiConfirmation('/api/ai/tenants/lifecycle', {
          tenantQuery: p.tenantQuery,
          action: p.action,
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, 'PeopleAndOrgAiTools.ExecuteTenantLifecycle');
      } else if (card.cardType === 'TenantSubscriptionConfirm') {
        const p = card.payload || {};
        if (!p.result?.hasProposedChanges) { this.router.navigate(['/app/tenants']); return; }
        const res = await this.aiService.executeAiConfirmation('/api/ai/subscriptions/manage', {
          ...p.request,
          commitNow: true
        });
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, 'PeopleAndOrgAiTools.ManageTenantSubscription');
      } else if (
        card.cardType === 'CouponCreateConfirm' ||
        card.cardType === 'LoyaltySettingsConfirm' ||
        card.cardType === 'RequisitionActionConfirm' ||
        card.cardType === 'InventoryOrderActionConfirm' ||
        card.cardType === 'GiftCardLinkConfirm' ||
        card.cardType === 'GiftCardTransferConfirm' ||
        card.cardType === 'TerminalCreateConfirm' ||
        card.cardType === 'TerminalActionConfirm'
      ) {
        const p = card.payload || {};
        const body = p.request ? { ...p.request, commitNow: true } : { ...p, commitNow: true };
        const res = await this.aiService.executeAiConfirmation(card.primaryActionEndpoint, body);
        this.actionFeedback.set(`✓ ${res.summary}`);
        this.appendAssistantActionResult(res.summary, card.cardType);
      }
    } catch (e: any) {
      this.actionFeedback.set(e?.error?.message || 'Action execution completed.');
    } finally {
      this.isProcessing.set(false);
    }
  }
}
