import type { PromoCode } from '@carto/shared';
import type { CartoDb } from '../../core/db/database.js';

interface PromoRow {
  code: string;
  description_ar: string;
  description_en: string;
  discount_type: 'percent' | 'fixed' | 'free_delivery';
  value: number;
  min_order: number;
  max_discount: number | null;
  is_active: number;
}

function mapPromoRow(row: PromoRow): PromoCode {
  return {
    code: row.code,
    descriptionAr: row.description_ar,
    descriptionEn: row.description_en,
    discountType: row.discount_type,
    value: row.value,
    minOrder: row.min_order,
    maxDiscount: row.max_discount,
    isActive: row.is_active === 1,
  };
}

export interface PromoValidationResult {
  valid: boolean;
  promo?: PromoCode;
  discountAmount: number;
  deliveryDiscount: number;
  reasonAr?: string;
  reasonEn?: string;
}

export class PromosService {
  constructor(private readonly db: CartoDb) {}

  listPromos(activeOnly = true): PromoCode[] {
    const sql = activeOnly
      ? 'SELECT * FROM promo_codes WHERE is_active = 1 ORDER BY min_order ASC'
      : 'SELECT * FROM promo_codes ORDER BY is_active DESC, min_order ASC';
    const rows = this.db.prepare(sql).all() as unknown as PromoRow[];
    return rows.map(mapPromoRow);
  }

  validatePromo(
    rawCode: string,
    subtotal: number,
    deliveryFee: number
  ): PromoValidationResult {
    const code = rawCode.trim().toUpperCase();
    const row = this.db
      .prepare('SELECT * FROM promo_codes WHERE code = ?')
      .get(code) as PromoRow | undefined;

    if (!row || row.is_active !== 1) {
      return {
        valid: false,
        discountAmount: 0,
        deliveryDiscount: 0,
        reasonAr: 'كود الخصم غير صحيح أو منتهي الصلاحية',
        reasonEn: 'Invalid or inactive promo code',
      };
    }

    const promo = mapPromoRow(row);
    if (subtotal < promo.minOrder) {
      return {
        valid: false,
        promo,
        discountAmount: 0,
        deliveryDiscount: 0,
        reasonAr: `الحد الأدنى للطلب لهذا الكود هو ${promo.minOrder} ج.م`,
        reasonEn: `Minimum order for this code is ${promo.minOrder} EGP`,
      };
    }

    let discountAmount = 0;
    let deliveryDiscount = 0;

    if (promo.discountType === 'percent') {
      discountAmount = (subtotal * promo.value) / 100;
      if (promo.maxDiscount != null) {
        discountAmount = Math.min(discountAmount, promo.maxDiscount);
      }
      discountAmount = Math.round(discountAmount);
    } else if (promo.discountType === 'fixed') {
      discountAmount = Math.min(subtotal, Math.round(promo.value));
    } else if (promo.discountType === 'free_delivery') {
      deliveryDiscount = Math.round(deliveryFee);
      discountAmount = deliveryDiscount;
    }

    return {
      valid: true,
      promo,
      discountAmount,
      deliveryDiscount,
    };
  }

  createPromo(input: {
    code: string;
    descriptionAr: string;
    descriptionEn: string;
    discountType: 'percent' | 'fixed' | 'free_delivery';
    value: number;
    minOrder: number;
    maxDiscount: number | null;
  }): PromoCode {
    const code = input.code.trim().toUpperCase();
    this.db
      .prepare(`
        INSERT OR REPLACE INTO promo_codes (
          code, description_ar, description_en, discount_type, value, min_order, max_discount, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `)
      .run(
        code,
        input.descriptionAr,
        input.descriptionEn,
        input.discountType,
        input.value,
        input.minOrder,
        input.maxDiscount
      );

    const row = this.db
      .prepare('SELECT * FROM promo_codes WHERE code = ?')
      .get(code) as unknown as PromoRow;
    return mapPromoRow(row);
  }
}
