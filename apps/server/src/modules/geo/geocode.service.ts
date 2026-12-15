import {
  haversineDistanceKm,
  type Coordinates,
  type GeocodeResult,
  type LanguageCode,
} from '@carto/shared';

interface BuiltinLandmark {
  nameAr: string;
  nameEn: string;
  cityAr: string;
  cityEn: string;
  districtAr: string;
  districtEn: string;
  lat: number;
  lng: number;
  keywords: string[];
}

const BUILTIN_LANDMARKS: BuiltinLandmark[] = [
  {
    nameAr: 'وسط البلد - ميدان التحرير وطلعت حرب',
    nameEn: 'Downtown Cairo - Tahrir & Talaat Harb',
    cityAr: 'القاهرة',
    cityEn: 'Cairo',
    districtAr: 'وسط البلد',
    districtEn: 'Downtown',
    lat: 30.0444,
    lng: 31.2357,
    keywords: ['وسط البلد', 'التحرير', 'طلعت حرب', 'downtown', 'tahrir', 'talaat harb', 'cairo'],
  },
  {
    nameAr: 'الزمالك - شارع 26 يوليو',
    nameEn: 'Zamalek - 26th of July Corridor',
    cityAr: 'القاهرة',
    cityEn: 'Cairo',
    districtAr: 'الزمالك',
    districtEn: 'Zamalek',
    lat: 30.0609,
    lng: 31.2197,
    keywords: ['الزمالك', 'zamalek', '26 يوليو', 'ساقية الصاوي'],
  },
  {
    nameAr: 'جاردن سيتي - كورنيش النيل',
    nameEn: 'Garden City - Nile Corniche',
    cityAr: 'القاهرة',
    cityEn: 'Cairo',
    districtAr: 'جاردن سيتي',
    districtEn: 'Garden City',
    lat: 30.0361,
    lng: 31.2314,
    keywords: ['جاردن سيتي', 'garden city', 'كورنيش', 'القصر العيني'],
  },
  {
    nameAr: 'المعادي - شارع 9 ودجلة',
    nameEn: 'Maadi - Street 9 & Degla',
    cityAr: 'القاهرة',
    cityEn: 'Cairo',
    districtAr: 'المعادي',
    districtEn: 'Maadi',
    lat: 29.9602,
    lng: 31.2569,
    keywords: ['المعادي', 'معادي', 'دجلة', 'maadi', 'degla', 'street 9'],
  },
  {
    nameAr: 'مدينة نصر - عباس العقاد وسيتي ستارز',
    nameEn: 'Nasr City - Abbas El Akkad & City Stars',
    cityAr: 'القاهرة',
    cityEn: 'Cairo',
    districtAr: 'مدينة نصر',
    districtEn: 'Nasr City',
    lat: 30.0626,
    lng: 31.3452,
    keywords: ['مدينة نصر', 'نصر', 'عباس العقاد', 'سيتي ستارز', 'nasr city', 'city stars'],
  },
  {
    nameAr: 'مصر الجديدة - الكوربة وميدان روكسي',
    nameEn: 'Heliopolis - Korba & Roxy Square',
    cityAr: 'القاهرة',
    cityEn: 'Cairo',
    districtAr: 'مصر الجديدة',
    districtEn: 'Heliopolis',
    lat: 30.0911,
    lng: 31.3249,
    keywords: ['مصر الجديدة', 'الكوربة', 'روكسي', 'heliopolis', 'korba', 'roxy'],
  },
  {
    nameAr: 'التجمع الخامس - شارع التسعين',
    nameEn: 'New Cairo - 90th Street (5th Settlement)',
    cityAr: 'القاهرة الجديدة',
    cityEn: 'New Cairo',
    districtAr: 'التجمع الخامس',
    districtEn: '5th Settlement',
    lat: 30.0252,
    lng: 31.4913,
    keywords: ['التجمع', 'التجمع الخامس', 'التسعين', 'القاهرة الجديدة', 'new cairo', '90th', 'tagamoa'],
  },
  {
    nameAr: 'المهندسين - جامعة الدول العربية',
    nameEn: 'Mohandessin - Gameat El Dowal St',
    cityAr: 'الجيزة',
    cityEn: 'Giza',
    districtAr: 'المهندسين',
    districtEn: 'Mohandessin',
    lat: 30.0561,
    lng: 31.2001,
    keywords: ['المهندسين', 'جامعة الدول', 'مهندسين', 'mohandessin', 'giza'],
  },
  {
    nameAr: 'الدقي - شارع التحرير والمساحة',
    nameEn: 'Dokki - Tahrir St & El Mesaha',
    cityAr: 'الجيزة',
    cityEn: 'Giza',
    districtAr: 'الدقي',
    districtEn: 'Dokki',
    lat: 30.0385,
    lng: 31.2116,
    keywords: ['الدقي', 'دقي', 'dokki', 'المساحة'],
  },
  {
    nameAr: 'الشيخ زايد - أركان بلازا',
    nameEn: 'Sheikh Zayed - Arkan Plaza',
    cityAr: 'الجيزة',
    cityEn: 'Giza',
    districtAr: 'الشيخ زايد',
    districtEn: 'Sheikh Zayed',
    lat: 30.0218,
    lng: 31.0067,
    keywords: ['الشيخ زايد', 'زايد', 'أركان', 'sheikh zayed', 'zayed', 'arkan'],
  },
  {
    nameAr: '6 أكتوبر - مول العرب وميدان جهينة',
    nameEn: '6th of October - Mall of Arabia',
    cityAr: 'الجيزة',
    cityEn: 'Giza',
    districtAr: '6 أكتوبر',
    districtEn: '6th of October',
    lat: 30.0074,
    lng: 30.9736,
    keywords: ['اكتوبر', 'أكتوبر', '6 اكتوبر', 'مول العرب', 'october', 'mall of arabia'],
  },
  {
    nameAr: 'شبرا - دوران شبرا',
    nameEn: 'Shubra - Dawaran Shubra',
    cityAr: 'القاهرة',
    cityEn: 'Cairo',
    districtAr: 'شبرا',
    districtEn: 'Shubra',
    lat: 30.0825,
    lng: 31.2458,
    keywords: ['شبرا', 'shubra'],
  },
  {
    nameAr: 'الإسكندرية - سموحة وسيدي جابر',
    nameEn: 'Alexandria - Smouha & Sidi Gaber',
    cityAr: 'الإسكندرية',
    cityEn: 'Alexandria',
    districtAr: 'سموحة',
    districtEn: 'Smouha',
    lat: 31.2156,
    lng: 29.9553,
    keywords: ['الاسكندرية', 'إسكندرية', 'اسكندرية', 'سموحة', 'سيدي جابر', 'alexandria', 'smouha'],
  },
  {
    nameAr: 'الرياض - حي العليا وطريق الملك فهد',
    nameEn: 'Riyadh - Al Olaya & King Fahd Rd',
    cityAr: 'الرياض',
    cityEn: 'Riyadh',
    districtAr: 'العليا',
    districtEn: 'Al Olaya',
    lat: 24.7136,
    lng: 46.6753,
    keywords: ['الرياض', 'العليا', 'riyadh', 'olaya'],
  },
  {
    nameAr: 'جدة - الحمراء والكورنيش',
    nameEn: 'Jeddah - Al Hamra & Corniche',
    cityAr: 'جدة',
    cityEn: 'Jeddah',
    districtAr: 'الحمراء',
    districtEn: 'Al Hamra',
    lat: 21.5292,
    lng: 39.1611,
    keywords: ['جدة', 'الحمراء', 'jeddah', 'hamra'],
  },
  {
    nameAr: 'دبي - وسط مدينة دبي وبرج خليفة',
    nameEn: 'Dubai - Downtown & Burj Khalifa',
    cityAr: 'دبي',
    cityEn: 'Dubai',
    districtAr: 'وسط دبي',
    districtEn: 'Downtown Dubai',
    lat: 25.1972,
    lng: 55.2744,
    keywords: ['دبي', 'برج خليفة', 'dubai', 'burj khalifa'],
  },
];

