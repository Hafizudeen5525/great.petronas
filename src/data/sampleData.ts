import { HistoricalFxRow, PnlRecord, SpotPriceColumn, SpotPriceRow } from '../types/pnl';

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

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function getBusinessDays(
  startYear: number,
  startMonthIdx: number,
  startDay: number,
  endYear: number,
  endMonthIdx: number,
  endDay: number
): Array<{ dateKey: string; dateLabel: string }> {
  const result: Array<{ dateKey: string; dateLabel: string }> = [];
  let cursor = Date.UTC(startYear, startMonthIdx, startDay);
  const end = Date.UTC(endYear, endMonthIdx, endDay);

  while (cursor <= end) {
    const d = new Date(cursor);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      result.push({
        dateKey: `${yyyy}-${mm}-${dd}`,
        dateLabel: `${dd} ${MONTH_SHORT[d.getUTCMonth()]}`,
      });
    }
    cursor += 86_400_000;
  }
  return result;
}

function gaussianBump(t: number, center: number, width: number): number {
  const z = (t - center) / width;
  return Math.exp(-z * z);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

const ENTITY_REMARKS: Record<string, { rally: string[]; drawdown: string[]; steady: string[] }> = {
  PETCO: {
    rally: [
      'Dated Brent flat price strength and physical crude cargo differential gains.',
      'Middle distillate crack widening on regional refinery turnaround.',
      'Term crude liftings and Brent-Dubai EFS spread optimization.',
    ],
    drawdown: [
      'Crude flat price pullback and prompt Brent structure softening.',
      'Refined product inventory build pressuring gasoil crack margins.',
      'Paper hedge MTM adjustment following Atlantic Basin crude softness.',
    ],
    steady: [
      'Crude physical spread settlement and Brent-Dubai forward positions.',
      'Balanced physical lifting schedule with hedged paper cover.',
    ],
  },
  PLL: {
    rally: [
      'Northeast Asia JKM winter strip firming and cargo diversion uplift.',
      'FOB LNG portfolio optimization and freight spread capture.',
      'Spot LNG cargo margin expansion on Pacific demand restocking.',
    ],
    drawdown: [
      'JKM-TTF inter-basin spread narrowing on mild shoulder-month demand.',
      'LNG paper swap revaluation and cargo delivery timing shift.',
      'Henry Hub basis movement and vessel charter rate adjustment.',
    ],
    steady: [
      'JKM winter cargo valuation and LNG vessel optimization.',
      'Contracted LNG delivery schedule with matched index hedges.',
    ],
  },
  PEGT: {
    rally: [
      'Industrial gas nomination uptick and regulated margin recovery.',
      'Pipeline balancing optimization and power-sector gas dispatch.',
      'Peninsular gas domestic allocation uplift on peak cooling load.',
    ],
    drawdown: [
      'Seasonal industrial offtake MTM repricing and tariff reset.',
      'Pipeline imbalance settlement and lower power-gen nominations.',
      'Domestic gas portfolio hedge roll under softer spot demand.',
    ],
    steady: [
      'Peninsular gas domestic allocation and tariff indexation.',
      'Steady utility offtake with aligned supply portfolio.',
    ],
  },
  PLI: {
    rally: [
      'Consolidated PLISB + PLIBV Asia-Pacific lubricant margin expansion.',
      'Base oil export contract pricing strength and blending optimization.',
    ],
    drawdown: [
      'Consolidated PLISB + PLIBV regional lubricant MTM repricing.',
      'Base oil feedstock lag weighing on finished lubricant spreads.',
    ],
    steady: [
      'Consolidated PLISB + PLIBV base oil and lubricants book.',
    ],
  },
  PECL: {
    rally: [
      'Olefins and polymer export pricing strength against naphtha feedstock.',
      'Regional polyethylene spread recovery on restocking demand.',
    ],
    drawdown: [
      'Naphtha feedstock spread compression on petrochemical book.',
      'Polymer contract MTM adjustment amid regional capacity restart.',
    ],
    steady: [
      'Regional olefins and polymer export pricing margin.',
    ],
  },
};

function pickRemark(entity: string, t: number, prevDelta: number, idx: number): string {
  const pool = ENTITY_REMARKS[entity];
  if (!pool) return 'No EOD P&L movement recorded.';
  const list =
    prevDelta > 0
      ? pool.rally
      : prevDelta < 0 && t > 0.42
        ? pool.drawdown
        : pool.steady;
  return list[idx % list.length];
}

// Dec 02 anchor totals (matching the exact Dec 02–04 reporting schedule)
const DEC02_ANCHORS = {
  PETCO: { total: 5_139_949_598.04, realizedShare: 0.6200 },
  PLL: { total: 1_962_871_575.30, realizedShare: 0.6200 },
  PEGT: { total: 1_747_197_612.89, realizedShare: 0.6000 },
  PLI: { total: 86_637_168.07, realizedShare: 0.6500 },
  PECL: { total: 543_290_873.98, realizedShare: 0.5800 },
};

const EXACT_DEC_SEEDS: DailySeed[] = [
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

function generateSimulatedPnlSeeds(): DailySeed[] {
  const days = getBusinessDays(2026, 7, 3, 2026, 11, 1); // 03 Aug 2026 .. 01 Dec 2026
  const n = days.length;
  const prevTotals: Record<string, number> = {};

  const simulated: DailySeed[] = days.map((day, idx) => {
    const t = n > 1 ? idx / (n - 1) : 1; // 0.0 (03 Aug) -> 1.0 (01 Dec)
    const damp = Math.sin(Math.PI * t);

    // Entity trajectory parameters tuned for realistic Aug-Dec cycles & drawdown utilization
    const petcoTotal =
      4_260_000_000 +
      885_000_000 * t +
      1_045_000_000 * gaussianBump(t, 0.43, 0.16) -
      185_000_000 * gaussianBump(t, 0.77, 0.12) +
      42_000_000 * Math.sin(idx * 0.72) * damp +
      21_000_000 * Math.cos(idx * 1.45) * damp;

    const pllTotal =
      1_565_000_000 +
      401_000_000 * t +
      525_000_000 * gaussianBump(t, 0.41, 0.15) -
      112_000_000 * gaussianBump(t, 0.74, 0.11) +
      19_000_000 * Math.sin(idx * 0.85 + 0.7) * damp +
      9_500_000 * Math.cos(idx * 1.62) * damp;

    const pegtTotal =
      1_485_000_000 +
      264_000_000 * t +
      368_000_000 * gaussianBump(t, 0.45, 0.17) -
      98_000_000 * gaussianBump(t, 0.79, 0.12) +
      14_000_000 * Math.sin(idx * 0.64 + 1.4) * damp +
      7_000_000 * Math.cos(idx * 1.31) * damp;

    const pliTotal =
      76_400_000 +
      10_280_000 * t +
      14_800_000 * gaussianBump(t, 0.39, 0.15) -
      4_900_000 * gaussianBump(t, 0.76, 0.11) +
      950_000 * Math.sin(idx * 0.91 + 0.4) * damp;

    const peclTotal =
      504_000_000 +
      39_600_000 * t +
      31_500_000 * gaussianBump(t, 0.44, 0.16) -
      8_200_000 * gaussianBump(t, 0.75, 0.11) +
      1_850_000 * Math.sin(idx * 0.78 + 2.1) * damp;

    // Gentle convergence to Dec 02 anchor right near t = 1.0 (01 Dec)
    const blend = Math.pow(t, 6);
    const rawTotals: Record<string, number> = {
      PETCO: petcoTotal * (1 - blend * 0.015) + DEC02_ANCHORS.PETCO.total * (blend * 0.015),
      PLL: pllTotal * (1 - blend * 0.015) + DEC02_ANCHORS.PLL.total * (blend * 0.015),
      PEGT: pegtTotal * (1 - blend * 0.015) + DEC02_ANCHORS.PEGT.total * (blend * 0.015),
      PLI: pliTotal * (1 - blend * 0.015) + DEC02_ANCHORS.PLI.total * (blend * 0.015),
      PECL: peclTotal * (1 - blend * 0.015) + DEC02_ANCHORS.PECL.total * (blend * 0.015),
    };

    const entities: DailySeed['entities'] = {};

    (Object.keys(DEC02_ANCHORS) as Array<keyof typeof DEC02_ANCHORS>).forEach((entity) => {
      const anchor = DEC02_ANCHORS[entity];
      const total = round2(rawTotals[entity]);
      // Realized share drifts smoothly from slightly lower early in Q3 toward Dec 02 ratio
      const share =
        anchor.realizedShare - 0.045 * (1 - t) + 0.008 * Math.sin(idx * 0.45) * (1 - t);
      const realized = round2(total * share);
      const unrealized = round2(total - realized);
      const prev = prevTotals[entity] ?? total;
      const delta = total - prev;
      prevTotals[entity] = total;

      entities[entity] = {
        realized,
        unrealized,
        remarks: pickRemark(entity, t, delta, idx),
      };
    });

    entities.PRefChem = {
      realized: 0,
      unrealized: 0,
      remarks: 'No EOD P&L movement recorded.',
    };

    return {
      dateKey: day.dateKey,
      dateLabel: day.dateLabel,
      entities,
    };
  });

  return [...simulated, ...EXACT_DEC_SEEDS];
}

const SAMPLE_SEEDS: DailySeed[] = generateSimulatedPnlSeeds();

export const DEFAULT_SAMPLE_RECORDS: PnlRecord[] = SAMPLE_SEEDS.flatMap((day) =>
  Object.entries(day.entities).flatMap(([entity, vals]) => [
    {
      id: `sample-${day.dateKey}-${entity}-realized`,
      dateKey: day.dateKey,
      dateLabel: day.dateLabel,
      entity,
      pnlToday: vals.realized,
      unit: 'USD' as const,
      status: 'Realized' as const,
      remarks: vals.remarks,
    },
    {
      id: `sample-${day.dateKey}-${entity}-unrealized`,
      dateKey: day.dateKey,
      dateLabel: day.dateLabel,
      entity,
      pnlToday: vals.unrealized,
      unit: 'USD' as const,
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
    key: 'ICE Brent (USD/bbl)',
    label: 'ICE Brent',
    unit: 'USD/bbl',
  },
  {
    key: 'AECO (USD/MMBtu)',
    label: 'AECO',
    unit: 'USD/MMBtu',
  },
  {
    key: 'JKM (USD/MMBtu)',
    label: 'JKM',
    unit: 'USD/MMBtu',
  },
  {
    key: 'USD/CAD',
    label: 'USD/CAD',
    unit: 'FX Rate',
  },
  {
    key: 'USD/MYR',
    label: 'USD/MYR',
    unit: 'FX Rate',
  },
];

function generateSimulatedFxRows(): HistoricalFxRow[] {
  const days = getBusinessDays(2026, 7, 3, 2026, 11, 4); // 03 Aug 2026 .. 04 Dec 2026
  const n = days.length;

  return days.map((day, idx) => {
    if (day.dateKey === '2026-12-02') {
      return { id: `fx-${day.dateKey}`, dateKey: day.dateKey, dateLabel: day.dateLabel, MYR: 4.44, CAD: 1.40 };
    }
    if (day.dateKey === '2026-12-03') {
      return { id: `fx-${day.dateKey}`, dateKey: day.dateKey, dateLabel: day.dateLabel, MYR: 4.46, CAD: 1.41 };
    }
    if (day.dateKey === '2026-12-04') {
      return { id: `fx-${day.dateKey}`, dateKey: day.dateKey, dateLabel: day.dateLabel, MYR: 4.45, CAD: 1.41 };
    }

    const t = n > 1 ? idx / (n - 1) : 1;
    const damp = Math.sin(Math.PI * t);

    const myr = round2(
      4.34 +
        0.11 * t +
        0.045 * gaussianBump(t, 0.58, 0.18) +
        0.025 * Math.sin(idx * 0.55) * damp
    );

    const cad = round2(
      1.37 +
        0.04 * t +
        0.018 * gaussianBump(t, 0.62, 0.2) +
        0.01 * Math.cos(idx * 0.48) * damp
    );

    return {
      id: `fx-${day.dateKey}`,
      dateKey: day.dateKey,
      dateLabel: day.dateLabel,
      MYR: myr,
      CAD: cad,
    };
  });
}

export const DEFAULT_SAMPLE_FX_ROWS: HistoricalFxRow[] = generateSimulatedFxRows();

const fxLookupByDate = new Map(DEFAULT_SAMPLE_FX_ROWS.map((r) => [r.dateKey, r]));

const EXACT_RECENT_PRICE_ROWS: SpotPriceRow[] = [
  {
    id: 'sp-2026-11-26',
    dateKey: '2026-11-26',
    dateLabel: '26 Nov',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 44.12,
      'ICE Brent (USD/bbl)': 99.45,
      'AECO (USD/MMBtu)': 2.18,
      'JKM (USD/MMBtu)': 10.185,
      'USD/CAD': fxLookupByDate.get('2026-11-26')?.CAD ?? 1.40,
      'USD/MYR': fxLookupByDate.get('2026-11-26')?.MYR ?? 4.44,
    },
  },
  {
    id: 'sp-2026-11-27',
    dateKey: '2026-11-27',
    dateLabel: '27 Nov',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 44.85,
      'ICE Brent (USD/bbl)': 100.28,
      'AECO (USD/MMBtu)': 2.24,
      'JKM (USD/MMBtu)': 10.290,
      'USD/CAD': fxLookupByDate.get('2026-11-27')?.CAD ?? 1.40,
      'USD/MYR': fxLookupByDate.get('2026-11-27')?.MYR ?? 4.44,
    },
  },
  {
    id: 'sp-2026-11-30',
    dateKey: '2026-11-30',
    dateLabel: '30 Nov',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 45.30,
      'ICE Brent (USD/bbl)': 101.10,
      'AECO (USD/MMBtu)': 2.21,
      'JKM (USD/MMBtu)': 10.365,
      'USD/CAD': fxLookupByDate.get('2026-11-30')?.CAD ?? 1.41,
      'USD/MYR': fxLookupByDate.get('2026-11-30')?.MYR ?? 4.45,
    },
  },
  {
    id: 'sp-2026-12-01',
    dateKey: '2026-12-01',
    dateLabel: '01 Dec',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 45.92,
      'ICE Brent (USD/bbl)': 101.84,
      'AECO (USD/MMBtu)': 2.29,
      'JKM (USD/MMBtu)': 10.440,
      'USD/CAD': fxLookupByDate.get('2026-12-01')?.CAD ?? 1.41,
      'USD/MYR': fxLookupByDate.get('2026-12-01')?.MYR ?? 4.45,
    },
  },
  {
    id: 'sp-2026-12-02',
    dateKey: '2026-12-02',
    dateLabel: '02 Dec',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 46.46,
      'ICE Brent (USD/bbl)': 102.51,
      'AECO (USD/MMBtu)': 2.34,
      'JKM (USD/MMBtu)': 10.505,
      'USD/CAD': 1.40,
      'USD/MYR': 4.44,
    },
  },
  {
    id: 'sp-2026-12-03',
    dateKey: '2026-12-03',
    dateLabel: '03 Dec',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 46.24,
      'ICE Brent (USD/bbl)': 101.69,
      'AECO (USD/MMBtu)': 2.31,
      'JKM (USD/MMBtu)': 10.685,
      'USD/CAD': 1.41,
      'USD/MYR': 4.46,
    },
  },
  {
    id: 'sp-2026-12-04',
    dateKey: '2026-12-04',
    dateLabel: '04 Dec',
    prices: {
      'Gasoil Brent Cracks (USD/bbl)': 46.58,
      'ICE Brent (USD/bbl)': 102.15,
      'AECO (USD/MMBtu)': 2.38,
      'JKM (USD/MMBtu)': 10.740,
      'USD/CAD': 1.41,
      'USD/MYR': 4.45,
    },
  },
];

