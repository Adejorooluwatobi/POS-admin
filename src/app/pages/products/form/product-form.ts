import { Component, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { ProductService } from '../../../services/product.service';
import { CategoryService } from '../../../services/category.service';
import { StoreService } from '../../../services/store.service';
import { AuthService } from '../../../services/auth.service';
import { AiService } from '../../../services/ai.service';

@Component({
  selector: 'app-product-form',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './product-form.html'
})
export class ProductFormComponent implements OnInit {
  public isEditMode = signal<boolean>(false);
  public productId = signal<string | null>(null);
  public isLoading = signal<boolean>(false);
  public isSaving = signal<boolean>(false);
  public errorMessage = signal<string | null>(null);

  public categories = signal<any[]>([]);
  public stores = signal<any[]>([]);

  // ML.NET Live Assist State
  public mlCategoryPrediction = signal<any>(null);
  public mlPriceAnomaly = signal<any>(null);
  public isPredictingCategory = signal<boolean>(false);
  public initialLoadedSellingPrice = signal<number>(0);

  // Product Form Model
  public product = signal<any>({
    name: '',
    masterSku: '',
    brand: '',
    description: '',
    costPrice: 0,
    sellingPrice: 0,
    taxCategory: 'STANDARD',
    taxRate: 7.5,
    isActive: true,
    weightGrams: null,
    unitOfMeasure: 'Each',
    categoryId: '',
    barcodes: [] as string[],
    singlesPerRoll: null,
    rollsPerPack: null,
    singlesPerPack: null,
    rollPrice: null,
    packPrice: null,
    fastGridTile: 'Disabled',
    pinToFastGrid: false,
    allowBackorders: false,
    lowStockThreshold: 10,
    reorderQuantity: 50,
    kdsStation: 'Front Counter'
  });

  public calculateMargin(): { profit: number; percent: number } {
    const cost = Number(this.product().costPrice) || 0;
    const price = Number(this.product().sellingPrice) || 0;
    const profit = price - cost;
    const percent = price > 0 ? (profit / price) * 100 : 0;
    return { profit, percent };
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private productService: ProductService,
    private categoryService: CategoryService,
    private storeService: StoreService,
    public authService: AuthService,
    public aiService: AiService
  ) {}

  async ngOnInit() {
    await Promise.all([this.loadCategories(), this.loadStores()]);

    const id = this.route.snapshot.params['id'];
    if (id && id !== 'new') {
      this.isEditMode.set(true);
      this.productId.set(id);
      await this.loadProduct(id);
    }
  }

  async loadCategories() {
    try {
      const data = await this.categoryService.getCategories();
      this.categories.set(data.items || data);
    } catch (e) {
      console.error('Failed to load categories', e);
    }
  }

  async loadStores() {
    try {
      const data = await this.storeService.getStores();
      this.stores.set(data.items || data);
    } catch (e) {
      console.error('Failed to load stores', e);
    }
  }

  async loadProduct(id: string) {
    this.isLoading.set(true);
    try {
      const p = await this.productService.getProductById(id);
      const taxCategoryName = p.taxCategory === 1 ? 'ZERO' : p.taxCategory === 2 ? 'EXEMPT' : p.taxCategory === 3 ? 'REDUCED' : 'STANDARD';
      
      this.product.set({
        id: p.id,
        name: p.name,
        masterSku: p.masterSku,
        brand: p.brand || '',
        description: p.description || '',
        costPrice: p.costPrice || 0,
        sellingPrice: p.sellingPrice || p.basePrice || 0,
        taxCategory: taxCategoryName,
        taxRate: p.taxRate !== undefined ? p.taxRate : 7.5,
        isActive: p.isActive !== undefined ? p.isActive : true,
        weightGrams: p.weightGrams,
        unitOfMeasure: p.unitOfMeasure || 'Each',
        categoryId: p.categoryId || '',
        barcodes: p.barcodes ? p.barcodes.map((b: any) => typeof b === 'string' ? b : b.barcode) : [],
        singlesPerRoll: p.singlesPerRoll,
        rollsPerPack: p.rollsPerPack,
        singlesPerPack: p.singlesPerPack,
        rollPrice: p.rollPrice,
        packPrice: p.packPrice,
        fastGridTile: p.fastGridTile || 'Disabled',
        pinToFastGrid: p.fastGridTile && p.fastGridTile !== 'Disabled',
        allowBackorders: p.allowBackorders || false,
        lowStockThreshold: p.lowStockThreshold || 10,
        reorderQuantity: p.reorderQuantity || 50,
        kdsStation: p.kdsStation || 'Front Counter'
      });
    } catch (err: any) {
      this.errorMessage.set(err?.error?.message || 'Failed to load product details.');
    } finally {
      this.isLoading.set(false);
    }
  }

  addBarcode(code: string) {
    const trimmed = code?.trim();
    if (!trimmed) return;
    const current = this.product();
    const list = [...(current.barcodes || [])];
    if (!list.includes(trimmed)) {
      list.push(trimmed);
      this.product.update(p => ({ ...p, barcodes: list }));
    }
  }

  removeBarcode(code: string) {
    this.product.update(p => ({
      ...p,
      barcodes: (p.barcodes || []).filter((b: string) => b !== code)
    }));
  }

  onTaxCategoryChange() {
    const cat = this.product().taxCategory;
    if (cat === 'STANDARD') {
      this.product.update(p => ({ ...p, taxRate: 7.5 }));
    } else {
      this.product.update(p => ({ ...p, taxRate: 0 }));
    }
  }

  async saveProduct() {
    const p = this.product();
    if (!p.name || !p.name.trim()) {
      this.errorMessage.set('Product Name is required.');
      return;
    }
    if (!p.masterSku || !p.masterSku.trim()) {
      this.errorMessage.set('Master SKU is required.');
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);

    const user = this.authService.currentUser();
    const taxCatNum = p.taxCategory === 'STANDARD' ? 0 : p.taxCategory === 'ZERO' ? 1 : p.taxCategory === 'EXEMPT' ? 2 : 3;

    const dto = {
      name: p.name.trim(),
      masterSku: p.masterSku.trim(),
      brand: p.brand || 'RetailOS',
      description: p.description,
      costPrice: Number(p.costPrice) || 0,
      sellingPrice: Number(p.sellingPrice) || 0,
      weightGrams: p.weightGrams ? Number(p.weightGrams) : null,
      unitOfMeasure: p.unitOfMeasure || 'Each',
      taxCategory: taxCatNum,
      taxRate: Number(p.taxRate) || 0,
      isActive: Boolean(p.isActive),
      tenantId: user?.tenantId,
      categoryId: p.categoryId || null,
      barcodes: p.barcodes || [],
      singlesPerRoll: p.singlesPerRoll ? Number(p.singlesPerRoll) : null,
      rollsPerPack: p.rollsPerPack ? Number(p.rollsPerPack) : null,
      singlesPerPack: p.singlesPerPack ? Number(p.singlesPerPack) : null,
      rollPrice: p.rollPrice ? Number(p.rollPrice) : null,
      packPrice: p.packPrice ? Number(p.packPrice) : null,
      fastGridTile: p.fastGridTile || 'Disabled',
      allowBackorders: Boolean(p.allowBackorders),
      lowStockThreshold: Number(p.lowStockThreshold) || 10,
      reorderQuantity: Number(p.reorderQuantity) || 50,
      kdsStation: p.kdsStation || 'Front Counter'
    };

    try {
      if (this.isEditMode()) {
        await this.productService.updateProduct(this.productId()!, { ...dto, id: this.productId()! });
      } else {
        await this.productService.createProduct(dto);
      }
      this.router.navigate(['/app/products']);
    } catch (err: any) {
      console.error('Save product error', err);
      this.errorMessage.set(err?.error?.message || 'Failed to save product. Check inputs and try again.');
    } finally {
      this.isSaving.set(false);
    }
  }

  goBack() {
    this.router.navigate(['/app/products']);
  }

  async runMlNetAutoCategorize() {
    const p = this.product();
    if (!p.name || !p.name.trim()) return;

    this.isPredictingCategory.set(true);
    try {
      const pred = await this.aiService.predictCategory(p.name, p.description, p.brand);
      this.mlCategoryPrediction.set(pred);

      if (pred.matchedTenantCategoryId) {
        this.product.update(cur => ({ ...cur, categoryId: pred.matchedTenantCategoryId }));
      } else {
        const matched = this.categories().find(c =>
          (c.name || '').toLowerCase().includes((pred.predictedCategory || '').split(' ')[0].toLowerCase())
        );
        if (matched) {
          this.product.update(cur => ({ ...cur, categoryId: matched.id }));
        }
      }

      if (!p.masterSku || !p.masterSku.trim()) {
        const tag = (pred.predictedCategory || 'GEN').substring(0, 3).toUpperCase();
        const rand = Math.floor(100 + Math.random() * 900);
        this.product.update(cur => ({ ...cur, masterSku: `SKU-${tag}-${rand}` }));
      }
    } catch (e) {
      console.error('ML.NET categorize error', e);
    } finally {
      this.isPredictingCategory.set(false);
    }
  }

  async runMlNetPriceAnomalyCheck() {
    const p = this.product();
    const proposed = Number(p.sellingPrice) || 0;
    const baseline = this.initialLoadedSellingPrice() || (Number(p.costPrice) > 0 ? Number(p.costPrice) * 1.3 : proposed);
    if (proposed <= 0 || baseline <= 0) return;

    try {
      const res = await this.aiService.checkPriceAnomaly(p.name || 'Product', baseline, proposed, this.productId() || undefined);
      this.mlPriceAnomaly.set(res);
    } catch (e) {
      console.error('ML.NET price anomaly check error', e);
    }
  }
}