interface NominatimItem {
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    road?: string;
    suburb?: string;
    neighbourhood?: string;
    city?: string;
    state?: string;
    country?: string;
  };
}

export class GeocodeService {
  async searchAddress(
    query: string,
    lang: LanguageCode = 'ar',
    biasCoords?: Coordinates
  ): Promise<GeocodeResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const localMatches = this.searchBuiltinLandmarks(trimmed, lang);

    try {
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.searchParams.set('format', 'json');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('limit', '6');
      url.searchParams.set('q', trimmed);
      if (biasCoords) {
        url.searchParams.set(
          'viewbox',
          `${biasCoords.lng - 0.35},${biasCoords.lat + 0.35},${biasCoords.lng + 0.35},${biasCoords.lat - 0.35}`
        );
      }

      const res = await fetch(url.toString(), {
        headers: {
          'User-Agent': 'CartoApp/2.0 (https://carto.app)',
          'Accept-Language': lang === 'ar' ? 'ar,en' : 'en,ar',
        },
        signal: AbortSignal.timeout(4000),
      });

      if (!res.ok) {
        return localMatches;
      }

      const items = (await res.json()) as NominatimItem[];
      const remoteResults: GeocodeResult[] = items.map((item) => {
        const road = item.address?.road ?? '';
        const district =
          item.address?.neighbourhood ?? item.address?.suburb ?? '';
        const city = item.address?.city ?? item.address?.state ?? '';
        const shortParts = [road, district, city].filter(Boolean);

        return {
          displayName: item.display_name,
          shortName:
            shortParts.length > 0
              ? shortParts.join('، ')
              : item.display_name.split(',').slice(0, 3).join(', '),
          lat: Number(Number(item.lat).toFixed(6)),
          lng: Number(Number(item.lon).toFixed(6)),
          city: city || undefined,
          district: district || undefined,
          source: 'nominatim',
        };
      });

      // Combine local matches first if any, followed by distinct Nominatim results
      const merged = [...localMatches];
      for (const r of remoteResults) {
        const tooClose = merged.some(
          (m) => haversineDistanceKm({ lat: m.lat, lng: m.lng }, { lat: r.lat, lng: r.lng }) < 0.15
        );
        if (!tooClose) {
          merged.push(r);
        }
      }
      return merged.slice(0, 8);
    } catch {
      return localMatches;
    }
  }

  async reverseGeocode(
    lat: number,
    lng: number,
    lang: LanguageCode = 'ar'
  ): Promise<GeocodeResult> {
    try {
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'json');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lng));

      const res = await fetch(url.toString(), {
        headers: {
          'User-Agent': 'CartoApp/2.0 (https://carto.app)',
          'Accept-Language': lang === 'ar' ? 'ar,en' : 'en,ar',
        },
        signal: AbortSignal.timeout(4000),
      });

      if (res.ok) {
        const item = (await res.json()) as NominatimItem;
        if (item && item.display_name) {
          const road = item.address?.road ?? '';
          const district =
            item.address?.neighbourhood ?? item.address?.suburb ?? '';
          const city = item.address?.city ?? item.address?.state ?? '';
          const shortParts = [road, district, city].filter(Boolean);
          const sep = lang === 'ar' ? ' - ' : ', ';

          return {
            displayName: item.display_name,
            shortName:
              shortParts.length > 0
                ? shortParts.join(sep)
                : item.display_name.split(',').slice(0, 3).join(sep),
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            city: city || undefined,
            district: district || undefined,
            source: 'nominatim',
          };
        }
      }
    } catch {
      // Fall through to local nearest landmark
    }

    return this.nearestBuiltinFallback(lat, lng, lang);
  }

  private searchBuiltinLandmarks(query: string, lang: LanguageCode): GeocodeResult[] {
    const q = query.toLowerCase();
    return BUILTIN_LANDMARKS.filter(
      (lm) =>
        lm.nameAr.toLowerCase().includes(q) ||
        lm.nameEn.toLowerCase().includes(q) ||
        lm.districtAr.toLowerCase().includes(q) ||
        lm.districtEn.toLowerCase().includes(q) ||
        lm.keywords.some((k) => k.toLowerCase().includes(q) || q.includes(k.toLowerCase()))
    )
      .slice(0, 5)
      .map((lm) => ({
        displayName: lang === 'ar' ? `${lm.nameAr}، ${lm.cityAr}` : `${lm.nameEn}, ${lm.cityEn}`,
        shortName: lang === 'ar' ? lm.nameAr : lm.nameEn,
        lat: lm.lat,
        lng: lm.lng,
        city: lang === 'ar' ? lm.cityAr : lm.cityEn,
        district: lang === 'ar' ? lm.districtAr : lm.districtEn,
        source: 'local',
      }));
  }

  private nearestBuiltinFallback(
    lat: number,
    lng: number,
    lang: LanguageCode
  ): GeocodeResult {
    let best = BUILTIN_LANDMARKS[0];
    let bestDist = Infinity;

    for (const lm of BUILTIN_LANDMARKS) {
      const dist = haversineDistanceKm({ lat, lng }, { lat: lm.lat, lng: lm.lng });
      if (dist < bestDist) {
        bestDist = dist;
        best = lm;
      }
    }

    if (bestDist <= 12) {
      const label =
        lang === 'ar'
          ? `${best.districtAr}، ${best.cityAr} (${lat.toFixed(4)}, ${lng.toFixed(4)})`
          : `${best.districtEn}, ${best.cityEn} (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
      return {
        displayName: label,
        shortName: label,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        city: lang === 'ar' ? best.cityAr : best.cityEn,
        district: lang === 'ar' ? best.districtAr : best.districtEn,
        source: 'local',
      };
    }

    const fallback = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    return {
      displayName: fallback,
      shortName: fallback,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      source: 'local',
    };
  }
}
