import { PnlRecord, SpotPriceColumn, SpotPriceRow } from '../types/pnl';

interface DailySeed {
  dateKey: string;
  dateLabel: string;
  entities: Record<
    string,
    {
      realized: number;
      unrealized: number;
      remarks: string;
    }
  >;
}

const SAMPLE_SEEDS: DailySeed[] = [
  {
    dateKey: '2026-11-18',
    dateLabel: '18 Nov',
    entities: {
      PLL: {
        realized: 492_150_000.0,
        unrealized: 251_420_000.0,
        remarks: 'JKM winter cargo delivery settled; forward curve steady.',
      },
      PETCO: {
        realized: 814_320_000.0,
        unrealized: 548_900_000.0,
        remarks: 'Brent-Dubai EFS spread compression across December book.',
      },
      PEGT: {
        realized: 829_400_000.0,
        unrealized: 669_120_000.0,
        remarks: 'Peninsular gas domestic allocation margin realization.',
      },
      PLI: {
        realized: 765_100_000.0,
        unrealized: 219_850_000.0,
        remarks: 'Base oil feedstock hedge mark-to-market revaluation.',
      },
      PECL: {
        realized: 311_400_000.0,
        unrealized: 421_800_000.0,
        remarks: 'Olefins and polymer export contract pricing margin.',
      },
      PRefChem: {
        realized: 262_300_000.0,
        unrealized: 541_200_000.0,
        remarks: 'Pengerang refining middle distillate crack spread.',
      },
    },
  },
  {
    dateKey: '2026-11-19',
    dateLabel: '19 Nov',
    entities: {
      PLL: {
        realized: 495_420_000.0,
        unrealized: 256_800_000.0,
        remarks: 'North Asia LNG spot arbitrage optimization gain.',
      },
      PETCO: {
        realized: 819_650_000.0,
        unrealized: 557_120_000.0,
        remarks: 'Crude physical cargo pricing uplift on MOPS window.',
      },
      PEGT: {
        realized: 834_180_000.0,
        unrealized: 676_540_000.0,
        remarks: 'Industrial offtake volume above baseline forecast.',
      },
      PLI: {
        realized: 768_900_000.0,
        unrealized: 223_410_000.0,
        remarks: 'EMEA lubricant blending margin expansion.',
      },
      PECL: {
        realized: 314_250_000.0,
        unrealized: 427_600_000.0,
        remarks: 'MEG and polyethylene forward curve uplift in Southeast Asia.',
      },
      PRefChem: {
        realized: 265_800_000.0,
        unrealized: 549_400_000.0,
        remarks: 'Gasoil timespread widening captured in Pengerang product book.',
      },
    },
  },
  {
    dateKey: '2026-11-20',
    dateLabel: '20 Nov',
    entities: {
      PLL: {
        realized: 498_910_000.0,
        unrealized: 263_450_000.0,
        remarks: 'Vessel diversion optionality realized on Gladstone lifting.',
      },
      PETCO: {
        realized: 825_400_000.0,
        unrealized: 569_800_000.0,
        remarks: 'Strong middle distillate paper hedge gains.',
      },
      PEGT: {
        realized: 839_750_000.0,
        unrealized: 684_210_000.0,
        remarks: 'Pipeline imbalance settlement favorable to trading desk.',
      },
      PLI: {
        realized: 772_300_000.0,
        unrealized: 228_900_000.0,
        remarks: 'APAC specialty fluids demand spike.',
      },
      PECL: {
        realized: 317_900_000.0,
        unrealized: 435_800_000.0,
        remarks: 'Peak Q4 petrochemical feedstock margin optimization.',
      },
      PRefChem: {
        realized: 269_400_000.0,
        unrealized: 558_900_000.0,
        remarks: 'Peak Q4 mogas blending and cracker yield valuation.',
      },
    },
  },
  {
    dateKey: '2026-11-23',
    dateLabel: '23 Nov',
    entities: {
      PLL: {
        realized: 497_200_000.0,
        unrealized: 254_110_000.0,
        remarks: 'Mild weather forecast softened JKM front-month curve.',
      },
      PETCO: {
        realized: 822_150_000.0,
        unrealized: 552_400_000.0,
        remarks: 'P&L movement is due to Brent flat price pullback.',
      },
      PEGT: {
        realized: 837_900_000.0,
        unrealized: 672_300_000.0,
        remarks: 'Mark-to-market reset on seasonal regasification slots.',
      },
      PLI: {
        realized: 770_450_000.0,
        unrealized: 221_100_000.0,
        remarks: 'EUR/USD FX revaluation impact on European receivables.',
      },
      PECL: {
        realized: 315_100_000.0,
        unrealized: 423_400_000.0,
        remarks: 'Naphtha feedstock spread compression trimmed unrealized book.',
      },
      PRefChem: {
        realized: 266_900_000.0,
        unrealized: 544_100_000.0,
        remarks: 'Refined product crack softening weighed on unrealized MTM.',
      },
    },
  },
  {
    dateKey: '2026-11-24',
    dateLabel: '24 Nov',
    entities: {
      PLL: {
        realized: 496_080_000.0,
        unrealized: 247_950_000.0,
        remarks: 'TTF-JKM spread narrowing on European storage builds.',
      },
      PETCO: {
        realized: 819_800_000.0,
        unrealized: 541_600_000.0,
        remarks: 'Crude backwardation flattening impacted prompt swaps.',
      },
      PEGT: {
        realized: 836_200_000.0,
        unrealized: 665_800_000.0,
        remarks: 'Lower industrial power-gen nomination for week 48.',
      },
      PLI: {
        realized: 769_100_000.0,
        unrealized: 217_650_000.0,
        remarks: 'Inventory revaluation following base oil index dip.',
      },
      PECL: {
        realized: 312_800_000.0,
        unrealized: 416_200_000.0,
        remarks: 'Polymer spot demand pullback across regional converters.',
      },
      PRefChem: {
        realized: 264_200_000.0,
        unrealized: 534_500_000.0,
        remarks: 'Jet fuel regrade volatility trimmed Pengerang unrealized MTM.',
      },
    },
  },
  {
    dateKey: '2026-11-25',
    dateLabel: '25 Nov',
    entities: {
      PLL: {
        realized: 498_340_000.0,
        unrealized: 252_600_000.0,
        remarks: 'Partial recovery on Northeast Asia cold snap revision.',
      },
      PETCO: {
        realized: 823_100_000.0,
        unrealized: 547_200_000.0,
        remarks: 'Kimanis & Tapis differential strength vs Dated Brent.',
      },
      PEGT: {
        realized: 838_600_000.0,
        unrealized: 671_450_000.0,
        remarks: 'Spot gas balancing trade settled above benchmark.',
      },
      PLI: {
        realized: 771_800_000.0,
        unrealized: 220_300_000.0,
        remarks: 'Marine lubricant bunker contract renewals booked.',
      },
      PECL: {
        realized: 315_400_000.0,
        unrealized: 421_100_000.0,
        remarks: 'Ethylene and urea contract parity stabilization.',
      },
      PRefChem: {
        realized: 266_700_000.0,
        unrealized: 541_800_000.0,
        remarks: 'Fuel oil and distillate crack stabilization.',
      },
    },
  },
  {
    dateKey: '2026-11-26',
    dateLabel: '26 Nov',
    entities: {
      PLL: {
        realized: 500_120_000.0,
        unrealized: 257_890_000.0,
        remarks: 'Atlantic-to-Pacific freight rate optimization gain.',
      },
      PETCO: {
        realized: 826_450_000.0,
        unrealized: 554_100_000.0,
        remarks: 'Refinery feedstock margin hedge closed in profit.',
      },
      PEGT: {
        realized: 841_200_000.0,
        unrealized: 676_900_000.0,
        remarks: 'P&L movement is due to LNG regas send-out ramp.',
      },
      PLI: {
        realized: 774_500_000.0,
        unrealized: 223_150_000.0,
        remarks: 'India & ASEAN automotive OEM restocking.',
      },
      PECL: {
        realized: 317_600_000.0,
        unrealized: 426_300_000.0,
        remarks: 'ASEAN petrochemical restocking lifted polymer premiums.',
      },
      PRefChem: {
        realized: 268_950_000.0,
        unrealized: 548_200_000.0,
        remarks: 'Diesel export arbitrage open from Pengerang complex.',
      },
    },
  },
  {
    dateKey: '2026-11-27',
    dateLabel: '27 Nov',
    entities: {
      PLL: {
        realized: 502_450_000.0,
        unrealized: 261_300_000.0,
        remarks: 'Bintulu train turnaround hedging gain crystallized.',
      },
      PETCO: {
        realized: 828_900_000.0,
        unrealized: 559_200_000.0,
        remarks: 'OPEC+ supply outlook tightened prompt spreads.',
      },
      PEGT: {
        realized: 843_100_000.0,
        unrealized: 680_450_000.0,
        remarks: 'Cogeneration customer tier-2 tranche settled.',
      },
      PLI: {
        realized: 776_200_000.0,
        unrealized: 225_400_000.0,
        remarks: 'Additive cost pass-through normalized margins.',
      },
      PECL: {
        realized: 319_450_000.0,
        unrealized: 430_100_000.0,
        remarks: 'Petrochemical naphtha cargo tender awarded.',
      },
      PRefChem: {
        realized: 270_800_000.0,
        unrealized: 552_900_000.0,
        remarks: 'Refining feedstock margin recovery on prompt runs.',
      },
    },
  },
  {
    dateKey: '2026-11-30',
    dateLabel: '30 Nov',
    entities: {
      PLL: {
        realized: 503_180_000.0,
        unrealized: 259_400_000.0,
        remarks: 'Month-end curve marking across Q1 JKM strip.',
      },
      PETCO: {
        realized: 829_540_000.0,
        unrealized: 556_800_000.0,
        remarks: 'Month-end physical inventory valuation adjustment.',
      },
      PEGT: {
        realized: 844_050_000.0,
        unrealized: 678_900_000.0,
        remarks: 'November monthly gas billing reconciliation.',
      },
      PLI: {
        realized: 777_100_000.0,
        unrealized: 224_600_000.0,
        remarks: 'Month-end working capital FX hedge alignment.',
      },
      PECL: {
        realized: 320_100_000.0,
        unrealized: 428_500_000.0,
        remarks: 'Month-end petrochemical derivative roll from Nov to Dec.',
      },
      PRefChem: {
        realized: 271_400_000.0,
        unrealized: 550_200_000.0,
        remarks: 'Month-end Pengerang product inventory valuation.',
      },
    },
  },
  {
    dateKey: '2026-12-01',
    dateLabel: '01 Dec',
    entities: {
      PLL: {
        realized: 503_890_000.0,
        unrealized: 262_150_000.0,
        remarks: 'December lifting schedule confirmed with buyers.',
      },
      PETCO: {
        realized: 830_120_000.0,
        unrealized: 559_450_000.0,
        remarks: 'New month physical differential premiums locked.',
      },
      PEGT: {
        realized: 844_680_000.0,
        unrealized: 681_700_000.0,
        remarks: 'Early December utility demand uptick.',
      },
      PLI: {
        realized: 777_850_000.0,
        unrealized: 225_800_000.0,
        remarks: 'Synthetic lubricant shipment volume increase.',
      },
      PECL: {
        realized: 321_200_000.0,
        unrealized: 431_600_000.0,
        remarks: 'December polymer lifting nominations confirmed.',
      },
      PRefChem: {
        realized: 272_640_000.0,
        unrealized: 554_100_000.0,
        remarks: 'Gasoline blending margin expansion in Pengerang.',
      },
    },
  },
  {
    dateKey: '2026-12-02',
    dateLabel: '02 Dec',
    entities: {
      PLL: {
        realized: 504_269_980.0,
        unrealized: 264_063_087.0,
        remarks: 'P&L movement is due to JKM prompt cargo revaluation.',
      },
      PETCO: {
        realized: 830_867_351.0,
        unrealized: 561_079_902.0,
        remarks: 'P&L movement is due to crude physical spread settlement.',
      },
      PEGT: {
        realized: 845_158_912.0,
        unrealized: 683_139_057.0,
        remarks: 'P&L movement is due to industrial gas tariff indexation.',
      },
      PLI: {
        realized: 778_430_732.0,
        unrealized: 226_570_193.0,
        remarks: 'P&L movement is due to regional base oil MTM gain.',
      },
      PECL: {
        realized: 322_050_000.0,
        unrealized: 433_400_000.0,
        remarks: 'P&L movement is due to regional olefins margin expansion.',
      },
      PRefChem: {
        realized: 273_480_000.0,
        unrealized: 556_200_000.0,
        remarks: 'P&L movement is due to distillate crack spread rally.',
      },
    },
  },
  {
    dateKey: '2026-12-03',
    dateLabel: '03 Dec',
    entities: {
      PLL: {
        realized: 504_270_812.0,
        unrealized: 264_063_885.0,
        remarks: 'P&L movement is due to marginal charter hire adjustment.',
      },
      PETCO: {
        realized: 830_868_079.0,
        unrealized: 561_942_150.0,
        remarks: 'P&L movement is due to Brent-Dubai forward swap gain.',
      },
      PEGT: {
        realized: 845_890_420.0,
        unrealized: 684_012_300.0,
        remarks: 'P&L movement is due to higher LNG send-out dispatch.',
      },
      PLI: {
        realized: 778_912_500.0,
        unrealized: 227_140_800.0,
        remarks: 'P&L movement is due to APAC distributor restocking.',
      },
      PECL: {
        realized: 322_640_000.0,
        unrealized: 434_120_000.0,
        remarks: 'P&L movement is due to APAC polymer contract repricing.',
      },
      PRefChem: {
        realized: 274_150_000.0,
        unrealized: 557_800_000.0,
        remarks: 'P&L movement is due to Singapore gasoil paper rally.',
      },
    },
  },
  {
    dateKey: '2026-12-04',
    dateLabel: '04 Dec',
    entities: {
      PLL: {
        realized: 506_140_250.0,
        unrealized: 261_850_400.0,
        remarks: 'Despatch money crystallized; minor JKM curve soften.',
      },
      PETCO: {
        realized: 833_410_900.0,
        unrealized: 558_230_100.0,
        remarks: 'Realized physical cargo closeout offset paper pullback.',
      },
      PEGT: {
        realized: 846_920_100.0,
        unrealized: 681_450_000.0,
        remarks: 'Peak demand shaving settlement in Peninsular grid.',
      },
      PLI: {
        realized: 779_480_000.0,
        unrealized: 225_910_200.0,
        remarks: 'Steady commercial lubricants volume.',
      },
      PECL: {
        realized: 323_180_000.0,
        unrealized: 431_200_000.0,
        remarks: 'Year-end customer inventory optimization on specialty chemicals.',
      },
      PRefChem: {
        realized: 274_900_000.0,
        unrealized: 553_400_000.0,
        remarks: 'Profit taking on prompt mogas spreads.',
      },
    },
  },
  {
    dateKey: '2026-12-05',
    dateLabel: '05 Dec',
    entities: {
      PLL: {
        realized: 507_820_400.0,
        unrealized: 266_410_950.0,
        remarks: 'Strong Northeast Asia winter restocking tender wins.',
      },
      PETCO: {
        realized: 835_190_600.0,
        unrealized: 564_880_300.0,
        remarks: 'Malaysian crude grade differential rally vs Dated Brent.',
      },
      PEGT: {
        realized: 848_120_500.0,
        unrealized: 686_340_100.0,
        remarks: 'Industrial gas off-take expansion in Southern zone.',
      },
      PLI: {
        realized: 780_210_900.0,
        unrealized: 228_490_600.0,
        remarks: 'High-margin EV & industrial fluids contract recognition.',
      },
      PECL: {
        realized: 324_520_000.0,
        unrealized: 436_950_000.0,
        remarks: 'Higher petrochemical derivative spreads and Asia restocking.',
      },
      PRefChem: {
        realized: 276_850_000.0,
        unrealized: 562_700_000.0,
        remarks: 'Middle distillate inventory revaluation uplift at Pengerang.',
      },
    },
  },
];

