# Carto Native Mobile App Packaging (Android APK/AAB & iOS)

All 4 Carto apps (`Customer`, `Delivery`, `Merchant`, `Admin`) already work out-of-the-box as installable **Mobile PWAs** directly from Chrome / Safari via the **"تنزيل التطبيق"** button.

If you want to publish native `.apk` / `.aab` (Google Play) or `.ipa` (Apple App Store) wrappers using **Capacitor**:

```bash
npm run build
node scripts/prepare-mobile.mjs customer   # or delivery / merchant / admin
cd mobile
npx cap add android
npx cap add ios
npx cap sync
npx cap open android
```

Each wrapper points directly to your live Carto production backend (`https://carto-production-61c6bd43.up.railway.app`) with full GPS and Socket.IO support.
