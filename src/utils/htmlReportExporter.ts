import {
  CurrencyCode,
  FxRates,
  GroupLimitMode,
  HistoricalFxRow,
  PnlRecord,
  SpotPriceColumn,
  SpotPriceRow,
  StatusFilter,
} from '../types/pnl';
import {
  DEFAULT_ENTITY_MDD_LIMITS,
  DEFAULT_GERL_MYR,
  FALLBACK_ENTITY_MDD_LIMIT,
} from './pnlCalculations';

export interface InteractiveHtmlReportInput {
  records: PnlRecord[];
  priceColumns: SpotPriceColumn[];
  priceRows: SpotPriceRow[];
  historicalFxRows: HistoricalFxRow[];
  entityLimits: Record<string, number>;
  entityLimitUnits?: Record<string, CurrencyCode>;
  groupLimitMode: GroupLimitMode;
  customGroupLimit: number;
  customGroupLimitUnit?: CurrencyCode;
  gerlMyr: number;
  customRemarks: Record<string, string>;
  fxRates: FxRates;
  currency: CurrencyCode;
  statusFilter: StatusFilter;
  selectedEntity: string | null;
  chartView?: 'preservation' | 'drawdown';
  latestDateKey?: string;
}

function escapeJsonForScript(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildInteractiveHtmlDocument(
  input: InteractiveHtmlReportInput
): string {
  const payload = {
    records: input.records,
    priceColumns: input.priceColumns,
    priceRows: input.priceRows,
    historicalFxRows: input.historicalFxRows || [],
    entityLimits: input.entityLimits,
    entityLimitUnits: input.entityLimitUnits || {},
    defaultLimits: DEFAULT_ENTITY_MDD_LIMITS,
    fallbackLimit: FALLBACK_ENTITY_MDD_LIMIT,
    groupLimitMode: input.groupLimitMode,
    customGroupLimit: input.customGroupLimit,
    customGroupLimitUnit: input.customGroupLimitUnit || 'USD',
    gerlMyr: input.gerlMyr || DEFAULT_GERL_MYR,
    customRemarks: input.customRemarks || {},
    fxRates: input.fxRates,
    currency: input.currency,
    statusFilter: input.statusFilter,
    selectedEntity: input.selectedEntity,
    chartView: input.chartView || 'preservation',
    generatedAt: new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }),
  };

  const stateJson = escapeJsonForScript(payload);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>GREAT — Interactive Offline Dashboard</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #F1F5F9; color: #0F172A; font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; }
  .tabnum { font-variant-numeric: tabular-nums; }
  button, input { font-family: inherit; }

  /* Header */
  .topbar { position: sticky; top: 0; z-index: 30; background: #0F172A; color: #FFFFFF; border-bottom: 1px solid #1E293B; }
  .topbar-inner { max-width: 1400px; margin: 0 auto; padding: 12px 24px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand-logo { width: 34px; height: 34px; border-radius: 9px; background: #00A19C; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .brand-title { font-size: 16px; font-weight: 700; letter-spacing: -0.01em; line-height: 1.1; }
  .brand-sub { font-size: 11px; color: #94A3B8; margin-top: 2px; }

  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .seg-dark { display: inline-flex; align-items: center; padding: 3px; background: #1E293B; border: 1px solid #334155; border-radius: 9px; gap: 2px; }
  .seg-dark button { border: 0; background: transparent; color: #94A3B8; font-size: 12px; font-weight: 600; padding: 5px 10px; border-radius: 6px; cursor: pointer; transition: all 0.15s; }
  .seg-dark button.active { background: #00A19C; color: #FFFFFF; }
  .seg-dark button:hover:not(.active) { color: #FFFFFF; }

  .seg-light { display: inline-flex; align-items: center; padding: 3px; background: #F1F5F9; border: 1px solid #E2E8F0; border-radius: 10px; gap: 2px; }
  .seg-light button { border: 0; background: transparent; color: #64748B; font-size: 12px; font-weight: 600; padding: 5px 11px; border-radius: 7px; cursor: pointer; transition: all 0.15s; }
  .seg-light button.active { background: #FFFFFF; color: #0F172A; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08); }
  .seg-light button:hover:not(.active) { color: #0F172A; }

  .btn-reset { border: 1px solid rgba(46, 196, 182, 0.4); background: rgba(0, 161, 156, 0.15); color: #2EC4B6; font-size: 12px; font-weight: 600; padding: 6px 12px; border-radius: 8px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
  .btn-reset:hover { background: rgba(0, 161, 156, 0.28); color: #FFFFFF; }
  .meta-pill { font-size: 11px; color: #94A3B8; }

  /* Layout */
  .container { max-width: 1400px; margin: 0 auto; padding: 20px 24px 40px; display: flex; flex-direction: column; gap: 20px; }
  .card { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }

  /* KPI & Speedometer Grids */
  .kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
  .gauge-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-items: stretch; }
  @media (max-width: 1024px) { .kpi-grid, .gauge-grid { grid-template-columns: 1fr; } }

  .kpi-card { padding: 18px 20px; display: flex; flex-direction: column; justify-content: space-between; min-height: 132px; }
  .gauge-card { padding: 16px 20px; display: flex; flex-direction: column; justify-content: space-between; }
  .gauge-body { margin-top: 10px; display: flex; flex-direction: column; align-items: stretch; gap: 12px; }
  .gauge-stats { flex: 1; min-width: 0; border-top: 1px solid #F1F5F9; padding-top: 10px; display: flex; flex-direction: column; gap: 8px; font-size: 12px; }
  .gauge-stat-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .kpi-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: #64748B; }
  .kpi-title { font-weight: 600; color: #334155; }
  .kpi-val { margin-top: 10px; font-size: 24px; font-weight: 700; letter-spacing: -0.02em; color: #0F172A; }
  .kpi-sub { margin-top: 10px; font-size: 12px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

  .text-pos { color: #00A19C; }
  .text-pos-deep { color: #007A76; }
  .text-neg { color: #DC2626; }
  .text-warn { color: #D97706; }
  .text-muted { color: #94A3B8; }
  .text-slate { color: #475569; }

  .split-grid { margin-top: 10px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .split-lbl { font-size: 11px; color: #64748B; display: block; }
  .split-num { font-size: 16px; font-weight: 700; }
  .bar-track { margin-top: 12px; height: 8px; width: 100%; background: #F1F5F9; border-radius: 999px; overflow: hidden; }
  .bar-fill { height: 100%; background: #00A19C; transition: width 0.25s ease; }

  /* Remarks */
  .remark-card { padding: 14px 20px; display: flex; align-items: flex-start; gap: 14px; border-left: 4px solid #00A19C; }
  .remark-icon { width: 34px; height: 34px; border-radius: 10px; background: #E6F6F5; color: #007A76; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .remark-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748B; }
  .remark-body { margin: 4px 0 0; font-size: 14px; color: #334155; line-height: 1.5; }
  .remark-body p { margin: 0 0 4px; }
  .remark-body p:last-child { margin-bottom: 0; }
  .remark-body ul, .remark-editable ul { margin: 4px 0; padding-left: 20px; list-style-type: disc; }
  .remark-editor-box { margin-top: 8px; border: 1px solid #CBD5E1; border-radius: 10px; overflow: hidden; background: #FFFFFF; }
  .remark-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 6px 8px; background: #F8FAFC; border-bottom: 1px solid #E2E8F0; }
  .remark-toolbar button { border: 0; background: transparent; color: #475569; font-size: 11px; font-weight: 700; padding: 4px 8px; border-radius: 6px; cursor: pointer; }
  .remark-toolbar button:hover { background: #E2E8F0; color: #0F172A; }
  .remark-editable { min-height: 64px; max-height: 180px; overflow-y: auto; padding: 8px 10px; font-size: 13px; color: #1E293B; line-height: 1.5; outline: none; }

  /* Section Headers */
  .sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
  .sec-title { font-size: 14px; font-weight: 700; color: #1E293B; margin: 0; }
  .btn-light { border: 0; background: #E6F6F5; color: #007A76; font-size: 12px; font-weight: 600; padding: 6px 12px; border-radius: 8px; cursor: pointer; }
  .btn-light:hover { background: #d2efed; }

  /* Entities Grid */
  .ent-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 14px; }
  @media (max-width: 1200px) { .ent-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  @media (max-width: 640px) { .ent-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }

  .ent-card { text-align: left; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px; padding: 15px; cursor: pointer; transition: all 0.16s ease; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }
  .ent-card:hover { border-color: #00A19C; transform: translateY(-2px); }
  .ent-card.selected { background: #0F172A; color: #FFFFFF; border-color: #00A19C; box-shadow: 0 6px 18px rgba(15, 23, 42, 0.16); }
  .ent-card.dimmed { opacity: 0.62; }
  .ent-card.dimmed:hover { opacity: 1; }
  .ent-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .ent-name { font-size: 14px; font-weight: 700; color: #0F172A; }
  .ent-card.selected .ent-name { color: #2EC4B6; }
  .ent-share { font-size: 11px; color: #64748B; }
  .ent-card.selected .ent-share { color: #CBD5E1; }
  .ent-pnl { margin: 8px 0 0; font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
  .ent-delta { margin-top: 4px; font-size: 11.5px; font-weight: 600; }
  .ent-foot { margin-top: 12px; padding-top: 10px; border-top: 1px solid #F1F5F9; }
  .ent-card.selected .ent-foot { border-top-color: #1E293B; }
  .ent-mdd-row { display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 4px; color: #64748B; }
  .ent-card.selected .ent-mdd-row { color: #94A3B8; }
  .ent-bar-track { height: 6px; background: #F1F5F9; border-radius: 999px; overflow: hidden; }
  .ent-card.selected .ent-bar-track { background: #1E293B; }
  .ent-bar-fill { height: 100%; border-radius: 999px; transition: width 0.25s; }
  .ent-amt-row { display: flex; justify-content: space-between; align-items: center; gap: 4px; margin-top: 6px; font-size: 10px; color: #64748B; }
  .ent-amt-row strong { color: #334155; font-weight: 600; }
  .ent-card.selected .ent-amt-row { color: #94A3B8; }
  .ent-card.selected .ent-amt-row strong { color: #E2E8F0; }

  /* Charts */
  .chart-card { padding: 20px 22px; }
  .chart-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 14px; border-bottom: 1px solid #F1F5F9; }
  .chart-title { font-size: 16px; font-weight: 700; color: #1E293B; margin: 0; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .chart-sub { margin-top: 4px; font-size: 12px; color: #64748B; }
  .chart-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .chart-wrap { position: relative; margin-top: 14px; user-select: none; cursor: crosshair; }
  .chart-legend-row { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #64748B; padding: 0 4px; margin-bottom: 2px; }
  .chart-tooltip { position: absolute; top: 8px; z-index: 20; width: 276px; background: #0F172A; color: #FFFFFF; border: 1px solid #334155; border-radius: 12px; padding: 12px 14px; box-shadow: 0 12px 28px rgba(15, 23, 42, 0.28); pointer-events: none; font-size: 12px; display: none; }
  .tt-head { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #1E293B; padding-bottom: 7px; margin-bottom: 7px; }
  .tt-row { display: flex; justify-content: space-between; align-items: center; margin-top: 5px; }

  /* Spot Prices */
  .ticker { background: #0F172A; color: #F1F5F9; border-radius: 12px; padding: 10px 16px; margin-bottom: 14px; display: flex; align-items: center; gap: 18px; overflow-x: auto; }
  .ticker-item { display: flex; align-items: center; gap: 8px; font-size: 12px; white-space: nowrap; flex-shrink: 0; padding-left: 18px; border-left: 1px solid rgba(71, 85, 105, 0.7); }
  .ticker-item:first-of-type { padding-left: 0; border-left: 0; }

  .spot-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
  .spot-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spot-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  @media (max-width: 1120px) { .spot-grid, .spot-grid.cols-2, .spot-grid.cols-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 620px) { .spot-grid, .spot-grid.cols-2, .spot-grid.cols-3 { grid-template-columns: 1fr; } }

  .spot-card { padding: 16px; display: flex; flex-direction: column; justify-content: space-between; }
  .spot-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
  .spot-name { font-size: 12px; font-weight: 700; color: #1E293B; }
  .spot-unit { font-size: 11px; color: #94A3B8; display: block; margin-top: 1px; }
  .spot-date { font-size: 11px; color: #94A3B8; }
  .spot-price { margin-top: 8px; font-size: 24px; font-weight: 700; color: #0F172A; letter-spacing: -0.02em; }
  .spot-chg { margin-top: 4px; font-size: 12px; font-weight: 600; }
  .spot-spark { margin-top: 10px; padding-top: 8px; border-top: 1px solid #F1F5F9; }
  .spot-spark svg { width: 100%; height: 42px; overflow: visible; cursor: crosshair; display: block; }

  /* Ledger */
  .ledger-head { padding: 16px 22px; border-bottom: 1px solid #F1F5F9; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
  .search-input { width: 280px; max-width: 100%; padding: 7px 12px; font-size: 12px; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; outline: none; color: #0F172A; }
  .search-input:focus { background: #FFFFFF; border-color: #00A19C; }
  .table-wrap { overflow-x: auto; max-height: 400px; overflow-y: auto; }
  table { width: 100%; border-collapse: collapse; text-align: left; font-size: 12px; }
  thead th { position: sticky; top: 0; background: #F8FAFC; border-bottom: 1px solid #E2E8F0; color: #475569; font-weight: 600; padding: 10px 16px; white-space: nowrap; z-index: 5; }
  thead th button { border: 0; background: transparent; color: inherit; font-weight: inherit; font-size: inherit; cursor: pointer; padding: 0; display: inline-flex; align-items: center; gap: 4px; }
  thead th button:hover { color: #0F172A; }
  tbody tr { border-bottom: 1px solid #F1F5F9; }
  tbody tr:hover { background: rgba(230, 246, 245, 0.4); }
  tbody td { padding: 10px 16px; }
</style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="brand-logo" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M4 17L9 11L13 14.5L20 6" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="20" cy="6" r="2" fill="#FFFFFF"/>
          </svg>
        </div>
        <div>
          <div class="brand-title">GREAT — PETRONAS Trading</div>
          <div class="brand-sub" id="hdr-sub">Group Risk Exposure Analysis for Trading · Offline Interactive</div>
        </div>
      </div>

      <div class="controls">
        <button type="button" id="btn-group-reset" class="btn-reset" style="display:none;">↺ Group View</button>
        <div class="seg-dark" role="group" aria-label="Display Currency" id="currency-switch">
          <button type="button" data-cur="USD">USD</button>
          <button type="button" data-cur="MYR">MYR</button>
          <button type="button" data-cur="CAD">CAD</button>
        </div>
        <span class="meta-pill tabnum" id="hdr-meta"></span>
      </div>
    </div>
  </header>

  <main class="container">
    <!-- KPI Strip -->
    <section class="kpi-grid" id="kpi-strip"></section>

    <!-- Dual Risk Speedometers -->
    <section class="gauge-grid" id="gauge-strip"></section>

    <!-- Movement Remarks -->
    <section class="card remark-card" id="remark-banner"></section>

    <!-- Entities -->
    <section>
      <div class="sec-head">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <h2 class="sec-title">Entities</h2>
          <span id="gerl-pool-summary" class="tabnum" style="font-size:12px;color:#64748B;"></span>
        </div>
        <button type="button" id="btn-all-entities" class="btn-light" style="display:none;">All Entities</button>
      </div>
      <div class="ent-grid" id="entities-grid"></div>
    </section>

    <!-- Historical P&L & Drawdown Charts -->
    <section class="card chart-card">
      <div class="chart-head">
        <div>
          <h2 class="chart-title">
            <span id="chart-main-title">MDD Hard Limit &amp; Profit Preservation</span>
            <span style="color:#CBD5E1;">·</span>
            <span class="text-pos-deep" id="chart-scope-label">PETRONAS Group</span>
          </h2>
          <div class="chart-sub tabnum" id="chart-mdd-sub"></div>
        </div>
        <div class="chart-controls">
          <div class="seg-light" id="chartview-switch" role="group" aria-label="Chart View Mode">
            <button type="button" data-view="preservation">Profit Preservation</button>
            <button type="button" data-view="drawdown">Drawdown Split</button>
          </div>
          <div class="seg-light" id="status-switch" role="group" aria-label="P&L Status Filter">
            <button type="button" data-status="ALL">Total P&amp;L</button>
            <button type="button" data-status="Realized">Realized</button>
            <button type="button" data-status="Unrealized">Unrealized</button>
          </div>
          <div class="seg-light" id="ddunit-switch" role="group" aria-label="Drawdown Unit">
            <button type="button" data-unit="abs">Value</button>
            <button type="button" data-unit="pct">%</button>
          </div>
        </div>
      </div>

      <div class="chart-wrap" id="chart-container">
        <div class="chart-tooltip tabnum" id="chart-tooltip"></div>

        <div id="chart-pres-pane">
          <svg id="svg-pres" viewBox="0 0 960 344" style="width:100%;height:auto;overflow:visible;display:block;"></svg>
          <div style="margin-top:8px;padding-top:10px;border-top:1px solid #F1F5F9;display:flex;flex-wrap:wrap;justify-content:center;gap:12px 24px;font-size:12px;color:#334155;font-weight:500;">
            <span><span style="display:inline-block;width:18px;height:2.5px;background:#1D5B9B;vertical-align:middle;margin-right:7px;border-radius:2px;"></span>MTM</span>
            <span><span style="display:inline-block;width:18px;height:2px;background:#DC2626;vertical-align:middle;margin-right:7px;border-radius:2px;"></span>MDD breach point</span>
            <span><span style="display:inline-block;width:14px;height:11px;background:rgba(16,185,129,0.2);border:1px solid rgba(16,185,129,0.55);vertical-align:middle;margin-right:7px;border-radius:2px;"></span>Profit Preservation Area</span>
            <span><span style="display:inline-block;width:18px;height:2px;background:#F59E0B;vertical-align:middle;margin-right:7px;border-radius:2px;"></span>Max loss breach point</span>
          </div>
        </div>

        <div id="chart-split-pane" style="display:none;">
          <div class="chart-legend-row">
            <span style="font-weight:600;color:#64748B;">P&amp;L</span>
            <span style="display:inline-flex;gap:14px;">
              <span><span style="display:inline-block;width:12px;height:2px;background:#00A19C;vertical-align:middle;margin-right:4px;"></span>P&amp;L</span>
              <span><span style="display:inline-block;width:12px;border-top:1.5px dashed #94A3B8;vertical-align:middle;margin-right:4px;"></span>High-Water Mark</span>
            </span>
          </div>
          <svg id="svg-pnl" viewBox="0 0 960 236" style="width:100%;height:auto;overflow:visible;display:block;"></svg>

          <div class="chart-legend-row" style="margin-top:6px;">
            <span style="font-weight:600;color:#64748B;" id="dd-axis-title">Drawdown (Value)</span>
            <span id="dd-limit-legend" class="text-warn tabnum" style="font-weight:600;"></span>
          </div>
          <svg id="svg-dd" viewBox="0 0 960 148" style="width:100%;height:auto;overflow:visible;display:block;"></svg>
        </div>
      </div>
    </section>

    <!-- Spot Prices -->
    <section>
      <div class="sec-head">
        <h2 class="sec-title">Spot Prices</h2>
      </div>
      <div class="ticker" id="spot-ticker" style="display:none;"></div>
      <div class="spot-grid" id="spot-grid"></div>
    </section>

    <!-- Exchange Rates -->
    <section>
      <div class="sec-head">
        <h2 class="sec-title">Exchange Rates</h2>
      </div>
      <div class="ticker" id="fx-ticker" style="display:none;"></div>
      <div class="spot-grid cols-2" id="fx-grid"></div>
    </section>

    <!-- EOD Ledger -->
    <section class="card" style="overflow:hidden;">
      <div class="ledger-head">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <h2 class="sec-title">EOD Ledger</h2>
          <span style="color:#CBD5E1;">·</span>
          <span id="ledger-scope" class="text-pos-deep" style="font-size:12px;font-weight:600;">All Entities</span>
          <span style="color:#CBD5E1;">·</span>
          <span id="ledger-count" class="tabnum" style="font-size:12px;color:#64748B;">0 rows</span>
        </div>
        <input type="text" id="ledger-search" class="search-input" placeholder="Filter by date, entity, or remarks..." />
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th><button type="button" data-sort="date">EOD ⇅</button></th>
              <th><button type="button" data-sort="entity">Trading Entity ⇅</button></th>
              <th>Status</th>
              <th style="text-align:right;"><button type="button" data-sort="pnl" id="th-pnl-cur">P&amp;L Today (USD) ⇅</button></th>
              <th>Unit</th>
              <th>Remarks</th>
            </tr>
          </thead>
          <tbody id="ledger-tbody" class="tabnum"></tbody>
        </table>
      </div>
    </section>
  </main>

  <script id="great-state" type="application/json">${stateJson}</script>
  <script>
  (function () {
    var DATA = JSON.parse(document.getElementById('great-state').textContent);

    var state = {
      currency: DATA.currency || 'USD',
      statusFilter: DATA.statusFilter || 'ALL',
      selectedEntity: DATA.selectedEntity || null,
      chartView: DATA.chartView || 'preservation',
      drawdownUnit: 'abs',
      hoverIndex: null,
      ledgerQuery: '',
      sortField: 'date',
      sortAsc: false,
      customRemarks: DATA.customRemarks || {},
      isEditingRemark: false
    };

    var CUR_SYMBOL = { USD: '$', MYR: 'RM ', CAD: 'C$' };

    function esc(v) {
      return String(v == null ? '' : v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function fxRate(cur) {
      if (cur === 'USD') return 1;
      var r = DATA.fxRates && DATA.fxRates[cur];
      return (typeof r === 'number' && r > 0) ? r : 1;
    }

    function getSortedFxRows() {
      return (DATA.historicalFxRows || []).slice().sort(function (a, b) {
        return a.dateKey.localeCompare(b.dateKey);
      });
    }

    function getFxRateForDate(dateKey, cur) {
      if (cur === 'USD') return 1;
      var rows = getSortedFxRows();
      if (!rows.length) return fxRate(cur);
      var matched = null;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].dateKey === dateKey) {
          matched = rows[i];
          break;
        }
        if (rows[i].dateKey < dateKey) {
          matched = rows[i];
        } else {
          break;
        }
      }
      if (!matched) matched = rows[0];
      var rate = matched && matched[cur];
      return (typeof rate === 'number' && rate > 0) ? rate : fxRate(cur);
    }

    function getLatestFx(cur) {
      if (cur === 'USD') return 1;
      var rows = getSortedFxRows();
      if (!rows.length) return fxRate(cur);
      var latest = rows[rows.length - 1];
      var rate = latest && latest[cur];
      return (typeof rate === 'number' && rate > 0) ? rate : fxRate(cur);
    }

    function convertAmountForDate(amount, fromUnit, toCur, dateKey) {
      var src = fromUnit || 'USD';
      if (src === toCur) return amount;
      var fromR = src === 'USD' ? 1 : getFxRateForDate(dateKey, src);
      var toR = toCur === 'USD' ? 1 : getFxRateForDate(dateKey, toCur);
      return (amount / fromR) * toR;
    }

    function convertLatestAmount(amount, fromUnit, toCur) {
      var src = fromUnit || 'USD';
      if (src === toCur) return amount;
      var fromR = src === 'USD' ? 1 : getLatestFx(src);
      var toR = toCur === 'USD' ? 1 : getLatestFx(toCur);
      return (amount / fromR) * toR;
    }

    function fmtCur(v, compact) {
      var cur = state.currency;
      var abs = Math.abs(v);
      var sign = v < 0 ? '-' : '';
      var sym = CUR_SYMBOL[cur] || '$';
      if (compact) {
        if (abs >= 1e9) return sign + sym + (abs / 1e9).toFixed(2) + 'B';
        if (abs >= 1e6) return sign + sym + (abs / 1e6).toFixed(2) + 'M';
        if (abs >= 1e3) return sign + sym + (abs / 1e3).toFixed(1) + 'K';
      }
      return sign + sym + abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function fmtSignedCur(v, compact) {
      return (v > 0 ? '+' : '') + fmtCur(v, compact);
    }

    function fmtSignedMil(v) {
      var cur = state.currency;
      var abs = Math.abs(v);
      var sign = v > 0 ? '+' : (v < 0 ? '-' : '');
      var sym = CUR_SYMBOL[cur] || '$';
      if (abs >= 1e6) return sign + sym + (abs / 1e6).toFixed(2) + ' mil';
      return fmtSignedCur(v, true);
    }

    function fmtPct(v) {
      return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
    }

    function fmtSpot(v, dec) {
      return Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    }

    function fmtSignedSpot(v, dec) {
      return (v > 0 ? '+' : '') + fmtSpot(v, dec);
    }

    function getEntityLimit(ent) {
      if (DATA.entityLimits && DATA.entityLimits[ent] != null) return DATA.entityLimits[ent];
      if (DATA.defaultLimits && DATA.defaultLimits[ent] != null) return DATA.defaultLimits[ent];
      return DATA.fallbackLimit || 30000000;
    }

    function getEntityLimitUnit(ent) {
      return (DATA.entityLimitUnits && DATA.entityLimitUnits[ent]) ? DATA.entityLimitUnits[ent] : 'USD';
    }

    function healthStatus(pct) {
      if (pct >= 100) return 'breach';
      if (pct >= 75) return 'warning';
      return 'within';
    }

    function computeSeries(entity, statusFlt) {
      var recs = entity ? DATA.records.filter(function (r) { return r.entity === entity; }) : DATA.records;
      var map = {};
      for (var i = 0; i < recs.length; i++) {
        var r = recs[i];
        if (!map[r.dateKey]) {
          map[r.dateKey] = { dateKey: r.dateKey, dateLabel: r.dateLabel, realized: 0, unrealized: 0 };
        }
        var conv = convertAmountForDate(r.pnlToday, r.unit || 'USD', state.currency, r.dateKey);
        if (r.status === 'Realized') map[r.dateKey].realized += conv;
        else map[r.dateKey].unrealized += conv;
      }
      var keys = Object.keys(map).sort();
      var pts = [];
      var peak = -Infinity, peakKey = '', peakLbl = '';
      for (var k = 0; k < keys.length; k++) {
        var b = map[keys[k]];
        var realizedDisp = b.realized;
        var unrealizedDisp = b.unrealized;
        var val = statusFlt === 'Realized' ? realizedDisp : (statusFlt === 'Unrealized' ? unrealizedDisp : realizedDisp + unrealizedDisp);
        var prev = k > 0 ? pts[k - 1].value : null;
        var chg = prev !== null ? val - prev : 0;
        var chgPct = (prev !== null && prev !== 0) ? (chg / Math.abs(prev)) * 100 : 0;
        if (val >= peak) {
          peak = val;
          peakKey = b.dateKey;
          peakLbl = b.dateLabel;
        }
        var ddAmt = val - peak;
        var ddPct = peak !== 0 ? (ddAmt / Math.abs(peak)) * 100 : 0;
        pts.push({
          dateKey: b.dateKey,
          dateLabel: b.dateLabel,
          realized: realizedDisp,
          unrealized: unrealizedDisp,
          value: val,
          dailyChange: chg,
          dailyChangePct: chgPct,
          runningPeak: peak,
          runningPeakDateKey: peakKey,
          runningPeakDateLabel: peakLbl,
          drawdownAmount: ddAmt,
          drawdownPct: ddPct
        });
      }
      return pts;
    }

    function computeMdd(series, limit) {
      if (!series.length) {
        return {
          mddLimit: limit, maxDrawdownAmount: 0, maxDrawdownPct: 0,
          maxDrawdownDateLabel: '-', mddPeakDateLabel: '-', mddPeakValue: 0,
          currentDrawdownAmount: 0, currentDrawdownPct: 0,
          utilizationPct: 0, remainingLegroom: limit, healthStatus: 'within'
        };
      }
      var worst = series[0];
      for (var i = 1; i < series.length; i++) {
        if (series[i].drawdownAmount < worst.drawdownAmount) worst = series[i];
      }
      var latestPt = series[series.length - 1];
      var absMax = Math.abs(worst.drawdownAmount);
      var safeLim = limit > 0 ? limit : 0;
      var util = safeLim > 0 ? (absMax / safeLim) * 100 : 0;
      return {
        mddLimit: safeLim,
        maxDrawdownAmount: worst.drawdownAmount,
        maxDrawdownPct: worst.drawdownPct,
        maxDrawdownDateLabel: worst.dateLabel,
        mddPeakDateLabel: worst.runningPeakDateLabel,
        mddPeakValue: worst.runningPeak,
        currentDrawdownAmount: latestPt.drawdownAmount,
        currentDrawdownPct: latestPt.drawdownPct,
        utilizationPct: util,
        remainingLegroom: safeLim - absMax,
        healthStatus: healthStatus(util)
      };
    }

    function computeEntities(statusFlt) {
      var seen = {}, entList = [], dates = {};
      for (var i = 0; i < DATA.records.length; i++) {
        var r = DATA.records[i];
        if (!seen[r.entity]) { seen[r.entity] = true; entList.push(r.entity); }
        dates[r.dateKey] = true;
      }
      var sortedDates = Object.keys(dates).sort();
      var latestDate = sortedDates[sortedDates.length - 1] || '';
      var consLatest = 0;
      for (var j = 0; j < DATA.records.length; j++) {
        var rec = DATA.records[j];
        if (rec.dateKey === latestDate && (statusFlt === 'ALL' || rec.status === statusFlt)) {
          consLatest += convertAmountForDate(rec.pnlToday, rec.unit || 'USD', state.currency, rec.dateKey);
        }
      }
      return entList.map(function (ent) {
        var s = computeSeries(ent, statusFlt);
        var latest = s[s.length - 1] || null;
        var lim = convertLatestAmount(getEntityLimit(ent), getEntityLimitUnit(ent), state.currency);
        var mdd = computeMdd(s, lim);
        var rem = 'No remarks recorded for this EOD.';
        for (var k = 0; k < DATA.records.length; k++) {
          var x = DATA.records[k];
          if (x.entity === ent && x.dateKey === (latest ? latest.dateKey : '') && x.remarks && x.remarks.trim()) {
            rem = x.remarks;
            break;
          }
        }
        var pnl = latest ? latest.value : 0;
        return {
          entity: ent,
          latestDateLabel: latest ? latest.dateLabel : '-',
          latestPnl: pnl,
          dailyChange: latest ? latest.dailyChange : 0,
          dailyChangePct: latest ? latest.dailyChangePct : 0,
          sharePct: consLatest !== 0 ? (pnl / consLatest) * 100 : 0,
          mddLimit: lim,
          mddUtilizationPct: mdd.utilizationPct,
          healthStatus: mdd.healthStatus,
          latestRemarks: rem
        };
      }).sort(function (a, b) { return b.latestPnl - a.latestPnl; });
    }

    function formatRemarkCause(raw) {
      var c = String(raw || '').trim()
        .replace(/^(?:p&l\\s+movement\\s+is\\s+due\\s+to|movement\\s+is\\s+due\\s+to|due\\s+to)\\s+/i, '')
        .replace(/[.]+$/, '').trim();
      if (!c || c.toLowerCase().indexOf('no remarks recorded') === 0) return 'EOD mark-to-market revaluation';
      if (c.length > 1 && c[0] === c[0].toUpperCase() && c[1] === c[1].toLowerCase() && c[1] !== c[1].toUpperCase()) {
        c = c[0].toLowerCase() + c.slice(1);
      }
      return c;
    }

    function polar(cx, cy, r, pct, maxPct) {
      var clamped = Math.max(0, Math.min(maxPct || 120, pct));
      var rad = Math.PI * (1 - clamped / (maxPct || 120));
      return { x: cx + r * Math.cos(rad), y: cy - r * Math.sin(rad) };
    }

    function arcPath(cx, cy, r, sPct, ePct) {
      var p1 = polar(cx, cy, r, sPct, 120);
      var p2 = polar(cx, cy, r, ePct, 120);
      return 'M ' + p1.x.toFixed(2) + ' ' + p1.y.toFixed(2) + ' A ' + r + ' ' + r + ' 0 0 1 ' + p2.x.toFixed(2) + ' ' + p2.y.toFixed(2);
    }

    function limitName(ent) {
      return (ent && ent.toUpperCase() === 'PETCO') ? 'Max Loss' : 'MDD';
    }
    function limitFullName(ent) {
      return (ent && ent.toUpperCase() === 'PETCO') ? 'Max Loss Limit' : 'MDD Limit';
    }

    function renderSpeedometerSvg(utilizationPct, healthStatus, limitAmount) {
      var cx = 90, cy = 78, r = 56;
      var clampedPct = Math.max(0, Math.min(120, utilizationPct));
      var rad = Math.PI * (1 - clampedPct / 120);
      var tip = { x: cx + (r - 8) * Math.cos(rad), y: cy - (r - 8) * Math.sin(rad) };
      var lft = { x: cx + 3.5 * Math.cos(rad + Math.PI / 2), y: cy - 3.5 * Math.sin(rad + Math.PI / 2) };
      var rgt = { x: cx + 3.5 * Math.cos(rad - Math.PI / 2), y: cy - 3.5 * Math.sin(rad - Math.PI / 2) };
      var hex = healthStatus === 'breach' ? '#DC2626' : (healthStatus === 'warning' ? '#D97706' : '#00A19C');
      var txtHex = healthStatus === 'breach' ? '#DC2626' : (healthStatus === 'warning' ? '#D97706' : '#0F172A');
      var t75 = polar(cx, cy, r, 75, 120), t75o = polar(cx, cy, r + 6, 75, 120);
      var t100 = polar(cx, cy, r, 100, 120), t100o = polar(cx, cy, r + 6, 100, 120);

      return '<svg viewBox="0 0 180 112" style="width:178px;height:108px;display:block;margin:0 auto;overflow:visible;">' +
        '<path d="' + arcPath(cx, cy, r, 0, 75) + '" fill="none" stroke="#00A19C" stroke-width="10"/>' +
        '<path d="' + arcPath(cx, cy, r, 75, 100) + '" fill="none" stroke="#F59E0B" stroke-width="10"/>' +
        '<path d="' + arcPath(cx, cy, r, 100, 120) + '" fill="none" stroke="#DC2626" stroke-width="10"/>' +
        '<line x1="' + t75.x.toFixed(1) + '" y1="' + t75.y.toFixed(1) + '" x2="' + t75o.x.toFixed(1) + '" y2="' + t75o.y.toFixed(1) + '" stroke="#D97706" stroke-width="2"/>' +
        '<line x1="' + t100.x.toFixed(1) + '" y1="' + t100.y.toFixed(1) + '" x2="' + t100o.x.toFixed(1) + '" y2="' + t100o.y.toFixed(1) + '" stroke="#DC2626" stroke-width="2"/>' +
        '<text x="' + (cx - r - 10) + '" y="' + (cy + 3) + '" text-anchor="end" font-size="9" font-weight="600" fill="#94A3B8">0%</text>' +
        '<text x="' + (t75o.x + 2).toFixed(1) + '" y="' + (t75o.y - 3).toFixed(1) + '" text-anchor="start" font-size="9" font-weight="700" fill="#D97706">75%</text>' +
        '<text x="' + (t100o.x + 4).toFixed(1) + '" y="' + (t100o.y + 1).toFixed(1) + '" text-anchor="start" font-size="9" font-weight="700" fill="#DC2626">100%</text>' +
        '<polygon points="' + lft.x.toFixed(1) + ',' + lft.y.toFixed(1) + ' ' + rgt.x.toFixed(1) + ',' + rgt.y.toFixed(1) + ' ' + tip.x.toFixed(1) + ',' + tip.y.toFixed(1) + '" fill="' + hex + '"/>' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="5" fill="#FFFFFF" stroke="' + hex + '" stroke-width="2.5"/>' +
        '<text x="' + cx + '" y="99" text-anchor="middle" font-size="16" font-weight="700" fill="' + txtHex + '">' + utilizationPct.toFixed(1) + '% <tspan font-size="11" font-weight="500" fill="#64748B">/ ' + esc(fmtCur(limitAmount, true)) + '</tspan></text>' +
      '</svg>';
    }

    var activeChartGeom = null;

    function renderCharts(series, mddLimit, mddMetrics) {
      var W = 960, PRES_H = 344, PH = 236, DH = 148, PL = 76, PR = 24, PT = 28, PB = 30, SPT = 24, SPB = 24, DPT = 14, DPB = 30;
      var pW = W - PL - PR, presH = PRES_H - PT - PB, pH = PH - SPT - SPB, dH = DH - DPT - DPB;
      var isPres = state.chartView === 'preservation';

      document.getElementById('chart-main-title').textContent = isPres
        ? 'MDD Hard Limit & Profit Preservation'
        : 'Historical P&L & Drawdown';
      document.getElementById('chart-scope-label').textContent = state.selectedEntity || 'PETRONAS Group';
      document.getElementById('chart-pres-pane').style.display = isPres ? 'block' : 'none';
      document.getElementById('chart-split-pane').style.display = isPres ? 'none' : 'block';
      document.getElementById('ddunit-switch').style.display = isPres ? 'none' : 'inline-flex';
      document.getElementById('dd-axis-title').textContent = 'Drawdown (' + (state.drawdownUnit === 'pct' ? '%' : 'Value') + ')';
      document.getElementById('dd-limit-legend').textContent =
        (state.drawdownUnit === 'abs' && mddLimit > 0) ? ('-- ' + limitFullName(state.selectedEntity) + ' (-' + fmtCur(mddLimit, true) + ')') : '';

      var ddSubEl = document.getElementById('chart-mdd-sub');
      if (!series.length) {
        ddSubEl.textContent = '';
        document.getElementById('svg-pres').innerHTML = '';
        document.getElementById('svg-pnl').innerHTML = '';
        document.getElementById('svg-dd').innerHTML = '';
        activeChartGeom = null;
        return;
      }

      var worstIdx = 0;
      var bestIdx = 0;
      for (var i = 1; i < series.length; i++) {
        if (series[i].drawdownAmount < series[worstIdx].drawdownAmount) worstIdx = i;
        if (series[i].value >= series[bestIdx].value) bestIdx = i;
      }
      var worst = series[worstIdx];
      var peakIdx = -1;
      for (var j = 0; j < series.length; j++) {
        if (series[j].dateKey === worst.runningPeakDateKey) { peakIdx = j; break; }
      }
      if (peakIdx < 0) peakIdx = worstIdx;

      ddSubEl.innerHTML =
        'Peak before MDD: <strong style="color:#0F172A;">' + esc(worst.runningPeakDateLabel) + '</strong> (' + esc(fmtCur(worst.runningPeak, true)) + ') &nbsp;·&nbsp; ' +
        'MDD Reached: <strong style="color:#DC2626;">' + esc(worst.dateLabel) + '</strong> (' + esc(fmtCur(worst.drawdownAmount, true)) + ' / ' + worst.drawdownPct.toFixed(2) + '%)';

      function gx(idx) { return series.length === 1 ? PL + pW / 2 : PL + (idx / (series.length - 1)) * pW; }

      if (isPres) {
        var safeLim = Math.max(0, mddLimit);
        var minP = Infinity, maxP = -Infinity;
        for (var k = 0; k < series.length; k++) {
          var brVal = series[k].runningPeak - safeLim;
          minP = Math.min(minP, series[k].value, brVal);
          maxP = Math.max(maxP, series[k].value, series[k].runningPeak);
        }
        var spanP = (maxP - minP) || Math.abs(maxP) * 0.1 || 1000000;
        var maxLossVal = -safeLim;
        var includeMaxLoss = safeLim > 0 && (minP - maxLossVal <= spanP * 0.85);
        if (includeMaxLoss) minP = Math.min(minP, maxLossVal);
        if (minP === maxP) {
          var padS = Math.abs(minP) * 0.08 || 1000000;
          minP -= padS; maxP += padS;
        } else {
          var padT = (maxP - minP) * 0.14;
          var padB = (maxP - minP) * (includeMaxLoss ? 0.1 : 0.15);
          minP -= padB; maxP += padT;
        }
        function gpy(v) { return PT + presH - ((v - minP) / (maxP - minP)) * presH; }

        var pPts = series.map(function (d, idx) {
          var bl = d.runningPeak - safeLim;
          return {
            x: gx(idx),
            y: gpy(d.value),
            peakY: gpy(d.runningPeak),
            breachY: gpy(bl),
            breachLevel: bl,
            buffer: d.value - bl,
            isBreached: safeLim > 0 && d.value < bl,
            data: d
          };
        });

        var mtmD = pPts.map(function (p, idx) { return (idx ? 'L' : 'M') + ' ' + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
        var brD = pPts.map(function (p, idx) { return (idx ? 'L' : 'M') + ' ' + p.x.toFixed(1) + ' ' + p.breachY.toFixed(1); }).join(' ');
        var pkD = pPts.map(function (p, idx) { return (idx ? 'L' : 'M') + ' ' + p.x.toFixed(1) + ' ' + p.peakY.toFixed(1); }).join(' ');
        var areaUpper = pPts.map(function (p, idx) { return (idx ? 'L' : 'M') + ' ' + p.x.toFixed(1) + ' ' + p.peakY.toFixed(1); }).join(' ');
        var areaLower = pPts.slice().reverse().map(function (p) { return 'L ' + p.x.toFixed(1) + ' ' + p.breachY.toFixed(1); }).join(' ');
        var presAreaD = pPts.length > 1 ? (areaUpper + ' ' + areaLower + ' Z') : '';

        var pSvg = '<defs><linearGradient id="offPresGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#10B981" stop-opacity="0.22"/><stop offset="100%" stop-color="#00A19C" stop-opacity="0.11"/></linearGradient>' +
          '<marker id="offMddArrow" markerWidth="7" markerHeight="7" refX="3.5" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 z" fill="#991B1B"/></marker></defs>';
        [0, 0.25, 0.5, 0.75, 1].forEach(function (t) {
          var v = minP + t * (maxP - minP);
          var y = gpy(v);
          pSvg += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="#E2E8F0" stroke-width="1"/>';
          pSvg += '<text x="' + (PL - 10) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#64748B" class="tabnum">' + esc(fmtCur(v, true)) + '</text>';
        });
        if (presAreaD) pSvg += '<path d="' + presAreaD + '" fill="url(#offPresGrad)"/>';
        pSvg += '<path d="' + pkD + '" fill="none" stroke="#10B981" stroke-opacity="0.45" stroke-width="1.25"/>';
        if (safeLim > 0) {
          if (includeMaxLoss) {
            var mlY = gpy(maxLossVal);
            pSvg += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + mlY.toFixed(1) + '" y2="' + mlY.toFixed(1) + '" stroke="#F59E0B" stroke-width="1.75"/>';
          } else {
            pSvg += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + (PT + presH).toFixed(1) + '" y2="' + (PT + presH).toFixed(1) + '" stroke="#F59E0B" stroke-width="1.5" stroke-dasharray="6 4"/>';
            pSvg += '<text x="' + (W - PR) + '" y="' + (PT + presH - 6).toFixed(1) + '" text-anchor="end" font-size="10.5" font-weight="600" fill="#B45309">Max loss breach point: ' + esc(fmtCur(maxLossVal, true)) + '</text>';
          }
        }
        pSvg += '<path d="' + brD + '" fill="none" stroke="#DC2626" stroke-width="2" stroke-linejoin="round"/>';
        pSvg += '<path d="' + mtmD + '" fill="none" stroke="#1D5B9B" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';

        var bp = pPts[bestIdx];
        if (bp) {
          if (safeLim > 0 && bp.breachY - bp.peakY > 18) {
            var aAnchor = bp.x > W - 170 ? 'end' : 'start';
            var aX = bp.x > W - 170 ? bp.x - 8 : bp.x + 8;
            pSvg += '<line x1="' + bp.x.toFixed(1) + '" x2="' + bp.x.toFixed(1) + '" y1="' + (bp.peakY + 6).toFixed(1) + '" y2="' + (bp.breachY - 5).toFixed(1) + '" stroke="#991B1B" stroke-width="1.6" marker-end="url(#offMddArrow)"/>';
            pSvg += '<text x="' + aX.toFixed(1) + '" y="' + (((bp.peakY + bp.breachY) / 2) + 4).toFixed(1) + '" text-anchor="' + aAnchor + '" font-size="11" font-weight="600" fill="#7F1D1D" style="paint-order:stroke;stroke:#FFFFFF;stroke-width:4px;">' + esc(limitFullName(state.selectedEntity)) + ': ' + esc(fmtCur(safeLim, true)) + '</text>';
          }
          var pAnchor = bp.x > W - 130 ? 'end' : (bp.x < PL + 80 ? 'start' : 'middle');
          pSvg += '<circle cx="' + bp.x.toFixed(1) + '" cy="' + bp.y.toFixed(1) + '" r="5" fill="#16A34A" stroke="#FFFFFF" stroke-width="2"/>';
          pSvg += '<text x="' + bp.x.toFixed(1) + '" y="' + Math.max(14, bp.y - 10).toFixed(1) + '" text-anchor="' + pAnchor + '" font-size="11" font-weight="700" fill="#0F172A" style="paint-order:stroke;stroke:#FFFFFF;stroke-width:4px;">' + esc(fmtCur(bp.data.value, true)) + ' (' + esc(bp.data.dateLabel) + ')</text>';
        }

        var maxLblP = Math.min(7, series.length);
        var xSetP = {};
        for (var mp = 0; mp < maxLblP; mp++) {
          var lip = series.length <= maxLblP ? mp : Math.round((mp / (maxLblP - 1)) * (series.length - 1));
          if (!xSetP[lip]) {
            xSetP[lip] = true;
            pSvg += '<text x="' + pPts[lip].x.toFixed(1) + '" y="' + (PRES_H - 8) + '" text-anchor="middle" font-size="11" fill="#64748B">' + esc(pPts[lip].data.dateLabel) + '</text>';
          }
        }
        pSvg += '<g id="pres-hover-layer"></g>';
        document.getElementById('svg-pres').innerHTML = pSvg;
        activeChartGeom = { mode: 'preservation', pts: pPts, W: W, PL: PL, PR: PR, pW: pW, PT: PT, presH: presH };
        updateChartHover();
        return;
      }

      var minV = Infinity, maxV = -Infinity;
      for (var a = 0; a < series.length; a++) {
        minV = Math.min(minV, series[a].value, series[a].runningPeak);
        maxV = Math.max(maxV, series[a].value, series[a].runningPeak);
      }
      if (minV === maxV) {
        var pad0 = Math.abs(minV) * 0.05 || 1000;
        minV -= pad0; maxV += pad0;
      } else {
        var pad = (maxV - minV) * 0.16;
        minV -= pad; maxV += pad;
      }

      var minObsDd = 0;
      for (var b = 0; b < series.length; b++) {
        var ddv = state.drawdownUnit === 'pct' ? series[b].drawdownPct : series[b].drawdownAmount;
        if (ddv < minObsDd) minObsDd = ddv;
      }
      var ddTarget = (state.drawdownUnit === 'abs' && mddLimit > 0) ? Math.min(minObsDd, -mddLimit) : minObsDd;
      var ddFloor = ddTarget === 0 ? (state.drawdownUnit === 'pct' ? -1 : -1000000) : ddTarget * 1.15;

      function gy(v) { return SPT + pH - ((v - minV) / (maxV - minV)) * pH; }
      function gdy(v) { return DPT + (Math.min(0, v) / ddFloor) * dH; }

      var pts = series.map(function (d, idx) {
        return {
          x: gx(idx),
          y: gy(d.value),
          peakY: gy(d.runningPeak),
          ddY: gdy(state.drawdownUnit === 'pct' ? d.drawdownPct : d.drawdownAmount),
          data: d
        };
      });

      var lineD = pts.map(function (p, i) { return (i ? 'L' : 'M') + ' ' + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
      var peakD = pts.map(function (p, i) { return (i ? 'L' : 'M') + ' ' + p.x.toFixed(1) + ' ' + p.peakY.toFixed(1); }).join(' ');
      var areaD = lineD + ' L ' + pts[pts.length - 1].x.toFixed(1) + ' ' + (SPT + pH) + ' L ' + pts[0].x.toFixed(1) + ' ' + (SPT + pH) + ' Z';
      var ddLineD = pts.map(function (p, i) { return (i ? 'L' : 'M') + ' ' + p.x.toFixed(1) + ' ' + p.ddY.toFixed(1); }).join(' ');
      var ddAreaD = 'M ' + pts[0].x.toFixed(1) + ' ' + DPT + ' ' + pts.map(function (p) { return 'L ' + p.x.toFixed(1) + ' ' + p.ddY.toFixed(1); }).join(' ') + ' L ' + pts[pts.length - 1].x.toFixed(1) + ' ' + DPT + ' Z';

      var pnlSvg = '<defs><linearGradient id="offPnlGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#00A19C" stop-opacity="0.24"/><stop offset="100%" stop-color="#00A19C" stop-opacity="0.01"/></linearGradient></defs>';
      [0, 0.33, 0.66, 1].forEach(function (t) {
        var v = minV + t * (maxV - minV);
        var y = gy(v);
        pnlSvg += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="#E2E8F0" stroke-width="1"/>';
        pnlSvg += '<text x="' + (PL - 10) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#64748B" class="tabnum">' + esc(fmtCur(v, true)) + '</text>';
      });
      pnlSvg += '<path d="' + peakD + '" fill="none" stroke="#94A3B8" stroke-width="1.25" stroke-dasharray="4 4"/>';
      pnlSvg += '<path d="' + areaD + '" fill="url(#offPnlGrad)"/>';
      pnlSvg += '<path d="' + lineD + '" fill="none" stroke="#00A19C" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';

      if (worst.drawdownAmount < 0) {
        var pp = pts[peakIdx];
        var anchor = pp.x > W - 120 ? 'end' : (pp.x < PL + 70 ? 'start' : 'middle');
        pnlSvg += '<circle cx="' + pp.x.toFixed(1) + '" cy="' + pp.y.toFixed(1) + '" r="4.5" fill="#0F172A" stroke="#FFFFFF" stroke-width="2"/>';
        pnlSvg += '<text x="' + pp.x.toFixed(1) + '" y="' + Math.max(12, pp.y - 10).toFixed(1) + '" text-anchor="' + anchor + '" font-size="11" font-weight="600" fill="#1E293B">Peak: ' + esc(pp.data.dateLabel) + '</text>';
      }
      pnlSvg += '<g id="pnl-hover-layer"></g>';
      document.getElementById('svg-pnl').innerHTML = pnlSvg;

      var ddSvg = '<defs><linearGradient id="offDdGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#DC2626" stop-opacity="0.06"/><stop offset="100%" stop-color="#DC2626" stop-opacity="0.26"/></linearGradient></defs>';
      [0, 0.5, 1].forEach(function (t) {
        var v = t * ddFloor;
        var y = gdy(v);
        var lbl = v === 0 ? '0' : (state.drawdownUnit === 'pct' ? v.toFixed(2) + '%' : fmtCur(v, true));
        ddSvg += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="' + (v === 0 ? '#CBD5E1' : '#F1F5F9') + '" stroke-width="1"/>';
        ddSvg += '<text x="' + (PL - 10) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#64748B" class="tabnum">' + esc(lbl) + '</text>';
      });
      if (state.drawdownUnit === 'abs' && mddLimit > 0) {
        var limY = gdy(-mddLimit);
        ddSvg += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + limY.toFixed(1) + '" y2="' + limY.toFixed(1) + '" stroke="#D97706" stroke-width="1.5" stroke-dasharray="5 4"/>';
      }
      ddSvg += '<path d="' + ddAreaD + '" fill="url(#offDdGrad)"/>';
      ddSvg += '<path d="' + ddLineD + '" fill="none" stroke="#DC2626" stroke-width="1.75" stroke-linejoin="round"/>';
      if (worst.drawdownAmount < 0) {
        var tp = pts[worstIdx];
        var tAnchor = tp.x > W - 120 ? 'end' : (tp.x < PL + 70 ? 'start' : 'middle');
        ddSvg += '<circle cx="' + tp.x.toFixed(1) + '" cy="' + tp.ddY.toFixed(1) + '" r="4.5" fill="#DC2626" stroke="#FFFFFF" stroke-width="2"/>';
        ddSvg += '<text x="' + tp.x.toFixed(1) + '" y="' + Math.min(DH - 18, tp.ddY + 15).toFixed(1) + '" text-anchor="' + tAnchor + '" font-size="11" font-weight="600" fill="#DC2626">MDD: ' + esc(tp.data.dateLabel) + '</text>';
      }
      var maxLbl = Math.min(7, series.length);
      var xSet = {};
      for (var m = 0; m < maxLbl; m++) {
        var li = series.length <= maxLbl ? m : Math.round((m / (maxLbl - 1)) * (series.length - 1));
        if (!xSet[li]) {
          xSet[li] = true;
          ddSvg += '<text x="' + pts[li].x.toFixed(1) + '" y="' + (DH - 4) + '" text-anchor="middle" font-size="11" fill="#64748B">' + esc(pts[li].data.dateLabel) + '</text>';
        }
      }
      ddSvg += '<g id="dd-hover-layer"></g>';
      document.getElementById('svg-dd').innerHTML = ddSvg;

      activeChartGeom = { mode: 'drawdown', pts: pts, W: W, PL: PL, PR: PR, pW: pW, PH: PH, PT: SPT, DH: DH };
      updateChartHover();
    }

    function updateChartHover() {
      var tt = document.getElementById('chart-tooltip');
      var presLayer = document.getElementById('pres-hover-layer');
      var pnlLayer = document.getElementById('pnl-hover-layer');
      var ddLayer = document.getElementById('dd-hover-layer');
      if (!activeChartGeom || state.hoverIndex === null || !activeChartGeom.pts[state.hoverIndex]) {
        tt.style.display = 'none';
        if (presLayer) presLayer.innerHTML = '';
        if (pnlLayer) pnlLayer.innerHTML = '';
        if (ddLayer) ddLayer.innerHTML = '';
        return;
      }
      var g = activeChartGeom;
      var pt = g.pts[state.hoverIndex];
      var d = pt.data;

      if (g.mode === 'preservation' && presLayer) {
        presLayer.innerHTML =
          '<line x1="' + pt.x.toFixed(1) + '" x2="' + pt.x.toFixed(1) + '" y1="' + g.PT + '" y2="' + (g.PT + g.presH) + '" stroke="#007A76" stroke-width="1" stroke-dasharray="3 3"/>' +
          '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.breachY.toFixed(1) + '" r="4" fill="#FFFFFF" stroke="#DC2626" stroke-width="2"/>' +
          '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="5.5" fill="#FFFFFF" stroke="#1D5B9B" stroke-width="2.5"/>';
      } else {
        if (pnlLayer) {
          pnlLayer.innerHTML =
            '<line x1="' + pt.x.toFixed(1) + '" x2="' + pt.x.toFixed(1) + '" y1="' + g.PT + '" y2="' + g.PH + '" stroke="#007A76" stroke-width="1" stroke-dasharray="3 3"/>' +
            '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="5.5" fill="#FFFFFF" stroke="#00A19C" stroke-width="2.5"/>';
        }
        if (ddLayer) {
          ddLayer.innerHTML =
            '<line x1="' + pt.x.toFixed(1) + '" x2="' + pt.x.toFixed(1) + '" y1="0" y2="' + (g.DH - 24) + '" stroke="#007A76" stroke-width="1" stroke-dasharray="3 3"/>' +
            '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.ddY.toFixed(1) + '" r="4.5" fill="#FFFFFF" stroke="#DC2626" stroke-width="2"/>';
        }
      }

      var statusLbl = g.mode === 'preservation'
        ? ('MTM (' + (state.statusFilter === 'ALL' ? 'Total P&amp;L' : esc(state.statusFilter)) + ')')
        : (state.statusFilter === 'ALL' ? 'Total P&amp;L' : esc(state.statusFilter + ' P&L'));
      var chgColor = d.dailyChange >= 0 ? '#2EC4B6' : '#F87171';
      var ddColor = d.drawdownAmount < 0 ? '#F87171' : '#CBD5E1';
      var presRows = g.mode === 'preservation'
        ? '<div class="tt-row" style="padding-top:6px;margin-top:7px;border-top:1px solid #1E293B;"><span style="color:#CBD5E1;">High-Water Mark</span><span style="font-weight:600;color:#6EE7B7;">' + esc(fmtCur(d.runningPeak, true)) + '</span></div>' +
          '<div class="tt-row"><span style="color:#CBD5E1;">MDD breach point</span><span style="font-weight:600;color:#F87171;">' + esc(fmtCur(pt.breachLevel, true)) + '</span></div>' +
          '<div class="tt-row"><span style="color:#CBD5E1;">Buffer to Breach</span><span style="font-weight:700;color:' + (pt.isBreached ? '#F87171' : '#2EC4B6') + ';">' + esc(fmtCur(pt.buffer, true)) + (pt.isBreached ? ' (BREACH)' : '') + '</span></div>'
        : '';

      tt.innerHTML =
        '<div class="tt-head"><span style="font-weight:700;color:#2EC4B6;">EOD ' + esc(d.dateLabel) + '</span><span style="font-size:11px;color:#CBD5E1;">' + esc(state.selectedEntity || 'PETRONAS Group') + '</span></div>' +
        '<div class="tt-row"><span style="color:#CBD5E1;">' + statusLbl + '</span><strong style="color:#FFFFFF;">' + esc(fmtCur(d.value, false)) + '</strong></div>' +
        (state.statusFilter === 'ALL'
          ? '<div class="tt-row" style="font-size:11px;color:#94A3B8;"><span>R: ' + esc(fmtCur(d.realized, true)) + '</span><span>U: ' + esc(fmtCur(d.unrealized, true)) + '</span></div>'
          : '') +
        presRows +
        '<div class="tt-row" style="padding-top:6px;margin-top:7px;border-top:1px solid #1E293B;"><span style="color:#CBD5E1;">DoD Change</span><span style="font-weight:600;color:' + chgColor + ';">' + esc(fmtSignedCur(d.dailyChange, true)) + ' (' + esc(fmtPct(d.dailyChangePct)) + ')</span></div>' +
        '<div class="tt-row"><span style="color:#CBD5E1;">Drawdown (vs ' + esc(d.runningPeakDateLabel) + ')</span><span style="font-weight:600;color:' + ddColor + ';">' + esc(fmtCur(d.drawdownAmount, true)) + ' (' + d.drawdownPct.toFixed(2) + '%)</span></div>';

      if (pt.x > g.W * 0.62) {
        tt.style.left = 'auto';
        tt.style.right = (((g.W - pt.x) / g.W) * 100).toFixed(2) + '%';
        tt.style.marginRight = '12px';
        tt.style.marginLeft = '0';
      } else {
        tt.style.right = 'auto';
        tt.style.left = ((pt.x / g.W) * 100).toFixed(2) + '%';
        tt.style.marginLeft = '12px';
        tt.style.marginRight = '0';
      }
      tt.style.display = 'block';
    }

    function isFxCol(col) {
      var unitL = String((col && col.unit) || '').trim().toLowerCase();
      if (unitL === 'fx rate' || unitL === 'fx') return true;
      var k = String((col && col.key) || '').trim();
      var l = String((col && col.label) || '').trim();
      if (/^[A-Z]{3}\s*\/\s*[A-Z]{3}$/i.test(k) || /^[A-Z]{3}\s*\/\s*[A-Z]{3}$/i.test(l)) return true;
      var nk = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      return nk === 'usdmyr' || nk === 'usdcad' || nk === 'myrusd' || nk === 'cadusd';
    }

    function computeSpotSummariesFrom(rowsInput, colsInput) {
      var rows = (rowsInput || []).slice().sort(function (a, b) { return a.dateKey.localeCompare(b.dateKey); });
      var cols = colsInput || [];
      var out = [];
      for (var c = 0; c < cols.length; c++) {
        var col = cols[c];
        var hist = [];
        for (var r = 0; r < rows.length; r++) {
          var v = rows[r].prices ? rows[r].prices[col.key] : null;
          if (v !== null && v !== undefined && isFinite(v)) {
            hist.push({ dateKey: rows[r].dateKey, dateLabel: rows[r].dateLabel, price: v });
          }
        }
        if (!hist.length) continue;
        var lat = hist[hist.length - 1];
        var prv = hist.length >= 2 ? hist[hist.length - 2] : null;
        var chg = prv ? lat.price - prv.price : 0;
        var chgPct = (prv && prv.price !== 0) ? (chg / Math.abs(prv.price)) * 100 : 0;
        var dec = 2;
        for (var h = 0; h < hist.length; h++) {
          var s = String(hist[h].price);
          var di = s.indexOf('.');
          if (di !== -1 && s.slice(di + 1).replace(/0+$/, '').length >= 3) { dec = 3; break; }
        }
        out.push({
          key: col.key, label: col.label, unit: col.unit,
          latestDateLabel: lat.dateLabel, latestPrice: lat.price,
          previousPrice: prv ? prv.price : null, change: chg, changePct: chgPct,
          decimals: dec, history: hist
        });
      }
      return out;
    }

    function buildFallbackFxSummaries() {
      var fxCols = [
        { key: 'USD/CAD', label: 'USD/CAD', unit: 'FX Rate' },
        { key: 'USD/MYR', label: 'USD/MYR', unit: 'FX Rate' }
      ];
      var fxRows = DATA.historicalFxRows || [];
      if (fxRows.length > 0) {
        var rows = fxRows.map(function (r) {
          return { dateKey: r.dateKey, dateLabel: r.dateLabel, prices: { 'USD/CAD': r.CAD, 'USD/MYR': r.MYR } };
        });
        return computeSpotSummariesFrom(rows, fxCols);
      }
      return computeSpotSummariesFrom([{
        dateKey: 'latest',
        dateLabel: 'Latest',
        prices: {
          'USD/CAD': (DATA.fxRates && DATA.fxRates.CAD) || 1.41,
          'USD/MYR': (DATA.fxRates && DATA.fxRates.MYR) || 4.45
        }
      }], fxCols);
    }

    function renderMarketGroup(spots, tickerId, gridId, badgeText, emptyMsg, gradPrefix) {
      var ticker = document.getElementById(tickerId);
      var grid = document.getElementById(gridId);
      grid.classList.remove('cols-2', 'cols-3');
      if (spots.length <= 2) grid.classList.add('cols-2');
      else if (spots.length === 3 || spots.length === 5 || spots.length === 6) grid.classList.add('cols-3');

      if (!spots.length) {
        ticker.style.display = 'none';
        grid.innerHTML = '<div class="card" style="grid-column:1/-1;padding:24px;text-align:center;color:#64748B;font-size:12px;">' + esc(emptyMsg) + '</div>';
        return;
      }

      ticker.style.display = 'flex';
      ticker.innerHTML = '<span style="font-size:11px;font-weight:700;color:#2EC4B6;flex-shrink:0;">' + esc(badgeText) + '</span>' +
        spots.map(function (sp) {
          var up = sp.change >= 0;
          return '<div class="ticker-item tabnum">' +
            '<span style="color:#CBD5E1;font-weight:500;">' + esc(sp.label) + '</span>' +
            '<strong style="color:#FFFFFF;">' + esc(fmtSpot(sp.latestPrice, sp.decimals)) + '</strong>' +
            (sp.previousPrice !== null ? '<span style="font-weight:600;color:' + (up ? '#2EC4B6' : '#F87171') + ';">' + esc(fmtSignedSpot(sp.change, sp.decimals)) + ' (' + esc(fmtPct(sp.changePct)) + ')</span>' : '') +
          '</div>';
        }).join('');

      grid.innerHTML = spots.map(function (sp, idx) {
        var up = sp.change >= 0;
        var stroke = up ? '#00A19C' : '#DC2626';
        var gid = gradPrefix + '-' + idx;

        return '<div class="card spot-card" data-spot-idx="' + idx + '">' +
          '<div>' +
            '<div class="spot-top">' +
              '<div><div class="spot-name">' + esc(sp.label) + '</div><span class="spot-unit">' + esc(sp.unit) + '</span></div>' +
              '<span class="spot-date tabnum" data-role="sp-date">' + esc(sp.latestDateLabel) + '</span>' +
            '</div>' +
            '<div class="spot-price tabnum" data-role="sp-price">' + esc(fmtSpot(sp.latestPrice, sp.decimals)) + '</div>' +
            '<div class="spot-chg tabnum ' + (up ? 'text-pos' : 'text-neg') + '">' +
              (sp.previousPrice !== null ? esc(fmtSignedSpot(sp.change, sp.decimals) + ' (' + fmtPct(sp.changePct) + ')') : '<span class="text-muted">—</span>') +
            '</div>' +
          '</div>' +
          '<div class="spot-spark">' +
            '<svg viewBox="0 0 220 40" data-spot-svg="' + idx + '">' +
              '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + stroke + '" stop-opacity="0.18"/><stop offset="100%" stop-color="' + stroke + '" stop-opacity="0.01"/></linearGradient></defs>' +
              '<path data-role="sp-area" fill="url(#' + gid + ')"/>' +
              '<path data-role="sp-line" fill="none" stroke="' + stroke + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
              '<line data-role="sp-guide" x1="0" x2="0" y1="0" y2="40" stroke="#94A3B8" stroke-width="1" stroke-dasharray="2 2" style="display:none;"/>' +
              '<circle data-role="sp-dot" cx="0" cy="0" r="3.5" fill="#FFFFFF" stroke="' + stroke + '" stroke-width="2"/>' +
            '</svg>' +
          '</div>' +
        '</div>';
      }).join('');

      var svgs = grid.querySelectorAll('svg[data-spot-svg]');
      svgs.forEach(function (svg) {
        var sIdx = Number(svg.getAttribute('data-spot-svg'));
        var sp = spots[sIdx];
        var card = svg.closest('.spot-card');
        var priceEl = card.querySelector('[data-role="sp-price"]');
        var dateEl = card.querySelector('[data-role="sp-date"]');
        var areaEl = svg.querySelector('[data-role="sp-area"]');
        var lineEl = svg.querySelector('[data-role="sp-line"]');
        var guideEl = svg.querySelector('[data-role="sp-guide"]');
        var dot = svg.querySelector('[data-role="sp-dot"]');
        var prices = sp.history.map(function (x) { return x.price; });
        var minP = Math.min.apply(null, prices), maxP = Math.max.apply(null, prices), span = (maxP - minP) || 1;
        var px = 5, py = 6, h = 40;
        var currentW = 220;
        var activeIdx = sp.history.length - 1;

        function redrawSpark() {
          var rectW = Math.round(svg.getBoundingClientRect().width);
          currentW = rectW > 40 ? rectW : 220;
          svg.setAttribute('viewBox', '0 0 ' + currentW + ' ' + h);
          var innerW = Math.max(1, currentW - px * 2);
          var pts = sp.history.map(function (x, i) {
            var sx = sp.history.length === 1 ? currentW / 2 : px + (i / (sp.history.length - 1)) * innerW;
            var sy = py + (1 - (x.price - minP) / span) * (h - py * 2);
            return { x: sx, y: sy };
          });
          var ld = pts.map(function (p, i) { return (i ? 'L' : 'M') + ' ' + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
          var ad = ld + ' L ' + pts[pts.length - 1].x.toFixed(1) + ' ' + h + ' L ' + pts[0].x.toFixed(1) + ' ' + h + ' Z';
          lineEl.setAttribute('d', ld);
          areaEl.setAttribute('d', ad);
          setIdx(activeIdx, false);
        }

        function setIdx(i, showGuide) {
          activeIdx = Math.max(0, Math.min(sp.history.length - 1, i));
          var pt = sp.history[activeIdx];
          var innerW = Math.max(1, currentW - px * 2);
          var sx = sp.history.length === 1 ? currentW / 2 : px + (activeIdx / (sp.history.length - 1)) * innerW;
          var sy = py + (1 - (pt.price - minP) / span) * (h - py * 2);
          priceEl.textContent = fmtSpot(pt.price, sp.decimals);
          dateEl.textContent = pt.dateLabel;
          dot.setAttribute('cx', sx.toFixed(1));
          dot.setAttribute('cy', sy.toFixed(1));
          if (showGuide) {
            guideEl.setAttribute('x1', sx.toFixed(1));
            guideEl.setAttribute('x2', sx.toFixed(1));
            guideEl.style.display = 'inline';
          } else {
            guideEl.style.display = 'none';
          }
        }

        redrawSpark();
        svg.addEventListener('mousemove', function (e) {
          if (sp.history.length <= 1) { setIdx(0, true); return; }
          var r = svg.getBoundingClientRect();
          var usableW = Math.max(1, r.width - px * 2);
          var rel = Math.max(0, Math.min(1, (e.clientX - r.left - px) / usableW));
          setIdx(Math.round(rel * (sp.history.length - 1)), true);
        });
        svg.addEventListener('mouseleave', function () {
          setIdx(sp.history.length - 1, false);
        });
      });
    }

    function renderSpots() {
      var allCols = DATA.priceColumns || [];
      var commodityCols = allCols.filter(function (c) { return !isFxCol(c); });
      var fxCols = allCols.filter(function (c) { return isFxCol(c); });
      var commoditySpots = computeSpotSummariesFrom(DATA.priceRows, commodityCols);
      var fxSpots = computeSpotSummariesFrom(DATA.priceRows, fxCols);
      if (!fxSpots.length) fxSpots = buildFallbackFxSummaries();

      renderMarketGroup(commoditySpots, 'spot-ticker', 'spot-grid', 'SPOT', 'No commodity spot price data loaded.', 'spg');
      renderMarketGroup(fxSpots, 'fx-ticker', 'fx-grid', 'FX', 'No exchange rate data loaded.', 'fxg');
    }

    function renderLedger() {
      var q = state.ledgerQuery.trim().toLowerCase();
      var rows = DATA.records.filter(function (r) {
        if (state.selectedEntity && r.entity !== state.selectedEntity) return false;
        if (state.statusFilter !== 'ALL' && r.status !== state.statusFilter) return false;
        if (q) {
          var hit = r.entity.toLowerCase().indexOf(q) !== -1 ||
                    r.dateLabel.toLowerCase().indexOf(q) !== -1 ||
                    (r.remarks || '').toLowerCase().indexOf(q) !== -1 ||
                    r.status.toLowerCase().indexOf(q) !== -1 ||
                    (r.unit || 'USD').toLowerCase().indexOf(q) !== -1;
          if (!hit) return false;
        }
        return true;
      }).sort(function (a, b) {
        var cmp = 0;
        if (state.sortField === 'date') {
          cmp = a.dateKey.localeCompare(b.dateKey);
          if (cmp === 0) cmp = a.entity.localeCompare(b.entity);
        } else if (state.sortField === 'entity') {
          cmp = a.entity.localeCompare(b.entity);
          if (cmp === 0) cmp = b.dateKey.localeCompare(a.dateKey);
        } else {
          cmp = convertAmountForDate(a.pnlToday, a.unit || 'USD', state.currency, a.dateKey) - convertAmountForDate(b.pnlToday, b.unit || 'USD', state.currency, b.dateKey);
        }
        return state.sortAsc ? cmp : -cmp;
      });

      document.getElementById('ledger-scope').textContent = state.selectedEntity || 'All Entities';
      document.getElementById('ledger-count').textContent = rows.length + ' rows';
      document.getElementById('th-pnl-cur').textContent = 'P&L Today (' + state.currency + ') ⇅';

      var tbody = document.getElementById('ledger-tbody');
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:#64748B;">No ledger rows match your active filter.</td></tr>';
        return;
      }

      tbody.innerHTML = rows.map(function (r) {
        var rUnit = r.unit || 'USD';
        var convPnl = convertAmountForDate(r.pnlToday, rUnit, state.currency, r.dateKey);
        var stCls = r.status === 'Realized' ? 'text-pos-deep' : 'text-slate';
        var valCls = convPnl < 0 ? 'text-neg' : '';
        return '<tr>' +
          '<td style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;">' + esc(r.dateLabel) + '</td>' +
          '<td style="font-weight:600;white-space:nowrap;">' + esc(r.entity) + '</td>' +
          '<td style="white-space:nowrap;" class="' + stCls + '">' + esc(r.status) + '</td>' +
          '<td style="text-align:right;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;white-space:nowrap;" class="' + valCls + '">' + esc(fmtCur(convPnl, false)) + '</td>' +
          '<td style="font-weight:600;color:#64748B;white-space:nowrap;">' + esc(rUnit) + '</td>' +
          '<td style="color:#475569;">' + esc(r.remarks || '—') + '</td>' +
        '</tr>';
      }).join('');
    }

    function gerlDisplayVal() {
      var myrRate = getLatestFx('MYR') || 4.45;
      var myrAmt = (typeof DATA.gerlMyr === 'number' && DATA.gerlMyr > 0) ? DATA.gerlMyr : 17220000000;
      var gerlUsd = myrAmt / myrRate;
      if (state.currency === 'MYR') return myrAmt;
      if (state.currency === 'CAD') return gerlUsd * (getLatestFx('CAD') || 1.41);
      return gerlUsd;
    }

    function renderAll() {
      var entities = computeEntities(state.statusFilter);
      var sumLimits = entities.reduce(function (acc, item) { return acc + item.mddLimit; }, 0);
      var latestLimitRate = getLatestFx(state.currency);
      var gerlDisplay = gerlDisplayVal();
      var groupLimit = DATA.groupLimitMode === 'custom' ? convertLatestAmount(DATA.customGroupLimit, DATA.customGroupLimitUnit || 'USD', state.currency) : sumLimits;
      var activeSeries = computeSeries(state.selectedEntity, state.statusFilter);
      var activeLimit = state.selectedEntity ? convertLatestAmount(getEntityLimit(state.selectedEntity), getEntityLimitUnit(state.selectedEntity), state.currency) : groupLimit;
      var mddMetrics = computeMdd(activeSeries, activeLimit);
      var gerlUtilPct = gerlDisplay > 0 ? (activeLimit / gerlDisplay) * 100 : 0;
      var gerlHeadroom = gerlDisplay - activeLimit;
      var gerlStatus = healthStatus(gerlUtilPct);
      var activeLimName = limitName(state.selectedEntity);
      var activeLimFullName = limitFullName(state.selectedEntity);

      var latest = activeSeries.length ? activeSeries[activeSeries.length - 1] : null;
      var prev = activeSeries.length > 1 ? activeSeries[activeSeries.length - 2] : null;
      var activeEnt = state.selectedEntity ? (entities.filter(function (e) { return e.entity === state.selectedEntity; })[0] || null) : null;
      var biggestMover = entities.length ? entities.slice().sort(function (a, b) { return Math.abs(b.dailyChange) - Math.abs(a.dailyChange); })[0] : null;
      var mover = state.selectedEntity ? activeEnt : biggestMover;

      var allocPct = gerlDisplay > 0 ? (sumLimits / gerlDisplay) * 100 : 0;
      document.getElementById('gerl-pool-summary').innerHTML =
        'Aggregated EMR: <strong style="color:#0F172A;">' + esc(fmtCur(sumLimits, true)) + '</strong> / GERL <strong style="color:#007A76;">' + esc(fmtCur(gerlDisplay, true)) + '</strong> (' + allocPct.toFixed(1) + '%)';

      // Header metadata
      document.getElementById('hdr-sub').textContent =
        'Group Risk Exposure Analysis for Trading · ' + (state.selectedEntity || 'PETRONAS Group') + (latest ? ' · EOD ' + latest.dateLabel : '');
      document.getElementById('hdr-meta').textContent =
        (state.currency === 'USD' ? 'USD Base' : (state.currency + ' (Latest 1 USD = ' + latestLimitRate.toFixed(2) + ' · Historical FX)')) + ' · Saved ' + DATA.generatedAt;
      document.getElementById('btn-group-reset').style.display = state.selectedEntity ? 'inline-flex' : 'none';
      document.getElementById('btn-all-entities').style.display = state.selectedEntity ? 'inline-block' : 'none';

      // Active segmented toggles
      document.querySelectorAll('#currency-switch button').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-cur') === state.currency);
      });
      document.querySelectorAll('#chartview-switch button').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-view') === state.chartView);
      });
      document.querySelectorAll('#status-switch button').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-status') === state.statusFilter);
      });
      document.querySelectorAll('#ddunit-switch button').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-unit') === state.drawdownUnit);
      });

      // KPI Strip (3 cards)
      var chgPos = (latest ? latest.dailyChange : 0) >= 0;
      var rVal = latest ? latest.realized : 0;
      var uVal = latest ? latest.unrealized : 0;
      var ruSum = Math.abs(rVal) + Math.abs(uVal);
      var rPct = ruSum > 0 ? Math.min(100, Math.max(0, (Math.abs(rVal) / ruSum) * 100)) : 0;
      var hLabel = mddMetrics.healthStatus === 'breach' ? 'Breached' : (mddMetrics.healthStatus === 'warning' ? 'Watch' : 'Within Limit');
      var hClass = mddMetrics.healthStatus === 'breach' ? 'text-neg' : (mddMetrics.healthStatus === 'warning' ? 'text-warn' : 'text-pos-deep');
      var gLabel = gerlStatus === 'breach' ? 'Breached' : (gerlStatus === 'warning' ? 'Watch' : 'Within Limit');
      var gClass = gerlStatus === 'breach' ? 'text-neg' : (gerlStatus === 'warning' ? 'text-warn' : 'text-pos-deep');

      document.getElementById('kpi-strip').innerHTML =
        '<div class="card kpi-card">' +
          '<div>' +
            '<div class="kpi-head"><span class="kpi-title">' + esc(state.selectedEntity ? state.selectedEntity + ' P&L' : 'Consolidated P&L') + '</span><span class="tabnum">' + esc(latest ? latest.dateLabel : '-') + '</span></div>' +
            '<div class="kpi-val tabnum" title="' + esc(latest ? fmtCur(latest.value, false) : '0.00') + '">' + esc(latest ? fmtCur(latest.value, true) : '0.00') + '</div>' +
          '</div>' +
          '<div class="kpi-sub tabnum">' +
            (latest ? '<span style="font-weight:600;" class="' + (chgPos ? 'text-pos' : 'text-neg') + '">' + esc(fmtSignedCur(latest.dailyChange, true)) + ' (' + esc(fmtPct(latest.dailyChangePct)) + ')</span><span class="text-muted">' + esc(prev ? 'vs ' + prev.dateLabel : 'DoD') + '</span>' : '') +
          '</div>' +
        '</div>' +

        '<div class="card kpi-card">' +
          '<div>' +
            '<div class="kpi-head"><span class="kpi-title">Realized / Unrealized</span><span class="tabnum">' + esc(activeEnt ? activeEnt.sharePct.toFixed(1) + '%' : (entities.length + ' books')) + '</span></div>' +
            '<div class="split-grid tabnum">' +
              '<div><span class="split-lbl">Realized</span><span class="split-num text-pos-deep">' + esc(latest ? fmtCur(rVal, true) : '—') + '</span></div>' +
              '<div><span class="split-lbl">Unrealized</span><span class="split-num">' + esc(latest ? fmtCur(uVal, true) : '—') + '</span></div>' +
            '</div>' +
          '</div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + rPct.toFixed(1) + '%;"></div></div>' +
        '</div>' +

        '<div class="card kpi-card">' +
          '<div>' +
            '<div class="kpi-head"><span class="kpi-title">Max Drawdown</span><span class="tabnum" style="font-weight:600;color:#475569;">' + mddMetrics.maxDrawdownPct.toFixed(2) + '%</span></div>' +
            '<div class="kpi-val tabnum text-neg" title="' + esc(fmtCur(mddMetrics.maxDrawdownAmount, false)) + '">' + esc(fmtCur(mddMetrics.maxDrawdownAmount, true)) + '</div>' +
          '</div>' +
          '<div class="kpi-sub tabnum" style="color:#64748B;">Peak <strong style="color:#334155;">' + esc(mddMetrics.mddPeakDateLabel) + '</strong> → MDD <strong class="text-neg">' + esc(mddMetrics.maxDrawdownDateLabel) + '</strong></div>' +
        '</div>';

      var absCurrDd = Math.abs(mddMetrics.currentDrawdownAmount);
      var currDdGerlUtilPct = gerlDisplay > 0 ? (absCurrDd / gerlDisplay) * 100 : 0;
      var currDdGerlHeadroom = gerlDisplay - absCurrDd;
      var currDdGerlStatus = healthStatus(currDdGerlUtilPct);
      var cgLabel = currDdGerlStatus === 'breach' ? 'Breached' : (currDdGerlStatus === 'warning' ? 'Watch' : 'Within Limit');
      var cgClass = currDdGerlStatus === 'breach' ? 'text-neg' : (currDdGerlStatus === 'warning' ? 'text-warn' : 'text-pos-deep');

      // Triple Speedometers Strip
      var gerlMyrAmt = (typeof DATA.gerlMyr === 'number' && DATA.gerlMyr > 0) ? DATA.gerlMyr : 17220000000;
      document.getElementById('gauge-strip').innerHTML =
        '<div class="card gauge-card">' +
          '<div class="kpi-head" style="padding-bottom:8px;border-bottom:1px solid #F1F5F9;"><span class="kpi-title">Current Drawdown vs GERL</span><span style="font-weight:600;" class="' + cgClass + '">' + esc(cgLabel) + '</span></div>' +
          '<div class="gauge-body">' +
            '<div style="flex-shrink:0;">' + renderSpeedometerSvg(currDdGerlUtilPct, currDdGerlStatus, gerlDisplay) + '</div>' +
            '<div class="gauge-stats tabnum">' +
              '<div class="gauge-stat-row"><span style="color:#64748B;">Current Drawdown</span><strong class="' + (currDdGerlStatus === 'breach' ? 'text-neg' : '') + '">' + esc(fmtCur(absCurrDd, true)) + '</strong></div>' +
              '<div class="gauge-stat-row"><span style="color:#64748B;">GERL (RM ' + (gerlMyrAmt / 1e9).toFixed(2) + 'B)</span><strong class="text-pos-deep">' + esc(fmtCur(gerlDisplay, true)) + '</strong></div>' +
              '<div class="gauge-stat-row" style="padding-top:8px;border-top:1px solid #F1F5F9;"><span style="color:#64748B;">GERL Headroom</span><strong class="' + (currDdGerlHeadroom < 0 ? 'text-neg' : 'text-pos-deep') + '">' + esc(fmtCur(currDdGerlHeadroom, true)) + '</strong></div>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="card gauge-card">' +
          '<div class="kpi-head" style="padding-bottom:8px;border-bottom:1px solid #F1F5F9;"><span class="kpi-title">' + esc(state.selectedEntity ? (activeLimName + ' Utilization') : 'MDD Utilization vs Aggregated EMR') + '</span><span style="font-weight:600;" class="' + hClass + '">' + esc(hLabel) + '</span></div>' +
          '<div class="gauge-body">' +
            '<div style="flex-shrink:0;">' + renderSpeedometerSvg(mddMetrics.utilizationPct, mddMetrics.healthStatus, mddMetrics.mddLimit) + '</div>' +
            '<div class="gauge-stats tabnum">' +
              '<div class="gauge-stat-row"><span style="color:#64748B;">Observed MDD</span><strong class="' + (mddMetrics.healthStatus === 'breach' ? 'text-neg' : '') + '">' + esc(fmtCur(Math.abs(mddMetrics.maxDrawdownAmount), true)) + '</strong></div>' +
              '<div class="gauge-stat-row"><span style="color:#64748B;">' + esc(state.selectedEntity ? activeLimFullName : 'Aggregated EMR') + '</span><strong>' + esc(fmtCur(mddMetrics.mddLimit, true)) + '</strong></div>' +
              '<div class="gauge-stat-row" style="padding-top:8px;border-top:1px solid #F1F5F9;"><span style="color:#64748B;">Legroom</span><strong class="' + (mddMetrics.remainingLegroom < 0 ? 'text-neg' : 'text-pos-deep') + '">' + esc(fmtCur(mddMetrics.remainingLegroom, true)) + '</strong></div>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="card gauge-card">' +
          '<div class="kpi-head" style="padding-bottom:8px;border-bottom:1px solid #F1F5F9;"><span class="kpi-title">' + esc(state.selectedEntity ? (activeLimFullName + ' vs GERL') : 'Aggregated EMR vs GERL') + '</span><span style="font-weight:600;" class="' + gClass + '">' + esc(gLabel) + '</span></div>' +
          '<div class="gauge-body">' +
            '<div style="flex-shrink:0;">' + renderSpeedometerSvg(gerlUtilPct, gerlStatus, gerlDisplay) + '</div>' +
            '<div class="gauge-stats tabnum">' +
              '<div class="gauge-stat-row"><span style="color:#64748B;">' + esc(state.selectedEntity ? activeLimFullName : 'Aggregated EMR') + '</span><strong>' + esc(fmtCur(activeLimit, true)) + '</strong></div>' +
              '<div class="gauge-stat-row"><span style="color:#64748B;">GERL (RM ' + (gerlMyrAmt / 1e9).toFixed(2) + 'B)</span><strong class="text-pos-deep">' + esc(fmtCur(gerlDisplay, true)) + '</strong></div>' +
              '<div class="gauge-stat-row" style="padding-top:8px;border-top:1px solid #F1F5F9;"><span style="color:#64748B;">GERL Headroom</span><strong class="' + (gerlHeadroom < 0 ? 'text-neg' : 'text-slate') + '">' + esc(fmtCur(gerlHeadroom, true)) + '</strong></div>' +
            '</div>' +
          '</div>' +
        '</div>';

      // Safe allowlisted rich-text helpers for Movement Remarks
      function detectRemTone(el) {
        var dt = el.getAttribute('data-tone');
        if (dt === 'pos' || dt === 'neg') return dt;
        var comb = ((el.getAttribute('color') || '') + ' ' + (el.getAttribute('style') || '')).toLowerCase();
        if (comb.indexOf('#007a76') !== -1 || comb.indexOf('#00a19c') !== -1 || comb.indexOf('rgb(0, 122, 118)') !== -1 || comb.indexOf('rgb(0, 161, 156)') !== -1) return 'pos';
        if (comb.indexOf('#dc2626') !== -1 || comb.indexOf('rgb(220, 38, 38)') !== -1 || comb.indexOf('red') !== -1) return 'neg';
        return null;
      }

      function cloneSafeRemarkNode(node) {
        if (node.nodeType === 3) {
          return document.createTextNode(node.textContent || '');
        }
        if (node.nodeType !== 1) return null;
        var tag = node.tagName.toLowerCase();
        if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object') return null;

        var outEl = null;
        if (tag === 'strong' || tag === 'b') outEl = document.createElement('strong');
        else if (tag === 'em' || tag === 'i') outEl = document.createElement('em');
        else if (tag === 'u') outEl = document.createElement('u');
        else if (tag === 'ul' || tag === 'ol') outEl = document.createElement('ul');
        else if (tag === 'li') outEl = document.createElement('li');
        else if (tag === 'br') return document.createElement('br');
        else if (tag === 'p' || tag === 'div') outEl = document.createElement('p');
        else outEl = document.createElement('span');

        var tone = detectRemTone(node);
        if (tone === 'pos') {
          outEl.setAttribute('data-tone', 'pos');
          outEl.style.color = '#007A76';
          outEl.style.fontWeight = '600';
        } else if (tone === 'neg') {
          outEl.setAttribute('data-tone', 'neg');
          outEl.style.color = '#DC2626';
          outEl.style.fontWeight = '600';
        }

        var st = (node.getAttribute('style') || '').toLowerCase();
        if (st.indexOf('font-weight: bold') !== -1 || st.indexOf('font-weight: 700') !== -1) outEl.style.fontWeight = '700';
        if (st.indexOf('font-style: italic') !== -1) outEl.style.fontStyle = 'italic';
        if (st.indexOf('underline') !== -1) outEl.style.textDecoration = 'underline';

        node.childNodes.forEach(function (ch) {
          var cloned = cloneSafeRemarkNode(ch);
          if (cloned) outEl.appendChild(cloned);
        });
        return outEl;
      }

      function populateSafeRemarkInto(rawHtml, containerEl) {
        while (containerEl.firstChild) containerEl.removeChild(containerEl.firstChild);
        var doc = new DOMParser().parseFromString(String(rawHtml || ''), 'text/html');
        doc.body.childNodes.forEach(function (ch) {
          var cloned = cloneSafeRemarkNode(ch);
          if (cloned) containerEl.appendChild(cloned);
        });
      }

      function serializeSafeRemarkFrom(containerEl) {
        var wrapper = document.createElement('div');
        containerEl.childNodes.forEach(function (ch) {
          var cloned = cloneSafeRemarkNode(ch);
          if (cloned) wrapper.appendChild(cloned);
        });
        return wrapper.innerHTML.trim();
      }

      // Remarks Banner
      var remEl = document.getElementById('remark-banner');
      if (mover) {
        remEl.style.display = 'flex';
        var scopeKey = state.selectedEntity || 'GROUP';
        var cause = formatRemarkCause(mover.latestRemarks);
        var mTone = mover.dailyChange >= 0 ? 'pos' : 'neg';
        var autoRich = state.selectedEntity
          ? 'The main driver for <strong>' + esc(mover.entity) + '</strong> is caused by <strong>' + esc(cause) + '</strong>, moving the portfolio by <span data-tone="' + mTone + '"><strong>' + esc(fmtSignedMil(mover.dailyChange)) + '</strong></span> (' + esc(fmtPct(mover.dailyChangePct)) + ').'
          : 'The main driver is caused by <strong>' + esc(cause) + '</strong>, mainly affecting <strong>' + esc(mover.entity) + '</strong> portfolio by <span data-tone="' + mTone + '"><strong>' + esc(fmtSignedMil(mover.dailyChange)) + '</strong></span> (' + esc(fmtPct(mover.dailyChangePct)) + ').';
        var customRem = state.customRemarks[scopeKey];

        if (state.isEditingRemark) {
          remEl.innerHTML =
            '<div class="remark-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div>' +
            '<div style="flex:1;min-width:0;">' +
              '<div class="remark-title">Movement Remarks</div>' +
              '<div class="remark-editor-box">' +
                '<div class="remark-toolbar">' +
                  '<button type="button" data-cmd="bold"><strong>B</strong></button>' +
                  '<button type="button" data-cmd="italic"><em>I</em></button>' +
                  '<button type="button" data-cmd="underline"><u>U</u></button>' +
                  '<button type="button" data-cmd="insertUnorderedList">• List</button>' +
                  '<button type="button" data-tone="#007A76" style="color:#007A76;">Teal</button>' +
                  '<button type="button" data-tone="#DC2626" style="color:#DC2626;">Red</button>' +
                  '<button type="button" data-cmd="removeFormat">Clear</button>' +
                '</div>' +
                '<div id="remark-edit-box" class="remark-editable" contenteditable="true"></div>' +
              '</div>' +
              '<div style="display:flex;gap:8px;margin-top:8px;">' +
                '<button type="button" id="btn-remark-save" class="btn-light" style="background:#00A19C;color:#FFFFFF;">Save</button>' +
                '<button type="button" id="btn-remark-cancel" class="btn-light" style="background:#F1F5F9;color:#475569;">Cancel</button>' +
                (customRem ? '<button type="button" id="btn-remark-reset" class="btn-light" style="background:#FEF2F2;color:#DC2626;">Reset Auto</button>' : '') +
              '</div>' +
            '</div>';

          var editBox = document.getElementById('remark-edit-box');
          populateSafeRemarkInto(customRem || autoRich, editBox);
          remEl.querySelectorAll('.remark-toolbar button').forEach(function (tBtn) {
            tBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
            tBtn.addEventListener('click', function () {
              editBox.focus();
              document.execCommand('styleWithCSS', false, 'false');
              var cmd = tBtn.getAttribute('data-cmd');
              var toneHex = tBtn.getAttribute('data-tone');
              if (cmd) document.execCommand(cmd, false, null);
              else if (toneHex) document.execCommand('foreColor', false, toneHex);
            });
          });
          document.getElementById('btn-remark-save').addEventListener('click', function () {
            var cleanedHtml = serializeSafeRemarkFrom(editBox);
            if (cleanedHtml && editBox.textContent.trim()) state.customRemarks[scopeKey] = cleanedHtml;
            else delete state.customRemarks[scopeKey];
            state.isEditingRemark = false;
            renderAll();
          });
          document.getElementById('btn-remark-cancel').addEventListener('click', function () {
            state.isEditingRemark = false;
            renderAll();
          });
          var rst = document.getElementById('btn-remark-reset');
          if (rst) rst.addEventListener('click', function () {
            delete state.customRemarks[scopeKey];
            state.isEditingRemark = false;
            renderAll();
          });
        } else {
          remEl.innerHTML =
            '<div class="remark-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div>' +
            '<div style="flex:1;min-width:0;"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;"><div class="remark-title">Movement Remarks</div><button type="button" id="btn-remark-edit" class="btn-light" style="padding:3px 9px;font-size:11px;">Edit</button></div><div id="remark-body-display" class="remark-body"></div></div>';
          populateSafeRemarkInto(customRem || autoRich, document.getElementById('remark-body-display'));
          document.getElementById('btn-remark-edit').addEventListener('click', function () {
            state.isEditingRemark = true;
            renderAll();
          });
        }
      } else {
        remEl.style.display = 'none';
      }

      // Entities Strip
      document.getElementById('entities-grid').innerHTML = entities.map(function (item) {
        var sel = state.selectedEntity === item.entity;
        var dim = state.selectedEntity !== null && !sel;
        var pos = item.dailyChange >= 0;
        var cls = 'ent-card' + (sel ? ' selected' : (dim ? ' dimmed' : ''));
        var barHex = item.healthStatus === 'breach' ? '#EF4444' : (item.healthStatus === 'warning' ? '#F59E0B' : (sel ? '#2EC4B6' : '#00A19C'));
        var dCol = pos ? (sel ? '#2EC4B6' : '#00A19C') : (sel ? '#F87171' : '#DC2626');
        var uCol = item.healthStatus === 'breach' ? (sel ? '#FCA5A5' : '#DC2626') : (item.healthStatus === 'warning' ? (sel ? '#FCD34D' : '#D97706') : (sel ? '#2EC4B6' : '#007A76'));

        var utilizedAmt = Math.abs(item.maxDrawdownAmount || 0);
        return '<button type="button" class="' + cls + '" data-entity="' + esc(item.entity) + '" title="Utilized: ' + esc(fmtCur(utilizedAmt, false)) + ' of ' + esc(fmtCur(item.mddLimit, false)) + ' (' + esc(limitName(item.entity)) + ')">' +
          '<div class="ent-top"><span class="ent-name">' + esc(item.entity) + '</span><span class="ent-share tabnum">' + item.sharePct.toFixed(1) + '% ›</span></div>' +
          '<p class="ent-pnl tabnum">' + esc(fmtCur(item.latestPnl, true)) + '</p>' +
          '<div class="ent-delta tabnum" style="color:' + dCol + ';">' + esc(fmtSignedCur(item.dailyChange, true)) + ' <span style="font-size:11px;opacity:0.8;">(' + esc(fmtPct(item.dailyChangePct)) + ')</span></div>' +
          '<div class="ent-foot">' +
            '<div class="ent-mdd-row tabnum"><span>Limits Utilization</span><strong style="color:' + uCol + ';">' + item.mddUtilizationPct.toFixed(1) + '%</strong></div>' +
            '<div class="ent-bar-track"><div class="ent-bar-fill" style="width:' + Math.min(100, Math.max(0, item.mddUtilizationPct)).toFixed(1) + '%;background:' + barHex + ';"></div></div>' +
            '<div class="ent-amt-row tabnum"><strong>' + esc(fmtCur(utilizedAmt, true)) + '</strong><span>/ ' + esc(fmtCur(item.mddLimit, true)) + '</span></div>' +
          '</div>' +
        '</button>';
      }).join('');

      document.querySelectorAll('#entities-grid .ent-card').forEach(function (card) {
        card.addEventListener('click', function () {
          var ent = card.getAttribute('data-entity');
          state.selectedEntity = (state.selectedEntity === ent) ? null : ent;
          state.hoverIndex = null;
          renderAll();
        });
      });

      renderCharts(activeSeries, activeLimit, mddMetrics);
      renderSpots();
      renderLedger();
    }

    // Event bindings
    document.querySelectorAll('#currency-switch button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.currency = btn.getAttribute('data-cur');
        renderAll();
      });
    });

    document.querySelectorAll('#chartview-switch button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.chartView = btn.getAttribute('data-view');
        state.hoverIndex = null;
        renderAll();
      });
    });

    document.querySelectorAll('#status-switch button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.statusFilter = btn.getAttribute('data-status');
        state.hoverIndex = null;
        renderAll();
      });
    });

    document.querySelectorAll('#ddunit-switch button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.drawdownUnit = btn.getAttribute('data-unit');
        renderAll();
      });
    });

    document.getElementById('btn-group-reset').addEventListener('click', function () {
      state.selectedEntity = null;
      state.hoverIndex = null;
      renderAll();
    });
    document.getElementById('btn-all-entities').addEventListener('click', function () {
      state.selectedEntity = null;
      state.hoverIndex = null;
      renderAll();
    });

    var chartContainer = document.getElementById('chart-container');
    chartContainer.addEventListener('mousemove', function (e) {
      if (!activeChartGeom || !activeChartGeom.pts.length) return;
      var rect = chartContainer.getBoundingClientRect();
      var relX = ((e.clientX - rect.left) / rect.width) * activeChartGeom.W;
      var clampedX = Math.max(activeChartGeom.PL, Math.min(activeChartGeom.W - activeChartGeom.PR, relX));
      if (activeChartGeom.pts.length === 1) {
        state.hoverIndex = 0;
      } else {
        var ratio = (clampedX - activeChartGeom.PL) / activeChartGeom.pW;
        state.hoverIndex = Math.max(0, Math.min(activeChartGeom.pts.length - 1, Math.round(ratio * (activeChartGeom.pts.length - 1))));
      }
      updateChartHover();
    });
    chartContainer.addEventListener('mouseleave', function () {
      state.hoverIndex = null;
      updateChartHover();
    });

    document.getElementById('ledger-search').addEventListener('input', function (e) {
      state.ledgerQuery = e.target.value || '';
      renderLedger();
    });

    document.querySelectorAll('thead th button[data-sort]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var f = btn.getAttribute('data-sort');
        if (state.sortField === f) {
          state.sortAsc = !state.sortAsc;
        } else {
          state.sortField = f;
          state.sortAsc = (f === 'entity');
        }
        renderLedger();
      });
    });

    renderAll();
  })();
  </script>
</body>
</html>`;
}

export function downloadInteractiveHtmlReport(
  input: InteractiveHtmlReportInput
): void {
  const html = buildInteractiveHtmlDocument(input);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const scopeRaw = input.selectedEntity ? input.selectedEntity : 'PETRONAS_Group';
  const safeScope = scopeRaw.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const safeDate = (input.latestDateKey ?? 'EOD').replace(/[^0-9-]+/g, '');

  const link = document.createElement('a');
  link.href = url;
  link.download = `GREAT_Interactive_${safeScope}_${safeDate}_${input.currency}.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
