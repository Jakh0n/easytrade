# EasyTrade AI — Kripto Trading Assistant

Professional traderlar uchun mo'ljallangan kripto trading yordamchisi: ko'p
timeframe'li signal (confluence), backtest, watchlist, savdo jurnali,
ogohlantirishlar va grounded AI chat.

## Xususiyatlar

- **Signal engine** — EMA/RSI/ATR, support/resistance (swing-based), 4 strategiya
  (Trend Pullback, Breakout + Retest, EMA Crossover, RSI Divergence), side-aware
  SL/TP va R:R, blended confidence. Sham formatsiyalari (engulfing, hammer,
  shooting star) volume bilan tasdiqlanadi va confidence'ga ta'sir qiladi.
- **Smart Money Concepts** — `/strategies/lux_smc`: swing va ichki BOS/CHoCH,
  order block, birinchi OB retest BUY/SELL, FVG, EQH/EQL, premium/discount.
  Kirish OB zonasida, chiqish SL (OB tashqarisi) va TP (qarama-qarshi swing
  yoki 2.5R) da.
- **Risk-menejment** — pozitsiya hajmi riskdagi puldan hisoblanadi (spot'da
  kapital bilan cheklanadi), futures uchun xavfsiz leverage tavsiyasi
  (likvidatsiya buferi ≥ 3× stop masofasi, maks. 5x) va kerakli margin.
  Futures kirishlari uchun minimal R:R 1:2, spot uchun 1:1.5. Risk foizi
  maksimum 10% bilan cheklangan.
- **Multi-timeframe confluence** — yuqori timeframe trendi filtr sifatida; HTF
  qarama-qarshi bo'lsa `enter` → `wait` ga tushiriladi.
- **Backtest** — 1000 tagacha shamda strategiyalarni qayta o'ynatib win rate,
  o'rtacha R va expectancy hisoblaydi (Mongo'da keshlanadi). SL/TP'ga yetmagan
  savdo 40 shamdan keyin vaqt stopi bilan yopiladi.
- **Tadqiqot dvigateli** — ko'p yillik tarix, real xarajatlar (komissiya +
  slippage + funding), ko'p juftlikli portfel va parametr supurgisi. Strategiyani
  tasdiqlash yoki rad etish shu bilan qilinadi — natijalar pastda.
- **Auth** — JWT + bcrypt, per-user sozlamalar.
- **Watchlist / Savdo jurnali / Ogohlantirishlar** — MongoDB'da saqlanadi;
  jurnal P&L, R-multiple, win rate, expectancy va equity egri chizig'i.
- **Uzoq muddat investitsiya** — 1-24 oy uchun spot hold tahlili: makro trend
  (kunlik EMA), haftalik RSI, 52 haftalik cho'qqi/tub, DCA rejasi (3 bosqich:
  40/30/30%), maqsadlar va invalidation darajasi.
- **Ogohlantirishlar** — `node-cron` har daqiqada narx / kirish zonasi / signal
  ogohlantirishlarini baholaydi; brauzer bildirishnomalari.
- **UI** — Next.js App Router, sidebar shell, dark mode, jonli narx (Binance
  WebSocket), boyitilgan grafik (EMA, volume, Fibonacci, entry/SL/TP).
- **AI** — statik izoh + streaming (SSE) suhbat yordamchisi (joriy setupga
  asoslangan). OpenAI ixtiyoriy — kalitsiz ham signallar ishlaydi.

## Texnologiyalar

- **Full-stack** — Next.js 16 (App Router + Route Handlers), React 19, TypeScript
  (strict), Mongoose, zod, JWT, bcryptjs, node-cron, OpenAI SDK.
- **UI** — Tailwind v4, shadcn/base-ui, TanStack Query, Zustand, next-themes,
  lightweight-charts, recharts, sonner.

## Arxitektura

```mermaid
flowchart TD
  subgraph App [Next.js Full-Stack]
    UI[App shell + sidebar]
    API[Route Handlers /api/*]
    Cron[node-cron schedulers]
    Query[TanStack Query]
    Store[Zustand auth/theme]
    UI --> Dashboard & Screener & Analyze & Strategies & Watchlist & Journal & Alerts & Settings
    Query -->|REST + Bearer JWT| API
    Store --> Query
    Cron --> API
  end
  API --> Mongo[(MongoDB)]
  API --> OpenAI
  UI -->|WebSocket jonli narx| Binance
  API -->|klines| Binance
```