function generateSimulatedPriceRows(): SpotPriceRow[] {
  const days = getBusinessDays(2026, 7, 3, 2026, 10, 25); // 03 Aug 2026 .. 25 Nov 2026
  const n = days.length;

  const historicalRows: SpotPriceRow[] = days.map((day, idx) => {
    const t = n > 1 ? idx / (n - 1) : 1;
    const damp = Math.sin(Math.PI * t);

    const gasoil = round2(
      38.4 +
        5.5 * t +
        3.2 * gaussianBump(t, 0.45, 0.18) -
        1.4 * gaussianBump(t, 0.78, 0.12) +
        0.55 * Math.sin(idx * 0.65) * damp
    );

    const brent = round2(
      91.8 +
        7.3 * t +
        6.8 * gaussianBump(t, 0.43, 0.17) -
        2.9 * gaussianBump(t, 0.79, 0.12) +
        0.95 * Math.sin(idx * 0.74 + 0.5) * damp
    );

    const aeco = round2(
      1.72 +
        0.44 * t +
        0.31 * gaussianBump(t, 0.48, 0.19) -
        0.14 * gaussianBump(t, 0.77, 0.13) +
        0.06 * Math.sin(idx * 0.82 + 1.1) * damp
    );

    const jkm = round3(
      8.95 +
        1.20 * t +
        0.92 * gaussianBump(t, 0.42, 0.16) -
        0.36 * gaussianBump(t, 0.76, 0.12) +
        0.11 * Math.sin(idx * 0.68 + 0.9) * damp
    );

    const fxDay = fxLookupByDate.get(day.dateKey);

    return {
      id: `sp-${day.dateKey}`,
      dateKey: day.dateKey,
      dateLabel: day.dateLabel,
      prices: {
        'Gasoil Brent Cracks (USD/bbl)': gasoil,
        'ICE Brent (USD/bbl)': brent,
        'AECO (USD/MMBtu)': aeco,
        'JKM (USD/MMBtu)': jkm,
        'USD/CAD': fxDay?.CAD ?? 1.40,
        'USD/MYR': fxDay?.MYR ?? 4.44,
      },
    };
  });

  return [...historicalRows, ...EXACT_RECENT_PRICE_ROWS];
}

export const DEFAULT_SAMPLE_PRICE_ROWS: SpotPriceRow[] = generateSimulatedPriceRows();
