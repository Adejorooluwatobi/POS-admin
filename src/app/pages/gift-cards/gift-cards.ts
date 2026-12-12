import { Component, signal, OnInit, computed, effect } from '@angular/core';
import { CommonModule, DecimalPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { GiftCardService } from '../../services/gift-card.service';
import { AuthService } from '../../services/auth.service';
import { StoreService } from '../../services/store.service';
import { ContextService } from '../../services/context.service';
import { AiService } from '../../services/ai.service';
import { GiftCard, GiftCardTransaction, Store } from '../../models/pos.models';

@Component({
  selector: 'app-gift-cards',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, DecimalPipe, DatePipe],
  templateUrl: './gift-cards.html'
})
export class GiftCardsComponent implements OnInit {
  public giftCards = signal<GiftCard[]>([]);
  public stores = signal<Store[]>([]);
  public isLoading = signal<boolean>(false);
  public isAdmin = signal<boolean>(false);

  // Pagination (so cards beyond page 1 are always browsable)
  public currentPage = signal<number>(1);
  public pageSize = 50;
  public totalCardsCount = signal<number>(0);
  public totalPages = computed(() => Math.max(1, Math.ceil(this.totalCardsCount() / this.pageSize)));

  // Search & NFC Reader Emulation
  public searchQuery = signal<string>('');
  public isNfcActive = signal<boolean>(true);
  public isNfcScanning = signal<boolean>(false);

  // Selected Card for the Tactical Workspace
  public selectedCard = signal<GiftCard | null>(null);
  public selectedCardTransactions = signal<GiftCardTransaction[]>([]);
  public isLoadingTransactions = signal<boolean>(false);

  // Inline Quick Top-Up Drawer / Panel State
  public topUpAmount = signal<number>(10000);
  public topUpMethod = signal<'Cash' | 'Transfer' | 'POS' | 'MobileMoney'>('Transfer');
  public topUpNotes = signal<string>('');
  public isProcessingTopUp = signal<boolean>(false);

  // Toast / Feedback
  public toastMessage = signal<string | null>(null);
  public toastType = signal<'success' | 'error'>('success');

  // POS.AI Bulk Issue, Print Studio, Empty Audit & Security Block State
  public showAiBatchStudio = signal<boolean>(false);
  public aiBatchQuantity = signal<number>(1000);
  public aiBatchValue = signal<number>(5000);
  public aiBatchPrefix = signal<string>('GC-POS');
  public aiBlockCardQuery = signal<string>('');
  public aiEmptyScanResult = signal<any>(null);
  public isAiProcessing = signal<boolean>(false);

  // Computed Portfolio KPIs
  public totalActiveCards = computed(() => {
    return this.giftCards().filter(c => c.isActive).length;
  });

  public totalStoredBalance = computed(() => {
    return this.giftCards().reduce((sum, c) => sum + (c.balance || 0), 0);
  });

  public totalIssuedVolume = computed(() => {
    return this.giftCards().reduce((sum, c) => sum + (c.initialValue || 0), 0);
  });

  public filteredCards = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const list = this.giftCards();
    if (!q) return list;