### Server tuzilmasi (`frontend/lib/server/`)

```
lib/server/
  config/       env, db, scheduler (cron)
  http/         route adapter, error handling, SSE
  models/       User, Watchlist, Trade, Alert, BacktestResult
  services/     analysis, strategy, patterns, indicators, indicators.series, risk,
                mtf, regime, resample, backtest, screener, binance, openai, auth,
                watchlist, journal, alert
  services/adaptive/         rejimga moslashuvchi strategiya
  services/cross-sectional/  juftliklarni reytinglash + jonli kitob (signal.service)
  services/lux-smc/          Smart Money Concepts (BOS/CHoCH, OB, FVG)
  backtest/     tadqiqot dvigateli (pastga qarang)
  validators/   zod sxemalari
  utils/        AppError, token
  scripts/      CLI: run-backtest, run-cross-sectional, run-cross-sectional-sweep
  __tests__/    Jest testlari
app/api/        Next.js Route Handlers (har bir endpoint)
instrumentation.ts   MongoDB ulanish + cron ishga tushirish
```

### Backtest dvigateli (`frontend/lib/server/backtest/`)

`services/backtest.service.ts` — UI kartochkasi uchun tezkor, 1000 shamli
xulosa. Strategiyani **tasdiqlash** uchun esa alohida tadqiqot dvigateli bor:

```
lib/server/backtest/
  history.ts          Binance klines + funding tarixini sahifalab yuklash (ko'p yillik)
  cost-model.ts       taker/maker komissiya, slippage, funding to'lovlari
  position-manager.ts qismiy TP, breakeven, ATR trailing, vaqt/stale stoplari
  metrics.ts          expectancy, profit factor, max drawdown, zarar seriyasi
  equity-metrics.ts   Sharpe, Sortino, CAGR, Calmar, drawdown davomiyligi
  engine.ts           signal strategiyalari uchun bar-bo'yicha simulyatsiya
  portfolio.ts        ko'p juftlikda mustaqil ishga tushirish va R bo'yicha jamlash
  report-format.ts    CLI uchun matnli hisobot
  adapters/           strategiyalarni dvigatelga ulash
  cross-sectional/    reytingga asoslangan rebalans dvigateli (pastga qarang)
```

Muhim jihatlar:

- **Xarajatlar oshkora.** Har savdoda komissiya, slippage va funding hisoblanadi;
  hisobotda `Xarajatlar olib ketgani` alohida ko'rsatiladi.
