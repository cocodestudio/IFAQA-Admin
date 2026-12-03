import {
  HerbalRemedy,
  PromotionalBanner,
  CustomerOrder,
  AilmentCategory,
  CustomerReview,
  SupportTicketRecord,
  CustomerProfile,
  ReturnRequestRecord,
} from './types';

class EmptyDispensaryStore {
  private remedies: HerbalRemedy[] = [];
  private banners: PromotionalBanner[] = [];
  private orders: CustomerOrder[] = [];
  private categories: AilmentCategory[] = [];
  private reviews: CustomerReview[] = [];
  private tickets: SupportTicketRecord[] = [];
  private returnRequests: ReturnRequestRecord[] = [];
  private customers: CustomerProfile[] = [];
  private initialized = false;

  constructor() {
    this.init();
  }

  private init() {
    if (this.initialized) return;
    if (typeof window !== 'undefined') {
      try {
        [
          'ifaqa_mock_remedies',
          'ifaqa_mock_banners',
          'ifaqa_mock_orders',
          'ifaqa_mock_categories',
          'ifaqa_mock_reviews',
          'ifaqa_mock_tickets',
          'ifaqa_mock_customers',
        ].forEach((k) => window.localStorage.removeItem(k));
      } catch {
        // Ignore
      }
    }
    this.initialized = true;
  }

  getRemedies(): HerbalRemedy[] {
    return [...this.remedies];
  }

  getRemedyById(id: string): HerbalRemedy | undefined {
    return this.remedies.find((r) => r.id === id);
  }

  addRemedy(remedy: HerbalRemedy): HerbalRemedy {
    this.remedies = [remedy, ...this.remedies];
    return remedy;
  }

  updateRemedy(id: string, updates: Partial<HerbalRemedy>): HerbalRemedy {
    const idx = this.remedies.findIndex((r) => r.id === id);
    if (idx === -1) throw new Error(`NOT_FOUND: Remedy ${id}`);
    this.remedies[idx] = { ...this.remedies[idx], ...updates, updatedAt: new Date().toISOString() };
    return this.remedies[idx];
  }

  deleteRemedy(id: string): void {
    this.remedies = this.remedies.filter((r) => r.id !== id);
  }

  getCategories(): AilmentCategory[] {
    return [...this.categories].sort((a, b) => a.displayOrder - b.displayOrder);
  }

  addCategory(cat: AilmentCategory): AilmentCategory {
    this.categories = [...this.categories, cat].sort((a, b) => a.displayOrder - b.displayOrder);
    return cat;
  }

  updateCategory(id: string, updates: Partial<AilmentCategory>): AilmentCategory {
    const idx = this.categories.findIndex((c) => c.id === id);
    if (idx === -1) throw new Error(`NOT_FOUND: Category ${id}`);
    this.categories[idx] = { ...this.categories[idx], ...updates, updatedAt: new Date().toISOString() };
    return this.categories[idx];
  }

  deleteCategory(id: string): void {
    this.categories = this.categories.filter((c) => c.id !== id);
  }

  getBanners(): PromotionalBanner[] {
    return [...this.banners].sort((a, b) => a.priorityOrder - b.priorityOrder);
  }

  getBannerById(id: string): PromotionalBanner | undefined {
    return this.banners.find((b) => b.id === id);
  }

  addBanner(banner: PromotionalBanner): PromotionalBanner {
    this.banners = [...this.banners, banner].sort((a, b) => a.priorityOrder - b.priorityOrder);
    return banner;
  }

  updateBanner(id: string, updates: Partial<PromotionalBanner>): PromotionalBanner {
    const idx = this.banners.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error(`NOT_FOUND: Banner ${id}`);
    this.banners[idx] = { ...this.banners[idx], ...updates, updatedAt: new Date().toISOString() };
    return this.banners[idx];
  }

  deleteBanner(id: string): void {
    this.banners = this.banners.filter((b) => b.id !== id);
  }

  setBanners(banners: PromotionalBanner[]): void {
    this.banners = [...banners];
  }

  getOrders(): CustomerOrder[] {
    return [...this.orders];
  }

  getOrderById(id: string): CustomerOrder | undefined {
    return this.orders.find((o) => o.id === id);
  }

  updateOrder(id: string, updates: Partial<CustomerOrder>): CustomerOrder {
    const idx = this.orders.findIndex((o) => o.id === id);
    if (idx === -1) throw new Error(`NOT_FOUND: Order ${id}`);
    this.orders[idx] = { ...this.orders[idx], ...updates, updatedAt: new Date().toISOString() };
    return this.orders[idx];
  }

  getReviews(): CustomerReview[] {
    return [...this.reviews];
  }

  updateReview(id: string, updates: Partial<CustomerReview>): CustomerReview {
    const idx = this.reviews.findIndex((r) => r.id === id);
    if (idx === -1) throw new Error(`NOT_FOUND: Review ${id}`);
    this.reviews[idx] = { ...this.reviews[idx], ...updates };
    return this.reviews[idx];
  }

  deleteReview(id: string): void {
    this.reviews = this.reviews.filter((r) => r.id !== id);
  }

  getTickets(): SupportTicketRecord[] {
    return [...this.tickets];
  }

  updateTicket(id: string, updates: Partial<SupportTicketRecord>): SupportTicketRecord {
    const idx = this.tickets.findIndex((t) => t.id === id);
    if (idx === -1) throw new Error(`NOT_FOUND: Ticket ${id}`);
    this.tickets[idx] = { ...this.tickets[idx], ...updates, updatedAt: new Date().toISOString() };
    return this.tickets[idx];
  }

  getCustomers(): CustomerProfile[] {
    return [...this.customers];
  }

  getReturnRequests(): ReturnRequestRecord[] {
    return [...this.returnRequests];
  }

  updateReturnRequest(
    id: string,
    updates: Partial<ReturnRequestRecord>
  ): ReturnRequestRecord {
    const idx = this.returnRequests.findIndex((r) => r.id === id);
    if (idx === -1) throw new Error(`NOT_FOUND: Return request ${id}`);
    this.returnRequests[idx] = {
      ...this.returnRequests[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    return this.returnRequests[idx];
  }
}

export const mockStore = new EmptyDispensaryStore();
