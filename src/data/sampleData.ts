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
    dateKey: '2026-12-02',
    dateLabel: '02 Dec',
    entities: {
      PETCO: {
        realized: 3_186_768_750.78,
        unrealized: 1_953_180_847.26,
        remarks: 'Crude physical spread settlement and Brent-Dubai forward positions.',
      },
      PLL: {
        realized: 1_216_980_376.69,
        unrealized: 745_891_198.61,
        remarks: 'JKM winter cargo valuation and LNG vessel optimization.',
      },
      PEGT: {
        realized: 1_048_318_567.73,
        unrealized: 698_879_045.16,
        remarks: 'Peninsular gas domestic allocation and tariff indexation.',
      },
      PLI: {
        realized: 56_314_159.25,
        unrealized: 30_323_008.82,
        remarks: 'Consolidated PLISB + PLIBV base oil and lubricants book.',
      },
      PECL: {
        realized: 315_108_706.91,
        unrealized: 228_182_167.07,
        remarks: 'Regional olefins and polymer export pricing margin.',
      },
      PRefChem: {
        realized: 0,
        unrealized: 0,
        remarks: 'No EOD P&L movement recorded.',
      },
    },
  },
  {
    dateKey: '2026-12-03',
    dateLabel: '03 Dec',
    entities: {
      PETCO: {
        realized: 3_191_055_075.29,
        unrealized: 1_962_275_691.31,
        remarks: 'Dated Brent flat price recovery and physical differential uplift.',
      },
      PLL: {
        realized: 1_218_616_845.74,
        unrealized: 748_507_099.00,
        remarks: 'Northeast Asia JKM strip uplift on December cargoes.',
      },
      PEGT: {
        realized: 1_046_180_000.00,
        unrealized: 680_186_042.92,
        remarks: 'Seasonal industrial offtake MTM repricing.',
      },
      PLI: {
        realized: 56_257_043.73,
        unrealized: 30_292_254.32,
        remarks: 'Consolidated PLISB + PLIBV regional lubricant MTM.',
      },
      PECL: {
        realized: 314_600_000.00,
        unrealized: 225_671_856.90,
        remarks: 'Naphtha feedstock spread compression on petrochemical book.',
      },
      PRefChem: {
        realized: 0,
        unrealized: 0,
        remarks: 'No EOD P&L movement recorded.',
      },
    },
  },
  {
    dateKey: '2026-12-04',
    dateLabel: '04 Dec',
    entities: {
      PETCO: {
        realized: 3_158_307_071.37,
        unrealized: 1_854_878_756.20,
        remarks: 'Brent flat price and middle distillate crack revaluation.',
      },
      PLL: {
        realized: 1_214_150_000.00,
        unrealized: 738_083_667.58,
        remarks: 'LNG paper hedge roll and Atlantic-Pacific freight adjustment.',
      },
      PEGT: {
        realized: 1_042_860_000.00,
        unrealized: 672_372_023.32,
        remarks: 'Industrial gas demand nomination and grid balancing reset.',
      },
      PLI: {
        realized: 56_596_513.82,
        unrealized: 30_475_045.90,
        remarks: 'Consolidated PLISB + PLIBV Asia-Pacific distributor margin uplift.',
      },
      PECL: {
        realized: 314_210_000.00,
        unrealized: 225_297_869.52,
        remarks: 'Year-end polymer customer contract optimization.',
      },
      PRefChem: {
        realized: 0,
        unrealized: 0,
        remarks: 'No EOD P&L movement recorded.',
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
    key: 'AECO (CAD/GJ)',
    label: 'AECO',
    unit: 'CAD/GJ',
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
      'AECO (CAD/GJ)': 2.18,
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
      'AECO (CAD/GJ)': 2.24,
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
      'AECO (CAD/GJ)': 2.21,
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
      'AECO (CAD/GJ)': 2.29,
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
      'AECO (CAD/GJ)': 2.34,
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
      'AECO (CAD/GJ)': 2.31,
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
      'AECO (CAD/GJ)': 2.38,
      'JKM (USD/MMBtu)': 10.740,
    },
  },
];