    return list.filter(c => {
      const cardMatch = (c.cardNumber || '').toLowerCase().includes(q);
      const nameMatch = (c.customerName || '').toLowerCase().includes(q);
      const phoneMatch = (c.customerPhone || '').toLowerCase().includes(q);
      return cardMatch || nameMatch || phoneMatch;
    });
  });

  constructor(
    private giftCardService: GiftCardService,
    public authService: AuthService,
    private storeService: StoreService,
    public contextService: ContextService,
    public aiService: AiService
  ) {
    const user = this.authService.currentUser();
    this.isAdmin.set(
      user?.role === 'TENANT_ADMIN' ||
      user?.role === 'SUPER_ADMIN' ||
      user?.role === 'MANAGER' ||
      user?.role === 'STORE_MANAGER'
    );

    effect(() => {
      this.contextService.selectedTenantId();
      this.contextService.selectedStoreId();
      this.loadAll();
    });
  }

  ngOnInit() {
    // Handled by effect
  }

  async loadAll() {
    this.isLoading.set(true);
    try {
      await Promise.all([
        this.loadGiftCards(),
        this.loadStores()
      ]);
    } finally {
      this.isLoading.set(false);
    }
  }

  async loadStores() {
    try {
      const data = await this.storeService.getStores();
      this.stores.set(data.items || data || []);
    } catch (error) {
      console.error('Failed to load stores', error);
    }
  }

  async loadGiftCards() {
    try {
      const data = await this.giftCardService.getGiftCards(this.currentPage(), this.pageSize);
      const items: GiftCard[] = data.items || data || [];
      this.totalCardsCount.set(data.totalCount ?? items.length);
      this.giftCards.set(items);

      // Select first card or maintain current selection
      if (items.length > 0) {
        const currentId = this.selectedCard()?.id;
        const found = currentId ? items.find(c => c.id === currentId) : items[0];
        this.selectCard(found || items[0]);
      } else {
        this.selectedCard.set(null);
        this.selectedCardTransactions.set([]);
      }
    } catch (error) {
      console.error('Failed to load gift cards', error);
      this.giftCards.set([]);
    }
  }

  async goToPage(page: number) {
    if (page < 1 || page > this.totalPages() || page === this.currentPage()) return;
    this.currentPage.set(page);
    this.isLoading.set(true);
    try {
      await this.loadGiftCards();
    } finally {
      this.isLoading.set(false);
    }
  }

  selectCard(card: GiftCard) {
    this.selectedCard.set(card);
    if (card?.id) {
      this.loadTransactions(card.id);
    }
  }

  async loadTransactions(cardId: string) {
    this.isLoadingTransactions.set(true);
    try {
      const txs = await this.giftCardService.getCardTransactions(cardId);
      this.selectedCardTransactions.set(txs || []);
    } catch (err) {
      console.error('Failed to load transactions for card', err);
      this.selectedCardTransactions.set([]);
    } finally {
      this.isLoadingTransactions.set(false);
    }
  }

  simulateNfcTap() {
    this.isNfcScanning.set(true);
    setTimeout(() => {
      this.isNfcScanning.set(false);
      const cards = this.giftCards();
      if (cards.length > 0) {
        // Pick random or next card to simulate physical NFC badge tap
        const randomCard = cards[Math.floor(Math.random() * cards.length)];
        this.selectCard(randomCard);
        this.searchQuery.set(randomCard.cardNumber);
        this.showToast(`NFC Card Detected: ${randomCard.cardNumber}`, 'success');
      } else {
        this.showToast('NFC Reader ready. No card detected in database.', 'error');
      }
    }, 600);
  }

  setPresetAmount(amount: number) {
    this.topUpAmount.set(amount);
  }

  async executeQuickTopUp() {
    const card = this.selectedCard();
    if (!card) return;

    const amount = this.topUpAmount();
    if (amount <= 0) {
      this.showToast('Please enter an amount greater than ₦0.00', 'error');
      return;
    }

    this.isProcessingTopUp.set(true);
    try {
      const updated = await this.giftCardService.rechargeGiftCard({
        cardNumber: card.cardNumber,
        amount: amount,
        paymentMethod: this.topUpMethod(),
        notes: this.topUpNotes() || 'Card Operations Center Quick Top-up'
      });

      this.showToast(`Successfully recharged ₦${amount.toLocaleString()} onto card!`, 'success');
      await this.loadGiftCards();
      if (updated) {
        this.selectCard(updated);
      }
    } catch (err: any) {
      console.error('Failed to top up card', err);
      this.showToast(err?.error?.message || 'Top-up transaction failed.', 'error');
    } finally {
      this.isProcessingTopUp.set(false);
    }
  }

  async toggleFreezeStatus() {
    const card = this.selectedCard();
    if (!card?.id) return;

    const newStatus = !card.isActive;
    try {
      const reason = newStatus ? 'Re-activated in Operations Center' : 'Temporarily frozen in Operations Center';
      const updated = await this.giftCardService.setStatus(card.id, newStatus, reason);
      this.showToast(`Card ${newStatus ? 'activated' : 'frozen'} successfully.`, 'success');
      this.selectCard(updated);
      await this.loadGiftCards();
    } catch (err: any) {
      console.error('Failed to change card status', err);
      this.showToast(err?.error?.message || 'Failed to update card status', 'error');
    }
  }

  showToast(msg: string, type: 'success' | 'error' = 'success') {
    this.toastMessage.set(msg);
    this.toastType.set(type);
    setTimeout(() => this.toastMessage.set(null), 4000);
  }

  async runAiBatchIssueAndPrint(printFormat: 'A4Grid' | 'ThermalLabel' = 'A4Grid') {
    this.isAiProcessing.set(true);
    try {
      const res = await this.aiService.executeBatchIssueGiftCards({
        quantity: this.aiBatchQuantity(),
        initialValue: this.aiBatchValue(),
        issuingStoreId: this.contextService.selectedStoreId() || null,
        prefix: this.aiBatchPrefix(),
        activateNow: true,
        printFormat
      });
      this.showToast(`Issued ${res.quantityCreated} cards (${res.batchReference}) & opened Print Studio!`, 'success');
      this.aiService.openGiftCardPrintStudio(res, printFormat);
      await this.loadGiftCards();
    } catch (e: any) {
      this.showToast(e?.error?.message || 'Batch issuance failed.', 'error');
    } finally {
      this.isAiProcessing.set(false);
    }
  }

  async runAiEmptyCardScan() {
    this.isAiProcessing.set(true);
    try {
      const res = await this.aiService.scanEmptyGiftCards();
      this.aiEmptyScanResult.set(res);
      this.showToast(`Found ${res.totalEmptyCardsCount} card(s) with ₦0.00 balance.`, 'success');
    } catch (e: any) {
      this.showToast('Failed to scan empty gift cards.', 'error');
    } finally {
      this.isAiProcessing.set(false);
    }
  }

  async runAiDeactivateEmptyCards() {
    this.isAiProcessing.set(true);
    try {
      const res = await this.aiService.deactivateEmptyGiftCards();
      this.showToast(res.message || 'Deactivated empty-balance gift cards.', 'success');
      this.aiEmptyScanResult.set(null);
      await this.loadGiftCards();
    } catch (e: any) {
      this.showToast('Failed to deactivate empty cards.', 'error');
    } finally {
      this.isAiProcessing.set(false);
    }
  }

  async runAiQuickSecurityAction(actionType: 'Block' | 'ReplaceLost' = 'Block') {
    const q = this.aiBlockCardQuery().trim();
    if (!q) {
      this.showToast('Enter a card number or holder name to block/replace.', 'error');
      return;
    }
    this.isAiProcessing.set(true);
    try {
      const res = await this.aiService.executeGiftCardSecurityAction(q, actionType, 'Executed via AI Card Security Studio', true);
      this.showToast(res.summary, 'success');
      this.aiBlockCardQuery.set('');
      await this.loadGiftCards();
    } catch (e: any) {
      this.showToast(e?.error?.message || 'Security action failed.', 'error');
    } finally {
      this.isAiProcessing.set(false);
    }
  }
}