export const DEFAULT_SAMPLE_RECORDS: PnlRecord[] = SAMPLE_SEEDS.flatMap((day) =>
  Object.entries(day.entities).flatMap(([entity, vals]) => [
    {
      id: `sample-${day.dateKey}-${entity}-realized`,
      dateKey: day.dateKey,
      dateLabel: day.dateLabel,
      entity,
      pnlToday: vals.realized,
      status: 'Realized' as const,
      remarks: vals.remarks,
    },
    {
      id: `sample-${day.dateKey}-${entity}-unrealized`,
      dateKey: day.dateKey,
      dateLabel: day.dateLabel,
      entity,
      pnlToday: vals.unrealized,
      status: 'Unrealized' as const,
      remarks: vals.remarks,
    },
  ])
);

export const DEFAULT_SAMPLE_PRICE_COLUMNS: SpotPriceColumn[] = [
  {
    key: 'Gasoil Brent Cracks (USD/bbl)',
    label: 'Gasoil Brent Cracks',
    unit: 'USD/bbl',
  },
  {
    key: 'Dated Brent (USD/bbl)',
    label: 'Dated Brent',
    unit: 'USD/bbl',
  },
  {
    key: 'JCC (USD/bbl)',
    label: 'JCC',
    unit: 'USD/bbl',
  },
  {
    key: 'JKM (USD/MMBtu)',
    label: 'JKM',
    unit: 'USD/MMBtu',
  },
];

