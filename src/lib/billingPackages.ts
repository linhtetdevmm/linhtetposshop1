export interface BillingPackageSpec {
  id: string;
  titleEn: string;
  titleMy: string;
  baseLabelEn: string;
  bonusLabelEn: string;
  baseLabelMy: string;
  bonusLabelMy: string;
  totalDays: number;
  priceMmk: number;
  popular?: boolean;
  isTrial?: boolean;
  featuresEn: string[];
  featuresMy: string[];
}

export const BILLING_VIBER_PHONE = '09970340032';

export const LIN_POS_PACKAGES: BillingPackageSpec[] = [
  {
    id: 'trial_1m',
    titleEn: 'First Month FREE',
    titleMy: 'ပထမ ၁ လ အစမ်းသုံး FREE',
    baseLabelEn: '1 Month Free Trial',
    bonusLabelEn: '30 Days Free',
    baseLabelMy: 'ပထမ ၁ လ အခမဲ့',
    bonusLabelMy: '၃၀ ရက် အစမ်းသုံး',
    totalDays: 30,
    priceMmk: 0,
    isTrial: true,
    featuresEn: [
      'Full POS Counter & Receipt Vouchers',
      'Products, Stock & Expiry Date Tracking',
      'Sales History & Debt Ledger',
      'Cloud Sync & Backup Ready',
      '1 Device Activation',
    ],
    featuresMy: [
      'POS အရောင်းကောင်တာနှင့် ဘောင်ချာထုတ်စနစ်',
      'ကုန်ပစ္စည်း၊ စတော့နှင့် သက်တမ်းကုန်ရက် စစ်ဆေးမှု',
      'အရောင်းမှတ်တမ်းနှင့် အကြွေးစာရင်း စီမံခန့်ခွဲမှု',
      'Cloud Sync & Backup အသုံးပြုနိုင်ခြင်း',
      'စက် ၁ လုံး အသုံးပြုခွင့်',
    ],
  },
  {
    id: 'pkg_1m_3d',
    titleEn: '1 Month + 03 Days',
    titleMy: '၁ လ + ၀၃ ရက် (၃၃ ရက်)',
    baseLabelEn: '1 Month',
    bonusLabelEn: '+ 03 Bonus Days (33 Days)',
    baseLabelMy: '၁ လ',
    bonusLabelMy: '+ ၀၃ ရက် အပို (၃၃ ရက်)',
    totalDays: 33,
    priceMmk: 30000,
    featuresEn: [
      '33 Days Full Active POS License',
      'Unlimited Vouchers, Stock & Debts',
      'Pharmacy Purchase & Expiry Alerts',
      'CSV / Excel / PDF Monthly Reports',
      'Up to 2 Devices · Priority Support',
    ],
    featuresMy: [
      '၃၃ ရက် အပြည့်အဝ အသုံးပြုခွင့်',
      'ဘောင်ချာ၊ စတော့နှင့် အကြွေး အကန့်အသတ်မရှိ',
      'ဝယ်ရက်နှင့် သက်တမ်းကုန်ရက် (EXP) သတိပေးစနစ်',
      'CSV / Excel / PDF လချုပ်အစီရင်ခံစာများ',
      'စက် ၂ လုံးအထိ ချိတ်ဆက်ခွင့်နှင့် Support',
    ],
  },
  {
    id: 'pkg_2m_7d',
    titleEn: '2 Months + 07 Days',
    titleMy: '၂ လ + ၀၇ ရက် (၆၇ ရက်)',
    baseLabelEn: '2 Months',
    bonusLabelEn: '+ 07 Bonus Days (67 Days)',
    baseLabelMy: '၂ လ',
    bonusLabelMy: '+ ၀၇ ရက် အပို (၆၇ ရက်)',
    totalDays: 67,
    priceMmk: 50000,
    featuresEn: [
      '67 Days Full Active POS License',
      'Save 10,000 MMK + 7 Bonus Days',
      'Cloud Sync (Firebase / Supabase)',
      'Telegram Daily Summary Reports',
      'Up to 2 Devices · Priority Support',
    ],
    featuresMy: [
      '၆၇ ရက် အပြည့်အဝ အသုံးပြုခွင့်',
      '၁၀,၀၀၀ ကျပ် သက်သာပြီး + ၇ ရက် အပိုရရှိခြင်း',
      'Cloud Sync နှင့် အချက်အလက် လုံခြုံသိမ်းဆည်းမှု',
      'Telegram နေ့စဉ်အရောင်းချုပ် ပေးပို့နိုင်ခြင်း',
      'စက် ၂ လုံးအထိ ချိတ်ဆက်ခွင့်နှင့် Support',
    ],
  },
  {
    id: 'pkg_3m_15d',
    titleEn: '3 Months + 15 Days',
    titleMy: '၃ လ + ၁၅ ရက် (၁၀၅ ရက်)',
    baseLabelEn: '3 Months',
    bonusLabelEn: '+ 15 Bonus Days (105 Days)',
    baseLabelMy: '၃ လ',
    bonusLabelMy: '+ ၁၅ ရက် အပို (၁၀၅ ရက်)',
    totalDays: 105,
    priceMmk: 70000,
    popular: true,
    featuresEn: [
      '105 Days Full Active POS License',
      'Best Value · Only ~667 MMK/day',
      'Multi-Branch & Staff Permissions',
      'Barcode Label Generator & Delivery',
      'Up to 3 Devices · Priority Support',
    ],
    featuresMy: [
      '၁၀၅ ရက် အပြည့်အဝ အသုံးပြုခွင့်',
      'အတန်ဆုံး Plan · တစ်ရက် ~၆၆၇ ကျပ်သာ ကျသင့်',
      'ဆိုင်ခွဲများနှင့် ဝန်ထမ်းလုပ်ပိုင်ခွင့် ထိန်းချုပ်မှု',
      'Barcode ထုတ်စနစ်နှင့် ပို့ဆောင်ရေး စာရင်း',
      'စက် ၃ လုံးအထိ ချိတ်ဆက်ခွင့်နှင့် ဦးစားပေး Support',
    ],
  },
  {
    id: 'pkg_5m_30d',
    titleEn: '5 Months + 30 Days',
    titleMy: '၅ လ + ၃၀ ရက် (၁၈၀ ရက်)',
    baseLabelEn: '5 Months',
    bonusLabelEn: '+ 30 Bonus Days (180 Days)',
    baseLabelMy: '၅ လ',
    bonusLabelMy: '+ ၃၀ ရက် အပို (၁၈၀ ရက်)',
    totalDays: 180,
    priceMmk: 100000,
    featuresEn: [
      '180 Days (6 Months Total) License',
      'Get 1 Full Month FREE Bonus',
      'Unlimited Branches & Staff Profiles',
      'Monthly Best Sellers & Profit Analytics',
      'Up to 5 Devices · VIP Support',
    ],
    featuresMy: [
      '၁၈၀ ရက် (စုစုပေါင်း ၆ လ) အသုံးပြုခွင့်',
      '၁ လ အပြည့် အပိုလက်ဆောင် ရရှိခြင်း',
      'ဆိုင်ခွဲနှင့် ဝန်ထမ်း အကန့်အသတ်မရှိ စီမံနိုင်မှု',
      'လစဉ်ရောင်းအားအကောင်းဆုံးနှင့် အမြတ်စာရင်းချုပ်',
      'စက် ၅ လုံးအထိ ချိတ်ဆက်ခွင့်နှင့် VIP Support',
    ],
  },
  {
    id: 'pkg_10m_60d',
    titleEn: '10 Months + 60 Days',
    titleMy: '၁၀ လ + ၆၀ ရက် (၃၆၀ ရက်)',
    baseLabelEn: '10 Months',
    bonusLabelEn: '+ 60 Bonus Days (360 Days)',
    baseLabelMy: '၁၀ လ',
    bonusLabelMy: '+ ၆၀ ရက် အပို (၃၆၀ ရက်)',
    totalDays: 360,
    priceMmk: 200000,
    featuresEn: [
      '360 Days (Full Year) Active License',
      'Get 2 Full Months FREE Bonus',
      'Full Multi-Branch & Cloud Backup Suite',
      'Custom Setup Assistance via Viber/Remote',
      'Up to 5 Devices · Dedicated Support',
    ],
    featuresMy: [
      '၃၆၀ ရက် (၁ နှစ်စာ) အပြည့်အဝ အသုံးပြုခွင့်',
      '၂ လ အပြည့် အပိုလက်ဆောင် ရရှိခြင်း',
      'ဆိုင်ခွဲများနှင့် Cloud Backup အစုံအလင် ပါဝင်မှု',
      'Viber / Remote မှတစ်ဆင့် စတင်ချိတ်ဆက်ကူညီမှု',
      'စက် ၅ လုံးအထိ ချိတ်ဆက်ခွင့်နှင့် Dedicated Support',
    ],
  },
];

export type BillingPaymentMethod = 'free_trial' | 'kbzpay' | 'wavepay';

export interface BillingPaymentConfig {
  kpayAccountName: string;
  kpayNumber: string;
  kpayQrImage: string;
  waveAccountName: string;
  waveNumber: string;
  waveQrImage: string;
  viberPhone: string;
  updatedAtMs?: number;
}

export const DEFAULT_BILLING_PAYMENT_CONFIG: BillingPaymentConfig = {
  kpayAccountName: 'Lin Pos System',
  kpayNumber: '09970340032',
  kpayQrImage: '',
  waveAccountName: 'Lin Pos System',
  waveNumber: '09970340032',
  waveQrImage: '',
  viberPhone: '09970340032',
};

export interface BillingOrderRecord {
  id: string;
  ownerId: string;
  packageId: string;
  packageName: string;
  durationDays: number;
  amountMmk: number;
  paymentMethod: BillingPaymentMethod;
  transactionRef: string;
  screenshotUrl: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  currentPassCode: string;
  status: 'pending' | 'approved' | 'rejected';
  issuedPassCode: string;
  adminNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}
