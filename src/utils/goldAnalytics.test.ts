import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GoldAssetQuote } from '../types/market.ts';
import {
  buildGoldOrderBook,
  classifyGoldNewsCategory,
  classifyGoldNewsImpact,
  computeGoldSentiment,
  computeNewsSentimentScore,
  normalizeMacroCalendar,
  parseRssItems,
} from './goldAnalytics.ts';

function makeAsset(
  symbol: string,
  price: number,
  changePct: number,
  relation: GoldAssetQuote['relation'] = 'inverse',
): GoldAssetQuote {
  return {
    symbol,
    label: symbol,
    shortLabel: symbol,
    price,
    prevClose: price / (1 + changePct / 100),
    change: 0,
    changePct,
    dayHigh: price,
    dayLow: price,
    unit: 'usd',
    relation,
    goldImpact: 'neutral',
    sparkline: [price],
  };
}

describe('buildGoldOrderBook', () => {
  it('sorts bids descending, asks ascending, limits to 5 layers, and computes cumulative depth', () => {
    const bids = [
      { price: 3545.1, qty: 1.5 },
      { price: 3547.9, qty: 2.0 },
      { price: 3546.5, qty: 3.0 },
      { price: 3544.0, qty: 4.0 },
      { price: 3543.0, qty: 1.0 },
      { price: 3542.0, qty: 9.0 }, // 6th layer should be trimmed
      { price: -1, qty: 5.0 }, // invalid row ignored
    ];
    const asks = [
      { price: 3549.5, qty: 1.0 },
      { price: 3548.0, qty: 0.5 },
      { price: 3548.5, qty: 1.5 },
      { price: 3550.0, qty: 0.5 },
      { price: 3551.0, qty: 0.5 },
      { price: 3552.0, qty: 10.0 },
    ];

    const book = buildGoldOrderBook('binance', bids, asks, 1_700_000_000_000);
    assert.equal(book.venue, 'binance');
    assert.equal(book.pairLabel, 'PAXG/USDT');
    assert.equal(book.bids.length, 5);
    assert.equal(book.asks.length, 5);
    assert.equal(book.bids[0].price, 3547.9);
    assert.equal(book.bids[4].price, 3543.0);
    assert.equal(book.bids[4].totalQty, 11.5);
    assert.equal(book.asks[0].price, 3548.0);
    assert.equal(book.asks[4].price, 3551.0);
    assert.equal(book.asks[4].totalQty, 4.0);
    assert.equal(book.spread, 0.1);
    assert.equal(book.midPrice, 3547.95);
    assert.ok(book.buyPressurePct > 70);
    assert.equal(book.imbalanceLabel, 'Strong Buyers');
  });

  it('handles empty books gracefully without NaN values', () => {
    const book = buildGoldOrderBook('kraken', [], [], 123);
    assert.equal(book.spread, null);
    assert.equal(book.spreadPct, null);
    assert.equal(book.midPrice, 0);
    assert.equal(book.buyPressurePct, 50);
    assert.equal(book.imbalanceLabel, 'Auction / Thin');
  });
});

describe('classifyGoldNewsCategory & classifyGoldNewsImpact', () => {
  it('routes headlines into NFP, CPI, FED, USD, and GOLD buckets', () => {
    assert.equal(classifyGoldNewsCategory('US Non-Farm Payrolls beat forecasts as unemployment dips'), 'NFP');
    assert.equal(classifyGoldNewsCategory('Core CPI inflation cools faster than expected'), 'CPI');
    assert.equal(classifyGoldNewsCategory('Powell signals cautious Fed speech ahead of FOMC meeting'), 'FED');
    assert.equal(classifyGoldNewsCategory('Dollar index DXY rises as 10Y Treasury yields climb'), 'USD');
    assert.equal(classifyGoldNewsCategory('Spot gold trades near multi-week high on Asian demand'), 'GOLD');
  });

  it('tags bullish, bearish, and neutral gold headlines', () => {
    assert.equal(classifyGoldNewsImpact('Gold rallies to record high as weak dollar fuels rate cut bets'), 'bullish');
    assert.equal(classifyGoldNewsImpact('Gold tumbles on hawkish Fed tone and strong dollar surge'), 'bearish');
    assert.equal(classifyGoldNewsImpact('Gold market opens steady ahead of Thursday data'), 'neutral');
  });
});