export const DEFAULT_SAMPLE_PRICE_ROWS: SpotPriceRow[] = [
  {
    id: 'sp-2026-11-26',
    dateKey: '2026-11-26',
    dateLabel: '26 Nov',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 44.12,
      'Dated Brent (USD/bbl)': 99.45,
      'JCC (USD/bbl)': 99.45,
      'JKM (USD/MMBtu)': 10.185,
    },
  },
  {
    id: 'sp-2026-11-27',
    dateKey: '2026-11-27',
    dateLabel: '27 Nov',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 44.85,
      'Dated Brent (USD/bbl)': 100.28,
      'JCC (USD/bbl)': 100.28,
      'JKM (USD/MMBtu)': 10.290,
    },
  },
  {
    id: 'sp-2026-11-30',
    dateKey: '2026-11-30',
    dateLabel: '30 Nov',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 45.30,
      'Dated Brent (USD/bbl)': 101.10,
      'JCC (USD/bbl)': 101.10,
      'JKM (USD/MMBtu)': 10.365,
    },
  },
  {
    id: 'sp-2026-12-01',
    dateKey: '2026-12-01',
    dateLabel: '01 Dec',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 45.92,
      'Dated Brent (USD/bbl)': 101.84,
      'JCC (USD/bbl)': 101.84,
      'JKM (USD/MMBtu)': 10.440,
    },
  },
  {
    id: 'sp-2026-12-02',
    dateKey: '2026-12-02',
    dateLabel: '02 Dec',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 46.46,
      'Dated Brent (USD/bbl)': 102.51,
      'JCC (USD/bbl)': 102.51,
      'JKM (USD/MMBtu)': 10.505,
    },
  },
  {
    id: 'sp-2026-12-03',
    dateKey: '2026-12-03',
    dateLabel: '03 Dec',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 46.24,
      'Dated Brent (USD/bbl)': 101.69,
      'JCC (USD/bbl)': 101.69,
      'JKM (USD/MMBtu)': 10.685,
    },
  },
  {
    id: 'sp-2026-12-04',
    dateKey: '2026-12-04',
    dateLabel: '04 Dec',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 46.58,
      'Dated Brent (USD/bbl)': 102.15,
      'JCC (USD/bbl)': 102.15,
      'JKM (USD/MMBtu)': 10.740,
    },
  },
  {
    id: 'sp-2026-12-05',
    dateKey: '2026-12-05',
    dateLabel: '05 Dec',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 47.05,
      'Dated Brent (USD/bbl)': 103.02,
      'JCC (USD/bbl)': 103.02,
      'JKM (USD/MMBtu)': 10.895,
    },
  },
];