- **Konservativ to'ldirish.** Bir shamda stop ham, target ham tegsa — stop
  hisoblanadi. Stop stop narxi bilan sham ochilishining yomonrog'ida to'ldiriladi
  (gap'lar hisobga olinadi). Target'lar limit (maker), stoplar market (taker).
- **Look-ahead yo'q.** Kirish signal bergan shamning yopilishida bo'ladi; stop
  ko'chirishlari faqat keyingi shamga ta'sir qiladi.
- **Rejim bo'yicha kesim.** Natija trend/range/squeeze/chop bo'yicha alohida
  chiqadi — "har qanday bozorda ishlaydi" degan da'voni tekshirishning yo'li shu.

Ishga tushirish:

```bash
cd frontend
npm run backtest -- --symbol BTCUSDT --interval 4h --days 730
npm run backtest -- --symbol ETHUSDT --interval 1h --days 365 --plan scaled_1r_2r
npm run backtest -- --symbol BTCUSDT --interval 4h --days 730 --management passive
```

| Flag           | Standart   | Tavsif                                                  |
| -------------- | ---------- | ------------------------------------------------------- |
| `--symbol`     | `BTCUSDT`  | Juftlik                                                 |
| `--interval`   | `1h`       | Sham oralig'i                                           |
| `--days`       | `365`      | Tarix uzunligi                                          |
| `--market`     | `futures`  | `futures` yoki `spot`                                   |
| `--plan`       | `single_2r`| `single_2r`, `scaled_1r_2r`, `scaled_1r_3r`             |
| `--management` | `adaptive` | `adaptive` (breakeven + trailing) yoki `passive`         |
| `--risk`       | `1`        | Savdo boshiga risk, %                                   |
| `--capital`    | `10000`    | Boshlang'ich kapital                                    |
| `--segments`   | `4`        | Barqarorlik uchun vaqt bo'laklari soni                  |
| `--funding`    | yoqilgan   | `--funding false` — funding hisobga olinmaydi           |

### Frontend tuzilmasi

```
frontend/
  app/                 layout, providers, login/register, (app)/* himoyalangan sahifalar,
                       api/* route handlerlar, health
  components/          layout, auth, analyze, screener, cross-sectional, watchlist,
                       journal, alerts, dashboard, settings, common, ui (shadcn)
  hooks/               React Query hooklari (market, cross-sectional, watchlist,
                       journal, alerts)
  lib/api/             tiplangan API klient (client, auth, market, watchlist,
                       journal, alerts, chat)
  lib/store/           Zustand auth store
  lib/                 format, setup, indicators, binance, positionBoxOverlay
```

## O'rnatish

```bash
cd frontend
npm install
cp .env.example .env.local   # qiymatlarni to'ldiring (MONGODB_URI, JWT_SECRET, ...)
npm run dev                  # http://localhost:3000
```

Muhit o'zgaruvchilari (`.env.local`):

| O'zgaruvchi      | Tavsif                              | Standart                                  |
| ---------------- | ----------------------------------- | ----------------------------------------- |
| `MONGODB_URI`    | MongoDB ulanish satri               | `mongodb://127.0.0.1:27017/easytrade`     |
| `JWT_SECRET`     | JWT imzo kaliti                     | (majburiy o'zgartiring)                   |
| `JWT_EXPIRES_IN` | Token amal qilish muddati           | `7d`                                      |
| `OPENAI_API_KEY` | OpenAI kaliti (ixtiyoriy)           | —                                         |
| `OPENAI_MODEL`   | OpenAI modeli                       | `gpt-4o`                                  |
| `APP_URL`        | Public URL (Render keep-alive ping) | Render'da `RENDER_EXTERNAL_URL` avtomatik |

Render free tier uchun server **har 14 daqiqada** o'z `GET /health` endpointiga ping yuboradi (`200 OK`). Render'da qo'shimcha sozlash shart emas — `RENDER_EXTERNAL_URL` avtomatik ishlatiladi.

**Health check:** `GET /health` → `200 OK`

### Vercel (production)

Vercel → **Project Settings → Environment Variables** da quyidagilar bo'lishi kerak:

| O'zgaruvchi      | Majburiy                                  |
| ---------------- | ----------------------------------------- |
| `MONGODB_URI`    | ✓                                         |
| `JWT_SECRET`     | ✓                                         |
| `JWT_EXPIRES_IN` | ✓                                         |
| `OPENAI_API_KEY` | ixtiyoriy                                 |
| `APP_URL`        | ixtiyoriy (`https://your-app.vercel.app`) |

**O'chiring:** `NEXT_PUBLIC_API_URL` — API endi shu Next.js app ichida, alohida Render backend kerak emas.

O'zgaruvchilarni qo'shgach **Redeploy** qiling.

## Skriptlar

| Buyruq                      | Vazifa                              |
| --------------------------- | ----------------------------------- |
| `npm run dev`               | Development server                  |
| `npm run build`             | Production build                    |
| `npm start`                 | Production server                   |
| `npm test`                  | Jest testlari                       |
| `npm run test:server`       | Faqat server testlari               |
| `npm run backtest`          | Signal strategiyalari backtesti     |
| `npm run backtest:xs`       | Cross-sectional momentum backtesti  |
| `npm run backtest:xs:sweep` | Parametr barqarorligi supurgisi     |

## API (asosiy)

| Metod                 | Endpoint               | Auth | Tavsif                    |
| --------------------- | ---------------------- | ---- | ------------------------- |
| POST                  | `/api/auth/register`   | —    | Ro'yxatdan o'tish         |
| POST                  | `/api/auth/login`      | —    | Kirish                    |
| GET                   | `/api/auth/me`         | ✓    | Profil                    |
| PATCH                 | `/api/auth/settings`   | ✓    | Sozlamalarni yangilash    |
| POST                  | `/api/analyze`         | —    | To'liq signal + AI izoh   |
| POST                  | `/api/invest`          | —    | Uzoq muddat DCA tahlili   |
| GET                   | `/api/invest/screener` | —    | Uzoq muddat imkoniyatlari |
| GET                   | `/api/screener`        | —    | Bozor skaneri             |
| GET                   | `/api/cross-sectional` | —    | Portfel kitobi (reyting)  |
| GET                   | `/api/strategies`      | —    | Strategiyalar ro'yxati    |
| POST                  | `/api/strategies/analyze` | — | EMA+SMC yoki Lux SMC tahlil |
| GET                   | `/api/strategies/screener` | — | Strategiya skaneri     |
| GET                   | `/api/backtest`        | —    | Backtest natijalari       |
| GET/POST/DELETE       | `/api/watchlist`       | ✓    | Watchlist CRUD            |
| GET/POST/PATCH/DELETE | `/api/journal`         | ✓    | Savdo jurnali + `/stats`  |
| GET/POST/DELETE       | `/api/alerts`          | ✓    | Ogohlantirishlar CRUD     |
| POST                  | `/api/chat`            | ✓    | Streaming AI chat (SSE)   |

## Xavfsizlik eslatmasi

`.env` git'da kuzatilmaydi. Repozitoriyda haqiqiy maxfiy kalitlar bo'lmasin —
Atlas paroli va OpenAI kalitini muntazam almashtirib turing.

## Testlar

193 test, 27 to'plam.

- Server: signal indikatorlari, seriya indikatorlari (RSI/ATR/ADX), sham
  formatsiyalari, pozitsiya hajmi/leverage, MTF confluence, backtest xarajat
  modeli, position manager, metrikalar, engine, HTF resample, adaptiv strategiya
  (rejim gate, playbook tanlash, funding veto), cross-sectional momentum (ball,
  reyting, leg balansi, vaqt tekislash, rebalans dvigateli, benchmark, supurgi),
  kapital egri chizig'i metrikalari, JWT token, Smart Money Concepts (BOS/CHoCH,
  order block retest, FVG, EQH/EQL).
- Frontend: format yordamchilari, StatCard (RTL).

Muhim testlar — dvigatel to'g'riligini isbotlaydiganlar:

- Barcha juftlik bir xil foizda o'zgarsa, market-neutral kitob **aniq nolga**
  chiqadi. Neytrallik da'vosini shu tekshiradi.
- Kech listing qilingan juftlik listingdan oldin reytingga tushmaydi va
  benchmarkda ham hisobga olinmaydi.
- Aylanma xarajati aynan `aylanma × (komissiya + slippage)` ga teng.
- Signal servisi hali yopilmagan shamni hisobga olmaydi: tugallanmagan barda
  10 000 ga sakrash reytingni o'zgartirmaydi.

```bash
cd frontend && npm test
```

## Smart Money Concepts (`lib/server/services/lux-smc/`)

`/strategies/lux_smc` — 1H shamlar bo'yicha struktura, order block va
birinchi retest signal. Kirish va chiqish shu qoidalardan keladi.

| Qoida | Kirish / chiqish |
| ----- | ---------------- |
| Swing/internal BOS yoki CHoCH | Yo'nalish: bullish → LONG, bearish → SHORT |
| Order block (mitigatsiya qilinmagan) | Kirish zonasi — OB high/low |
| Narx OB ga birinchi marta qaytadi | BUY (bullish OB) yoki SELL (bearish OB) |
| Long — discount/equilibrium, short — premium | Qiymat zonasi filtr |
| SL | OB tashqarisi (mitigatsiya = invalidation) |
| TP | Qarama-qarshi swing ekstremum, yo'q bo'lsa 2.5R (min 1:2) |

```
lib/server/services/lux-smc/
  types.ts   struktura, OB, FVG, signal tiplari
  engine.ts  bar-bo'yicha sof tahlil (`analyzeLuxSmc`)
  index.ts   eksportlar
```

## Adaptiv strategiya (`lib/server/services/adaptive/`)

Rejimga qarab playbook tanlaydigan futures strategiyasi. Yuqori timeframe
**qanday savdo qilishni** belgilaydi, entry timeframe **qayerda kirishni**.

| Rejim (HTF)   | Playbook           | Mantiq                                    |
| ------------- | ------------------ | ----------------------------------------- |
| trend up/down | `trend_pullback`   | Impulsdan keyin EMA20–50 zonasiga qaytish |
| range         | `range_fade`       | Chegara sweep qilinib rad etilishi        |
| squeeze       | `squeeze_breakout` | Siqilishdan volatillik kengayishi         |
| volatile chop | — **savdo yo'q**   | Shovqinni savdo qilish eng katta zarar    |
| unknown       | — **savdo yo'q**   | Ma'lumot yetarli emas                     |

```
lib/server/services/adaptive/
  types.ts       konfiguratsiya, signal, playbook kontrakti
  series.ts      indikator seriyalari + range/swing yordamchilari
  playbooks.ts   uch playbook, har biri o'z shartidan tashqarida ishlamaydi
  index.ts       rejim gate, funding veto, R:R tekshiruvi, ball
```

Muhim jihatlar:

- `evaluateAdaptive` — **sof funksiya**. Bir xil kirish har doim bir xil natija
  beradi va aynan shu funksiya backtest'da ham, live'da ham ishlatiladi, ya'ni
  tekshirilgan mantiq bilan ishlayotgan mantiq farq qilmaydi.
- Yuqori timeframe entry TF dan **aggregatsiya** qilinadi
  (`resample.service.ts`) va faqat **yopilgan** HTF shamlari ko'rinadi — ko'p
  timeframe'li backtestdagi eng keng tarqalgan look-ahead xatosi shu bilan
  yopiladi.
- **Funding veto**: funding +0.05%/8h dan yuqori bo'lsa yangi long ochilmaydi,
  −0.05% dan past bo'lsa short ochilmaydi.
- Stop struktura bo'yicha (swing + ATR buferi), minimal ATR masofasi va
  maksimal foiz cheklovi bilan.

```bash
npm run backtest -- --universe --interval 4h --htf 1d --days 1095 --strategy adaptive
npm run backtest -- --universe --interval 1h --htf 4h --days 730 --playbooks trend_pullback
```

## Cross-sectional momentum (`lib/server/services/cross-sectional/`)

Loyihadagi yagona **tasdiqlangan ijobiy natija** beradigan strategiya.

Yuqoridagi barcha strategiyalar "bu juftlik ko'tariladimi?" degan savolga javob
berishga urinadi — likvid perpetuallarda bu savol allaqachon arbitraj qilingan.
Bu strategiya boshqa savol beradi: **"qaysi juftliklar boshqalardan kuchli?"**
Kuchlilarni long, kuchsizlarni short qiladi, ya'ni yo'nalish bo'yicha hech qanday
bashorat qilmaydi. Bozor tushganda short leg long legning zararini to'laydi va
qo'lda faqat g'oliblar bilan mag'lublar orasidagi **farq** qoladi.

Har rebalansda:

1. Har juftlik uchun ball: `lookback` davridagi daromad / o'sha davr volatilligi.
   Volatillikka bo'lish reyting eng betartib coinni tanlab olishini to'xtatadi.
2. Ballar universum **medianasiga nisbatan** markazlashtiriladi — hamma 40%
   ko'tarilgan bozorda +30% bu kuch emas, o'rtacha.
3. Eng kuchli K ta long, eng kuchsiz K ta short. Legalar **har doim teng
   uzunlikda** kesiladi, shuning uchun kitob yo'nalishli tomonga og'ib ketmaydi.
4. Har leg ichida hajm `1/volatillik` bo'yicha, legalar alohida normallashtiriladi.

```
lib/server/services/cross-sectional/
  types.ts      konfiguratsiya, ball, maqsadli pozitsiya
  momentum.ts   ball hisoblash va universumni reytinglash (sof)
  portfolio.ts  reytingdan maqsadli vaznlarga o'tish (sof)
  index.ts      standart sozlama + evaluateCrossSectional

lib/server/backtest/cross-sectional/
  align.ts      juftliklarni umumiy vaqt panjarasiga tekislash
  engine.ts     rebalans simulyatori: mark-to-market, aylanma, funding
  benchmark.ts  buy-and-hold benchmarklari (teng ulush va BTC)
  sweep.ts      parametr supurgisi — natija barqarormi yoki moslashtirilganmi
  load.ts       universum tarixini yuklash
```

Standart sozlama (30 bar lookback, 2 bar skip, legda 4 pozitsiya, haftalik
rebalans) **natijalarni ko'rishdan oldin** momentum adabiyotidan olingan. Bu
muhim: eng yaxshi raqamni tanlab keyin uni e'lon qilish overfitting bo'ladi.

```bash
npm run backtest:xs -- --interval 1d --days 1825 --segments 5
npm run backtest:xs:sweep -- --interval 1d --days 1825   # barqarorlik supurgisi
npm run backtest:xs -- --exposure long_only              # qanchasi shunchaki beta edi
```

### Ilovadagi ko'rinishi: `/portfolio`

`GET /api/cross-sectional` joriy kitobni qaytaradi va `/portfolio` sahifasi uni
ko'rsatadi: qaysi juftliklar long, qaysilari short, har biriga qancha kapital va
qancha miqdor. To'liq reyting ham ko'rinadi, shuning uchun signal "qora quti"
bo'lib qolmaydi — juftlik qaysi o'rinda turgani va kitobga kirishga qanchalik
yaqin qolgani ko'rinadi.

Ikki nozik joy:

- **Faqat yopilgan barlar.** Binance oxirgi element sifatida hali yopilmagan
  shamni qaytaradi. Signal servisi uni tashlab yuboradi, aks holda kitob har
  tikda o'zgarardi va backtest semantikasiga to'g'ri kelmasdi.
- **Bir xil kod.** Sahifa `evaluateCrossSectional` ni chaqiradi — aynan backtest
  o'lchagan funksiya. O'lchangan mantiq va ishlayotgan mantiq bir xil.

Sahifada tadqiqot ogohlantirishi doimiy ko'rinib turadi: raqamlar ijobiy, lekin
tasdiqlanmagan.

## O'lchangan natijalar

Barcha raqamlar `npm run backtest*` dan: Binance futures, real komissiya +
slippage + funding, konservativ to'ldirish.

### Cross-sectional momentum, 20 juftlik, 5 yil (2021-09 → 2026-08)

Standart sozlama, kunlik barlar, gross 1x:

| Ko'rsatkich       | Strategiya | hold: BTC | hold: teng ulush |
| ----------------- | ---------- | --------- | ---------------- |
| Jami daromad      | +111.6%    | +44.4%    | −39.3%           |
| CAGR              | 16.5%      | 7.8%      | −9.7%            |
| Sharpe            | 0.72       | 0.40      | 0.15             |
| Maksimal drawdown | 23.9%      | 76.7%     | 79.8%            |
| Calmar            | 0.69       | 0.10      | −0.12            |

Yil bo'yicha — **beshtasi ham musbat**, 2022 ayiq bozori ham qo'shilib:

| Davr                    | Daromad | Sharpe | Max DD |
| ----------------------- | ------- | ------ | ------ |
| 2021-09 → 2022-09       | +15.2%  | 0.65   | 18.2%  |
| 2022-09 → 2023-08       | +20.1%  | 1.02   | 16.1%  |
| 2023-08 → 2024-08       | +26.2%  | 1.08   | 21.7%  |
| 2024-08 → 2025-08       | +13.6%  | 0.56   | 23.0%  |
| 2025-08 → 2026-08       | +7.4%   | 0.47   | 21.5%  |

Neytrallik ishlayapti: long leg net +$11 272, short leg net **+$2 473** — bozor
o'sgan davrda ham short leg foyda berdi.

### Barqarorlik supurgisi (19 variant, bir xil tarix)

| Oyna  | Musbat Sharpe | Sharpe oralig'i | BTC'dan yuqori |
| ----- | ------------- | --------------- | -------------- |
| 5 yil | 19/19         | 0.07 … 0.88     | 12/19          |
| 3 yil | 18/19         | −0.01 … 1.02    | 1/19           |

`--exposure long_only` 5 yillik oynada faqat +0.6% berdi, `short_only` −61.2%.
Ya'ni foyda **na long tomondan, na short tomondan** — ikkisining farqidan keladi.
Bu strategiyaning butun mantiqini tasdiqlaydi.

### Ochiq qolgan risklar

Bu natijani "ishlab turgan tizim" deb hisoblash uchun yetarli emas. Uchta jiddiy
ogohlantirish:

1. **Ikki juftlikka bog'liqlik.** `SUIUSDT` va `ARBUSDT` ni universumdan olib
   tashlaganda Sharpe 0.72 → 0.48, max DD 23.9% → 34.2% bo'ladi va oxirgi ikki
   yil deyarli nolga tushadi (−1.5% va +0.45%). Foydaning katta qismi ikkita
   yangi listingni short qilishdan kelgan.
2. **Survivorship bias.** `RESEARCH_UNIVERSE` — bugun likvid bo'lgan 20 juftlik.
   2021 yilda siz bu ro'yxatni bilmasdingiz. To'g'ri sinov point-in-time
   universum talab qiladi.
3. **Parametrlar silliq emas.** `lookback` 30 va 60 da ishlaydi, 45 va 90 da
   nolga tushadi. Haqiqiy edge odatda silliq pasayadi — bu shovqin borligini
   ko'rsatadi. 5 yilda 256 rebalans, ya'ni namuna kichik.

Xulosa: **istiqbolli, lekin tasdiqlanmagan.** Kichik kapital bilan forward-test
qilishga arziydi; katta pul bilan ishlatishga hali emas.

### Yo'nalishli TA strategiyalari: edge yo'q

Quyidagilar to'liq o'lchandi va **ijobiy natija bermadi** — bu yerda ular
takrorlanmasligi uchun qoldirilgan.

#### Bitta juftlik, 2 yil (2024-08 → 2026-08)

| Strategiya | Juftlik | TF  | Savdo | Win%  | Expectancy | Jami R  |
| ---------- | ------- | --- | ----- | ----- | ---------- | ------- |
| classic    | BTCUSDT | 1h  | 219   | 44.7% | −0.321 R   | −70.2 R |
| classic    | BTCUSDT | 4h  | 64    | 54.7% | +0.072 R   | +4.6 R  |
| classic    | ETHUSDT | 4h  | 63    | 50.8% | −0.109 R   | −6.9 R  |
| adaptive   | BTCUSDT | 1h  | 380   | 38.9% | −0.174 R   | −66.3 R |

#### 20 ta yirik juftlik (`RESEARCH_UNIVERSE`), 4h/1d

| Davr  | Playbooklar      | Savdo | Win%  | Expectancy | PF   | Max DD | Foydali juftlik |
| ----- | ---------------- | ----- | ----- | ---------- | ---- | ------ | --------------- |
| 2 yil | `trend_pullback` | 393   | 45.3% | +0.060 R   | 1.13 | 30.0%  | 11/20 (55%)     |
| 3 yil | `trend_pullback` | 584   | 42.1% | −0.023 R   | 0.95 | 68.7%  | 8/20 (40%)      |
| 3 yil | barchasi         | 1940  | 39.9% | −0.052 R   | 0.90 | 113.0% | 8/20 (40%)      |

2 yillik oynadagi kichik plyus oynani bir yilga uzaytirganda yo'qoladi — ya'ni u
davr xususiyati edi, edge emas.

#### Aniq topilgan muammolar

- `range_fade` eng katta zarar manbai: 3 yilda 944 savdo, −0.100 R expectancy,
  −94 R. Yon bozorni bu shaklda fade qilish ishlamaydi.
- Klassik `Breakout + Retest` savdolarning ~80% ini beradi va asosiy zarar
  manbai — `detectBreakoutDirection` retest zonasini juda keng oladi.
- Xarajatlar 1h da savdo boshiga ~0.10–0.16 R olib ketadi. Lekin xarajatsiz ham
  natija manfiy, ya'ni muammo faqat xarajatda emas.
- O'rtacha zarar −1.0 R emas: klassik strategiyada −1.08…−1.21 R, chunki stop
  `idealEntry` dan hisoblanadi, kirish esa sham yopilishida bo'ladi.
- Yo'nalish qiyshiqligi: 3 yilda 411 short (+0.054 R) va 171 long (−0.194 R).
  Bu bozor sharoiti ta'siri, strategiya sifati emas.
