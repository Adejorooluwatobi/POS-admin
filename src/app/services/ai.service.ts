import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class AiService {
  private apiUrl = `${environment.apiUrl}/ai`;

  // Global Copilot Drawer State
  public isCopilotOpen = signal<boolean>(false);
  public systemStatus = signal<any>(null);
  public lastCopilotResponse = signal<any>(null);

  constructor(private http: HttpClient) {}

  toggleCopilot() {
    this.isCopilotOpen.update(v => !v);
    if (this.isCopilotOpen() && !this.systemStatus()) {
      this.getStatus().catch(() => {});
    }
  }

  openCopilotWithPrompt(prompt?: string) {
    this.isCopilotOpen.set(true);
    if (!this.systemStatus()) {
      this.getStatus().catch(() => {});
    }
  }

  // ── Phase 1: Status & Registered Tools ──────────────────────────────────

  async getStatus(): Promise<any> {
    const res = await firstValueFrom(this.http.get<any>(`${this.apiUrl}/status`));
    this.systemStatus.set(res);
    return res;
  }

  async getRegisteredTools(): Promise<any[]> {
    return await firstValueFrom(this.http.get<any[]>(`${this.apiUrl}/tools`));
  }

  // ── Phase 2: ML.NET Custom Model Training & Inference ──────────────────

  async trainCategorizer(): Promise<any> {
    const res = await firstValueFrom(this.http.post<any>(`${this.apiUrl}/ml/train/categorizer`, {}));
    await this.getStatus().catch(() => {});
    return res;
  }

  async predictCategory(productName: string, description?: string, brand?: string): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/ml/predict/category`, {
      productName,
      description,
      brand
    }));
  }

  async trainForecaster(): Promise<any> {
    const res = await firstValueFrom(this.http.post<any>(`${this.apiUrl}/ml/train/forecaster`, {}));
    await this.getStatus().catch(() => {});
    return res;
  }

  async trainIntentClassifier(): Promise<any> {
    const res = await firstValueFrom(this.http.post<any>(`${this.apiUrl}/ml/train/intent`, {}));
    await this.getStatus().catch(() => {});
    return res;
  }

  async resetFailoverCooldowns(): Promise<any> {
    const res = await firstValueFrom(this.http.post<any>(`${this.apiUrl}/failover/reset`, {}));
    this.systemStatus.set(res);
    return res;
  }

  async forecastStockouts(storeId?: string): Promise<any> {
    let params = new HttpParams();
    if (storeId && storeId !== 'ALL' && storeId !== 'all') {
      params = params.set('storeId', storeId);
    }
    return await firstValueFrom(this.http.get<any>(`${this.apiUrl}/ml/forecast/stockouts`, { params }));
  }

  async checkPriceAnomaly(productName: string, currentOrHistoricalPrice: number, proposedPrice: number, productId?: string): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/ml/check-price-anomaly`, {
      productId,
      productName,
      currentOrHistoricalPrice,
      proposedPrice
    }));
  }

  // ── Phase 3: Multi-Task Retail Agent & Domain Tools ───────────────────

  async copilotChat(
    prompt: string,
    storeId?: string,
    currentPage?: string,
    history?: { role: string; content: string }[],
    preferredProvider?: string,
    sessionId?: string | null,
    imageBase64?: string | null,
    imageMimeType?: string | null,
    attachmentBase64?: string | null,
    attachmentFileName?: string | null,
    attachmentMimeType?: string | null
  ): Promise<any> {
    const validStore = storeId && storeId !== 'ALL' && storeId !== 'all' ? storeId : null;
    const res = await firstValueFrom(this.http.post<any>(`${this.apiUrl}/copilot/chat`, {
      prompt,
      storeId: validStore,
      currentPage,
      history: history || [],
      preferredProvider: preferredProvider || 'Auto',
      sessionId: sessionId || null,
      imageBase64: imageBase64 || null,
      imageMimeType: imageMimeType || null,
      attachmentBase64: attachmentBase64 || null,
      attachmentFileName: attachmentFileName || null,
      attachmentMimeType: attachmentMimeType || null
    }));
    this.lastCopilotResponse.set(res);
    return res;
  }

  async copilotChatStream(
    payload: {
      prompt: string;
      storeId?: string;
      currentPage?: string;
      history?: { role: string; content: string }[];
      preferredProvider?: string;
      sessionId?: string | null;
      imageBase64?: string | null;
      imageMimeType?: string | null;
      attachmentBase64?: string | null;
      attachmentFileName?: string | null;
      attachmentMimeType?: string | null;
      tenantId?: string | null;
    },
    callbacks: {
      onStep?: (label: string) => void;
      onChunk?: (chunkText: string) => void;
    }
  ): Promise<any> {
    const validStore = payload.storeId && payload.storeId !== 'ALL' && payload.storeId !== 'all' ? payload.storeId : null;
    const body = {
      prompt: payload.prompt,
      storeId: validStore,
      currentPage: payload.currentPage,
      history: payload.history || [],
      preferredProvider: payload.preferredProvider || 'Auto',
      sessionId: payload.sessionId || null,
      imageBase64: payload.imageBase64 || null,
      imageMimeType: payload.imageMimeType || null,
      attachmentBase64: payload.attachmentBase64 || null,
      attachmentFileName: payload.attachmentFileName || null,
      attachmentMimeType: payload.attachmentMimeType || null
    };

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const token = typeof window !== 'undefined' ? localStorage.getItem('retail_os_token') : null;
      if (token) headers['Authorization'] = `Bearer ${token}`;
      if (payload.tenantId) headers['X-Tenant-Id'] = payload.tenantId;
      if (validStore) headers['X-Store-Id'] = validStore;

      const resp = await fetch(`${this.apiUrl}/copilot/chat-stream`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      });

      if (!resp.ok || !resp.body) {
        return await this.copilotChat(
          payload.prompt, payload.storeId, payload.currentPage, payload.history,
          payload.preferredProvider, payload.sessionId, payload.imageBase64, payload.imageMimeType,
          payload.attachmentBase64, payload.attachmentFileName, payload.attachmentMimeType
        );
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalResult: any = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let evtName = 'message';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event:')) evtName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          try {
            const parsed = JSON.parse(dataStr);
            if (evtName === 'step' && parsed?.label) callbacks.onStep?.(parsed.label);
            else if (evtName === 'chunk' && typeof parsed?.text === 'string') callbacks.onChunk?.(parsed.text);
            else if (evtName === 'done') finalResult = parsed;
            else if (evtName === 'error') throw new Error(parsed?.message || 'Stream error');
          } catch (innerErr: any) {
            if (evtName === 'error') throw innerErr;
          }
        }
      }

      if (finalResult) {
        this.lastCopilotResponse.set(finalResult);
        return finalResult;
      }
    } catch {
      // Graceful fallback to standard POST endpoint
    }

    return await this.copilotChat(
      payload.prompt, payload.storeId, payload.currentPage, payload.history,
      payload.preferredProvider, payload.sessionId, payload.imageBase64, payload.imageMimeType,
      payload.attachmentBase64, payload.attachmentFileName, payload.attachmentMimeType
    );
  }

  async downloadAttachmentBlob(attachmentId: string): Promise<Blob> {
    return await firstValueFrom(this.http.get(`${this.apiUrl}/attachments/${attachmentId}`, { responseType: 'blob' }));
  }

  async getDailyBriefing(): Promise<any> {
    return await firstValueFrom(this.http.get<any>(`${this.apiUrl}/intelligence/daily-briefing`));
  }

  async submitMessageFeedback(messageId: string, rating: 1 | -1 | 0, note?: string): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/history/messages/${messageId}/feedback`, {
      rating,
      note: note || null
    }));
  }

  // Account-Synced PostgreSQL Chat History
  async getChatHistorySessions(search?: string, limit: number = 30): Promise<any[]> {
    let params = new HttpParams().set('limit', limit);
    if (search && search.trim()) params = params.set('search', search.trim());
    return await firstValueFrom(this.http.get<any[]>(`${this.apiUrl}/history/sessions`, { params }));
  }

  async getChatSessionDetail(sessionId: string): Promise<any> {
    return await firstValueFrom(this.http.get<any>(`${this.apiUrl}/history/sessions/${sessionId}`));
  }

  async appendChatSessionMessage(
    sessionId: string,
    body: {
      role: string;
      text: string;
      provider?: string;
      tools?: string[];
      actionCards?: any[];
    }
  ): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/history/sessions/${sessionId}/messages`, body));
  }

  async deleteChatHistorySession(sessionId: string): Promise<any> {
    return await firstValueFrom(this.http.delete<any>(`${this.apiUrl}/history/sessions/${sessionId}`));
  }

  async clearAllChatHistorySessions(): Promise<{ archivedCount: number }> {
    return await firstValueFrom(this.http.delete<{ archivedCount: number }>(`${this.apiUrl}/history/sessions`));
  }

  // Live Directory Queries
  async getRegisteredTenantsDirectory(search?: string): Promise<any> {
    let params = new HttpParams();
    if (search) params = params.set('search', search);
    return await firstValueFrom(this.http.get<any>(`${this.apiUrl}/directory/tenants`, { params }));
  }

  async getStoresDirectory(tenantId?: string): Promise<any> {
    let params = new HttpParams();
    if (tenantId) params = params.set('tenantId', tenantId);
    return await firstValueFrom(this.http.get<any>(`${this.apiUrl}/directory/stores`, { params }));
  }

  async getRetailOverview(): Promise<any> {
    return await firstValueFrom(this.http.get<any>(`${this.apiUrl}/directory/overview`));
  }

  // Gift Cards Batch, Print, Empty Scan & Block
  async draftBatchGiftCards(dto: {
    quantity: number;
    initialValue: number;
    issuingStoreId?: string | null;
    prefix?: string;
    activateNow?: boolean;
    expiryMonths?: number;
    printFormat?: string;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/gift-cards/batch-draft`, dto));
  }

  async executeBatchIssueGiftCards(dto: {
    quantity: number;
    initialValue: number;
    issuingStoreId?: string | null;
    prefix?: string;
    activateNow?: boolean;
    expiryMonths?: number;
    notes?: string;
    printFormat?: string;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/gift-cards/batch-issue`, dto));
  }

  async getGiftCardBalances(search?: string): Promise<any> {
    let params = new HttpParams();
    if (search) params = params.set('search', search);
    return await firstValueFrom(this.http.get<any>(`${this.apiUrl}/gift-cards/balances`, { params }));
  }

  async scanEmptyGiftCards(): Promise<any> {
    return await firstValueFrom(this.http.get<any>(`${this.apiUrl}/gift-cards/empty-balances`));
  }

  async deactivateEmptyGiftCards(): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/gift-cards/deactivate-empty`, {}));
  }

  async executeGiftCardSecurityAction(cardNumberOrQuery: string, actionType: 'Block' | 'Activate' | 'ReplaceLost' = 'Block', reason?: string, commit: boolean = true): Promise<any> {
    const params = new HttpParams().set('commit', commit);
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/gift-cards/security-action`, {
      cardNumberOrQuery,
      actionType,
      reason
    }, { params }));
  }

  async rechargeGiftCardByAi(dto: {
    cardNumberOrQuery: string;
    amount: number;
    paymentMethod?: string;
    notes?: string;
    commitNow?: boolean;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/gift-cards/recharge`, dto));
  }

  async deleteGiftCardsByFilter(dto: {
    filterPrefixOrQuery?: string | null;
    onlyAiGenerated?: boolean;
    commitNow?: boolean;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/gift-cards/delete-by-filter`, dto));
  }

  // Onboarding
  async extractOnboardingDraft(businessDescription: string, rawProductListText?: string): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/onboarding/extract`, {
      businessDescription,
      rawProductListText
    }));
  }

  // Products & Inventory
  async createProductInteractive(dto: {
    name?: string | null;
    sellingPrice?: number | null;
    costPrice?: number | null;
    categoryName?: string | null;
    initialStockQuantity?: number | null;
    storeId?: string | null;
    tenantId?: string | null;
    commitNow?: boolean;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/products/create-interactive`, dto));
  }

  async createCategoryInteractive(dto: {
    name?: string | null;
    tenantId?: string | null;
    commitNow?: boolean;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/categories/create-interactive`, dto));
  }

  async getInventoryLedger(storeId?: string, search?: string): Promise<any> {
    let params = new HttpParams();
    if (storeId && storeId !== 'ALL' && storeId !== 'all') params = params.set('storeId', storeId);
    if (search) params = params.set('search', search);
    return await firstValueFrom(this.http.get<any>(`${this.apiUrl}/inventory/ledger`, { params }));
  }

  async updateInventoryInteractive(dto: {
    productNameOrSku?: string | null;
    quantity?: number | null;
    mode?: string;
    storeId?: string | null;
    tenantId?: string | null;
    commitNow?: boolean;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/inventory/update-interactive`, dto));
  }

  async draftBulkPriceUpdate(categoryOrKeyword: string, percentageChange: number): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/products/draft-bulk-price`, {
      categoryOrKeyword,
      percentageChange
    }));
  }

  async applyBulkPriceUpdate(updates: { variantId: string; newPrice: number }[]): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/products/apply-bulk-price`, {
      updates
    }));
  }

  async draftSmartStockRequisition(storeId?: string): Promise<any> {
    let params = new HttpParams();
    if (storeId && storeId !== 'ALL' && storeId !== 'all') {
      params = params.set('storeId', storeId);
    }
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/inventory/draft-requisition`, {}, { params }));
  }

  async compareStorePerformance(lookbackDays: number = 30): Promise<any> {
    const params = new HttpParams().set('lookbackDays', lookbackDays);
    return await firstValueFrom(this.http.get<any>(`${this.apiUrl}/analytics/store-comparison`, { params }));
  }

  // ── Waves 1-3: Enterprise People, Marketing, Supply Chain, Terminals & SuperAdmin Endpoints ──

  async createCustomerInteractive(dto: {
    firstName?: string | null;
    lastName?: string | null;
    phone?: string | null;
    email?: string | null;
    storeId?: string | null;
    commitNow?: boolean;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/customers/create-interactive`, dto));
  }

  async createStaffInteractive(dto: {
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    roleName?: string | null;
    storeId?: string | null;
    storeName?: string | null;
    employeeNo?: string | null;
    commitNow?: boolean;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/staff/create-interactive`, dto));
  }

  async createStoreInteractive(dto: {
    name?: string | null;
    code?: string | null;
    city?: string | null;
    address?: string | null;
    phone?: string | null;
    commitNow?: boolean;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/stores/create-interactive`, dto));
  }

  async createPromotionInteractive(dto: {
    name?: string | null;
    type?: string | null;
    scope?: string | null;
    value?: number | null;
    code?: string | null;
    minPurchase?: number | null;
    durationDays?: number | null;
    storeId?: string | null;
    commitNow?: boolean;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/promotions/create-interactive`, dto));
  }

  async createTenantInteractive(dto: {
    businessName?: string | null;
    slug?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    adminFirstName?: string | null;
    adminLastName?: string | null;
    adminEmail?: string | null;
    plan?: string | null;
    durationType?: string | null;
    maxStores?: number;
    maxStaff?: number;
    maxTerminals?: number;
    isTrial?: boolean;
    commitNow?: boolean;
  }): Promise<any> {
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/tenants/create-interactive`, dto));
  }

  async executeAiConfirmation(relativePath: string, payload: any): Promise<any> {
    const cleanPath = relativePath.startsWith('/api/ai/')
      ? relativePath.replace('/api/ai/', '')
      : relativePath.replace(/^\//, '');
    return await firstValueFrom(this.http.post<any>(`${this.apiUrl}/${cleanPath}`, payload));
  }

  // ── Gift Card Print Studio (A4 Multi-Card Sheet & 80mm Thermal Label) ───

  openGiftCardPrintStudio(batchResult: any, format: 'A4Grid' | 'ThermalLabel' = 'A4Grid') {
    const cards: any[] = batchResult?.printableCards || [];
    const qty = batchResult?.quantityCreated || batchResult?.quantityRequested || cards.length;
    const storeName = batchResult?.storeName || 'RetailOS Store';
    const val = Number(batchResult?.initialValuePerCard || 5000).toLocaleString('en-NG', { minimumFractionDigits: 2 });
    const batchRef = batchResult?.batchReference || 'BATCH-AI';

    const win = window.open('', '_blank', 'width=1020,height=800');
    if (!win) return;

    const isThermal = format === 'ThermalLabel';

    const cardsHtml = cards.map((c, idx) => `
      <div class="gc-card">
        <div class="gc-top">
          <div>
            <div class="gc-brand">${storeName}</div>
            <div class="gc-sub">STORED VALUE GIFT CARD • #${idx + 1}</div>
          </div>
          <div class="gc-val">₦${Number(c.initialValue || 0).toLocaleString('en-NG', { minimumFractionDigits: 2 })}</div>
        </div>
        <div class="gc-barcode">|||| |||| || |||| ||| |||| ||| ||||</div>
        <div class="gc-num">${c.cardNumber}</div>
        <div class="gc-foot">
          <span>QR: ${c.qrPayload}</span>
          <span>Exp: ${c.expiresAt || 'No Expiry'}</span>
        </div>
      </div>
    `).join('');

    win.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Print Gift Cards — ${batchRef} (${qty} Cards)</title>
        <style>
          body { font-family: 'Segoe UI', system-ui, sans-serif; margin: 16px; color: #111827; background: #f9fafb; }
          .toolbar { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; background: #111827; color: #fff; border-radius: 10px; margin-bottom: 16px; }
          .toolbar button { background: #4f46e5; color: #fff; border: none; padding: 8px 16px; border-radius: 6px; font-weight: 700; cursor: pointer; margin-left: 8px; }
          .grid {
            display: grid;
            grid-template-columns: ${isThermal ? '1fr' : 'repeat(3, 1fr)'};
            gap: 12px;
            max-width: ${isThermal ? '300px' : '100%'};
            margin: 0 auto;
          }
          .gc-card {
            background: #fff;
            border: 1.5px dashed #9ca3af;
            border-radius: 10px;
            padding: 12px 14px;
            page-break-inside: avoid;
          }
          .gc-top { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
          .gc-brand { font-size: 13px; font-weight: 800; color: #111827; }
          .gc-sub { font-size: 9px; color: #6b7280; letter-spacing: 0.05em; }
          .gc-val { font-size: 15px; font-weight: 900; color: #4f46e5; font-family: monospace; }
          .gc-barcode {
            font-family: monospace;
            font-size: 18px;
            letter-spacing: 2px;
            text-align: center;
            padding: 6px 0 2px;
            color: #111827;
            font-weight: 900;
          }
          .gc-num {
            text-align: center;
            font-family: monospace;
            font-size: 12px;
            font-weight: 800;
            letter-spacing: 1px;
            margin-bottom: 6px;
          }
          .gc-foot {
            display: flex;
            justify-content: space-between;
            font-size: 8.5px;
            color: #6b7280;
            border-top: 1px solid #e5e7eb;
            padding-top: 5px;
          }
          @media print {
            body { background: #fff; margin: 0; }
            .toolbar { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="toolbar">
          <div>
            <strong>POS.AI Gift Card Print Studio</strong> — Batch ${batchRef} • ${cards.length} Cards Shown (₦${val} each) • Format: ${isThermal ? '80mm Thermal Roll' : 'A4 3-Column Sheet'}
          </div>
          <div>
            <button onclick="window.print()">🖨️ Print All Cards Now</button>
          </div>
        </div>
        <div class="grid">
          ${cardsHtml}
        </div>
      </body>
      </html>
    `);
    win.document.close();
  }
}