describe('parseRssItems', () => {
  it('decodes CDATA/entities, extracts publisher suffix, strips tags, and drops unsafe links', () => {
    const xml = `
      <rss><channel>
        <item>
          <title><![CDATA[Gold rallies after softer <b>CPI</b> print - Reuters]]></title>
          <link>https://example.com/gold-cpi?a=1&amp;b=2</link>
          <pubDate>Mon, 01 Jun 2026 12:00:00 GMT</pubDate>
        </item>
        <item>
          <title>Malicious link item</title>
          <link>javascript:alert(1)</link>
          <pubDate>Mon, 01 Jun 2026 12:05:00 GMT</pubDate>
        </item>
        <item>
          <title>Fed speech sparks DXY move &amp; gold dip</title>
          <link>https://finance.yahoo.com/news/fed-gold</link>
          <source>Yahoo Finance</source>
          <pubDate>Mon, 01 Jun 2026 12:10:00 GMT</pubDate>
        </item>
      </channel></rss>
    `;

    const items = parseRssItems(xml, 'Fallback News');
    assert.equal(items.length, 2);
    assert.equal(items[0].title, 'Gold rallies after softer CPI print');
    assert.equal(items[0].source, 'Reuters');
    assert.equal(items[0].link, 'https://example.com/gold-cpi?a=1&b=2');
    assert.equal(items[0].category, 'CPI');
    assert.equal(items[0].goldImpact, 'bullish');

    assert.equal(items[1].title, 'Fed speech sparks DXY move & gold dip');
    assert.equal(items[1].source, 'Yahoo Finance');
    assert.equal(items[1].category, 'FED');
  });
});

describe('normalizeMacroCalendar', () => {
  it('keeps USD events and high-impact major currencies, drops Holidays, assigns sensitivity, sorts by time', () => {
    const events = normalizeMacroCalendar([
      {
        title: 'Non-Farm Employment Change',
        country: 'USD',
        date: '2026-06-05T12:30:00Z',
        impact: 'High',
        forecast: '185K',
        previous: '175K',
      },
      {
        title: 'Bank Holiday',
        country: 'USD',
        date: '2026-06-01T00:00:00Z',
        impact: 'Holiday',
      },
      {
        title: 'Minor Regional Survey',
        country: 'AUD',
        date: '2026-06-02T01:00:00Z',
        impact: 'Low',
      },
      {
        title: 'ECB Rate Decision',
        country: 'EUR',
        date: '2026-06-04T12:15:00Z',
        impact: 'High',
        forecast: '2.50%',
        previous: '2.75%',
      },
    ]);

    assert.equal(events.length, 2);
    assert.equal(events[0].title, 'ECB Rate Decision');
    assert.equal(events[1].title, 'Non-Farm Employment Change');
    assert.equal(events[1].category, 'NFP');
    assert.match(events[1].goldSensitivity, /Strong jobs hurt gold/i);
  });
});

describe('computeGoldSentiment & computeNewsSentimentScore', () => {
  it('produces bullish sentiment with falling DXY/US10Y, rising Silver/GDX, strong bid DOM, and computes parity metrics', () => {
    const gold = makeAsset('GC=F', 3580, 1.2, 'safe_haven');
    const related: GoldAssetQuote[] = [
      makeAsset('DX-Y.NYB', 98.5, -0.6, 'inverse'),
      makeAsset('^TNX', 4.15, -1.2, 'inverse'),
      makeAsset('SI=F', 38.0, 2.5, 'positive'),
      makeAsset('GDX', 52.0, 3.0, 'positive'),
      makeAsset('^VIX', 19.5, 6.0, 'safe_haven'),
      makeAsset('CL=F', 74.0, 1.5, 'inflation'),
      makeAsset('INR=X', 85.0, 0.1, 'fx'),
    ];
    const book = buildGoldOrderBook(
      'binance',
      [{ price: 3560, qty: 8 }],
      [{ price: 3561, qty: 2 }],
    );
    const newsScore = computeNewsSentimentScore([
      {
        id: '1',
        title: 'a',
        link: 'https://x.com/1',
        source: 'S',
        publishedAt: 1,
        category: 'FED',
        goldImpact: 'bullish',
      },
      {
        id: '2',
        title: 'b',
        link: 'https://x.com/2',
        source: 'S',
        publishedAt: 2,
        category: 'CPI',
        goldImpact: 'bullish',
      },
    ]);

    assert.ok(newsScore > 0);
    const report = computeGoldSentiment(gold, related, book, newsScore);
    assert.equal(report.label, 'bullish');
    assert.ok(report.score >= 30);
    assert.equal(report.goldSilverRatio, 94.21);
    assert.equal(report.futuresBasis, 19.5);
    assert.ok(report.estimatedMcxPer10g !== null && report.estimatedMcxPer10g > 100_000);
    assert.equal(report.factors.length, 7);
  });

  it('produces bearish sentiment when USD and yields surge and asks dominate DOM', () => {
    const gold = makeAsset('GC=F', 3520, -1.5, 'safe_haven');
    const related: GoldAssetQuote[] = [
      makeAsset('DX-Y.NYB', 101.2, 0.7, 'inverse'),
      makeAsset('^TNX', 4.65, 1.8, 'inverse'),
      makeAsset('SI=F', 35.0, -2.8, 'positive'),
      makeAsset('GDX', 47.0, -3.2, 'positive'),
    ];
    const book = buildGoldOrderBook(
      'okx',
      [{ price: 3510, qty: 2 }],
      [{ price: 3511, qty: 8 }],
    );

    const report = computeGoldSentiment(gold, related, book, -50);
    assert.equal(report.label, 'bearish');
    assert.ok(report.score <= -30);
  });
});
